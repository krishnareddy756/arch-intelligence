import { describe, expect, it } from 'vitest';
import { createRepositoryId, createStableId, createSourceFileId } from '@arch-intelligence/core';
import {
  generateArchitectureDecisionRecord,
  generateArchitectureDocumentation,
  getDefaultDocumentationTemplates,
  type DocumentationTemplate,
} from '../src/index.js';

function fixtureGraph() {
  const repositoryId = createRepositoryId('documentation-test');
  const sourceFileId = createSourceFileId(repositoryId, 'src/order.ts');
  const evidenceId = createStableId('evidence', ['documentation-evidence']);
  const componentId = createStableId('architecture-component', ['order-service']);
  const targetId = createStableId('architecture-component', ['database']);
  const graph = {
    schemaVersion: 1 as const,
    id: createStableId('architecture-graph', ['documentation-graph']),
    repositoryId,
    revision: 'a'.repeat(40),
    generatedAt: '2026-12-19T00:00:00.000Z',
    sourceFiles: [
      {
        id: sourceFileId,
        repositoryId,
        path: 'src/order.ts',
        languageId: 'typescript',
        sizeBytes: 40,
        contentDigest: 'a'.repeat(64),
      },
    ],
    symbols: [],
    components: [
      {
        id: componentId,
        repositoryId,
        name: 'Order Service',
        kind: 'service',
        description: 'Handles orders',
        sourceFileIds: [sourceFileId],
        symbolIds: [],
        tags: ['api'],
        provenance: {
          kind: 'inferred' as const,
          evidenceIds: [evidenceId],
          method: 'architecture-discovery/test',
          confidence: 0.9,
          reason: 'Found a service class.',
        },
        extensions: {},
      },
      {
        id: targetId,
        repositoryId,
        name: 'Database',
        kind: 'database',
        sourceFileIds: [],
        symbolIds: [],
        tags: [],
        provenance: {
          kind: 'user-authored' as const,
          evidenceIds: [],
          method: 'manual',
        },
        extensions: {},
      },
    ],
    relationships: [
      {
        id: createStableId('architecture-relationship', ['order-to-database']),
        repositoryId,
        sourceComponentId: componentId,
        targetComponentId: targetId,
        kind: 'depends-on',
        direction: 'directed' as const,
        confidence: 0.8,
        provenance: {
          kind: 'inferred' as const,
          evidenceIds: [evidenceId],
          method: 'architecture-discovery/import',
          confidence: 0.8,
          reason: 'An import connects these components.',
        },
        extensions: {},
      },
    ],
    evidence: [
      {
        id: evidenceId,
        locator: {
          kind: 'source-range' as const,
          sourceFileId,
          range: {
            start: { line: 2, column: 0 },
            end: { line: 2, column: 10 },
          },
        },
        extractorId: 'test/extractor',
        capturedAt: '2026-12-19T00:00:00.000Z',
        contentDigest: 'a'.repeat(64),
        extensions: {},
      },
    ],
    extensions: {},
  };
  return { graph, evidenceId };
}

describe('architecture documentation generation', () => {
  it('creates evidence-linked component and dependency reports without source text', () => {
    const graph = fixtureGraph();
    const report = generateArchitectureDocumentation(graph.graph, {
      repositoryName: 'Orders',
      kind: 'architecture',
    });

    expect(report).toContain('# Architecture report');
    expect(report).toContain('Order Service');
    expect(report).toContain('depends-on');
    expect(report).toContain(`[${graph.evidenceId}](#evidence-${graph.evidenceId})`);
    expect(report).toContain('src/order.ts:2:0');
    expect(report).not.toContain('Handles orders;');
  });

  it('renders validated user templates and rejects unknown tokens', () => {
    const graph = fixtureGraph();
    const custom: DocumentationTemplate = {
      id: 'team-template',
      name: 'Team summary',
      body: '# {{title}}\n\n{{repository}}\n\n{{summary}}',
    };
    expect(
      generateArchitectureDocumentation(graph.graph, {
        repositoryName: 'Orders',
        template: custom,
      }),
    ).toContain('# Team summary');
    expect(getDefaultDocumentationTemplates().map((template) => template.id)).toEqual([
      'architecture',
      'components',
      'dependencies',
    ]);
    expect(() =>
      generateArchitectureDocumentation(graph.graph, {
        template: { ...custom, body: '{{unknown}}' },
      }),
    ).toThrow('Unsupported documentation template token');
  });

  it('generates decision records with only selected graph evidence', () => {
    const graph = fixtureGraph();
    const record = generateArchitectureDecisionRecord(graph.graph, {
      title: 'Use a local database',
      context: 'The service needs persistence.',
      decision: 'Use the existing database.',
      consequences: 'Local setup includes the database service.',
      evidenceIds: [graph.evidenceId],
    });
    expect(record).toContain('## Evidence links');
    expect(record).toContain(graph.evidenceId);
    expect(() =>
      generateArchitectureDecisionRecord(graph.graph, {
        title: 'Invalid source',
        context: 'Context',
        decision: 'Decision',
        consequences: 'Consequences',
        evidenceIds: [createStableId('evidence', ['not-in-graph'])],
      }),
    ).toThrow('only evidence from the selected graph');
  });
});
