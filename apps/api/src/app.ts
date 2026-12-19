import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  AnalysisRunSchema,
  CONTRACT_VERSION,
  DiagramSchema,
  RepositoryPathSchema,
  idSchemaFor,
} from '@arch-intelligence/contracts';
import {
  createRepositoryId,
  createStableId,
  validateDiagramAgainstGraph,
} from '@arch-intelligence/core';
import { analyzeRepository } from '@arch-intelligence/code-analyzer';
import { discoverArchitecture } from '@arch-intelligence/architecture-discovery';
import {
  ArchitectureAIEngine,
  AIEngineError,
  OllamaProvider,
  type AIModelConfiguration,
} from '@arch-intelligence/ai-engine';
import { generateGraphDiagram, type GraphDiagramType } from '@arch-intelligence/diagram-engine';
import { z, ZodError, type ZodType } from 'zod';
import type { AnalysisRecord, ApplicationStore } from './store.js';

const API_PREFIX = '/api/v1';
const MAX_BODY_BYTES = 1_000_000;
const MAX_ACTIVE_ANALYSES = 2;

const projectRequestSchema = z.object({ name: z.string().trim().min(1).max(120) }).strict();
const repositoryRequestSchema = z
  .object({
    projectId: z.string().uuid(),
    name: z.string().trim().min(1).max(120).optional(),
    rootPath: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .refine((value) => !value.includes('\0')),
  })
  .strict();
const analysisRequestSchema = z
  .object({
    includePaths: z.array(RepositoryPathSchema).max(100).default([]),
    excludePaths: z.array(RepositoryPathSchema).max(100).default([]),
  })
  .strict()
  .default({ includePaths: [], excludePaths: [] });
const questionRequestSchema = z.object({ question: z.string().trim().min(1).max(4000) }).strict();
const comparisonRequestSchema = z
  .object({
    baselineGraphId: idSchemaFor('architecture-graph'),
    currentGraphId: idSchemaFor('architecture-graph'),
  })
  .strict();
const diagramRequestSchema = z
  .object({ diagram: DiagramSchema })
  .strict()
  .superRefine(({ diagram }, context) => {
    for (const [kind, elements] of [
      ['nodes', diagram.nodes],
      ['edges', diagram.edges],
    ] as const) {
      elements.forEach((element, index) => {
        const annotation = element.extensions['diagram-engine:annotation'];
        if (typeof annotation === 'string' && annotation.length > 4000) {
          context.addIssue({
            code: 'custom',
            path: ['diagram', kind, index, 'extensions', 'diagram-engine:annotation'],
            message: 'Diagram annotations must not exceed 4000 characters.',
          });
        }
      });
    }
  });
const preferencesRequestSchema = z
  .object({
    preferences: z.record(z.string().max(80), z.unknown()).superRefine((value, context) => {
      if (Object.keys(value).length > 100) {
        context.addIssue({ code: 'custom', message: 'At most 100 preferences may be saved.' });
      }
    }),
  })
  .strict();
const projectIdSchema = z.string().uuid();

export interface ApiOptions {
  ai?: ArchitectureAIEngine;
  aiModel?: AIModelConfiguration;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code:
      | 'INVALID_ARGUMENT'
      | 'NOT_FOUND'
      | 'CONFLICT'
      | 'RESOURCE_LIMIT'
      | 'DEPENDENCY_UNAVAILABLE'
      | 'INTERNAL',
    message: string,
    readonly violations: { path: (string | number)[]; code: string; message: string }[] = [],
  ) {
    super(message);
  }
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.replace(/^\[|\]$/g, '').toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '::1' ||
    (isIP(normalized) === 4 && normalized.startsWith('127.'))
  );
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const content = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(content),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(content);
}

function success(data: unknown): { contractVersion: typeof CONTRACT_VERSION; data: unknown } {
  return { contractVersion: CONTRACT_VERSION, data };
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > MAX_BODY_BYTES) {
      throw new HttpError(413, 'RESOURCE_LIMIT', 'Request body exceeds the 1 MB limit.');
    }
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new HttpError(400, 'INVALID_ARGUMENT', 'Request body must contain valid JSON.');
  }
}

