# Repository ingestion and code analysis

**Status:** Stage 5 implementation. The `@arch-intelligence/code-analyzer` package performs bounded local repository scanning and static extraction for Java, TypeScript/TSX, and Python. It does not infer architecture, execute source code, or provide a service/API.

## Package boundary

The analyzer consumes `@arch-intelligence/contracts` and `@arch-intelligence/core`. It emits shared `SourceFile`, `CodeSymbol`, and `Evidence` domain records, and analyzer-owned import/export and dependency records. Language parsing is isolated behind the public `LanguageAdapter` contract; adding an adapter does not require changing the shared domain schema.

The package exports `analyzeRepository`, the three built-in adapters, adapter factory, result and option types, cache types, and diagnostics/logging/metrics contracts.

## Ingestion and safety

`analyzeRepository(rootPath, options)` resolves the supplied root to its canonical path and requires a directory. Treat this as an authorized local path: the analyzer does not implement user authentication, authorization prompts, or OS sandboxing.

Discovery is deterministic: directory entries and resulting file records are sorted, and repository-relative paths use `/` separators. Default include patterns select supported source extensions. Callers may provide repository-relative `include` and `exclude` globs; absolute paths, backslashes, NUL characters, and `..` traversal segments in patterns are rejected. Common generated/vendor directories and credential-oriented paths and file names are always skipped. Symlink entries are not followed. Selected files with unsupported extensions produce informational diagnostics rather than parser errors.

The scanner validates resolved paths against the canonical root during discovery and before reading. It opens files without following links where the platform supports that flag, compares file identity before and after the read, and rejects files that change type or identity while being scanned. Windows does not provide the same `O_NOFOLLOW` behavior, so the analyzer also uses path and file-identity checks there; callers should still use normal OS permissions and scan only repositories they are authorized to inspect.

Default resource limits:

| Limit                  | Default |
| ---------------------- | ------: |
| Selected files         |  20,000 |
| Discovered directories | 100,000 |
| Single source file     |   2 MiB |
| Total bytes read       | 250 MiB |
| Parse time per file    |  500 ms |

Limits can be lowered or raised within validated bounds through `maxFiles`, `maxDirectories`, `maxFileSizeBytes`, `maxTotalBytes`, and `parseTimeoutMs`. Binary files and invalid UTF-8 are skipped with diagnostics. An `AbortSignal` can cancel discovery and analysis.

These controls reduce exposure but are not a complete security boundary. A secret embedded in an ordinary source file cannot be reliably detected before parsing that file. Source contents are not included in returned diagnostics or structured log fields.

## Parsing and extraction pipeline

```mermaid
flowchart LR
    A[Authorized local root] --> B[Canonical root and bounded traversal]
    B --> C[Path filters and file checks]
    C --> D[Content hash and cache validation]
    D -->|unchanged| H[Reuse parsed file records]
    D -->|changed or missing| E[Language adapter]
    E --> F[Tree-sitter WebAssembly grammar]
    F --> G[Symbols, imports, exports, syntax diagnostics]
    G --> I[Shared domain records and evidence]
    H --> J[Cross-file dependency resolution]
    I --> J
    J --> K[Result, diagnostics, metrics, next cache]
```

The built-in adapters use `web-tree-sitter` and WebAssembly grammars supplied by `tree-sitter-wasms`, avoiding native parser compilation in the workspace. Each adapter declares a language ID, supported extensions, and a version used to invalidate incompatible cached parse results.

Extraction currently covers:

| Language         | Extracted constructs                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Java             | Classes, interfaces, methods, imports, and public exports                                                                   |
| TypeScript / TSX | Classes, interfaces, functions, methods, type declarations, variable-bound arrow/function expressions, imports, and exports |
| Python           | Classes, functions, methods, imports, and conventional `__all__` exports                                                    |

Records include repository-relative source locations and observed provenance linked to evidence. Identifiers are deterministic for the same repository identity, path, language, qualified symbol name, kind, and source range. Evidence also incorporates the content digest and extractor identity. Capture timestamps and elapsed-time metrics naturally vary between runs.

The analyzer resolves local file imports and links imported names to matching exported symbols where resolution is supported. Dependencies retain their import kind, source location, and evidence reference. External packages and unresolved imports remain represented by their specifiers and do not become resolved local targets.

## Incremental analysis

Pass the previous result's `cache` as `previousCache` on a subsequent call. Files are read again and hashed so changes can be detected; unchanged files reuse their parsed file records and avoid another parse. Cross-file dependency links are rebuilt for each run, so edits to a target file can update incoming dependency resolution without reparsing every importer.

Cache entries are treated as untrusted input and validated before reuse. A schema, analyzer, adapter, or content-digest mismatch causes the affected cache data to be ignored and parsing to run again. The cache is a caller-managed in-memory data contract: persistence, eviction, and storage security are host responsibilities.

## Results, diagnostics, logs, and metrics

The result contains source files, symbols, evidence, dependencies, exports, diagnostics, metrics, and a cache for future runs. Recoverable file and syntax failures are reported as structured diagnostics and do not normally stop analysis of other files. Invalid options, inaccessible/invalid root paths, cancellation, and unexpected internal errors reject the call rather than returning a success-shaped fallback.

An optional logger receives structured events with bounded metadata such as path, diagnostic code, and system error code; source text is not logged. Metrics report discovered/analyzed/reused/unsupported files, skipped paths, failures, symbols, dependencies, exports, bytes read, and elapsed time.

## Extending language support

Implement `LanguageAdapter` with a stable `languageId`, version, extensions, and asynchronous `parse(source, path, timeoutMs)` method. Return language-neutral symbol drafts, parsed imports and exports, and diagnostics. Pass the adapter through `languageAdapters` to `analyzeRepository`; custom adapters participate in the same file limits, cache versioning, identity generation, and dependency linking.

Adapters must parse source as data only, must not execute it, and should avoid returning source contents in errors. Keep language-specific syntax and resolution rules inside the adapter instead of adding language-specific fields to shared contracts without a separate domain decision.

## Limitations and security boundaries

- Parsing is syntactic, not a compiler or type checker. Malformed files may yield partial tree-based records and syntax diagnostics.
- Supported declaration forms, export conventions, module resolution, and dependency linking are intentionally limited. Results do not include call graphs, runtime behavior, data flow, or complete package resolution.
- The analyzer does not run repository scripts, install dependencies, contact external services, or inspect source files outside the selected root.
- This package does not perform secret scanning, vulnerability analysis, dependency risk scoring, architecture inference, or AI interpretation.
- Filesystem access remains subject to OS permissions and concurrent filesystem changes. The path checks are defense-in-depth, not a substitute for process isolation or an OS sandbox.
- Plugin permission declarations do not sandbox plugin code; this analyzer does not load or execute plugins.

## Validation

The package integration tests use small Java, TypeScript, and Python fixtures and cover extraction, evidence/dependency links, malformed syntax, unsupported files, reserved exclusions, traversal patterns, symlinks, file/resource limits, incremental cache reuse and invalidation, deterministic identifiers, and custom adapters.
