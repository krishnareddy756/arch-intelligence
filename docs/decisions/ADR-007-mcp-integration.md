# ADR-007: MCP integration strategy

- **Status:** Proposed and provisional; protocol behavior and transport have not been implemented.
- **Date:** 2026-12-17

## Context

The product vision includes MCP-compatible coding agents. MCP is an integration/transport boundary and should not become a dependency of core domain logic.

## Decision

Reserve `apps/mcp-server` for a future MCP transport boundary. It should translate protocol requests into application use cases through contracts and public package APIs. Keep protocol-specific types and lifecycle outside `core`. Treat tool input and repository content as untrusted.

## Alternatives considered

- Put protocol handlers in core: couples domain decisions to an external protocol.
- Implement separate MCP logic in every package: duplicates transport behavior and policy.
- Add an MCP dependency now: no executable behavior or validated protocol requirements exist yet.

## Consequences

- A later implementation must define authentication, authorization, input validation, timeouts, cancellation, and safe output handling.
- MCP server process/deployment choices remain open.
- No server, tool handler, or protocol dependency is added in Stage 1.

## Trade-offs

The adapter boundary adds a translation layer but preserves protocol independence and allows additional application interfaces later.
