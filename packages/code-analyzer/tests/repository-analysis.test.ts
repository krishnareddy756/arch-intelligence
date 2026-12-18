import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createRepositoryId } from '@arch-intelligence/core';
import { analyzeRepository, type AnalysisLogEvent, type LanguageAdapter } from '../src/index.js';

const mixedFixture = fileURLToPath(new URL('./fixtures/repositories/mixed', import.meta.url));
const temporaryRoots: string[] = [];

async function createTemporaryRepository(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'arch-intelligence-analysis-'));
  temporaryRoots.push(root);
  return root;
}

afterEach(async () => {
  const roots = temporaryRoots.splice(0, temporaryRoots.length);
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

describe('repository analysis', () => {
  it('extracts language-neutral symbols, provenance, exports, and local dependencies', async () => {
    const repositoryId = createRepositoryId('fixture:mixed');
    const result = await analyzeRepository(mixedFixture, { repositoryId });

    expect(result.sourceFiles).toHaveLength(6);
    expect(new Set(result.sourceFiles.map((file) => file.languageId))).toEqual(
      new Set(['java', 'typescript', 'python']),
    );
    expect(result.symbols.map((symbol) => symbol.kind)).toEqual(
      expect.arrayContaining(['class', 'interface', 'function', 'method', 'type']),
    );
    expect(
      result.symbols.some(
        (symbol) => symbol.languageId === 'typescript' && symbol.name === 'makeNamedUser',
      ),
    ).toBe(true);
    expect(
      result.symbols.some(
        (symbol) =>
          symbol.languageId === 'python' && symbol.name === 'label' && symbol.kind === 'method',
      ),
    ).toBe(true);
    expect(result.symbols.every((symbol) => symbol.range.start.line > 0)).toBe(true);
    expect(
      result.symbols.every(
        (symbol) =>
          symbol.provenance.kind === 'observed' &&
          symbol.provenance.evidenceIds.every((id) =>
            result.evidence.some((item) => item.id === id),
          ),
      ),
    ).toBe(true);

    const user = result.symbols.find(
      (symbol) => symbol.languageId === 'typescript' && symbol.name === 'User',
    );
    const pythonUser = result.symbols.find(
      (symbol) => symbol.languageId === 'python' && symbol.name === 'User',
    );
    const javaUser = result.symbols.find(
      (symbol) => symbol.languageId === 'java' && symbol.name === 'User',
    );
    expect(user).toBeDefined();
    expect(pythonUser).toBeDefined();
    expect(javaUser).toBeDefined();
    expect(result.dependencies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: 'file',
          specifier: './user.js',
          targetSourceFileId: user?.sourceFileId,
        }),
        expect.objectContaining({
          level: 'symbol',
          importedName: 'User',
          targetSymbolId: user?.id,
          sourceSymbolId: expect.any(String),
        }),
        expect.objectContaining({
          level: 'file',
          specifier: 'demo.model.User',
          targetSourceFileId: javaUser?.sourceFileId,
        }),
        expect.objectContaining({
          level: 'file',
          specifier: '.models',
          targetSourceFileId: pythonUser?.sourceFileId,
        }),
        expect.objectContaining({
          level: 'symbol',
          importedName: 'User',
          targetSymbolId: javaUser?.id,
          sourceSymbolId: expect.any(String),
        }),
        expect.objectContaining({
          level: 'symbol',
          importedName: 'User',
          targetSymbolId: pythonUser?.id,
          sourceSymbolId: expect.any(String),
        }),
      ]),
    );
    expect(result.exports.some((item) => item.exportedName === 'User')).toBe(true);
    expect(
      result.exports.some(
        (item) => item.sourceFileId === pythonUser?.sourceFileId && item.exportedName === 'User',
      ),
    ).toBe(true);
    expect(result.metrics.filesAnalyzed).toBe(6);
    expect(result.metrics.filesFailed).toBe(0);
  });

  it('reports malformed syntax and selected unsupported files without aborting', async () => {
    const root = await createTemporaryRepository();
    await writeFile(path.join(root, 'broken.ts'), 'export function incomplete(: string {');
    await writeFile(path.join(root, 'notes.md'), 'not source');

    const result = await analyzeRepository(root, {
      repositoryId: createRepositoryId('fixture:malformed'),
      include: ['**/*'],
    });

    expect(result.sourceFiles).toHaveLength(1);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'SYNTAX_ERROR', path: 'broken.ts' }),
        expect.objectContaining({ code: 'UNSUPPORTED_FILE_TYPE', path: 'notes.md' }),
      ]),
    );
  });

  it('honors mandatory secret and generated-directory exclusions and rejects traversal globs', async () => {
    const root = await createTemporaryRepository();
    await mkdir(path.join(root, 'node_modules'), { recursive: true });
    await mkdir(path.join(root, 'src', 'generated'), { recursive: true });
    await writeFile(path.join(root, 'src', 'main.ts'), 'export function main() {}');
    await writeFile(
      path.join(root, 'src', 'generated', 'output.ts'),
      'export function generated() {}',
    );
    await writeFile(path.join(root, 'node_modules', 'vendor.ts'), 'export function vendor() {}');
    await writeFile(path.join(root, 'secrets.ts'), 'export function secret() {}');
    await writeFile(path.join(root, '.env'), 'TOKEN=not-a-real-secret');

    const result = await analyzeRepository(root, {
      repositoryId: createRepositoryId('fixture:filters'),
      include: ['**/*'],
      exclude: ['src/generated/**'],
    });

    expect(result.sourceFiles.map((file) => file.path)).toEqual(['src/main.ts']);
    await expect(
      analyzeRepository(root, {
        repositoryId: createRepositoryId('fixture:traversal'),
        include: ['../outside/**/*.ts'],
      }),
    ).rejects.toThrow(/traversal/);
  });

  it('does not follow a directory junction or symbolic link outside the authorized root', async (context) => {
    const root = await createTemporaryRepository();
    const outside = await createTemporaryRepository();
    await writeFile(path.join(outside, 'outside.ts'), 'export function outside() {}');

    try {
      await symlink(outside, path.join(root, 'external'), 'junction');
    } catch {
      context.skip();
      return;
    }

    const result = await analyzeRepository(root, {
      repositoryId: createRepositoryId('fixture:symlink'),
    });
    expect(result.sourceFiles).toHaveLength(0);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'SYMLINK_SKIPPED' })]),
    );
  });

  it('reuses unchanged file hashes, reanalyzes modifications, and keeps IDs deterministic', async () => {
    const root = await createTemporaryRepository();
    await writeFile(path.join(root, 'first.ts'), 'export function first() {}');
    await writeFile(path.join(root, 'second.ts'), 'export class Second {}');
    const repositoryId = createRepositoryId('fixture:incremental');
    const first = await analyzeRepository(root, { repositoryId });
    const second = await analyzeRepository(root, {
      repositoryId,
      previousCache: first.cache,
    });
    const repeated = await analyzeRepository(root, { repositoryId });

    expect(second.metrics.filesReused).toBe(2);
    expect(second.symbols.map((symbol) => symbol.id)).toEqual(
      first.symbols.map((symbol) => symbol.id),
    );
    expect(repeated.symbols.map((symbol) => symbol.id)).toEqual(
      first.symbols.map((symbol) => symbol.id),
    );
    expect(second.diagnostics).not.toContainEqual(
      expect.objectContaining({ code: 'CACHE_ENTRY_INVALID' }),
    );

    await writeFile(path.join(root, 'first.ts'), 'export function changed() {}');
    await rm(path.join(root, 'second.ts'));
    const third = await analyzeRepository(root, {
      repositoryId,
      previousCache: second.cache,
    });
    expect(third.metrics.filesReused).toBe(0);
    expect(third.sourceFiles).toHaveLength(1);
    expect(third.symbols[0]?.name).toBe('changed');
    expect(third.symbols[0]?.id).not.toBe(first.symbols[0]?.id);
  });

  it('enforces per-file and total byte limits and skips non-UTF-8 source', async () => {
    const root = await createTemporaryRepository();
    await writeFile(path.join(root, 'too-large.ts'), 'export function tooLarge() {}');
    await writeFile(path.join(root, 'large.ts'), 'export function largerThanConfiguredLimit() {}');
    await writeFile(path.join(root, 'invalid.ts'), Buffer.from([0xff, 0xfe, 0xfd]));

    const result = await analyzeRepository(root, {
      repositoryId: createRepositoryId('fixture:size-limits'),
      maxFileSizeBytes: 32,
      maxTotalBytes: 24,
    });

    expect(result.sourceFiles).toHaveLength(0);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'FILE_SIZE_LIMIT', path: 'large.ts' }),
        expect.objectContaining({ code: 'TOTAL_SIZE_LIMIT', path: 'too-large.ts' }),
        expect.objectContaining({ code: 'INVALID_UTF8', path: 'invalid.ts' }),
      ]),
    );
  });

  it('supports additional caller-provided language adapters and emits structured events', async () => {
    const root = await createTemporaryRepository();
    await writeFile(path.join(root, 'sample.demo'), 'custom language source');
    const events: AnalysisLogEvent[] = [];
    const adapter: LanguageAdapter = {
      languageId: 'demo',
      version: '1.0.0',
      extensions: ['.demo'],
      async parse() {
        return {
          symbols: [
            {
              kind: 'function',
              name: 'custom',
              qualifiedName: 'sample.custom',
              range: {
                start: { line: 1, column: 0 },
                end: { line: 1, column: 6 },
              },
            },
          ],
          imports: [],
          exports: [],
          diagnostics: [],
        };
      },
    };

    const result = await analyzeRepository(root, {
      repositoryId: createRepositoryId('fixture:adapter'),
      languageAdapters: [adapter],
      logger: { log: (event) => events.push(event) },
    });

    expect(result.symbols[0]?.languageId).toBe('demo');
    expect(events.map((event) => event.event)).toContain('analysis.started');
    expect(events.map((event) => event.event)).toContain('analysis.completed');
  });
});
