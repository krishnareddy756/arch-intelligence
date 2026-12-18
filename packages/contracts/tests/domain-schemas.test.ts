import { describe, expect, it } from 'vitest';
import {
  AnalysisRunSchema,
  ArchitectureGraphSchema,
  DiagramSchema,
  FindingSchema,
  PluginMetadataSchema,
  ProvenanceSchema,
  RepositorySchema,
  RepositoryPathSchema,
} from '../src/index.js';
import { createDiagramFixture, createGraphFixture, fixtureIds, identifier } from './fixtures.js';

const timestamp = '2026-12-18T10:00:00.000Z';

describe('domain schemas', () => {
  it('accepts repository records without serializing local filesystem paths', () => {
    const repository = {
      id: fixtureIds.repository,
      name: 'Arch Intelligence',
      source: { kind: 'local', workspaceKey: 'workspace-1' },
      createdAt: timestamp,
    };

    expect(RepositorySchema.parse(repository)).toMatchObject(repository);
    expect(
      RepositorySchema.safeParse({
        ...repository,
        source: { kind: 'local', workspaceKey: 'workspace-1', rootPath: 'C:\\private\\repo' },
      }).success,
    ).toBe(false);
  });

  it('validates a multi-language graph and its relationship references', () => {
    const graph = ArchitectureGraphSchema.parse(createGraphFixture());

    expect(graph.sourceFiles.map((file) => file.languageId)).toEqual(['typescript', 'python']);
    expect(graph.relationships[0]?.sourceComponentId).toBe(fixtureIds.firstComponent);
    expect(graph.extensions).toEqual({});
  });

  it('rejects graph relationships with missing endpoints or cross-repository entities', () => {
    const graph = createGraphFixture();
    const relationship = graph.relationships[0];
    if (!relationship) {
      throw new Error('Graph fixture must include a relationship.');
    }

    const missingEndpoint = {
      ...graph,
      relationships: [{ ...relationship, targetComponentId: fixtureIds.graph }],
    };
    expect(ArchitectureGraphSchema.safeParse(missingEndpoint).success).toBe(false);

    const mismatchedRepository = {
      ...graph,
      components: graph.components.map((component, index) =>
        index === 1 ? { ...component, repositoryId: identifier('repository', 'c') } : component,
      ),
    };
    expect(ArchitectureGraphSchema.safeParse(mismatchedRepository).success).toBe(false);
  });

  it('rejects duplicate identifiers and invalid repository-relative paths', () => {
    const graph = createGraphFixture();
    const duplicateComponents = {
      ...graph,
      components: [graph.components[0], graph.components[0]],
    };
    expect(ArchitectureGraphSchema.safeParse(duplicateComponents).success).toBe(false);
    expect(RepositoryPathSchema.safeParse('../outside.ts').success).toBe(false);
    expect(RepositoryPathSchema.safeParse('C:/outside.ts').success).toBe(false);
  });

  it('requires evidence and confidence for inferred provenance', () => {
    expect(
      ProvenanceSchema.safeParse({
        kind: 'inferred',
        method: 'heuristic',
        evidenceIds: [],
        confidence: 0.6,
      }).success,
    ).toBe(false);
    expect(
      ProvenanceSchema.safeParse({
        kind: 'inferred',
        method: 'heuristic',
        evidenceIds: [fixtureIds.firstEvidence],
        confidence: 0.6,
      }).success,
    ).toBe(true);
  });

  it('validates diagrams across diagram types and rejects missing edge endpoints', () => {
    const diagram = createDiagramFixture();
    for (const diagramType of ['c4-context', 'uml-class', 'dependency', 'sequence']) {
      expect(DiagramSchema.safeParse({ ...diagram, diagramType }).success).toBe(true);
    }

    const invalidDiagram = {
      ...diagram,
      edges: [{ ...diagram.edges[0], targetNodeId: fixtureIds.graph }],
    };
    expect(DiagramSchema.safeParse(invalidDiagram).success).toBe(false);
  });

  it('requires terminal analysis runs to have valid finish timestamps', () => {
    const run = {
      id: fixtureIds.run,
      repositoryId: fixtureIds.repository,
      snapshotKey: 'commit:4f7c2d1',
      status: 'completed',
      startedAt: timestamp,
      finishedAt: '2026-12-18T10:01:00.000Z',
      statistics: {
        filesDiscovered: 2,
        filesAnalyzed: 2,
        symbolsDiscovered: 2,
        componentsDiscovered: 2,
        relationshipsDiscovered: 1,
      },
    };

    expect(AnalysisRunSchema.safeParse(run).success).toBe(true);
    expect(
      AnalysisRunSchema.safeParse({
        ...run,
        finishedAt: '2026-12-18T09:59:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      AnalysisRunSchema.safeParse({
        ...run,
        startedAt: '2026-12-18T10:00:00.000+02:00',
        finishedAt: '2026-12-18T09:30:00.000+01:00',
      }).success,
    ).toBe(true);
  });

  it('validates findings and plugin metadata without accepting unknown fields', () => {
    const finding = {
      id: fixtureIds.finding,
      analysisRunId: fixtureIds.run,
      ruleId: 'architecture.circular-dependency',
      category: 'architecture',
      severity: 'medium',
      confidence: 0.8,
      title: 'Cycle detected',
      description: 'Two components depend on each other.',
      status: 'open',
      subjectIds: [fixtureIds.firstComponent, fixtureIds.secondComponent],
      evidenceIds: [fixtureIds.firstEvidence],
      createdAt: timestamp,
    };
    expect(FindingSchema.safeParse(finding).success).toBe(true);
    expect(FindingSchema.safeParse({ ...finding, secret: 'unexpected' }).success).toBe(false);

    const plugin = {
      manifestVersion: 1,
      pluginId: '@example/architecture-rules',
      displayName: 'Architecture rules',
      version: '1.0.0',
      compatibleApiRange: '^1.0.0',
      description: 'Additional organization rules.',
      capabilities: ['analysis.findings'],
      requestedPermissions: ['repository.read'],
    };
    expect(PluginMetadataSchema.safeParse(plugin).success).toBe(true);
    expect(PluginMetadataSchema.safeParse({ ...plugin, requestedPermissions: ['*'] }).success).toBe(
      false,
    );
  });

  it('round-trips graph serialization without losing identifiers or provenance', () => {
    const parsed = ArchitectureGraphSchema.parse(createGraphFixture());
    const serialized = JSON.stringify(parsed);
    const restored = ArchitectureGraphSchema.parse(JSON.parse(serialized));

    expect(restored).toEqual(parsed);
  });
});
