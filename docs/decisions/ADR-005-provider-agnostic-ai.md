# ADR-005: Provider-agnostic AI architecture

- **Status:** Proposed and provisional; no provider integration has been selected or validated.
- **Date:** 2026-12-17

## Context

The product vision includes AI-assisted explanations and recommendations, with optional cloud services and local-first execution. Provider APIs, model capabilities, data handling, and cost policies vary.

## Decision

Keep provider-neutral request, response, capability, cancellation, and error contracts at the `ai-engine` boundary. Implement vendor or local-model clients as adapters behind those contracts. Domain packages must not depend on provider SDKs. Cloud use and repository data transfer must be explicit and user-controlled.

## Alternatives considered

- Bind the product core to one provider: simplifies the first integration but constrains portability and local use.
- Let every feature call provider SDKs directly: duplicates policy and leaks vendor types across boundaries.
- Implement every provider before validating product needs: adds unsupported complexity.

## Consequences

- A provider-neutral interface must represent meaningful capability differences without falsely claiming equivalence.
- Credential handling, data disclosure, retries, cost limits, and local model behavior require separate decisions before implementation.
- No AI SDK or provider adapter is added in this stage.

## Trade-offs

An abstraction adds design cost and may restrict provider-specific features. Keep it narrow and evidence-driven rather than aiming for a universal model API.
