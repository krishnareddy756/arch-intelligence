const identifier = (kind: string, digit: string): string => `${kind}_${digit.repeat(64)}`;

export const fixtureIds = {
  repository: identifier('repository', 'a'),
  firstFile: identifier('source-file', 'b'),
  secondFile: identifier('source-file', 'c'),
  firstSymbol: identifier('code-symbol', 'd'),
  secondSymbol: identifier('code-symbol', 'e'),
  firstComponent: identifier('architecture-component', 'f'),
  secondComponent: identifier('architecture-component', '1'),
  relationship: identifier('architecture-relationship', '2'),
  graph: identifier('architecture-graph', '3'),
  firstEvidence: identifier('evidence', '4'),
  secondEvidence: identifier('evidence', '5'),
  run: identifier('analysis-run', '6'),
  diagram: identifier('diagram', '7'),
  firstDiagramNode: identifier('diagram-node', '8'),
  secondDiagramNode: identifier('diagram-node', '9'),
  diagramEdge: identifier('diagram-edge', 'a'),
  finding: identifier('finding', 'b'),
};

const timestamp = '2026-12-18T10:00:00.000Z';

const observed = (evidenceId: string) => ({
  kind: 'observed' as const,
  evidenceIds: [evidenceId],
  method: 'fixture-extractor',
});

export function createGraphFixture() {
  return {
    schemaVersion: 1,
    id: fixtureIds.graph,
    repositoryId: fixtureIds.repository,
    revision: '4f7c2d1',
    generatedAt: timestamp,
    sourceFiles: [
      {
        id: fixtureIds.firstFile,
        repositoryId: fixtureIds.repository,
        path: 'src/index.ts',
        languageId: 'typescript',
        sizeBytes: 120,
      },
      {
        id: fixtureIds.secondFile,
        repositoryId: fixtureIds.repository,
        path: 'tools/analyze.py',
        languageId: 'python',
        sizeBytes: 80,
      },
    ],
    symbols: [
      {
        id: fixtureIds.firstSymbol,
        repositoryId: fixtureIds.repository,
        sourceFileId: fixtureIds.firstFile,
        languageId: 'typescript',
        kind: 'function',
        name: 'start',
        qualifiedName: 'src.index.start',
        range: {
          start: { line: 1, column: 0 },
          end: { line: 4, column: 1 },
        },
        provenance: observed(fixtureIds.firstEvidence),
      },
      {
        id: fixtureIds.secondSymbol,
        repositoryId: fixtureIds.repository,
        sourceFileId: fixtureIds.secondFile,
        languageId: 'python',
        kind: 'function',
        name: 'analyze',
        qualifiedName: 'tools.analyze.analyze',
        range: {
          start: { line: 2, column: 0 },
          end: { line: 5, column: 1 },
        },
        provenance: observed(fixtureIds.secondEvidence),
      },
    ],
    components: [
      {
        id: fixtureIds.firstComponent,
        repositoryId: fixtureIds.repository,
        name: 'Web',
        kind: 'application',
        sourceFileIds: [fixtureIds.firstFile],
        symbolIds: [fixtureIds.firstSymbol],
        tags: ['frontend'],
        provenance: observed(fixtureIds.firstEvidence),
      },
      {
        id: fixtureIds.secondComponent,
        repositoryId: fixtureIds.repository,
        name: 'Analyzer',
        kind: 'module',
        sourceFileIds: [fixtureIds.secondFile],
        symbolIds: [fixtureIds.secondSymbol],
        tags: ['analysis'],
        provenance: observed(fixtureIds.secondEvidence),
      },
    ],
    relationships: [
      {
        id: fixtureIds.relationship,
        repositoryId: fixtureIds.repository,
        sourceComponentId: fixtureIds.firstComponent,
        targetComponentId: fixtureIds.secondComponent,
        kind: 'uses',
        direction: 'directed',
        confidence: 0.95,
        provenance: observed(fixtureIds.firstEvidence),
      },
    ],
    evidence: [
      {
        id: fixtureIds.firstEvidence,
        locator: {
          kind: 'source-range',
          sourceFileId: fixtureIds.firstFile,
          range: {
            start: { line: 1, column: 0 },
            end: { line: 4, column: 1 },
          },
        },
        extractorId: 'fixture-typescript',
        capturedAt: timestamp,
      },
      {
        id: fixtureIds.secondEvidence,
        locator: {
          kind: 'source-range',
          sourceFileId: fixtureIds.secondFile,
          range: {
            start: { line: 2, column: 0 },
            end: { line: 5, column: 1 },
          },
        },
        extractorId: 'fixture-python',
        capturedAt: timestamp,
      },
    ],
  };
}

export function createDiagramFixture(graphId = fixtureIds.graph) {
  return {
    schemaVersion: 1,
    id: fixtureIds.diagram,
    graphId,
    diagramType: 'c4-context',
    title: 'Repository context',
    createdAt: timestamp,
    updatedAt: timestamp,
    nodes: [
      {
        id: fixtureIds.firstDiagramNode,
        origin: 'discovered',
        componentIds: [fixtureIds.firstComponent],
        label: 'Web',
        position: { x: 0, y: 0 },
      },
      {
        id: fixtureIds.secondDiagramNode,
        origin: 'discovered',
        componentIds: [fixtureIds.secondComponent],
        label: 'Analyzer',
        position: { x: 200, y: 0 },
      },
    ],
    edges: [
      {
        id: fixtureIds.diagramEdge,
        origin: 'discovered',
        relationshipIds: [fixtureIds.relationship],
        sourceNodeId: fixtureIds.firstDiagramNode,
        targetNodeId: fixtureIds.secondDiagramNode,
        label: 'uses',
      },
    ],
  };
}

export { identifier };
