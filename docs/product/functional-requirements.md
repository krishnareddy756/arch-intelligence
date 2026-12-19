# Functional requirements

**Status:** Proposed requirements for later implementation. Priorities refer to the recommended roadmap, not a promise or delivery date.

Each requirement uses a stable ID for traceability. Acceptance details are in [acceptance criteria](acceptance-criteria.md). Package names identify intended ownership from Stage 1; they do not imply that code exists.

## Requirements

| ID     | Priority | Requirement                                                                                                         | Intended boundary                             |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| FR-001 | P0       | Ingest and analyze a user-selected local repository snapshot.                                                       | App composition; `code-analyzer`, `contracts` |
| FR-002 | P1       | Ingest an authorized GitHub repository/ref reproducibly.                                                            | App composition; integration placement TBD    |
| FR-003 | P0       | Discover an evidence-backed architecture model and report unsupported areas.                                        | `architecture-discovery`, `core`, `contracts` |
| FR-004 | P0       | Explore, filter, and edit a diagram view without silently changing source or inferred facts.                        | `diagram-engine`, `apps/web`                  |
| FR-005 | P2       | Generate or revise a diagram from natural-language instructions grounded in an existing model.                      | `diagram-engine`, `ai-engine`                 |
| FR-006 | P1       | Explain architecture questions with evidence-linked, uncertainty-aware AI responses.                                | `ai-engine`, `core`, `contracts`              |
| FR-007 | P1       | Identify architecture anti-patterns and provide reviewable recommendations.                                         | `architecture-discovery`, `core`              |
| FR-008 | P1       | Analyze dependency relationships and report security risks with source and freshness metadata.                      | `dependency-analyzer`, `security-analyzer`    |
| FR-009 | P1       | Expose authorized, read-only architecture queries and an explicitly requested local analysis operation through MCP. | `apps/mcp-server`, `contracts`, `core`        |
| FR-010 | P2       | Integrate coding agents through isolated, capability-aware adapters.                                                | `agent-adapters`, `contracts`                 |
| FR-011 | P2/P3    | Define a versioned plugin SDK, then support controlled third-party extensions.                                      | `plugin-sdk`, `plugins/`                      |
| FR-012 | P0/P1    | Generate and export architecture documentation and artifacts to user-selected destinations.                         | `documentation-engine`, `diagram-engine`      |
| FR-013 | P2       | Compare architecture models from Git revisions and explain structural changes.                                      | `architecture-discovery`, `core`              |
| FR-014 | P3       | Monitor selected repositories for architecture drift over time.                                                     | Application/orchestration ownership TBD       |

## Detailed behavior

### FR-001 — Local repository ingestion (P0)

The system shall let a user select a local repository, review the resolved root and applicable include/exclude rules, and start a read-only analysis run. It shall inventory supported inputs, record the snapshot identity where available, expose progress and diagnostics, and distinguish complete, partial, cancelled, and failed runs. It shall not execute repository code or write into the analyzed repository.

### FR-002 — GitHub repository ingestion (P1)

The system shall let an authorized user select a GitHub repository and immutable commit or resolvable ref. It shall record the resolved commit SHA and apply the same analysis pipeline as local input. Private-repository access must use a reviewed least-privilege credential flow. Credentials must not appear in URLs, logs, diagnostics, or exported reports. Whether the content is cloned locally or fetched through another boundary is an open architecture decision.

### FR-003 — Architecture discovery (P0)

The system shall derive a versioned architecture model from supported repository evidence. Nodes and relationships shall have stable identifiers, provenance, and explicit observed/inferred/unknown status. Unsupported languages, unresolved references, and partial parsing shall be visible; the system shall not present unsupported relationships as facts.

### FR-004 — Interactive diagrams (P0)

The system shall render a diagram view from an architecture model and support navigation, selection, filtering, search, grouping/collapse where applicable, and user-owned annotations. View edits shall be separate from inferred model facts and repository source. The user shall be able to undo or revert view changes and identify stale views after the model changes.

### FR-005 — Natural-language diagram generation (P2)

