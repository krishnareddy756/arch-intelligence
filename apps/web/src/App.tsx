import { useEffect, useMemo, useState, type FormEvent } from 'react';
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
import {
  type ArchitectureGraph,
  type Diagram,
  type Evidence,
  type StableId,
} from '@arch-intelligence/contracts';
import {
  annotateDiagramEdge,
  annotateDiagramNode,
  layoutDiagram,
  moveDiagramNode,
  removeDiagramNode,
  type GraphDiagramType,
} from '@arch-intelligence/diagram-engine';
import api, {
  ApiError,
  type Analysis,
  type ArchitectureAnswer,
  type GitComparison,
  type HistoryItem,
  type Monitoring,
  type Project,
  type Repository,
} from './api.js';

type ElementSelection = { kind: 'node'; id: StableId } | { kind: 'edge'; id: StableId };

interface ArchitectureNodeData extends Record<string, unknown> {
  label: string;
  componentKind: string;
  annotation: string;
}

type ArchitectureFlowNode = Node<ArchitectureNodeData, 'architecture'>;

const diagramOptions: { value: GraphDiagramType; label: string; group: string }[] = [
  { value: 'c4-context', label: 'C4 · Context', group: 'Architecture' },
  { value: 'c4-container', label: 'C4 · Container', group: 'Architecture' },
  { value: 'component', label: 'Component map', group: 'Architecture' },
  { value: 'dependency', label: 'Dependencies', group: 'Architecture' },
  { value: 'uml-class', label: 'UML · Class inventory', group: 'Code structure' },
  { value: 'data-flow', label: 'Data flow', group: 'Flows' },
];

function extensionText(extensions: Record<string, unknown>, key: string): string {
  const value = extensions[key];
  return typeof value === 'string' ? value : '';
}

function evidenceIdsFrom(extensions: Record<string, unknown>): StableId[] {
  const value = extensions['diagram-engine:evidence-ids'];
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : [];
}

function componentKind(node: Diagram['nodes'][number], graph: ArchitectureGraph): string {
  const explicit = extensionText(node.extensions, 'diagram-engine:component-kind');
  if (explicit.length > 0) {
    return explicit;
  }
  return (
    graph.components.find((component) => node.componentIds.includes(component.id))?.kind ??
    'architecture node'
  );
}

