import { z } from 'zod';
import { AnalysisRunSchema, ArchitectureGraphSchema as GraphSchema } from './domain.js';
import {
  CONTRACT_VERSION,
  idSchemaFor,
  LanguageIdSchema,
  RepositoryPathSchema,
} from './primitives.js';

const requestIdSchema = z.string().uuid();

const repositoryInputSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('local'),
      rootPath: z
        .string()
        .min(1)
        .refine((path) => !path.includes('\0'), {
          message: 'Repository path must not contain a null character.',
        }),
    })
    .strict(),
  z
    .object({
      kind: z.literal('github'),
      owner: z.string().regex(/^[A-Za-z0-9-]+$/),
      repository: z.string().regex(/^[A-Za-z0-9._-]+$/),
      ref: z.string().min(1),
    })
    .strict(),
]);

export const AnalyzeRepositoryRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: requestIdSchema.optional(),
    repository: repositoryInputSchema,
    options: z
      .object({
        includePaths: z.array(RepositoryPathSchema).default([]),
        excludePaths: z.array(RepositoryPathSchema).default([]),
        languages: z.array(LanguageIdSchema).default([]),
      })
      .strict()
      .default({ includePaths: [], excludePaths: [], languages: [] }),
  })
  .strict();

const runSummarySchema = z
  .object({
    id: idSchemaFor('analysis-run'),
    repositoryId: idSchemaFor('repository'),
    status: z.enum(['running', 'completed', 'partial', 'failed', 'cancelled']),
    startedAt: AnalysisRunSchema.shape.startedAt,
    finishedAt: AnalysisRunSchema.shape.finishedAt,
    diagnosticCount: z.number().int().nonnegative(),
  })
  .strict();

export const AnalyzeRepositoryResponseSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: requestIdSchema.optional(),
    analysisRun: runSummarySchema,
    graphId: idSchemaFor('architecture-graph').optional(),
  })
  .strict()
  .superRefine((response, context) => {
    const { status, startedAt, finishedAt } = response.analysisRun;
    if (status === 'running' && finishedAt !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['analysisRun', 'finishedAt'],
        message: 'A running analysis must not have a finish timestamp.',
      });
    }
    if (status !== 'running' && finishedAt === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['analysisRun', 'finishedAt'],
        message: 'A terminal analysis status requires a finish timestamp.',
      });
    }
    if (finishedAt !== undefined && Date.parse(finishedAt) < Date.parse(startedAt)) {
      context.addIssue({
        code: 'custom',
        path: ['analysisRun', 'finishedAt'],
        message: 'Finish timestamp must not precede start timestamp.',
      });
    }
    if (['completed', 'partial'].includes(status) && response.graphId === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['graphId'],
        message: 'Completed analysis must identify its architecture graph.',
      });
    }
  });

export const GetArchitectureGraphRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: requestIdSchema.optional(),
    repositoryId: idSchemaFor('repository'),
    graphId: idSchemaFor('architecture-graph'),
  })
  .strict();

export const GetArchitectureGraphResponseSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: requestIdSchema.optional(),
    graph: GraphSchema,
  })
  .strict();

export const ContractErrorCodeSchema = z.enum([
  'INVALID_ARGUMENT',
  'NOT_FOUND',
  'CONFLICT',
  'PERMISSION_DENIED',
  'UNSUPPORTED',
  'RESOURCE_LIMIT',
  'CANCELLED',
  'DEPENDENCY_UNAVAILABLE',
  'INTERNAL',
]);

export const FieldViolationSchema = z
  .object({
    path: z.array(z.union([z.string(), z.number().int().nonnegative()])),
    code: z.string().min(1),
    message: z.string().min(1).max(500),
  })
  .strict();

export const ContractErrorResponseSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: requestIdSchema.optional(),
    error: z
      .object({
        code: ContractErrorCodeSchema,
        message: z.string().min(1).max(1000),
        retryable: z.boolean(),
        violations: z.array(FieldViolationSchema).default([]),
      })
      .strict(),
  })
  .strict();

export type AnalyzeRepositoryRequest = z.infer<typeof AnalyzeRepositoryRequestSchema>;
export type AnalyzeRepositoryResponse = z.infer<typeof AnalyzeRepositoryResponseSchema>;
export type GetArchitectureGraphRequest = z.infer<typeof GetArchitectureGraphRequestSchema>;
export type GetArchitectureGraphResponse = z.infer<typeof GetArchitectureGraphResponseSchema>;
export type ContractErrorCode = z.infer<typeof ContractErrorCodeSchema>;
export type FieldViolation = z.infer<typeof FieldViolationSchema>;
export type ContractErrorResponse = z.infer<typeof ContractErrorResponseSchema>;
