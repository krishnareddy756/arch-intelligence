import {
  DOMAIN_SCHEMA_VERSION,
  type ArchitectureGraph,
  type StableId,
} from '@arch-intelligence/contracts';
import {
  createArchitectureComponentId,
  createArchitectureGraphId,
  createArchitectureRelationshipId,
  createCodeSymbolId,
  createEvidenceId,
  createRepositoryId,
  createSourceFileId,
} from '@arch-intelligence/core';

export interface DiagramFixture {
  graph: ArchitectureGraph;
  componentIds: StableId[];
  evidenceId: StableId;
}

export function createDiagramFixture(): DiagramFixture {
  const repositoryId = createRepositoryId('fixture:diagram-engine');
  const sourceFileId = createSourceFileId(repositoryId, 'src/orders.ts');
  const graphId = createArchitectureGraphId(repositoryId, 'fixture-v1', 'test');
  const evidenceId = createEvidenceId(sourceFileId, 'diagram-fixture');
  const apiId = createArchitectureComponentId(repositoryId, 'service', 'orders-api');
  const storeId = createArchitectureComponentId(repositoryId, 'database', 'orders-store');
  const apiSymbolId = createCodeSymbolId(sourceFileId, 'typescript', 'OrdersApi', 'class');
  const storeSymbolId = createCodeSymbolId(sourceFileId, 'typescript', 'OrdersStore', 'class');
  const relationshipId = createArchitectureRelationshipId(repositoryId, apiId, storeId, 'reads');
  const observed = {
    kind: 'observed' as const,
    evidenceIds: [evidenceId],
    method: 'controlled-fixture',
  };

  return {
    componentIds: [apiId, storeId],
    evidenceId,
    graph: {
      schemaVersion: DOMAIN_SCHEMA_VERSION,
      id: graphId,
      repositoryId,
      revision: 'fixture-v1',
      generatedAt: '2026-01-01T00:00:00.000Z',
      sourceFiles: [
        {
          id: sourceFileId,
          repositoryId,
          path: 'src/orders.ts',
          languageId: 'typescript',
          sizeBytes: 240,
        },
      ],
      symbols: [
        {
          id: apiSymbolId,
          repositoryId,
          sourceFileId,
          languageId: 'typescript',
          kind: 'class',
          name: 'OrdersApi',
          qualifiedName: 'OrdersApi',
          range: { start: { line: 1, column: 0 }, end: { line: 6, column: 1 } },
          provenance: observed,
          extensions: {},
        },
        {
          id: storeSymbolId,
          repositoryId,
          sourceFileId,
          languageId: 'typescript',
          kind: 'class',
          name: 'OrdersStore',
          qualifiedName: 'OrdersStore',
          range: { start: { line: 8, column: 0 }, end: { line: 13, column: 1 } },
          provenance: observed,
          extensions: {},
        },
      ],
      components: [
        {
          id: apiId,
          repositoryId,
          name: 'Orders API',
          kind: 'service',
          sourceFileIds: [sourceFileId],
          symbolIds: [apiSymbolId],
          tags: ['http'],
          provenance: observed,
          extensions: {},
        },
        {
          id: storeId,
          repositoryId,
          name: 'Orders store',
          kind: 'database',
          sourceFileIds: [sourceFileId],
          symbolIds: [storeSymbolId],
          tags: ['persistent'],
          provenance: observed,
          extensions: {},
        },
      ],
      relationships: [
        {
          id: relationshipId,
          repositoryId,
          sourceComponentId: apiId,
          targetComponentId: storeId,
          kind: 'reads',
          direction: 'directed',
          provenance: observed,
          extensions: {},
        },
      ],
      evidence: [
        {
          id: evidenceId,
          locator: {
            kind: 'source-range',
            sourceFileId,
            range: { start: { line: 2, column: 0 }, end: { line: 4, column: 1 } },
          },
          extractorId: 'diagram-fixture',
          capturedAt: '2026-01-01T00:00:00.000Z',
          extensions: {},
        },
      ],
      extensions: {},
    },
  };
}
