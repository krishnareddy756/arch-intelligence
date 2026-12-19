import {
  ArchitectureGraphSchema,
  DiagramSchema,
  type ArchitectureComponent,
  type ArchitectureGraph,
  type ArchitectureRelationship,
  type CodeSymbol,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  type StableId,
} from '@arch-intelligence/contracts';
import { createDiagramId, createStableId } from '@arch-intelligence/core';
import { layoutDiagram } from './layout.js';
import type {
  DiagramGenerationOptions,
  DiagramType,
  GraphDiagramType,
  SequenceDiagramSpec,
  WorkflowDiagramSpec,
} from './types.js';

function evidenceForComponent(component: ArchitectureComponent): StableId[] {
  return [...component.provenance.evidenceIds].sort();
}

function componentNode(
  diagramId: StableId,
  component: ArchitectureComponent,
  position: { x: number; y: number },
): DiagramNode {
  return {
    id: createStableId('diagram-node', [diagramId, component.id]),
    origin: 'discovered',
    componentIds: [component.id],
    label: component.name,
    position,
    extensions: {
      'diagram-engine:component-kind': component.kind,
      'diagram-engine:evidence-ids': evidenceForComponent(component),
      'diagram-engine:provenance-kind': component.provenance.kind,
      'diagram-engine:tags': component.tags,
    },
  };
}

function relationshipEdge(
  diagramId: StableId,
  relationship: ArchitectureRelationship,
  sourceNodeId: StableId,
  targetNodeId: StableId,
): DiagramEdge {
  return {
    id: createStableId('diagram-edge', [diagramId, relationship.id]),
    origin: 'discovered',
    relationshipIds: [relationship.id],
    sourceNodeId,
    targetNodeId,
    label: relationship.kind,
    waypoints: [],
    extensions: {
      'diagram-engine:evidence-ids': [...relationship.provenance.evidenceIds].sort(),
      'diagram-engine:direction': relationship.direction,
      'diagram-engine:confidence': relationship.confidence ?? null,
    },
  };
}

function classLikeSymbols(graph: ArchitectureGraph): CodeSymbol[] {
  const componentIds = new Set(graph.components.map((component) => component.id));
  return graph.symbols
    .filter((symbol) => {
      if (!['class', 'interface', 'enum', 'record'].includes(symbol.kind.toLowerCase())) {
        return false;
      }
      return graph.components.some(
        (component) => componentIds.has(component.id) && component.symbolIds.includes(symbol.id),
      );
    })
    .sort((left, right) => left.id.localeCompare(right.id));
}

function makeBaseDiagram(graph: ArchitectureGraph, type: DiagramType, title: string): Diagram {
  return {
    schemaVersion: 1,
    id: createDiagramId(graph.id, type, `generated:${type}`),
    graphId: graph.id,
    diagramType: type,
    title,
    createdAt: graph.generatedAt,
    updatedAt: graph.generatedAt,
    nodes: [],
    edges: [],
    extensions: {
      'diagram-engine:source': 'architecture-graph',
      'diagram-engine:revision': graph.revision ?? 'unspecified',
    },
  };
}

