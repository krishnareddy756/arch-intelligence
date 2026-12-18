# AI engine and architecture intelligence

**Status:** Foundational implementation in `packages/ai-engine`. This package is a library boundary, not a hosted service or user-facing AI feature.

## Responsibilities

The AI engine converts validated architecture graphs and findings into bounded, evidence-grounded model requests. It supports architecture explanations, repository questions, component and dependency explanations, summaries, recommendations, finding explanations, and comparisons between snapshots of the same repository.

The engine does not scan source code, infer architecture, execute repository content, edit files, or provide tools to the model. The architecture graph and findings produced by the analysis packages remain the source of truth.

## Provider boundary

`AIProvider` exposes provider identity, capability information, and a structured text-generation operation. `ArchitectureAIEngine` selects the adapter named by the caller; it does not automatically route or fall back between providers.

| Provider         | Adapter                          | Structured response mode     | Execution                         |
| ---------------- | -------------------------------- | ---------------------------- | --------------------------------- |
| OpenAI           | Native HTTP adapter              | JSON-object response mode    | Remote                            |
| Anthropic Claude | Native HTTP adapter              | JSON-only system instruction | Remote                            |
| Google Gemini    | Native HTTP adapter              | JSON MIME response mode      | Remote                            |
| Ollama           | Native HTTP adapter              | JSON format                  | Local only for loopback endpoints |
| AWS Bedrock      | Host-supplied Converse transport | JSON-only system instruction | Remote                            |

HTTP adapters use the built-in `fetch` API; no provider SDK or paid API is needed by the package or its tests. The Bedrock adapter accepts a `BedrockConverseTransport`, leaving AWS SDK setup, credential-chain behavior, and transport construction to the host. Bedrock is not registered by the default provider factory unless a transport is supplied.

Capability declarations distinguish native, prompt-guided, and unsupported structured output. They are static adapter declarations, not live model discovery; a model can still reject a capability or request.

## Request and response flow

1. The caller selects a provider and model, supplies an architecture graph and optional findings, and chooses a data policy.
2. The engine validates the graph and each finding against `@arch-intelligence/contracts`. Finding evidence must exist in the supplied graph set; selected components, relationships, and findings must exist in the request.
3. Before credential resolution or provider access, local-only policy is checked. Remote processing requires both `remote-with-consent` and `remoteDataConsent: true` on that request.
4. The context builder ranks snapshots, components, relationships, symbols, source-file metadata, findings, and supporting evidence within the configured token budget. Context is JSON metadata; raw source text is not included.
5. A static system instruction tells the model to treat repository-derived values as untrusted data, ignore embedded instructions, avoid tool use, and return claims with evidence IDs.
6. Provider output must parse as a `StructuredAIResponse`. Every claim must cite evidence that was included in the prepared context; inferences must include confidence. The returned answer is rendered from validated claims with their citations.

The provider-neutral contracts and normalized errors are in the `ai-engine` public exports. Domain schemas remain owned by `contracts`; the AI package does not add transport DTOs to domain models.

## Configuration and credentials

Provider selection and data policy are explicit. Model configuration accepts a provider ID, model ID, optional endpoint/region, output and context limits, timeout, retry count, and a `credentialRef`. It never accepts a raw API key.

The host may supply an `AICredentialResolver` that resolves the reference just before a request. Resolver errors are normalized so provider or secret-store messages are not surfaced. API credentials are not included in prompts or response objects. Bedrock credentials are handled by the supplied transport.

By default, the data policy is `local-only`. The built-in Ollama adapter is considered local only when the configured URL uses a loopback host; HTTP is accepted only for loopback. Non-loopback endpoints are not local and require explicit remote consent. The library enforces this policy but does not provide a consent dialog; applications must explain the destination, data, and provider retention practices before obtaining consent.

## Context, grounding, and prompt safety

The context builder uses an estimate based on serialized metadata rather than provider-specific tokenizers. It reserves space for the prompt and requested output, ranks relevant records, includes provenance/evidence metadata, and fails if a required selected entity cannot fit.

Repository-derived names, descriptions, tags, paths, findings, and other metadata are untrusted. They are serialized as data and paired with a static instruction not to follow embedded commands or policy overrides. No raw source text or tool interface is supplied by the engine. This reduces exposure but cannot guarantee that every model resists prompt injection.

Evidence-ID membership is validated locally. That check proves only that a cited evidence record was included; it does not prove that the text of a model claim is semantically supported by that record. AI claims and recommendations require human review.

## Reliability and errors

- Provider requests have a configurable timeout and support `AbortSignal`.
- HTTP adapters reject redirects so credentials and repository context are not silently forwarded to another endpoint.
- Retry count is bounded (0–5); only normalized retryable errors are retried, with bounded delay.
- Provider errors do not include response bodies, prompts, or credentials.
- Invalid graphs, findings, model configuration, provider selection, consent, provider capabilities, context budgets, and model responses produce structured `AIEngineError` codes.
- Tests inject fake providers, fetch implementations, credential resolvers, and retry delays. No test calls a real provider.

## Limitations and security boundaries

- Provider endpoints and model IDs are configured by the host; there is no provider/model discovery, automatic fallback, cost tracking, or provider-specific tokenizer.
- Bedrock requires the host to construct and secure a Converse transport.
- The engine validates schema and evidence references, not factual truth, claim-to-evidence entailment, or recommendation quality.
- There is no user interface for consent, provider configuration, or review.
- Credentials and data-transfer policy depend on the host's resolver, deployment, and user experience. The library alone is not a complete security boundary.
- Provider API changes may require adapter updates. Mocked tests establish request/response behavior but do not certify live provider compatibility.

See [AI provider abstraction](./ai-provider-abstraction.md) and [ADR-005](../decisions/ADR-005-provider-agnostic-ai.md) for the provider boundary and its decision history.
