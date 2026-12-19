import {
  ArchitectureGraphSchema,
  CONTRACT_VERSION,
  DiagramSchema,
  StableIdSchema,
  type Diagram,
  type StableId,
} from '@arch-intelligence/contracts';
import type { GraphDiagramType } from '@arch-intelligence/diagram-engine';
import { z } from 'zod';

const envelopeSchema = z.object({
  contractVersion: z.literal(CONTRACT_VERSION),
  data: z.unknown(),
});
const projectSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  createdAt: z.string(),
});
const repositorySchema = z.object({
  id: StableIdSchema,
  projectId: z.string().uuid(),
  name: z.string(),
  rootPath: z.string(),
  createdAt: z.string(),
});
const analysisSchema = z.object({
  id: StableIdSchema,
  repositoryId: StableIdSchema,
  status: z.enum(['running', 'completed', 'partial', 'failed', 'cancelled']),
  progress: z.number().int().min(0).max(100),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
  graphId: StableIdSchema.optional(),
  errorMessage: z.string().optional(),
});
const answerSchema = z.object({
  answer: z.string(),
  claims: z.array(
    z.object({
      text: z.string(),
      kind: z.enum(['fact', 'inference', 'recommendation']),
      evidenceIds: z.array(z.string()),
    }),
  ),
  dataPolicy: z.enum(['local-only', 'remote-with-consent']),
});
const errorSchema = z.object({
  error: z.object({ message: z.string(), code: z.string() }),
});

export type Project = z.infer<typeof projectSchema>;
export type Repository = z.infer<typeof repositorySchema>;
export type Analysis = z.infer<typeof analysisSchema>;
export type ArchitectureAnswer = z.infer<typeof answerSchema>;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<S extends z.ZodType>(
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  schema: S,
  body?: unknown,
): Promise<z.output<S>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      ...(body === undefined
        ? {}
        : {
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }),
    });
  } catch {
    throw new ApiError(
      'Cannot reach the local API. Start the backend and try again.',
      0,
      'NETWORK',
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError(
      'The local API returned an invalid response.',
      response.status,
      'INVALID_RESPONSE',
    );
  }
  if (!response.ok) {
    const parsedError = errorSchema.safeParse(payload);
    throw new ApiError(
      parsedError.success ? parsedError.data.error.message : 'The API request failed.',
      response.status,
      parsedError.success ? parsedError.data.error.code : 'HTTP_ERROR',
    );
  }
  const envelope = envelopeSchema.safeParse(payload);
  if (!envelope.success) {
    throw new ApiError(
      'The local API response does not match the application contract.',
      response.status,
      'INVALID_RESPONSE',
    );
  }
  const parsed = schema.safeParse(envelope.data.data);
  if (!parsed.success) {
    throw new ApiError(
      'The local API returned data with an invalid shape.',
      response.status,
      'INVALID_RESPONSE',
    );
  }
  return parsed.data;
}

const api = {
  listProjects: () =>
    request('GET', '/api/v1/projects', z.object({ projects: z.array(projectSchema) })),
  createProject: (name: string) =>
    request('POST', '/api/v1/projects', z.object({ project: projectSchema }), { name }),
  listRepositories: (projectId?: string) =>
    request(
      'GET',
      `/api/v1/repositories${projectId === undefined ? '' : `?projectId=${encodeURIComponent(projectId)}`}`,
      z.object({ repositories: z.array(repositorySchema) }),
    ),
  createRepository: (projectId: string, rootPath: string) =>
    request('POST', '/api/v1/repositories', z.object({ repository: repositorySchema }), {
      projectId,
      rootPath,
    }),
  startAnalysis: (repositoryId: StableId) =>
    request(
      'POST',
      `/api/v1/repositories/${encodeURIComponent(repositoryId)}/analyses`,
      z.object({ analysis: analysisSchema }),
      {},
    ),
  getAnalysis: (runId: StableId) =>
    request(
      'GET',
      `/api/v1/analyses/${encodeURIComponent(runId)}`,
      z.object({ analysis: analysisSchema }),
    ),
  getLatestGraph: (repositoryId: StableId) =>
    request(
      'GET',
      `/api/v1/repositories/${encodeURIComponent(repositoryId)}/graphs/latest`,
      z.object({ graph: ArchitectureGraphSchema }),
    ),
  getDiagram: (graphId: StableId, type: GraphDiagramType) =>
    request(
      'GET',
      `/api/v1/graphs/${encodeURIComponent(graphId)}/diagrams/${type}`,
      z.object({ diagram: DiagramSchema }),
    ),
  saveDiagram: (diagram: Diagram) =>
    request(
      'PUT',
      `/api/v1/diagrams/${encodeURIComponent(diagram.id)}`,
      z.object({ diagram: DiagramSchema }),
      { diagram },
    ),
  ask: (graphId: StableId, question: string) =>
    request(
      'POST',
      `/api/v1/graphs/${encodeURIComponent(graphId)}/questions`,
      z.object({ answer: answerSchema }),
      { question },
    ),
  recommend: (graphId: StableId) =>
    request(
      'POST',
      `/api/v1/graphs/${encodeURIComponent(graphId)}/recommendations`,
      z.object({ answer: answerSchema }),
      {},
    ),
};

export default api;
