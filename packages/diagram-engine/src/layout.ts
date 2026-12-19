import type { Diagram, DiagramNode, StableId } from '@arch-intelligence/contracts';

const HORIZONTAL_GAP = 300;
const VERTICAL_GAP = 190;
const START_X = 100;
const START_Y = 90;

function gridPositions(nodes: readonly DiagramNode[]): Map<StableId, { x: number; y: number }> {
  const sorted = [...nodes].sort((left, right) => left.id.localeCompare(right.id));
  return new Map(
    sorted.map((node, index) => [
      node.id,
      {
        x: START_X + (index % 3) * HORIZONTAL_GAP,
        y: START_Y + Math.floor(index / 3) * VERTICAL_GAP,
      },
    ]),
  );
}

function layeredPositions(diagram: Diagram): Map<StableId, { x: number; y: number }> {
  const nodes = [...diagram.nodes].sort((left, right) => left.id.localeCompare(right.id));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const ranks = new Map(nodes.map((node) => [node.id, 0]));
  const edges = [...diagram.edges]
    .filter((edge) => nodeIds.has(edge.sourceNodeId) && nodeIds.has(edge.targetNodeId))
    .sort((left, right) => left.id.localeCompare(right.id));

  for (let pass = 0; pass < nodes.length; pass += 1) {
    let changed = false;
    for (const edge of edges) {
      const sourceRank = ranks.get(edge.sourceNodeId) ?? 0;
      const targetRank = ranks.get(edge.targetNodeId) ?? 0;
      if (targetRank < sourceRank + 1) {
        ranks.set(edge.targetNodeId, sourceRank + 1);
        changed = true;
      }
    }
    if (!changed) {
      break;
    }
  }

  const layers = new Map<number, DiagramNode[]>();
  for (const node of nodes) {
    const rank = ranks.get(node.id) ?? 0;
    const layer = layers.get(rank) ?? [];
    layer.push(node);
    layers.set(rank, layer);
  }

  const positions = new Map<StableId, { x: number; y: number }>();
  for (const [rank, layer] of [...layers.entries()].sort(([left], [right]) => left - right)) {
    layer.sort((left, right) => left.id.localeCompare(right.id));
    layer.forEach((node, index) => {
      positions.set(node.id, {
        x: START_X + rank * HORIZONTAL_GAP,
        y: START_Y + index * VERTICAL_GAP,
      });
    });
  }
  return positions;
}

export function layoutDiagram(diagram: Diagram, layout: 'grid' | 'layered' = 'layered'): Diagram {
  const positions = layout === 'grid' ? gridPositions(diagram.nodes) : layeredPositions(diagram);
  return {
    ...diagram,
    nodes: diagram.nodes.map((node) => ({
      ...node,
      position: positions.get(node.id) ?? node.position,
    })),
  };
}
