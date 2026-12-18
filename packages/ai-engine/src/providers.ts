import { isIP } from 'node:net';
import {
  AIEngineError,
  type NormalizedAIModelConfiguration,
  type AIProvider,
  type AIProviderCapabilities,
  type AIProviderRequest,
  type BedrockConverseTransport,
} from './types.js';

export type FetchImplementation = typeof fetch;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPath(value: unknown, ...path: string[]): unknown {
  let current = value;
  for (const key of path) {
    if (Array.isArray(current)) {
      const index = Number(key);
      if (!Number.isSafeInteger(index) || index < 0) {
        return undefined;
      }
      current = current[index];
    } else {
      if (!isRecord(current)) {
        return undefined;
      }
      current = current[key];
    }
  }
  return current;
}

function textFromParts(value: unknown): string {
  if (!Array.isArray(value)) {
    throw new AIEngineError(
      'INVALID_PROVIDER_RESPONSE',
      'The selected provider returned an unsupported response shape.',
    );
  }
  const text = value
    .filter(isRecord)
    .map((part) => part.text)
    .filter((part): part is string => typeof part === 'string')
    .join('');
  if (text.trim().length === 0) {
    throw new AIEngineError(
      'INVALID_PROVIDER_RESPONSE',
      'The selected provider returned no text content.',
    );
  }
  return text;
}

function validateEndpoint(
  configuredEndpoint: string | undefined,
  defaultEndpoint: string,
  route: string,
  allowLoopbackHttp: boolean,
): URL {
  let base: URL;
  try {
    base = new URL(configuredEndpoint ?? defaultEndpoint);
  } catch {
    throw new AIEngineError('INVALID_MODEL_CONFIGURATION', 'The provider endpoint is invalid.');
  }
  const hostname = base.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLoopback =
    hostname === 'localhost' ||
    hostname === '::1' ||
    (isIP(hostname) === 4 && hostname.startsWith('127.'));
  if (
    (base.protocol !== 'https:' &&
      !(allowLoopbackHttp && base.protocol === 'http:' && isLoopback)) ||
    base.username.length > 0 ||
    base.password.length > 0 ||
    base.search.length > 0 ||
    base.hash.length > 0
  ) {
    throw new AIEngineError(
      'INVALID_MODEL_CONFIGURATION',
      'Provider endpoints must use HTTPS; HTTP is allowed only for a loopback local provider.',
    );
  }
  base.pathname = `${base.pathname.replace(/\/+$/, '')}/${route.replace(/^\/+/, '')}`;
  return base;
}

function requireCredential(request: AIProviderRequest): string {
  if (request.credential === undefined || request.credential.trim().length === 0) {
    throw new AIEngineError(
      'CREDENTIAL_UNAVAILABLE',
      'The selected provider requires a credential reference resolved by the host.',
    );
  }
  return request.credential;
}

function retryAfter(response: Response): number | undefined {
  const raw = response.headers.get('retry-after');
  if (raw === null) {
    return undefined;
  }
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 30_000);
  }
  const timestamp = Date.parse(raw);
  return Number.isNaN(timestamp)
    ? undefined
    : Math.min(Math.max(0, timestamp - Date.now()), 30_000);
}

function statusError(response: Response): AIEngineError {
  if (response.status === 401 || response.status === 403) {
    return new AIEngineError(
      'AUTHENTICATION_FAILED',
      'The provider rejected the configured credentials or permissions.',
    );
  }
  if (response.status === 408 || response.status === 504) {
    return new AIEngineError(
      'TIMEOUT',
      'The provider request timed out.',
      true,
      retryAfter(response),
    );
  }
  if (response.status === 429) {
    return new AIEngineError(
      'RATE_LIMITED',
      'The provider rate limit was reached.',
      true,
      retryAfter(response),
    );
  }
  if (response.status >= 500) {
    return new AIEngineError(
      'PROVIDER_UNAVAILABLE',
      'The provider is temporarily unavailable.',
      true,
      retryAfter(response),
    );
  }
  return new AIEngineError(
    'INVALID_PROVIDER_RESPONSE',
    `The provider returned HTTP ${response.status}.`,
  );
}

