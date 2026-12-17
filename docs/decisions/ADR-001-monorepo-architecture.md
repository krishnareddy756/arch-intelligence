# ADR-001: Monorepo architecture

- **Status:** Accepted for the Stage 1 foundation; package and deployment boundaries remain revisitable.
- **Date:** 2026-12-17

## Context

The product is expected to contain related applications, shared contracts, domain capabilities, adapters, and optional plugins. Changes to shared boundaries should be reviewable together. The product is not yet implemented, so operational scaling requirements are unknown.

## Decision

Use one pnpm workspace repository with `apps/*`, `packages/*`, and `plugins/*` discovery patterns. Keep domain capabilities modular within the repository. Treat app directories as possible delivery boundaries, not as a decision to create independently deployed microservices.

## Alternatives considered

- Separate repositories immediately: adds versioning and coordination overhead before stable APIs exist.
- One application folder with no package boundaries: makes ownership and dependency direction harder to preserve as the platform grows.
- Microservices per proposed capability: premature without validated runtime, scaling, or operational requirements.

## Consequences

- Workspace packages can evolve in coordinated changes and share a single lockfile.
- Package boundaries require explicit dependency rules and review; a monorepo alone does not enforce modularity.
- Teams may later extract a component if ownership, release, or deployment needs justify it.

## Trade-offs

The repository favors discoverability and coordinated refactoring over independent release cycles. The architecture must avoid a single tightly coupled application hidden inside a monorepo.
