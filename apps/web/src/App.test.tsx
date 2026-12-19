// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ArchitectureGraphSchema,
  CONTRACT_VERSION,
  type ArchitectureGraph,
  type Diagram,
} from '@arch-intelligence/contracts';
import {
  createArchitectureGraphId,
  createRepositoryId,
  createSourceFileId,
} from '@arch-intelligence/core';
import { generateGraphDiagram } from '@arch-intelligence/diagram-engine';
import { App } from './App.js';

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>();
  const React = await import('react');
  return {
    ...actual,
    Background: () => null,
    Controls: () => null,
    Handle: () => null,
    MiniMap: () => null,
    ReactFlow: ({
      nodes,
    }: {
      nodes: { id: string; hidden?: boolean; data: { label: string } }[];
    }) =>
      React.createElement(
        'div',
        { 'data-testid': 'mock-flow' },
        ...nodes
          .filter((node) => !node.hidden)
          .map((node) => React.createElement('span', { key: node.id }, node.data.label)),
      ),
  };
});

const project = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Local project',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const repositoryId = createRepositoryId('test-repository');
const repository = {
  id: repositoryId,
  projectId: project.id,
  name: 'Real service',
  rootPath: 'C:\\source\\real-service',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const sourceFile = {
  id: createSourceFileId(repositoryId, 'src/index.ts'),
  repositoryId,
  path: 'src/index.ts',
  languageId: 'typescript',
  sizeBytes: 10,
};
const graph: ArchitectureGraph = ArchitectureGraphSchema.parse({
  schemaVersion: 1,
  id: createArchitectureGraphId(repositoryId, 'test-snapshot', 'test'),
  repositoryId,
  revision: 'actual-analysis',
  generatedAt: '2026-01-01T00:00:00.000Z',
  sourceFiles: [sourceFile],
  symbols: [],
  components: [],
  relationships: [],
  evidence: [],
  extensions: {},
});
const diagram: Diagram = generateGraphDiagram(graph, 'component');
const run = {
  id: 'analysis-run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  repositoryId,
  status: 'running',
  progress: 10,
  startedAt: '2026-01-01T00:00:00.000Z',
};

function envelope(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ contractVersion: CONTRACT_VERSION, data }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function installFetchMock(options?: { includeRepository?: boolean; analyze?: boolean }) {
  let graphRequests = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://127.0.0.1');
    const method = init?.method ?? 'GET';
    if (url.pathname === '/api/v1/projects') {
      return envelope({ projects: [project] });
    }
    if (url.pathname === '/api/v1/repositories' && method === 'POST') {
      return envelope({ repository }, 201);
    }
    if (url.pathname === '/api/v1/repositories') {
      return envelope({ repositories: options?.includeRepository ? [repository] : [] });
    }
    if (url.pathname === `/api/v1/repositories/${repositoryId}/graphs/latest`) {
      graphRequests += 1;
      if (!options?.includeRepository || (options?.analyze && graphRequests === 1)) {
        return envelope({ error: { code: 'NOT_FOUND', message: 'No graph yet.' } }, 404);
      }
      return envelope({ graph });
    }
    if (url.pathname === `/api/v1/repositories/${repositoryId}/analyses`) {
      return envelope({ analysis: run }, 202);
    }
    if (url.pathname === `/api/v1/repositories/${repositoryId}/monitoring`) {
      return envelope({
        monitoring: {
          repositoryId,
          enabled: false,
          intervalMinutes: 60,
        },
      });
    }
    if (url.pathname === `/api/v1/repositories/${repositoryId}/history`) {
      return envelope({ history: [] });
    }
    if (url.pathname === `/api/v1/analyses/${run.id}`) {
      return envelope({
        analysis: { ...run, status: 'completed', progress: 100, graphId: graph.id },
      });
    }
    if (url.pathname === `/api/v1/graphs/${graph.id}/diagrams/component`) {
      return envelope({ diagram });
    }
    if (url.pathname === `/api/v1/graphs/${graph.id}/questions`) {
      return envelope({
        answer: {
          answer: '[FACT] The graph is available locally.',
          claims: [],
          dataPolicy: 'local-only',
        },
      });
    }
    return envelope({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('local application integration', () => {
  it('renders the selected repository and graph returned by the backend', async () => {
    installFetchMock({ includeRepository: true });
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Real service', level: 1 })).toBeTruthy();
    await waitFor(() => {
      expect(document.body.textContent).toContain('actual-analysis');
    });
    expect(screen.getByRole('heading', { name: 'Opt-in monitoring' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Markdown report' }).getAttribute('href')).toBe(
      `/api/v1/graphs/${graph.id}/documentation`,
    );
    expect(screen.getByRole('link', { name: 'JSON graph' }).getAttribute('href')).toBe(
      `/api/v1/graphs/${graph.id}/export?format=json`,
    );
    expect(screen.queryByText(/Illustrative data only|DEMO DATA|fixture/i)).toBeNull();
  });

  it('registers a local folder when the project has no repositories', async () => {
    const fetchMock = installFetchMock();
    render(<App />);

    fireEvent.change(await screen.findByLabelText('Repository folder path'), {
      target: { value: 'C:\\source\\real-service' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Register repository' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/repositories',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    expect(await screen.findByText('No architecture graph yet')).toBeTruthy();
  });

  it('starts a scan and refreshes the graph when the API reports completion', async () => {
    installFetchMock({ includeRepository: true, analyze: true });
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Analyze repository' }));
    expect(await screen.findByText('1 files analyzed')).toBeTruthy();
  });

  it('sends architecture questions through the local API', async () => {
    const fetchMock = installFetchMock({ includeRepository: true });
    render(<App />);
    await screen.findByRole('heading', { name: 'Ask about this architecture' });

    fireEvent.change(screen.getByRole('textbox', { name: 'Ask a question' }), {
      target: { value: 'What is in this graph?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ask locally' }));

    expect(await screen.findByText('[FACT] The graph is available locally.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/graphs/${graph.id}/questions`,
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
