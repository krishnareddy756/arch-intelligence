# Plugin architecture overview

**Status:** Provisional design direction. The SDK, host, lifecycle, and execution model are not implemented or validated.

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

This is a target boundary, not a runtime flow that exists today.

## Future requirements

- Define plugin identity, compatible API version, declared capabilities, and configuration schema.
- Make discovery explicit and deterministic. Do not execute arbitrary packages merely because they are present in a directory.
- Treat plugin code and metadata as untrusted. Restrict filesystem, process, and network access according to a reviewed threat model.
- Keep plugin failures isolated and report them with safe, actionable context.
- Do not pass repository contents or credentials to a plugin without explicit authorization and purpose.
- Specify lifecycle, cancellation, timeouts, resource limits, and compatibility before enabling execution.
- Keep a capability-free or plugin-disabled local workflow available.

An in-process plugin model would not provide a security sandbox. Any choice between in-process execution, subprocesses, or another isolation boundary requires implementation research and an ADR update.
