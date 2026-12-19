import { describe, expect, it } from 'vitest';
import { DiagramSchema } from '@arch-intelligence/contracts';
import { renderDiagramPdf, renderDiagramPng, renderDiagramSvg } from '../src/export.js';
import {
  annotateDiagramNode,
  deserializeDiagram,
  diagramToMermaid,
  generateGraphDiagram,
  generateSequenceDiagram,
  generateWorkflowDiagram,
  layoutDiagram,
  moveDiagramNode,
  removeDiagramNode,
  serializeDiagram,
} from '../src/index.js';
import { createDiagramFixture } from './fixtures.js';

describe('diagram engine', () => {
  const fixture = createDiagramFixture();

  it('creates stable, contract-valid component diagrams without adding relationships', () => {
    const first = generateGraphDiagram(fixture.graph, 'component');
    const second = generateGraphDiagram(fixture.graph, 'component');

    expect(DiagramSchema.safeParse(first).success).toBe(true);
    expect(first).toEqual(second);
    expect(first.nodes.map((node) => node.componentIds[0]).sort()).toEqual(
      [...fixture.componentIds].sort(),
    );
    expect(first.edges).toHaveLength(fixture.graph.relationships.length);
    expect(first.edges[0]?.relationshipIds).toEqual([fixture.graph.relationships[0]?.id]);
    expect(first.nodes[0]?.extensions['diagram-engine:evidence-ids']).toContain(fixture.evidenceId);
  });

  it.each(['c4-context', 'c4-container', 'dependency', 'data-flow', 'uml-class'] as const)(
    'supports %s diagram transformation',
    (type) => {
      const diagram = generateGraphDiagram(fixture.graph, type);
      expect(diagram.diagramType).toBe(type);
      expect(DiagramSchema.safeParse(diagram).success).toBe(true);
    },
  );

  it('keeps UML class inventory independent of component-level relationships', () => {
    const diagram = generateGraphDiagram(fixture.graph, 'uml-class');

    expect(diagram.nodes.map((node) => node.label).sort()).toEqual(['OrdersApi', 'OrdersStore']);
    expect(diagram.edges).toEqual([]);
    expect(diagram.extensions['diagram-engine:limitations']).toContain(
      'no symbol-level relationship contract',
    );
  });

  it('requires explicit sequence messages and preserves their authored origin', () => {
    const diagram = generateSequenceDiagram(fixture.graph, {
      title: 'Illustrative request',
      participants: [
        { id: 'client', label: 'Client' },
        { id: 'api', label: 'Orders API' },
      ],
      messages: [
        {
          from: 'client',
          to: 'api',
          label: 'request orders',
          evidenceIds: [fixture.evidenceId],
        },
      ],
    });

    expect(diagram.nodes.every((node) => node.origin === 'user-authored')).toBe(true);
    expect(diagram.edges[0]?.origin).toBe('user-authored');
    expect(diagram.edges[0]?.relationshipIds).toEqual([]);
    expect(diagramToMermaid(diagram)).toContain('Client');
    expect(() =>
      generateSequenceDiagram(fixture.graph, {
        title: 'Invalid',
        participants: [{ id: 'client', label: 'Client' }],
        messages: [{ from: 'client', to: 'missing', label: 'not a graph edge' }],
      }),
    ).toThrow(/explicit messages/);
  });

  it('creates explicit RAG and agent workflow diagrams from authored steps', () => {
    const spec = {
      title: 'Example workflow',
      steps: [
        { id: 'retrieve', label: 'Retrieve documents', kind: 'retrieval' },
        { id: 'answer', label: 'Compose answer', kind: 'generation' },
      ],
      transitions: [{ from: 'retrieve', to: 'answer', label: 'context' }],
    };

    for (const type of ['rag-workflow', 'agent-workflow'] as const) {
      const diagram = generateWorkflowDiagram(fixture.graph, type, spec);
      expect(diagram.nodes.every((node) => node.origin === 'user-authored')).toBe(true);
      expect(diagram.edges[0]?.relationshipIds).toEqual([]);
      expect(diagram.diagramType).toBe(type);
    }
  });

  it('uses deterministic grid and layered layouts, including cycles', () => {
    const diagram = generateGraphDiagram(fixture.graph, 'component');
    expect(layoutDiagram(diagram, 'grid')).toEqual(layoutDiagram(diagram, 'grid'));
    expect(layoutDiagram(diagram, 'layered')).toEqual(layoutDiagram(diagram, 'layered'));

    const cycle = {
      ...diagram,
      edges: diagram.edges.map((edge) => ({
        ...edge,
        sourceNodeId: diagram.nodes[1]!.id,
        targetNodeId: diagram.nodes[0]!.id,
      })),
    };
    expect(DiagramSchema.safeParse(layoutDiagram(cycle, 'layered')).success).toBe(true);
  });

  it('serializes, deserializes, and applies local diagram edits', () => {
    const diagram = generateGraphDiagram(fixture.graph, 'component');
    const nodeId = diagram.nodes[0]!.id;
    const annotated = annotateDiagramNode(
      diagram,
      nodeId,
      'Review this component.',
      '2026-01-01T00:01:00.000Z',
    );
    const moved = moveDiagramNode(
      annotated,
      nodeId,
      { x: 440, y: 210 },
      '2026-01-01T00:02:00.000Z',
    );
    const serialized = serializeDiagram(moved);

    expect(deserializeDiagram(serialized)).toEqual(moved);
    expect(deserializeDiagram(serialized).nodes[0]?.extensions['diagram-engine:annotation']).toBe(
      'Review this component.',
    );
    expect(removeDiagramNode(moved, nodeId).nodes).toHaveLength(moved.nodes.length - 1);
    expect(() => deserializeDiagram('{not valid json')).toThrow(/valid JSON/);
  });

  it('escapes Mermaid labels and produces renderer-independent export', () => {
    const graph = {
      ...fixture.graph,
      components: fixture.graph.components.map((component, index) => ({
        ...component,
        name: index === 0 ? 'Orders "API" <demo>' : component.name,
      })),
    };
    const diagram = generateGraphDiagram(graph, 'component');
    const mermaid = diagramToMermaid(diagram);

    expect(mermaid).toContain('flowchart LR');
    expect(mermaid).toContain("Orders 'API' demo");
    expect(mermaid).not.toContain('<demo>');
    expect(mermaid).toContain(fixture.evidenceId);
  });

  it('exports SVG, PNG and PDF with graph and evidence provenance', async () => {
    const diagram = generateGraphDiagram(fixture.graph, 'component');
    const svg = renderDiagramSvg(fixture.graph, diagram);
    const png = renderDiagramPng(fixture.graph, diagram);
    const pdf = await renderDiagramPdf(fixture.graph, diagram);

    expect(svg).toContain('arch-intelligence-provenance');
    expect(svg).toContain(fixture.evidenceId);
    expect(Buffer.from(png).subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(Buffer.from(png).includes(Buffer.from(fixture.evidenceId))).toBe(true);
    expect(Buffer.from(pdf).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdf.byteLength).toBeGreaterThan(1000);
  }, 20_000);

  it('rejects exporting a diagram against a different architecture graph', () => {
    const diagram = generateGraphDiagram(fixture.graph, 'component');
    const otherGraph = {
      ...fixture.graph,
      id: `${fixture.graph.id.slice(0, -1)}${fixture.graph.id.endsWith('0') ? '1' : '0'}`,
    };
    expect(() => renderDiagramSvg(otherGraph, diagram)).toThrow(
      'must belong to the supplied architecture graph',
    );
  });
});