abstract class HttpAIProvider implements AIProvider {
  abstract readonly id: string;

  protected constructor(protected readonly fetchImplementation: FetchImplementation = fetch) {}

  abstract getCapabilities(model: NormalizedAIModelConfiguration): AIProviderCapabilities;
  abstract generate(request: AIProviderRequest): Promise<string>;

  protected async postJson(
    url: URL,
    headers: Readonly<Record<string, string>>,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImplementation(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        redirect: 'error',
        ...(signal === undefined ? {} : { signal }),
      });
    } catch {
      if (signal?.aborted) {
        throw new AIEngineError('ABORTED', 'The provider request was cancelled.');
      }
      throw new AIEngineError(
        'NETWORK_ERROR',
        'The provider request could not be completed.',
        true,
      );
    }
    if (!response.ok) {
      throw statusError(response);
    }
    try {
      return await response.json();
    } catch {
      throw new AIEngineError(
        'INVALID_PROVIDER_RESPONSE',
        'The provider returned a response that was not valid JSON.',
      );
    }
  }
}

export class OpenAIProvider extends HttpAIProvider {
  readonly id = 'openai';

  constructor(fetchImplementation?: FetchImplementation) {
    super(fetchImplementation);
  }

  getCapabilities(): AIProviderCapabilities {
    return {
      structuredOutput: 'native',
      local: false,
      cancellation: true,
      authentication: 'api-key',
    };
  }

  async generate(request: AIProviderRequest): Promise<string> {
    const url = validateEndpoint(
      request.endpoint,
      'https://api.openai.com',
      'v1/chat/completions',
      false,
    );
    const response = await this.postJson(
      url,
      { authorization: `Bearer ${requireCredential(request)}` },
      {
        model: request.modelId,
        messages: [
          { role: 'system', content: request.systemPrompt },
          { role: 'user', content: request.userPrompt },
        ],
        max_tokens: request.maxOutputTokens,
        temperature: request.temperature,
        response_format: { type: 'json_object' },
      },
      request.signal,
    );
    const content = readPath(response, 'choices', '0', 'message', 'content');
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new AIEngineError(
        'INVALID_PROVIDER_RESPONSE',
        'OpenAI returned no structured message content.',
      );
    }
    return content;
  }
}

export class AnthropicProvider extends HttpAIProvider {
  readonly id = 'anthropic';

  constructor(fetchImplementation?: FetchImplementation) {
    super(fetchImplementation);
  }

  getCapabilities(): AIProviderCapabilities {
    return {
      structuredOutput: 'prompted',
      local: false,
      cancellation: true,
      authentication: 'api-key',
    };
  }

  async generate(request: AIProviderRequest): Promise<string> {
    const url = validateEndpoint(
      request.endpoint,
      'https://api.anthropic.com',
      'v1/messages',
      false,
    );
    const response = await this.postJson(
      url,
      {
        'x-api-key': requireCredential(request),
        'anthropic-version': '2023-06-01',
      },
      {
        model: request.modelId,
        max_tokens: request.maxOutputTokens,
        temperature: request.temperature,
        system: request.systemPrompt,
        messages: [{ role: 'user', content: request.userPrompt }],
      },
      request.signal,
    );
    return textFromParts(readPath(response, 'content'));
  }
}

export class GeminiProvider extends HttpAIProvider {
  readonly id = 'gemini';

  constructor(fetchImplementation?: FetchImplementation) {
    super(fetchImplementation);
  }

  getCapabilities(): AIProviderCapabilities {
    return {
      structuredOutput: 'native',
      local: false,
      cancellation: true,
      authentication: 'api-key',
    };
  }

