# Plugin architecture overview

**Status:** The foundational SDK contracts and metadata registry are implemented. The host runtime, discovery, sandbox, and execution model are not implemented or validated.

Plugins are optional extensions. They should integrate through a small, versioned public API owned by `@arch-intelligence/plugin-sdk`, using shared contracts where a stable cross-package shape is necessary. A plugin must not depend on core internals or gain implicit access to application state.

## Intended boundary

```mermaid
flowchart LR
  Host[Future application host] --> SDK[Versioned plugin SDK]
  Plugin[Plugin] --> SDK
  SDK --> Contracts[Stable contracts]
  Host -. validates and mediates .-> Plugin
  Plugin -. requests declared capabilities .-> Host
```

The SDK validates and stores metadata only. The dotted mediation path is a future host responsibility; no plugin code is loaded or invoked.

See [Plugin SDK and extension architecture](plugin-sdk.md) for implemented contracts, lifecycle rules, and the proposed isolation strategy.

## Remaining requirements

- Make discovery explicit and deterministic. Do not execute arbitrary packages merely because they are present in a directory.
- Treat plugin code and metadata as untrusted. Restrict filesystem, process, and network access according to a reviewed threat model.
- Keep plugin failures isolated and report them with safe, actionable context.
- Do not pass repository contents or credentials to a plugin without explicit authorization and purpose.
- Specify cancellation, timeouts, resource limits, IPC validation, and failure isolation before enabling execution.
- Keep a capability-free or plugin-disabled local workflow available.

An in-process plugin model would not provide a security sandbox. A subprocess alone is not sufficient; platform-specific OS isolation and brokered permissions require implementation research and an ADR update.
