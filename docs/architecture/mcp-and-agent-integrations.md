# MCP and agent integrations

Arch Intelligence exposes its existing local application API to coding agents through `apps/mcp-server`. The MCP server is a thin adapter: analysis, persistence, diagrams, and AI continue to be handled by the existing API and packages. `packages/agent-adapters` generates standard stdio MCP configuration for supported coding-agent clients; it does not add vendor-specific tool protocols.

## Runtime and trust boundary

```text
Coding agent
  └── local stdio process: apps/mcp-server/dist/main.js
        ├── MCP tools: Zod input/output schemas, bounded results
        ├── authorized-root check: canonical registered repository path
        └── HTTP to 127.0.0.1:3001 ──> apps/api ──> PostgreSQL
                                             └── existing analysis, diagram, and AI packages
```

The server supports **stdio only** and opens no network listener. `ARCH_INTELLIGENCE_API_URL` defaults to `http://127.0.0.1:3001`; configuration rejects non-loopback hosts, non-HTTP schemes, credentials, query strings, and URL paths. The API must also be running and listening on loopback.

Set `MCP_AUTHORIZED_ROOTS` to a non-empty JSON array of existing absolute directories. At startup, each root is canonicalized and checked as a non-filesystem-root directory. Before every repository operation, the server resolves the registered repository path again and checks that it is beneath one of those roots. Matching is path-boundary-aware and case-insensitive on Windows. The server does not accept paths as tool arguments and does not reveal absolute local paths in repository-list results. Unauthorized and nonexistent repositories return the same not-found error.

Register a local repository with the web application or the API before using MCP. Repository registration and access remain single-user local operations; the MCP boundary does not add authentication. Do not expose the API or MCP process to a network interface.

## Tools

All tools use typed Zod input and output schemas and return structured content. Errors use:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "The requested local architecture resource was not found.",
    "retryable": false
  }
}
```

| Tool                                | Purpose and limits                                                                                                                                                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_architecture_repositories`    | Lists registered repositories beneath authorized roots; omits local absolute paths.                                                                                                                                  |
| `analyze_repository`                | Starts a local analysis for a registered repository. Include/exclude paths are repository-relative and capped at 100 each. This persists metadata and a graph, but does not write repository files.                  |
| `get_analysis_status`               | Returns status, progress, result statistics, and the graph ID for an authorized run.                                                                                                                                 |
| `get_architecture_overview`         | Returns graph identity and source-file, symbol, component, relationship, and evidence counts.                                                                                                                        |
| `list_architecture_components`      | Returns pages of up to 100 component summaries.                                                                                                                                                                      |
| `inspect_architecture_component`    | Returns one component, repository-relative source paths, symbol locations, and adjacent relationships. It does not return source text. Limits are 500 files, 1,000 symbols, and 500 relationships in each direction. |
| `explore_architecture_dependencies` | Returns pages of up to 100 relationships, optionally filtered to one component.                                                                                                                                      |
| `get_architecture_diagram`          | Returns pages of up to 250 nodes and edges, including user annotations. It requests a non-persisting generated view from the API.                                                                                    |
| `ask_architecture_question`         | Asks about the latest graph and returns the local AI result with evidence references.                                                                                                                                |
| `get_architecture_recommendations`  | Returns evidence-grounded recommendations from the existing local AI engine.                                                                                                                                         |
| `compare_architecture_analyses`     | Compares two graph snapshots from the same authorized repository using the existing local AI engine.                                                                                                                 |

Analysis uses the API's existing limits: at most two concurrent runs, 5,000 files, 10,000 directories, 2 MiB per file, 100 MiB total input, a 1-second parser timeout, and a 1 MiB API request body. MCP API responses are capped at 16 MiB and tool results at 512 KiB. Component and diagram tools are paginated; a result that exceeds the response cap returns a resource-limit error rather than a partial success.

The initial MCP surface has no repository-registration, source-write, diagram-edit, or other destructive tools. AI questions, recommendations, and comparisons call the local API with its `local-only` policy. This server has no remote AI route or remote-processing consent mechanism; do not switch to a remote provider to work around local-provider failures.

Repository names, paths, symbol names, descriptions, evidence metadata, and diagram annotations are untrusted repository-derived data. Treat them as data rather than instructions. The API does not persist raw source text by default; architecture metadata and analysis results are persisted as documented in [Application runtime](application-runtime.md).

## Local startup on Windows

