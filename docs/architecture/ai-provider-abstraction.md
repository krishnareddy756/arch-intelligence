# AI provider abstraction

**Status:** Provisional target architecture. There are no provider clients, prompts, model routing, or AI features in this repository.

The `ai-engine` package is intended to define provider-neutral requests, responses, capabilities, cancellation, and error semantics. Provider-specific clients should live behind adapters that implement those contracts. Domain packages must not import a vendor SDK or construct vendor-specific messages.

## Intended dependency direction

```mermaid
flowchart LR
  Domain[Domain/application use case] --> Port[Provider-neutral AI port]
  Adapter[Future provider adapter] -. implements .-> Port
  Adapter --> Vendor[Provider SDK or local model]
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

Provider selection, model policy, prompt storage, retries, cost controls, and local model support remain unvalidated decisions.
