import { z } from 'zod';
import {
  ArchitectureGraphSchema,
  FindingSchema,
  StableIdSchema,
} from '@arch-intelligence/contracts';

const nonEmptyString = z.string().trim().min(1).max(20_000);

export const AIModelConfigurationSchema = z
  .object({
    providerId: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,63}$/i),
    modelId: nonEmptyString.max(256),
    endpoint: z.string().url().optional(),
    credentialRef: z.string().trim().min(1).max(256).optional(),
    region: z.string().trim().min(1).max(128).optional(),
    timeoutMs: z.number().int().min(100).max(120_000).default(30_000),
    maxRetries: z.number().int().min(0).max(5).default(1),
    maxInputTokens: z.number().int().min(256).max(1_000_000).optional(),
    maxOutputTokens: z.number().int().min(32).max(64_000).default(1_024),
    temperature: z.number().min(0).max(2).default(0.1),
  })
  .strict();

export const AIClaimSchema = z
  .object({
    text: nonEmptyString,
    kind: z.enum(['fact', 'inference', 'recommendation']),
    evidenceIds: z.array(StableIdSchema).min(1).max(64),
    confidence: z.number().min(0).max(1).optional(),
  })
  .strict()
  .superRefine((claim, context) => {
    if (new Set(claim.evidenceIds).size !== claim.evidenceIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['evidenceIds'],
        message: 'A claim cannot cite the same evidence more than once.',
      });
    }
    if (claim.kind === 'inference' && claim.confidence === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['confidence'],
        message: 'An inference must include an uncertainty score.',
      });
    }
  });

export const StructuredAIResponseSchema = z
  .object({
    claims: z.array(AIClaimSchema).max(100),
  })
  .strict();

export const AIArchitectureContextRequestSchema = z
  .object({
    graph: ArchitectureGraphSchema,
    findings: z.array(FindingSchema).optional(),
    model: AIModelConfigurationSchema,
    dataPolicy: z.enum(['local-only', 'remote-with-consent']).default('local-only'),
    remoteDataConsent: z.boolean().optional(),
    maxContextTokens: z.number().int().min(512).max(1_000_000).optional(),
  })
  .strict();

export type AIModelConfiguration = z.input<typeof AIModelConfigurationSchema>;
export type NormalizedAIModelConfiguration = z.output<typeof AIModelConfigurationSchema>;
export type AIClaim = z.infer<typeof AIClaimSchema>;
export type StructuredAIResponse = z.infer<typeof StructuredAIResponseSchema>;
export type AIArchitectureContextRequest = z.infer<typeof AIArchitectureContextRequestSchema>;
