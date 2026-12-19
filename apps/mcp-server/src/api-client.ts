import {
  AnalysisRunSchema,
  ArchitectureGraphSchema,
  DiagramSchema,
  StableIdSchema,
  TimestampSchema,
  idSchemaFor,
} from '@arch-intelligence/contracts';
import { z } from 'zod';

const MAX_API_RESPONSE_BYTES = 16 * 1024 * 1024;
const API_TIMEOUT_MS = 60_000;

const repositorySchema = z
  .object({
    id: idSchemaFor('repository'),
    projectId: z.string().uuid(),
    name: z.string().min(1),
    rootPath: z.string().min(1),
    createdAt: TimestampSchema,
  })
  .strict();

const analysisRecordSchema = z
  .object({
    id: idSchemaFor('analysis-run'),
    repositoryId: idSchemaFor('repository'),
    status: z.enum(['running', 'completed', 'partial', 'failed', 'cancelled']),
    progress: z.number().int().min(0).max(100),
    startedAt: TimestampSchema,
    finishedAt: TimestampSchema.optional(),
    graphId: idSchemaFor('architecture-graph').optional(),
    errorMessage: z.string().optional(),
    analysisRun: AnalysisRunSchema.optional(),
  })
  .strict();

const aiClaimSchema = z
  .object({
    text: z.string(),
    kind: z.enum(['fact', 'inference', 'recommendation']),
    evidenceIds: z.array(idSchemaFor('evidence')),
    confidence: z.number().min(0).max(1).optional(),
  })
  .strict();

const aiResponseSchema = z
  .object({
    task: z.string(),
    providerId: z.string(),
    modelId: z.string(),
    answer: z.string(),
    claims: z.array(aiClaimSchema),
    includedEvidenceIds: z.array(idSchemaFor('evidence')),
    omittedContextItems: z.number().int().nonnegative(),
    estimatedInputTokens: z.number().int().nonnegative(),
    dataPolicy: z.enum(['local-only', 'remote-with-consent']),
  })
  .strict();

const successEnvelopeSchema = z
  .object({
    contractVersion: z.literal(1),
    data: z.unknown(),
  })
  .strict();

const errorEnvelopeSchema = z
  .object({
    contractVersion: z.literal(1),
    requestId: z.string().optional(),
    error: z
      .object({
        code: z.string(),
        retryable: z.boolean(),
      })
      .passthrough(),
  })
  .strict();

export class McpApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

