import path from 'node:path';
import type { AnalysisResult, CodeDependency } from '@arch-intelligence/code-analyzer';
import type { ArchitectureDetection, ArchitectureDetectionRule } from './types.js';

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function indexFileEvidence(analysis: AnalysisResult): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const item of analysis.evidence) {
    if (item.locator.kind === 'source-file') {
      const fileEvidence = index.get(item.locator.sourceFileId) ?? [];
      fileEvidence.push(item.id);
      index.set(item.locator.sourceFileId, fileEvidence);
    }
  }
  return index;
}

function indexSymbolsByFile(analysis: AnalysisResult): Map<string, AnalysisResult['symbols']> {
  const index = new Map<string, AnalysisResult['symbols'][number][]>();
  for (const symbol of analysis.symbols) {
    const fileSymbols = index.get(symbol.sourceFileId) ?? [];
    fileSymbols.push(symbol);
    index.set(symbol.sourceFileId, fileSymbols);
  }
  return index;
}

function moduleRule(): ArchitectureDetectionRule {
  return {
    id: 'architecture.module-by-directory',
    detect(analysis) {
      const evidenceByFile = indexFileEvidence(analysis);
      const symbolsByFile = indexSymbolsByFile(analysis);
      const groups = new Map<string, { languageId: string; directory: string; files: string[] }>();
      for (const file of analysis.sourceFiles) {
        const directory = path.posix.dirname(file.path);
        const key = `${file.languageId}\0${directory}`;
        const group = groups.get(key) ?? {
          languageId: file.languageId,
          directory,
          files: [],
        };
        group.files.push(file.id);
        groups.set(key, group);
      }

      return [...groups.values()].map((group) => {
        const fileIds = unique(group.files);
        const symbolIds = unique(
          fileIds.flatMap((sourceFileId) =>
            (symbolsByFile.get(sourceFileId) ?? []).map((symbol) => symbol.id),
          ),
        );
        const evidenceIds = unique(
          fileIds.flatMap((sourceFileId) => evidenceByFile.get(sourceFileId) ?? []),
        );
        const directoryName = group.directory === '.' ? '<root>' : group.directory;
        const kind = group.languageId === 'java' ? 'package' : 'module';
        return {
          identity: `${group.languageId}:${group.directory}`,
          kind,
          name: directoryName,
          description:
            kind === 'package'
              ? `Java source package inferred from repository path ${directoryName}.`
              : `Source module inferred from repository path ${directoryName}.`,
          sourceFileIds: fileIds,
          symbolIds,
          evidenceIds,
          confidence: 1,
          tags: [group.languageId, 'directory-convention'],
        };
      });
    },
  };
}

export function createNameSuffixRule(
  id: string,
  kind: 'controller' | 'service' | 'repository',
  suffixes: readonly string[],
  confidence = 0.78,
): ArchitectureDetectionRule {
  if (!/^[a-z0-9][a-z0-9.-]{0,63}$/i.test(id)) {
    throw new TypeError('Detection rule identifiers must be short, stable identifiers.');
  }
  if (
    suffixes.length === 0 ||
    suffixes.some((suffix) => suffix.trim().length === 0) ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1
  ) {
    throw new TypeError('Name-based detection rules require suffixes and confidence from 0 to 1.');
  }
  const normalizedSuffixes = suffixes.map((suffix) => suffix.toLowerCase());
  return {
    id,
    detect(analysis) {
      return analysis.symbols
        .filter((symbol) =>
          normalizedSuffixes.some((suffix) => symbol.name.toLowerCase().endsWith(suffix)),
        )
        .map((symbol): ArchitectureDetection => ({
          identity: `${symbol.sourceFileId}:${symbol.qualifiedName}`,
          kind,
          name: symbol.name,
          description: `${kind} candidate identified by a configured symbol-name convention.`,
          sourceFileIds: [symbol.sourceFileId],
          symbolIds: [symbol.id],
          evidenceIds: symbol.provenance.evidenceIds,
          confidence,
          tags: ['name-convention', id],
        }));
    },
  };
}

