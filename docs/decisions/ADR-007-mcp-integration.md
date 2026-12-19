# ADR-007: MCP integration strategy

- **Status:** Accepted and implemented for the local runtime.
- **Date:** 2026-12-19

## Context

Arch Intelligence needs coding-agent access to repository analyses without coupling MCP protocol behavior to domain packages or duplicating analyzer, diagram, persistence, or AI logic.

## Decision

- Keep MCP protocol code in `apps/mcp-server`; route business operations through the versioned local API and shared contracts.
- Use the official MCP TypeScript SDK and stdio transport only. The MCP process does not open a network listener.
- Require a non-empty `MCP_AUTHORIZED_ROOTS` JSON array of existing absolute directories. A tool can access only a repository registered in the API whose canonical path is inside one of those roots. Never accept a repository path as a tool argument.
- Expose bounded, schema-validated structured tools for repository selection, local analysis, status/results, graph overview, components, dependencies, diagrams, local-AI questions/recommendations, and graph comparison.
- Permit `analyze_repository` only as an explicit tool call. It stores analysis metadata and a graph but does not write to repository files. Keep diagram editing and other source-writing/destructive tools out of scope.
- Use the API's local-only AI policy. Remote AI processing and network MCP transports require a separate explicit-consent and security design; this server has no remote-AI consent path.
- Keep coding-agent adapters as standard MCP launch-configuration generators. Do not add provider-specific tool protocols or business logic.

## Consequences

- MCP access inherits the local API's single-user storage and resource limits, plus the MCP server's authorized-root checks and response caps.
- Agent configuration contains local paths and should remain user-scoped or untracked.
- Agent clients must start the built server and the local API. AI tools additionally require the configured local provider.
- Agent-specific installation syntax and skill discovery locations vary; see [MCP and agent integrations](../architecture/mcp-and-agent-integrations.md).

## Trade-offs

Stdio keeps the local server's attack surface small and fits the supported coding-agent clients, but does not support shared remote deployments. Delegating to the API keeps domain behavior consistent at the cost of requiring the API to be running.
