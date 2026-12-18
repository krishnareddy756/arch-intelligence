# ADR-005: Provider-agnostic AI architecture

- **Status:** Accepted; foundational provider-neutral contracts and mocked provider adapters are implemented in `packages/ai-engine`.
- **Date:** 2026-12-17

## Context

The product vision includes AI-assisted explanations and recommendations, with optional cloud services and local-first execution. Provider APIs, model capabilities, data handling, and cost policies vary.

## Decision

Keep provider-neutral request, response, capability, cancellation, and error contracts at the `ai-engine` boundary. Implement vendor or local-model clients as adapters behind those contracts. Domain packages must not depend on provider SDKs. Cloud use and repository data transfer must be explicit and user-controlled. The engine defaults to local-only operation and requires explicit per-request consent for remote processing. Credentials are resolved by the host from references, not embedded in model configuration. Bedrock uses a host-provided Converse transport rather than owning AWS credential-chain setup.

## Alternatives considered

- Bind the product core to one provider: simplifies the first integration but constrains portability and local use.
- Let every feature call provider SDKs directly: duplicates policy and leaks vendor types across boundaries.
- Implement every provider before validating product needs: adds unsupported complexity.

## Consequences

- A provider-neutral interface must represent meaningful capability differences without falsely claiming equivalence.
- The initial adapters cover Anthropic, OpenAI, Gemini, Ollama, and an injected Bedrock Converse transport. They do not provide automatic model routing or live capability discovery.
- Timeouts, bounded retries, context budgeting, structured claim validation, and evidence-ID validation are implemented. Cost accounting, tokenization accuracy, semantic claim verification, UI consent flows, and deployment-specific data disclosure remain future work.
- Provider behavior is covered with mocked tests; no paid API or external provider SDK is required.

## Trade-offs

An abstraction adds design cost and may restrict provider-specific features. Keep it narrow and evidence-driven rather than aiming for a universal model API.
