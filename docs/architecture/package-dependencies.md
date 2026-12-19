# Package dependencies

**Status:** `core -> contracts`, `plugin-sdk -> core/contracts`, `code-analyzer -> core/contracts`, `dependency-analyzer -> contracts`, `architecture-discovery -> code-analyzer/dependency-analyzer/core/contracts`, `ai-engine -> contracts`, `diagram-engine -> contracts/core`, and `apps/web -> contracts/core/diagram-engine` are implemented. Other listed package edges remain provisional and should be introduced only with their corresponding implementations.

Dependencies point inward toward stable domain concepts and contracts. An edge not listed below is disallowed unless a reviewed ADR updates this document.

| Consumer                 | Allowed direct dependencies                                               |
| ------------------------ | ------------------------------------------------------------------------- |
| `contracts`              | None                                                                      |
| `shared`                 | None                                                                      |
| `core`                   | `contracts`, `shared`                                                     |
| `code-analyzer`          | `contracts`, `core`, `shared`                                             |
| `dependency-analyzer`    | `contracts`, `core`, `shared`                                             |
| `security-analyzer`      | `contracts`, `core`, `shared`                                             |
| `architecture-discovery` | `contracts`, `core`, `code-analyzer`, `dependency-analyzer`, `shared`     |
| `diagram-engine`         | `contracts`, `core`                                                       |
| `ai-engine`              | `contracts`, `core`, `shared`                                             |
| `plugin-sdk`             | `contracts`, `core`, `shared`                                             |
| `agent-adapters`         | `contracts`, `plugin-sdk`, `shared`                                       |
| `documentation-engine`   | `contracts`, `core`, `diagram-engine`, `shared`                           |
| `apps/web`               | `contracts`, `core`, `diagram-engine`                                     |
| `apps/*`                 | Public APIs of packages needed for composition; never another application |
| `plugins/*`              | `plugin-sdk`, `contracts`, and explicitly documented public package APIs  |

## Invariants

1. `core` does not depend on apps, plugins, analyzers, providers, renderers, or agent-specific code.
2. `contracts` stays implementation-independent and imports no workspace package.
3. Applications compose packages; applications do not import one another.
4. AI providers implement provider-neutral ports. Agent-specific adapters do not become AI-provider implementations.
5. Diagram generation consumes stable architecture/result contracts; it does not depend on code parsing or source-language implementations.
6. Plugins use documented extension APIs. They do not import package internals or trigger implicit package-to-package coupling.
7. Circular package dependencies are prohibited. Add a dependency only after confirming ownership and direction.
8. `shared` is not a fallback location for domain logic. Each utility needs multiple concrete consumers and an owner.

Use package manager dependencies and public `exports` rather than relative imports across package boundaries. These rules are documented, not yet enforced by an architecture lint rule.
