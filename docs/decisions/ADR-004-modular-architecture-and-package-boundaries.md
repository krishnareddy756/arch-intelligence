# ADR-004: Modular architecture and package boundaries

- **Status:** Proposed; package ownership and dependency edges are provisional until implementation validates them.
- **Date:** 2026-12-17

## Context

The proposed product spans repository analysis, architecture discovery, diagrams, AI, plugins, agents, documentation, security, and dependency analysis. These capabilities have different change rates and trust boundaries. Premature implementation would risk either a monolith or excessive decomposition.

## Decision

Reserve cohesive workspace boundaries for the capabilities listed in [the monorepo structure](../architecture/monorepo-structure.md). Keep `contracts` implementation-independent, keep `core` application-independent, and let applications compose public package APIs. Enforce the proposed allowed edges in [the dependency rules](../architecture/package-dependencies.md). Revisit each boundary when real use cases and ownership are known.

## Alternatives considered

- One large `core` package: makes independent responsibilities and trust boundaries unclear.
- One package per small concept: increases release and coordination overhead without validated reasons.
- Direct application-to-application imports: couples delivery boundaries and is prohibited.

## Consequences

- The package manifests document intent but do not claim working functionality.
- Cross-package imports must be declared and target public exports.
- Automated dependency checks should be added when source imports exist.

## Trade-offs

More boundaries improve ownership and testability but add coordination overhead. The proposed graph is intentionally small enough to revise before implementation.
