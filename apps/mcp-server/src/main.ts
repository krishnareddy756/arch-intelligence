import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createMcpServer } from './server.js';
import { loadMcpServerConfig } from './config.js';

async function main(): Promise<void> {
  const config = await loadMcpServerConfig();
  const server = await createMcpServer({
    apiBaseUrl: config.apiBaseUrl.toString(),
    authorizedRoots: config.authorizedRoots,
  });
  await server.connect(new StdioServerTransport());
}

void main().catch(() => {
  console.error(JSON.stringify({ event: 'mcp.server.start.failed', code: 'CONFIGURATION_ERROR' }));
  process.exitCode = 1;
});