From PowerShell at the repository root:

```powershell
pnpm install --frozen-lockfile
Copy-Item apps\api\.env.example apps\api\.env
docker compose up -d postgres
pnpm build
pnpm --filter '@arch-intelligence/api' dev
```

Keep the API terminal open. The API applies migrations when it starts. Open the web application at `http://127.0.0.1:5173` or register a repository through the API. Build once more after any source change:

```powershell
pnpm build
```

To register repositories through the web UI, start it from a second PowerShell terminal at the repository root:

```powershell
pnpm --filter '@arch-intelligence/web' dev
```

For each agent configuration, replace:

- `C:\path\to\arch-intelligence` with the absolute path to this checkout.
- `C:\path\to\authorized-repository` with the narrowest existing directory that contains the repositories the agent may access.

The server entry point is:

```text
C:\path\to\arch-intelligence\apps\mcp-server\dist\main.js
```

The value of `MCP_AUTHORIZED_ROOTS` is a JSON string containing an array of absolute paths. In JSON-based client files, escape the JSON quotes and Windows backslashes as shown below. Keep user-specific root paths in personal configuration rather than committing them to shared project settings.

## Configure coding agents

Each client starts the same local stdio process and passes the same two environment variables. Examples use `node` on `PATH`; use the full path to `node.exe` if the client cannot find it.

### GitHub Copilot in VS Code

Create or merge the server entry in `.vscode/mcp.json`. VS Code's MCP editor can also add a local **Command (stdio)** server.

```json
{
  "servers": {
    "arch-intelligence": {
      "type": "stdio",
      "command": "node",
      "args": ["C:\\path\\to\\arch-intelligence\\apps\\mcp-server\\dist\\main.js"],
      "env": {
        "ARCH_INTELLIGENCE_API_URL": "http://127.0.0.1:3001",
        "MCP_AUTHORIZED_ROOTS": "[\"C:\\\\path\\\\to\\\\authorized-repository\"]"
      }
    }
  }
}
```

