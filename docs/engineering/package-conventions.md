# Package conventions

These conventions apply when a workspace gains implementation. `core`, `contracts`, and `plugin-sdk` now contain source, build/typecheck scripts, and public exports; most other workspaces remain private scaffolds.

## Identity and publication

- Use `@arch-intelligence/<kebab-case-name>` for workspace packages and apps.
- Keep packages `"private": true` until ownership, support, API stability, and release policy are approved.
- Use a concise description, `type: "module"`, and the repository's SPDX license identifier.
- Do not publish a scaffold or label a planned package as feature-complete.

## Public API and ESM

- Keep implementation under `src/`; expose only deliberate entry points.
- Use Node.js ESM (`NodeNext`) consistently. Do not add CommonJS output without an ADR.
- When a package has a built public API, define `exports` for supported entry points and type declarations. Do not expose source-file internals through wildcard exports.
- A typical future export maps `types` to `dist/index.d.ts` and `import` to `dist/index.js`; create it only when those outputs exist.
- Keep package cross-imports in declared workspace dependencies. Never reach into another package's `src/` through relative paths.

## Build and TypeScript

- Extend the root strict TypeScript options and define package-specific `include`, `rootDir`, and `outDir`.
- When a build exists, emit ESM JavaScript, declaration files, and source maps to an ignored `dist/` directory.
- Use TypeScript project references only when they materially improve incremental builds or enforce package boundaries. Enable composite settings consistently before adding references.
- Do not create empty entry points or build scripts merely to make task orchestration report success.

## Dependencies and scripts

- Declare a dependency only for direct use; keep runtime dependencies out of tooling-only packages.
- Use `workspace:` ranges for internal dependencies.
- Add package scripts only for actual work, with consistent names: `build`, `dev`, `lint`, `typecheck`, `test`, and `clean` as applicable.
- Avoid scripts that always succeed without doing work. Add Turbo outputs and task dependencies to match what the scripts really generate or consume.
- Keep versions and lockfile managed by pnpm; do not add npm or Yarn lockfiles.

## Tests

- Use Vitest and name tests `*.test.ts` or `*.spec.ts`.
- Keep tests near the package they validate and avoid network or provider access by default.
- A package without tests has no test coverage; report that accurately.