function toFlowNodes(diagram: Diagram, graph: ArchitectureGraph): ArchitectureFlowNode[] {
  return diagram.nodes.map((node) => ({
    id: node.id,
    type: 'architecture',
    position: { ...node.position },
    data: {
      label: node.label,
      componentKind: componentKind(node, graph),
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
  }));
}

function ArchitectureNode({ data, selected }: NodeProps<ArchitectureFlowNode>) {
  return (
    <div className={`architecture-node${selected ? ' is-selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <span className="node-kind">{data.componentKind}</span>
      <strong>{data.label}</strong>
      {data.annotation.length > 0 && <span className="node-annotation">{data.annotation}</span>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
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

function evidencePath(
  evidence: Evidence | undefined,
  graph: ArchitectureGraph,
): string | undefined {
  const locator = evidence?.locator;
  if (
    locator === undefined ||
    (locator.kind !== 'source-file' && locator.kind !== 'source-range')
  ) {
    return undefined;
  }
  return graph.sourceFiles.find((file) => file.id === locator.sourceFileId)?.path;
}

function isGraphDiagramType(value: string): value is GraphDiagramType {
  return diagramOptions.some((option) => option.value === value);
}

function App() {
  const nodeTypes = useMemo(() => ({ architecture: ArchitectureNode }), []);
  const [projects, setProjects] = useState<Project[]>([]);
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [projectId, setProjectId] = useState('');
  const [repositoryId, setRepositoryId] = useState<StableId | ''>('');
  const [graph, setGraph] = useState<ArchitectureGraph | null>(null);
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [diagramType, setDiagramType] = useState<GraphDiagramType>('component');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [repositoryPath, setRepositoryPath] = useState('');
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState<ElementSelection | null>(null);
  const [annotationDraft, setAnnotationDraft] = useState('');
  const [question, setQuestion] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatMessages, setChatMessages] = useState<
    { role: 'user' | 'assistant'; text: string; answer?: ArchitectureAnswer }[]
  >([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [baselineRef, setBaselineRef] = useState('main');
  const [currentRef, setCurrentRef] = useState('HEAD');
  const [gitComparison, setGitComparison] = useState<GitComparison | null>(null);
  const [gitRemote, setGitRemote] = useState('origin');
  const [gitBranch, setGitBranch] = useState('main');
  const [gitFetchConsent, setGitFetchConsent] = useState(false);
  const [decisionTitle, setDecisionTitle] = useState('');
  const [decisionContext, setDecisionContext] = useState('');
  const [decisionText, setDecisionText] = useState('');
  const [decisionConsequences, setDecisionConsequences] = useState('');
  const [decisionEvidenceIds, setDecisionEvidenceIds] = useState('');
  const [monitoring, setMonitoring] = useState<Monitoring | null>(null);
  const [analysisHistory, setAnalysisHistory] = useState<HistoryItem[]>([]);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const [projectResponse, repositoryResponse] = await Promise.all([
          api.listProjects(),
          api.listRepositories(),
        ]);
        if (!active) {
          return;
        }
        setProjects(projectResponse.projects);
        setRepositories(repositoryResponse.repositories);
        const firstProject = projectResponse.projects[0];
        setProjectId(firstProject?.id ?? '');
      } catch (error) {
        if (active) {
          setErrorMessage(error instanceof Error ? error.message : 'Could not load local data.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (projectId.length === 0) {
      setRepositoryId('');
      setRepositories([]);
      return;
    }
    let active = true;
    void api
      .listRepositories(projectId)
      .then(({ repositories: nextRepositories }) => {
        if (!active) {
          return;
        }
        setRepositories(nextRepositories);
        setRepositoryId((current) =>
          nextRepositories.some((repository) => repository.id === current)
            ? current
            : (nextRepositories[0]?.id ?? ''),
        );
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(error instanceof Error ? error.message : 'Could not load repositories.');
        }
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  useEffect(() => {
    if (repositoryId === '') {
      setMonitoring(null);
      setAnalysisHistory([]);
      return;
    }
    setMonitoring(null);
    setAnalysisHistory([]);
    let active = true;
    void Promise.all([api.getMonitoring(repositoryId), api.getHistory(repositoryId)])
      .then(([monitorResponse, historyResponse]) => {
        if (active) {
          setMonitoring(monitorResponse.monitoring);
          setAnalysisHistory(historyResponse.history);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(error instanceof Error ? error.message : 'Could not load monitoring.');
        }
      });
    return () => {
      active = false;
    };
  }, [repositoryId]);

  useEffect(() => {
    if (repositoryId === '' || monitoring?.enabled !== true) {
      return;
    }
    let active = true;
    const timer = window.setInterval(() => {
      void Promise.all([api.getMonitoring(repositoryId), api.getHistory(repositoryId)])
        .then(([monitorResponse, historyResponse]) => {
          if (active) {
            setMonitoring(monitorResponse.monitoring);
            setAnalysisHistory(historyResponse.history);
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setErrorMessage(
              error instanceof Error ? error.message : 'Could not refresh monitoring.',
            );
          }
        });
    }, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [monitoring?.enabled, repositoryId]);

  useEffect(() => {
    if (repositoryId === '') {
      setGraph(null);
      setDiagram(null);
      setAnalysis(null);
      return;
    }
    let active = true;
    setGraph(null);
    setDiagram(null);
    setSelection(null);
    void (async () => {
      try {
        const { graph: nextGraph } = await api.getLatestGraph(repositoryId);
        if (!active) {
          return;
        }
        setGraph(nextGraph);
        const { diagram: nextDiagram } = await api.getDiagram(nextGraph.id, diagramType);
        if (active) {
          setDiagram(nextDiagram);
        }
      } catch (error) {
        if (!active) {
          return;
        }
        if (!(error instanceof ApiError && error.status === 404)) {
          setErrorMessage(error instanceof Error ? error.message : 'Could not load architecture.');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [diagramType, repositoryId]);

  useEffect(() => {
    if (analysis?.status !== 'running') {
      return;
    }
    let active = true;
    let timeout: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const { analysis: current } = await api.getAnalysis(analysis.id);
        if (!active) {
          return;
        }
        setAnalysis(current);
        if (current.status === 'completed' || current.status === 'partial') {
          if (current.graphId !== undefined && current.repositoryId === repositoryId) {
            const { graph: nextGraph } = await api.getLatestGraph(current.repositoryId);
            if (active) {
              setGraph(nextGraph);
              const { diagram: nextDiagram } = await api.getDiagram(nextGraph.id, diagramType);
              if (active) {
                setDiagram(nextDiagram);
              }
            }
          }
          setStatusMessage(
            current.status === 'partial'
              ? 'Analysis completed with diagnostics; inspect the run details.'
              : 'Repository analysis completed.',
          );
          return;
        }
        if (current.status === 'failed' || current.status === 'cancelled') {
          setErrorMessage(current.errorMessage ?? 'Repository analysis did not complete.');
          return;
        }
        timeout = setTimeout(() => void poll(), 800);
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error ? error.message : 'Could not read analysis status.',
          );
        }
      }
    };
    timeout = setTimeout(() => void poll(), 400);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [analysis, diagramType, repositoryId]);

  const [canvasNodes, setCanvasNodes, onNodesChange] = useNodesState<ArchitectureFlowNode>([]);
  const [canvasEdges, setCanvasEdges, onEdgesChange] = useEdgesState<Edge>([]);

  useEffect(() => {
    if (diagram === null || graph === null) {
      setCanvasNodes([]);
      setCanvasEdges([]);
      return;
    }
    setCanvasNodes(toFlowNodes(diagram, graph));
    setCanvasEdges(toFlowEdges(diagram));
  }, [diagram, graph, setCanvasEdges, setCanvasNodes]);

  useEffect(() => {
    if (selection === null || diagram === null) {
      setAnnotationDraft('');
      return;
    }
    const element =
      selection.kind === 'node'
        ? diagram.nodes.find((node) => node.id === selection.id)
        : diagram.edges.find((edge) => edge.id === selection.id);
    setAnnotationDraft(
      element === undefined ? '' : extensionText(element.extensions, 'diagram-engine:annotation'),
    );
  }, [diagram, selection]);

  const selectedNode =
    selection?.kind === 'node'
      ? diagram?.nodes.find((item) => item.id === selection.id)
      : undefined;
  const selectedEdge =
    selection?.kind === 'edge'
      ? diagram?.edges.find((item) => item.id === selection.id)
      : undefined;
  const selectedComponent =
    selectedNode === undefined
      ? undefined
      : graph?.components.find((component) => selectedNode.componentIds.includes(component.id));
  const selectionEvidenceIds = selectedNode
    ? evidenceIdsFrom(selectedNode.extensions)
    : selectedEdge
      ? evidenceIdsFrom(selectedEdge.extensions)
      : (selectedComponent?.provenance.evidenceIds ?? []);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleNodeIds = useMemo(() => {
    if (normalizedSearch.length === 0) {
      return new Set(canvasNodes.map((node) => node.id));
    }
    const visible = new Set(
      canvasNodes
        .filter((node) =>
          `${node.data.label} ${node.data.componentKind}`
            .toLocaleLowerCase()
            .includes(normalizedSearch),
        )
        .map((node) => node.id),
    );
    for (const edge of canvasEdges) {
      if (
        String(edge.label ?? '')
          .toLocaleLowerCase()
          .includes(normalizedSearch)
      ) {
        visible.add(edge.source);
        visible.add(edge.target);
      }
    }
    return visible;
  }, [canvasEdges, canvasNodes, normalizedSearch]);
  const filteredNodes = useMemo(
    () => canvasNodes.map((node) => ({ ...node, hidden: !visibleNodeIds.has(node.id) })),
    [canvasNodes, visibleNodeIds],
  );
  const filteredEdges = useMemo(
    () =>
      canvasEdges.map((edge) => ({
        ...edge,
        hidden: !visibleNodeIds.has(edge.source) || !visibleNodeIds.has(edge.target),
      })),
    [canvasEdges, visibleNodeIds],
  );

  const selectedProject = projects.find((project) => project.id === projectId);
  const selectedRepository = repositories.find((repository) => repository.id === repositoryId);
  const activeSection =
    diagramType === 'dependency'
      ? 'dependencies'
      : diagramType === 'uml-class'
        ? 'symbols'
        : 'overview';

  const createProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    setWorking(true);
    try {
      const { project } = await api.createProject(projectName);
      setProjects((current) => [...current, project]);
      setProjectName('');
      setProjectId(project.id);
      setStatusMessage(`Project "${project.name}" created.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not create project.');
    } finally {
      setWorking(false);
    }
  };

  const registerRepository = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (projectId.length === 0) {
      setErrorMessage('Create or select a project before registering a repository.');
      return;
    }
    setErrorMessage('');
    setWorking(true);
    try {
      const { repository } = await api.createRepository(projectId, repositoryPath);
      setRepositories((current) => [...current, repository]);
      setRepositoryId(repository.id);
      setRepositoryPath('');
      setStatusMessage(`Repository "${repository.name}" registered.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not register this folder.');
    } finally {
      setWorking(false);
    }
  };

  const startAnalysis = async () => {
    if (repositoryId === '') {
      return;
    }
    setErrorMessage('');
    setStatusMessage('Starting local analysis…');
    try {
      const { analysis: nextAnalysis } = await api.startAnalysis(repositoryId);
      setAnalysis(nextAnalysis);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not start analysis.');
    }
  };

  const changeDiagram = async (type: GraphDiagramType): Promise<Diagram | null> => {
    if (graph === null) {
      return null;
    }
    setDiagramType(type);
    setSelection(null);
    setErrorMessage('');
    try {
      const { diagram: nextDiagram } = await api.getDiagram(graph.id, type);
      setDiagram(nextDiagram);
      return nextDiagram;
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not load this diagram.');
      return null;
    }
  };

  const persistDiagram = async (nextDiagram: Diagram) => {
    setDiagram(nextDiagram);
    try {
      const { diagram: saved } = await api.saveDiagram(nextDiagram);
      setDiagram(saved);
      setStatusMessage('Diagram changes saved locally.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save this diagram.');
    }
  };

  const saveAnnotation = () => {
    if (selection === null || diagram === null) {
      return;
    }
    try {
      const updated =
        selection.kind === 'node'
          ? annotateDiagramNode(diagram, selection.id, annotationDraft)
          : annotateDiagramEdge(diagram, selection.id, annotationDraft);
      void persistDiagram(updated);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save this annotation.');
    }
  };

  const askQuestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (graph === null || question.trim().length === 0) {
      return;
    }
    const currentQuestion = question.trim();
    setQuestion('');
    setChatMessages((current) => [...current, { role: 'user', text: currentQuestion }]);
    setChatBusy(true);
    setErrorMessage('');
    try {
      const { answer } = await api.ask(graph.id, currentQuestion);
      setChatMessages((current) => [
        ...current,
        { role: 'assistant', text: answer.answer, answer },
      ]);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'The local AI request failed.');
    } finally {
      setChatBusy(false);
    }
  };

  const getRecommendations = async () => {
    if (graph === null) {
      return;
    }
    setChatBusy(true);
    setErrorMessage('');
    try {
      const { answer } = await api.recommend(graph.id);
      setChatMessages((current) => [
        ...current,
        { role: 'assistant', text: answer.answer, answer },
      ]);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not load recommendations.');
    } finally {
      setChatBusy(false);
    }
  };

  const compareGitHistory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (repositoryId === '') {
      return;
    }
    setWorking(true);
    setGitComparison(null);
    setErrorMessage('');
    try {
      const { comparison } = await api.compareGit(repositoryId, baselineRef, currentRef);
      setGitComparison(comparison);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not compare Git revisions.');
    } finally {
      setWorking(false);
    }
  };

  const downloadGitReport = () => {
    if (gitComparison === null) {
      return;
    }
    const blob = new Blob([gitComparison.reportMarkdown], { type: 'text/markdown;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${selectedRepository?.name ?? 'architecture'}-change-report.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const fetchGitHubBranch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (repositoryId === '' || !gitFetchConsent) {
      return;
    }
    setWorking(true);
    setErrorMessage('');
    try {
      const { fetched } = await api.fetchGitHubBranch(
        repositoryId,
        gitRemote,
        gitBranch,
        gitFetchConsent,
      );
      setCurrentRef(`${fetched.remote}/${fetched.branch}`);
      setGitFetchConsent(false);
      setStatusMessage(
        `Fetched ${fetched.remote}/${fetched.branch} at ${fetched.commit.slice(0, 12)}.`,
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not fetch the GitHub branch.',
      );
    } finally {
      setWorking(false);
    }
  };

  const exportDecisionRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (graph === null) {
      return;
    }
    setErrorMessage('');
    try {
      const evidenceIds = decisionEvidenceIds
        .split(',')
        .map((value) => value.trim())
        .filter((value) => value.length > 0);
      const blob = await api.exportDecision(graph.id, {
        title: decisionTitle,
        context: decisionContext,
        decision: decisionText,
        consequences: decisionConsequences,
        evidenceIds,
      });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${graph.id}-adr.md`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setStatusMessage('Architecture decision record generated.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not generate the decision record.',
      );
    }
  };

  const updateMonitoring = async (enabled: boolean, intervalMinutes: number) => {
    if (repositoryId === '') {
      return;
    }
    setErrorMessage('');
    try {
      const { monitoring: updated } = await api.saveMonitoring(
        repositoryId,
        enabled,
        intervalMinutes,
      );
      setMonitoring(updated);
      setStatusMessage(
        enabled ? 'Repository monitoring enabled.' : 'Repository monitoring disabled.',
      );
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not update monitoring.');
    }
  };

  const updateLayout = (layout: 'grid' | 'layered') => {
    if (diagram !== null) {
      void persistDiagram({
        ...layoutDiagram(diagram, layout),
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const matchingEvidence = (id: StableId) => graph?.evidence.find((item) => item.id === id);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Arch Intelligence home">
          <span className="brand-mark">A</span>
          <span>
            <strong>Arch Intelligence</strong>
            <small>Local architecture workspace</small>
          </span>
        </a>
        <div className="workspace-label">PROJECT</div>
        <select
          className="integration-select"
          aria-label="Select project"
          value={projectId}
          onChange={(event) => setProjectId(event.target.value)}
        >
          <option value="">Select a project</option>
          {projects.map((project) => (
            <option value={project.id} key={project.id}>
              {project.name}
            </option>
          ))}
        </select>

        <div className="workspace-label integration-label">REPOSITORY</div>
        <select
          className="integration-select"
          aria-label="Select repository"
          value={repositoryId}
          onChange={(event) => setRepositoryId(event.target.value as StableId)}
          disabled={repositories.length === 0}
        >
          <option value="">Select a repository</option>
          {repositories.map((repository) => (
            <option value={repository.id} key={repository.id}>
              {repository.name}
            </option>
          ))}
        </select>
        <button
          className={`nav-item${activeSection === 'overview' ? ' active' : ''}`}
          onClick={() => void changeDiagram('component')}
          disabled={graph === null}
        >
          <span className="nav-glyph">◈</span> Overview
        </button>
        <button
          className={`nav-item${activeSection === 'symbols' ? ' active' : ''}`}
          onClick={() => void changeDiagram('uml-class')}
          disabled={graph === null}
        >
          <span className="nav-glyph">▤</span> Code structure
        </button>
        <button
          className={`nav-item${activeSection === 'dependencies' ? ' active' : ''}`}
          onClick={() => void changeDiagram('dependency')}
          disabled={graph === null}
        >
          <span className="nav-glyph">⇢</span> Dependencies
        </button>

        <div className="sidebar-section-heading">
          <span>COMPONENTS</span>
          <span className="count-pill">{graph?.components.length ?? 0}</span>
        </div>
        <div className="component-list">
          {graph?.components.map((component) => (
            <button
              className="component-link"
              key={component.id}
              onClick={() => {
                void changeDiagram('component').then((componentDiagram) => {
                  const node = componentDiagram?.nodes.find((item) =>
                    item.componentIds.includes(component.id),
                  );
                  if (node !== undefined) {
                    setSelection({ kind: 'node', id: node.id });
                  }
                });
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
            <strong>Local-only analysis</strong>
            <small>Source code is not persisted</small>
          </span>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            <span>{selectedProject?.name ?? 'Workspace'}</span>
            <span className="breadcrumb-separator">/</span>
            <strong>{selectedRepository?.name ?? 'Architecture'}</strong>
          </div>
          <div className="topbar-actions">
            <span className="demo-badge">
              <span /> LOCAL DATA
            </span>
            <button className="avatar-button" aria-label="Local profile">
              L
            </button>
          </div>
        </header>

        <section className="workspace integration-workspace">
          <div className="page-heading">
            <div>
              <div className="eyebrow">ARCHITECTURE EXPLORER</div>
              <h1>{selectedRepository?.name ?? 'Local architecture workspace'}</h1>
              <p>
                {graph === null
                  ? 'Register a local repository and run an analysis to explore its architecture.'
                  : `Architecture graph generated ${new Date(graph.generatedAt).toLocaleString()}.`}
              </p>
            </div>
            <div className="revision-chip">
              <span />{' '}
              {graph === null
                ? 'No analysis yet'
                : `Revision ${graph.revision ?? graph.id.slice(-12)}`}
            </div>
          </div>

          {projects.length === 0 && (
            <section className="integration-card">
              <h2>Create a project</h2>
              <form className="integration-form" onSubmit={(event) => void createProject(event)}>
                <label>
                  Project name
                  <input
                    value={projectName}
                    onChange={(event) => setProjectName(event.target.value)}
                    required
                    maxLength={120}
                  />
                </label>
                <button className="primary-button" disabled={working}>
                  Create project
                </button>
              </form>
            </section>
          )}

          {projects.length > 0 && projectId.length > 0 && (
            <section className="integration-card">
              <h2>Register a local repository</h2>
              <p>
                Enter an absolute folder path on this machine. Source code is scanned locally and is
                not stored in PostgreSQL.
              </p>
              <form
                className="integration-form"
                onSubmit={(event) => void registerRepository(event)}
              >
                <label>
                  Repository folder path
                  <input
                    value={repositoryPath}
                    onChange={(event) => setRepositoryPath(event.target.value)}
                    placeholder="C:\Users\you\source\my-project"
                    required
                    maxLength={4096}
                  />
                </label>
                <button className="primary-button" disabled={working || projectId.length === 0}>
                  Register repository
                </button>
              </form>
              {projects.length > 0 && (
                <form
                  className="integration-form create-project-form"
                  onSubmit={(event) => void createProject(event)}
                >
                  <label>
                    Or create another project
                    <input
                      value={projectName}
                      onChange={(event) => setProjectName(event.target.value)}
                      placeholder="Project name"
                      maxLength={120}
                    />
                  </label>
                  <button
                    className="tool-button"
                    disabled={working || projectName.trim().length === 0}
                  >
                    Create project
                  </button>
                </form>
              )}
            </section>
          )}

          {repositories.length > 0 && selectedRepository !== undefined && (
            <section className="integration-card repository-actions">
              <div>
                <h2>{selectedRepository.name}</h2>
                <code>{selectedRepository.rootPath}</code>
              </div>
              <button
                className="primary-button"
                onClick={() => void startAnalysis()}
                disabled={working || analysis?.status === 'running'}
              >
                {analysis?.status === 'running' ? 'Analysis running…' : 'Analyze repository'}
              </button>
            </section>
          )}

          {graph !== null && diagram !== null && (
            <section className="integration-card">
              <h2>Documentation and exports</h2>
              <p>Generated reports include graph revision, evidence references, and provenance.</p>
              <div className="toolbar-controls">
                <a
                  className="tool-button"
                  href={`/api/v1/graphs/${encodeURIComponent(graph.id)}/documentation`}
                  download
                >
                  Markdown report
                </a>
                <a
                  className="tool-button"
                  href={`/api/v1/graphs/${encodeURIComponent(graph.id)}/export?format=json`}
                  download
                >
                  JSON graph
                </a>
                {(['svg', 'png', 'pdf', 'mermaid'] as const).map((format) => (
                  <a
                    className="tool-button"
                    href={`/api/v1/graphs/${encodeURIComponent(graph.id)}/diagrams/${diagramType}/export?format=${format}`}
                    download
                    key={format}
                  >
                    {format.toUpperCase()}
                  </a>
                ))}
              </div>
              <details className="decision-record-form">
                <summary>Create an architecture decision record</summary>
                <form
                  className="integration-form"
                  onSubmit={(event) => void exportDecisionRecord(event)}
                >
                  <label>
                    Decision title
                    <input
                      value={decisionTitle}
                      onChange={(event) => setDecisionTitle(event.target.value)}
                      maxLength={200}
                      required
                    />
                  </label>
                  <label>
                    Context
                    <textarea
                      value={decisionContext}
                      onChange={(event) => setDecisionContext(event.target.value)}
                      maxLength={20_000}
                      required
                    />
                  </label>
                  <label>
                    Decision
                    <textarea
                      value={decisionText}
                      onChange={(event) => setDecisionText(event.target.value)}
                      maxLength={20_000}
                      required
                    />
                  </label>
                  <label>
                    Consequences
                    <textarea
                      value={decisionConsequences}
                      onChange={(event) => setDecisionConsequences(event.target.value)}
                      maxLength={20_000}
                      required
                    />
                  </label>
                  <label>
                    Evidence IDs (comma-separated, optional)
                    <input
                      value={decisionEvidenceIds}
                      onChange={(event) => setDecisionEvidenceIds(event.target.value)}
                      maxLength={12_000}
                    />
                  </label>
                  <button className="tool-button">Download ADR</button>
                </form>
              </details>
            </section>
          )}

          {graph !== null && repositoryId !== '' && (
            <section className="integration-card">
              <h2>Compare Git revisions</h2>
              <p>
                Compare committed refs in this local clone. Analysis reads Git objects directly and
                does not check out files or run repository hooks.
              </p>
              <form
                className="integration-form"
                onSubmit={(event) => void fetchGitHubBranch(event)}
              >
                <label>
                  GitHub remote name
                  <input
                    value={gitRemote}
                    onChange={(event) => setGitRemote(event.target.value)}
                    maxLength={64}
                    required
                  />
                </label>
                <label>
                  Branch to fetch
                  <input
                    value={gitBranch}
                    onChange={(event) => setGitBranch(event.target.value)}
                    maxLength={255}
                    required
                  />
                </label>
                <label className="consent-label">
                  <input
                    type="checkbox"
                    checked={gitFetchConsent}
                    onChange={(event) => setGitFetchConsent(event.target.checked)}
                    required
                  />
                  Fetch this branch from GitHub using my configured Git credentials
                </label>
                <button className="tool-button" disabled={working || !gitFetchConsent}>
                  Fetch branch
                </button>
              </form>
              <form
                className="integration-form"
                onSubmit={(event) => void compareGitHistory(event)}
              >
                <label>
                  Baseline branch, tag, or commit ID
                  <input
                    value={baselineRef}
                    onChange={(event) => setBaselineRef(event.target.value)}
                    maxLength={255}
                    required
                  />
                </label>
                <label>
                  Current branch, tag, or commit ID
                  <input
                    value={currentRef}
                    onChange={(event) => setCurrentRef(event.target.value)}
                    maxLength={255}
                    required
                  />
                </label>
                <button className="tool-button" disabled={working}>
                  {working ? 'Comparing…' : 'Compare'}
                </button>
              </form>
              {gitComparison !== null && (
                <div className="git-comparison-result" role="status">
                  <p>
                    {gitComparison.baseline.commit.slice(0, 12)} →{' '}
                    {gitComparison.current.commit.slice(0, 12)}
                  </p>
                  <p>
                    Components: +{gitComparison.components.added.length} added, −
                    {gitComparison.components.removed.length} removed, ~
                    {gitComparison.components.modified.length} modified
                  </p>
                  <p>
                    Dependencies: +{gitComparison.dependencies.added.length} added, −
                    {gitComparison.dependencies.removed.length} removed
                  </p>
                  <button className="tool-button" onClick={downloadGitReport}>
                    Download architecture change report
                  </button>
                  {gitComparison.potentialRegressions.map((item) => (
                    <small key={item.subjectId}>{item.summary}</small>
                  ))}
                </div>
              )}
            </section>
          )}

          {selectedRepository !== undefined && monitoring !== null && (
            <section className="integration-card">
              <h2>Opt-in monitoring</h2>
              <p>
                Checks run locally and reuse cached file analysis. History is capped at 100 runs or
                90 days; monitoring is off until enabled here.
              </p>
              <div className="toolbar-controls">
                <label>
                  <input
                    type="checkbox"
                    checked={monitoring.enabled}
                    onChange={(event) =>
                      void updateMonitoring(event.target.checked, monitoring.intervalMinutes)
                    }
                  />{' '}
                  Monitor this repository
                </label>
                <label>
                  Check interval
                  <select
                    value={monitoring.intervalMinutes}
                    onChange={(event) =>
                      void updateMonitoring(monitoring.enabled, Number(event.target.value))
                    }
                  >
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={60}>1 hour</option>
                    <option value={240}>4 hours</option>
                    <option value={1440}>24 hours</option>
                  </select>
                </label>
                <span>
                  Last checked:{' '}
                  {monitoring.lastCheckedAt
                    ? new Date(monitoring.lastCheckedAt).toLocaleString()
                    : 'Not checked'}
                </span>
              </div>
              <div className="history-list" aria-label="Recent analysis history">
                {analysisHistory.slice(0, 5).map((item) => (
                  <div key={item.id}>
                    <strong>{item.status}</strong>
                    <span>{new Date(item.startedAt).toLocaleString()}</span>
                    <small>{item.analysisRun?.statistics.filesAnalyzed ?? 0} files analyzed</small>
                  </div>
                ))}
                {analysisHistory.length === 0 && <p>No analysis history is available.</p>}
              </div>
            </section>
          )}

          {analysis?.status === 'running' && (
            <div className="analysis-progress" role="status">
              <div className="progress-copy">
                <strong>Analyzing repository locally</strong>
                <span>{analysis.progress}%</span>
              </div>
              <progress max={100} value={analysis.progress} />
            </div>
          )}

          {loading && (
            <div className="integration-empty" role="status">
              Connecting to the local application…
            </div>
          )}

          <section className="summary-grid" aria-label="Architecture overview">
            <article className="summary-card">
              <span className="summary-icon purple">◈</span>
              <div>
                <small>Components</small>
                <strong>{graph?.components.length ?? '—'}</strong>
              </div>
              <span className="summary-foot">discovered boundaries</span>
            </article>
            <article className="summary-card">
              <span className="summary-icon blue">⇢</span>
              <div>
                <small>Relationships</small>
                <strong>{graph?.relationships.length ?? '—'}</strong>
              </div>
              <span className="summary-foot">observed dependencies</span>
            </article>
            <article className="summary-card">
              <span className="summary-icon green">⌕</span>
              <div>
                <small>Evidence refs</small>
                <strong>{graph?.evidence.length ?? '—'}</strong>
              </div>
              <span className="summary-foot">source locators only</span>
            </article>
            <article className="summary-card health-card">
              <span className="summary-icon amber">◇</span>
              <div>
                <small>Analysis</small>
                <strong>{analysis?.status ?? (graph === null ? 'Ready' : 'Available')}</strong>
              </div>
              <span className="summary-foot">{graph?.sourceFiles.length ?? 0} files analyzed</span>
            </article>
          </section>

          {graph === null && !loading && repositories.length > 0 && (
            <section className="integration-empty" role="status">
              <strong>No architecture graph yet</strong>
              <p>
                Choose “Analyze repository” to scan supported source files and discover components.
              </p>
            </section>
          )}

          {graph !== null && diagram !== null && (
            <>
              <section className="diagram-panel">
                <div className="diagram-toolbar">
                  <div className="diagram-title">
                    <h2>Architecture canvas</h2>
                    <span className="live-dot" /> <small>Persisted diagram</small>
                  </div>
                  <div className="toolbar-controls">
                    <label className="diagram-select-label" htmlFor="diagram-type">
                      View
                    </label>
                    <select
                      id="diagram-type"
                      aria-label="Diagram type"
                      value={diagramType}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (isGraphDiagramType(value)) {
                          void changeDiagram(value);
                        }
                      }}
                    >
                      {['Architecture', 'Code structure', 'Flows'].map((group) => (
                        <optgroup key={group} label={group}>
                          {diagramOptions
                            .filter((option) => option.group === group)
                            .map((option) => (
                              <option value={option.value} key={option.value}>
                                {option.label}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                    <button className="tool-button" onClick={() => updateLayout('layered')}>
                      Arrange
                    </button>
                    <button className="tool-button" onClick={() => updateLayout('grid')}>
                      Grid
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
                  <div className="canvas-hint">Drag nodes to arrange · Select to inspect</div>
                </div>
                <div className="canvas-layout">
                  <div className="flow-area" aria-label="Interactive architecture canvas">
                    {diagram.nodes.length === 0 ? (
                      <div className="empty-canvas">
                        <strong>No diagram elements</strong>
                        <p>This graph does not contain nodes for the selected view.</p>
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
                            void persistDiagram(
                              moveDiagramNode(diagram, node.id as StableId, node.position),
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
                          nodeColor="#7356d8"
                          maskColor="rgba(8, 13, 22, 0.68)"
                        />
                      </ReactFlow>
                    )}
                  </div>
                  <aside className="detail-panel" aria-label="Diagram details">
                    <div className="detail-header">
                      <div>
                        <span className="eyebrow">INSPECTOR</span>
                        <h3>{selectedNode?.label ?? selectedEdge?.label ?? 'Diagram details'}</h3>
                      </div>
                      {selection !== null && (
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
                        <p>Inspect discovered metadata, provenance, and source locators.</p>
                      </div>
                    ) : (
                      <div className="detail-content">
                        <div className="detail-type">
                          {selection.kind === 'node' ? 'DIAGRAM NODE' : 'RELATIONSHIP'}
                        </div>
                        {selectedNode !== undefined && (
                          <>
                            <div className="detail-row">
                              <span>Kind</span>
                              <strong>{componentKind(selectedNode, graph)}</strong>
                            </div>
                            {selectedComponent?.description && (
                              <p className="component-description">
                                {selectedComponent.description}
                              </p>
                            )}
                          </>
                        )}
                        {selectedEdge !== undefined && (
                          <div className="detail-row">
                            <span>Evidence links</span>
                            <strong>{evidenceIdsFrom(selectedEdge.extensions).length}</strong>
                          </div>
                        )}
                        <div className="detail-subheading">
                          ANNOTATION <span>SAVED LOCALLY</span>
                        </div>
                        <textarea
                          aria-label="Diagram annotation"
                          placeholder="Add a note to this diagram item..."
                          value={annotationDraft}
                          onChange={(event) => setAnnotationDraft(event.target.value)}
                          rows={3}
                        />
                        <button className="save-note-button" onClick={saveAnnotation}>
                          Save annotation
                        </button>
                        {selectedNode !== undefined && (
                          <button
                            className="remove-node-button"
                            onClick={() => {
                              try {
                                void persistDiagram(removeDiagramNode(diagram, selectedNode.id));
                                setSelection(null);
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
                            No evidence is attached to this diagram item.
                          </p>
                        ) : (
                          <div className="evidence-list">
                            {selectionEvidenceIds.map((evidenceId) => {
                              const evidence = matchingEvidence(evidenceId);
                              return (
                                <div className="evidence-card" key={evidenceId}>
                                  <span className="evidence-mark">⌕</span>
                                  <span>
                                    <strong>
                                      {evidencePath(evidence, graph) ?? 'Evidence reference'}
                                    </strong>
                                    <small>
                                      {evidence ? evidenceLocation(evidence) : evidenceId}
                                    </small>
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="detail-footer">
                      <span className="lock-mark">◇</span>Annotations and diagram layout are
                      persisted separately from the graph.
                    </div>
                  </aside>
                </div>
              </section>

              <section className="integration-card assistant-panel">
                <div className="assistant-heading">
                  <div>
                    <span className="eyebrow">LOCAL AI · OLLAMA</span>
                    <h2>Ask about this architecture</h2>
                  </div>
                  <button
                    className="tool-button"
                    onClick={() => void getRecommendations()}
                    disabled={chatBusy}
                  >
                    Get recommendations
                  </button>
                </div>
                <p>
                  Questions and graph context are sent only to the configured loopback Ollama
                  endpoint. No external AI provider is used.
                </p>
                <div className="chat-messages" aria-live="polite">
                  {chatMessages.map((message, index) => (
                    <article
                      className={`chat-message ${message.role}`}
                      key={`${index}-${message.text.slice(0, 20)}`}
                    >
                      <strong>{message.role === 'user' ? 'You' : 'Architecture assistant'}</strong>
                      <p>{message.text}</p>
                      {message.answer?.claims.map((claim, claimIndex) => (
                        <small key={`${claimIndex}-${claim.kind}`}>
                          {claim.kind.toUpperCase()} · Evidence: {claim.evidenceIds.join(', ')}
                        </small>
                      ))}
                    </article>
                  ))}
                </div>
                <form
                  className="integration-form chat-form"
                  onSubmit={(event) => void askQuestion(event)}
                >
                  <label>
                    Ask a question
                    <input
                      value={question}
                      onChange={(event) => setQuestion(event.target.value)}
                      placeholder="How are the main components connected?"
                      maxLength={4000}
                    />
                  </label>
                  <button
                    className="primary-button"
                    disabled={chatBusy || question.trim().length === 0}
                  >
                    {chatBusy ? 'Thinking…' : 'Ask locally'}
                  </button>
                </form>
              </section>
            </>
          )}

          <footer className="workspace-footer">
            <span>
              ARCH INTELLIGENCE <span className="footer-dot">·</span> LOCAL APPLICATION
            </span>
            <span>
              Metadata-only persistence <span className="footer-dot">·</span> No remote AI by
              default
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

export { App };