function directoryRoleRule(): ArchitectureDetectionRule {
  const roleNames = new Set([
    'controller',
    'controllers',
    'service',
    'services',
    'repository',
    'repositories',
    'repo',
    'repos',
  ]);
  return {
    id: 'architecture.module-role-directory',
    detect(analysis) {
      const evidenceByFile = indexFileEvidence(analysis);
      const symbolsByFile = indexSymbolsByFile(analysis);
      const groups = new Map<
        string,
        { kind: string; directory: string; fileIds: string[]; symbolIds: string[] }
      >();
      for (const file of analysis.sourceFiles) {
        const segments = file.path.split('/');
        const roleSegmentIndex = segments.findIndex((segment) =>
          roleNames.has(segment.toLowerCase()),
        );
        if (roleSegmentIndex < 0) {
          continue;
        }
        const segment = segments[roleSegmentIndex]?.toLowerCase() ?? '';
        const kind = segment.startsWith('controller')
          ? 'controller'
          : segment.startsWith('service')
            ? 'service'
            : 'repository';
        const directory = segments.slice(0, roleSegmentIndex + 1).join('/');
        const key = `${file.languageId}\0${kind}\0${directory}`;
        const group = groups.get(key) ?? { kind, directory, fileIds: [], symbolIds: [] };
        group.fileIds.push(file.id);
        group.symbolIds.push(...(symbolsByFile.get(file.id) ?? []).map((symbol) => symbol.id));
        groups.set(key, group);
      }
      return [...groups.entries()].map(([key, group]) => {
        const fileIds = unique(group.fileIds);
        return {
          identity: key.replace(/\0/g, ':'),
          kind: group.kind,
          name: group.directory,
          description: `${group.kind} module candidate inferred from its directory name.`,
          sourceFileIds: fileIds,
          symbolIds: unique(group.symbolIds),
          evidenceIds: unique(fileIds.flatMap((fileId) => evidenceByFile.get(fileId) ?? [])),
          confidence: 0.7,
          tags: ['directory-convention'],
        };
      });
    },
  };
}

function springBootRule(): ArchitectureDetectionRule {
  const marker = 'org.springframework.boot.autoconfigure.SpringBootApplication';
  return {
    id: 'architecture.spring-boot-entrypoint',
    detect(analysis) {
      const dependenciesByFile = new Map<string, CodeDependency[]>();
      for (const dependency of analysis.dependencies) {
        if (dependency.level !== 'file') {
          continue;
        }
        dependenciesByFile.set(dependency.sourceFileId, [
          ...(dependenciesByFile.get(dependency.sourceFileId) ?? []),
          dependency,
        ]);
      }
      const detections: ArchitectureDetection[] = [];
      for (const symbol of analysis.symbols) {
        if (symbol.languageId !== 'java' || !symbol.name.endsWith('Application')) {
          continue;
        }
        const markerImports = (dependenciesByFile.get(symbol.sourceFileId) ?? []).filter(
          (dependency) => dependency.specifier === marker,
        );
        if (markerImports.length === 0) {
          continue;
        }
        detections.push({
          identity: `${symbol.sourceFileId}:${symbol.qualifiedName}`,
          kind: 'service',
          name: symbol.name,
          description:
            'Spring Boot application entry point indicated by its imported annotation and type name.',
          sourceFileIds: [symbol.sourceFileId],
          symbolIds: [symbol.id],
          evidenceIds: unique([
            ...symbol.provenance.evidenceIds,
            ...markerImports.map((dependency) => dependency.evidenceId),
          ]),
          confidence: 0.93,
          tags: ['spring-boot', 'application-entrypoint'],
        });
      }
      return detections;
    },
  };
}

function applicationEntrypointRule(): ArchitectureDetectionRule {
  const entryFiles = new Set(['app', 'server', 'main']);
  const factoryNames = new Set(['createapp', 'createserver', 'create_app', 'create_server']);
  return {
    id: 'architecture.application-entrypoint-convention',
    detect(analysis) {
      const filesById = new Map(analysis.sourceFiles.map((file) => [file.id, file]));
      return analysis.symbols.flatMap((symbol) => {
        if (!['typescript', 'python'].includes(symbol.languageId)) {
          return [];
        }
        const file = filesById.get(symbol.sourceFileId);
        if (file === undefined || !factoryNames.has(symbol.name.toLowerCase())) {
          return [];
        }
        const basename = path.posix
          .basename(file.path, path.posix.extname(file.path))
          .toLowerCase();
        if (!entryFiles.has(basename)) {
          return [];
        }
        return [
          {
            identity: `${symbol.sourceFileId}:${symbol.qualifiedName}`,
            kind: 'service',
            name: symbol.name,
            description:
              'Application service candidate inferred from an entrypoint file and app/server factory symbol.',
            sourceFileIds: [symbol.sourceFileId],
            symbolIds: [symbol.id],
            evidenceIds: symbol.provenance.evidenceIds,
            confidence: 0.78,
            tags: ['application-entrypoint', 'name-convention'],
          },
        ];
      });
    },
  };
}

export function createDefaultArchitectureDetectionRules(): ArchitectureDetectionRule[] {
  return [
    moduleRule(),
    directoryRoleRule(),
    createNameSuffixRule('architecture.controller-suffix', 'controller', ['Controller']),
    createNameSuffixRule('architecture.service-suffix', 'service', ['Service']),
    createNameSuffixRule('architecture.repository-suffix', 'repository', [
      'Repository',
      'RepositoryImpl',
      'Repo',
    ]),
    springBootRule(),
    applicationEntrypointRule(),
  ];
}
