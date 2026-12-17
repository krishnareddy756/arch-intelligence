# Contributing

Thank you for helping build Arch Intelligence. The repository currently contains Stage 1 workspace scaffolds and architecture documentation only. Keep planned capabilities distinct from implemented behavior, and do not implement later-stage product functionality without approval.

## Before you start

1. Check existing issues and discussions before opening a duplicate.
2. For architectural or substantial changes, open an issue first and update the relevant ADR when a decision changes.
3. Keep changes focused and follow the package boundaries documented in `docs/architecture/`.
4. Never commit secrets, credentials, private repository data, or real environment files.

## Repository and package conventions

- Keep root-level files for shared tooling and repository-wide documentation.
- Put applications in `apps/<name>/`, reusable packages in `packages/<name>/`, and separately maintained extensions in `plugins/<name>/`.
- Use lowercase kebab-case for directory names and `@arch-intelligence/<name>` for workspace package names.
- Keep each workspace independently understandable, with its own manifest and package-specific configuration when real source is introduced.
- All current scaffolds are private, have no source entry points, and have no build or runtime behavior.
- Keep the `skills/` directory for reviewable documentation assets, not executable integrations.
- Prefer cohesive modules with explicit public APIs. Avoid hidden cross-package imports and circular dependencies.
- Follow the [allowed dependency matrix](docs/architecture/package-dependencies.md); applications must not depend on other applications.
- Keep `shared` limited to small, proven utilities with multiple actual consumers.

## Naming conventions

- Use `kebab-case` for directories and filenames; use `.test.ts` or `.spec.ts` for tests.
- Use `PascalCase` for classes, types, and interfaces.
- Use `camelCase` for variables, functions, and methods.
- Use descriptive names; avoid unexplained abbreviations.
- Reserve `UPPER_SNAKE_CASE` for true constants that are conventionally treated as configuration constants.

## TypeScript and ESM

- Extend the root `tsconfig.json` and retain strict type checking.
- Use the NodeNext ESM module strategy; package entry points and exports must match actual build outputs.
- Prefer explicit domain types, discriminated unions, and narrow interfaces over `any` or unchecked casts.
- Validate untrusted input at system boundaries; TypeScript types do not validate runtime data.
- Keep functions focused and dependencies explicit. Prefer composition and dependency injection where they improve testability.
- Handle asynchronous operations explicitly and preserve useful error context.
- Avoid non-null assertions and suppression comments; if one is necessary, explain the invariant next to it.
- Use declared workspace dependencies and public `exports` for cross-package imports. Never import another package's source via relative paths.

See [package conventions](docs/engineering/package-conventions.md) for exports, build outputs, declaration files, source maps, and TypeScript project references.

## Error handling and logging

- Do not swallow errors or convert failures into success-shaped defaults.
- Use errors with actionable context and preserve the original cause when wrapping an error.
- Handle errors at the layer that can recover or communicate the failure; let unexpected failures reach the application's standard boundary.
- Use shared structured logging facilities when introduced. Do not add ad-hoc `console` logging to library or product code.
- Never log secrets, tokens, credentials, or sensitive repository contents.

## Configuration and environment

- Name environment variables in `UPPER_SNAKE_CASE` with an `ARCH_INTELLIGENCE_` prefix.
- Document required variables and safe example values in `.env.example`; never put real credentials there.
- Keep `.env`, `.env.*`, and other local secrets out of version control. The checked-in `.env.example` is the only environment-file exception.
- Validate environment configuration at the application boundary and fail clearly for invalid required settings.

## Testing and quality checks

- Use Vitest for automated tests. Keep focused tests alongside the related package or under that package's test directory.
- Name test files `*.test.ts` or `*.spec.ts`; choose unit, integration, or end-to-end coverage to match the behavior being changed.
- Test observable behavior, edge cases, and failure paths. Keep tests deterministic and avoid network access unless a test explicitly controls it.
- Run `pnpm check` before opening a pull request. Add or update tests for behavior changes.
- Do not claim test coverage for packages that have no tests. The current no-test Vitest run only validates initialization.
- Do not add no-op package scripts. Empty Turbo tasks must not be reported as successful builds.

## Architecture principles

1. **Modular architecture:** organize work into cohesive components with clear boundaries.
2. **SOLID principles:** favor focused responsibilities, substitutable abstractions, and small interfaces.
3. **Separation of concerns:** keep presentation, domain decisions, infrastructure, and integrations distinct.
4. **Dependency inversion:** depend on stable abstractions at architectural boundaries, not concrete providers.
5. **Provider-agnostic AI:** keep product behavior independent of any single model vendor.
6. **Plugin-based extensibility:** define explicit, versionable extension points; do not couple the core to optional plugins.
7. **Type safety:** use strict TypeScript and validate external data at runtime boundaries.
8. **Testability:** make dependencies injectable and behavior verifiable without live external services.
9. **Security by default:** minimize permissions and data collection, protect secrets, and treat repository content as untrusted input.
10. **Local-first execution:** keep core workflows usable locally; make cloud services optional and explicit.

The plugin, AI, MCP, and hybrid deployment decisions are provisional. Read the corresponding ADR before implementing those boundaries.

## Commits and branches

- Use Conventional Commit messages, such as `feat: add package boundary guidance`, `fix: correct workspace lint command`, or `docs: clarify setup on Windows`.
- Keep commits focused and use the imperative mood after the type and optional scope (for example, `docs(readme): clarify current status`).
- Branch from `main`. Use `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>`, or `chore/<short-name>`.
- Submit pull requests against `main`; include the motivation, summary, verification performed, and any follow-up work.
- Do not force-push shared branches or merge without the required review.

## Windows and cross-platform compatibility

- Keep scripts cross-platform and use Node.js APIs for file paths and process behavior.
- Do not rely on Bash-only syntax, Unix utilities, or hardcoded `/` filesystem paths in scripts.
- Use PowerShell examples for Windows instructions and quote paths that may contain spaces.
- Keep text files UTF-8 with LF line endings as enforced by `.editorconfig` and `.gitattributes`.