  async generate(request: AIProviderRequest): Promise<string> {
    const base = validateEndpoint(
      request.endpoint,
      'https://generativelanguage.googleapis.com',
      `v1beta/models/${encodeURIComponent(request.modelId)}:generateContent`,
      false,
    );
    const url = new URL(base);
    const response = await this.postJson(
      url,
      { 'x-goog-api-key': requireCredential(request) },
      {
        systemInstruction: { parts: [{ text: request.systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: request.userPrompt }] }],
        generationConfig: {
          maxOutputTokens: request.maxOutputTokens,
          temperature: request.temperature,
          responseMimeType: 'application/json',
        },
      },
      request.signal,
    );
    const parts = readPath(response, 'candidates', '0', 'content', 'parts');
    return textFromParts(parts);
  }
}

function endpointIsLoopback(endpoint: string | undefined): boolean {
  try {
    const url = new URL(endpoint ?? 'http://127.0.0.1:11434');
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return (
      hostname === 'localhost' ||
      hostname === '::1' ||
      (isIP(hostname) === 4 && hostname.startsWith('127.'))
    );
  } catch {
    return false;
  }
}

export class OllamaProvider extends HttpAIProvider {
  readonly id = 'ollama';

  constructor(fetchImplementation?: FetchImplementation) {
    super(fetchImplementation);
  }

  getCapabilities(model: NormalizedAIModelConfiguration): AIProviderCapabilities {
    return {
      structuredOutput: 'native',
      local: endpointIsLoopback(model.endpoint),
      cancellation: true,
      authentication: model.credentialRef === undefined ? 'none' : 'optional',
    };
  }

  async generate(request: AIProviderRequest): Promise<string> {
    const url = validateEndpoint(request.endpoint, 'http://127.0.0.1:11434', 'api/chat', true);
    const headers =
      request.credential === undefined ? {} : { authorization: `Bearer ${request.credential}` };
    const response = await this.postJson(
      url,
      headers,
      {
        model: request.modelId,
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: request.systemPrompt },
          { role: 'user', content: request.userPrompt },
        ],
        options: {
          num_predict: request.maxOutputTokens,
          temperature: request.temperature,
        },
      },
      request.signal,
    );
    const content = readPath(response, 'message', 'content');
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new AIEngineError(
        'INVALID_PROVIDER_RESPONSE',
        'Ollama returned no structured message content.',
      );
    }
    return content;
  }
}

export class BedrockProvider implements AIProvider {
  readonly id = 'bedrock';

  constructor(private readonly transport: BedrockConverseTransport) {}

  getCapabilities(): AIProviderCapabilities {
    return {
      structuredOutput: 'prompted',
      local: false,
      cancellation: true,
      authentication: 'aws-credential-chain',
    };
  }

  async generate(request: AIProviderRequest): Promise<string> {
    let response;
    try {
      response = await this.transport.converse(
        {
          modelId: request.modelId,
          system: [{ text: request.systemPrompt }],
          messages: [{ role: 'user', content: [{ text: request.userPrompt }] }],
          inferenceConfig: {
            maxTokens: request.maxOutputTokens,
            temperature: request.temperature,
          },
        },
        {
          ...(request.signal === undefined ? {} : { signal: request.signal }),
          ...(request.region === undefined ? {} : { region: request.region }),
        },
      );
    } catch (error) {
      if (error instanceof AIEngineError) {
        throw error;
      }
      if (request.signal?.aborted) {
        throw new AIEngineError('ABORTED', 'The Bedrock request was cancelled.');
      }
      throw new AIEngineError(
        'PROVIDER_UNAVAILABLE',
        'The Bedrock transport request failed.',
        true,
      );
    }
    return textFromParts(readPath(response, 'output', 'message', 'content'));
  }
}

export interface DefaultAIProviderOptions {
  fetchImplementation?: FetchImplementation;
  bedrockTransport?: BedrockConverseTransport;
}

export function createDefaultAIProviders(options: DefaultAIProviderOptions = {}): AIProvider[] {
  const fetchImplementation = options.fetchImplementation;
  return [
    new AnthropicProvider(fetchImplementation),
    new OpenAIProvider(fetchImplementation),
    new GeminiProvider(fetchImplementation),
    new OllamaProvider(fetchImplementation),
    ...(options.bedrockTransport === undefined
      ? []
      : [new BedrockProvider(options.bedrockTransport)]),
  ];
}
