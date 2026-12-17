# Use cases and user journeys

These are target workflows, not implemented product behavior. A journey may be delivered over multiple roadmap phases.

## UC-01: Analyze a local repository

**Primary actor:** Repository developer (P-01)

**Goal:** Build an evidence-backed overview without uploading or modifying the repository.

**Preconditions:** The user has local read access. The repository root and supported input types are known or the user is told when they are not.

1. The developer opens the local analysis workflow and selects a repository root.
2. The system resolves and displays the root, detected repository state, include/exclude rules, and local-only mode.
3. The developer reviews or adjusts exclusions and starts an analysis run.
4. The system inventories files, shows progress, and reports unsupported or unreadable inputs.
5. The system displays a complete or partial architecture model with evidence links and an interactive diagram.
6. The developer filters the graph, inspects a component and its dependencies, and exports a report to a chosen location.
7. The system leaves repository files unchanged and lets the developer delete generated local state.

**Alternative/error paths:** Invalid root, permission denied, symlink escape, cancellation, unsupported language, or partial parser failure is shown with a distinct status and actionable diagnostics. The system does not report a complete analysis if any relevant work was skipped.

## UC-02: Analyze a GitHub repository

**Primary actor:** Repository developer or maintainer (P-01/P-06)

**Goal:** Analyze a selected repository revision with minimal, explicit remote access.

1. The user enters or selects a GitHub repository and branch/tag/commit.
2. The system resolves the ref to an immutable commit SHA and displays the repository identity and permissions required.
3. If private access is required, the user authorizes it through an approved credential flow; credentials are not embedded in URLs or saved in reports.
4. The system obtains the selected snapshot through an implementation-approved local-first flow and runs the same analysis pipeline as UC-01.
5. The report records the resolved commit SHA, analysis versions, and any omissions.
6. The user reviews results and can revoke access or delete the local snapshot/artifacts.

**Alternative/error paths:** Unknown repository/ref, insufficient permission, rate limit, network timeout, changed ref, or revoked credentials produce explicit errors; no partial report is presented as current or complete. Whether data is cloned locally or fetched by an application adapter remains an open decision.

## UC-03: Generate a diagram using natural language

**Primary actor:** Repository developer or architect (P-01/P-02)

**Goal:** Create a useful view from a known architecture model.

1. The user selects an analysis snapshot and enters a request such as “show the service dependencies and highlight external systems.”
2. The system explains whether AI is local or remote and what data will be used; remote use requires consent.
3. The system resolves the request against model entities and relationships and asks a clarifying question when scope is ambiguous.
4. It proposes a diagram view with links to the nodes/edges used, distinguishing user-created annotations from discovered facts.
5. The user previews, edits, accepts, or rejects the view.
6. Accepted view state is saved separately from source code and inferred architecture facts.

**Alternative/error paths:** If evidence is insufficient, the system says so rather than inventing components. Provider failure, cancellation, or invalid output does not overwrite the previous view.

## UC-04: Explore and edit an architecture diagram

**Primary actor:** Repository developer or architect (P-01/P-02)

**Goal:** Navigate a large model and tailor a view without corrupting its provenance.

1. The user opens a diagram tied to a specific analysis snapshot.
2. They search, filter, zoom, select, group/collapse, and inspect details and source evidence.
3. They add a presentation annotation or manually adjust the view.
4. The system distinguishes user edits from discovered model facts and supports undo/revert.
5. If the underlying model changes, the system marks the view stale and offers a reviewed update rather than silently replacing edits.
6. The user saves or exports the view.

**Alternative/error paths:** Missing source references, deleted components, stale snapshots, and unsupported graph elements are identified. A view edit never writes to the repository.

## UC-05: Request architecture through MCP

**Primary actor:** Coding agent or MCP client under developer authorization (P-03)

**Goal:** Obtain bounded architecture context for a repository task.

1. The developer explicitly enables/configures the MCP integration and selects the repository and allowed operations.
2. The client requests an architecture summary or a specific component/dependency query.
3. The server validates the request, checks repository scope and permissions, then calls the same application/domain query used by the UI.
4. The response includes structured results, evidence references, snapshot identity, and uncertainty.
5. Invalid, unauthorized, stale, or unsupported requests return a structured error; the client may cancel a running request.

**Boundaries:** The initial scope is read-only. No file writes, arbitrary command execution, or implicit access to other repositories. Transport and authentication remain open decisions.

## UC-06: Develop a custom plugin

**Primary actor:** Plugin developer (P-05)

**Goal:** Extend the platform through a stable, least-privilege API.

1. The developer reads the SDK version, capability catalog, compatibility policy, and security model.
2. They declare plugin identity, compatible API version, configuration, and requested capabilities.
3. They implement against public contracts only and run contract tests with host/provider fakes.
4. The host validates compatibility and rejects undeclared capabilities before enabling a plugin.
5. A maintainer reviews permissions, isolation, provenance, and failure handling before publishing or enabling execution.

**Alternative/error paths:** Incompatible API, invalid metadata, denied capability, timeout, or plugin error is isolated and reported. The plugin cannot silently receive repository data, credentials, filesystem access, or network access.

## Cross-journey invariants

- Users can identify the repository/ref and analysis versions behind every result.
- Local-only flows perform no outbound requests.
- Unsupported inputs and partial failures remain visible.
- AI output, plugin behavior, and recommendations do not silently modify source code.
- A user can cancel work and remove locally stored artifacts.

See [functional requirements](functional-requirements.md) and [acceptance criteria](acceptance-criteria.md).
