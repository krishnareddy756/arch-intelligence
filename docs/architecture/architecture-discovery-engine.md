# Architecture discovery and dependency analysis

**Status:** Stage 6 foundational implementation. The packages convert extracted local source facts into evidence-backed architecture candidates and dependency findings. They do not determine actual deployment topology or provide AI-based interpretation.

## Package boundaries

- `@arch-intelligence/dependency-analyzer` accepts a generic directed graph whose edges cite known evidence. It computes strongly connected components, distinct in/out degree, and configurable high fan-in/fan-out findings. It has no language or repository parsing logic.
- `@arch-intelligence/architecture-discovery` consumes `AnalysisResult` from `@arch-intelligence/code-analyzer`, creates shared domain components and relationships, runs dependency analysis on the component graph, and validates all records with the `@arch-intelligence/contracts` schemas.
- `@arch-intelligence/core` supplies stable graph, component, relationship, finding, and run identifiers.

No package depends on an AI provider. The analyzer result contains repository-relative paths only; discovery does not reopen source files.

## Pipeline

```mermaid
flowchart LR
    A[Code analyzer result] --> B[Validate and filter source, symbols, and evidence]
    B --> C[Run architecture detection rules]
    C --> D[Create deterministic module and role components]
    D --> E[Map resolved imports to component dependencies]
    E --> F[Represent configured unresolved imports as external candidates]
    F --> G[Validate ArchitectureGraph contract]
    G --> H[Analyze cycles and coupling]
    H --> I[Create evidence-backed findings and AnalysisRun]
```

Use the public API after repository analysis:

```ts
const sourceAnalysis = await analyzeRepository(repositoryRoot, { repositoryId });
const architecture = discoverArchitecture(sourceAnalysis, {
  revision: 'commit:abc123',
  dependencyAnalysis: { maxFanOut: 10, maxFanIn: 20 },
});

architecture.graph; // validated ArchitectureGraph
architecture.findings; // cycle and coupling findings
architecture.analysisRun; // validated run summary
architecture.diagnostics; // skipped or incomplete input and rule diagnostics
```

`generatedAt` defaults to the current time. For reproducible serialized output from the same analyzer result, callers can supply a fixed timestamp; stable IDs and ordering do not depend on time. Source evidence retains the timestamps supplied by the code analyzer. Graph IDs include a hash of the source snapshot and detection configuration. Analysis-run IDs also include the configuration fingerprint and a stable run purpose.

## Component detection

The default rules make bounded, evidence-backed classifications:

| Candidate                            | Evidence used                                                              | Default confidence |
| ------------------------------------ | -------------------------------------------------------------------------- | -----------------: |
| Java package / source module         | Language ID and repository-relative parent directory, plus file evidence   |                1.0 |
| Controller, service, repository      | Symbol-name suffix or a conventional directory segment                     |          0.70–0.78 |
| Spring Boot service entrypoint       | Java type ending in `Application` and an import of `SpringBootApplication` |               0.93 |
| TypeScript/Python service entrypoint | `app`, `server`, or `main` file and a recognized app/server factory symbol |               0.78 |

These are heuristic roles, not proof that a class is wired into a running application. A `SpringBootApplication` import and type name are supporting source cues; annotation application or runtime configuration is not verified by the current symbol contract. Directory-based package names are inferred from paths because the current ingestion result does not include build manifests or package declarations.

`createNameSuffixRule` allows callers to create additional typed name-convention rules. Custom `ArchitectureDetectionRule` implementations receive the sanitized analyzer result and must return a stable rule ID plus component candidates citing existing source files and evidence. By default custom rules are added to the default rule set; set `includeDefaultRules: false` to use only caller-provided rules. A component candidate missing source files, symbols, evidence, or valid confidence is rejected with a diagnostic. `configurationKey` lets a caller version additional rule behavior, including behavior captured by custom callbacks.

## Dependency graph and relationships

Each component is grounded in one or more analyzed files; symbol-based components also reference their existing symbols. Resolved file imports create directed `depends-on` relationships. When a symbol dependency connects more specific role components, a corresponding symbol-level relationship is retained. Every relationship carries inferred provenance, confidence, and evidence whose locator preserves the importing source range.

For unresolved imports, the default matcher recognizes common third-party package forms for TypeScript, selected external package roots for Java, and non-standard-library absolute imports for Python. A match creates an `external-integration` candidate named exactly after the imported specifier, with the original import evidence and lower confidence. Relative/unresolved local imports and unrecognized Java packages are not converted into invented components; they produce informational diagnostics. Supply `externalImportMatcher` to tune this classification to a repository's aliases and package conventions.

The component dependency analyzer uses an iterative strongly-connected-components algorithm, so cycle discovery does not recurse on the JavaScript call stack. It reports strongly connected groups (including self-imports) rather than enumerating every possible simple cycle. Fan-in and fan-out count distinct neighboring components, not import statements. The default thresholds are greater than 10 outgoing or 20 incoming neighbors; configure them with `dependencyAnalysis.maxFanOut` and `maxFanIn`.

Findings use the shared `Finding` contract:

| Rule ID                          | Meaning                                                             | Default severity |
| -------------------------------- | ------------------------------------------------------------------- | ---------------- |
| `dependency.circular-dependency` | A component group has a directed cycle                              | `high`           |
| `dependency.high-fan-out`        | A component has more distinct outgoing dependencies than configured | `medium`         |
| `dependency.high-fan-in`         | A component has more distinct incoming dependencies than configured | `medium`         |

Each finding includes stable subject IDs, the evidence IDs for affected dependency edges, severity, explanation, and confidence. Confidence communicates the strength of the computed finding; it does not mean every architecture candidate is complete.

## Validation and incomplete input

The discovery boundary validates source files, symbols, and evidence against the shared Zod schemas and rejects cross-repository or dangling references with diagnostics. Invalid records and dependencies are excluded; analysis continues using valid input. The final `ArchitectureGraph`, `AnalysisRun`, and `Finding` objects are parsed with their domain schemas before return. Invalid options, duplicate rule IDs, callback exceptions, invalid timestamps, or unexpected schema violations fail explicitly rather than returning an unvalidated graph.

The analyzer run is marked `partial` when any warning or error diagnostic remains. Empty or incomplete results remain valid, with diagnostics explaining why a candidate or relationship was omitted.

## Limitations

- Discovery is static and convention-based. It does not inspect build manifests, framework annotations at usage sites, dependency injection, runtime wiring, environment configuration, network traffic, or deployment descriptors.
- A directory can be a package/module candidate without being a separately deployable service. A `service` candidate is not a microservice certification.
- Language patterns can be customized, but built-in rules do not yet provide framework-complete Spring, Node.js, or Python semantics.
- Unresolved module aliases may be misclassified or left unresolved; customize `externalImportMatcher` where needed.
- Cycles and coupling are computed on the discovered component graph. Incomplete parsing, excluded files, or unresolved imports can make metrics undercount relationships.
- No AI, security vulnerability analysis, dependency vulnerability database, diagrams, frontend, MCP, or external API calls are included.

## Tests

Package tests cover Java Spring Boot and package candidates, TypeScript/Python module and role patterns, external imports, source-range evidence, relationship confidence/provenance, dependency cycles, coupling findings and thresholds, deterministic output, custom detection rules, and incomplete evidence. Dependency-analyzer tests also cover dangling edges and missing evidence.
