# Monorepo structure

**Status:** The workspace layout is established. Core contracts, plugin SDK contracts, repository analysis, dependency analysis, architecture discovery, the AI engine foundation, and a diagram engine with a controlled-data web preview are implemented; other listed packages remain planned.

```text
apps/
  web/                 Controlled-data React Flow visualization preview
  api/                 Future HTTP/API boundary
  mcp-server/          Future MCP transport boundary
packages/
  core/                Application-independent domain and ports
  contracts/           Shared runtime and type contracts
  code-analyzer/       Local repository scanning and static Java/TypeScript/Python analysis
  architecture-discovery/ Evidence-backed architecture graph assembly
  diagram-engine/      Renderer-independent diagrams, layouts, and exports
  ai-engine/           Provider-independent architecture AI orchestration and adapters
  plugin-sdk/          Future public extension API
  agent-adapters/      Future coding-agent adapters
  documentation-engine/ Future documentation generation
  security-analyzer/   Future security analysis
  dependency-analyzer/ Future dependency analysis
  shared/              Small, proven cross-package utilities only
plugins/               Future independently maintained plugin workspaces
skills/                Reviewable agent skill documentation
docs/
  architecture/        System and boundary documentation
  decisions/           Architecture decision records
  engineering/         Contributor workflows and package conventions
```

The `apps/*`, `packages/*`, and `plugins/*` globs are workspace discovery patterns, not a requirement to add a package for every idea. Application directories define possible delivery boundaries; they do not imply a microservice deployment.

## Package ownership

| Workspace                | Responsibility                                                                 |
| ------------------------ | ------------------------------------------------------------------------------ |
| `core`                   | Domain concepts, application-independent orchestration abstractions, and ports |
| `contracts`              | Shared schemas, request/response shapes, and inter-package contracts           |
| `code-analyzer`          | Local repository scanning and static source-language analysis                  |
| `architecture-discovery` | Evidence-backed component/relationship discovery and graph assembly            |
| `diagram-engine`         | Renderer-independent diagrams, deterministic layout, Mermaid and serialization |
| `ai-engine`              | Evidence-grounded, provider-independent model and orchestration boundary       |
| `plugin-sdk`             | Versioned extension metadata, capabilities, and lifecycle contracts            |
| `agent-adapters`         | Coding-agent integration and capability adapters                               |
| `documentation-engine`   | Documentation formats and generation boundaries                                |
| `security-analyzer`      | Security finding contracts and analysis boundaries                             |
| `dependency-analyzer`    | Dependency graph contracts and analysis boundaries                             |
| `shared`                 | Small, stable, non-domain utilities that have multiple real consumers          |

The web preview displays a controlled illustrative fixture; it is not connected to repository ingestion or persistence. The diagram engine uses shared graph/diagram contracts and never infers unsupported relations. Other planned workspaces remain manifest-only.
