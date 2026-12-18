# Core domain model and shared contracts

**Status:** Initial Stage 3 implementation. These schemas and types define the shared architecture domain; they do not parse source code, persist data, expose an API, or implement analysis.

## Package boundaries

`@arch-intelligence/contracts` owns Zod schemas, inferred domain types, and versioned transport DTOs. It has no workspace dependencies. `@arch-intelligence/core` re-exports the domain types and owns deterministic identity utilities and validation that depends on multiple domain objects. Core depends inward on contracts; contracts never imports core.

Consumers validate untrusted JSON at the boundary with the contracts schemas. Core utilities operate on those validated domain types and do not depend on transport or application packages.

## Entities and relationships

```mermaid
erDiagram
    REPOSITORY ||--o{ SOURCE_FILE : contains
    SOURCE_FILE ||--o{ CODE_SYMBOL : declares
    REPOSITORY ||--o{ ARCHITECTURE_COMPONENT : scopes
    ARCHITECTURE_COMPONENT }o--o{ SOURCE_FILE : represents
    ARCHITECTURE_COMPONENT }o--o{ CODE_SYMBOL : represents
    ARCHITECTURE_COMPONENT ||--o{ ARCHITECTURE_RELATIONSHIP : source
    ARCHITECTURE_COMPONENT ||--o{ ARCHITECTURE_RELATIONSHIP : target
    ARCHITECTURE_GRAPH ||--o{ SOURCE_FILE : snapshots
    ARCHITECTURE_GRAPH ||--o{ CODE_SYMBOL : snapshots
    ARCHITECTURE_GRAPH ||--o{ ARCHITECTURE_COMPONENT : snapshots
    ARCHITECTURE_GRAPH ||--o{ ARCHITECTURE_RELATIONSHIP : snapshots
    ARCHITECTURE_GRAPH ||--o{ EVIDENCE : carries
    EVIDENCE ||--o{ PROVENANCE : supports
    REPOSITORY ||--o{ ANALYSIS_RUN : analyzed_by
    ANALYSIS_RUN ||--o{ FINDING : produces
    ARCHITECTURE_GRAPH ||--o{ DIAGRAM : visualized_as
    DIAGRAM ||--o{ DIAGRAM_NODE : contains
    DIAGRAM ||--o{ DIAGRAM_EDGE : contains
    ARCHITECTURE_COMPONENT }o--o{ DIAGRAM_NODE : represented_by
    ARCHITECTURE_RELATIONSHIP }o--o{ DIAGRAM_EDGE : represented_by
```

The graph is a repository snapshot containing language-neutral architecture concepts and links to source-level evidence. `SourceFile.languageId` and `CodeSymbol.languageId` are open identifiers rather than a closed language enum, so different language analyzers can contribute without changing the domain schema.

`Provenance` records whether a claim was observed, inferred, user-authored, or is unknown. Observed and inferred claims must cite evidence; inferred claims also carry confidence. Evidence locators identify source ranges/files, revisions, external references, or user input. Confidence is a value from `0` to `1`; it is not a guarantee of correctness.

`Diagram` is a view over an architecture graph. Nodes and edges can refer to multiple graph entities, and can be discovered or user-authored. The contract schema checks diagram-internal references and uniqueness. Core's `validateDiagramAgainstGraph` checks that the referenced graph, components, and relationships exist in the supplied graph.

Analysis runs include lifecycle status, timestamps, analyzer versions, counts, and diagnostics. Findings include rule/category/severity, subjects, evidence, status, and optional confidence. Plugin metadata describes a versioned plugin manifest and requested capabilities/permissions; it does not execute or authorize a plugin.

## Identity and serialization

Stable IDs use a type-specific namespace and a lowercase SHA-256 digest:

```text
<entity-kind>_<sha256>
```

`createStableId` hashes the entity kind and its ordered identity parts as canonical JSON after Unicode NFC normalization. Entity-specific helpers define the inputs. For file identities, `normalizeRepositoryPath` converts Windows separators to `/`, normalizes Unicode, collapses `.` and repeated separators, and rejects absolute paths and upward traversal. The caller supplies a stable repository identity key; local absolute paths should not be used as repository identity.

The identity inputs are part of the domain contract: changing their meaning changes IDs. Callers should include an explicit snapshot/configuration/run key where separate instances of otherwise identical analysis work must remain distinct.

Domain objects carry `schemaVersion: 1`; transport envelopes carry `contractVersion: 1`. These versions are separate because domain snapshots and transport messages have different compatibility lifecycles. Schemas are strict about undeclared fields. Extensible objects instead expose an `extensions` record whose keys must be namespaced (for example `vendor.example:rule-set`) and whose values are JSON.

Transport contracts currently cover repository analysis requests/responses, graph retrieval, and structured errors. They describe data only: there is no API, network behavior, authentication, or service implementation.

## Model map

| Model                      | Purpose                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `Repository`               | Stable identity and safe source descriptor; local descriptors use an opaque workspace key, not an absolute path. |
| `SourceFile`               | Repository-relative path, language identifier, size, and optional content digest.                                |
| `CodeSymbol`               | Language-specific symbol identity/name/range attached to a source file.                                          |
| `ArchitectureComponent`    | Language-independent logical unit linked to files and symbols.                                                   |
| `ArchitectureRelationship` | Directed or undirected typed connection between components.                                                      |
| `ArchitectureGraph`        | Versioned repository snapshot aggregating source files, symbols, components, relationships, and evidence.        |
| `Evidence` / `Provenance`  | Locator and explanation for observed or inferred claims.                                                         |
| `Diagram` / node / edge    | Versioned view over a graph, with stable references and presentation data.                                       |
| `AnalysisRun` / `Finding`  | Analysis lifecycle, diagnostics, and evidence-backed results.                                                    |
| `PluginMetadata`           | Validated plugin manifest data and declared permissions.                                                         |

## Validation and tests

The contracts package owns per-entity validation and graph-level referential-integrity checks. Core owns deterministic ID generation and cross-object diagram-to-graph checks. Tests cover valid/invalid records, cross-reference errors, multiple languages and diagram types, timestamp invariants, ID determinism/path normalization, and JSON round-tripping.

These are foundational contracts, not a claim that repository parsing, architecture discovery, diagram rendering, plugin execution, or transport endpoints are implemented.
