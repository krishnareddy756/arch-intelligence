import { DiagramSchema, type Diagram, type StableId } from '@arch-intelligence/contracts';

export function serializeDiagram(diagram: Diagram): string {
  return JSON.stringify(DiagramSchema.parse(diagram), null, 2);
}

export function deserializeDiagram(serialized: string): Diagram {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new TypeError('Serialized diagram must be valid JSON.');
  }
  return DiagramSchema.parse(value);
}

export function moveDiagramNode(
  diagram: Diagram,
  nodeId: StableId,
  position: { x: number; y: number },
  updatedAt = new Date().toISOString(),
): Diagram {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    throw new TypeError('Diagram node positions must be finite numbers.');
  }
  let found = false;
  const updated: Diagram = {
    ...diagram,
    updatedAt,
    nodes: diagram.nodes.map((node) => {
      if (node.id !== nodeId) {
        return node;
      }
      found = true;
      return { ...node, position: { ...position } };
    }),
  };
  if (!found) {
    throw new TypeError(`Diagram node ${nodeId} does not exist.`);
  }
  return DiagramSchema.parse(updated);
}

export function annotateDiagramNode(
  diagram: Diagram,
  nodeId: StableId,
  annotation: string,
  updatedAt = new Date().toISOString(),
): Diagram {
  let found = false;
  const updated: Diagram = {
    ...diagram,
    updatedAt,
    nodes: diagram.nodes.map((node) => {
      if (node.id !== nodeId) {
        return node;
      }
      found = true;
      return {
        ...node,
        extensions: {
          ...node.extensions,
          'diagram-engine:annotation': annotation,
        },
      };
    }),
  };
  if (!found) {
    throw new TypeError(`Diagram node ${nodeId} does not exist.`);
  }
  return DiagramSchema.parse(updated);
}

export function annotateDiagramEdge(
  diagram: Diagram,
  edgeId: StableId,
  annotation: string,
  updatedAt = new Date().toISOString(),
): Diagram {
  let found = false;
  const updated: Diagram = {
    ...diagram,
    updatedAt,
    edges: diagram.edges.map((edge) => {
      if (edge.id !== edgeId) {
        return edge;
      }
      found = true;
      return {
        ...edge,
        extensions: {
          ...edge.extensions,
          'diagram-engine:annotation': annotation,
        },
      };
    }),
  };
  if (!found) {
    throw new TypeError(`Diagram edge ${edgeId} does not exist.`);
  }
  return DiagramSchema.parse(updated);
}

export function removeDiagramNode(
  diagram: Diagram,
  nodeId: StableId,
  updatedAt = new Date().toISOString(),
): Diagram {
  if (!diagram.nodes.some((node) => node.id === nodeId)) {
    throw new TypeError(`Diagram node ${nodeId} does not exist.`);
  }
  return DiagramSchema.parse({
    ...diagram,
    updatedAt,
    nodes: diagram.nodes.filter((node) => node.id !== nodeId),
    edges: diagram.edges.filter(
      (edge) => edge.sourceNodeId !== nodeId && edge.targetNodeId !== nodeId,
    ),
  });
}
