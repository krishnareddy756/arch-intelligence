# Arch Intelligence

Arch Intelligence is an early-stage, extensible platform project intended to help developers understand software architecture. This repository contains the monorepo foundation, product requirements, shared domain contracts, a metadata-only Plugin SDK, repository analysis, architecture discovery, an AI engine foundation, and a diagram engine with a controlled-data visualization preview. Product features described as goals are not implemented unless explicitly identified as available below.

## Vision

The long-term vision is to understand complete software repositories, discover architecture, generate interactive diagrams, explain design with AI, identify architectural and dependency risks, and support extensibility through plugins, MCP, and coding-agent adapters. The product is intended to be provider-agnostic, local-first, and optionally cloud-assisted.

## Current status

**Stage 8 — Diagram engine and visualization foundation.** The `diagram-engine` package transforms validated architecture graphs into stable, renderer-independent diagrams, supports C4, component, dependency, UML class-inventory, and relationship-flow views, and accepts explicit authored specifications for sequence, RAG, and agent workflow diagrams. It exports Mermaid and supports deterministic layouts and serializable local edits. `apps/web` is a React Flow preview with search, node/edge inspection, evidence-locator navigation, annotations, pan/zoom/minimap, and SVG/PNG export. The UI uses a clearly labeled illustrative fixture only; it is not connected to real repository analysis. Stage 7 AI foundations remain provider-agnostic, consent-gated, and evidence-ID validated. The Plugin SDK remains metadata-only.

Repository selection/ingestion from the UI, persisted diagram editing, symbol-level UML relationships, data lineage, security vulnerability analysis, APIs, MCP servers, coding-agent integrations, plugin execution, and cloud services are not implemented. AI output is not proof of claim correctness: evidence identifiers are validated, but semantic correctness requires user review. Architecture labels are heuristic candidates, not verified deployment topology.

The package names below describe ownership; see the status above and package documents for implemented capabilities and current limitations.

## Repository structure

```text
apps/                 Web visualization preview; future API and MCP boundaries
packages/
  core/               Domain types, deterministic identifiers, graph/diagram checks
  contracts/          Versioned Zod domain schemas and transport contracts
  plugin-sdk/         Plugin metadata, validation, compatibility, and lifecycle contracts
  code-analyzer/      Safe local repository ingestion and static Java/TypeScript/Python analysis
  dependency-analyzer/ Cycle detection and dependency coupling analysis
  architecture-discovery/ Evidence-backed architecture component and graph discovery
  ai-engine/          Evidence-grounded provider adapters and architecture responses
  diagram-engine/     Renderer-independent graph-to-diagram transforms and exports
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

| Workspace                | Intended responsibility                                                         |
| ------------------------ | ------------------------------------------------------------------------------- |
| `core`                   | Domain types, deterministic identifiers, and graph/diagram validation           |
| `contracts`              | Shared schemas and inter-package contracts                                      |
| `code-analyzer`          | Local repository scanning and static Java, TypeScript/TSX, and Python analysis  |
| `architecture-discovery` | Evidence-backed components, dependency relationships, and architecture findings |
| `diagram-engine`         | Renderer-independent diagrams, deterministic layout, Mermaid and serialization  |
| `ai-engine`              | Provider-independent AI contracts and orchestration boundary                    |
| `plugin-sdk`             | Versioned plugin manifests, validation, registration, and lifecycle contracts   |
| `agent-adapters`         | Coding-agent integration boundaries                                             |
| `documentation-engine`   | Documentation formats and generation boundaries                                 |
| `security-analyzer`      | Security analysis and finding contracts                                         |
| `dependency-analyzer`    | Dependency cycles, fan-in/fan-out metrics, and coupling findings                |
| `shared`                 | Small, proven cross-package utilities only                                      |
| `web`                    | Controlled-data React Flow architecture visualization preview                   |
| `api`, `mcp-server`      | Future application and transport composition boundaries                         |

For detailed ownership and the allowed dependency matrix, see [Monorepo structure](docs/architecture/monorepo-structure.md) and [Package dependencies](docs/architecture/package-dependencies.md).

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
