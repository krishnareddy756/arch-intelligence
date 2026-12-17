# ADR-006: Plugin extensibility strategy

- **Status:** Proposed and provisional; plugin lifecycle and isolation are not implemented or validated.
- **Date:** 2026-12-17

## Context

The product vision includes third-party extensions. Plugins execute or influence code in a repository-analysis environment and may receive sensitive source data, so extensibility is also a security boundary.

## Decision

Reserve `plugin-sdk` for documented, versioned metadata, capability, and lifecycle contracts. Plugins must use public extension APIs and declare capabilities. The host must explicitly mediate access. Do not execute arbitrary plugin code based only on package discovery.

## Alternatives considered

- No extension API: limits future customization and third-party integrations.
- Direct access to core internals: creates unstable coupling and broad privilege.
- Assume in-process plugins are sandboxed: this would provide no reliable isolation guarantee.

## Consequences

- A threat model, permission model, compatibility policy, lifecycle, and failure isolation are prerequisites to execution.
- In-process, subprocess, or other isolation approaches remain open.
- No plugin loader, runtime, or executable sample is created.

## Trade-offs

Explicit capabilities and isolation may constrain extension power and require host complexity. That cost is preferable to silently granting plugins ambient access to user repositories or credentials.
