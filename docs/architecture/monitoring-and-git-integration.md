# Monitoring, Git integration, and architecture exports

Stage 11 adds evidence-linked documentation, metadata-preserving diagram exports, local Git revision comparison, explicit GitHub branch fetch, and opt-in repository monitoring to the existing local application. These capabilities are implemented in the workspace packages and `apps/api`; they do not add services or cloud deployment.

## Architecture documentation

`@arch-intelligence/documentation-engine` generates architecture, component, and dependency Markdown reports from a validated architecture graph. Reports include the graph revision, component and dependency summaries, provenance, source-file locators, evidence IDs, and evidence anchors. Raw source contents are not included.

The package also generates Architecture Decision Records with bounded context, decision, consequences, and optional evidence references. Evidence IDs must belong to the selected graph. Custom templates are bounded to 20 KB and may use `{{title}}`, `{{repository}}`, `{{revision}}`, `{{generatedAt}}`, `{{summary}}`, `{{components}}`, `{{dependencies}}`, and `{{evidence}}`.

The API exposes Markdown downloads at `GET /api/v1/graphs/{graphId}/documentation?kind=architecture|components|dependencies`. `POST` to the same route accepts a report kind and optional custom template. `POST /api/v1/graphs/{graphId}/decisions` accepts an ADR payload with optional evidence IDs.

## Diagram and graph exports

The diagram engine exports renderer-independent Mermaid and JSON, plus SVG, PNG, and PDF. SVG metadata and PNG text metadata include graph and diagram identity, revision, component and relationship IDs, provenance, and evidence links. PDF exports include an attached JSON provenance document and a readable provenance appendix. The graph JSON endpoint exports the validated architecture graph itself.

| Route                                                                | Formats                 |
| -------------------------------------------------------------------- | ----------------------- |
| `GET /api/v1/graphs/{graphId}/export?format=json`                    | JSON architecture graph |
| `GET /api/v1/graphs/{graphId}/diagrams/{type}/export?format=svg`     | SVG                     |
| `GET /api/v1/graphs/{graphId}/diagrams/{type}/export?format=png`     | PNG                     |
| `GET /api/v1/graphs/{graphId}/diagrams/{type}/export?format=pdf`     | PDF                     |
| `GET /api/v1/graphs/{graphId}/diagrams/{type}/export?format=mermaid` | Mermaid text            |
| `GET /api/v1/graphs/{graphId}/diagrams/{type}/export?format=json`    | Diagram JSON            |

Export routes use attachment responses, strict content types, no-store caching, and output limits. Raster rendering is isolated in the diagram-engine export subpath so browser bundles do not load native rendering dependencies.

## Git and GitHub

`POST /api/v1/repositories/{repositoryId}/git/compare` accepts `baselineRef` and `currentRef` branch or tag names or full commit IDs. It resolves commits, reads bounded Git archives into temporary directories, invokes the existing static analyzer and architecture discovery packages, compares stable component and relationship identities, and reports added, removed, and modified components, dependency deltas, and potential regressions that require human review.

Comparison reads Git objects without checking out a worktree and does not execute repository hooks. Symlinks and `.git` paths are not materialized. Temporary snapshots are removed after analysis. The operation has file-count, file-size, total-size, archive-size, and concurrency limits. A Git executable and a local repository with the requested refs are required.

An explicit `POST /api/v1/repositories/{repositoryId}/git/fetch` can fetch one branch from an already configured GitHub remote. The request must include `"consent": true`; the remote must resolve to `github.com`. The fetch disables hooks and submodules and uses the machine's existing Git credential configuration. The application does not store or return credentials. Fetching contacts GitHub and may update the local clone's remote-tracking ref; it is not run automatically during analysis or monitoring. The web UI requires explicit user confirmation before requesting a fetch.

The API compares refs already available in the clone. Fetching private repositories requires valid system Git credentials and access permissions. No GitHub API integration, token management, pull request creation, or background remote polling is included.

Git comparison responses include a Markdown architecture change report with component and dependency deltas and potential regression review items. These are deterministic change indicators, not proof that a change is harmful. Graph evidence and design intent should be reviewed before treating a removal as a regression.

## Opt-in monitoring and history

Monitoring is disabled by default per repository. `GET /api/v1/repositories/{repositoryId}/monitoring` returns its state; `PUT` accepts `enabled` and `intervalMinutes` (15–1440). The API periodically checks enabled repositories, reuses persisted analyzer cache entries (digests and parsed metadata, not source text), and creates a new run and graph only when the discovered graph changes. Checks remain local and do not invoke AI or fetch remote refs.

Monitor settings, analysis caches, run records, and graph snapshots are persisted in PostgreSQL. History is available from `GET /api/v1/repositories/{repositoryId}/history`. The API retains at most 100 runs or 90 days per repository, whichever limit prunes more. Deleting a pruned run also removes its associated graph and diagrams through database relationships. Monitoring checks share the existing cap of two active analyses; Git comparisons are limited to one concurrent operation.

The cache stores analyzer versions, digests, parsed symbols, imports, exports, and evidence metadata. It does not contain source text. Cache invalidation follows the existing analyzer version and file digest behavior.

## Local use

Start the app and PostgreSQL using the [Application runtime](application-runtime.md) instructions. Git comparison and report/diagram downloads work without Ollama. GitHub branch fetching requires an existing GitHub remote and configured system credentials. Monitoring starts only after it is enabled in the repository panel; disable it there to stop future checks.

The React workspace exposes Markdown, graph JSON, SVG, PNG, PDF, and Mermaid downloads; Git ref comparison and explicit GitHub branch fetching; monitor controls; and recent run status and file metrics.

## Verification

From PowerShell at the repository root:

```powershell
pnpm exec vitest run packages\documentation-engine\tests packages\diagram-engine\tests apps\api\src\app.test.ts apps\api\src\postgres-store.test.ts apps\web\src\App.test.tsx
pnpm check
pnpm build
```

The Git comparison integration test creates a temporary repository with two commits and a checkout hook marker; it verifies the API returns a comparison and that the hook does not run. PostgreSQL persistence tests run only when `TEST_DATABASE_URL` is configured. A real GitHub fetch requires user credentials and network access and should only be performed after explicit user consent.
