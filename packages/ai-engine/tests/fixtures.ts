import {
  DOMAIN_SCHEMA_VERSION,
  type ArchitectureGraph,
  type StableId,
} from '@arch-intelligence/contracts';
import { createStableId } from '@arch-intelligence/core';

export interface ArchitectureFixture {
  graph: ArchitectureGraph;
  componentId: StableId;
  evidenceId: StableId;
}

export function createArchitectureFixture(componentName = 'Orders service'): ArchitectureFixture {
  const repositoryId = createStableId('repository', ['ai-engine-test-repository']);
  const graphId = createStableId('architecture-graph', [repositoryId, 'fixture', 'test']);
  const sourceFileId = createStableId('source-file', [repositoryId, 'src/orders.ts']);
  const componentId = createStableId('architecture-component', [repositoryId, 'service', 'orders']);
  const evidenceId = createStableId('evidence', ['src/orders.ts', 'test-extractor']);

  return {
    componentId,
    evidenceId,
    graph: {
      schemaVersion: DOMAIN_SCHEMA_VERSION,
      id: graphId,
      repositoryId,
      generatedAt: '2026-01-01T00:00:00.000Z',
      sourceFiles: [
        {
          id: sourceFileId,
          repositoryId,
          path: 'src/orders.ts',
          languageId: 'typescript',
          sizeBytes: 120,
        },
      ],
      symbols: [],
      components: [
        {
          id: componentId,
          repositoryId,
          name: componentName,
          kind: 'service',
          sourceFileIds: [sourceFileId],
          symbolIds: [],
          tags: [],
          provenance: {
            kind: 'observed',
            evidenceIds: [evidenceId],
            method: 'fixture',
          },
          extensions: {},
        },
      ],
      relationships: [],
      evidence: [
        {
          id: evidenceId,
          locator: { kind: 'source-file', sourceFileId },
          extractorId: 'fixture',
          capturedAt: '2026-01-01T00:00:00.000Z',
          extensions: {},
        },
      ],
      extensions: {},
    },
  };
}
