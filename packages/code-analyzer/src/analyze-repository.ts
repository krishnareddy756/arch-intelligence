import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  CodeSymbolSchema,
  EvidenceSchema,
  SourceFileSchema,
  SourceRangeSchema,
  type CodeSymbol,
  type Evidence,
  type StableId,
} from '@arch-intelligence/contracts';
import { createEvidenceId, createSourceFileId, createStableId } from '@arch-intelligence/core';
import { discoverRepositoryFiles, type FileCandidate } from './file-discovery.js';
import { createDefaultLanguageAdapters } from './languages/index.js';
import type {
  AnalysisDiagnostic,
  AnalysisLogEvent,
  AnalysisMetrics,
  AnalysisResult,
  AnalyzeRepositoryOptions,
  CachedFileAnalysis,
  CodeDependency,
  CodeExport,
  LanguageAdapter,
  ParsedExport,
  ParsedImport,
} from './types.js';

export const ANALYZER_VERSION = '0.1.0';
const EXTRACTOR_ID = `code-analyzer/tree-sitter-wasms@0.1.13/${ANALYZER_VERSION}`;
const DEFAULT_MAX_FILE_SIZE = 2 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_SIZE = 250 * 1024 * 1024;

interface ReadFileResult {
  content: string;
  bytes: Buffer;
  bytesRead: number;
}

interface FileAnalysis extends CachedFileAnalysis {
  path: string;
  languageId: string;
}

function isWithinRoot(rootPath: string, candidatePath: string): boolean {
  const relativePath = path.relative(rootPath, candidatePath);
  return (
    relativePath === '' ||
    (!relativePath.startsWith(`..${path.sep}`) &&
      relativePath !== '..' &&
      !path.isAbsolute(relativePath))
  );
}

function validateLimits(options: AnalyzeRepositoryOptions): {
  maxFileSizeBytes: number;
  maxTotalBytes: number;
  parseTimeoutMs: number;
} {
  const maxFileSizeBytes = options.maxFileSizeBytes ?? DEFAULT_MAX_FILE_SIZE;
  const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_SIZE;
  const parseTimeoutMs = options.parseTimeoutMs ?? 500;
  if (
    !Number.isSafeInteger(maxFileSizeBytes) ||
    maxFileSizeBytes < 1 ||
    maxFileSizeBytes > 100_000_000
  ) {
    throw new TypeError('maxFileSizeBytes must be an integer between 1 and 100000000.');
  }
  if (!Number.isSafeInteger(maxTotalBytes) || maxTotalBytes < 1 || maxTotalBytes > 2_000_000_000) {
    throw new TypeError('maxTotalBytes must be an integer between 1 and 2000000000.');
  }
  if (!Number.isSafeInteger(parseTimeoutMs) || parseTimeoutMs < 1 || parseTimeoutMs > 30_000) {
    throw new TypeError('parseTimeoutMs must be an integer between 1 and 30000.');
  }
  return { maxFileSizeBytes, maxTotalBytes, parseTimeoutMs };
}

function log(
  logger: AnalyzeRepositoryOptions['logger'],
  level: AnalysisLogEvent['level'],
  event: string,
  fields: AnalysisLogEvent['fields'] = {},
): void {
  logger?.log({ level, event, fields });
}

