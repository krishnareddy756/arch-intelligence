# Arch Intelligence

Arch Intelligence is an early-stage project exploring how AI can help developers understand and improve software architecture. This repository currently contains the engineering foundation only; product capabilities described below are goals, not implemented features.

## Vision and objectives

The long-term objective is to help teams understand complete software repositories, discover their architecture, and make informed design decisions. The project aims to do this through explainable analysis, interactive visualizations, and extensible integrations while keeping execution under the user's control.

## Planned capabilities

- Discover architecture and relationships across repositories.
- Generate interactive architecture diagrams and explain architectural decisions with AI.
- Identify architectural anti-patterns and analyze dependencies and security risks.
- Support multiple AI providers, MCP, coding agents, and third-party plugins.
- Offer local-first execution with optional cloud-assisted capabilities.

These are planned capabilities. None should be assumed to exist until implemented and documented.

## Technology direction

- Node.js and TypeScript for the platform and developer tooling.
- pnpm workspaces and Turborepo for a modular monorepo.
- Vitest, ESLint, and Prettier for testing and code quality.
- Provider-agnostic, pluggable integrations as the product architecture evolves.

Technology choices may be refined as requirements are validated.

## Prerequisites

- Windows, macOS, or Linux.
- Node.js 22.13 or newer (or Node.js 20.19 or newer).
- npm, included with Node.js.
- pnpm 10.
- Git.

On Windows, install a compatible Node.js LTS release and Git using your preferred installer or `winget`. This repository currently requires a newer patch release than Node.js 22.11. Install pnpm from PowerShell:

```powershell
npm install --global pnpm@10
```

Corepack is also usable where its package signature metadata is current; the global npm installation is the documented fallback.

## Development setup

```powershell
git clone https://github.com/krishnareddy756/arch-intelligence.git
Set-Location arch-intelligence
pnpm install
pnpm check
```

`pnpm check` runs formatting validation, lint, TypeScript configuration validation, and Vitest. The initial repository has no application packages or test cases, so the test command is configured to succeed when no tests exist. Build and development tasks become actionable when workspace packages define those scripts.

Use `pnpm format` to apply formatting. Workspace packages belong under `apps/` or `packages/`; add a package manifest and package-specific scripts when introducing a real component. Do not add placeholder product engines or services.

## Architecture principles

The project is guided by modular architecture, SOLID, separation of concerns, dependency inversion, provider-agnostic AI, plugin-based extensibility, type safety, testability, security by default, and local-first execution with optional cloud services. See [CONTRIBUTING.md](CONTRIBUTING.md) for the working conventions.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before making changes and follow the pull request template. Report security issues according to [SECURITY.md](SECURITY.md), not in a public issue.

## Development status

**Stage 0 — repository foundation.** This repository is being initialized. No architecture discovery, diagrams, AI integrations, APIs, MCP servers, or other product features are implemented yet. Work on later stages will begin only after Stage 0 is reviewed and approved.

## License

This project is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).