async function readBoundedBody(response: Response): Promise<string> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_API_RESPONSE_BYTES) {
    throw new McpApiError(
      'RESOURCE_LIMIT',
      'The local API response exceeds the MCP size limit.',
      false,
    );
  }
  if (response.body === null) {
    return '';
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > MAX_API_RESPONSE_BYTES) {
        await reader.cancel();
        throw new McpApiError(
          'RESOURCE_LIMIT',
          'The local API response exceeds the MCP size limit.',
          false,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

function safeApiError(status: number, code: string, retryable: boolean): McpApiError {
  const messages: Record<string, string> = {
    INVALID_ARGUMENT: 'The local API rejected the request.',
    NOT_FOUND: 'The requested local architecture resource was not found.',
    CONFLICT: 'The local API could not apply the request because of a conflict.',
    RESOURCE_LIMIT: 'The local API resource limit was reached.',
    DEPENDENCY_UNAVAILABLE: 'A required local API dependency is unavailable.',
  };
  return new McpApiError(
    code,
    messages[code] ??
      (status >= 500 ? 'The local API request failed.' : 'The local API rejected the request.'),
    retryable,
  );
}

export class LocalApiClient {
  constructor(private readonly baseUrl: URL) {}

  private async request(
    path: string,
    method: 'GET' | 'POST',
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> {
    let response: Response;
    const timeoutSignal = AbortSignal.timeout(API_TIMEOUT_MS);
    const requestSignal =
      signal === undefined ? timeoutSignal : AbortSignal.any([signal, timeoutSignal]);
    try {
      response = await fetch(new URL(path, this.baseUrl), {
        method,
        ...(body === undefined
          ? {}
          : {
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }),
        redirect: 'error',
        signal: requestSignal,
      });
    } catch {
      if (signal?.aborted) {
        throw new McpApiError('CANCELLED', 'The MCP request was cancelled.', false);
      }
      if (timeoutSignal.aborted) {
        throw new McpApiError('TIMEOUT', 'The local API request exceeded its time limit.', true);
      }
      throw new McpApiError(
        'DEPENDENCY_UNAVAILABLE',
        'The local Arch Intelligence API could not be reached.',
        true,
      );
    }

    let bodyText: string;
    try {
      bodyText = await readBoundedBody(response);
    } catch (error) {
      if (error instanceof McpApiError) {
        throw error;
      }
      if (signal?.aborted) {
        throw new McpApiError('CANCELLED', 'The MCP request was cancelled.', false);
      }
      if (timeoutSignal.aborted) {
        throw new McpApiError('TIMEOUT', 'The local API request exceeded its time limit.', true);
      }
      throw new McpApiError('INTERNAL', 'The local API response could not be read.', false);
    }

    let decoded: unknown;
    try {
      decoded = JSON.parse(bodyText) as unknown;
    } catch {
      throw new McpApiError('INTERNAL', 'The local API returned an invalid response.', false);
    }

    if (!response.ok) {
      const error = errorEnvelopeSchema.safeParse(decoded);
      throw safeApiError(
        response.status,
        error.success ? error.data.error.code : 'INTERNAL',
        error.success && error.data.error.retryable,
      );
    }

    const envelope = successEnvelopeSchema.safeParse(decoded);
    if (!envelope.success) {
      throw new McpApiError(
        'INTERNAL',
        'The local API returned an invalid response envelope.',
        false,
      );
    }
    return envelope.data.data;
  }

  async listRepositories(signal?: AbortSignal) {
    const data = await this.request('/api/v1/repositories', 'GET', undefined, signal);
    return z
      .object({ repositories: z.array(repositorySchema) })
      .strict()
      .parse(data).repositories;
  }

  async startAnalysis(
    repositoryId: string,
    includePaths: string[],
    excludePaths: string[],
    signal?: AbortSignal,
  ) {
    const data = await this.request(
      `/api/v1/repositories/${encodeURIComponent(repositoryId)}/analyses`,
      'POST',
      { includePaths, excludePaths },
      signal,
    );
    return z.object({ analysis: analysisRecordSchema }).strict().parse(data).analysis;
  }

  async getAnalysis(analysisId: string, signal?: AbortSignal) {
    const data = await this.request(
      `/api/v1/analyses/${encodeURIComponent(analysisId)}`,
      'GET',
      undefined,
      signal,
    );
    return z.object({ analysis: analysisRecordSchema }).strict().parse(data).analysis;
  }

  async getLatestGraph(repositoryId: string, signal?: AbortSignal) {
    const data = await this.request(
      `/api/v1/repositories/${encodeURIComponent(repositoryId)}/graphs/latest`,
      'GET',
      undefined,
      signal,
    );
    return z.object({ graph: ArchitectureGraphSchema }).strict().parse(data).graph;
  }

  async getGraph(graphId: string, signal?: AbortSignal) {
    const data = await this.request(
      `/api/v1/graphs/${encodeURIComponent(graphId)}`,
      'GET',
      undefined,
      signal,
    );
    return z.object({ graph: ArchitectureGraphSchema }).strict().parse(data).graph;
  }

  async getDiagram(graphId: string, diagramType: string, signal?: AbortSignal) {
    const data = await this.request(
      `/api/v1/graphs/${encodeURIComponent(graphId)}/diagrams/${encodeURIComponent(diagramType)}?persist=false`,
      'GET',
      undefined,
      signal,
    );
    return z.object({ diagram: DiagramSchema }).strict().parse(data).diagram;
  }

  async askQuestion(graphId: string, question: string, signal?: AbortSignal) {
    const data = await this.request(
      `/api/v1/graphs/${encodeURIComponent(graphId)}/questions`,
      'POST',
      { question },
      signal,
    );
    return z.object({ answer: aiResponseSchema }).strict().parse(data).answer;
  }

  async getRecommendations(graphId: string, signal?: AbortSignal) {
    const data = await this.request(
      `/api/v1/graphs/${encodeURIComponent(graphId)}/recommendations`,
      'POST',
      {},
      signal,
    );
    return z.object({ answer: aiResponseSchema }).strict().parse(data).answer;
  }

  async compareGraphs(baselineGraphId: string, currentGraphId: string, signal?: AbortSignal) {
    const data = await this.request(
      '/api/v1/graphs/compare',
      'POST',
      {
        baselineGraphId,
        currentGraphId,
      },
      signal,
    );
    return z.object({ comparison: aiResponseSchema }).strict().parse(data).comparison;
  }
}

export const MCPRepositoryIdSchema = idSchemaFor('repository');
export const MCPAnalysisIdSchema = idSchemaFor('analysis-run');
export const MCPGraphIdSchema = idSchemaFor('architecture-graph');
export const MCPStableIdSchema = StableIdSchema;
