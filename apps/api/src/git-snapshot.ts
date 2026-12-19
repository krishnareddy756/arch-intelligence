import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ArchitectureGraph, StableId } from '@arch-intelligence/contracts';
import { normalizeRepositoryPath } from '@arch-intelligence/core';
import { analyzeRepository } from '@arch-intelligence/code-analyzer';
import { discoverArchitecture } from '@arch-intelligence/architecture-discovery';

const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_FILES = 5000;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;

function runGit(rootPath: string, args: string[], maxOutput = 1024 * 1024): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-C', rootPath, ...args], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const chunks: Buffer[] = [];
    let length = 0;
    let failed = false;
    const timeout = setTimeout(() => {
      failed = true;
      child.kill();
      reject(new Error('Git operation timed out.'));
    }, 30_000);
    child.stdout.on('data', (chunk: Buffer) => {
      length += chunk.length;
      if (length > maxOutput) {
        failed = true;
        child.kill();
        reject(new RangeError('Git operation exceeded its output limit.'));
        return;
      }
      chunks.push(chunk);
    });
    child.once('error', () => {
      clearTimeout(timeout);
      if (!failed) {
        reject(new Error('Git is unavailable or the repository could not be read.'));
      }
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      if (!failed && code === 0) {
        resolve(Buffer.concat(chunks));
      } else if (!failed) {
        reject(new Error('Git operation failed.'));
      }
    });
  });
}

export async function fetchGitHubBranch(
  rootPath: string,
  remote: string,
  branch: string,
): Promise<{ remote: string; branch: string; commit: string }> {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(remote)) {
    throw new TypeError('Git remote name is invalid.');
  }
  try {
    await runGit(rootPath, ['check-ref-format', '--branch', branch], 1024);
  } catch {
    throw new TypeError('Git branch name is invalid.');
  }
  const remotes = (await runGit(rootPath, ['remote'], 4096)).toString('utf8').split(/\r?\n/);
  if (!remotes.includes(remote)) {
    throw new TypeError('The selected Git remote is not configured in this repository.');
  }
  const remoteUrl = (await runGit(rootPath, ['remote', 'get-url', remote], 4096))
    .toString('utf8')
    .trim();
  const isGitHub =
    /^(?:https:\/\/|ssh:\/\/(?:[^@/]+@)?)(?:www\.)?github\.com(?:[:/]|$)/i.test(remoteUrl) ||
    /^(?:[^@/]+@)?github\.com:[A-Za-z0-9_.-]+\//i.test(remoteUrl);
  if (!isGitHub) {
    throw new TypeError('Only GitHub remotes may be fetched through this API.');
  }
  const hooksPath = await mkdtemp(path.join(os.tmpdir(), 'arch-intelligence-git-hooks-'));
  try {
    await runGit(
      rootPath,
      [
        '-c',
        `core.hooksPath=${hooksPath}`,
        'fetch',
        '--no-tags',
        '--no-recurse-submodules',
        remote,
        branch,
      ],
      1024 * 1024,
    );
    const ref = `refs/remotes/${remote}/${branch}^{commit}`;
    const commit = (
      await runGit(rootPath, ['rev-parse', '--verify', '--end-of-options', ref], 1024)
    )
      .toString('ascii')
      .trim();
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) {
      throw new TypeError('GitHub branch did not resolve to a commit.');
    }
    return { remote, branch, commit };
  } finally {
    await rm(hooksPath, { recursive: true, force: true });
  }
}

function readTarString(block: Buffer, start: number, length: number): string {
  const end = block.indexOf(0, start);
  return block.toString('utf8', start, end === -1 || end > start + length ? start + length : end);
}

function readTarSize(block: Buffer): number {
  const value = block.toString('ascii', 124, 136).replace(/\0.*$/, '').trim();
  const size = value.length === 0 ? 0 : Number.parseInt(value, 8);
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new TypeError('Git archive contains an invalid entry size.');
  }
  return size;
}

function readPaxPath(data: Buffer): string | undefined {
  let offset = 0;
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset);
    if (space < 0) {
      throw new TypeError('Git archive contains invalid metadata.');
    }
    const recordLength = Number.parseInt(data.toString('ascii', offset, space), 10);
    if (!Number.isSafeInteger(recordLength) || recordLength <= space - offset + 1) {
      throw new TypeError('Git archive contains invalid metadata.');
    }
    const recordEnd = offset + recordLength;
    if (recordEnd > data.length) {
      throw new TypeError('Git archive contains truncated metadata.');
    }
    const record = data.toString('utf8', space + 1, recordEnd - 1);
    if (record.startsWith('path=')) {
      return record.slice(5);
    }
    offset = recordEnd;
  }
  return undefined;
}

