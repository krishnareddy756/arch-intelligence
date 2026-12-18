# Arch Intelligence

Arch Intelligence is an early-stage, extensible platform project intended to help developers understand software architecture. This repository contains the monorepo foundation, product requirements, shared domain contracts, a metadata-only Plugin SDK, repository analysis, architecture discovery, and the foundational AI engine. Product features described as goals are not implemented unless explicitly identified as available below.

## Vision

The long-term vision is to understand complete software repositories, discover architecture, generate interactive diagrams, explain design with AI, identify architectural and dependency risks, and support extensibility through plugins, MCP, and coding-agent adapters. The product is intended to be provider-agnostic, local-first, and optionally cloud-assisted.

## Current status

**Stage 7 — AI engine foundation.** The `ai-engine` package provides provider adapters for Anthropic, OpenAI, Gemini, and local Ollama, plus a host-supplied AWS Bedrock Converse transport. It prepares bounded context from validated architecture graphs and findings, enforces local-only defaults and explicit remote consent, and accepts only structured claims citing evidence included in the request. Repository analysis, dependency analysis, and architecture discovery are available as described below. The Plugin SDK remains metadata-only and does not load or execute plugins.

Interactive diagram editing, security vulnerability analysis, APIs, MCP servers, coding-agent integrations, frontend applications, plugin execution, and cloud services are not implemented. AI output is not proof of claim correctness: evidence identifiers are validated, but semantic correctness requires user review. Architecture labels are heuristic candidates, not verified deployment topology.

The package names below describe intended ownership, not implemented capabilities.

## Repository structure

```text
apps/                 Future web, API, and MCP application boundaries
packages/
  core/               Domain types, deterministic identifiers, graph/diagram checks
  contracts/          Versioned Zod domain schemas and transport contracts
  plugin-sdk/         Plugin metadata, validation, compatibility, and lifecycle contracts
  code-analyzer/      Safe local repository ingestion and static Java/TypeScript/Python analysis
  dependency-analyzer/ Cycle detection and dependency coupling analysis
  architecture-discovery/ Evidence-backed architecture component and graph discovery
  ai-engine/          Evidence-grounded provider adapters and architecture responses
  ...                 Future analyzer and adapter workspaces
plugins/              Future plugin workspaces; none implemented
skills/               Agent skill documentation; no executable integrations
docs/
  architecture/       System overview and package/dependency boundaries
  decisions/          ADR-001 through ADR-008
  engineering/        Development workflow and package conventions
  product/            Product vision, requirements, journeys, and roadmap
.github/workflows/    CI foundation
```

### Package responsibilities

| Workspace                  | Intended responsibility                                                         |
| -------------------------- | ------------------------------------------------------------------------------- |
| `core`                     | Domain types, deterministic identifiers, and graph/diagram validation           |
| `contracts`                | Shared schemas and inter-package contracts                                      |
| `code-analyzer`            | Local repository scanning and static Java, TypeScript/TSX, and Python analysis  |
| `architecture-discovery`   | Evidence-backed components, dependency relationships, and architecture findings |
| `diagram-engine`           | Renderer-independent diagram representation and generation boundaries           |
| `ai-engine`                | Provider-independent AI contracts and orchestration boundary                    |
| `plugin-sdk`               | Versioned plugin manifests, validation, registration, and lifecycle contracts   |
| `agent-adapters`           | Coding-agent integration boundaries                                             |
| `documentation-engine`     | Documentation formats and generation boundaries                                 |
| `security-analyzer`        | Security analysis and finding contracts                                         |
| `dependency-analyzer`      | Dependency cycles, fan-in/fan-out metrics, and coupling findings                |
| `shared`                   | Small, proven cross-package utilities only                                      |
| `web`, `api`, `mcp-server` | Future application and transport composition boundaries                         |

For detailed ownership and the allowed dependency matrix, see [Monorepo structure](docs/architecture/monorepo-structure.md) and [Package dependencies](docs/architecture/package-dependencies.md).