function buildGraphDiagram(
  graph: ArchitectureGraph,
  type: GraphDiagramType,
  options: DiagramGenerationOptions,
): Diagram {
  const title =
    options.title ??
    {
      'c4-context': 'C4 context',
      'c4-container': 'C4 container view',
      component: 'Component architecture',
      dependency: 'Dependency map',
      'uml-class': 'UML class inventory',
      'data-flow': 'Data flow',
    }[type];
  const diagram = makeBaseDiagram(graph, type, title);

  if (type === 'uml-class') {
    const symbols = classLikeSymbols(graph);
    const owners = new Map(
      graph.components.flatMap((component) =>
        component.symbolIds.map((symbolId) => [symbolId, component] as const),
      ),
    );
    diagram.nodes = symbols.map((symbol, index) => {
      const owner = owners.get(symbol.id);
      if (owner === undefined) {
        throw new Error('A UML symbol lost its owning component after graph validation.');
      }
      return {
        id: createStableId('diagram-node', [diagram.id, symbol.id]),
        origin: 'discovered',
        componentIds: [owner.id],
        label: symbol.qualifiedName,
        position: { x: 100 + (index % 3) * 300, y: 90 + Math.floor(index / 3) * 190 },
        extensions: {
          'diagram-engine:symbol-id': symbol.id,
          'diagram-engine:symbol-kind': symbol.kind,
          'diagram-engine:source-file-id': symbol.sourceFileId,
          'diagram-engine:evidence-ids': [...symbol.provenance.evidenceIds].sort(),
        },
      };
    });
    diagram.extensions = {
      ...diagram.extensions,
      'diagram-engine:limitations':
        'The graph has no symbol-level relationship contract; only class-like symbols are shown.',
    };
    return DiagramSchema.parse(layoutDiagram(diagram, options.layout));
  }

  const components = [...graph.components].sort((left, right) => left.id.localeCompare(right.id));
  const componentNodes = components.map((component, index) =>
    componentNode(diagram.id, component, {
      x: 100 + (index % 3) * 300,
      y: 90 + Math.floor(index / 3) * 190,
    }),
  );
  const nodeIdByComponentId = new Map(
    componentNodes.flatMap((node) =>
      node.componentIds.map((componentId) => [componentId, node.id] as const),
    ),
  );
  const edges = [...graph.relationships]
    .sort((left, right) => left.id.localeCompare(right.id))
    .flatMap((relationship) => {
      const sourceNodeId = nodeIdByComponentId.get(relationship.sourceComponentId);
      const targetNodeId = nodeIdByComponentId.get(relationship.targetComponentId);
      if (sourceNodeId === undefined || targetNodeId === undefined) {
        return [];
      }
      return [relationshipEdge(diagram.id, relationship, sourceNodeId, targetNodeId)];
    });
  diagram.nodes = componentNodes;
  diagram.edges = edges;
  return DiagramSchema.parse(layoutDiagram(diagram, options.layout));
}

function validateGraph(graph: ArchitectureGraph): ArchitectureGraph {
  const result = ArchitectureGraphSchema.safeParse(graph);
  if (!result.success) {
    throw new TypeError('Diagram generation requires a valid architecture graph.');
  }
  return result.data;
}

export function generateGraphDiagram(
  inputGraph: ArchitectureGraph,
  type: GraphDiagramType,
  options: DiagramGenerationOptions = {},
): Diagram {
  const graph = validateGraph(inputGraph);
  return buildGraphDiagram(graph, type, options);
}

function validateEvidenceReferences(
  graph: ArchitectureGraph,
  evidenceIds: readonly StableId[] = [],
): StableId[] {
  const graphEvidence = new Set(graph.evidence.map((evidence) => evidence.id));
  if (evidenceIds.some((evidenceId) => !graphEvidence.has(evidenceId))) {
    throw new TypeError('Authored diagram content references evidence not present in the graph.');
  }
  return [...new Set(evidenceIds)].sort();
}