The system shall accept a natural-language request to create or revise a diagram view using only entities and relationships in the selected model, except for clearly marked user-created annotations. It shall request clarification or report insufficient evidence when a request cannot be grounded. It shall preview changes before saving and never modify repository files.

### FR-006 — AI-powered explanations (P1)

The system shall answer architecture questions using selected repository/model evidence. Factual claims shall link to evidence; uncertainty and missing evidence shall be stated. Provider selection, cloud transfer, and any source-content sharing shall be explicit. The system shall expose provider errors without silently returning fabricated or success-shaped answers.

### FR-007 — Recommendations and anti-patterns (P1)

The system shall report rule- or evidence-backed architectural findings with category, rationale, affected entities, severity/confidence when defined, and supporting evidence. Users shall be able to review, dismiss, or annotate findings. The system shall not auto-apply code changes. Rule versions and suppressed findings shall be visible.

### FR-008 — Dependency and security analysis (P1)

The system shall build dependency relationships from supported manifests/lockfiles and identify security findings only when supported by a named, timestamped data source or deterministic rule. It shall show the dependency path and affected version where available, distinguish unknown/stale data, and not misrepresent missing vulnerability data as a clean result. Offline behavior shall be explicit.

### FR-009 — MCP integration (P1)

The MCP application shall expose a bounded, documented set of read-only operations for architecture summaries, entities, relationships, diagrams, and evidence. It may also start a local analysis run only after an explicit user request; this persists analysis metadata and a graph but must not write to repository files. It shall validate requests, scope access to explicitly configured authorized roots and registered repositories, support cancellation/timeouts, and return structured outputs and errors. No source-writing or diagram-editing operation is in the initial MCP scope. The local implementation uses stdio and a loopback-only API; remote transport and authentication require a separate security decision.

### FR-010 — Coding-agent integrations (P2)

The system shall support agent adapters through a stable capability contract. An adapter shall declare supported operations and authorization needs, use the same permission checks as the host, and isolate adapter failures. Agent-specific behavior shall not leak into `core`. The initial agent/vendor and supported protocol versions must be selected before implementation.

### FR-011 — Plugin SDK and extensions (P2/P3)

The SDK shall document plugin identity, API compatibility, declared capabilities, configuration, and error/lifecycle contracts before third-party execution is enabled. The host shall reject incompatible manifests and deny undeclared capabilities. Plugin execution, discovery, distribution, and isolation require an approved threat model and remain out of the MVP.

### FR-012 — Documentation and export (P0/P1)

The system shall generate a report from a selected analysis snapshot, identify its snapshot/rule versions and limitations, and export supported formats to a user-selected destination. Export shall not overwrite files silently and shall not include credentials or hidden source content. The first release should support at least a structured machine-readable model and human-readable Markdown; further formats require validated demand.

### FR-013 — Git-based architecture comparison (P2)

The system shall compare models from two resolved Git revisions, match stable identities where possible, and report added, removed, changed, and uncertain relationships. It shall distinguish model changes from analysis-tool/rule version changes and allow evidence review. It shall not modify branches or commits.

### FR-014 — Continuous architecture monitoring (P3)

The system shall let an authorized user configure, pause, resume, and remove monitoring for a repository. It shall detect changes against a declared baseline, avoid duplicate alerts for unchanged findings, and expose scan failures and stale baselines. Scheduling, hosting, notification, retention, and data-processing behavior must be explicit; monitoring is not assumed to be a cloud service.

## Traceability and assumptions

The package map follows [Stage 1 package boundaries](../architecture/monorepo-structure.md) and [dependency rules](../architecture/package-dependencies.md). No new service or package is required by these requirements. Concrete provider implementations, GitHub access adapters, graph schema ownership, local app packaging, and monitoring orchestration are not yet assigned.

Priorities and acceptance tests are summarized in the [roadmap](feature-roadmap.md) and [acceptance criteria](acceptance-criteria.md). The Stage 10 local MCP and agent configuration implementation is documented in [MCP and agent integrations](../architecture/mcp-and-agent-integrations.md).
