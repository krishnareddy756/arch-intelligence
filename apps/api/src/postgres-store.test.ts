import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import {
  AnalysisRunSchema,
  ArchitectureGraphSchema,
  type ArchitectureGraph,
} from '@arch-intelligence/contracts';
import { annotateDiagramNode, generateGraphDiagram } from '@arch-intelligence/diagram-engine';
import { createRepositoryId, createStableId } from '@arch-intelligence/core';
import { PostgresStore } from './postgres-store.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const pool = databaseUrl === undefined ? undefined : new Pool({ connectionString: databaseUrl });
const store = pool === undefined ? undefined : new PostgresStore(pool);

afterAll(async () => {
  await pool?.end();
});

describe.skipIf(store === undefined)('PostgreSQL application persistence', () => {
  it('persists projects, repository metadata, graph runs, diagrams, and preferences without source text', async () => {
    await store!.migrate();
    const project = await store!.createProject(`persistence-test-${randomUUID()}`);
    const repositoryId = createRepositoryId(randomUUID());
    const repository = await store!.createRepository({
      id: repositoryId,
      projectId: project.id,
      name: 'test repository',
      rootPath: 'C:\\test-repository',
    });
    const runId = createStableId('analysis-run', [repositoryId, randomUUID()]);
    const graphId = createStableId('architecture-graph', [repositoryId, randomUUID()]);
    const startedAt = new Date().toISOString();
    const record = {
      id: runId,
      repositoryId: repository.id,
      status: 'completed' as const,
      progress: 100,
      startedAt,
      finishedAt: startedAt,
      graphId,
    };
    const analysisRun = AnalysisRunSchema.parse({
      id: runId,
      repositoryId,
      snapshotKey: 'metadata-only',
      status: 'completed',
      startedAt,
      finishedAt: startedAt,
      analyzerVersions: {},
      statistics: {
        filesDiscovered: 0,
        filesAnalyzed: 0,
        symbolsDiscovered: 0,
        componentsDiscovered: 0,
        relationshipsDiscovered: 0,
      },
      diagnostics: [],
      extensions: {},
    });
    const graph: ArchitectureGraph = ArchitectureGraphSchema.parse({
      schemaVersion: 1,
      id: graphId,
      repositoryId,
      generatedAt: startedAt,
      sourceFiles: [],
      symbols: [],
      components: [
        {
          id: createStableId('architecture-component', [repositoryId, 'test-component']),
          repositoryId,
          name: 'Test component',
          kind: 'service',
          sourceFileIds: [],
          symbolIds: [],
          tags: [],
          provenance: { kind: 'user-authored', evidenceIds: [], method: 'test' },
          extensions: {},
        },
      ],
      relationships: [],
      evidence: [],
      extensions: {},
    });
    const generatedDiagram = generateGraphDiagram(graph, 'component');
    const firstNode = generatedDiagram.nodes[0];
    expect(firstNode).toBeDefined();
    if (firstNode === undefined) {
      throw new Error('Generated component diagram did not contain its component.');
    }
    const diagram = annotateDiagramNode(generatedDiagram, firstNode.id, 'Persistence annotation');

    await store!.createAnalysis({ ...record, status: 'running', progress: 0 });
    const analysisCache = { schemaVersion: 1 as const, analyzerVersion: 'test', files: {} };
    await store!.completeAnalysis(record, analysisRun, graph, analysisCache);
    await store!.saveDiagram(diagram);
    await store!.savePreferences('persistence-test', { diagramType: 'component' });
    await store!.saveMonitoring({
      repositoryId,
      enabled: true,
      intervalMinutes: 60,
      lastCheckedAt: startedAt,
    });

    expect((await store!.getAnalysis(runId))?.analysisRun?.status).toBe('completed');
    expect((await store!.getGraph(graphId))?.id).toBe(graphId);
    expect((await store!.getLatestGraph(repositoryId))?.id).toBe(graphId);
    expect((await store!.getDiagram(graphId, 'component'))?.nodes[0]?.extensions).toMatchObject({
      'diagram-engine:annotation': 'Persistence annotation',
    });
    expect(await store!.getPreferences('persistence-test')).toEqual({ diagramType: 'component' });
    expect(await store!.getAnalysisCache(repositoryId)).toEqual(analysisCache);
    expect(await store!.getMonitoring(repositoryId)).toMatchObject({
      enabled: true,
      intervalMinutes: 60,
    });
    expect(await store!.listAnalysisHistory(repositoryId)).toHaveLength(1);
    expect(JSON.stringify(await store!.getGraph(graphId))).not.toContain('source code');

    await pool!.query('DELETE FROM projects WHERE id = $1', [project.id]);
  });
});
