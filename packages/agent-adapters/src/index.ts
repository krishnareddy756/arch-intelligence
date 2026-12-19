import path from 'node:path';
import { z } from 'zod';

export const CodingAgentSchema = z.enum([
  'github-copilot',
  'claude-code',
  'openai-codex',
  'cursor',
  'windsurf',
  'gemini-cli',
]);
export type CodingAgent = z.infer<typeof CodingAgentSchema>;

const launchOptionsSchema = z
  .object({
    command: z.string().trim().min(1).max(2048),
    args: z.array(z.string().max(4096)).max(32),
    apiBaseUrl: z
      .string()
      .url()
      .max(2048)
      .refine((value) => {
        const url = new URL(value);
        const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
        return (
          url.protocol === 'http:' &&
          (hostname === 'localhost' ||
            hostname === '::1' ||
            (/^127(?:\.\d{1,3}){3}$/.test(hostname) &&
              hostname.split('.').every((part) => Number(part) <= 255))) &&
          url.username.length === 0 &&
          url.password.length === 0 &&
          url.pathname === '/' &&
          url.search.length === 0 &&
          url.hash.length === 0
        );
      }, 'The MCP API URL must be a plain HTTP loopback origin.'),
    authorizedRoots: z
      .array(z.string().trim().min(1).max(4096))
      .min(1)
      .max(64)
      .refine((roots) => roots.every((root) => path.isAbsolute(root)), {
        message: 'Authorized roots must be absolute paths.',
      }),
  })
  .strict()
  .superRefine((options, context) => {
    const hasControlCharacters = (value: string) =>
      Array.from(value).some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      });
    const rejectControlCharacters = (value: string, field: (string | number)[]) => {
      if (hasControlCharacters(value)) {
        context.addIssue({
          code: 'custom',
          path: field,
          message: 'Launch configuration values must not contain control characters.',
        });
      }
    };
    rejectControlCharacters(options.command, ['command']);
    options.args.forEach((argument, index) => rejectControlCharacters(argument, ['args', index]));
    options.authorizedRoots.forEach((root, index) =>
      rejectControlCharacters(root, ['authorizedRoots', index]),
    );
  });

export interface AgentMcpConfiguration {
  agent: CodingAgent;
  filePath: string;
  format: 'json' | 'toml';
  config?: Record<string, unknown>;
  contents?: string;
}

const SERVER_NAME = 'arch-intelligence';

function jsonConfiguration(
  agent: CodingAgent,
  filePath: string,
  key: 'servers' | 'mcpServers',
  launch: z.infer<typeof launchOptionsSchema>,
  includeType: boolean,
): AgentMcpConfiguration {
  return {
    agent,
    filePath,
    format: 'json',
    config: {
      [key]: {
        [SERVER_NAME]: {
          ...(includeType ? { type: 'stdio' } : {}),
          command: launch.command,
          args: launch.args,
          env: {
            ARCH_INTELLIGENCE_API_URL: launch.apiBaseUrl,
            MCP_AUTHORIZED_ROOTS: JSON.stringify(launch.authorizedRoots),
          },
        },
      },
    },
  };
}

function tomlString(value: string): string {
  let escaped = '';
  for (const character of value) {
    switch (character) {
      case '\\':
        escaped += '\\\\';
        break;
      case '"':
        escaped += '\\"';
        break;
      case '\b':
        escaped += '\\b';
        break;
      case '\t':
        escaped += '\\t';
        break;
      case '\n':
        escaped += '\\n';
        break;
      case '\f':
        escaped += '\\f';
        break;
      case '\r':
        escaped += '\\r';
        break;
      default: {
        const code = character.charCodeAt(0);
        escaped +=
          code < 32 || code === 127 ? `\\u${code.toString(16).padStart(4, '0')}` : character;
      }
    }
  }
  return `"${escaped}"`;
}

export function createAgentMcpConfiguration(
  agentInput: CodingAgent,
  launchInput: z.input<typeof launchOptionsSchema>,
): AgentMcpConfiguration {
  const agent = CodingAgentSchema.parse(agentInput);
  const launch = launchOptionsSchema.parse(launchInput);

  switch (agent) {
    case 'github-copilot':
      return jsonConfiguration(agent, '.vscode/mcp.json', 'servers', launch, true);
    case 'claude-code':
      return jsonConfiguration(agent, '.mcp.json', 'mcpServers', launch, false);
    case 'openai-codex':
      return {
        agent,
        filePath: '.codex/config.toml',
        format: 'toml',
        contents: [
          `[mcp_servers.${SERVER_NAME}]`,
          `command = ${tomlString(launch.command)}`,
          `args = [${launch.args.map(tomlString).join(', ')}]`,
          `startup_timeout_sec = 10`,
          `tool_timeout_sec = 60`,
          '',
          `[mcp_servers.${SERVER_NAME}.env]`,
          `ARCH_INTELLIGENCE_API_URL = ${tomlString(launch.apiBaseUrl)}`,
          `MCP_AUTHORIZED_ROOTS = ${tomlString(JSON.stringify(launch.authorizedRoots))}`,
          '',
        ].join('\n'),
      };
    case 'cursor':
      return jsonConfiguration(agent, '.cursor/mcp.json', 'mcpServers', launch, true);
    case 'windsurf':
      return jsonConfiguration(
        agent,
        '~/.codeium/windsurf/mcp_config.json',
        'mcpServers',
        launch,
        false,
      );
    case 'gemini-cli':
      return jsonConfiguration(agent, '~/.gemini/settings.json', 'mcpServers', launch, false);
  }
}