async function extractGitArchive(archive: Buffer, destination: string): Promise<void> {
  let offset = 0;
  let pendingPath: string | undefined;
  let files = 0;
  let totalBytes = 0;
  while (offset + 512 <= archive.length) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      break;
    }
    const size = readTarSize(header);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > archive.length) {
      throw new TypeError('Git archive is truncated.');
    }
    const type = header[156];
    if (type === 120) {
      pendingPath = readPaxPath(archive.subarray(dataStart, dataEnd));
    } else if (type === 0 || type === 48) {
      const base = readTarString(header, 0, 100);
      const prefix = readTarString(header, 345, 155);
      const entryName = pendingPath ?? [prefix, base].filter(Boolean).join('/');
      pendingPath = undefined;
      if (entryName.length === 0) {
        throw new TypeError('Git archive contains an empty path.');
      }
      const normalized = normalizeRepositoryPath(entryName.replace(/\\/g, '/'));
      if (normalized.split('/').includes('.git')) {
        offset = dataStart + Math.ceil(size / 512) * 512;
        continue;
      }
      const safePath = path.resolve(destination, ...normalized.split('/'));
      const relative = path.relative(destination, safePath);
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new TypeError('Git archive contains a path outside the snapshot root.');
      }
      if (size > MAX_FILE_BYTES) {
        offset = dataStart + Math.ceil(size / 512) * 512;
        continue;
      }
      files += 1;
      totalBytes += size;
      if (files > MAX_FILES || totalBytes > MAX_TOTAL_BYTES) {
        throw new RangeError('Git snapshot exceeds the analysis resource limits.');
      }
      await mkdir(path.dirname(safePath), { recursive: true });
      await writeFile(safePath, archive.subarray(dataStart, dataEnd), { flag: 'wx' });
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
}

async function resolveCommit(rootPath: string, ref: string): Promise<string> {
  if (ref.length > 255 || ref.trim() !== ref || ref.length === 0) {
    throw new TypeError(
      'Git refs must be non-empty branch or tag names of at most 255 characters.',
    );
  }
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(ref)) {
    try {
      await runGit(rootPath, ['check-ref-format', '--branch', ref], 1024);
    } catch {
      throw new TypeError('Git ref name is invalid.');
    }
  }
  const output = await runGit(
    rootPath,
    ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`],
    1024,
  );
  const commit = output.toString('ascii').trim();
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) {
    throw new TypeError('Git did not resolve the ref to a commit.');
  }
  return commit;
}

async function graphForCommit(
  rootPath: string,
  repositoryId: StableId,
  commit: string,
): Promise<ArchitectureGraph> {
  const archive = await runGit(rootPath, ['archive', '--format=tar', commit], MAX_ARCHIVE_BYTES);
  const snapshotRoot = await mkdtemp(path.join(os.tmpdir(), 'arch-intelligence-git-'));
  try {
    await extractGitArchive(archive, snapshotRoot);
    const analysis = await analyzeRepository(snapshotRoot, {
      repositoryId,
      maxFiles: MAX_FILES,
      maxDirectories: 10_000,
      maxFileSizeBytes: MAX_FILE_BYTES,
      maxTotalBytes: MAX_TOTAL_BYTES,
      parseTimeoutMs: 1000,
    });
    return discoverArchitecture(analysis, { revision: commit }).graph;
  } finally {
    await rm(snapshotRoot, { recursive: true, force: true });
  }
}

function componentIdentity(component: ArchitectureGraph['components'][number]): string {
  return JSON.stringify({
    name: component.name,
    kind: component.kind,
    description: component.description ?? null,
    sourceFileIds: [...component.sourceFileIds].sort(),
    symbolIds: [...component.symbolIds].sort(),
    tags: [...component.tags].sort(),
    provenance: component.provenance,
  });
}

function relationshipIdentity(relationship: ArchitectureGraph['relationships'][number]): string {
  return JSON.stringify({
    source: relationship.sourceComponentId,
    target: relationship.targetComponentId,
    kind: relationship.kind,
    direction: relationship.direction,
  });
}

function markdownInline(value: string): string {
  return value.replace(/[\\`*_{}[\]()#+.!|>]/g, '\\$&');
}

