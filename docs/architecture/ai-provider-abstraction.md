# AI provider abstraction

**Status:** The foundational provider boundary and adapters are implemented in `packages/ai-engine`. This is not a hosted AI service or user-facing feature.

The `ai-engine` package defines provider-neutral requests, responses, capabilities, cancellation, and error semantics. Provider-specific HTTP clients live behind adapters in that package; Bedrock uses a host-supplied Converse transport so credential-chain setup remains host-owned. Domain packages must not import a vendor SDK or construct vendor-specific messages.

## Intended dependency direction

```mermaid
flowchart LR
  Domain[Domain/application use case] --> Port[Provider-neutral AI port]
  Adapter[Provider adapter] -. implements .-> Port
  Adapter --> Vendor[Provider HTTP API or local model]
  Config[Explicit user configuration] --> Adapter
```

## Design constraints

- Make provider selection and cloud use explicit in configuration and UI.
- Keep local operation as the default target; no remote request should happen implicitly.
- Document what data is sent, where it is processed, and how credentials are obtained.
- Treat repository content as sensitive untrusted input. Never log prompts, secrets, or full source by default.
- Validate provider responses and normalize errors at the adapter boundary.
- Support cancellation, timeouts, and capability differences without pretending all providers are equivalent.
- Avoid vendor SDK dependencies in core, contracts, analyzers, and plugins.
- Default to `local-only`; remote requests require `remote-with-consent` and an explicit per-request consent flag before credential resolution or network access.
- Resolve credentials from host-owned references. Never accept credentials in model configuration or include them in normalized errors.
- Treat repository-derived context as untrusted JSON; do not send raw source text or provide model tools.

The current adapters support Anthropic, OpenAI, Gemini, Ollama, and an injected AWS Bedrock Converse transport. Provider selection is explicit; there is no automatic routing or live model-capability discovery. Structured claims are schema-validated and citations must refer to evidence included in the prepared context. Citation validity does not prove semantic correctness, so generated claims require user review. See [AI engine and architecture intelligence](./ai-engine.md) for implementation details and limitations.