The implemented domain model is described in [Core domain model and shared contracts](docs/architecture/domain-model.md), the metadata-only SDK in [Plugin SDK and extension architecture](docs/architecture/plugin-sdk.md), repository ingestion in [Repository ingestion and code analysis](docs/architecture/code-analysis-engine.md), architecture discovery in [Architecture discovery and dependency analysis](docs/architecture/architecture-discovery-engine.md), and AI behavior in [AI engine and architecture intelligence](docs/architecture/ai-engine.md).

## Architecture

Applications are intended to compose packages through public APIs. Core domain concepts and contracts remain independent of UI, transport, AI vendors, coding agents, diagram renderers, and plugins. The package layout does not imply a microservice deployment. See the [system overview](docs/architecture/system-overview.md), [engineering principles](docs/architecture/engineering-principles.md), [plugin architecture](docs/architecture/plugin-architecture-overview.md), and [AI provider abstraction](docs/architecture/ai-provider-abstraction.md).

Architecture decisions are recorded in:

- [ADR-001: Monorepo architecture](docs/decisions/ADR-001-monorepo-architecture.md)
- [ADR-002: pnpm and Turborepo](docs/decisions/ADR-002-pnpm-and-turborepo.md)
- [ADR-003: TypeScript and ESM](docs/decisions/ADR-003-typescript-and-esm.md)
- [ADR-004: Modular architecture and package boundaries](docs/decisions/ADR-004-modular-architecture-and-package-boundaries.md)
- [ADR-005: Provider-agnostic AI](docs/decisions/ADR-005-provider-agnostic-ai.md)
- [ADR-006: Plugin extensibility](docs/decisions/ADR-006-plugin-extensibility.md)
- [ADR-007: MCP integration](docs/decisions/ADR-007-mcp-integration.md)
- [ADR-008: Local-first and hybrid deployment](docs/decisions/ADR-008-local-first-and-hybrid-deployment.md)

## Product specification

These are proposed requirements, not implemented capabilities:

- [Product vision](docs/product/product-vision.md)
- [Personas](docs/product/personas.md)
- [Functional requirements](docs/product/functional-requirements.md)
- [Non-functional requirements](docs/product/non-functional-requirements.md)
- [Use cases and user journeys](docs/product/use-cases.md)
- [Acceptance criteria](docs/product/acceptance-criteria.md)
- [Feature roadmap and MVP recommendation](docs/product/feature-roadmap.md)

## Technology direction

- Node.js and strict TypeScript with ESM.
- pnpm 10 workspaces and Turborepo.
- ESLint, Prettier, and Vitest.
- GitHub Actions for lockfile, workspace, and root quality-check validation.

The `contracts` and `plugin-sdk` packages use Zod for runtime schema validation; the SDK also uses SemVer for compatibility checks. The code analyzer uses Tree-sitter WebAssembly grammars and does not execute repository source files. Architecture detection is rule-based and reports evidence and confidence; it does not guarantee discovery of actual deployment boundaries. No APIs, plugin execution, or broader product workflows have been implemented.

## Prerequisites

- Windows, macOS, or Linux.
- Node.js `^20.19.0`, `^22.13.0`, or `>=24.0.0`.
- pnpm 10 and Git.

On Windows, install a compatible Node.js LTS release and Git using your preferred installer or `winget`. Install pnpm from PowerShell:

```powershell
npm install --global pnpm@10
```

## Development workflow

```powershell
git clone https://github.com/krishnareddy756/arch-intelligence.git
Set-Location arch-intelligence
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check` runs formatting validation, ESLint, TypeScript validation, and Vitest. `pnpm build` builds workspaces that define build scripts, including `code-analyzer`. Use `pnpm -r list --depth -1` to inspect workspace discovery. Use `pnpm exec turbo run build --dry=json` to inspect the configured task graph.

The `core`, `contracts`, `code-analyzer`, `dependency-analyzer`, and `architecture-discovery` packages have build and typecheck scripts. Other workspace packages remain scaffolds without task scripts. The CI Turbo command is a dry run for graph inspection only; `pnpm check` runs the root validations and available tests.

See [Development workflow](docs/engineering/development-workflow.md) and [Package conventions](docs/engineering/package-conventions.md) before adding a workspace.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md), follow the pull request template, and keep changes within the approved development stage. Report suspected security issues according to [SECURITY.md](SECURITY.md), not in a public issue.

## License

This project is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).