function getSystemErrorCode(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

function emitDiagnostic(
  diagnostics: AnalysisDiagnostic[],
  logger: AnalyzeRepositoryOptions['logger'],
  diagnostic: AnalysisDiagnostic,
): void {
  diagnostics.push(diagnostic);
  log(logger, diagnostic.severity === 'error' ? 'error' : 'warn', 'analysis.diagnostic', {
    code: diagnostic.code,
    ...(diagnostic.path === undefined ? {} : { path: diagnostic.path }),
  });
}

function makeRangeKey(range: {
  start: { line: number; column: number };
  end: { line: number; column: number };
}): string {
  return `${range.start.line}:${range.start.column}-${range.end.line}:${range.end.column}`;
}

function createEvidence(
  sourceFileId: StableId,
  range: CachedFileAnalysis['symbols'][number]['range'] | undefined,
  contentDigest: string,
  capturedAt: string,
  discriminator: string,
): Evidence {
  const locatorKey =
    range === undefined
      ? `${sourceFileId}:file`
      : `${sourceFileId}:${discriminator}:${makeRangeKey(range)}`;
  const id = createEvidenceId(locatorKey, EXTRACTOR_ID, contentDigest);
  return EvidenceSchema.parse({
    id,
    locator:
      range === undefined
        ? { kind: 'source-file', sourceFileId }
        : { kind: 'source-range', sourceFileId, range },
    extractorId: EXTRACTOR_ID,
    capturedAt,
    contentDigest,
    extensions: {},
  });
}

function createFileRecords(
  repositoryId: StableId,
  candidate: FileCandidate,
  languageId: string,
  bytes: Buffer,
  contentDigest: string,
  parsed: Awaited<ReturnType<LanguageAdapter['parse']>>,
  capturedAt: string,
): CachedFileAnalysis {
  const sourceFileId = createSourceFileId(repositoryId, candidate.path);
  const sourceFile = SourceFileSchema.parse({
    id: sourceFileId,
    repositoryId,
    path: candidate.path,
    languageId,
    sizeBytes: bytes.length,
    contentDigest,
  });
  const fileEvidence = createEvidence(sourceFileId, undefined, contentDigest, capturedAt, 'file');
  const evidence = [fileEvidence];
  const symbols: CodeSymbol[] = parsed.symbols.map((draft) => {
    const symbolEvidence = createEvidence(
      sourceFileId,
      draft.range,
      contentDigest,
      capturedAt,
      'symbol',
    );
    evidence.push(symbolEvidence);
    const id = createStableId('code-symbol', [
      sourceFileId,
      languageId,
      draft.qualifiedName,
      draft.kind,
      makeRangeKey(draft.range),
    ]);
    return CodeSymbolSchema.parse({
      id,
      repositoryId,
      sourceFileId,
      languageId,
      kind: draft.kind,
      name: draft.name,
      qualifiedName: draft.qualifiedName,
      range: draft.range,
      provenance: {
        kind: 'observed',
        evidenceIds: [symbolEvidence.id],
        method: `tree-sitter/${languageId}`,
      },
      extensions: {
        'arch-intelligence:code-analysis': {
          isExported: draft.exportedName !== undefined,
          ...(draft.exportedName === undefined ? {} : { exportedName: draft.exportedName }),
        },
      },
    });
  });

  const imports = parsed.imports.map((item, index) => {
    evidence.push(
      createEvidence(sourceFileId, item.range, contentDigest, capturedAt, `import-${index}`),
    );
    return item;
  });
  const exports = parsed.exports.map((item, index) => {
    evidence.push(
      createEvidence(sourceFileId, item.range, contentDigest, capturedAt, `export-${index}`),
    );
    return item;
  });

  return { contentDigest, sourceFile, symbols, evidence, imports, exports };
}

function sameFileIdentity(
  before: Awaited<ReturnType<typeof lstat>>,
  opened: Awaited<ReturnType<Awaited<ReturnType<typeof open>>['stat']>>,
): boolean {
  return (
    before.dev === opened.dev &&
    before.ino === opened.ino &&
    before.size === opened.size &&
    before.mtimeMs === opened.mtimeMs &&
    before.ctimeMs === opened.ctimeMs
  );
}

async function readFileWithinRoot(
  rootPath: string,
  candidate: FileCandidate,
  maxFileSizeBytes: number,
  remainingTotalBytes: number,
): Promise<ReadFileResult> {
  if (candidate.sizeBytes > maxFileSizeBytes) {
    throw new FileReadIssue('FILE_SIZE_LIMIT');
  }
  if (candidate.sizeBytes > remainingTotalBytes) {
    throw new FileReadIssue('TOTAL_SIZE_LIMIT');
  }

  const pathStats = await lstat(candidate.absolutePath);
  if (!pathStats.isFile() || pathStats.isSymbolicLink()) {
    throw new FileReadIssue('FILE_CHANGED_DURING_SCAN');
  }

  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW);
  const fileHandle = await open(candidate.absolutePath, flags);
  try {
    const openedStats = await fileHandle.stat();
    if (!openedStats.isFile() || !sameFileIdentity(pathStats, openedStats)) {
      throw new FileReadIssue('FILE_CHANGED_DURING_SCAN');
    }

    const canonicalFile = await realpath(candidate.absolutePath);
    if (!isWithinRoot(rootPath, canonicalFile)) {
      throw new FileReadIssue('PATH_OUTSIDE_ROOT');
    }

    const readLimit = Math.min(maxFileSizeBytes, remainingTotalBytes);
    const buffer = Buffer.alloc(readLimit + 1);
    let bytesRead = 0;
    while (bytesRead < buffer.length) {
      const readResult = await fileHandle.read(buffer, bytesRead, buffer.length - bytesRead, null);
      if (readResult.bytesRead === 0) {
        break;
      }
      bytesRead += readResult.bytesRead;
    }
    const afterReadStats = await fileHandle.stat();
    if (!sameFileIdentity(openedStats, afterReadStats)) {
      throw new FileReadIssue('FILE_CHANGED_DURING_SCAN', bytesRead);
    }
    if (bytesRead > readLimit) {
      throw new FileReadIssue(
        candidate.sizeBytes > remainingTotalBytes ? 'TOTAL_SIZE_LIMIT' : 'FILE_SIZE_LIMIT',
        bytesRead,
      );
    }

    const bytes = buffer.subarray(0, bytesRead);
    if (bytes.includes(0)) {
      throw new FileReadIssue('BINARY_FILE_SKIPPED', bytesRead);
    }
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new FileReadIssue('INVALID_UTF8', bytesRead);
    }
    return { content, bytes, bytesRead };
  } finally {
    await fileHandle.close();
  }
}

