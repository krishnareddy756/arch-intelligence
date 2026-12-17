# Product personas

These role-based personas describe product needs, not demographic profiles. A person may fit more than one persona. All product capabilities below are planned.

## P-01: Repository developer

**Context:** Works in a local codebase, often one they did not create or have not recently explored.

**Goals**

- Understand major modules, entry points, and dependencies quickly.
- Find source evidence for an architecture claim.
- See what changed and where a change may have architectural impact.

**Constraints and concerns**

- Source may be proprietary and must remain local unless explicitly shared.
- Needs accurate partial results when files or languages are unsupported.
- Does not want analysis tools to execute repository code or modify files unexpectedly.

**Success:** Can answer a concrete “what depends on this component?” question from a diagram or evidence-linked report without manually tracing every import.

## P-02: Software architect or technical lead

**Context:** Reviews system boundaries and helps a team evolve architecture.

**Goals**

- Maintain an understandable system map and communicate trade-offs.
- Review architectural findings and compare changes across revisions.
- Separate observed structure from inferred patterns and recommendations.

**Constraints and concerns**

- Needs stable terminology, provenance, confidence, and reproducible analysis.
- Must be able to correct or annotate views without hiding the underlying evidence.

**Success:** Can review a model change and trace each material finding to its evidence and rule version.

## P-03: Platform, DevEx, or agent-integration engineer

**Context:** Connects repository capabilities to an internal developer platform, MCP client, or coding agent.

**Goals**

- Request architecture context through a versioned, machine-readable interface.
- Reuse a supported adapter contract without importing implementation internals.
- Control which repositories and operations an agent can access.

**Constraints and concerns**

- Needs explicit capabilities, bounded requests, timeouts, and safe failures.
- Must not grant an agent implicit write access or unrestricted repository access.

**Success:** An authorized client can request evidence-backed, read-only architecture information and receive a predictable contract response.

## P-04: Security or dependency-risk reviewer

**Context:** Evaluates dependency relationships and security findings in a repository.

**Goals**

- Understand dependency paths and prioritize actionable findings.
- See the source, version, freshness, and rationale behind a risk.
- Run analysis without exposing private code or credentials.

**Constraints and concerns**

- Vulnerability data can be stale or incomplete; severity must not be fabricated.
- Findings should not silently change code or manifests.

**Success:** Can trace a finding to the affected dependency and its evidence, data source, and last-updated time.

## P-05: Plugin developer

**Context:** Wants to add an organization-specific analyzer or integration.

**Goals**

- Implement against a documented and versioned SDK.
- Declare required capabilities and configuration.
- Test compatibility without access to core internals.

**Constraints and concerns**

- Plugin execution can expose source, filesystem, process, and network access.
- Must understand compatibility, permissions, lifecycle, and failure behavior.

**Success:** Can validate a plugin contract and permission declaration in an isolated test harness before any host enables it.

## P-06: Repository maintainer

**Context:** Owns a repository and reviews its architecture as it evolves.

**Goals**

- Compare architecture between a base and proposed revision.
- Detect meaningful drift without noisy repeated alerts.
- Keep generated documentation current and reviewable.

**Constraints and concerns**

- Needs deterministic comparisons and control over schedules, notifications, and retention.
- Must be able to disable monitoring and remove stored analysis artifacts.

**Success:** Can distinguish a real structural change from a reordering or formatting-only change and inspect its evidence.

## Persona-to-use-case links

- P-01: [local analysis](use-cases.md#uc-01-analyze-a-local-repository), [diagram exploration](use-cases.md#uc-04-explore-and-edit-an-architecture-diagram)
- P-02/P-06: [GitHub analysis](use-cases.md#uc-02-analyze-a-github-repository), [Git comparison requirements](functional-requirements.md)
- P-03: [MCP request](use-cases.md#uc-05-request-architecture-through-mcp)
- P-05: [plugin extension](use-cases.md#uc-06-develop-a-custom-plugin)
