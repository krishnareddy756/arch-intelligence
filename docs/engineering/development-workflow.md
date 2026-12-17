# Development workflow

## Prerequisites

Use a Node.js release supported by the root `package.json` engines, pnpm 10, and Git. On Windows, run commands from PowerShell; Node package scripts remain cross-platform.

## Setup and checks

```powershell
git clone https://github.com/krishnareddy756/arch-intelligence.git
Set-Location arch-intelligence
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check` runs Prettier validation, ESLint, TypeScript validation, and Vitest. `pnpm -r list --depth -1` lists discovered workspace packages. `pnpm exec turbo run build --dry=json` inspects the Turbo graph without claiming a build occurred.

## Current empty-package behavior

Workspace manifests intentionally have no package scripts or source entry points. Turbo can list these packages in scope, but warns when no task scripts execute, reports `0 successful, 0 total`, and exits with status zero. That is not a successful build. The CI Turbo command is explicitly a dry run for graph inspection; it does not claim to build packages. The root quality-check scripts are real and are run directly by `pnpm check`. Do not add no-op scripts to make Turbo appear successful. Add a task only when its package has the corresponding implementation and validation.

Vitest is configured to exit successfully when no test files exist. This is setup validation, not test coverage.

## Change workflow

1. Agree on scope for architectural changes and update the relevant ADR if a decision changes.
2. Keep package ownership and dependency direction aligned with [the dependency rules](../architecture/package-dependencies.md).
3. Add focused tests for behavior introduced when behavior exists.
4. Run `pnpm check` and any package-specific checks.
5. Describe changes, validation, and known limitations in the pull request.

For commit and branch conventions, see [CONTRIBUTING.md](../../CONTRIBUTING.md).
