import { describe, expect, it, vi } from 'vitest';
import {
  AIModelConfigurationSchema,
  AnthropicProvider,
  BedrockProvider,
  GeminiProvider,
  OllamaProvider,
  OpenAIProvider,
  type AIProviderRequest,
} from '../src/index.js';

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function createMockFetch(responseBody: unknown): {
  fetchImplementation: typeof fetch;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetchImplementation: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), ...(init === undefined ? {} : { init }) });
    return new Response(JSON.stringify(responseBody), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetchImplementation, calls };
}

const request: AIProviderRequest = {
  modelId: 'fixture-model',
  maxOutputTokens: 512,
  temperature: 0.1,
  systemPrompt: 'Use only the supplied evidence.',
  userPrompt: '{"task":"test"}',
  credential: 'mock-provider-credential',
};

describe('provider adapters', () => {
  it.each([
    {
      name: 'OpenAI',
      response: { choices: [{ message: { content: '{"claims":[]}' } }] },
      create: (fetchImplementation: typeof fetch) => new OpenAIProvider(fetchImplementation),
      expectedUrl: 'https://api.openai.com/v1/chat/completions',
    },
    {
      name: 'Anthropic',
      response: { content: [{ type: 'text', text: '{"claims":[]}' }] },
      create: (fetchImplementation: typeof fetch) => new AnthropicProvider(fetchImplementation),
      expectedUrl: 'https://api.anthropic.com/v1/messages',
    },
    {
      name: 'Gemini',
      response: {
        candidates: [{ content: { parts: [{ text: '{"claims":[]}' }] } }],
      },
      create: (fetchImplementation: typeof fetch) => new GeminiProvider(fetchImplementation),
      expectedUrl:
        'https://generativelanguage.googleapis.com/v1beta/models/fixture-model:generateContent',
    },
    {
      name: 'Ollama',
      response: { message: { content: '{"claims":[]}' } },
      create: (fetchImplementation: typeof fetch) => new OllamaProvider(fetchImplementation),
      expectedUrl: 'http://127.0.0.1:11434/api/chat',
    },
  ])(
    'extracts structured response content from $name',
    async ({ response, create, expectedUrl }) => {
      const mock = createMockFetch(response);
      const provider = create(mock.fetchImplementation);

      await expect(provider.generate(request)).resolves.toBe('{"claims":[]}');
      expect(mock.calls[0]?.url).toBe(expectedUrl);
      expect(mock.calls[0]?.init?.method).toBe('POST');
      expect(mock.calls[0]?.init?.redirect).toBe('error');
    },
  );

  it('only treats loopback Ollama endpoints as local', () => {
    const provider = new OllamaProvider(async () => {
      throw new Error('This mock should not make a request.');
    });
    const localModel = AIModelConfigurationSchema.parse({
      providerId: 'ollama',
      modelId: 'fixture-model',
      endpoint: 'http://localhost:11434',
    });
    const remoteModel = AIModelConfigurationSchema.parse({
      providerId: 'ollama',
      modelId: 'fixture-model',
      endpoint: 'https://ollama.example.test',
    });

    expect(provider.getCapabilities(localModel).local).toBe(true);
    expect(provider.getCapabilities(remoteModel).local).toBe(false);
  });

  it('delegates Bedrock Converse requests and passes cancellation and region', async () => {
    const controller = new AbortController();
    const converse = vi.fn(async () => ({
      output: { message: { content: [{ text: '{"claims":[]}' }] } },
    }));
    const provider = new BedrockProvider({ converse });

    await expect(
      provider.generate({
        ...request,
        region: 'us-west-2',
        signal: controller.signal,
      }),
    ).resolves.toBe('{"claims":[]}');
    expect(converse).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: 'fixture-model',
        inferenceConfig: { maxTokens: 512, temperature: 0.1 },
      }),
      { signal: controller.signal, region: 'us-west-2' },
    );
  });
});
