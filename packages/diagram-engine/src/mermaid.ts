import { DiagramSchema, type Diagram, type DiagramNode } from '@arch-intelligence/contracts';

function mermaidText(value: string): string {
  return value
    .replace(/[\r\n]+/g, ' ')
    .replace(/["\\`]/g, "'")
    .replace(/[<>]/g, '')
    .replace(/\|/g, '/')
    .trim();
}

function escaped(value: string): string {
  return mermaidText(value).replace(/&/g, '&amp;').replace(/\[/g, '(').replace(/\]/g, ')');
}

function renderFlowchart(diagram: Diagram, nodes: readonly DiagramNode[]): string {
  const nodeTokens = new Map(
    [...nodes]
      .sort((left, right) => left.id.localeCompare(right.id))
      .map((node, index) => [node.id, `n${index + 1}`]),
  );
  const lines = ['flowchart LR'];
  for (const node of nodes) {
    const token = nodeTokens.get(node.id);
    if (token !== undefined) {
      lines.push(`  ${token}["${escaped(node.label)}"]`);
    }
  }
  for (const edge of diagram.edges) {
    const source = nodeTokens.get(edge.sourceNodeId);
    const target = nodeTokens.get(edge.targetNodeId);
    if (source !== undefined && target !== undefined) {
      const label = edge.label === undefined ? '' : `|${escaped(edge.label)}|`;
      lines.push(`  ${source} -->${label} ${target}`);
    }
  }
  return lines.join('\n');
}

export function diagramToMermaid(input: Diagram): string {
  const diagram = DiagramSchema.parse(input);
  const nodes = [...diagram.nodes].sort((left, right) => left.id.localeCompare(right.id));

  if (diagram.diagramType === 'sequence') {
    const tokens = new Map(nodes.map((node, index) => [node.id, `p${index + 1}`]));
    const lines = ['sequenceDiagram'];
    for (const node of nodes) {
      const token = tokens.get(node.id);
      if (token !== undefined) {
        lines.push(`  participant ${token} as ${escaped(node.label)}`);
      }
    }
    for (const edge of diagram.edges) {
      const source = tokens.get(edge.sourceNodeId);
      const target = tokens.get(edge.targetNodeId);
      if (source !== undefined && target !== undefined) {
        lines.push(`  ${source}->>${target}: ${escaped(edge.label ?? '')}`);
      }
    }
    return lines.join('\n');
  }

  if (diagram.diagramType === 'uml-class') {
    const tokens = new Map(nodes.map((node, index) => [node.id, `Class${index + 1}`]));
    const lines = ['classDiagram'];
    for (const node of nodes) {
      const token = tokens.get(node.id);
      if (token !== undefined) {
        lines.push(`  class ${token}["${escaped(node.label)}"]`);
      }
    }
    return lines.join('\n');
  }

  return renderFlowchart(diagram, nodes);
}
