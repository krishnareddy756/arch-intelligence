# Feature roadmap

**Status:** Proposed sequencing, not a committed schedule. Priorities are relative importance; no dates or staffing estimates are implied.

## Priority definitions

- **P0 — Essential foundation:** required for a useful, safe first release.
- **P1 — Core product:** high-value capabilities after the local foundation is trusted.
- **P2 — Advanced functionality:** valuable integrations and workflows that depend on stable core models.
- **P3 — Future enhancements:** ongoing or ecosystem-scale capabilities requiring operating experience.

## Prioritized capabilities

| Priority | Requirements                                            | Scope                                                                                                                                                                                           |
| -------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | FR-001, FR-003, FR-004, baseline FR-012                 | Safe local ingestion; deterministic, evidence-linked architecture model for a deliberately narrow supported scope; interactive exploration; structured and Markdown export; local data controls |
| P1       | FR-002, FR-006, FR-007, FR-008, FR-009, expanded FR-012 | Authorized GitHub snapshots; opt-in evidence-grounded explanations; reviewable findings; dependency/security data with freshness; bounded read-only MCP; richer reports                         |
| P2       | FR-005, FR-010, FR-011 SDK, FR-013                      | Natural-language diagram views; coding-agent adapters; versioned plugin contracts and a reviewed extension path; Git revision comparison                                                        |
| P3       | FR-011 third-party execution/distribution, FR-014       | Controlled plugin ecosystem; continuous monitoring and notifications; optional hosted/team capabilities if user research justifies them                                                         |

## Recommended MVP

Build a **single-user, local-first repository understanding workflow** first:

1. Select a local repository, choose exclusions, and receive a read-only, diagnosable analysis run.
2. Support one explicitly selected language/ecosystem initially; publish unsupported-input behavior rather than claiming broad repository coverage.
3. Produce a deterministic component/dependency model with stable IDs, provenance, and visible uncertainty.
4. Explore, filter, and annotate a diagram without changing source or inferred facts.
5. Export a structured model and Markdown report to a user-selected location.
6. Provide local-only operation, safe path handling, cancellation, error reporting, and deletion of local artifacts.

This MVP delays cloud AI, GitHub authentication, MCP, plugins, agent adapters, continuous monitoring, and automatic code changes. It does not prevent them: stable contracts, provenance, explicit permissions, provider-neutral boundaries, and versioned models are required from the start. Use research and acceptance testing to select the initial language/ecosystem; TypeScript/JavaScript is a candidate, not an already-decided product limitation.

## Suggested sequencing and exit conditions

### P0: Prove a safe, useful local loop

Exit when a supported fixture can be analyzed reproducibly, the model has evidence for every material relation, users can inspect and export a diagram/report, local-only egress tests pass, and the P0 acceptance criteria pass.

### P1: Add controlled assistance and remote inputs

Add GitHub access, dependency/security sources, AI explanations, and MCP only after access controls, data disclosure, evidence mapping, and error contracts are agreed. Keep each integration optional and independently testable.

### P2: Add advanced authoring and extensions

Add natural-language diagram edits, agent adapters, plugin SDK conformance, and Git comparisons once model identities and public API versioning are stable. Do not enable third-party execution before the plugin threat model and isolation decision.

### P3: Operate over time and across teams

Monitoring, hosted collaboration, notifications, and plugin distribution require explicit ownership, retention, availability, tenancy, support, and cost policies.

## Open questions and risks

1. Which languages, frameworks, build manifests, and repository sizes are in the first supported set?
2. Is the first local application a desktop shell, a local web/API process, or another packaging model? Stage 1 has app boundaries but no launcher or deployment decision.
3. How will private GitHub access work, and where will credentials be stored? How will local-first retrieval and revocation be verified?
4. Who owns the versioned architecture graph schema, stable identity algorithm, provenance format, and analyzer-version migration?
5. Which provider model/version combinations should be officially supported, and what UI should communicate data-transfer consent and provider retention policies? The initial adapters live behind the `ai-engine` boundary; they do not establish production support or a consent UI.
6. Which MCP transport and authentication model are supported, and what is the exact read-only tool/resource surface?
7. What isolation model, review process, and publishing policy will apply to plugins? A package directory is not a security sandbox.
8. Which vulnerability/advisory sources, license data, freshness rules, and offline behavior are acceptable?
9. What counts as an architecture change for Git comparison and continuous monitoring? How are renames, generated code, and rule changes handled?
10. Which users, supported OS/browser versions, data-retention requirements, telemetry policy, accessibility test environment, and benchmark device define release gates?
11. Should application boundaries remain in one local process or become independently deployed components? No operational evidence currently justifies microservices.

No Stage 1 ADR is changed by this roadmap. Resolve the relevant questions through product research and new or amended ADRs before implementation that depends on them.
