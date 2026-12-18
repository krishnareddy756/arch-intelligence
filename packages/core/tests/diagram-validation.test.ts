import { describe, expect, it } from 'vitest';
import type { ArchitectureGraph, Diagram } from '../src/domain/models.js';
import { validateDiagramAgainstGraph } from '../src/diagram-validation.js';
import { createStableId } from '../src/identifiers.js';

const repositoryId = createStableId('repository', ['fixture-repository']);
const graphId = createStableId('architecture-graph', ['fixture-repository', 'revision', 'v1']);
const firstComponentId = createStableId('architecture-component', ['component-a']);
const secondComponentId = createStableId('architecture-component', ['component-b']);
const relationshipId = createStableId('architecture-relationship', ['component-a', 'component-b']);
const firstNodeId = createStableId('diagram-node', ['diagram', 'component-a']);
const secondNodeId = createStableId('diagram-node', ['diagram', 'component-b']);
const timestamp = '2026-12-18T10:00:00.000Z';

const graph: ArchitectureGraph = {
  schemaVersion: 1,
  id: graphId,
  repositoryId,
  generatedAt: timestamp,
  sourceFiles: [],
  symbols: [],
  components: [
    {
      id: firstComponentId,
      repositoryId,
      name: 'A',
      kind: 'module',
      sourceFileIds: [],
      symbolIds: [],
      tags: [],
      provenance: { kind: 'unknown', evidenceIds: [], method: 'fixture', reason: 'No source.' },
      extensions: {},
    },
    {
      id: secondComponentId,
      repositoryId,
      name: 'B',
      kind: 'module',
      sourceFileIds: [],
      symbolIds: [],
      tags: [],
      provenance: { kind: 'unknown', evidenceIds: [], method: 'fixture', reason: 'No source.' },
      extensions: {},
    },
  ],
  relationships: [
    {
      id: relationshipId,
      repositoryId,
      sourceComponentId: firstComponentId,
      targetComponentId: secondComponentId,
      kind: 'uses',
      direction: 'directed',
      provenance: { kind: 'unknown', evidenceIds: [], method: 'fixture', reason: 'No source.' },
      extensions: {},
    },
  ],
  evidence: [],
  extensions: {},
};

const diagram: Diagram = {
  schemaVersion: 1,
  id: createStableId('diagram', ['fixture']),
  graphId,
  diagramType: 'dependency',
  title: 'Fixture',
  createdAt: timestamp,
  updatedAt: timestamp,
  nodes: [
    {
      id: firstNodeId,
      origin: 'discovered',
      componentIds: [firstComponentId],
      label: 'A',
      position: { x: 0, y: 0 },
      extensions: {},
    },
    {
      id: secondNodeId,
      origin: 'discovered',
      componentIds: [secondComponentId],
      label: 'B',
      position: { x: 1, y: 1 },
      extensions: {},
    },
  ],
  edges: [
    {
      id: createStableId('diagram-edge', ['fixture']),
      origin: 'discovered',
      relationshipIds: [relationshipId],
      sourceNodeId: firstNodeId,
      targetNodeId: secondNodeId,
      waypoints: [],
      extensions: {},
    },
  ],
  extensions: {},
};

describe('validateDiagramAgainstGraph', () => {
  it('accepts a diagram whose component and relationship references exist', () => {
    expect(validateDiagramAgainstGraph(graph, diagram)).toEqual([]);
  });

  it('reports graph, component, and relationship reference mismatches', () => {
    const invalidDiagram: Diagram = {
      ...diagram,
      graphId: createStableId('architecture-graph', ['other']),
      nodes: [
        {
          ...diagram.nodes[0]!,
          componentIds: [createStableId('architecture-component', ['missing'])],
        },
        diagram.nodes[1]!,
      ],
      edges: [
        {
          ...diagram.edges[0]!,
          relationshipIds: [createStableId('architecture-relationship', ['missing'])],
        },
      ],
    };

    expect(validateDiagramAgainstGraph(graph, invalidDiagram).map((issue) => issue.code)).toEqual([
      'GRAPH_MISMATCH',
      'UNKNOWN_COMPONENT',
      'UNKNOWN_RELATIONSHIP',
    ]);
  });
});
