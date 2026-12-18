import { createHash } from 'node:crypto';
import {
  AnalysisRunSchema,
  ArchitectureComponentSchema,
  ArchitectureGraphSchema,
  ArchitectureRelationshipSchema,
  CodeSymbolSchema,
  EvidenceSchema,
  FindingSchema,
  SourceFileSchema,
  type ArchitectureComponent,
  type ArchitectureRelationship,
  type Evidence,
  type Finding,
  type StableId,
} from '@arch-intelligence/contracts';
import {
  createAnalysisRunId,
  createArchitectureComponentId,
  createArchitectureGraphId,
  createArchitectureRelationshipId,
  createFindingId,
} from '@arch-intelligence/core';
import {
  ANALYZER_VERSION,
  type AnalysisResult,
  type CodeDependency,
} from '@arch-intelligence/code-analyzer';
import {
  analyzeDependencies,
  DEPENDENCY_ANALYZER_VERSION,
  type DependencyEdge,
} from '@arch-intelligence/dependency-analyzer';
import { createDefaultArchitectureDetectionRules } from './detection-rules.js';
import type {
  ArchitectureDetection,
  ArchitectureDiscoveryDiagnostic,
  ArchitectureDiscoveryOptions,
  ArchitectureDiscoveryResult,
  ArchitectureDetectionRule,
} from './types.js';

export const ARCHITECTURE_DISCOVERY_VERSION = '0.1.0';

const PYTHON_STANDARD_LIBRARY = new Set([
  'abc',
  'asyncio',
  'collections',
  'contextlib',
  'dataclasses',
  'datetime',
  'enum',
  'functools',
  'itertools',
  'json',
  'logging',
  'math',
  'os',
  'pathlib',
  're',
  'subprocess',
  'sys',
  'typing',
  'unittest',
]);

interface SanitizedAnalysis {
  analysis: AnalysisResult;
  diagnostics: ArchitectureDiscoveryDiagnostic[];
}

