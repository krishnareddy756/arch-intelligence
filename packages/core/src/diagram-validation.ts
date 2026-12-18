import type { ArchitectureGraph, Diagram } from './domain/models.js';

export interface DiagramValidationIssue {
  code: 'GRAPH_MISMATCH' | 'UNKNOWN_COMPONENT' | 'UNKNOWN_RELATIONSHIP';
  path: (string | number)[];
  message: string;
}

export function validateDiagramAgainstGraph(
  graph: ArchitectureGraph,
  diagram: Diagram,
): DiagramValidationIssue[] {
  const issues: DiagramValidationIssue[] = [];

  if (diagram.graphId !== graph.id) {
    issues.push({
      code: 'GRAPH_MISMATCH',
      path: ['graphId'],
      message: 'Diagram references a different architecture graph.',
    });
  }

  const componentIds = new Set(graph.components.map((component) => component.id));
  const relationshipIds = new Set(graph.relationships.map((relationship) => relationship.id));

  diagram.nodes.forEach((node, nodeIndex) => {
    node.componentIds.forEach((componentId, componentIndex) => {
      if (!componentIds.has(componentId)) {
        issues.push({
          code: 'UNKNOWN_COMPONENT',
          path: ['nodes', nodeIndex, 'componentIds', componentIndex],
          message: 'Diagram node references a component that is not present in the graph.',
        });
      }
    });
  });

  diagram.edges.forEach((edge, edgeIndex) => {
    edge.relationshipIds.forEach((relationshipId, relationshipIndex) => {
      if (!relationshipIds.has(relationshipId)) {
        issues.push({
          code: 'UNKNOWN_RELATIONSHIP',
          path: ['edges', edgeIndex, 'relationshipIds', relationshipIndex],
          message: 'Diagram edge references a relationship that is not present in the graph.',
        });
      }
    });
  });

  return issues;
}
