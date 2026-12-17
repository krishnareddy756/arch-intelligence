# Product vision

**Status:** Stage 2 product specification. This document describes intended outcomes; no product behavior is implemented.

## Vision

Help software teams understand how a repository is structured, how its parts relate, and how architecture changes over time. Give developers evidence-backed explanations and diagrams they can inspect and control, while keeping source code local by default and making remote processing explicit.

## Product problem

Architecture knowledge is often scattered across source code, configuration, diagrams, and individual memory. Teams spend time orienting themselves in unfamiliar repositories, maintaining stale documentation, and assessing the impact of changes. Generic AI answers can be incomplete or unsupported by actual repository evidence.

Arch Intelligence should create a traceable model from repository evidence, present it in useful visual and textual forms, and let users ask questions without treating inference as fact.

## Target outcomes

- **Repository orientation:** a developer can identify major components, dependencies, and evidence without manually reading every file.
- **Trustworthy understanding:** architecture facts link to source evidence; unknown or unsupported structures are identified rather than invented.
- **Useful change insight:** teams can inspect architectural drift, dependency risks, and changes between revisions.
- **User-controlled assistance:** AI, GitHub access, plugins, and cloud services are optional, scoped, and visible.
- **Extensible integration:** applications, agents, and plugins use stable public contracts rather than importing implementation internals.

Outcome targets are not performance claims. Measurable acceptance targets are proposed in [non-functional requirements](non-functional-requirements.md) and must be validated against a documented baseline.

## Users and value

Primary users are developers working in repositories they own or are authorized to inspect. Architecture leads need reviewable system maps and change context. Platform and agent-integration developers need predictable, permission-limited interfaces. Plugin authors need a stable, documented extension surface.

See [personas](personas.md) and [use cases](use-cases.md) for user goals and workflows.

## Product principles

1. **Evidence before inference:** distinguish observed facts, inferred relationships, and unknowns. Keep provenance and confidence visible.
2. **Local-first:** repository analysis should work locally. Network transfer, telemetry, and cloud AI must be explicit and user-controlled.
3. **Human-directed:** recommendations and AI output inform decisions; they do not silently edit code or architecture.
4. **Provider and protocol independence:** domain behavior must not depend on one AI vendor, coding agent, diagram renderer, or transport.
5. **Safe by default:** analyze source as data, not executable input. Apply least privilege to remote access and extensions.
6. **Modular, not prematurely distributed:** use the existing workspace boundaries. Do not turn each package into a service without operational evidence.

These principles align with the existing [engineering principles](../architecture/engineering-principles.md) and do not change the [Stage 1 ADRs](../decisions/).

## Product scope

The long-term capability set includes repository ingestion, architecture discovery, interactive diagrams, explanations and recommendations, dependency/security analysis, MCP and coding-agent adapters, plugin extensions, documentation export, Git comparison, and continuous monitoring. Priorities and the recommended first release are in the [feature roadmap](feature-roadmap.md).

The specification does not authorize implementation of those features. Stage 2 creates requirements only; product implementation begins in a separately approved stage.

## Definitions

- **Repository snapshot:** the local working tree or a specific remote commit/ref that an analysis run reads.
- **Analysis run:** one operation with a source snapshot, configuration, tool/rule versions, status, timestamps, and diagnostics.
- **Architecture model:** a versioned set of components and relationships, with stable identifiers and provenance to repository evidence.
- **Diagram view:** a visual projection of an architecture model plus user-owned presentation state; editing a view does not silently rewrite source code or inferred facts.
- **Finding:** an explanation, risk, or recommendation with evidence, category, confidence/severity where applicable, and a way to review or dismiss it.
- **Local-only mode:** a mode whose repository processing performs no outbound network requests and emits no telemetry.

## Alignment with the existing architecture

Requirements map to the existing `apps/` and `packages/` boundaries. Apps compose capabilities; `core` and `contracts` remain implementation-independent; diagram rendering does not depend on source parsing; AI, MCP, agents, and plugins remain behind their documented abstractions. See [package dependencies](../architecture/package-dependencies.md).

No new package or service is required by this specification. Open architectural questions include where concrete AI-provider implementations belong, how local applications are packaged, how plugins are isolated, and which transport MCP will use. These are risks to resolve before the affected implementation, not reasons to silently alter an ADR.

## Success measures to validate

- Time from selecting a supported repository to a reviewable initial architecture model.
- Percentage of generated nodes and relationships with usable source provenance.
- User-rated usefulness and correction rate for diagrams, explanations, and findings.
- Reproducibility of analysis and comparison for the same snapshot and rule versions.
- Zero unapproved outbound repository-content transfers in local-only mode.

Baselines, target cohorts, and measurement consent remain open product decisions.