export function generateSequenceDiagram(
  inputGraph: ArchitectureGraph,
  spec: SequenceDiagramSpec,
): Diagram {
  const graph = validateGraph(inputGraph);
  const participantIds = new Set(spec.participants.map((participant) => participant.id));
  if (
    participantIds.size !== spec.participants.length ||
    spec.participants.some((participant) => participant.id.trim().length === 0) ||
    spec.messages.some(
      (message) =>
        !participantIds.has(message.from) ||
        !participantIds.has(message.to) ||
        message.label.trim().length === 0,
    )
  ) {
    throw new TypeError(
      'Sequence diagrams require unique participants and valid explicit messages.',
    );
  }

  const diagram = makeBaseDiagram(graph, 'sequence', spec.title);
  diagram.extensions = {
    ...diagram.extensions,
    'diagram-engine:source': 'user-authored-specification',
  };
  diagram.nodes = spec.participants.map((participant, index) => ({
    id: createStableId('diagram-node', [diagram.id, participant.id]),
    origin: 'user-authored',
    componentIds: [],
    label: participant.label,
    position: { x: 100 + index * 280, y: 100 },
    extensions: { 'diagram-engine:participant-id': participant.id },
  }));
  const nodeIdByParticipant = new Map(
    spec.participants.map((participant, index) => [
      participant.id,
      diagram.nodes[index]?.id as StableId,
    ]),
  );
  diagram.edges = spec.messages.map((message, index) => {
    const evidenceIds = validateEvidenceReferences(graph, message.evidenceIds);
    const sourceNodeId = nodeIdByParticipant.get(message.from);
    const targetNodeId = nodeIdByParticipant.get(message.to);
    if (sourceNodeId === undefined || targetNodeId === undefined) {
      throw new TypeError('Sequence message participants are not present.');
    }
    return {
      id: createStableId('diagram-edge', [diagram.id, String(index), message.from, message.to]),
      origin: 'user-authored',
      relationshipIds: [],
      sourceNodeId,
      targetNodeId,
      label: message.label,
      waypoints: [],
      extensions: { 'diagram-engine:evidence-ids': evidenceIds },
    };
  });
  return DiagramSchema.parse(diagram);
}

export function generateWorkflowDiagram(
  inputGraph: ArchitectureGraph,
  type: 'rag-workflow' | 'agent-workflow',
  spec: WorkflowDiagramSpec,
  options: DiagramGenerationOptions = {},
): Diagram {
  const graph = validateGraph(inputGraph);
  const stepIds = new Set(spec.steps.map((step) => step.id));
  if (
    stepIds.size !== spec.steps.length ||
    spec.steps.some(
      (step) =>
        step.id.trim().length === 0 ||
        step.label.trim().length === 0 ||
        step.kind.trim().length === 0,
    ) ||
    spec.transitions.some(
      (transition) =>
        !stepIds.has(transition.from) ||
        !stepIds.has(transition.to) ||
        transition.label?.trim().length === 0,
    )
  ) {
    throw new TypeError('Workflow diagrams require unique steps and valid explicit transitions.');
  }

  const diagram = makeBaseDiagram(
    graph,
    type,
    options.title ?? (type === 'rag-workflow' ? 'RAG workflow' : 'Agent workflow'),
  );
  diagram.extensions = {
    ...diagram.extensions,
    'diagram-engine:source': 'user-authored-specification',
  };
  diagram.nodes = spec.steps.map((step, index) => ({
    id: createStableId('diagram-node', [diagram.id, step.id]),
    origin: 'user-authored',
    componentIds: [],
    label: step.label,
    position: { x: 100 + (index % 3) * 300, y: 90 + Math.floor(index / 3) * 190 },
    extensions: {
      'diagram-engine:step-id': step.id,
      'diagram-engine:step-kind': step.kind,
      'diagram-engine:evidence-ids': validateEvidenceReferences(graph, step.evidenceIds),
    },
  }));
  const nodeIdByStep = new Map(
    spec.steps.map((step, index) => [step.id, diagram.nodes[index]?.id as StableId]),
  );
  diagram.edges = spec.transitions.map((transition, index) => {
    const sourceNodeId = nodeIdByStep.get(transition.from);
    const targetNodeId = nodeIdByStep.get(transition.to);
    if (sourceNodeId === undefined || targetNodeId === undefined) {
      throw new TypeError('Workflow transition endpoints are not present.');
    }
    return {
      id: createStableId('diagram-edge', [
        diagram.id,
        String(index),
        transition.from,
        transition.to,
      ]),
      origin: 'user-authored',
      relationshipIds: [],
      sourceNodeId,
      targetNodeId,
      ...(transition.label === undefined ? {} : { label: transition.label }),
      waypoints: [],
      extensions: {
        'diagram-engine:evidence-ids': validateEvidenceReferences(graph, transition.evidenceIds),
      },
    };
  });
  return DiagramSchema.parse(layoutDiagram(diagram, options.layout));
}