class FileReadIssue extends Error {
  constructor(
    readonly code: string,
    readonly bytesRead = 0,
  ) {
    super(code);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isParsedImport(value: unknown): value is ParsedImport {
  if (
    !isRecord(value) ||
    typeof value.specifier !== 'string' ||
    !Array.isArray(value.importedSymbols)
  ) {
    return false;
  }
  if (!['import', 'type-import', 're-export', 'static-import'].includes(String(value.kind))) {
    return false;
  }
  return (
    SourceRangeSchema.safeParse(value.range).success &&
    value.importedSymbols.every(
      (item) =>
        isRecord(item) &&
        typeof item.importedName === 'string' &&
        typeof item.localName === 'string' &&
        (item.usedInQualifiedNames === undefined ||
          (Array.isArray(item.usedInQualifiedNames) &&
            item.usedInQualifiedNames.every((name) => typeof name === 'string'))),
    )
  );
}

function isParsedExport(value: unknown): value is ParsedExport {
  return (
    isRecord(value) &&
    typeof value.exportedName === 'string' &&
    typeof value.originalName === 'string' &&
    SourceRangeSchema.safeParse(value.range).success
  );
}

function validateCachedFile(
  value: unknown,
  relativePath: string,
  repositoryId: StableId,
  languageId: string,
  contentDigest: string,
): CachedFileAnalysis | undefined {
  if (
    !isRecord(value) ||
    value.contentDigest !== contentDigest ||
    !Array.isArray(value.symbols) ||
    !Array.isArray(value.evidence) ||
    !Array.isArray(value.imports) ||
    !Array.isArray(value.exports)
  ) {
    return undefined;
  }
  const sourceFileResult = SourceFileSchema.safeParse(value.sourceFile);
  if (
    !sourceFileResult.success ||
    sourceFileResult.data.repositoryId !== repositoryId ||
    sourceFileResult.data.path !== relativePath ||
    sourceFileResult.data.languageId !== languageId ||
    sourceFileResult.data.contentDigest !== contentDigest
  ) {
    return undefined;
  }

  const symbols: CodeSymbol[] = [];
  for (const candidate of value.symbols) {
    const result = CodeSymbolSchema.safeParse(candidate);
    if (
      !result.success ||
      result.data.repositoryId !== repositoryId ||
      result.data.sourceFileId !== sourceFileResult.data.id ||
      result.data.languageId !== languageId
    ) {
      return undefined;
    }
    symbols.push(result.data);
  }

  const evidence: Evidence[] = [];
  for (const candidate of value.evidence) {
    const result = EvidenceSchema.safeParse(candidate);
    if (
      !result.success ||
      (result.data.locator.kind === 'source-file' &&
        result.data.locator.sourceFileId !== sourceFileResult.data.id) ||
      (result.data.locator.kind === 'source-range' &&
        result.data.locator.sourceFileId !== sourceFileResult.data.id)
    ) {
      return undefined;
    }
    evidence.push(result.data);
  }

  const evidenceIds = new Set(evidence.map((item) => item.id));
  if (
    symbols.some((symbol) => symbol.provenance.evidenceIds.some((id) => !evidenceIds.has(id))) ||
    !value.imports.every(isParsedImport) ||
    !value.exports.every(isParsedExport)
  ) {
    return undefined;
  }

  return {
    contentDigest,
    sourceFile: sourceFileResult.data,
    symbols,
    evidence,
    imports: value.imports,
    exports: value.exports,
  };
}

function getLanguageId(
  candidatePath: string,
  adapters: readonly LanguageAdapter[],
): string | undefined {
  const extension = path.posix.extname(candidatePath).toLowerCase();
  return adapters.find((adapter) =>
    adapter.extensions.some((supportedExtension) => supportedExtension.toLowerCase() === extension),
  )?.languageId;
}

function extensionCandidates(base: string, extensions: readonly string[]): string[] {
  const hasExtension = extensions.some((extension) => base.toLowerCase().endsWith(extension));
  return hasExtension
    ? [base]
    : [
        ...extensions.map((extension) => `${base}${extension}`),
        ...extensions.map((extension) => `${base}/index${extension}`),
        ...extensions.map((extension) => `${base}/__init__${extension}`),
      ];
}

function resolveTargetPath(
  sourcePath: string,
  specifier: string,
  languageId: string,
  knownPaths: ReadonlyMap<string, FileAnalysis>,
  importedName?: string,
): FileAnalysis | undefined {
  const extensions =
    languageId === 'java'
      ? ['.java']
      : languageId === 'python'
        ? ['.py', '.pyi']
        : ['.ts', '.tsx', '.mts', '.cts'];
  const basePaths: string[] = [];
  const resolvedSpecifier =
    languageId === 'typescript'
      ? specifier.replace(/\.jsx?$/i, (extension) =>
          extension.toLowerCase() === '.jsx' ? '.tsx' : '.ts',
        )
      : specifier;

  if (languageId === 'typescript' && resolvedSpecifier.startsWith('.')) {
    const joined = path.posix.normalize(
      path.posix.join(path.posix.dirname(sourcePath), resolvedSpecifier),
    );
    if (joined !== '..' && !joined.startsWith('../') && !joined.startsWith('/')) {
      basePaths.push(joined);
    }
  } else if (languageId === 'python') {
    const dotPrefix = resolvedSpecifier.match(/^\.+/)?.[0] ?? '';
    const moduleName = resolvedSpecifier.slice(dotPrefix.length).replace(/\./g, '/');
    let parent = path.posix.dirname(sourcePath);
    for (let count = 1; count < dotPrefix.length; count += 1) {
      parent = path.posix.dirname(parent);
    }
    if (moduleName.length === 0 && importedName !== undefined && importedName !== '*') {
      basePaths.push(path.posix.join(parent, importedName.replace(/\./g, '/')));
      basePaths.push(parent);
    } else {
      basePaths.push(path.posix.join(parent, moduleName));
    }
  } else if (languageId === 'java') {
    const importPath = resolvedSpecifier.replace(/\./g, '/');
    basePaths.push(importPath);
    if (importPath.includes('/')) {
      basePaths.push(importPath.slice(0, importPath.lastIndexOf('/')));
    }
  } else if (resolvedSpecifier.startsWith('.')) {
    const joined = path.posix.normalize(
      path.posix.join(path.posix.dirname(sourcePath), resolvedSpecifier),
    );
    if (joined !== '..' && !joined.startsWith('../') && !joined.startsWith('/')) {
      basePaths.push(joined);
    }
  }

  for (const basePath of basePaths) {
    for (const candidate of extensionCandidates(basePath, extensions)) {
      const exact = knownPaths.get(candidate);
      if (exact !== undefined) {
        return exact;
      }
      const suffixMatches = [...knownPaths.entries()]
        .filter(([knownPath]) => knownPath.endsWith(`/${candidate}`))
        .map(([, analysis]) => analysis);
      if (suffixMatches.length === 1) {
        return suffixMatches[0];
      }
    }
  }
  return undefined;
}

function exportedFlag(symbol: CodeSymbol): string | undefined {
  const extension = symbol.extensions['arch-intelligence:code-analysis'];
  if (!isRecord(extension) || typeof extension.exportedName !== 'string') {
    return undefined;
  }
  return extension.exportedName;
}

function createExports(files: readonly FileAnalysis[]): CodeExport[] {
  const records: CodeExport[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const directExports: ParsedExport[] = file.symbols.flatMap((symbol) => {
      const name = exportedFlag(symbol);
      return name === undefined
        ? []
        : [
            {
              exportedName: name,
              originalName: symbol.name,
              range: symbol.range,
            },
          ];
    });
    for (const item of [...file.exports, ...directExports]) {
      const key = `${file.sourceFile.id}\0${item.exportedName}\0${item.originalName}\0${makeRangeKey(item.range)}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const symbol =
        file.symbols.find(
          (candidate) =>
            candidate.range.start.line === item.range.start.line &&
            candidate.range.start.column === item.range.start.column &&
            candidate.range.end.line === item.range.end.line &&
            candidate.range.end.column === item.range.end.column,
        ) ??
        file.symbols.find(
          (candidate) =>
            candidate.name === item.originalName ||
            candidate.qualifiedName.endsWith(`.${item.originalName}`),
        );
      const evidence = file.evidence.find(
        (candidate) =>
          candidate.locator.kind === 'source-range' &&
          candidate.locator.range.start.line === item.range.start.line &&
          candidate.locator.range.start.column === item.range.start.column,
      );
      if (evidence === undefined) {
        continue;
      }
      records.push({
        sourceFileId: file.sourceFile.id,
        ...(symbol === undefined ? {} : { symbolId: symbol.id }),
        evidenceId: evidence.id,
        exportedName: item.exportedName,
        originalName: item.originalName,
        range: item.range,
      });
    }
  }
  return records;
}

function createDependencies(
  files: readonly FileAnalysis[],
  exports: readonly CodeExport[],
): CodeDependency[] {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const symbolsByQualifiedName = new Map(
    files.flatMap((file) => file.symbols.map((symbol) => [symbol.qualifiedName, symbol] as const)),
  );
  const exportedSymbols = new Map<string, CodeExport[]>();
  for (const item of exports) {
    const key = `${item.sourceFileId}\0${item.exportedName}`;
    exportedSymbols.set(key, [...(exportedSymbols.get(key) ?? []), item]);
  }

  const dependencies: CodeDependency[] = [];
  for (const file of files) {
    for (const item of file.imports) {
      const target = resolveTargetPath(file.path, item.specifier, file.languageId, byPath);
      const evidence = file.evidence.find(
        (candidate) =>
          candidate.locator.kind === 'source-range' &&
          candidate.locator.range.start.line === item.range.start.line &&
          candidate.locator.range.start.column === item.range.start.column &&
          candidate.locator.range.end.line === item.range.end.line &&
          candidate.locator.range.end.column === item.range.end.column,
      );
      if (evidence === undefined) {
        continue;
      }
      const dependency: CodeDependency = {
        level: 'file',
        sourceFileId: file.sourceFile.id,
        ...(target === undefined ? {} : { targetSourceFileId: target.sourceFile.id }),
        evidenceId: evidence.id,
        specifier: item.specifier,
        kind: item.kind,
        range: item.range,
      };
      dependencies.push(dependency);

      for (const imported of item.importedSymbols) {
        const symbolTarget =
          target ??
          resolveTargetPath(
            file.path,
            item.specifier,
            file.languageId,
            byPath,
            imported.importedName,
          );
        const targetExport =
          symbolTarget === undefined
            ? undefined
            : (exportedSymbols.get(`${symbolTarget.sourceFile.id}\0${imported.importedName}`) ??
                [])[0];
        const usedIn =
          imported.usedInQualifiedNames?.map((qualifiedName) =>
            symbolsByQualifiedName.get(qualifiedName),
          ) ?? [];
        const sourceSymbols = usedIn.length === 0 ? [undefined] : usedIn;
        for (const sourceSymbol of sourceSymbols) {
          dependencies.push({
            ...dependency,
            level: 'symbol',
            ...(symbolTarget === undefined ||
            symbolTarget.sourceFile.id === dependency.targetSourceFileId
              ? {}
              : { targetSourceFileId: symbolTarget.sourceFile.id }),
            ...(sourceSymbol === undefined ? {} : { sourceSymbolId: sourceSymbol.id }),
            ...(targetExport?.symbolId === undefined
              ? {}
              : { targetSymbolId: targetExport.symbolId }),
            importedName: imported.importedName,
          });
        }
      }
    }
  }
  return dependencies;
}

function diagnosticOrder(left: AnalysisDiagnostic, right: AnalysisDiagnostic): number {
  const leftKey = `${left.path ?? ''}\0${left.code}\0${left.message}`;
  const rightKey = `${right.path ?? ''}\0${right.code}\0${right.message}`;
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

export async function analyzeRepository(
  rootPath: string,
  options: AnalyzeRepositoryOptions,
): Promise<AnalysisResult> {
  const startedAt = performance.now();
  const limits = validateLimits(options);
  const capturedAt = new Date().toISOString();
  const adapters: LanguageAdapter[] = [
    ...(options.languageAdapters ?? createDefaultLanguageAdapters()),
  ];
  if (adapters.length === 0) {
    throw new TypeError('At least one language adapter must be configured.');
  }
  const claimedExtensions = new Set<string>();
  const claimedLanguageIds = new Set<string>();
  for (const adapter of adapters) {
    if (
      !/^[a-z0-9][a-z0-9.+-]{0,63}$/.test(adapter.languageId) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$/.test(adapter.version) ||
      adapter.extensions.length === 0 ||
      adapter.extensions.some((extension) => !/^\.[a-z0-9]+$/i.test(extension))
    ) {
      throw new TypeError('Language adapters require a valid language id and file extensions.');
    }
    if (claimedLanguageIds.has(adapter.languageId)) {
      throw new TypeError(`Duplicate language adapter id: ${adapter.languageId}`);
    }
    claimedLanguageIds.add(adapter.languageId);
    for (const extension of adapter.extensions) {
      const normalizedExtension = extension.toLowerCase();
      if (claimedExtensions.has(normalizedExtension)) {
        throw new TypeError(`Duplicate language adapter extension: ${normalizedExtension}`);
      }
      claimedExtensions.add(normalizedExtension);
    }
  }
  const analyzerCacheVersion = [
    ANALYZER_VERSION,
    ...adapters
      .map(
        (adapter) =>
          `${adapter.languageId}@${adapter.version}[${[...adapter.extensions].sort().join(',')}]`,
      )
      .sort(),
  ].join('|');
  const diagnostics: AnalysisDiagnostic[] = [];
  const files: FileAnalysis[] = [];
  const cacheFiles: Record<string, CachedFileAnalysis> = {};
  const metrics: AnalysisMetrics = {
    filesDiscovered: 0,
    filesAnalyzed: 0,
    filesReused: 0,
    filesUnsupported: 0,
    pathsSkipped: 0,
    filesFailed: 0,
    symbolsDiscovered: 0,
    dependenciesDiscovered: 0,
    exportsDiscovered: 0,
    bytesRead: 0,
    elapsedMs: 0,
  };

  log(options.logger, 'info', 'analysis.started', { repositoryId: options.repositoryId });
  try {
    const discovery = await discoverRepositoryFiles(
      rootPath,
      options,
      adapters.flatMap((adapter) => adapter.extensions),
    );
    for (const diagnostic of discovery.diagnostics) {
      emitDiagnostic(diagnostics, options.logger, diagnostic);
    }
    metrics.filesDiscovered = discovery.files.length + discovery.filesUnsupported;
    metrics.filesUnsupported = discovery.filesUnsupported;
    metrics.pathsSkipped = discovery.pathsSkipped;

    const previousCache = options.previousCache;
    const cachedFiles = isRecord(previousCache?.files) ? previousCache.files : {};
    const compatibleCache =
      previousCache?.schemaVersion === 1 &&
      previousCache.analyzerVersion === analyzerCacheVersion &&
      isRecord(previousCache.files);
    if (previousCache !== undefined && !compatibleCache) {
      emitDiagnostic(diagnostics, options.logger, {
        code: 'CACHE_VERSION_MISMATCH',
        severity: 'info',
        message: 'The previous analysis cache uses an incompatible schema or analyzer version.',
      });
    }

    for (const candidate of discovery.files) {
      if (options.signal?.aborted) {
        throw new Error('Repository analysis was cancelled.');
      }

      const languageId = getLanguageId(candidate.path, adapters);
      const adapter = adapters.find((item) => item.languageId === languageId);
      if (languageId === undefined || adapter === undefined) {
        continue;
      }

      let readResult: ReadFileResult;
      try {
        readResult = await readFileWithinRoot(
          discovery.rootPath,
          candidate,
          limits.maxFileSizeBytes,
          limits.maxTotalBytes - metrics.bytesRead,
        );
        metrics.bytesRead += readResult.bytesRead;
      } catch (error) {
        if (error instanceof FileReadIssue) {
          metrics.bytesRead += error.bytesRead;
          if (error.code === 'PATH_OUTSIDE_ROOT') {
            emitDiagnostic(diagnostics, options.logger, {
              code: error.code,
              severity: 'error',
              message: 'The file resolved outside the authorized repository root and was not read.',
              path: candidate.path,
            });
            metrics.filesFailed += 1;
          } else {
            emitDiagnostic(diagnostics, options.logger, {
              code: error.code,
              severity: 'warning',
              message: `The file was skipped (${error.code.toLowerCase().replace(/_/g, ' ')}).`,
              path: candidate.path,
            });
            metrics.pathsSkipped += 1;
          }
          continue;
        }
        const errorCode = getSystemErrorCode(error);
        if (errorCode === undefined) {
          throw error;
        }
        log(options.logger, 'error', 'analysis.file.read_failed', {
          path: candidate.path,
          errorCode,
        });
        emitDiagnostic(diagnostics, options.logger, {
          code: 'FILE_READ_FAILED',
          severity: 'warning',
          message: 'The file could not be read and was skipped.',
          path: candidate.path,
        });
        metrics.filesFailed += 1;
        continue;
      }

      const contentDigest = createHash('sha256').update(readResult.bytes).digest('hex');
      const cachedCandidate = compatibleCache ? cachedFiles[candidate.path] : undefined;
      const cachedAnalysis =
        cachedCandidate === undefined
          ? undefined
          : validateCachedFile(
              cachedCandidate,
              candidate.path,
              options.repositoryId,
              languageId,
              contentDigest,
            );
      let fileAnalysis: FileAnalysis | undefined =
        cachedAnalysis === undefined
          ? undefined
          : { ...cachedAnalysis, path: candidate.path, languageId };
      if (cachedCandidate !== undefined && cachedAnalysis === undefined) {
        emitDiagnostic(diagnostics, options.logger, {
          code: 'CACHE_ENTRY_INVALID',
          severity: 'warning',
          message: 'A cached file record was invalid and has been re-analyzed.',
          path: candidate.path,
        });
      }

      if (fileAnalysis === undefined) {
        let parsed: Awaited<ReturnType<LanguageAdapter['parse']>>;
        try {
          parsed = await adapter.parse(readResult.content, candidate.path, limits.parseTimeoutMs);
        } catch (error) {
          log(options.logger, 'error', 'analysis.parser.failed', {
            path: candidate.path,
            errorName:
              error instanceof Error && /^[A-Z][a-zA-Z0-9]{0,63}$/.test(error.name)
                ? error.name
                : 'Error',
          });
          emitDiagnostic(diagnostics, options.logger, {
            code: 'PARSER_FAILED',
            severity: 'error',
            message:
              'The language parser failed; the source was not executed and no records were emitted for it.',
            path: candidate.path,
          });
          metrics.filesFailed += 1;
          continue;
        }
        for (const diagnostic of parsed.diagnostics) {
          emitDiagnostic(diagnostics, options.logger, diagnostic);
        }
        const records = createFileRecords(
          options.repositoryId,
          candidate,
          languageId,
          readResult.bytes,
          contentDigest,
          parsed,
          capturedAt,
        );
        fileAnalysis = {
          ...records,
          path: candidate.path,
          languageId,
        };
        log(options.logger, 'info', 'analysis.file.parsed', {
          path: candidate.path,
          languageId,
          symbolCount: records.symbols.length,
        });
      } else {
        metrics.filesReused += 1;
        log(options.logger, 'info', 'analysis.file.reused', { path: candidate.path, languageId });
      }

      files.push(fileAnalysis);
      cacheFiles[candidate.path] = {
        contentDigest: fileAnalysis.contentDigest,
        sourceFile: fileAnalysis.sourceFile,
        symbols: fileAnalysis.symbols,
        evidence: fileAnalysis.evidence,
        imports: fileAnalysis.imports,
        exports: fileAnalysis.exports,
      };
      metrics.filesAnalyzed += 1;
      metrics.symbolsDiscovered += fileAnalysis.symbols.length;
    }
  } finally {
    for (const adapter of adapters) {
      adapter.dispose?.();
    }
  }

  files.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  const exports = createExports(files);
  const dependencies = createDependencies(files, exports);
  metrics.exportsDiscovered = exports.length;
  metrics.dependenciesDiscovered = dependencies.length;
  metrics.elapsedMs = Math.max(0, performance.now() - startedAt);
  diagnostics.sort(diagnosticOrder);

  log(options.logger, 'info', 'analysis.completed', {
    repositoryId: options.repositoryId,
    filesAnalyzed: metrics.filesAnalyzed,
    filesReused: metrics.filesReused,
    filesFailed: metrics.filesFailed,
    symbolsDiscovered: metrics.symbolsDiscovered,
    dependenciesDiscovered: metrics.dependenciesDiscovered,
    elapsedMs: Number(metrics.elapsedMs.toFixed(2)),
  });

  return {
    repositoryId: options.repositoryId,
    sourceFiles: files.map((item) => item.sourceFile),
    symbols: files.flatMap((item) => item.symbols),
    evidence: files
      .flatMap((item) => item.evidence)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    dependencies,
    exports,
    diagnostics,
    metrics,
    cache: {
      schemaVersion: 1,
      analyzerVersion: analyzerCacheVersion,
      files: cacheFiles,
    },
  };
}
