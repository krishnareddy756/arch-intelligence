import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import { ArchitectureAIEngine, type AIProvider } from '@arch-intelligence/ai-engine';
import { createApiServer } from '../../api/src/app.js';
import { MemoryStore } from '../../api/src/store.js';
import { createMcpServer } from './server.js';
import type { McpServer } from '@modelcontextprotocol/server';

const servers: ReturnType<typeof createApiServer>[] = [];
const tempDirectories: string[] = [];
const clients: Client[] = [];
const mcpServers: McpServer[] = [];

async function startApi(store: MemoryStore) {
  const provider: AIProvider = {
    id: 'mcp-test-local',
    getCapabilities: () => ({
      structuredOutput: 'native',
      local: true,
      cancellation: true,
      authentication: 'none',
    }),
    generate: async () => JSON.stringify({ claims: [] }),
  };
  const server = createApiServer(store, {
    ai: new ArchitectureAIEngine({ providers: [provider] }),
    aiModel: {
      providerId: provider.id,
      modelId: 'test',
      timeoutMs: 1000,
      maxRetries: 0,
      maxOutputTokens: 128,
      temperature: 0,
    },
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

async function createRegisteredRepository(baseUrl: string, rootPath: string, name: string) {
  const projectResponse = await fetch(`${baseUrl}/api/v1/projects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  const project = (await projectResponse.json()) as {
    data: { project: { id: string } };
  };
  const repositoryResponse = await fetch(`${baseUrl}/api/v1/repositories`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ projectId: project.data.project.id, rootPath, name }),
  });
  const repository = (await repositoryResponse.json()) as {
    data: { repository: { id: string; name: string } };
  };
  return repository.data.repository;
}

async function createConnectedMcpClient(
  baseUrl: string,
  authorizedRoots: string[],
): Promise<{ client: Client; server: McpServer }> {
  const server = await createMcpServer({ apiBaseUrl: baseUrl, authorizedRoots });
  const client = new Client({ name: 'arch-intelligence-test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  clients.push(client);
  mcpServers.push(server);
  return { client, server };
}

async function callStructured<T>(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    throw new Error(JSON.stringify(result.structuredContent ?? result.content));
  }
  return result.structuredContent as T;
}

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(mcpServers.splice(0).map((server) => server.close()));
  await Promise.all(
    servers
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

describe('Arch Intelligence MCP server', () => {
  it('exposes typed tools and isolates analysis to authorized roots through the local API', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'arch-intelligence-mcp-'));
    const outsideRoot = await mkdtemp(path.join(os.tmpdir(), 'arch-intelligence-mcp-outside-'));
    tempDirectories.push(root, outsideRoot);
    await mkdir(path.join(root, 'src', 'services'), { recursive: true });
    await writeFile(
      path.join(root, 'src', 'services', 'orderService.ts'),
      'export class OrderService {}',
    );

    const store = new MemoryStore();
    const baseUrl = await startApi(store);
    const repository = await createRegisteredRepository(baseUrl, root, 'authorized');
    const outsideRepository = await createRegisteredRepository(
      baseUrl,
      outsideRoot,
      'not-authorized',
    );
    const { client } = await createConnectedMcpClient(baseUrl, [root]);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'analyze_repository',
        'get_analysis_status',
        'get_architecture_overview',
        'list_architecture_components',
        'inspect_architecture_component',
        'explore_architecture_dependencies',
        'get_architecture_diagram',
        'ask_architecture_question',
        'get_architecture_recommendations',
        'compare_architecture_analyses',
      ]),
    );
    expect(
      tools.tools.find((tool) => tool.name === 'analyze_repository')?.inputSchema,
    ).toBeDefined();
    expect(
      tools.tools.find((tool) => tool.name === 'get_architecture_overview')?.outputSchema,
    ).toBeDefined();

    const repositories = await callStructured<{
      repositories: { id: string; name: string }[];
    }>(client, 'list_architecture_repositories', {});
    expect(repositories.repositories).toEqual([
      expect.objectContaining({ id: repository.id, name: 'authorized' }),
    ]);

    const deniedAnalysis = await client.callTool({
      name: 'analyze_repository',
      arguments: { repositoryId: outsideRepository.id },
    });
    expect(deniedAnalysis.isError).toBe(true);
    expect(deniedAnalysis.structuredContent).toMatchObject({
      error: { code: 'NOT_FOUND' },
    });

    const invalidPaths = await client.callTool({
      name: 'analyze_repository',
      arguments: { repositoryId: repository.id, includePaths: ['../outside'] },
    });
    expect(invalidPaths.isError).toBe(true);

    const started = await callStructured<{ analysis: { id: string; status: string } }>(
      client,
      'analyze_repository',
      { repositoryId: repository.id },
    );
    expect(['running', 'completed', 'partial']).toContain(started.analysis.status);

    let analysis: { id: string; status: string; graphId?: string } = started.analysis;
    for (let attempt = 0; attempt < 200 && analysis.status === 'running'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const current = await callStructured<{ analysis: typeof analysis }>(
        client,
        'get_analysis_status',
        { analysisId: started.analysis.id },
      );
      analysis = current.analysis;
    }
    expect(['completed', 'partial']).toContain(analysis.status);
    expect(analysis.graphId).toBeDefined();

    const storedAnalysis = await store.getAnalysis(started.analysis.id);
    if (storedAnalysis?.analysisRun === undefined || storedAnalysis.graphId === undefined) {
      throw new Error('Expected the local API to persist a completed analysis result.');
    }
    const analyzedGraph = await store.getGraph(storedAnalysis.graphId);
    if (analyzedGraph === undefined) {
      throw new Error('Expected the completed analysis graph to be available.');
    }
    const sourceFileId =
      'source-file_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
    const componentId =
      'architecture-component_ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
    const inspectionGraph = {
      ...analyzedGraph,
      id: 'architecture-graph_dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      generatedAt: new Date(Date.now() + 1000).toISOString(),
      sourceFiles: [
        ...analyzedGraph.sourceFiles,
        {
          id: sourceFileId,
          repositoryId: repository.id,
          path: 'src/services/orderService.ts',
          languageId: 'typescript',
          sizeBytes: 30,
        },
      ],
      components: [
        ...analyzedGraph.components,
        {
          id: componentId,
          repositoryId: repository.id,
          name: 'OrderService',
          kind: 'service',
          sourceFileIds: [sourceFileId],
          symbolIds: [],
          tags: ['test-fixture'],
          provenance: {
            kind: 'user-authored' as const,
            evidenceIds: [],
            method: 'MCP integration fixture',
          },
          extensions: {},
        },
      ],
    };
    await store.completeAnalysis(
      { ...storedAnalysis, graphId: inspectionGraph.id },
      storedAnalysis.analysisRun,
      inspectionGraph,
    );
    analysis.graphId = inspectionGraph.id;

    const overview = await callStructured<{
      graphId: string;
      counts: { components: number };
    }>(client, 'get_architecture_overview', { repositoryId: repository.id });
    expect(overview.graphId).toBe(analysis.graphId);
    expect(overview.counts.components).toBeGreaterThan(0);

    const components = await callStructured<{
      components: { id: string; name: string }[];
    }>(client, 'list_architecture_components', { repositoryId: repository.id });
    const component = components.components[0];
    expect(component).toBeDefined();
    if (component === undefined) {
      throw new Error('Expected the analyzed repository to contain a component.');
    }
    const inspection = await callStructured<{
      component: { name: string; sourceFiles: { path: string }[] };
    }>(client, 'inspect_architecture_component', {
      repositoryId: repository.id,
      componentId,
    });
    expect(inspection.component.name).toBe('OrderService');
    expect(inspection.component.sourceFiles).toContainEqual({
      path: 'src/services/orderService.ts',
      id: sourceFileId,
      languageId: 'typescript',
      sizeBytes: 30,
    });
    expect(JSON.stringify(inspection)).not.toContain('export class OrderService');

    const diagram = await callStructured<{ totalNodes: number; nodes: unknown[] }>(
      client,
      'get_architecture_diagram',
      { repositoryId: repository.id, diagramType: 'data-flow' },
    );
    expect(diagram.totalNodes).toBeGreaterThan(0);
    expect(diagram.nodes.length).toBeLessThanOrEqual(100);
    expect(await store.getDiagram(analysis.graphId!, 'data-flow')).toBeUndefined();

    const currentGraph = {
      ...inspectionGraph,
      id: 'architecture-graph_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      generatedAt: new Date(Date.now() + 2000).toISOString(),
    };
    await store.completeAnalysis(
      { ...storedAnalysis, graphId: currentGraph.id },
      storedAnalysis.analysisRun,
      currentGraph,
    );
    const question = await callStructured<{ response: { dataPolicy: string } }>(
      client,
      'ask_architecture_question',
      { repositoryId: repository.id, question: 'Summarize this architecture.' },
    );
    expect(question.response.dataPolicy).toBe('local-only');
    const recommendations = await callStructured<{ response: { dataPolicy: string } }>(
      client,
      'get_architecture_recommendations',
      { repositoryId: repository.id },
    );
    expect(recommendations.response.dataPolicy).toBe('local-only');
    const comparison = await callStructured<{ comparison: { dataPolicy: string } }>(
      client,
      'compare_architecture_analyses',
      { baselineGraphId: inspectionGraph.id, currentGraphId: currentGraph.id },
    );
    expect(comparison.comparison.dataPolicy).toBe('local-only');
  }, 30_000);

  it('rejects non-loopback API URLs and filesystem roots before serving tools', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'arch-intelligence-mcp-config-'));
    tempDirectories.push(root);
    await expect(
      createMcpServer({ apiBaseUrl: 'https://example.com', authorizedRoots: [root] }),
    ).rejects.toThrow('loopback');
    await expect(
      createMcpServer({
        apiBaseUrl: 'http://127.0.0.1:3001',
        authorizedRoots: [path.parse(root).root],
      }),
    ).rejects.toThrow('non-root directory');
  });
});
