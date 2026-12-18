import type {
  CodeSymbol,
  Evidence,
  SourceFile,
  SourceRange,
  StableId,
} from '@arch-intelligence/contracts';

export type DependencyKind = 'import' | 'type-import' | 're-export' | 'static-import';

export interface ImportedSymbol {
  importedName: string;
  localName: string;
  usedInQualifiedNames?: string[];
}

export interface ParsedImport {
  specifier: string;
  kind: DependencyKind;
  importedSymbols: ImportedSymbol[];
  range: SourceRange;
}

export interface ParsedExport {
  exportedName: string;
  originalName: string;
  range: SourceRange;
}

export interface CachedFileAnalysis {
  contentDigest: string;
  sourceFile: SourceFile;
  symbols: CodeSymbol[];
  evidence: Evidence[];
  imports: ParsedImport[];
  exports: ParsedExport[];
}

export interface AnalysisCache {
  schemaVersion: 1;
  analyzerVersion: string;
  files: Record<string, CachedFileAnalysis>;
}

export interface CodeDependency {
  level: 'file' | 'symbol';
  sourceFileId: StableId;
  sourceSymbolId?: StableId;
  targetSourceFileId?: StableId;
  targetSymbolId?: StableId;
  evidenceId: StableId;
  specifier: string;
  importedName?: string;
  kind: DependencyKind;
  range: SourceRange;
}

export interface CodeExport {
  sourceFileId: StableId;
  symbolId?: StableId;
  evidenceId: StableId;
  exportedName: string;
  originalName: string;
  range: SourceRange;
}

export interface AnalysisDiagnostic {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
  path?: string;
  range?: SourceRange;
}

export interface AnalysisLogEvent {
  level: 'info' | 'warn' | 'error';
  event: string;
  fields: Readonly<Record<string, string | number | boolean>>;
}

export interface AnalysisLogger {
  log(event: AnalysisLogEvent): void;
}

export interface AnalysisMetrics {
  filesDiscovered: number;
  filesAnalyzed: number;
  filesReused: number;
  filesUnsupported: number;
  pathsSkipped: number;
  filesFailed: number;
  symbolsDiscovered: number;
  dependenciesDiscovered: number;
  exportsDiscovered: number;
  bytesRead: number;
  elapsedMs: number;
}

export interface AnalyzeRepositoryOptions {
  repositoryId: StableId;
  include?: readonly string[];
  exclude?: readonly string[];
  maxFiles?: number;
  maxDirectories?: number;
  maxFileSizeBytes?: number;
  maxTotalBytes?: number;
  parseTimeoutMs?: number;
  previousCache?: AnalysisCache;
  logger?: AnalysisLogger;
  signal?: AbortSignal;
  languageAdapters?: readonly LanguageAdapter[];
}

export interface AnalysisResult {
  repositoryId: StableId;
  sourceFiles: SourceFile[];
  symbols: CodeSymbol[];
  evidence: Evidence[];
  dependencies: CodeDependency[];
  exports: CodeExport[];
  diagnostics: AnalysisDiagnostic[];
  metrics: AnalysisMetrics;
  cache: AnalysisCache;
}

export interface SymbolDraft {
  kind: string;
  name: string;
  qualifiedName: string;
  range: SourceRange;
  exportedName?: string;
}

export interface ParsedLanguageFile {
  symbols: SymbolDraft[];
  imports: ParsedImport[];
  exports: ParsedExport[];
  diagnostics: AnalysisDiagnostic[];
}

export interface LanguageAdapter {
  readonly languageId: string;
  readonly version: string;
  readonly extensions: readonly string[];
  parse(source: string, path: string, timeoutMs: number): Promise<ParsedLanguageFile>;
  dispose?(): void;
}
