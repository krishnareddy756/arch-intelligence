# Application runtime

Stage 9 composes the existing analyzer, architecture discovery, diagram, and AI packages into a single local application. It is a monorepo application boundary, not a microservice deployment.

## Runtime shape

```text
React/Vite (127.0.0.1:5173)
  └── /api and health requests ──> Node API (127.0.0.1:3001)
                                     ├── code-analyzer
                                     ├── architecture-discovery
                                     ├── diagram-engine
                                     ├── ai-engine ──> optional loopback Ollama
                                     └── PostgreSQL (127.0.0.1:5432)
```

The web development server proxies API requests to the Node API. The API binds to a loopback host only; configuring another host is rejected. PostgreSQL is the only container in the Compose file. The API and web application run as local pnpm workspace processes.

## Windows startup

Prerequisites: a supported Node.js version from the root `package.json`, pnpm 10, Git, and Docker Desktop with Compose.

From PowerShell at the repository root:

```powershell
pnpm install --frozen-lockfile
Copy-Item apps\api\.env.example apps\api\.env
docker compose up -d postgres
pnpm build
pnpm dev
```

Open `http://127.0.0.1:5173`. The first run creates a project in the UI, registers a local repository using its absolute Windows path, then starts analysis. The API applies SQL migrations when it starts. To stop the application, press `Ctrl+C`; stop PostgreSQL with `docker compose stop postgres`. The named database volume is retained.

The Compose PostgreSQL credentials are explicitly for local development and must not be reused outside a developer machine. `apps\api\.env` is ignored by Git. Change its `DATABASE_URL` if the local database settings are changed. API defaults are `127.0.0.1:3001`; PostgreSQL is published only on `127.0.0.1:5432`.

## HTTP API

All application endpoints use `/api/v1`, JSON request validation with Zod, and a consistent envelope:

```json
{ "contractVersion": 1, "data": {} }
```

Errors use the shared contract shape with `code`, safe `message`, `retryable`, and field `violations`. Internal exception details and source contents are not returned.

| Method        | Route                                      | Purpose                                                                                |
| ------------- | ------------------------------------------ | -------------------------------------------------------------------------------------- |
| `GET`         | `/healthz`                                 | Process liveness                                                                       |
| `GET`         | `/readyz`                                  | PostgreSQL readiness                                                                   |
| `GET`, `POST` | `/api/v1/projects`                         | List or create a project                                                               |
| `GET`, `POST` | `/api/v1/repositories`                     | List or register local repositories                                                    |
| `POST`        | `/api/v1/repositories/{id}/analyses`       | Queue local analysis; returns `202`                                                    |
| `GET`         | `/api/v1/analyses/{runId}`                 | Poll run status, progress, and result metadata                                         |
| `GET`         | `/api/v1/repositories/{id}/graphs/latest`  | Get a repository's latest graph                                                        |
| `GET`         | `/api/v1/graphs/{graphId}`                 | Retrieve a graph                                                                       |
| `GET`         | `/api/v1/graphs/{graphId}/diagrams/{type}` | Retrieve or generate a graph diagram (`?persist=false` avoids saving a generated view) |
| `PUT`         | `/api/v1/diagrams/{diagramId}`             | Validate and persist diagram edits                                                     |
| `POST`        | `/api/v1/graphs/{graphId}/questions`       | Ask a local-AI architecture question                                                   |
| `POST`        | `/api/v1/graphs/{graphId}/recommendations` | Request evidence-grounded recommendations                                              |
| `POST`        | `/api/v1/graphs/compare`                   | Compare two same-repository graph snapshots                                            |
| `GET`, `PUT`  | `/api/v1/preferences`                      | Read or update the local user's preferences                                            |

Analysis is queued in-process and reported through polling. The web application uses returned graph and diagram data for the canvas, inspector, evidence locators, and local annotations. Diagram layouts and annotations are saved separately; they do not mutate the architecture graph.

The local MCP server is a separate stdio client of this API. It uses `persist=false` when it retrieves a diagram, so generating a view for an MCP response does not write diagram metadata. See [MCP and agent integrations](mcp-and-agent-integrations.md) for its authorization boundary and tool contract.

## Persistence and source handling

`apps/api/migrations/001_initial.sql` defines projects, repository metadata, analysis runs, architecture graphs, diagrams, diagram annotations, local user preferences, and migration history. Run and graph JSONB contains domain metadata, evidence references, paths, and content digests. The analyzer's in-memory parse results and source text are not persisted by default.

Local repository roots are validated as existing absolute directories, canonicalized through `realpath`, and filesystem roots are rejected. Static analysis uses the existing safe analyzer; source files are not executed. Default API limits are two concurrent runs, 5,000 files, 10,000 directories, 2 MiB per file, 100 MiB total input, a 1-second parser timeout, and 1 MiB per HTTP request. The analyzer also enforces its own path and size checks.

## Local AI

AI endpoints use the existing `ai-engine` with the Ollama provider and `dataPolicy: local-only`. The default endpoint is `http://127.0.0.1:11434`; it can be changed with `OLLAMA_ENDPOINT` only to a loopback service for these calls. The default model name is `qwen2.5-coder:7b`, configurable with `OLLAMA_MODEL`. AI questions and recommendations fail with a safe dependency-unavailable response when the local provider is unavailable. The application does not silently send prompts to a remote provider or provide a canned AI fallback.

Install/start Ollama separately if AI features are needed. For example, in PowerShell:

```powershell
ollama pull qwen2.5-coder:7b
```

Repository registration, analysis, graph viewing, diagram editing, and persistence do not require Ollama or external AI access.

## Configuration and limitations

Configuration is read from `apps\api\.env` at API startup or from the process environment. `DATABASE_URL` is required. `API_HOST` must be a loopback address, and `API_PORT` defaults to `3001`. Do not expose this unauthenticated local API to a network interface. CORS allows HTTP loopback origins only.

This is a single-user local runtime: authentication, multi-user isolation, run cancellation, cross-process job recovery, and repository deletion are not implemented. A run interrupted by an API process exit may remain marked as running. PostgreSQL availability is required by the API, but the web development server can still display its connection error when the API/database is unavailable.

## Verification

```powershell
pnpm check
pnpm build
pnpm exec vitest run apps\api\src\app.test.ts apps\api\src\postgres-store.test.ts apps\web\src\App.test.tsx
```

The PostgreSQL persistence test is skipped unless `TEST_DATABASE_URL` is set. To run it against the Compose database:

```powershell
$env:TEST_DATABASE_URL = 'postgres://arch_intelligence:local-development-only@127.0.0.1:5432/arch_intelligence'
pnpm exec vitest run apps\api\src\postgres-store.test.ts
Remove-Item Env:TEST_DATABASE_URL
```
