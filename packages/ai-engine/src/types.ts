import type { ArchitectureGraph, Finding, StableId } from '@arch-intelligence/contracts';
import type {
  AIClaim,
  AIModelConfiguration,
  NormalizedAIModelConfiguration,
  StructuredAIResponse,
} from './contracts.js';

export type AIProviderErrorCode =
  | 'ABORTED'
  | 'AUTHENTICATION_FAILED'
  | 'CONTEXT_BUDGET_EXCEEDED'
  | 'CREDENTIAL_UNAVAILABLE'
  | 'INVALID_CONTEXT'
  | 'INVALID_MODEL_CONFIGURATION'
  | 'INVALID_PROVIDER_RESPONSE'
  | 'INVALID_RESPONSE'
  | 'LOCAL_ONLY_PROVIDER_REQUIRED'
  | 'NETWORK_ERROR'
  | 'PROVIDER_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'REMOTE_CONSENT_REQUIRED'
  | 'TIMEOUT'
  | 'UNSUPPORTED_CAPABILITY'
  | 'UNKNOWN_PROVIDER';

export class AIEngineError extends Error {
  constructor(
    readonly code: AIProviderErrorCode,
    message: string,
    readonly retryable = false,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'AIEngineError';
  }
}

export type StructuredOutputSupport = 'native' | 'prompted' | 'unsupported';
export type AuthenticationMode = 'api-key' | 'aws-credential-chain' | 'optional' | 'none';

export interface AIProviderCapabilities {
  structuredOutput: StructuredOutputSupport;
  local: boolean;
  cancellation: boolean;
  authentication: AuthenticationMode;
  maxContextTokens?: number;
}

export interface AIProviderRequest {
  modelId: string;
  endpoint?: string;
  region?: string;
  maxOutputTokens: number;
  temperature: number;
  systemPrompt: string;
  userPrompt: string;
  credential?: string;
  signal?: AbortSignal;
}

export interface AIProvider {
  readonly id: string;
  getCapabilities(model: NormalizedAIModelConfiguration): AIProviderCapabilities;
  generate(request: AIProviderRequest): Promise<string>;
}

export interface AICredentialResolver {
  resolve(reference: string, providerId: string): Promise<string | undefined>;
}

export type AIArchitectureTask =
  | 'architecture-explanation'
  | 'repository-question'
  | 'component-explanation'
  | 'dependency-explanation'
  | 'architecture-summary'
  | 'recommendations'
  | 'finding-explanation'
  | 'architecture-comparison';

export interface AIExecutionOptions {
  model: AIModelConfiguration;
  dataPolicy?: 'local-only' | 'remote-with-consent';
  remoteDataConsent?: boolean;
  maxContextTokens?: number;
  signal?: AbortSignal;
}

export interface ArchitectureQueryInput extends AIExecutionOptions {
  graph: ArchitectureGraph;
  findings?: readonly Finding[];
}

export interface RepositoryQuestionInput extends ArchitectureQueryInput {
  question: string;
}

export interface ComponentExplanationInput extends ArchitectureQueryInput {
  componentId: StableId;
}

export interface DependencyExplanationInput extends ArchitectureQueryInput {
  relationshipId: StableId;
}

export interface FindingExplanationInput extends ArchitectureQueryInput {
  findingId: StableId;
}

export interface ArchitectureComparisonInput extends AIExecutionOptions {
  baselineGraph: ArchitectureGraph;
  currentGraph: ArchitectureGraph;
  findings?: readonly Finding[];
}

export interface AIArchitectureResponse {
  task: AIArchitectureTask;
  providerId: string;
  modelId: string;
  answer: string;
  claims: AIClaim[];
  includedEvidenceIds: StableId[];
  omittedContextItems: number;
  estimatedInputTokens: number;
  dataPolicy: 'local-only' | 'remote-with-consent';
}

export interface AIEngineOptions {
  providers?: readonly AIProvider[];
  credentialResolver?: AICredentialResolver;
  sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
}

export interface BedrockConverseInput {
  modelId: string;
  system: { text: string }[];
  messages: { role: 'user'; content: { text: string }[] }[];
  inferenceConfig: {
    maxTokens: number;
    temperature: number;
  };
}

export interface BedrockConverseOutput {
  output?: {
    message?: {
      content?: { text?: string }[];
    };
  };
}

export interface BedrockConverseTransport {
  converse(
    input: BedrockConverseInput,
    options?: { signal?: AbortSignal; region?: string },
  ): Promise<BedrockConverseOutput>;
}

export interface ArchitectureGraphSet {
  graphs: readonly ArchitectureGraph[];
  findings?: readonly Finding[];
}

export interface InternalPreparedContext {
  promptText: string;
  includedEvidenceIds: StableId[];
  omittedItems: number;
  estimatedTokens: number;
}

export type {
  AIClaim,
  AIModelConfiguration,
  NormalizedAIModelConfiguration,
  StructuredAIResponse,
  ArchitectureGraph,
  Finding,
};