export async function compareGitRefs(
  rootPath: string,
  repositoryId: StableId,
  baselineRef: string,
  currentRef: string,
) {
  const [baselineCommit, currentCommit] = await Promise.all([
    resolveCommit(rootPath, baselineRef),
    resolveCommit(rootPath, currentRef),
  ]);
  if (baselineCommit === currentCommit) {
    throw new TypeError('Git comparison refs must resolve to different commits.');
  }
  const baselineGraph = await graphForCommit(rootPath, repositoryId, baselineCommit);
  const currentGraph = await graphForCommit(rootPath, repositoryId, currentCommit);
  const baselineComponents = new Map(
    baselineGraph.components.map((component) => [component.id, component]),
  );
  const currentComponents = new Map(
    currentGraph.components.map((component) => [component.id, component]),
  );
  const addedComponents = [...currentComponents.values()]
    .filter((component) => !baselineComponents.has(component.id))
    .map(({ id, name, kind }) => ({ id, name, kind }));
  const removedComponents = [...baselineComponents.values()]
    .filter((component) => !currentComponents.has(component.id))
    .map(({ id, name, kind }) => ({ id, name, kind }));
  const modifiedComponents = [...currentComponents.values()]
    .filter((component) => {
      const baseline = baselineComponents.get(component.id);
      return baseline !== undefined && componentIdentity(baseline) !== componentIdentity(component);
    })
    .map(({ id, name, kind }) => ({ id, name, kind }));

  const baselineRelationships = new Map(
    baselineGraph.relationships.map((relationship) => [
      relationship.id,
      relationshipIdentity(relationship),
    ]),
  );
  const currentRelationships = new Map(
    currentGraph.relationships.map((relationship) => [
      relationship.id,
      relationshipIdentity(relationship),
    ]),
  );
  const addedDependencies = [...currentGraph.relationships]
    .filter((relationship) => !baselineRelationships.has(relationship.id))
    .map(({ id, sourceComponentId, targetComponentId, kind }) => ({
      id,
      sourceComponentId,
      targetComponentId,
      kind,
    }));
  const removedDependencies = [...baselineGraph.relationships]
    .filter((relationship) => !currentRelationships.has(relationship.id))
    .map(({ id, sourceComponentId, targetComponentId, kind }) => ({
      id,
      sourceComponentId,
      targetComponentId,
      kind,
    }));

  const potentialRegressions = [
    ...removedComponents.map((component) => ({
      kind: 'component-removed',
      subjectId: component.id,
      summary: `Review removal of component "${component.name}".`,
    })),
    ...removedDependencies.map((dependency) => ({
      kind: 'dependency-removed',
      subjectId: dependency.id,
      summary: 'Review removal of an architecture dependency.',
    })),
  ];
  const result = {
    baseline: { ref: baselineRef, commit: baselineCommit, graphId: baselineGraph.id },
    current: { ref: currentRef, commit: currentCommit, graphId: currentGraph.id },
    components: {
      added: addedComponents,
      removed: removedComponents,
      modified: modifiedComponents,
    },
    dependencies: { added: addedDependencies, removed: removedDependencies },
    potentialRegressions,
  };
  const componentLines = (items: typeof addedComponents) =>
    items.length === 0
      ? '- None'
      : items
          .map(
            (component) =>
              `- ${markdownInline(component.name)} (${markdownInline(component.kind)}) — \`${component.id}\``,
          )
          .join('\n');
  const dependencyLines = (items: typeof addedDependencies) =>
    items.length === 0
      ? '- None'
      : items
          .map(
            (dependency) =>
              `- ${markdownInline(dependency.kind)} — \`${dependency.sourceComponentId}\` → \`${dependency.targetComponentId}\``,
          )
          .join('\n');
  return {
    ...result,
    reportMarkdown: [
      '# Architecture change report',
      '',
      `- Baseline: \`${baselineRef}\` (\`${baselineCommit}\`)`,
      `- Current: \`${currentRef}\` (\`${currentCommit}\`)`,
      '',
      '## Components added',
      '',
      componentLines(addedComponents),
      '',
      '## Components removed',
      '',
      componentLines(removedComponents),
      '',
      '## Components modified',
      '',
      componentLines(modifiedComponents),
      '',
      '## Dependencies added',
      '',
      dependencyLines(addedDependencies),
      '',
      '## Dependencies removed',
      '',
      dependencyLines(removedDependencies),
      '',
      '## Potential regressions for review',
      '',
      potentialRegressions.length === 0
        ? '- None detected by the change rules.'
        : potentialRegressions
            .map(
              (item) =>
                `- ${markdownInline(item.summary)} Evidence and design intent require review.`,
            )
            .join('\n'),
      '',
    ].join('\n'),
  };
}
