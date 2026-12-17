# System overview

**Status:** Stage 1 target architecture. The packages described here are workspace placeholders; there is no product runtime yet.

Arch Intelligence is intended to analyze repositories locally, model architecture through stable domain contracts, and expose capabilities through applications and optional integrations. Keep the product core independent of any particular UI, cloud, AI provider, coding agent, or diagram renderer.

```mermaid
flowchart LR
  User[Developer] --> Apps[Web / API / MCP application boundaries]
  Apps --> Core[Core domain and orchestration]
  Core --> Ports[Contracts and application ports]
  Analysis[Analysis packages] -. implement or consume .-> Ports
  AI[AI provider adapters] -. implement .-> Ports
  Agents[Coding-agent adapters] -. implement .-> Ports
  Plugins[Plugins] -. use documented APIs .-> Ports
  Core --> Results[Architecture and analysis results]
  Results --> Diagrams[Diagram and documentation packages]
```

The diagram is conceptual. No repository ingestion, analysis, orchestration, AI, agent, plugin, diagram, application, or server behavior is implemented.

## Runtime shape

- **Applications** (`apps/web`, `apps/api`, `apps/mcp-server`) are future composition and delivery boundaries. They are not a decision to deploy separate microservices.
- **Packages** under `packages/` are intended to hold cohesive domain capabilities, implementation adapters, and shared contracts.
- **Plugins** under `plugins/` are optional extensions that should depend on public extension APIs, not core internals.
- **Skills** under `skills/` are documentation assets for agents, not executable plugins or workspace packages.

## Cross-cutting boundaries

- The core owns domain decisions; applications own transport and composition.
- Contracts describe data and ports without importing implementations.
- Provider, agent, renderer, and plugin specifics stay behind explicit adapters.
- Repository content and plugin input are untrusted. Minimize permissions and data transfer; local execution is the default target.
- Errors should gain context at the boundary that can act on them. Observability should be provided by the host and shared through narrow abstractions, not hard-wired to a vendor.

See [package dependencies](package-dependencies.md), [engineering principles](engineering-principles.md), and the [architecture decisions](../decisions/).
