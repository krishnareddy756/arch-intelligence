import { useEffect, useMemo, useState } from 'react';
import { toPng, toSvg } from 'html-to-image';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import type { Diagram, DiagramNode, Evidence, StableId } from '@arch-intelligence/contracts';
import {
  annotateDiagramEdge,
  annotateDiagramNode,
  diagramToMermaid,
  generateGraphDiagram,
  generateSequenceDiagram,
  generateWorkflowDiagram,
  layoutDiagram,
  moveDiagramNode,
  removeDiagramNode,
  type DiagramType,
} from '@arch-intelligence/diagram-engine';
import { demoAgentWorkflow, demoGraph, demoRagWorkflow, demoSequence } from './demo-graph.js';

type ElementSelection = { kind: 'node'; id: StableId } | { kind: 'edge'; id: StableId };

interface ArchitectureNodeData extends Record<string, unknown> {
  label: string;
  componentKind: string;
  origin: 'discovered' | 'user-authored';
  annotation: string;
}

type ArchitectureFlowNode = Node<ArchitectureNodeData, 'architecture'>;

const diagramOptions: { value: DiagramType; label: string; group: string }[] = [
  { value: 'c4-context', label: 'C4 · Context', group: 'Architecture' },
  { value: 'c4-container', label: 'C4 · Container', group: 'Architecture' },
  { value: 'component', label: 'Component map', group: 'Architecture' },
  { value: 'dependency', label: 'Dependencies', group: 'Architecture' },
  { value: 'uml-class', label: 'UML · Class inventory', group: 'Code structure' },
  { value: 'data-flow', label: 'Data flow', group: 'Flows' },
  { value: 'sequence', label: 'Sequence · Example', group: 'Illustrative authored views' },
  { value: 'rag-workflow', label: 'RAG workflow · Example', group: 'Illustrative authored views' },
  {
    value: 'agent-workflow',
    label: 'Agent workflow · Example',
    group: 'Illustrative authored views',
  },
];

function extensionText(extensions: Record<string, unknown>, key: string): string {
  const value = extensions[key];
  return typeof value === 'string' ? value : '';
}

function evidenceIdsFrom(extensions: Record<string, unknown>): StableId[] {
  const value = extensions['diagram-engine:evidence-ids'];
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? (value as StableId[])
    : [];
}

function componentKind(node: DiagramNode, graph: typeof demoGraph): string {
  const explicit = extensionText(node.extensions, 'diagram-engine:component-kind');
  if (explicit.length > 0) {
    return explicit;
  }
  const step = extensionText(node.extensions, 'diagram-engine:step-kind');
  if (step.length > 0) {
    return step;
  }
  const component = graph.components.find((item) => node.componentIds.includes(item.id));
  return (
    component?.kind ?? (node.origin === 'user-authored' ? 'authored step' : 'architecture node')
  );
}

function toFlowNodes(diagram: Diagram, graph: typeof demoGraph): ArchitectureFlowNode[] {
  return diagram.nodes.map((node) => ({
    id: node.id,
    type: 'architecture',
    position: { ...node.position },
    data: {
      label: node.label,
      componentKind: componentKind(node, graph),
      origin: node.origin,
      annotation: extensionText(node.extensions, 'diagram-engine:annotation'),
    },
  }));
}

function toFlowEdges(diagram: Diagram): Edge[] {
  return diagram.edges.map((edge) => ({
    id: edge.id,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    type: 'smoothstep',
    label: edge.label,
    labelStyle: { fill: '#9eabc0', fontSize: 11 },
    style: { stroke: '#546783', strokeWidth: 1.6 },
    animated: false,
  }));
}

function makeDiagram(type: DiagramType): Diagram {
  if (type === 'sequence') {
    return generateSequenceDiagram(demoGraph, demoSequence);
  }
  if (type === 'rag-workflow' || type === 'agent-workflow') {
    return generateWorkflowDiagram(
      demoGraph,
      type,
      type === 'rag-workflow' ? demoRagWorkflow : demoAgentWorkflow,
    );
  }
  return generateGraphDiagram(demoGraph, type);
}

