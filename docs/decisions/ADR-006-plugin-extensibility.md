# ADR-006: Plugin extensibility strategy

- **Status:** Provisional. Foundational manifest, permission, compatibility, registration, and lifecycle contracts are implemented; host execution and isolation remain unimplemented and unvalidated.
- **Date:** 2026-12-17

## Context

The product vision includes third-party extensions. Plugins execute or influence code in a repository-analysis environment and may receive sensitive source data, so extensibility is also a security boundary.

## Decision

Reserve `plugin-sdk` for documented, versioned metadata, capability, permission, configuration, and lifecycle contracts. The initial SDK validates manifests and registers metadata only. Plugins must use public extension APIs and declare capabilities and permission requirements. The host must explicitly mediate access. Do not execute arbitrary plugin code based only on package discovery.

## Alternatives considered

- No extension API: limits future customization and third-party integrations.
- Direct access to core internals: creates unstable coupling and broad privilege.
- Assume in-process plugins are sandboxed: this would provide no reliable isolation guarantee.

## Consequences

- The SDK supplies initial permission, compatibility, and lifecycle contracts; a threat model, execution policy, and failure-isolation design remain prerequisites to execution.
- A subprocess boundary must be combined with platform-specific OS isolation and brokered access; implementation details remain open.
- No plugin loader, runtime, or executable sample is created.

## Trade-offs

Explicit capabilities and isolation may constrain extension power and require host complexity. That cost is preferable to silently granting plugins ambient access to user repositories or credentials.
