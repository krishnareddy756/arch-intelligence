# Arch Intelligence

Arch Intelligence is a local-first application for understanding software architecture. This repository contains the monorepo, shared domain contracts, repository analysis and discovery packages, the backend API, a React architecture workspace, PostgreSQL persistence, and provider-agnostic AI orchestration.

## Vision

The long-term vision is to understand complete software repositories, discover architecture, generate interactive diagrams, explain design with AI, identify architectural and dependency risks, and support extensibility through plugins, MCP, and coding-agent adapters. The product is intended to be provider-agnostic, local-first, and optionally cloud-assisted.

## Current status

**Stage 11 — documentation, export, Git integration, and monitoring.** Stage 9's versioned local API, React workspace, and PostgreSQL persistence remain the application runtime. Stage 10's typed local MCP server and standard coding-agent configuration continue to use that API. Stage 11 adds evidence-linked Markdown reports and ADRs, metadata-preserving SVG/PNG/PDF/Mermaid/JSON exports, local Git revision comparisons, explicit-consent GitHub branch fetching through existing Git credentials, and opt-in monitoring with incremental analysis-cache reuse and bounded history.

The runtime is local and single-user. The MCP server supports stdio only; it has no network listener, remote AI path, diagram editing, or source-writing tools. Authentication, multi-user isolation, run recovery, repository deletion, cloud services, and plugin execution are not implemented. Monitoring is opt-in and local; GitHub fetch requires explicit consent and local Git credentials. Analysis output and AI responses remain heuristic/evidence-based and require user review; graph labels are not verified deployment topology.

The package names below describe ownership; see the status above and package documents for implemented capabilities and current limitations.

## Repository structure

```text
apps/
  api/                Versioned local HTTP API, PostgreSQL persistence, and migrations
  web/                React architecture workspace connected to the API
  mcp-server/         Local stdio MCP server backed by the versioned API
packages/
  core/               Domain types, deterministic identifiers, graph/diagram checks
  contracts/          Versioned Zod domain schemas and transport contracts
  plugin-sdk/         Plugin metadata, validation, compatibility, and lifecycle contracts
  agent-adapters/     Standard MCP launch configuration for supported coding agents
  code-analyzer/      Safe local repository ingestion and static Java/TypeScript/Python analysis
  dependency-analyzer/ Cycle detection and dependency coupling analysis
  architecture-discovery/ Evidence-backed architecture component and graph discovery
  ai-engine/          Evidence-grounded provider adapters and architecture responses
  diagram-engine/     Graph-to-diagram transforms, provenance, and renderer exports
  ...                 Future analyzer and adapter workspaces
plugins/              Future plugin workspaces; none implemented
.agents/skills/       Portable Agent Skill for using the local MCP tools
skills/               Skill boundary documentation
docs/
  architecture/       System overview and package/dependency boundaries
  decisions/          ADR-001 through ADR-008
  engineering/        Development workflow and package conventions
  product/            Product vision, requirements, journeys, and roadmap
.github/workflows/    CI foundation
```

### Package responsibilities

| Workspace                | Intended responsibility                                                         |
| ------------------------ | ------------------------------------------------------------------------------- |
| `core`                   | Domain types, deterministic identifiers, and graph/diagram validation           |
| `contracts`              | Shared schemas and inter-package contracts                                      |
| `code-analyzer`          | Local repository scanning and static Java, TypeScript/TSX, and Python analysis  |
| `architecture-discovery` | Evidence-backed components, dependency relationships, and architecture findings |
| `diagram-engine`         | Renderer-independent diagrams, deterministic layout, Mermaid and serialization  |
| `ai-engine`              | Provider-independent AI contracts and orchestration boundary                    |
| `plugin-sdk`             | Versioned plugin manifests, validation, registration, and lifecycle contracts   |
| `agent-adapters`         | Standard MCP launch configurations for supported coding agents                  |
| `documentation-engine`   | Evidence-linked Markdown reports, ADRs, and templates                           |
| `security-analyzer`      | Security analysis and finding contracts                                         |
| `dependency-analyzer`    | Dependency cycles, fan-in/fan-out metrics, and coupling findings                |
| `shared`                 | Small, proven cross-package utilities only                                      |
| `web`                    | React Flow architecture workspace connected to the local API                    |
| `api`                    | Versioned HTTP transport and PostgreSQL persistence                             |
| `mcp-server`             | Local stdio transport boundary backed by `apps/api`                             |

For detailed ownership and the allowed dependency matrix, see [Monorepo structure](docs/architecture/monorepo-structure.md) and [Package dependencies](docs/architecture/package-dependencies.md). Stage 11 operations, route examples, security boundaries, and limitations are documented in [Monitoring, Git integration, and architecture exports](docs/architecture/monitoring-and-git-integration.md).

The implemented domain model is described in [Core domain model and shared contracts](docs/architecture/domain-model.md), the metadata-only SDK in [Plugin SDK and extension architecture](docs/architecture/plugin-sdk.md), repository ingestion in [Repository ingestion and code analysis](docs/architecture/code-analysis-engine.md), architecture discovery in [Architecture discovery and dependency analysis](docs/architecture/architecture-discovery-engine.md), AI behavior in [AI engine and architecture intelligence](docs/architecture/ai-engine.md), and diagrams/UI in [Diagram engine and visualization](docs/architecture/diagram-visualization.md).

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

The `contracts` and `plugin-sdk` packages use Zod for runtime schema validation; the SDK also uses SemVer for compatibility checks. The API validates requests with Zod, binds only to loopback, and composes the existing analyzer, discovery, AI, diagram, and documentation packages. The code analyzer uses Tree-sitter WebAssembly grammars and does not execute repository source files. Git snapshots are read without checkout and repository hooks are disabled for explicit GitHub fetch. Architecture detection is rule-based and reports evidence and confidence; it does not guarantee discovery of actual deployment boundaries.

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
Copy-Item apps\api\.env.example apps\api\.env
docker compose up -d postgres
pnpm build
pnpm dev
```

Open `http://127.0.0.1:5173`. Create a project, register a local repository using its absolute path, and start analysis. The API applies database migrations on startup. `pnpm check` runs formatting validation, ESLint, TypeScript validation, and Vitest; `pnpm build` builds configured workspaces.

See [Application runtime](docs/architecture/application-runtime.md) for Windows setup, API endpoints, PostgreSQL schema, local AI settings, security limits, and known runtime limitations.

See [MCP and agent integrations](docs/architecture/mcp-and-agent-integrations.md) for local MCP startup, authorized-root configuration, per-agent installation, tool behavior, and verification limits.

See [Monitoring, Git integration, and architecture exports](docs/architecture/monitoring-and-git-integration.md) for report generation, export formats, Git comparison, GitHub fetch consent, monitoring controls, retention limits, and API routes.

See [Development workflow](docs/engineering/development-workflow.md) and [Package conventions](docs/engineering/package-conventions.md) before adding a workspace.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md), follow the pull request template, and keep changes within the approved development stage. Report suspected security issues according to [SECURITY.md](SECURITY.md), not in a public issue.

## License

This project is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).