interface RelationshipDraft {
  sourceComponentId: StableId;
  targetComponentId: StableId;
  evidenceId: StableId;
  confidence: number;
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sanitizeAnalysis(input: AnalysisResult): SanitizedAnalysis {
  const diagnostics: ArchitectureDiscoveryDiagnostic[] = [];
  const sourceFiles = [];
  const sourceFileIds = new Set<string>();
  for (const candidate of input.sourceFiles) {
    const parsed = SourceFileSchema.safeParse(candidate);
    if (!parsed.success || parsed.data.repositoryId !== input.repositoryId) {
      diagnostics.push({
        code: 'INVALID_SOURCE_FILE',
        severity: 'warning',
        message: 'A malformed or cross-repository source file was excluded.',
      });
      continue;
    }
    if (sourceFileIds.has(parsed.data.id)) {
      diagnostics.push({
        code: 'DUPLICATE_SOURCE_FILE',
        severity: 'warning',
        message: 'A duplicate source file was excluded.',
        path: parsed.data.path,
      });
      continue;
    }
    sourceFileIds.add(parsed.data.id);
    sourceFiles.push(parsed.data);
  }

  const evidence: Evidence[] = [];
  const evidenceIds = new Set<string>();
  for (const candidate of input.evidence) {
    const parsed = EvidenceSchema.safeParse(candidate);
    if (
      !parsed.success ||
      ((parsed.data.locator.kind === 'source-range' ||
        parsed.data.locator.kind === 'source-file') &&
        !sourceFileIds.has(parsed.data.locator.sourceFileId))
    ) {
      diagnostics.push({
        code: 'INVALID_EVIDENCE',
        severity: 'warning',
        message:
          'Malformed evidence or evidence referring to an unavailable source file was excluded.',
      });
      continue;
    }
    if (evidenceIds.has(parsed.data.id)) {
      diagnostics.push({
        code: 'DUPLICATE_EVIDENCE',
        severity: 'warning',
        message: 'Duplicate evidence was excluded.',
      });
      continue;
    }
    evidenceIds.add(parsed.data.id);
    evidence.push(parsed.data);
  }

  const symbols = [];
  const symbolIds = new Set<string>();
  for (const candidate of input.symbols) {
    const parsed = CodeSymbolSchema.safeParse(candidate);
    if (
      !parsed.success ||
      parsed.data.repositoryId !== input.repositoryId ||
      !sourceFileIds.has(parsed.data.sourceFileId) ||
      !parsed.data.provenance.evidenceIds.every((id) => evidenceIds.has(id))
    ) {
      diagnostics.push({
        code: 'INVALID_SYMBOL',
        severity: 'warning',
        message:
          'Malformed symbol or a symbol with unavailable source/evidence references was excluded.',
      });
      continue;
    }
    if (symbolIds.has(parsed.data.id)) {
      diagnostics.push({
        code: 'DUPLICATE_SYMBOL',
        severity: 'warning',
        message: 'A duplicate code symbol was excluded.',
      });
      continue;
    }
    symbolIds.add(parsed.data.id);
    symbols.push(parsed.data);
  }

  const dependencies: CodeDependency[] = [];
  for (const dependency of input.dependencies) {
    if (
      !sourceFileIds.has(dependency.sourceFileId) ||
      (dependency.targetSourceFileId !== undefined &&
        !sourceFileIds.has(dependency.targetSourceFileId)) ||
      (dependency.sourceSymbolId !== undefined && !symbolIds.has(dependency.sourceSymbolId)) ||
      (dependency.targetSymbolId !== undefined && !symbolIds.has(dependency.targetSymbolId)) ||
      !evidenceIds.has(dependency.evidenceId)
    ) {
      diagnostics.push({
        code: 'INVALID_DEPENDENCY',
        severity: 'warning',
        message:
          'A dependency with unavailable source, target, symbol, or evidence references was excluded.',
      });
      continue;
    }
    dependencies.push(dependency);
  }

  for (const diagnostic of input.diagnostics) {
    diagnostics.push({
      code: diagnostic.code,
      severity: diagnostic.severity,
      message: diagnostic.message,
      ...(diagnostic.path === undefined ? {} : { path: diagnostic.path }),
    });
  }
  diagnostics.sort((left, right) => {
    const leftKey = `${left.path ?? ''}\0${left.code}\0${left.message}`;
    const rightKey = `${right.path ?? ''}\0${right.code}\0${right.message}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });

  return {
    analysis: { ...input, sourceFiles, symbols, evidence, dependencies },
    diagnostics,
  };
}

function validateRules(rules: readonly ArchitectureDetectionRule[]): void {
  const ids = new Set<string>();
  for (const rule of rules) {
    if (!/^[a-z0-9][a-z0-9.-]{0,63}$/i.test(rule.id)) {
      throw new TypeError('Architecture detection rules require a stable identifier.');
    }
    if (ids.has(rule.id)) {
      throw new TypeError(`Duplicate architecture detection rule: ${rule.id}`);
    }
    ids.add(rule.id);
  }
}

function collectDetections(
  analysis: AnalysisResult,
  rules: readonly ArchitectureDetectionRule[],
  diagnostics: ArchitectureDiscoveryDiagnostic[],
): ArchitectureDetection[] {
  const files = new Set(analysis.sourceFiles.map((file) => file.id));
  const symbols = new Set(analysis.symbols.map((symbol) => symbol.id));
  const evidence = new Set(analysis.evidence.map((item) => item.id));
  const detections: ArchitectureDetection[] = [];
  for (const rule of rules) {
    for (const detection of rule.detect(analysis)) {
      const sourceFileIds = sortedUnique(detection.sourceFileIds);
      const symbolIds = sortedUnique(detection.symbolIds);
      const evidenceIds = sortedUnique(detection.evidenceIds);
      if (
        detection.identity.trim().length === 0 ||
        detection.kind.trim().length === 0 ||
        detection.name.trim().length === 0 ||
        !Number.isFinite(detection.confidence) ||
        detection.confidence < 0 ||
        detection.confidence > 1 ||
        sourceFileIds.length === 0 ||
        evidenceIds.length === 0 ||
        !sourceFileIds.every((id) => files.has(id)) ||
        !symbolIds.every((id) => symbols.has(id)) ||
        !evidenceIds.every((id) => evidence.has(id))
      ) {
        diagnostics.push({
          code: 'INVALID_COMPONENT_DETECTION',
          severity: 'warning',
          message: `Detection rule ${rule.id} produced a component without complete source evidence.`,
        });
        continue;
      }
      detections.push({
        ...detection,
        sourceFileIds,
        symbolIds,
        evidenceIds,
        ...(detection.tags === undefined ? {} : { tags: sortedUnique(detection.tags) }),
      });
    }
  }
  detections.sort((left, right) => {
    const leftKey = `${left.kind}\0${left.identity}\0${left.name}`;
    const rightKey = `${right.kind}\0${right.identity}\0${right.name}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  return detections;
}

function createComponents(
  repositoryId: StableId,
  detections: readonly ArchitectureDetection[],
  diagnostics: ArchitectureDiscoveryDiagnostic[],
): ArchitectureComponent[] {
  const components = new Map<string, ArchitectureComponent>();
  for (const detection of detections) {
    const id = createArchitectureComponentId(repositoryId, detection.kind, detection.identity);
    const parsed = ArchitectureComponentSchema.safeParse({
      id,
      repositoryId,
      name: detection.name,
      kind: detection.kind,
      ...(detection.description === undefined ? {} : { description: detection.description }),
      sourceFileIds: detection.sourceFileIds,
      symbolIds: detection.symbolIds,
      tags: detection.tags ?? [],
      provenance: {
        kind: 'inferred',
        evidenceIds: detection.evidenceIds,
        method: 'architecture-discovery/convention-rules',
        confidence: detection.confidence,
        reason:
          detection.description ?? `Matched architecture detection identity ${detection.identity}.`,
      },
      extensions: {},
    });
    if (!parsed.success) {
      diagnostics.push({
        code: 'INVALID_COMPONENT_DETECTION',
        severity: 'warning',
        message: 'A component did not satisfy the shared architecture contract and was excluded.',
      });
      continue;
    }
    const existing = components.get(id);
    if (existing === undefined) {
      components.set(id, parsed.data);
      continue;
    }
    if (existing.kind !== parsed.data.kind || existing.name !== parsed.data.name) {
      diagnostics.push({
        code: 'COMPONENT_ID_COLLISION',
        severity: 'warning',
        message: 'Conflicting component detections with the same stable identity were not merged.',
      });
      continue;
    }
    components.set(
      id,
      ArchitectureComponentSchema.parse({
        ...existing,
        sourceFileIds: sortedUnique([...existing.sourceFileIds, ...parsed.data.sourceFileIds]),
        symbolIds: sortedUnique([...existing.symbolIds, ...parsed.data.symbolIds]),
        tags: sortedUnique([...existing.tags, ...parsed.data.tags]),
        provenance: {
          ...existing.provenance,
          evidenceIds: sortedUnique([
            ...existing.provenance.evidenceIds,
            ...parsed.data.provenance.evidenceIds,
          ]),
          confidence: Math.max(
            existing.provenance.confidence ?? 0,
            parsed.data.provenance.confidence ?? 0,
          ),
        },
      }),
    );
  }
  return [...components.values()].sort((left, right) => compareStrings(left.id, right.id));
}

function defaultExternalImportMatcher(languageId: string, specifier: string): boolean {
  const normalized = specifier.trim();
  if (
    normalized.length === 0 ||
    normalized.startsWith('.') ||
    normalized.startsWith('/') ||
    /^[a-z]:/i.test(normalized)
  ) {
    return false;
  }
  if (languageId === 'typescript') {
    return !normalized.startsWith('@/') && !normalized.startsWith('~/');
  }
  if (languageId === 'python') {
    return !PYTHON_STANDARD_LIBRARY.has(normalized.split('.')[0] ?? '');
  }
  if (languageId === 'java') {
    return /^(?:java|javax|jakarta|org\.springframework|org\.slf4j|org\.hibernate|com\.fasterxml|com\.google)\./.test(
      normalized,
    );
  }
  return false;
}

function addExternalComponent(
  repositoryId: StableId,
  specifier: string,
  evidenceId: StableId,
  components: Map<StableId, ArchitectureComponent>,
  externalIds: Map<string, StableId>,
): StableId {
  const existingId = externalIds.get(specifier);
  if (existingId !== undefined) {
    const existing = components.get(existingId);
    if (existing !== undefined) {
      components.set(
        existingId,
        ArchitectureComponentSchema.parse({
          ...existing,
          provenance: {
            ...existing.provenance,
            evidenceIds: sortedUnique([...existing.provenance.evidenceIds, evidenceId]),
          },
        }),
      );
    }
    return existingId;
  }

  const id = createArchitectureComponentId(repositoryId, 'external-integration', specifier);
  components.set(
    id,
    ArchitectureComponentSchema.parse({
      id,
      repositoryId,
      name: specifier,
      kind: 'external-integration',
      description:
        'Imported external module; the analyzer did not resolve it to a repository source file.',
      sourceFileIds: [],
      symbolIds: [],
      tags: ['external-import', 'unresolved-target'],
      provenance: {
        kind: 'inferred',
        evidenceIds: [evidenceId],
        method: 'architecture-discovery/external-import',
        confidence: 0.68,
        reason: 'A non-relative import has no resolved source-file target.',
      },
      extensions: {},
    }),
  );
  externalIds.set(specifier, id);
  return id;
}

function createRelationships(
  analysis: AnalysisResult,
  components: Map<StableId, ArchitectureComponent>,
  options: ArchitectureDiscoveryOptions,
  diagnostics: ArchitectureDiscoveryDiagnostic[],
): ArchitectureRelationship[] {
  const moduleByFile = new Map<string, StableId>();
  const roleComponentsByFile = new Map<string, ArchitectureComponent[]>();
  const roleBySymbol = new Map<string, ArchitectureComponent[]>();
  for (const component of components.values()) {
    if (component.kind === 'module' || component.kind === 'package') {
      for (const fileId of component.sourceFileIds) {
        moduleByFile.set(fileId, component.id);
      }
    } else if (component.kind !== 'external-integration') {
      for (const fileId of component.sourceFileIds) {
        roleComponentsByFile.set(fileId, [...(roleComponentsByFile.get(fileId) ?? []), component]);
      }
      for (const symbolId of component.symbolIds) {
        roleBySymbol.set(symbolId, [...(roleBySymbol.get(symbolId) ?? []), component]);
      }
    }
  }
  const primaryByFile = new Map<string, StableId>();
  for (const file of analysis.sourceFiles) {
    const roles = (roleComponentsByFile.get(file.id) ?? []).sort((left, right) => {
      const confidenceDiff = (right.provenance.confidence ?? 0) - (left.provenance.confidence ?? 0);
      return confidenceDiff !== 0 ? confidenceDiff : compareStrings(left.id, right.id);
    });
    const selected = roles[0]?.id ?? moduleByFile.get(file.id);
    if (selected !== undefined) {
      primaryByFile.set(file.id, selected);
    }
  }

  const relationshipDrafts: RelationshipDraft[] = [];
  const externalIds = new Map<string, StableId>();
  const sourceFilesById = new Map(analysis.sourceFiles.map((file) => [file.id, file]));
  const matcher = options.externalImportMatcher ?? defaultExternalImportMatcher;
  for (const dependency of analysis.dependencies) {
    if (dependency.level !== 'file') {
      continue;
    }
    const sourceComponentId = primaryByFile.get(dependency.sourceFileId);
    if (sourceComponentId === undefined) {
      diagnostics.push({
        code: 'COMPONENT_SOURCE_UNAVAILABLE',
        severity: 'info',
        message: 'A dependency source file did not map to a discovered component.',
      });
      continue;
    }
    let targetComponentId =
      dependency.targetSourceFileId === undefined
        ? undefined
        : primaryByFile.get(dependency.targetSourceFileId);
    if (targetComponentId === undefined && dependency.targetSourceFileId === undefined) {
      const source = sourceFilesById.get(dependency.sourceFileId);
      if (source !== undefined && matcher(source.languageId, dependency.specifier)) {
        targetComponentId = addExternalComponent(
          analysis.repositoryId,
          dependency.specifier,
          dependency.evidenceId,
          components,
          externalIds,
        );
      } else {
        diagnostics.push({
          code: 'UNRESOLVED_LOCAL_DEPENDENCY',
          severity: 'info',
          message:
            'An import target was unresolved and did not match the configured external-import rule.',
          ...(source === undefined ? {} : { path: source.path }),
          ...(source === undefined ? {} : { sourceFileId: source.id }),
        });
        continue;
      }
    }
    if (targetComponentId === undefined) {
      diagnostics.push({
        code: 'COMPONENT_TARGET_UNAVAILABLE',
        severity: 'info',
        message: 'A resolved dependency target did not map to a discovered component.',
      });
      continue;
    }
    if (
      sourceComponentId !== targetComponentId ||
      dependency.sourceFileId === dependency.targetSourceFileId
    ) {
      relationshipDrafts.push({
        sourceComponentId,
        targetComponentId,
        evidenceId: dependency.evidenceId,
        confidence:
          components.get(targetComponentId)?.kind === 'external-integration' ? 0.68 : 0.97,
      });
    }
  }

  const dependenciesByEvidence = new Map<string, CodeDependency[]>();
  for (const dependency of analysis.dependencies) {
    if (dependency.level !== 'symbol') {
      continue;
    }
    dependenciesByEvidence.set(dependency.evidenceId, [
      ...(dependenciesByEvidence.get(dependency.evidenceId) ?? []),
      dependency,
    ]);
  }
  const relationshipDraftKeys = new Set(
    relationshipDrafts.map(
      (draft) => `${draft.sourceComponentId}\0${draft.targetComponentId}\0${draft.evidenceId}`,
    ),
  );
  for (const [evidenceId, dependencies] of dependenciesByEvidence) {
    for (const dependency of dependencies) {
      const sourceComponentId =
        (dependency.sourceSymbolId === undefined
          ? undefined
          : roleBySymbol.get(dependency.sourceSymbolId)?.[0]?.id) ??
        primaryByFile.get(dependency.sourceFileId);
      const targetComponentId =
        (dependency.targetSymbolId === undefined
          ? undefined
          : roleBySymbol.get(dependency.targetSymbolId)?.[0]?.id) ??
        (dependency.targetSourceFileId === undefined
          ? undefined
          : primaryByFile.get(dependency.targetSourceFileId));
      if (
        sourceComponentId === undefined ||
        targetComponentId === undefined ||
        sourceComponentId === targetComponentId
      ) {
        continue;
      }
      const key = `${sourceComponentId}\0${targetComponentId}\0${evidenceId}`;
      if (relationshipDraftKeys.has(key)) {
        continue;
      }
      relationshipDraftKeys.add(key);
      relationshipDrafts.push({
        sourceComponentId,
        targetComponentId,
        evidenceId,
        confidence: 0.93,
      });
    }
  }

  const uniqueDrafts = new Map<string, RelationshipDraft>();
  for (const draft of relationshipDrafts) {
    const key = `${draft.sourceComponentId}\0${draft.targetComponentId}\0${draft.evidenceId}`;
    if (!uniqueDrafts.has(key)) {
      uniqueDrafts.set(key, draft);
    }
  }
  return [...uniqueDrafts.values()]
    .map((draft) =>
      ArchitectureRelationshipSchema.parse({
        id: createArchitectureRelationshipId(
          analysis.repositoryId,
          draft.sourceComponentId,
          draft.targetComponentId,
          'depends-on',
          draft.evidenceId,
        ),
        repositoryId: analysis.repositoryId,
        sourceComponentId: draft.sourceComponentId,
        targetComponentId: draft.targetComponentId,
        kind: 'depends-on',
        direction: 'directed',
        confidence: draft.confidence,
        provenance: {
          kind: 'inferred',
          evidenceIds: [draft.evidenceId],
          method: 'architecture-discovery/import-dependency',
          confidence: draft.confidence,
          reason: 'A parsed import establishes a source-level dependency between the components.',
        },
        extensions: {},
      }),
    )
    .sort((left, right) => compareStrings(left.id, right.id));
}

function snapshotKey(analysis: AnalysisResult): string {
  const content = [...analysis.sourceFiles]
    .sort((left, right) => compareStrings(left.path, right.path))
    .map((file) => [file.path, file.contentDigest ?? file.id]);
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

function configurationFingerprint(
  options: ArchitectureDiscoveryOptions,
  rules: readonly ArchitectureDetectionRule[],
): string {
  const normalized = JSON.stringify({
    configurationKey: options.configurationKey ?? '',
    includeDefaultRules: options.includeDefaultRules ?? true,
    detectionRuleIds: rules.map((rule) => rule.id).sort(),
    dependencyAnalysis: {
      maxFanOut: options.dependencyAnalysis?.maxFanOut ?? 10,
      maxFanIn: options.dependencyAnalysis?.maxFanIn ?? 20,
    },
  });
  return createHash('sha256').update(normalized).digest('hex');
}

function buildFindings(
  analysisRunId: StableId,
  generatedAt: string,
  dependencyResult: ReturnType<typeof analyzeDependencies>,
  components: ReadonlyMap<StableId, ArchitectureComponent>,
  evidenceIds: ReadonlySet<StableId>,
): Finding[] {
  return dependencyResult.findings.flatMap((finding) => {
    const validEvidenceIds = sortedUnique(finding.evidenceIds.filter((id) => evidenceIds.has(id)));
    if (validEvidenceIds.length === 0) {
      return [];
    }
    const subjects = finding.subjectIds.filter((id) => components.has(id));
    if (subjects.length === 0) {
      return [];
    }
    const isCycle = finding.ruleId === 'dependency.circular-dependency';
    const labels = subjects.map((id) => components.get(id)?.name ?? id).sort();
    const title = isCycle
      ? 'Circular architecture dependency'
      : 'Highly coupled architecture component';
    const description = isCycle
      ? `The dependency graph contains a strongly connected component: ${labels.join(', ')}.`
      : `${labels[0]} has ${finding.metric} distinct ${finding.ruleId.endsWith('fan-in') ? 'incoming' : 'outgoing'} dependencies, above the configured threshold of ${finding.threshold}.`;
    return [
      FindingSchema.parse({
        id: createFindingId(analysisRunId, finding.ruleId, subjects, validEvidenceIds),
        analysisRunId,
        ruleId: finding.ruleId,
        category: 'architecture',
        severity: finding.severity,
        confidence: isCycle ? 1 : 0.9,
        title,
        description,
        status: 'open',
        subjectIds: subjects,
        evidenceIds: validEvidenceIds,
        createdAt: generatedAt,
        extensions: {
          'arch-intelligence:dependency-analysis': {
            metric: finding.metric,
            threshold: finding.threshold,
          },
        },
      }),
    ];
  });
}

export function discoverArchitecture(
  input: AnalysisResult,
  options: ArchitectureDiscoveryOptions = {},
): ArchitectureDiscoveryResult {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const sanitized = sanitizeAnalysis(input);
  const analysis = sanitized.analysis;
  const rules = [
    ...(options.includeDefaultRules === false ? [] : createDefaultArchitectureDetectionRules()),
    ...(options.detectionRules ?? []),
  ];
  validateRules(rules);
  const detections = collectDetections(analysis, rules, sanitized.diagnostics);
  const componentList = createComponents(analysis.repositoryId, detections, sanitized.diagnostics);
  const components = new Map(componentList.map((component) => [component.id, component]));
  const relationships = createRelationships(analysis, components, options, sanitized.diagnostics);

  const snapshot = snapshotKey(analysis);
  const fingerprint = configurationFingerprint(options, rules);
  const graphKey = createHash('sha256')
    .update(JSON.stringify([snapshot, fingerprint]))
    .digest('hex');
  const graph = ArchitectureGraphSchema.parse({
    schemaVersion: 1,
    id: createArchitectureGraphId(analysis.repositoryId, graphKey, ARCHITECTURE_DISCOVERY_VERSION),
    repositoryId: analysis.repositoryId,
    ...(options.revision === undefined ? {} : { revision: options.revision }),
    generatedAt,
    sourceFiles: analysis.sourceFiles,
    symbols: analysis.symbols,
    components: [...components.values()].sort((left, right) => compareStrings(left.id, right.id)),
    relationships,
    evidence: analysis.evidence,
    extensions: {
      'arch-intelligence:discovery': {
        engineVersion: ARCHITECTURE_DISCOVERY_VERSION,
        snapshotKey: snapshot,
        configurationFingerprint: fingerprint,
      },
    },
  });

  const dependencyEdges: DependencyEdge[] = relationships.flatMap((relationship) => {
    const evidenceId = relationship.provenance.evidenceIds[0];
    return evidenceId === undefined
      ? []
      : [
          {
            sourceId: relationship.sourceComponentId,
            targetId: relationship.targetComponentId,
            evidenceId,
          },
        ];
  });
  const dependencyAnalysis = analyzeDependencies(
    {
      nodes: graph.components.map((component) => ({ id: component.id, name: component.name })),
      edges: dependencyEdges,
      evidenceIds: new Set(graph.evidence.map((item) => item.id)),
    },
    options.dependencyAnalysis,
  );
  for (const diagnostic of dependencyAnalysis.diagnostics) {
    sanitized.diagnostics.push({
      code: diagnostic.code,
      severity: 'warning',
      message: diagnostic.message,
    });
  }

  const analysisRunId = createAnalysisRunId(
    analysis.repositoryId,
    snapshot,
    fingerprint,
    'architecture-discovery',
  );
  const findings = buildFindings(
    analysisRunId,
    generatedAt,
    dependencyAnalysis,
    components,
    new Set(graph.evidence.map((item) => item.id)),
  ).sort((left, right) => compareStrings(left.id, right.id));
  const fileIdByPath = new Map(analysis.sourceFiles.map((file) => [file.path, file.id]));
  const diagnostics = sanitized.diagnostics
    .map((diagnostic) => {
      if (diagnostic.sourceFileId !== undefined) {
        return diagnostic;
      }
      if (diagnostic.path === undefined) {
        return diagnostic;
      }
      const sourceFileId = fileIdByPath.get(diagnostic.path);
      return sourceFileId === undefined ? diagnostic : { ...diagnostic, sourceFileId };
    })
    .sort((left, right) => {
      const leftKey = `${left.path ?? ''}\0${left.code}\0${left.message}`;
      const rightKey = `${right.path ?? ''}\0${right.code}\0${right.message}`;
      return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
    });
  const analysisRun = AnalysisRunSchema.parse({
    id: analysisRunId,
    repositoryId: analysis.repositoryId,
    snapshotKey: snapshot,
    status: diagnostics.some((diagnostic) => diagnostic.severity !== 'info')
      ? 'partial'
      : 'completed',
    startedAt: generatedAt,
    finishedAt: generatedAt,
    analyzerVersions: {
      'code-analyzer': ANALYZER_VERSION,
      'architecture-discovery': ARCHITECTURE_DISCOVERY_VERSION,
      'dependency-analyzer': DEPENDENCY_ANALYZER_VERSION,
    },
    statistics: {
      filesDiscovered: analysis.sourceFiles.length,
      filesAnalyzed: analysis.sourceFiles.length,
      symbolsDiscovered: analysis.symbols.length,
      componentsDiscovered: graph.components.length,
      relationshipsDiscovered: graph.relationships.length,
    },
    diagnostics: diagnostics.map(({ code, severity, message, sourceFileId }) => ({
      code,
      severity,
      message,
      ...(sourceFileId === undefined ? {} : { sourceFileId }),
    })),
    extensions: {},
  });

  return {
    graph,
    analysisRun,
    findings,
    diagnostics,
    dependencyAnalysis,
    evidence: graph.evidence,
    metrics: {
      sourceFilesAccepted: graph.sourceFiles.length,
      symbolsAccepted: graph.symbols.length,
      evidenceAccepted: graph.evidence.length,
      componentsDiscovered: graph.components.length,
      relationshipsDiscovered: graph.relationships.length,
      findingsDiscovered: findings.length,
    },
  };
}
