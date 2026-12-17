# Monorepo structure

**Status:** The workspace layout is established; package implementations remain planned.

```text
apps/
  web/                 Future user interface boundary
  api/                 Future HTTP/API boundary
  mcp-server/          Future MCP transport boundary
packages/
  core/                Application-independent domain and ports
  contracts/           Shared runtime and type contracts
  code-analyzer/       Future language analysis
  architecture-discovery/ Future architecture inference
  diagram-engine/      Future renderer-independent diagram model
  ai-engine/           Future provider-independent AI boundary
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
| `code-analyzer`          | Future source-language analysis abstractions and implementations               |
| `architecture-discovery` | Future component/relationship inference and architecture graph assembly        |
| `diagram-engine`         | Renderer-independent diagram representation and generation boundaries          |
| `ai-engine`              | Provider-independent model and orchestration boundaries                        |
| `plugin-sdk`             | Versioned extension metadata, capabilities, and lifecycle contracts            |
| `agent-adapters`         | Coding-agent integration and capability adapters                               |
| `documentation-engine`   | Documentation formats and generation boundaries                                |
| `security-analyzer`      | Security finding contracts and analysis boundaries                             |
| `dependency-analyzer`    | Dependency graph contracts and analysis boundaries                             |
| `shared`                 | Small, stable, non-domain utilities that have multiple real consumers          |

Every listed workspace has only a private manifest. No source entry points or unfinished interfaces have been created.
