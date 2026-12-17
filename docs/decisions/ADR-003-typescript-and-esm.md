# ADR-003: TypeScript and ESM strategy

- **Status:** Accepted for the Stage 1 foundation; package build details are deferred until source exists.
- **Date:** 2026-12-17

## Context

The project targets Node.js and TypeScript. Shared packages need a consistent module model and strict checks, while no package has source code or distributable outputs yet.

## Decision

Use strict TypeScript with `NodeNext` module and resolution settings. Mark workspace manifests as ESM with `"type": "module"`. Future packages should emit ESM JavaScript, declaration files, and source maps under `dist/`; they should expose only deliberate entry points through `exports`.

## Alternatives considered

- JavaScript without TypeScript: does not meet the stated platform direction.
- CommonJS: conflicts with the selected ESM baseline.
- Bundler resolution for all packages: can hide Node.js module resolution issues for Node-targeted packages.

## Consequences

- Packages must use Node-compatible ESM specifiers and declared exports.
- Package-level TypeScript configurations should extend the strict root options.
- No empty TypeScript entry points or package build scripts are added solely to demonstrate the strategy.

## Trade-offs

NodeNext is explicit and compatible with Node package semantics, but source extensions and package exports require discipline. Declaration output and project references remain untested until a package contains source.