function ArchitectureNode({ data, selected }: NodeProps<ArchitectureFlowNode>) {
  return (
    <div className={`architecture-node${selected ? ' is-selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <span className="node-kind">{data.componentKind}</span>
      <strong>{data.label}</strong>
      {data.annotation.length > 0 && <span className="node-annotation">{data.annotation}</span>}
      {data.origin === 'user-authored' && <span className="node-origin">authored example</span>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function downloadDataUrl(dataUrl: string, fileName: string): void {
  const anchor = document.createElement('a');
  anchor.href = dataUrl;
  anchor.download = fileName;
  anchor.click();
}

function evidenceLocation(evidence: Evidence): string {
  if (evidence.locator.kind === 'source-range') {
    return `Line ${evidence.locator.range.start.line}, column ${evidence.locator.range.start.column + 1}`;
  }
  if (evidence.locator.kind === 'source-file') {
    return 'File-level reference';
  }
  if (evidence.locator.kind === 'git-revision') {
    return evidence.locator.path ?? evidence.locator.revision;
  }
  if (evidence.locator.kind === 'external-reference') {
    return evidence.locator.uri;
  }
  return evidence.locator.field ?? 'User-provided reference';
}

function evidencePath(evidence: Evidence | undefined): string | undefined {
  if (evidence === undefined) {
    return undefined;
  }
  const locator = evidence.locator;
  if (locator.kind === 'source-range' || locator.kind === 'source-file') {
    return demoGraph.sourceFiles.find((file) => file.id === locator.sourceFileId)?.path;
  }
  return undefined;
}

export function App() {
  const nodeTypes = useMemo(() => ({ architecture: ArchitectureNode }), []);
  const [diagramType, setDiagramType] = useState<DiagramType>('component');
  const [diagram, setDiagram] = useState<Diagram>(() => makeDiagram('component'));
  const [canvasNodes, setCanvasNodes, onNodesChange] = useNodesState<ArchitectureFlowNode>(
    toFlowNodes(diagram, demoGraph),
  );
  const [canvasEdges, setCanvasEdges, onEdgesChange] = useEdgesState(toFlowEdges(diagram));
  const [selection, setSelection] = useState<ElementSelection | null>(null);
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<StableId | null>(null);
  const [search, setSearch] = useState('');
  const [annotationDraft, setAnnotationDraft] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    setCanvasNodes(toFlowNodes(diagram, demoGraph));
    setCanvasEdges(toFlowEdges(diagram));
  }, [diagram, setCanvasEdges, setCanvasNodes]);

  useEffect(() => {
    if (selection === null) {
      setAnnotationDraft('');
      return;
    }
    if (selection.kind === 'node') {
      const node = diagram.nodes.find((item) => item.id === selection.id);
      setAnnotationDraft(
        node === undefined ? '' : extensionText(node.extensions, 'diagram-engine:annotation'),
      );
      return;
    }
    const edge = diagram.edges.find((item) => item.id === selection.id);
    setAnnotationDraft(
      edge === undefined ? '' : extensionText(edge.extensions, 'diagram-engine:annotation'),
    );
  }, [diagram, selection]);

  const normalizedSearch = search.trim().toLocaleLowerCase();
  const matchingNodeIds = useMemo(
    () =>
      new Set(
        canvasNodes
          .filter((node) =>
            `${node.data.label} ${node.data.componentKind}`
              .toLocaleLowerCase()
              .includes(normalizedSearch),
          )
          .map((node) => node.id),
      ),
    [canvasNodes, normalizedSearch],
  );
  const matchingEdgeIds = useMemo(
    () =>
      new Set(
        canvasEdges
          .filter((edge) =>
            String(edge.label ?? '')
              .toLocaleLowerCase()
              .includes(normalizedSearch),
          )
          .map((edge) => edge.id),
      ),
    [canvasEdges, normalizedSearch],
  );
  const visibleNodeIds = useMemo(() => {
    if (normalizedSearch.length === 0) {
      return new Set(canvasNodes.map((node) => node.id));
    }
    const visible = new Set(matchingNodeIds);
    for (const edge of canvasEdges) {
      if (matchingEdgeIds.has(edge.id)) {
        visible.add(edge.source);
        visible.add(edge.target);
      }
    }
    return visible;
  }, [canvasNodes, canvasEdges, matchingEdgeIds, matchingNodeIds, normalizedSearch]);
  const filteredNodes = useMemo(
    () =>
      canvasNodes.map((node) => ({
        ...node,
        hidden: !visibleNodeIds.has(node.id),
      })),
    [canvasNodes, visibleNodeIds],
  );
  const filteredEdges = useMemo(
    () =>
      canvasEdges.map((edge) => ({
        ...edge,
        hidden:
          !visibleNodeIds.has(edge.source) ||
          !visibleNodeIds.has(edge.target) ||
          (normalizedSearch.length > 0 &&
            !matchingEdgeIds.has(edge.id) &&
            !matchingNodeIds.has(edge.source) &&
            !matchingNodeIds.has(edge.target)),
      })),
    [canvasEdges, matchingEdgeIds, matchingNodeIds, normalizedSearch, visibleNodeIds],
  );

  const selectedNode =
    selection?.kind === 'node' ? diagram.nodes.find((item) => item.id === selection.id) : undefined;
  const selectedEdge =
    selection?.kind === 'edge' ? diagram.edges.find((item) => item.id === selection.id) : undefined;
  const selectedComponent =
    selectedNode === undefined
      ? undefined
      : demoGraph.components.find((component) => selectedNode.componentIds.includes(component.id));
  const selectedEvidence =
    selectedEvidenceId === null
      ? undefined
      : demoGraph.evidence.find((item) => item.id === selectedEvidenceId);
  const selectionEvidenceIds = selectedNode
    ? evidenceIdsFrom(selectedNode.extensions)
    : selectedEdge
      ? evidenceIdsFrom(selectedEdge.extensions)
      : (selectedComponent?.provenance.evidenceIds ?? []);
  const activeSection =
    diagramType === 'dependency'
      ? 'dependencies'
      : diagramType === 'uml-class'
        ? 'symbols'
        : 'overview';

  const changeDiagram = (type: DiagramType) => {
    setErrorMessage('');
    setDiagramType(type);
    setDiagram(makeDiagram(type));
    setSelection(null);
    setSelectedEvidenceId(null);
    setStatusMessage(
      `Showing ${diagramOptions.find((option) => option.value === type)?.label ?? type}.`,
    );
  };

  const updateAnnotation = () => {
    if (selection === null) {
      return;
    }
    try {
      setDiagram((current) =>
        selection.kind === 'node'
          ? annotateDiagramNode(current, selection.id, annotationDraft)
          : annotateDiagramEdge(current, selection.id, annotationDraft),
      );
      setStatusMessage('Annotation saved to this local diagram view.');
      setErrorMessage('');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save this annotation.');
    }
  };

  const applyLayout = (layout: 'grid' | 'layered') => {
    setDiagram((current) => ({
      ...layoutDiagram(current, layout),
      updatedAt: new Date().toISOString(),
    }));
    setStatusMessage(`${layout === 'grid' ? 'Grid' : 'Layered'} layout applied to this view.`);
  };

  const selectDiagramFromSidebar = (type: DiagramType) => {
    const nextDiagram = makeDiagram(type);
    setDiagramType(type);
    setDiagram(nextDiagram);
    setSelection(null);
    setSelectedEvidenceId(null);
    setErrorMessage('');
  };

  const exportImage = async (format: 'svg' | 'png') => {
    const viewport = document.querySelector<HTMLElement>('.react-flow__viewport');
    if (viewport === null) {
      setErrorMessage('The architecture canvas is not ready to export.');
      return;
    }
    try {
      const options = { backgroundColor: '#0b111c', cacheBust: true };
      const dataUrl =
        format === 'svg' ? await toSvg(viewport, options) : await toPng(viewport, options);
      downloadDataUrl(dataUrl, `architecture-${diagramType}.${format}`);
      setStatusMessage(`${format.toUpperCase()} export prepared.`);
      setErrorMessage('');
    } catch {
      setErrorMessage(`Could not export the current diagram as ${format.toUpperCase()}.`);
    }
  };

  const copyMermaid = async () => {
    try {
      await navigator.clipboard.writeText(diagramToMermaid(diagram));
      setStatusMessage('Mermaid source copied to the clipboard.');
      setErrorMessage('');
    } catch {
      setErrorMessage('Clipboard access is unavailable. Try exporting the diagram as an image.');
    }
  };

  const showSourceReference = (evidenceId: StableId) => {
    setSelectedEvidenceId(evidenceId);
    setStatusMessage(
      'Showing the selected evidence locator. Example source contents are not loaded.',
    );
  };

  const selectedLabel = selectedNode?.label ?? selectedEdge?.label ?? '';
  const selectedAnnotation =
    selectedNode !== undefined || selectedEdge !== undefined ? annotationDraft : '';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Arch Intelligence home">
          <span className="brand-mark">A</span>
          <span>
            <strong>Arch Intelligence</strong>
            <small>Architecture workspace</small>
          </span>
        </a>

        <div className="workspace-label">WORKSPACE</div>
        <button
          className={`nav-item${activeSection === 'overview' ? ' active' : ''}`}
          onClick={() => selectDiagramFromSidebar('component')}
        >
          <span className="nav-glyph">◈</span> Overview
        </button>
        <button
          className={`nav-item${activeSection === 'symbols' ? ' active' : ''}`}
          onClick={() => selectDiagramFromSidebar('uml-class')}
        >
          <span className="nav-glyph">▤</span> Code structure
        </button>
        <button
          className={`nav-item${activeSection === 'dependencies' ? ' active' : ''}`}
          onClick={() => selectDiagramFromSidebar('dependency')}
        >
          <span className="nav-glyph">⇢</span> Dependencies
        </button>

        <div className="sidebar-section-heading">
          <span>COMPONENTS</span>
          <span className="count-pill">{demoGraph.components.length}</span>
        </div>
        <div className="component-list">
          {demoGraph.components.map((component) => (
            <button
              className="component-link"
              key={component.id}
              onClick={() => {
                if (diagram.diagramType !== 'component') {
                  const componentDiagram = makeDiagram('component');
                  setDiagramType('component');
                  setDiagram(componentDiagram);
                  setSelection(null);
                  const componentNode = componentDiagram.nodes.find((item) =>
                    item.componentIds.includes(component.id),
                  );
                  if (componentNode !== undefined) {
                    setSelection({ kind: 'node', id: componentNode.id });
                  }
                  return;
                }
                const node = diagram.nodes.find((item) => item.componentIds.includes(component.id));
                if (node !== undefined) {
                  setSelection({ kind: 'node', id: node.id });
                }
              }}
            >
              <span className="component-dot" />
              <span>{component.name}</span>
              <small>{component.kind}</small>
            </button>
          ))}
        </div>

        <div className="sidebar-footer">
          <span className="fixture-indicator" />
          <span>
            <strong>Illustrative fixture</strong>
            <small>Not a live repository scan</small>
          </span>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-separator">/</span>
            <strong>Architecture</strong>
          </div>
          <div className="topbar-actions">
            <span className="demo-badge">
              <span /> DEMO DATA
            </span>
            <button className="avatar-button" aria-label="Local demo profile">
              D
            </button>
          </div>
        </header>

        <section className="workspace">
          <div className="page-heading">
            <div>
              <div className="eyebrow">ARCHITECTURE EXPLORER</div>
              <h1>Architecture overview</h1>
              <p>Explore a controlled graph fixture. No repository has been analyzed.</p>
            </div>
            <div className="revision-chip">
              <span /> Fixture revision <code>illustrative-v1</code>
            </div>
          </div>

          <div className="fixture-notice" role="note">
            <span className="notice-icon">i</span>
            <span>
              <strong>Illustrative data only.</strong> Component names, paths, and relationships
              below are mock examples, not analysis results.
            </span>
            <button
              aria-label="Dismiss fixture notice"
              onClick={(event) => event.currentTarget.parentElement?.remove()}
            >
              ×
            </button>
          </div>

          <section className="summary-grid" aria-label="Fixture overview">
            <article className="summary-card">
              <span className="summary-icon purple">◈</span>
              <div>
                <small>Components</small>
                <strong>{demoGraph.components.length}</strong>
              </div>
              <span className="summary-foot">illustrative entities</span>
            </article>
            <article className="summary-card">
              <span className="summary-icon blue">⇢</span>
              <div>
                <small>Relationships</small>
                <strong>{demoGraph.relationships.length}</strong>
              </div>
              <span className="summary-foot">fixture links</span>
            </article>
            <article className="summary-card">
              <span className="summary-icon green">⌕</span>
              <div>
                <small>Evidence refs</small>
                <strong>{demoGraph.evidence.length}</strong>
              </div>
              <span className="summary-foot">example locators</span>
            </article>
            <article className="summary-card health-card">
              <span className="summary-icon amber">◇</span>
              <div>
                <small>Data source</small>
                <strong>Local fixture</strong>
              </div>
              <span className="summary-foot">no network or scan</span>
            </article>
          </section>

          <section className="diagram-panel">
            <div className="diagram-toolbar">
              <div className="diagram-title">
                <h2>Architecture canvas</h2>
                <span className="live-dot" /> <small>Editable view</small>
              </div>
              <div className="toolbar-controls">
                <label className="diagram-select-label" htmlFor="diagram-type">
                  View
                </label>
                <select
                  id="diagram-type"
                  aria-label="Diagram type"
                  value={diagramType}
                  onChange={(event) => changeDiagram(event.target.value as DiagramType)}
                >
                  {['Architecture', 'Code structure', 'Flows', 'Illustrative authored views'].map(
                    (group) => (
                      <optgroup key={group} label={group}>
                        {diagramOptions
                          .filter((option) => option.group === group)
                          .map((option) => (
                            <option value={option.value} key={option.value}>
                              {option.label}
                            </option>
                          ))}
                      </optgroup>
                    ),
                  )}
                </select>
                <div className="toolbar-divider" />
                <button
                  className="tool-button"
                  onClick={() => void copyMermaid()}
                  aria-label="Copy Mermaid source"
                >
                  Mermaid
                </button>
                <button
                  className="tool-button"
                  onClick={() => applyLayout('layered')}
                  aria-label="Arrange diagram in layers"
                >
                  Arrange
                </button>
                <button
                  className="tool-button"
                  onClick={() => applyLayout('grid')}
                  aria-label="Arrange diagram in a grid"
                >
                  Grid
                </button>
                <button
                  className="tool-button"
                  onClick={() => void exportImage('svg')}
                  aria-label="Export SVG"
                >
                  SVG
                </button>
                <button
                  className="primary-button"
                  onClick={() => void exportImage('png')}
                  aria-label="Export PNG"
                >
                  Export PNG
                </button>
              </div>
            </div>

            <div className="canvas-toolbar">
              <label className="search-field">
                <span aria-hidden="true">⌕</span>
                <input
                  aria-label="Search diagram"
                  placeholder="Search components or relationships..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <kbd>/</kbd>
              </label>
              <div className="canvas-hint">
                <span className="mouse-icon">↔</span> Drag nodes to arrange · Select to inspect
              </div>
            </div>

            <div className="canvas-layout">
              <div className="flow-area" aria-label="Interactive architecture canvas">
                {diagram.nodes.length === 0 ? (
                  <div className="empty-canvas">
                    <span className="empty-icon">◇</span>
                    <strong>No authored steps yet</strong>
                    <p>
                      This view uses explicit example steps. The engine does not infer a sequence or
                      workflow from dependencies.
                    </p>
                  </div>
                ) : (
                  <ReactFlow
                    nodes={filteredNodes}
                    edges={filteredEdges}
                    nodeTypes={nodeTypes}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onNodeClick={(_event, node) =>
                      setSelection({ kind: 'node', id: node.id as StableId })
                    }
                    onEdgeClick={(_event, edge) =>
                      setSelection({ kind: 'edge', id: edge.id as StableId })
                    }
                    onPaneClick={() => setSelection(null)}
                    onNodeDragStop={(_event, node) => {
                      try {
                        setDiagram((current) =>
                          moveDiagramNode(current, node.id as StableId, node.position),
                        );
                      } catch (error) {
                        setErrorMessage(
                          error instanceof Error
                            ? error.message
                            : 'Could not move this diagram node.',
                        );
                      }
                    }}
                    fitView
                    fitViewOptions={{ padding: 0.22 }}
                    minZoom={0.25}
                    maxZoom={1.8}
                    aria-label={`${diagram.title} diagram`}
                  >
                    <Background
                      variant={BackgroundVariant.Dots}
                      gap={22}
                      size={1}
                      color="#1e293b"
                    />
                    <Controls position="bottom-left" showInteractive={false} />
                    <MiniMap
                      position="bottom-right"
                      pannable
                      zoomable
                      nodeColor={(node) => (node.type === 'architecture' ? '#7356d8' : '#52637d')}
                      maskColor="rgba(8, 13, 22, 0.68)"
                    />
                  </ReactFlow>
                )}
              </div>

              <aside className="detail-panel" aria-label="Diagram details">
                <div className="detail-header">
                  <div>
                    <span className="eyebrow">INSPECTOR</span>
                    <h3>{selectedLabel || 'Diagram details'}</h3>
                  </div>
                  {selection && (
                    <button
                      className="icon-button"
                      aria-label="Clear selection"
                      onClick={() => setSelection(null)}
                    >
                      ×
                    </button>
                  )}
                </div>

                {selection === null ? (
                  <div className="detail-empty">
                    <span className="detail-empty-mark">⌖</span>
                    <strong>Select a node or edge</strong>
                    <p>Inspect fixture metadata, provenance, and source locators.</p>
                  </div>
                ) : (
                  <div className="detail-content">
                    <div className="detail-type">
                      {selection.kind === 'node' ? 'DIAGRAM NODE' : 'RELATIONSHIP'}
                    </div>
                    {selectedNode && (
                      <>
                        <div className="detail-row">
                          <span>Kind</span>
                          <strong>{componentKind(selectedNode, demoGraph)}</strong>
                        </div>
                        <div className="detail-row">
                          <span>Origin</span>
                          <strong>
                            {selectedNode.origin === 'discovered'
                              ? 'Graph-derived fixture'
                              : 'User-authored example'}
                          </strong>
                        </div>
                        {selectedComponent && (
                          <p className="component-description">{selectedComponent.description}</p>
                        )}
                      </>
                    )}
                    {selectedEdge && (
                      <>
                        <div className="detail-row">
                          <span>Origin</span>
                          <strong>
                            {selectedEdge.origin === 'discovered'
                              ? 'Graph-derived fixture'
                              : 'User-authored example'}
                          </strong>
                        </div>
                        <div className="detail-row">
                          <span>Evidence links</span>
                          <strong>{evidenceIdsFrom(selectedEdge.extensions).length}</strong>
                        </div>
                      </>
                    )}

                    <div className="detail-subheading">
                      ANNOTATION <span>LOCAL EDIT</span>
                    </div>
                    <textarea
                      aria-label="Diagram annotation"
                      placeholder="Add a note to this diagram item..."
                      value={selectedAnnotation}
                      onChange={(event) => setAnnotationDraft(event.target.value)}
                      rows={3}
                    />
                    <button className="save-note-button" onClick={updateAnnotation}>
                      Save annotation
                    </button>
                    {selectedNode && (
                      <button
                        className="remove-node-button"
                        onClick={() => {
                          try {
                            setDiagram((current) => removeDiagramNode(current, selectedNode.id));
                            setSelection(null);
                            setStatusMessage('Node removed from this local diagram view only.');
                          } catch (error) {
                            setErrorMessage(
                              error instanceof Error
                                ? error.message
                                : 'Could not remove this node.',
                            );
                          }
                        }}
                      >
                        Remove from diagram
                      </button>
                    )}

                    <div className="detail-subheading evidence-heading">
                      EVIDENCE REFERENCES <span>{selectionEvidenceIds.length}</span>
                    </div>
                    {selectionEvidenceIds.length === 0 ? (
                      <p className="muted-copy">
                        No graph evidence is attached to this authored example.
                      </p>
                    ) : (
                      <div className="evidence-list">
                        {selectionEvidenceIds.map((evidenceId) => {
                          const item = demoGraph.evidence.find(
                            (record) => record.id === evidenceId,
                          );
                          const filePath = evidencePath(item);
                          return (
                            <button
                              className={`evidence-card${selectedEvidenceId === evidenceId ? ' selected' : ''}`}
                              key={evidenceId}
                              onClick={() => showSourceReference(evidenceId)}
                            >
                              <span className="evidence-mark">⌕</span>
                              <span>
                                <strong>{filePath ?? 'Example reference'}</strong>
                                <small>{item ? evidenceLocation(item) : 'Fixture evidence'}</small>
                              </span>
                              <span className="evidence-chevron">›</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {selectedEvidence && (
                      <div className="source-preview" role="status">
                        <span className="eyebrow">SOURCE LOCATOR · FIXTURE</span>
                        <strong>
                          {evidencePath(selectedEvidence) ?? evidenceLocation(selectedEvidence)}
                        </strong>
                        <p>
                          Example path and location only. Source content is not loaded in this UI.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <div className="detail-footer">
                  <span className="lock-mark">◇</span>
                  Edits are local to this view. The architecture graph is unchanged.
                </div>
              </aside>
            </div>
          </section>

          <footer className="workspace-footer">
            <span>
              ARCH INTELLIGENCE <span className="footer-dot">·</span> VISUALIZATION PREVIEW
            </span>
            <span>
              Renderer-independent diagrams <span className="footer-dot">·</span> No repository
              connection
            </span>
          </footer>
        </section>
      </main>

      {(statusMessage || errorMessage) && (
        <div
          className={`toast${errorMessage ? ' toast-error' : ''}`}
          role={errorMessage ? 'alert' : 'status'}
        >
          <span>{errorMessage || statusMessage}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => {
              setErrorMessage('');
              setStatusMessage('');
            }}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
