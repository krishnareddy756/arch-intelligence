import { lstat, realpath, readdir } from 'node:fs/promises';
import path from 'node:path';
import picomatch from 'picomatch';
import { normalizeRepositoryPath } from '@arch-intelligence/core';
import type { AnalysisDiagnostic, AnalyzeRepositoryOptions } from './types.js';

const DEFAULT_EXCLUDES = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  'vendor',
  'dist',
  'build',
  'coverage',
  '.next',
  '.turbo',
  '.venv',
  'venv',
  '__pycache__',
  '.ssh',
  '.aws',
  '.azure',
]);

const SECRET_FILE_NAMES = new Set([
  '.npmrc',
  '.pypirc',
  'credentials',
  'credentials.json',
  'secret',
  'secrets',
  'id_rsa',
  'id_ed25519',
]);

export interface FileCandidate {
  path: string;
  absolutePath: string;
  sizeBytes: number;
}

export interface FileDiscoveryResult {
  rootPath: string;
  files: FileCandidate[];
  diagnostics: AnalysisDiagnostic[];
  pathsSkipped: number;
  filesUnsupported: number;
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

function isReservedPath(relativePath: string): boolean {
  const segments = relativePath.split('/');
  if (segments.some((segment) => DEFAULT_EXCLUDES.has(segment.toLowerCase()))) {
    return true;
  }

  const fileName = segments[segments.length - 1]?.toLowerCase() ?? '';
  const fileStem = fileName.replace(/\.[^.]+$/, '');
  return (
    fileName === '.env' ||
    fileName.startsWith('.env.') ||
    SECRET_FILE_NAMES.has(fileName) ||
    segments.some((segment) => /^(?:secret|secrets|credential|credentials)$/i.test(segment)) ||
    /(?:^|[-_.])(?:secret|secrets|credential|credentials)(?:$|[-_.])/.test(fileStem) ||
    /\.(?:pem|key|p12|pfx|keystore|jks)$/i.test(fileName)
  );
}

function compilePatterns(
  patterns: readonly string[],
  label: string,
): ((path: string) => boolean)[] {
  return patterns.map((pattern) => {
    if (
      pattern.trim().length === 0 ||
      pattern.includes('\0') ||
      pattern.includes('\\') ||
      pattern.startsWith('/') ||
      /^[a-z]:/i.test(pattern) ||
      pattern.split('/').some((segment) => segment === '..')
    ) {
      throw new TypeError(`${label} patterns must be repository-relative globs without traversal.`);
    }

    return picomatch(pattern, { dot: true });
  });
}

function matchesAny(
  matchers: readonly ((path: string) => boolean)[],
  relativePath: string,
): boolean {
  return matchers.some((matches) => matches(relativePath));
}

function isFileSystemError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && typeof error.code === 'string';
}

