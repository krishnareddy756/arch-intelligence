import { access, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArchitectureAIEngine, type AIProvider } from '@arch-intelligence/ai-engine';
import { annotateDiagramNode } from '@arch-intelligence/diagram-engine';
import { DiagramSchema } from '@arch-intelligence/contracts';
import { createRepositoryId } from '@arch-intelligence/core';
import { MemoryStore } from './store.js';
import { createApiServer } from './app.js';

const activeServers: ReturnType<typeof createApiServer>[] = [];
const tempDirectories: string[] = [];

async function startServer(store: MemoryStore = new MemoryStore()) {
  const localProvider: AIProvider = {
    id: 'test-local',
    getCapabilities: () => ({
      structuredOutput: 'native',
      local: true,
      cancellation: true,
      authentication: 'none',
    }),
    generate: vi.fn(async () => JSON.stringify({ claims: [] })),
  };
  const server = createApiServer(store, {
    ai: new ArchitectureAIEngine({ providers: [localProvider] }),
    aiModel: {
      providerId: 'test-local',
      modelId: 'test',
      timeoutMs: 1000,
      maxRetries: 0,
      maxOutputTokens: 128,
      temperature: 0,
    },
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  activeServers.push(server);
  const address = server.address() as AddressInfo;
  return { store, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function requestJson(baseUrl: string, route: string, init?: RequestInit) {
  const response = await fetch(`${baseUrl}${route}`, init);
  return { response, body: (await response.json()) as Record<string, unknown> };
}

afterEach(async () => {
  await Promise.all(
    activeServers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          ),
      ),
  );
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('versioned application API', () => {
  it('keeps monitoring opt-in and exposes bounded analysis history', async () => {
    const { baseUrl, store } = await startServer();
    const root = await mkdtemp(path.join(os.tmpdir(), 'arch-intelligence-monitor-'));
    tempDirectories.push(root);
    const project = await store.createProject('Monitor test');
    const repository = await store.createRepository({
      id: createRepositoryId(root),
      projectId: project.id,
      name: 'Monitored repository',
      rootPath: root,
    });

    const initial = await requestJson(baseUrl, `/api/v1/repositories/${repository.id}/monitoring`);
    expect(initial.body).toHaveProperty('data.monitoring.enabled', false);

    const enabled = await requestJson(baseUrl, `/api/v1/repositories/${repository.id}/monitoring`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true, intervalMinutes: 15 }),
    });
    expect(enabled.response.status).toBe(200);
    expect(enabled.body).toHaveProperty('data.monitoring.enabled', true);

    const invalidInterval = await requestJson(
      baseUrl,
      `/api/v1/repositories/${repository.id}/monitoring`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: true, intervalMinutes: 1 }),
      },
    );
    expect(invalidInterval.response.status).toBe(400);

    const history = await requestJson(baseUrl, `/api/v1/repositories/${repository.id}/history`);
    expect(history.response.status).toBe(200);
    expect(history.body).toHaveProperty('data.history', []);
  });

  it('compares Git refs from archived objects without checking out or running hooks', async () => {
    const { baseUrl, store } = await startServer();
    const root = await mkdtemp(path.join(os.tmpdir(), 'arch-intelligence-git-'));
    tempDirectories.push(root);
    execFileSync('git', ['init', '-b', 'main'], { cwd: root, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Architecture Test'], {
      cwd: root,
      stdio: 'ignore',
    });
    execFileSync('git', ['config', 'user.email', 'architecture-test@example.invalid'], {
      cwd: root,
      stdio: 'ignore',
    });
    await mkdir(path.join(root, 'src'));
    const sourceFile = path.join(root, 'src', 'service.ts');
    await writeFile(sourceFile, 'export class OrderService {}\n');
    execFileSync('git', ['add', '.'], { cwd: root, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'baseline'], { cwd: root, stdio: 'ignore' });
    execFileSync('git', ['branch', 'baseline'], { cwd: root, stdio: 'ignore' });
    await writeFile(sourceFile, 'export class PaymentService {}\n');
    execFileSync('git', ['add', '.'], { cwd: root, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'current'], { cwd: root, stdio: 'ignore' });
    const hookMarker = path.join(root, 'hook-ran');
    await mkdir(path.join(root, '.git', 'hooks'), { recursive: true });
    await writeFile(
      path.join(root, '.git', 'hooks', 'post-checkout'),
      `echo ran > "${hookMarker}"\n`,
    );
    const project = await store.createProject('Git integration');
    const repository = await store.createRepository({
      id: createRepositoryId(root),
      projectId: project.id,
      name: 'Git test',
      rootPath: root,
    });

    const response = await requestJson(
      baseUrl,
      `/api/v1/repositories/${repository.id}/git/compare`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ baselineRef: 'baseline', currentRef: 'main' }),
      },
    );
    expect(response.response.status).toBe(200);
    expect(response.body).toHaveProperty('data.comparison.baseline.commit');
    expect(response.body).toHaveProperty('data.comparison.current.commit');
    expect(response.body).toHaveProperty('data.comparison.components');
    expect(response.body).toHaveProperty(
      'data.comparison.reportMarkdown',
      expect.stringContaining('# Architecture change report'),
    );
    const fetchWithoutConsent = await requestJson(
      baseUrl,
      `/api/v1/repositories/${repository.id}/git/fetch`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ remote: 'origin', branch: 'main', consent: false }),
      },
    );
    expect(fetchWithoutConsent.response.status).toBe(400);
    expect(
      await access(hookMarker).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  }, 30_000);

  it('exposes health and readiness and persists local preferences', async () => {
    const { baseUrl } = await startServer();

    const health = await requestJson(baseUrl, '/healthz');
    const readiness = await requestJson(baseUrl, '/readyz');
    expect(health.response.status).toBe(200);
    expect(readiness.response.status).toBe(200);

    const updated = await requestJson(baseUrl, '/api/v1/preferences', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ preferences: { diagramType: 'dependency' } }),
    });
    expect(updated.response.status).toBe(200);
    const reloaded = await requestJson(baseUrl, '/api/v1/preferences');
    expect(reloaded.body).toMatchObject({
      data: { preferences: { diagramType: 'dependency' } },
    });
  });

  it('validates repository inputs, runs analysis, returns its graph and persists diagrams', async () => {
    const { baseUrl, store } = await startServer();
    const root = await mkdtemp(path.join(os.tmpdir(), 'arch-intelligence-api-'));
    tempDirectories.push(root);
    await mkdir(path.join(root, 'src'));
    await writeFile(path.join(root, 'src', 'index.ts'), 'export class OrderService {}');

    const invalidProject = await requestJson(baseUrl, '/api/v1/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '', unexpected: true }),
    });
    expect(invalidProject.response.status).toBe(400);
    expect(invalidProject.body).toHaveProperty('error');

    const createdProject = await requestJson(baseUrl, '/api/v1/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Local test' }),
    });
    const project = (createdProject.body.data as { project: { id: string } }).project;

    const invalidRoot = await requestJson(baseUrl, '/api/v1/repositories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: project.id, rootPath: 'relative/path' }),
    });
    expect(invalidRoot.response.status).toBe(400);

    const createdRepository = await requestJson(baseUrl, '/api/v1/repositories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: project.id, rootPath: root }),
    });
    expect(createdRepository.response.status).toBe(201);
    const repository = (createdRepository.body.data as { repository: { id: string } }).repository;

    const runResponse = await requestJson(
      baseUrl,
      `/api/v1/repositories/${repository.id}/analyses`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    expect(runResponse.response.status).toBe(202);
    const run = (runResponse.body.data as { analysis: { id: string } }).analysis;

    let status: Record<string, unknown> = {};
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const current = await requestJson(baseUrl, `/api/v1/analyses/${run.id}`);
      status = (current.body.data as { analysis: Record<string, unknown> }).analysis;
      if (status.status !== 'running') {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(['completed', 'partial']).toContain(status.status);
    expect(typeof status.graphId).toBe('string');
    expect(await store.getAnalysisCache(repository.id)).toBeDefined();

    const graphResponse = await requestJson(baseUrl, `/api/v1/graphs/${String(status.graphId)}`);
    expect(graphResponse.response.status).toBe(200);
    const graph = (graphResponse.body.data as { graph: { id: string } }).graph;
    const transientDiagram = await requestJson(
      baseUrl,
      `/api/v1/graphs/${graph.id}/diagrams/data-flow?persist=false`,
    );
    expect(transientDiagram.response.status).toBe(200);
    expect(await store.getDiagram(graph.id, 'data-flow')).toBeUndefined();
    const invalidPersist = await requestJson(
      baseUrl,
      `/api/v1/graphs/${graph.id}/diagrams/data-flow?persist=maybe`,
    );
    expect(invalidPersist.response.status).toBe(400);
    const diagramResponse = await requestJson(
      baseUrl,
      `/api/v1/graphs/${graph.id}/diagrams/component`,
    );
    expect(diagramResponse.response.status).toBe(200);
    const diagram = DiagramSchema.parse(
      (diagramResponse.body.data as { diagram: unknown }).diagram,
    );
    const node = diagram.nodes[0];
    const updated =
      node === undefined
        ? diagram
        : annotateDiagramNode(diagram, node.id, 'Saved by integration test.');
    const savedDiagram = await requestJson(baseUrl, `/api/v1/diagrams/${diagram.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diagram: updated }),
    });
    expect(savedDiagram.response.status).toBe(200);
    const reloadedDiagram = await requestJson(
      baseUrl,
      `/api/v1/graphs/${graph.id}/diagrams/component`,
    );
    expect((reloadedDiagram.body.data as { diagram: { id: string } }).diagram.id).toBe(diagram.id);
  }, 20_000);

  it('uses the architecture AI engine for questions and recommendations', async () => {
    const { baseUrl, store } = await startServer();
    const project = await store.createProject('AI test');
    const repository = await store.createRepository({
      id: 'repository_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      projectId: project.id,
      name: 'empty',
      rootPath: 'C:\\empty',
    });
    const graph = {
      schemaVersion: 1 as const,
      id: 'architecture-graph_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      repositoryId: repository.id,
      generatedAt: new Date().toISOString(),
      sourceFiles: [],
      symbols: [],
      components: [],
      relationships: [],
      evidence: [],
      extensions: {},
    };
    const runId = 'analysis-run_cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
    const record = {
      id: runId,
      repositoryId: repository.id,
      status: 'completed' as const,
      progress: 100,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      graphId: graph.id,
    };
    await store.createAnalysis(record);
    await store.completeAnalysis(
      record,
      {
        id: runId,
        repositoryId: repository.id,
        snapshotKey: 'test',
        status: 'completed',
        startedAt: record.startedAt,
        finishedAt: record.finishedAt!,
        analyzerVersions: {},
        statistics: {
          filesDiscovered: 0,
          filesAnalyzed: 0,
          symbolsDiscovered: 0,
          componentsDiscovered: 0,
          relationshipsDiscovered: 0,
        },
        diagnostics: [],
        extensions: {},
      },
      graph,
    );
    const secondGraph = {
      ...graph,
      id: 'architecture-graph_dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      generatedAt: new Date(Date.now() + 1).toISOString(),
    };
    await store.completeAnalysis(
      record,
      {
        id: runId,
        repositoryId: repository.id,
        snapshotKey: 'test-current',
        status: 'completed',
        startedAt: record.startedAt,
        finishedAt: record.finishedAt!,
        analyzerVersions: {},
        statistics: {
          filesDiscovered: 0,
          filesAnalyzed: 0,
          symbolsDiscovered: 0,
          componentsDiscovered: 0,
          relationshipsDiscovered: 0,
        },
        diagnostics: [],
        extensions: {},
      },
      secondGraph,
    );

    const question = await requestJson(baseUrl, `/api/v1/graphs/${graph.id}/questions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'Summarize this graph.' }),
    });
    expect(question.response.status).toBe(200);
    expect(question.body).toHaveProperty('data');

    const recommendations = await requestJson(
      baseUrl,
      `/api/v1/graphs/${graph.id}/recommendations`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    expect(recommendations.response.status).toBe(200);

    const comparison = await requestJson(baseUrl, '/api/v1/graphs/compare', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        baselineGraphId: graph.id,
        currentGraphId: secondGraph.id,
      }),
    });
    expect(comparison.response.status).toBe(200);
    expect(comparison.body).toHaveProperty('data.comparison');

    const invalidComparison = await requestJson(baseUrl, '/api/v1/graphs/compare', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baselineGraphId: graph.id, currentGraphId: 'not-an-id' }),
    });
    expect(invalidComparison.response.status).toBe(400);

    const report = await fetch(
      `${baseUrl}/api/v1/graphs/${graph.id}/documentation?kind=components`,
    );
    expect(report.status).toBe(200);
    expect(report.headers.get('content-type')).toContain('text/markdown');
    expect(await report.text()).toContain('## Components');

    const decisionRecord = await fetch(`${baseUrl}/api/v1/graphs/${graph.id}/decisions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Local data persistence',
        context: 'The application stores analysis results.',
        decision: 'Keep persistence local.',
        consequences: 'The local database must be available.',
        evidenceIds: [],
      }),
    });
    expect(decisionRecord.status).toBe(200);
    expect(await decisionRecord.text()).toContain('# Local data persistence');

    const graphExport = await fetch(`${baseUrl}/api/v1/graphs/${graph.id}/export?format=json`);
    expect(graphExport.status).toBe(200);
    expect(graphExport.headers.get('content-type')).toContain('application/json');
    expect(await graphExport.text()).toContain(graph.id);

    const diagramExport = await fetch(
      `${baseUrl}/api/v1/graphs/${graph.id}/diagrams/component/export?format=mermaid`,
    );
    expect(diagramExport.status).toBe(200);
    expect(await diagramExport.text()).toContain('flowchart LR');
  });

  it('enforces the concurrent analysis limit before accepting additional work', async () => {
    class BlockingStore extends MemoryStore {
      private releaseGate: () => void = () => undefined;
      private readonly gate = new Promise<void>((resolve) => {
        this.releaseGate = resolve;
      });

      override async updateAnalysis(): Promise<void> {
        await this.gate;
      }

      resume(): void {
        this.releaseGate();
      }
    }

    const store = new BlockingStore();
    const { baseUrl } = await startServer(store);
    const root = await mkdtemp(path.join(os.tmpdir(), 'arch-intelligence-limit-'));
    tempDirectories.push(root);
    const project = await store.createProject('Resource limit');
    const repository = await store.createRepository({
      id: createRepositoryId(root),
      projectId: project.id,
      name: 'slow repository',
      rootPath: root,
    });

    const start = () =>
      requestJson(baseUrl, `/api/v1/repositories/${repository.id}/analyses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
    const first = await start();
    const second = await start();
    const rejected = await start();

    expect(first.response.status).toBe(202);
    expect(second.response.status).toBe(202);
    expect(rejected.response.status).toBe(429);
    const firstRunId = (first.body.data as { analysis: { id: string } }).analysis.id;
    const secondRunId = (second.body.data as { analysis: { id: string } }).analysis.id;
    store.resume();
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const [firstRun, secondRun] = await Promise.all([
        store.getAnalysis(firstRunId),
        store.getAnalysis(secondRunId),
      ]);
      if (firstRun?.status !== 'running' && secondRun?.status !== 'running') {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  });
});
