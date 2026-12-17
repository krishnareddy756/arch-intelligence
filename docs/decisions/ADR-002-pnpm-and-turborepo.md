# ADR-002: pnpm and Turborepo

- **Status:** Accepted for the Stage 1 foundation.
- **Date:** 2026-12-17

## Context

The repository needs reproducible workspace installation and a task graph that can scale to multiple packages without introducing application behavior.

## Decision

Use pnpm 10 as the only workspace package manager and commit `pnpm-lock.yaml`. Use Turborepo for future package task orchestration and caching. Keep root quality-check scripts directly runnable; configure package tasks only when packages implement them.

## Alternatives considered

- npm workspaces: viable, but pnpm was selected for this repository's workspace direction.
- Yarn: adds a second package-manager option without a current need.
- Custom task scripts: duplicate orchestration and caching behavior that Turborepo already provides.

## Consequences

- Contributors must use the pnpm version pinned in the root manifest.
- Internal dependencies should use `workspace:` ranges.
- Empty workspace manifests intentionally have no task scripts; a Turbo dry run reports an empty task graph rather than a false build success.

## Trade-offs

This adds one task-runner dependency and a package-manager constraint. It improves repeatability and task reuse once real package tasks exist, but creates no value from empty task definitions.