export async function discoverRepositoryFiles(
  rootPath: string,
  options: AnalyzeRepositoryOptions,
  supportedExtensions: readonly string[],
): Promise<FileDiscoveryResult> {
  const canonicalRoot = await realpath(rootPath);
  const rootStats = await lstat(canonicalRoot);
  if (!rootStats.isDirectory()) {
    throw new TypeError('The authorized repository root must be a directory.');
  }

  const defaultIncludes = supportedExtensions.map((extension) => `**/*${extension}`);
  const includePatterns = compilePatterns(options.include ?? defaultIncludes, 'Include');
  const excludePatterns = compilePatterns(options.exclude ?? [], 'Exclude');
  const extensionSet = new Set(supportedExtensions.map((extension) => extension.toLowerCase()));
  const files: FileCandidate[] = [];
  const diagnostics: AnalysisDiagnostic[] = [];
  const canonicalPaths = new Set<string>();
  let pathsSkipped = 0;
  let filesUnsupported = 0;
  let selectedFileCount = 0;
  let limitReported = false;
  let limitReached = false;
  const maxFiles = options.maxFiles ?? 20_000;
  const maxDirectories = options.maxDirectories ?? 100_000;

  if (!Number.isSafeInteger(maxFiles) || maxFiles < 1 || maxFiles > 1_000_000) {
    throw new TypeError('maxFiles must be an integer between 1 and 1000000.');
  }
  if (!Number.isSafeInteger(maxDirectories) || maxDirectories < 1 || maxDirectories > 1_000_000) {
    throw new TypeError('maxDirectories must be an integer between 1 and 1000000.');
  }

  const directories = [''];
  let directoryIndex = 0;
  let directoriesScheduled = 1;
  let directoryLimitReported = false;
  while (directoryIndex < directories.length) {
    if (options.signal?.aborted) {
      throw new Error('Repository analysis was cancelled.');
    }

    const relativeDirectory = directories[directoryIndex];
    directoryIndex += 1;
    if (relativeDirectory === undefined) {
      continue;
    }

    const absoluteDirectory =
      relativeDirectory.length === 0
        ? canonicalRoot
        : path.resolve(canonicalRoot, ...relativeDirectory.split('/'));
    if (!isWithinRoot(canonicalRoot, absoluteDirectory)) {
      diagnostics.push({
        code: 'PATH_OUTSIDE_ROOT',
        severity: 'error',
        message: 'A resolved directory was outside the authorized repository root and was skipped.',
        ...(relativeDirectory.length > 0 ? { path: relativeDirectory } : {}),
      });
      continue;
    }

    let entries;
    try {
      const actualDirectory = await realpath(absoluteDirectory);
      if (!isWithinRoot(canonicalRoot, actualDirectory)) {
        diagnostics.push({
          code: 'PATH_OUTSIDE_ROOT',
          severity: 'error',
          message: 'A directory resolved outside the authorized repository root and was skipped.',
          ...(relativeDirectory.length > 0 ? { path: relativeDirectory } : {}),
        });
        continue;
      }
      entries = await readdir(absoluteDirectory, { withFileTypes: true });
      const actualDirectoryAfterRead = await realpath(absoluteDirectory);
      if (!isWithinRoot(canonicalRoot, actualDirectoryAfterRead)) {
        diagnostics.push({
          code: 'PATH_OUTSIDE_ROOT',
          severity: 'error',
          message: 'A directory resolved outside the authorized repository root and was skipped.',
          ...(relativeDirectory.length > 0 ? { path: relativeDirectory } : {}),
        });
        continue;
      }
    } catch (error) {
      if (!isFileSystemError(error)) {
        throw error;
      }
      diagnostics.push({
        code: 'DIRECTORY_READ_FAILED',
        severity: 'warning',
        message: 'The directory could not be enumerated.',
        ...(relativeDirectory.length > 0 ? { path: relativeDirectory } : {}),
      });
      continue;
    }

    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
    for (const entry of entries) {
      const joinedPath =
        relativeDirectory.length === 0 ? entry.name : `${relativeDirectory}/${entry.name}`;
      let normalizedPath: string;
      try {
        normalizedPath = normalizeRepositoryPath(joinedPath);
      } catch {
        pathsSkipped += 1;
        diagnostics.push({
          code: 'UNSAFE_PATH_SKIPPED',
          severity: 'warning',
          message: 'An invalid repository-relative path was skipped.',
        });
        continue;
      }

      if (isReservedPath(normalizedPath) || matchesAny(excludePatterns, normalizedPath)) {
        pathsSkipped += 1;
        continue;
      }

      if (entry.isSymbolicLink()) {
        pathsSkipped += 1;
        diagnostics.push({
          code: 'SYMLINK_SKIPPED',
          severity: 'info',
          message: 'Symbolic links are not followed during repository analysis.',
          path: normalizedPath,
        });
        continue;
      }

      const absolutePath = path.resolve(canonicalRoot, ...joinedPath.split('/'));
      if (!isWithinRoot(canonicalRoot, absolutePath)) {
        pathsSkipped += 1;
        diagnostics.push({
          code: 'PATH_OUTSIDE_ROOT',
          severity: 'error',
          message:
            'A resolved file path was outside the authorized repository root and was skipped.',
          path: normalizedPath,
        });
        continue;
      }

      if (entry.isDirectory()) {
        if (directoriesScheduled >= maxDirectories) {
          if (!directoryLimitReported) {
            diagnostics.push({
              code: 'DIRECTORY_COUNT_LIMIT',
              severity: 'warning',
              message: `Analysis stopped after reaching the configured limit of ${maxDirectories} directories.`,
            });
            directoryLimitReported = true;
          }
          limitReached = true;
          break;
        }
        directories.push(joinedPath);
        directoriesScheduled += 1;
        continue;
      }
      if (!entry.isFile() || !matchesAny(includePatterns, normalizedPath)) {
        continue;
      }

      if (selectedFileCount >= maxFiles) {
        if (!limitReported) {
          diagnostics.push({
            code: 'FILE_COUNT_LIMIT',
            severity: 'warning',
            message: `Analysis stopped after reaching the configured limit of ${maxFiles} selected files.`,
          });
          limitReported = true;
        }
        limitReached = true;
        break;
      }
      selectedFileCount += 1;
      if (canonicalPaths.has(normalizedPath)) {
        pathsSkipped += 1;
        diagnostics.push({
          code: 'NORMALIZED_PATH_COLLISION',
          severity: 'warning',
          message: 'A duplicate normalized repository path was skipped.',
          path: normalizedPath,
        });
        continue;
      }
      canonicalPaths.add(normalizedPath);

      const extension = path.posix.extname(normalizedPath).toLowerCase();
      if (!extensionSet.has(extension)) {
        filesUnsupported += 1;
        diagnostics.push({
          code: 'UNSUPPORTED_FILE_TYPE',
          severity: 'info',
          message: 'The selected file type has no registered language adapter.',
          path: normalizedPath,
        });
        continue;
      }

      try {
        const stats = await lstat(absolutePath);
        if (!stats.isFile() || stats.isSymbolicLink()) {
          pathsSkipped += 1;
          diagnostics.push({
            code: 'FILE_CHANGED_DURING_SCAN',
            severity: 'warning',
            message: 'The file changed type during discovery and was skipped.',
            path: normalizedPath,
          });
          continue;
        }
        files.push({
          path: normalizedPath,
          absolutePath,
          sizeBytes: stats.size,
        });
      } catch (error) {
        if (!isFileSystemError(error)) {
          throw error;
        }
        pathsSkipped += 1;
        diagnostics.push({
          code: 'FILE_STAT_FAILED',
          severity: 'warning',
          message: 'The file could not be inspected and was skipped.',
          path: normalizedPath,
        });
      }
    }
    if (limitReached) {
      break;
    }
  }

  files.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  return { rootPath: canonicalRoot, files, diagnostics, pathsSkipped, filesUnsupported };
}
