import { describe, expect, it } from 'vitest';
import { createAgentMcpConfiguration, type CodingAgent } from './index.js';

const launch = {
  command: 'node',
  args: ['C:\\arch intelligence\\apps\\mcp-server\\dist\\main.js'],
  apiBaseUrl: 'http://127.0.0.1:3001',
  authorizedRoots: ['C:\\work\\repo'],
};

describe('coding-agent MCP configuration adapters', () => {
  it.each([
    ['github-copilot', '.vscode/mcp.json'],
    ['claude-code', '.mcp.json'],
    ['openai-codex', '.codex/config.toml'],
    ['cursor', '.cursor/mcp.json'],
    ['windsurf', '~/.codeium/windsurf/mcp_config.json'],
    ['gemini-cli', '~/.gemini/settings.json'],
  ] as const)('creates the standard %s configuration', (agent, filePath) => {
    const result = createAgentMcpConfiguration(agent, launch);

    expect(result).toMatchObject({ agent, filePath });
    if (result.format === 'json') {
      const entries = result.config?.servers ?? result.config?.mcpServers;
      expect(entries).toHaveProperty('arch-intelligence');
      const serverEntry = (entries as Record<string, { env: Record<string, string> }>)[
        'arch-intelligence'
      ];
      if (serverEntry === undefined) {
        throw new Error('Expected the adapter to return an MCP server entry.');
      }
      const authorizedRoots = serverEntry.env.MCP_AUTHORIZED_ROOTS;
      if (authorizedRoots === undefined) {
        throw new Error('Expected the adapter to set the authorized roots.');
      }
      expect(JSON.parse(authorizedRoots)).toEqual(launch.authorizedRoots);
    } else {
      expect(result.contents).toContain('[mcp_servers.arch-intelligence]');
      expect(result.contents).toContain('tool_timeout_sec = 60');
      expect(result.contents).toContain('MCP_AUTHORIZED_ROOTS');
    }
  });

  it('rejects invalid roots and control characters in launch arguments', () => {
    expect(() =>
      createAgentMcpConfiguration('claude-code', { ...launch, authorizedRoots: [] }),
    ).toThrow();
    expect(() =>
      createAgentMcpConfiguration('claude-code', {
        ...launch,
        args: ['--option\ninjected'],
      }),
    ).toThrow();
    expect(() =>
      createAgentMcpConfiguration('claude-code', {
        ...launch,
        apiBaseUrl: 'https://remote.example.com',
      }),
    ).toThrow();
    expect(() => createAgentMcpConfiguration('not-an-agent' as CodingAgent, launch)).toThrow();
  });
});