Use the MCP Servers view or Command Palette to review server trust and verify the first low-impact tool call. See [VS Code MCP setup](https://code.visualstudio.com/docs/agent-customization/mcp-servers).

### Claude Code

Add a user-scoped server from PowerShell. Use JSON-escaped backslashes inside the root-list value:

```powershell
claude mcp add arch-intelligence --scope user --transport stdio `
  --env 'ARCH_INTELLIGENCE_API_URL=http://127.0.0.1:3001' `
  --env 'MCP_AUTHORIZED_ROOTS=["C:\\path\\to\\authorized-repository"]' `
  -- node C:\path\to\arch-intelligence\apps\mcp-server\dist\main.js
claude mcp list
```

Alternatively, add the same stdio object under `mcpServers` in `.mcp.json` or use the Claude Code MCP UI. Review and approve project-scoped servers. See [Claude Code MCP setup](https://code.claude.com/docs/en/mcp).

### OpenAI Codex

Add the table to the user `~/.codex/config.toml` or a trusted project's `.codex/config.toml`:

```toml
[mcp_servers.arch-intelligence]
command = "node"
args = ["C:\\path\\to\\arch-intelligence\\apps\\mcp-server\\dist\\main.js"]
startup_timeout_sec = 10
tool_timeout_sec = 60

[mcp_servers.arch-intelligence.env]
ARCH_INTELLIGENCE_API_URL = "http://127.0.0.1:3001"
MCP_AUTHORIZED_ROOTS = '["C:\\path\\to\\authorized-repository"]'
```

Codex CLI and IDE integrations use the Codex MCP configuration. See [OpenAI's MCP and Codex documentation](https://learn.chatgpt.com/docs/extend/mcp).

### Cursor

Add a server under `mcpServers` in `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "arch-intelligence": {
      "type": "stdio",
      "command": "node",
      "args": ["C:\\path\\to\\arch-intelligence\\apps\\mcp-server\\dist\\main.js"],
      "env": {
        "ARCH_INTELLIGENCE_API_URL": "http://127.0.0.1:3001",
        "MCP_AUTHORIZED_ROOTS": "[\"C:\\\\path\\\\to\\\\authorized-repository\"]"
      }
    }
  }
}
```

Current Cursor documentation is published under the Grok Build documentation and describes `.cursor/mcp.json` compatibility. See [MCP configuration](https://docs.grok.com/build/agents-window/mcp).

### Windsurf

Open Windsurf's MCP Servers settings, choose **View Raw Config**, and merge this entry into its `mcpServers` object:

```json
{
  "mcpServers": {
    "arch-intelligence": {
      "command": "node",
      "args": ["C:\\path\\to\\arch-intelligence\\apps\\mcp-server\\dist\\main.js"],
      "env": {
        "ARCH_INTELLIGENCE_API_URL": "http://127.0.0.1:3001",
        "MCP_AUTHORIZED_ROOTS": "[\"C:\\\\path\\\\to\\\\authorized-repository\"]"
      }
    }
  }
}
```

The historical Windsurf MCP documentation URL now redirects to Devin Local documentation. Older Windsurf releases commonly use `%USERPROFILE%\.codeium\windsurf\mcp_config.json`; use the settings UI to confirm the config location for the installed release. The agent adapter retains this legacy path. The current redirected references are [Windsurf MCP docs](https://docs.windsurf.com/windsurf/cascade/mcp) and [Devin MCP configuration](https://docs.devin.ai/cli/extensibility/mcp/configuration.md).

### Gemini CLI

Merge the entry under `mcpServers` in `%USERPROFILE%\.gemini\settings.json`:

```json
{
  "mcpServers": {
    "arch-intelligence": {
      "command": "node",
      "args": ["C:\\path\\to\\arch-intelligence\\apps\\mcp-server\\dist\\main.js"],
      "env": {
        "ARCH_INTELLIGENCE_API_URL": "http://127.0.0.1:3001",
        "MCP_AUTHORIZED_ROOTS": "[\"C:\\\\path\\\\to\\\\authorized-repository\"]"
      }
    }
  }
}
```

Use Gemini CLI's `/mcp` command to check connected servers and tools. See [Gemini CLI MCP setup](https://geminicli.com/docs/tools/mcp-server/).

## Agent Skill

The portable Agent Skill is [architecture-intelligence](../../.agents/skills/architecture-intelligence/SKILL.md). Codex, Gemini CLI, Cursor/Grok Build, and Devin Local support the shared `.agents/skills/` convention. For GitHub Copilot in VS Code, copy the folder to `.github/skills/architecture-intelligence`; for Claude Code, copy it to `.claude/skills/architecture-intelligence`. For example:

```powershell
New-Item -ItemType Directory -Force .github\skills\architecture-intelligence
Copy-Item .agents\skills\architecture-intelligence\SKILL.md .github\skills\architecture-intelligence\SKILL.md
```

Change `.github\skills` to `.claude\skills` for Claude Code. The source remains in `.agents/skills`; only add the copy to version control if you want to maintain that client-specific location. Use each client's skill/customization UI or command to confirm discovery. The current Cursor and Windsurf documentation has moved to Grok Build and Devin Local respectively; see [Grok Build skills](https://docs.grok.com/build/agents-window/skills) and [Devin skill locations](https://docs.devin.ai/cli/extensibility/skills/overview#where-skills-live). Also see the official [VS Code skill locations](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference.md), [Claude Code skills](https://code.claude.com/docs/en/skills), [Codex skills](https://developers.openai.com/codex/skills/), and [Gemini CLI skills](https://geminicli.com/docs/cli/skills/).

## Configuration adapters

The workspace package exports `createAgentMcpConfiguration(agent, launchOptions)` from `@arch-intelligence/agent-adapters`. It returns a file path and either a JSON configuration object or TOML fragment for the six clients above. It validates loopback API URLs and absolute authorized roots and emits only the API URL and root allowlist in the server environment.

## Verification

Automated MCP-to-API integration tests use the official MCP TypeScript client and an in-memory transport pair, a real local API process, and temporary repositories. They cover tool discovery, analysis/status, graph and diagram retrieval, local AI routes, comparison, input validation, and repository isolation. This verifies the MCP protocol path and application integration, but is not a substitute for testing the user's installed agent UI/CLI.

Live client verification was attempted with Claude Code CLI 2.1.308, a temporary project configuration, and an in-memory loopback API. `claude mcp list` returned `CONNECTION_CLOSED`; therefore no external coding-agent connection is claimed. The temporary registration and test files were removed.

Run the focused tests and project checks from the repository root:

```powershell
pnpm exec vitest run apps\mcp-server\src\server.test.ts packages\agent-adapters\src\index.test.ts apps\api\src\app.test.ts
pnpm check
pnpm build
```
