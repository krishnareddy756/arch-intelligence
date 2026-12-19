# Diagram engine and visualization

**Status:** The renderer-independent diagram engine and a controlled-data React Flow preview are implemented. The web application is not connected to a repository scanner, API, or persistence layer.

## Boundaries

`packages/diagram-engine` validates graph input against the shared `ArchitectureGraphSchema`, transforms graph facts into the shared serializable `Diagram` contract, lays out diagram nodes, supports local edits, and exports Mermaid text. It does not discover architecture or load source files. `apps/web` maps this diagram model to React Flow nodes/edges and keeps edits in browser memory.

```mermaid
flowchart LR
  Graph[Validated architecture graph] --> Engine[Diagram engine]
  Spec[Explicit user-authored flow spec] --> Engine
  Engine --> IR[Versioned Diagram contract]
  IR --> Layout[Deterministic layout]
  Layout --> Mermaid[Mermaid export]
  Layout --> Web[React Flow visualization]
  Web --> LocalEdits[Serializable local edits]
  LocalEdits --> IR
```

The package uses `contracts` for graph and diagram schemas and `core` for stable IDs. Core identifiers use the same SHA-256 canonical input in Node.js and browser builds. No framework-specific types enter the diagram engine.

## Supported diagram types

| Type           | Input and behavior                                                         | Boundaries                                                                                                              |
| -------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| C4 context     | Architecture components and their existing relationships.                  | The graph has no system-boundary or deployment-context model; the view does not invent one.                             |
| C4 container   | Architecture components and their existing relationships.                  | Components retain their contract `kind`; no runtime/container topology is inferred.                                     |
| Component      | All graph components and their recorded relationships.                     | Relationship labels and evidence come directly from the graph.                                                          |
| Dependency     | The same directed component relationships, presented as a dependency view. | No dependency absent from the source graph is introduced.                                                               |
| UML class      | Class-like symbols that belong to graph components.                        | The domain contract has no symbol-level relationship model, so this is a class inventory without inferred associations. |
| Data flow      | The graph's directed component relationships.                              | There is no data-lineage or payload model; edges are architecture relationships, not claims about specific data.        |
| Sequence       | Explicit participant and message specifications.                           | Every item is user-authored. Dependency edges are not converted into temporal messages.                                 |
| RAG workflow   | Explicit user-authored steps and transitions.                              | The engine does not assert that a repository implements RAG.                                                            |
| Agent workflow | Explicit user-authored steps and transitions.                              | The engine does not assert that a repository implements an agent.                                                       |

Authored flow specifications may cite evidence IDs, but those IDs must exist in the supplied graph. Their nodes and edges use `origin: "user-authored"` and do not claim discovered graph relationships.

## Intermediate representation and provenance

Generated architecture nodes reference `componentIds`; generated edges reference `relationshipIds`. Namespaced `diagram-engine:*` extensions carry evidence IDs, component/symbol metadata, and the graph-derived/user-authored source marker without changing the domain contract. The original graph remains read-only.

User changes are serialized using the existing `Diagram` shape:

- node positions update the `position` field;
- annotations are stored as `diagram-engine:annotation` on the node or edge;
- removing a node removes it and incident edges from the diagram view only;
- each edit updates `updatedAt`, leaving the graph and its provenance untouched.

`serializeDiagram` and `deserializeDiagram` validate with `DiagramSchema`. Invalid JSON or a contract-invalid diagram is surfaced as an error rather than silently repaired.

## Stable identity and layout

Diagram, node, and edge IDs are deterministic functions of the graph/view identity and their source entity or authored-step identity. Generation uses `graph.generatedAt` for initial timestamps. The default layered layout is deterministic, uses sorted IDs for tie-breaking, and bounds its ranking passes so cyclic graphs terminate. A deterministic grid layout is also available.

Manual layout changes are user edits and are not overwritten unless the view is regenerated. No automatic external layout service is used.

## Mermaid and image export

`diagramToMermaid` validates the contract and emits `flowchart LR`, `sequenceDiagram`, or `classDiagram` source as appropriate. Node tokens are generated separately from labels, and labels are escaped so user-controlled text cannot become Mermaid syntax.

The web preview supports SVG and PNG downloads from the rendered canvas using `html-to-image`. Export is client-side and does not upload the graph. React Flow provides pan, zoom, fit-to-view, and a minimap. Component search filters visible nodes and connected edges.

## Web preview

The current UI uses a small fixture graph authored under `apps/web/src/demo-graph.ts`. A persistent demo label and a notice explain that names, paths, and relations are illustrative. Evidence navigation displays fixture locators only; no source files are opened or read. The sequence and RAG/agent views are explicitly authored examples.

To run the preview:

```powershell
pnpm --filter @arch-intelligence/web dev
```

To build it:

```powershell
pnpm --filter @arch-intelligence/web build
```

## Limitations and next boundaries

- The application has no repository picker, local ingestion connection, file access, backend API, database, authentication, or cloud deployment.
- Diagram edits last only for the current browser session; there is no persistence/import workflow in the UI.
- C4 levels are flattened because the graph does not represent system boundaries, deployment units, or runtime containers.
- UML class relations and data lineage cannot be safely generated from current domain contracts.
- Mermaid and browser image exports are client-side; export fidelity can vary with browser font/rendering support.
- Accessibility and interaction tests cover core UI controls, but a full cross-browser and assistive-technology audit remains future work.
