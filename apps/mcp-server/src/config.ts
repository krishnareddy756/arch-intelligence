import { realpath, stat } from 'node:fs/promises';
import { isIP } from 'node:net';
import path from 'node:path';
import { z } from 'zod';

const serverConfigSchema = z
  .object({
    apiBaseUrl: z.string().url().max(2048),
    authorizedRoots: z.array(z.string().trim().min(1).max(4096)).min(1).max(64),
  })
  .strict();

export interface McpServerConfig {
  apiBaseUrl: string;
  authorizedRoots: readonly string[];
}

export interface ResolvedMcpServerConfig {
  apiBaseUrl: URL;
  authorizedRoots: readonly string[];
}

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '::1' ||
    (isIP(normalized) === 4 && normalized.startsWith('127.'))
  );
}

function validateApiBaseUrl(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== 'http:' ||
    !isLoopbackHost(url.hostname) ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    url.pathname !== '/' ||
    url.search.length > 0 ||
    url.hash.length > 0
  ) {
    throw new Error('The MCP API URL must be a plain HTTP loopback origin.');
  }
  return url;
}

function isFilesystemRoot(value: string): boolean {
  return path.resolve(value) === path.parse(path.resolve(value)).root;
}

export function isPathWithinAuthorizedRoot(
  candidatePath: string,
  authorizedRoots: readonly string[],
): boolean {
  return authorizedRoots.some((root) => {
    const relative = path.relative(root, candidatePath);
    return (
      relative === '' ||
      (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
    );
  });
}

export async function resolveMcpServerConfig(
  input: McpServerConfig,
): Promise<ResolvedMcpServerConfig> {
  const parsed = serverConfigSchema.parse(input);
  const apiBaseUrl = validateApiBaseUrl(parsed.apiBaseUrl);
  const authorizedRoots: string[] = [];

  for (const root of parsed.authorizedRoots) {
    if (!path.isAbsolute(root)) {
      throw new Error('Every authorized repository root must be an absolute path.');
    }

    let canonicalRoot: string;
    try {
      canonicalRoot = await realpath(root);
      const rootStats = await stat(canonicalRoot);
      if (!rootStats.isDirectory() || isFilesystemRoot(canonicalRoot)) {
        throw new Error();
      }
    } catch {
      throw new Error('Every authorized repository root must be an existing non-root directory.');
    }

    const normalized = process.platform === 'win32' ? canonicalRoot.toLowerCase() : canonicalRoot;
    if (
      !authorizedRoots.some(
        (existing) =>
          (process.platform === 'win32' ? existing.toLowerCase() : existing) === normalized,
      )
    ) {
      authorizedRoots.push(canonicalRoot);
    }
  }

  return { apiBaseUrl, authorizedRoots };
}

export async function loadMcpServerConfig(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ResolvedMcpServerConfig> {
  const rootsValue = env.MCP_AUTHORIZED_ROOTS;
  if (rootsValue === undefined || rootsValue.trim().length === 0) {
    throw new Error('MCP_AUTHORIZED_ROOTS must list authorized repository roots as a JSON array.');
  }

  let authorizedRoots: unknown;
  try {
    authorizedRoots = JSON.parse(rootsValue) as unknown;
  } catch {
    throw new Error('MCP_AUTHORIZED_ROOTS must contain a valid JSON array.');
  }

  return resolveMcpServerConfig({
    apiBaseUrl: env.ARCH_INTELLIGENCE_API_URL ?? 'http://127.0.0.1:3001',
    authorizedRoots: z.array(z.string()).parse(authorizedRoots),
  });
}
