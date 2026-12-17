# ADR-008: Local-first and hybrid deployment

- **Status:** Proposed and provisional; no execution or deployment model has been validated.
- **Date:** 2026-12-17

## Context

Repositories may contain proprietary code and credentials. The product should support local-first workflows while allowing optional cloud-assisted capabilities when users choose them.

## Decision

Treat local execution as the default architectural target. Make remote processing explicit, opt-in, and documented at the point where data leaves the user's environment. Keep cloud adapters outside domain packages and preserve useful local workflows when cloud services are unavailable.

## Alternatives considered

- Cloud-only processing: simplifies centralized operations but conflicts with privacy and local-first goals.
- Local-only behavior: protects locality but may limit future collaboration or optional hosted capabilities.
- Silent hybrid routing: risks unexpected transfer of repository content and credentials.

## Consequences

- Future features need clear data-flow documentation, minimal collection, secure secret handling, and user-visible configuration.
- Offline behavior and cloud service boundaries require validation against concrete use cases.
- No backend, database, cloud integration, or deployment configuration is implemented here.

## Trade-offs

Supporting both local and optional remote operation can increase testing and operational complexity. Explicit boundaries and opt-in behavior reduce privacy surprises and preserve user control.