async function validatedBody<T>(request: IncomingMessage, schema: ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await readJson(request));
  if (!parsed.success) {
    throw new HttpError(
      400,
      'INVALID_ARGUMENT',
      'Request validation failed.',
      parsed.error.issues.map((issue) => ({
        path: issue.path.filter(
          (part): part is string | number => typeof part === 'string' || typeof part === 'number',
        ),
        code: issue.code,
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}

function errorResponse(
  error: HttpError | ZodError | unknown,
  response: ServerResponse,
  requestId: string,
): void {
  if (error instanceof ZodError) {
    sendJson(response, 400, {
      contractVersion: CONTRACT_VERSION,
      requestId,
      error: {
        code: 'INVALID_ARGUMENT',
        message: 'Request validation failed.',
        retryable: false,
        violations: error.issues.map((issue) => ({
          path: issue.path.filter(
            (part): part is string | number => typeof part === 'string' || typeof part === 'number',
          ),
          code: issue.code,
          message: issue.message,
        })),
      },
    });
    return;
  }
  if (error instanceof HttpError) {
    sendJson(response, error.status, {
      contractVersion: CONTRACT_VERSION,
      requestId,
      error: {
        code: error.code,
        message: error.message,
        retryable: error.status >= 500,
        violations: error.violations,
      },
    });
    return;
  }

  const aiUnavailable = error instanceof AIEngineError;
  const status = aiUnavailable ? 503 : 500;
  const code = aiUnavailable ? 'DEPENDENCY_UNAVAILABLE' : 'INTERNAL';
  const message = aiUnavailable
    ? 'The configured local AI provider is unavailable or rejected the request.'
    : 'The request could not be completed.';
  console.error(JSON.stringify({ event: 'api.request.failed', requestId, code }));
  sendJson(response, status, {
    contractVersion: CONTRACT_VERSION,
    requestId,
    error: { code, message, retryable: status >= 500, violations: [] },
  });
}

function pathId(pathname: string, prefix: string): string | undefined {
  if (!pathname.startsWith(`${prefix}/`)) {
    return undefined;
  }
  const value = pathname.slice(prefix.length + 1);
  if (value.length === 0 || value.includes('/')) {
    return undefined;
  }
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

function checked<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(
      400,
      'INVALID_ARGUMENT',
      'Request validation failed.',
      result.error.issues.map((issue) => ({
        path: issue.path.filter(
          (part): part is string | number => typeof part === 'string' || typeof part === 'number',
        ),
        code: issue.code,
        message: issue.message,
      })),
    );
  }
  return result.data;
}

async function validateRepositoryRoot(input: string): Promise<string> {
  if (!path.isAbsolute(input)) {
    throw new HttpError(400, 'INVALID_ARGUMENT', 'Repository path must be absolute.');
  }
  let canonical: string;
  try {
    canonical = await realpath(input);
    const info = await stat(canonical);
    if (!info.isDirectory()) {
      throw new HttpError(400, 'INVALID_ARGUMENT', 'Repository path must refer to a directory.');
    }
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }
    throw new HttpError(400, 'INVALID_ARGUMENT', 'Repository directory is unavailable.');
  }
  if (path.resolve(canonical) === path.parse(canonical).root) {
    throw new HttpError(
      400,
      'INVALID_ARGUMENT',
      'Filesystem roots cannot be registered as repositories.',
    );
  }
  return canonical;
}

function serializeAnalysis(record: AnalysisRecord): AnalysisRecord {
  return record;
}

export function createApiServer(store: ApplicationStore, options: ApiOptions = {}): Server {
  const ai = options.ai ?? new ArchitectureAIEngine({ providers: [new OllamaProvider()] });
  const aiModel: AIModelConfiguration = options.aiModel ?? {
    providerId: 'ollama',
    modelId: process.env.OLLAMA_MODEL ?? 'qwen2.5-coder:7b',
    endpoint: process.env.OLLAMA_ENDPOINT ?? 'http://127.0.0.1:11434',
    timeoutMs: 30_000,
    maxRetries: 0,
    maxOutputTokens: 1024,
    temperature: 0.1,
  };
  let activeAnalyses = 0;

  const runAnalysis = async (
    record: AnalysisRecord,
    rootPath: string,
    includePaths: string[],
    excludePaths: string[],
  ): Promise<void> => {
    try {
      record = { ...record, progress: 10 };
      await store.updateAnalysis(record);
      const analysis = await analyzeRepository(rootPath, {
        repositoryId: record.repositoryId,
        include: includePaths,
        exclude: excludePaths,
        maxFiles: 5000,
        maxDirectories: 10_000,
        maxFileSizeBytes: 2 * 1024 * 1024,
        maxTotalBytes: 100 * 1024 * 1024,
        parseTimeoutMs: 1000,
      });
      record = { ...record, progress: 65 };
      await store.updateAnalysis(record);
      const discovered = discoverArchitecture(analysis);
      const finishedAt = new Date().toISOString();
      const analysisRun = AnalysisRunSchema.parse({
        ...discovered.analysisRun,
        id: record.id,
        startedAt: record.startedAt,
        finishedAt,
      });
      record = {
        ...record,
        status: analysisRun.status,
        progress: 100,
        finishedAt,
        graphId: discovered.graph.id,
        analysisRun,
      };
      await store.completeAnalysis(record, analysisRun, discovered.graph);
    } catch (error) {
      const failed: AnalysisRecord = {
        ...record,
        status: 'failed',
        progress: 100,
        finishedAt: new Date().toISOString(),
        errorMessage: 'Repository analysis failed. Check that the selected folder is accessible.',
      };
      try {
        await store.updateAnalysis(failed);
      } catch {
        console.error(
          JSON.stringify({ event: 'analysis.status_persist_failed', runId: record.id }),
        );
      }
      console.error(
        JSON.stringify({
          event: 'analysis.failed',
          runId: record.id,
          errorCode: error instanceof Error ? error.name : 'unknown',
        }),
      );
    } finally {
      activeAnalyses -= 1;
    }
  };

  const server = createServer((request, response) => {
    const requestId = randomUUID();
    const origin = request.headers.origin;
    if (origin !== undefined) {
      try {
        const parsedOrigin = new URL(origin);
        if (parsedOrigin.protocol === 'http:' && isLoopbackHost(parsedOrigin.hostname)) {
          response.setHeader('access-control-allow-origin', origin);
          response.setHeader('vary', 'Origin');
          response.setHeader('access-control-allow-headers', 'content-type');
          response.setHeader('access-control-allow-methods', 'GET, POST, PUT, OPTIONS');
        }
      } catch {
        response.setHeader('vary', 'Origin');
      }
    }
    if (request.method === 'OPTIONS') {
      response.writeHead(204).end();
      return;
    }

    void (async () => {
      try {
        const url = new URL(request.url ?? '/', 'http://localhost');
        const pathname = url.pathname;
        if (request.method === 'GET' && pathname === '/healthz') {
          sendJson(response, 200, success({ status: 'ok' }));
          return;
        }
        if (request.method === 'GET' && pathname === '/readyz') {
          try {
            await store.isReady();
          } catch {
            throw new HttpError(503, 'DEPENDENCY_UNAVAILABLE', 'Application storage is not ready.');
          }
          sendJson(response, 200, success({ status: 'ready' }));
          return;
        }

        if (request.method === 'GET' && pathname === `${API_PREFIX}/projects`) {
          sendJson(response, 200, success({ projects: await store.listProjects() }));
          return;
        }
        if (request.method === 'POST' && pathname === `${API_PREFIX}/projects`) {
          const input = await validatedBody(request, projectRequestSchema);
          sendJson(response, 201, success({ project: await store.createProject(input.name) }));
          return;
        }
        if (request.method === 'GET' && pathname === `${API_PREFIX}/repositories`) {
          const projectId = url.searchParams.get('projectId') ?? undefined;
          if (projectId !== undefined) {
            checked(projectIdSchema, projectId);
          }
          sendJson(
            response,
            200,
            success({ repositories: await store.listRepositories(projectId) }),
          );
          return;
        }
        if (request.method === 'POST' && pathname === `${API_PREFIX}/repositories`) {
          const input = await validatedBody(request, repositoryRequestSchema);
          const projectExists = (await store.listProjects()).some(
            (project) => project.id === input.projectId,
          );
          if (!projectExists) {
            throw new HttpError(404, 'NOT_FOUND', 'Project was not found.');
          }
          const rootPath = await validateRepositoryRoot(input.rootPath);
          const comparePath = (value: string) =>
            process.platform === 'win32' ? value.toLowerCase() : value;
          const duplicate = (await store.listRepositories(input.projectId)).some(
            (repository) => comparePath(repository.rootPath) === comparePath(rootPath),
          );
          if (duplicate) {
            throw new HttpError(409, 'CONFLICT', 'This folder is already registered.');
          }
          const repository = await store.createRepository({
            id: createRepositoryId(
              process.platform === 'win32' ? rootPath.toLowerCase() : rootPath,
            ),
            projectId: input.projectId,
            name: input.name ?? path.basename(rootPath),
            rootPath,
          });
          sendJson(response, 201, success({ repository }));
          return;
        }

        const analysisPath =
          request.method === 'POST'
            ? pathname.match(new RegExp(`^${API_PREFIX}/repositories/([^/]+)/analyses$`))
            : null;
        if (analysisPath?.[1] !== undefined) {
          let repositoryId: string;
          try {
            repositoryId = decodeURIComponent(analysisPath[1]);
          } catch {
            throw new HttpError(400, 'INVALID_ARGUMENT', 'Repository identifier is malformed.');
          }
          if (repositoryId === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'Repository was not found.');
          }
          const input = await validatedBody(request, analysisRequestSchema);
          const repository = await store.getRepository(repositoryId);
          if (repository === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'Repository was not found.');
          }
          if (activeAnalyses >= MAX_ACTIVE_ANALYSES) {
            throw new HttpError(
              429,
              'RESOURCE_LIMIT',
              'The local analysis limit has been reached.',
            );
          }
          const record: AnalysisRecord = {
            id: createStableId('analysis-run', [repositoryId, randomUUID()]),
            repositoryId: repository.id,
            status: 'running',
            progress: 0,
            startedAt: new Date().toISOString(),
          };
          activeAnalyses += 1;
          try {
            await store.createAnalysis(record);
          } catch (error) {
            activeAnalyses -= 1;
            throw error;
          }
          void runAnalysis(record, repository.rootPath, input.includePaths, input.excludePaths);
          sendJson(response, 202, success({ analysis: serializeAnalysis(record) }));
          return;
        }

        const runId = pathId(pathname, `${API_PREFIX}/analyses`);
        if (request.method === 'GET' && runId !== undefined) {
          const record = await store.getAnalysis(runId);
          if (record === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'Analysis run was not found.');
          }
          sendJson(response, 200, success({ analysis: serializeAnalysis(record) }));
          return;
        }

        const latestRepository = pathname.match(
          new RegExp(`^${API_PREFIX}/repositories/([^/]+)/graphs/latest$`),
        );
        if (request.method === 'GET' && latestRepository?.[1] !== undefined) {
          const repositoryId = decodeURIComponent(latestRepository[1]);
          const graph = await store.getLatestGraph(repositoryId);
          if (graph === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'No architecture graph is available yet.');
          }
          sendJson(response, 200, success({ graph }));
          return;
        }

        const graphDiagram = pathname.match(
          new RegExp(`^${API_PREFIX}/graphs/([^/]+)/diagrams/([^/]+)$`),
        );
        if (
          request.method === 'GET' &&
          graphDiagram?.[1] !== undefined &&
          graphDiagram[2] !== undefined
        ) {
          const graphId = decodeURIComponent(graphDiagram[1]);
          const diagramType = decodeURIComponent(graphDiagram[2]);
          const graph = await store.getGraph(graphId);
          if (graph === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'Architecture graph was not found.');
          }
          const allowedTypes = new Set<GraphDiagramType>([
            'c4-context',
            'c4-container',
            'component',
            'dependency',
            'uml-class',
            'data-flow',
          ]);
          if (!allowedTypes.has(diagramType as GraphDiagramType)) {
            throw new HttpError(400, 'INVALID_ARGUMENT', 'Unsupported graph diagram type.');
          }
          const persistParameter = url.searchParams.get('persist');
          if (
            persistParameter !== null &&
            persistParameter !== 'true' &&
            persistParameter !== 'false'
          ) {
            throw new HttpError(
              400,
              'INVALID_ARGUMENT',
              'The persist query parameter must be true or false.',
            );
          }
          let diagram = await store.getDiagram(graphId, diagramType);
          if (diagram === undefined) {
            diagram = generateGraphDiagram(graph, diagramType as GraphDiagramType);
            if (persistParameter !== 'false') {
              await store.saveDiagram(diagram);
            }
          }
          sendJson(response, 200, success({ diagram }));
          return;
        }

        if (request.method === 'POST' && pathname === `${API_PREFIX}/graphs/compare`) {
          const input = await validatedBody(request, comparisonRequestSchema);
          const baselineGraph = await store.getGraph(input.baselineGraphId);
          const currentGraph = await store.getGraph(input.currentGraphId);
          if (baselineGraph === undefined || currentGraph === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'Architecture graph was not found.');
          }
          if (baselineGraph.repositoryId !== currentGraph.repositoryId) {
            throw new HttpError(
              400,
              'INVALID_ARGUMENT',
              'Architecture snapshots must belong to the same repository.',
            );
          }
          const comparison = await ai.compareArchitecture({
            baselineGraph,
            currentGraph,
            model: aiModel,
            dataPolicy: 'local-only',
          });
          sendJson(response, 200, success({ comparison }));
          return;
        }

        const graphId = pathId(pathname, `${API_PREFIX}/graphs`);
        if (request.method === 'GET' && graphId !== undefined) {
          const graph = await store.getGraph(graphId);
          if (graph === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'Architecture graph was not found.');
          }
          sendJson(response, 200, success({ graph }));
          return;
        }

        const diagramId = pathId(pathname, `${API_PREFIX}/diagrams`);
        if (request.method === 'PUT' && diagramId !== undefined) {
          const { diagram } = await validatedBody(request, diagramRequestSchema);
          if (diagram.id !== diagramId) {
            throw new HttpError(400, 'INVALID_ARGUMENT', 'Diagram id does not match the URL.');
          }
          const graph = await store.getGraph(diagram.graphId);
          if (graph === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'Architecture graph was not found.');
          }
          const existingDiagram = await store.getDiagram(diagram.graphId, diagram.diagramType);
          if (existingDiagram !== undefined && existingDiagram.id !== diagram.id) {
            throw new HttpError(409, 'CONFLICT', 'Diagram identity cannot be changed.');
          }
          const issues = validateDiagramAgainstGraph(graph, diagram);
          if (issues.length > 0) {
            throw new HttpError(
              400,
              'INVALID_ARGUMENT',
              'Diagram references are invalid.',
              issues.map((issue) => ({
                path: issue.path,
                code: issue.code,
                message: issue.message,
              })),
            );
          }
          await store.saveDiagram(diagram);
          sendJson(response, 200, success({ diagram }));
          return;
        }

        const graphQuestion = pathname.match(
          new RegExp(`^${API_PREFIX}/graphs/([^/]+)/questions$`),
        );
        if (request.method === 'POST' && graphQuestion?.[1] !== undefined) {
          const question = await validatedBody(request, questionRequestSchema);
          const graph = await store.getGraph(decodeURIComponent(graphQuestion[1]));
          if (graph === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'Architecture graph was not found.');
          }
          const answer = await ai.askRepositoryQuestion({
            graph,
            question: question.question,
            model: aiModel,
            dataPolicy: 'local-only',
          });
          sendJson(response, 200, success({ answer }));
          return;
        }

        const graphRecommendations = pathname.match(
          new RegExp(`^${API_PREFIX}/graphs/([^/]+)/recommendations$`),
        );
        if (request.method === 'POST' && graphRecommendations?.[1] !== undefined) {
          const graph = await store.getGraph(decodeURIComponent(graphRecommendations[1]));
          if (graph === undefined) {
            throw new HttpError(404, 'NOT_FOUND', 'Architecture graph was not found.');
          }
          const answer = await ai.recommendArchitecture({
            graph,
            model: aiModel,
            dataPolicy: 'local-only',
          });
          sendJson(response, 200, success({ answer }));
          return;
        }

        if (request.method === 'GET' && pathname === `${API_PREFIX}/preferences`) {
          sendJson(response, 200, success({ preferences: await store.getPreferences('local') }));
          return;
        }
        if (request.method === 'PUT' && pathname === `${API_PREFIX}/preferences`) {
          const input = await validatedBody(request, preferencesRequestSchema);
          await store.savePreferences('local', input.preferences);
          sendJson(response, 200, success({ preferences: input.preferences }));
          return;
        }

        throw new HttpError(404, 'NOT_FOUND', 'API route was not found.');
      } catch (error) {
        errorResponse(error, response, requestId);
      }
    })();
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.maxHeadersCount = 100;
  return server;
}
