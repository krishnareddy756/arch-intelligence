# Acceptance criteria

**Status:** Proposed testable criteria for later implementation. Passing these criteria has not been demonstrated by the Stage 1 repository.

Each feature criterion should be implemented as automated tests where practical. Tests must cover success, invalid or unavailable input, security boundaries, and observable diagnostics. The performance limits below are provisional and depend on the baseline in [non-functional requirements](non-functional-requirements.md).

## Feature criteria

### AC-001 — Local repository ingestion (FR-001)

- Given a fixture with 100, 1,000, and 10,000 eligible files, each eligible file is inventoried once, and excluded/unsupported/unreadable counts reconcile with the fixture.
- Given an invalid root, denied read, cancellation, or unreadable file, the run returns a distinct status and actionable diagnostic; a partial result is never labelled complete.
- Given a symlink or crafted path resolving outside the authorized root, the system refuses access and records a safe diagnostic.
- Automated tests use temporary fixture repositories, assert no repository writes, and verify local-only operation makes zero outbound requests.

### AC-002 — GitHub repository ingestion (FR-002)

- Given an accessible repository/ref, the result records the exact resolved commit SHA and reproduces the same selected snapshot.
- Given invalid refs, missing permission, revoked credentials, rate limits, or network errors, the run fails or is explicitly partial and never presents stale data as current.
- Credentials never appear in request logs, diagnostic text, URLs, or exports; authorization requests only the approved minimum repository access.
- Contract tests use a controlled fake GitHub boundary; live GitHub access is opt-in and not required for normal tests.

### AC-003 — Architecture discovery (FR-003)

- Every discovered node and relationship has a stable ID, observed/inferred/unknown classification, and provenance reference or an explicit reason provenance is unavailable.
- Unsupported syntax and unresolved relationships appear in diagnostics and are not represented as confirmed facts.
- The same snapshot, analyzer/rule versions, and deterministic settings produce equivalent serialized models.
- Fixture tests assert expected nodes/edges and negative cases, including no fabricated relation for absent evidence.

### AC-004 — Interactive diagrams (FR-004)

- A user can search, filter, select, inspect evidence, and save/revert view-only changes; view edits do not mutate the architecture model or repository.
- For a 500-element reference graph, the interaction target is ≤100 ms p95 as defined in NFR-002.
- When a model changes, the prior view is marked stale and user annotations are preserved or explicitly flagged for reconciliation.
- UI tests cover keyboard-only navigation, focus, empty/error states, and a non-visual representation of diagram content.

### AC-005 — Natural-language diagrams (FR-005)

- Every generated fact node/edge corresponds to an existing model ID; every non-model item is visibly marked as a user-created annotation.
- Ambiguous or unsupported requests produce a clarification or insufficient-evidence response, not invented architecture.
- The user previews and accepts/rejects a proposal before it becomes saved view state; rejection leaves the prior view unchanged.
- Tests use deterministic AI fakes, validate evidence references, and assert there are no repository writes or unapproved outbound requests.

### AC-006 — AI explanations (FR-006)

- Each factual answer includes one or more resolvable evidence references; when no supporting evidence exists, the answer explicitly reports that limitation.
- Provider failure, timeout, cancellation, malformed output, and unsupported capability are returned as distinct actionable errors without a success-shaped fallback.
- Remote processing occurs only after explicit user/provider configuration and discloses the data categories sent.
- Contract tests verify provider-neutral behavior with fakes; no live provider is required in CI.

### AC-007 — Recommendations and anti-patterns (FR-007)

- Each finding includes a stable rule/version ID, affected model entities, rationale, evidence, and severity/confidence only when defined by the rule.
- Dismissing a finding changes user review state but does not erase source evidence or change the analysis model.
- No recommendation automatically edits code, files, or configuration.
- Tests include positive and negative fixtures, stale/suppressed findings, and evidence links that resolve to the analyzed snapshot.

### AC-008 — Dependency and security analysis (FR-008)

- Every dependency edge cites the manifest/lockfile and version data that produced it; unresolved/transitive uncertainty is labelled.
- Vulnerability findings identify the source, affected version/range, severity rationale, and data freshness. Missing or stale feeds are not reported as “no vulnerabilities.”
- Offline mode clearly reports unavailable external advisory data and still provides local manifest-derived results.
- Tests cover malformed manifests, cycles, unknown versions, stale data, and sanitized diagnostics; no credentials or source content are logged.

### AC-009 — MCP integration (FR-009)

- Every exposed operation is read-only, has a documented schema, validates inputs, and is scoped to an explicitly selected repository.
- Unauthorized, malformed, unsupported, timed-out, cancelled, and stale-snapshot requests return structured errors without leaking other repository data.
- Integration tests verify no file writes, no command execution, request limits, cancellation, and equivalent authorization to UI queries.
- Transport/authentication choices are documented before the first implementation and tested with the selected MCP client contract.

### AC-010 — Coding-agent integrations (FR-010)

- Each adapter declares protocol/API version, capabilities, and required permissions; unsupported capabilities are rejected or reported, not silently ignored.
- An adapter can query only authorized repositories and operations, and cannot bypass host permission checks.
- Adapter failures/timeouts are isolated from the core process and produce actionable, redacted errors.
- Contract tests run against a fake agent for each supported adapter; vendor-specific tests are opt-in.

### AC-011 — Plugin SDK and extensions (FR-011)

- Invalid metadata, incompatible API versions, and undeclared capabilities are rejected before plugin activation.
- Plugin capabilities are least-privilege and explicit; denied filesystem/network/process operations remain denied.
- Plugin failure, timeout, and cancellation do not corrupt host state or other plugin state.
- Before enabling execution, security tests demonstrate the selected isolation boundary; in-process execution must not be described as a sandbox.
- SDK conformance tests are versioned and run without live services or access to private repository data.

### AC-012 — Documentation and export (FR-012)

- Exported model/report records the repository snapshot, analysis/rule versions, generation time, and known limitations.
- Machine-readable export round-trips the supported schema without losing stable IDs or provenance; Markdown agrees with the same model.
- Export writes only to the selected destination, prompts before overwrite, and reports permission/disk/path errors without corrupting existing files.
- Tests assert that exports omit credentials, hidden local paths where configured, and unsupported source content.

### AC-013 — Git architecture comparison (FR-013)

- Comparing a revision to itself yields zero structural changes; distinct revisions report added/removed/changed/uncertain entities and relationships with evidence.
- Renames or ambiguous identity matches are reported as uncertain rather than falsely paired.
- Missing revisions, shallow history, inaccessible objects, and analyzer-version changes are disclosed.
- Tests use a temporary Git repository with known commits and verify no branch, index, or worktree mutation.

### AC-014 — Continuous monitoring (FR-014)

- Users can create, pause, resume, and delete a monitor; current state and last successful snapshot are visible.
- Repeated scans with unchanged inputs produce no duplicate change alert; failed scans do not advance the baseline.
- Missed schedules, access loss, stale baseline, and partial results are surfaced distinctly.
- Tests use a controllable clock and fake repository source; default tests make no outbound request and verify deletion/retention behavior.

## Cross-cutting release gates

- Every P0 requirement has automated main-path and error/security-path coverage before an MVP release.
- All partial results, unsupported inputs, cancellation, and provider/service failures remain distinguishable from success.
- Local-only mode passes an egress test with zero outbound requests.
- Threat-boundary tests cover path traversal, symlink escape, oversized inputs, credential redaction, and unauthorized access.
- Product claims, benchmark results, and vulnerability status are backed by executed tests or clearly labelled as targets.
