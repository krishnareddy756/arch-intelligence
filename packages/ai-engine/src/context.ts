import type { ArchitectureGraph, Evidence, Finding, StableId } from '@arch-intelligence/contracts';
import { AIEngineError } from './types.js';
import type { InternalPreparedContext } from './types.js';

interface ContextCandidate {
  priority: number;
  record: Record<string, unknown>;
  evidenceIds: StableId[];
  referencedIds: StableId[];
  serialized: string;
  relevance: number;
  required: boolean;
}

function uniqueIds(values: readonly StableId[]): StableId[] {
  return [...new Set(values)].sort();
}

function relevanceScore(serialized: string, queryTerms: readonly string[]): number {
  const normalized = serialized.toLowerCase();
  return queryTerms.reduce((score, term) => score + (normalized.includes(term) ? 1 : 0), 0);
}

function evidenceFor(
  evidenceById: ReadonlyMap<StableId, Evidence>,
  evidenceIds: readonly StableId[],
): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = [];
  for (const id of uniqueIds(evidenceIds)) {
    const item = evidenceById.get(id);
    if (item !== undefined) {
      result.push({
        id: item.id,
        locator: item.locator,
        extractorId: item.extractorId,
        ...(item.contentDigest === undefined ? {} : { contentDigest: item.contentDigest }),
      });
    }
  }
  return result;
}

function referencedIds(record: Record<string, unknown>): StableId[] {
  const ids = [
    record.id,
    record.sourceComponentId,
    record.targetComponentId,
    ...(Array.isArray(record.sourceFileIds) ? record.sourceFileIds : []),
    ...(Array.isArray(record.symbolIds) ? record.symbolIds : []),
    ...(Array.isArray(record.subjectIds) ? record.subjectIds : []),
  ];
  return ids.filter((id): id is StableId => typeof id === 'string');
}

function makeCandidate(
  priority: number,
  record: Record<string, unknown>,
  evidenceIds: readonly StableId[],
  queryTerms: readonly string[],
  requiredIds: readonly StableId[],
): ContextCandidate {
  const normalizedEvidenceIds = uniqueIds(evidenceIds);
  const serialized = JSON.stringify(record);
  return {
    priority,
    record,
    evidenceIds: normalizedEvidenceIds,
    referencedIds: referencedIds(record),
    serialized,
    relevance: relevanceScore(serialized, queryTerms),
    required: requiredIds.some((id) => referencedIds(record).includes(id)),
  };
}

function candidatesForGraph(
  graph: ArchitectureGraph,
  graphIndex: number,
  evidenceById: ReadonlyMap<StableId, Evidence>,
  queryTerms: readonly string[],
  requiredIds: readonly StableId[],
): ContextCandidate[] {
  const candidates: ContextCandidate[] = [
    makeCandidate(
      0,
      {
        type: 'snapshot',
        graphIndex,
        graphId: graph.id,
        repositoryId: graph.repositoryId,
        revision: graph.revision ?? null,
        sourceFileCount: graph.sourceFiles.length,
        symbolCount: graph.symbols.length,
        componentCount: graph.components.length,
        relationshipCount: graph.relationships.length,
      },
      [],
      queryTerms,
      requiredIds,
    ),
  ];
  const fileById = new Map(graph.sourceFiles.map((file) => [file.id, file]));
  const fileEvidenceById = new Map<StableId, StableId[]>();
  for (const item of graph.evidence) {
    if (item.locator.kind === 'source-file') {
      const ids = fileEvidenceById.get(item.locator.sourceFileId) ?? [];
      ids.push(item.id);
      fileEvidenceById.set(item.locator.sourceFileId, ids);
    }
  }

  for (const component of graph.components) {
    candidates.push(
      makeCandidate(
        1,
        {
          type: 'component',
          graphIndex,
          id: component.id,
          name: component.name,
          kind: component.kind,
          ...(component.description === undefined ? {} : { description: component.description }),
          sourceFileIds: component.sourceFileIds,
          sourcePaths: component.sourceFileIds
            .map((id) => fileById.get(id)?.path)
            .filter((item): item is string => item !== undefined),
          symbolIds: component.symbolIds,
          tags: component.tags,
          provenance: {
            kind: component.provenance.kind,
            confidence: component.provenance.confidence ?? null,
            evidenceIds: component.provenance.evidenceIds,
          },
        },
        component.provenance.evidenceIds,
        queryTerms,
        requiredIds,
      ),
    );
  }
  for (const relationship of graph.relationships) {
    candidates.push(
      makeCandidate(
        2,
        {
          type: 'relationship',
          graphIndex,
          id: relationship.id,
          sourceComponentId: relationship.sourceComponentId,
          targetComponentId: relationship.targetComponentId,
          kind: relationship.kind,
          direction: relationship.direction,
          confidence: relationship.confidence ?? null,
          provenance: {
            kind: relationship.provenance.kind,
            confidence: relationship.provenance.confidence ?? null,
            evidenceIds: relationship.provenance.evidenceIds,
          },
        },
        relationship.provenance.evidenceIds,
        queryTerms,
        requiredIds,
      ),
    );
  }
  for (const symbol of graph.symbols) {
    candidates.push(
      makeCandidate(
        4,
        {
          type: 'symbol',
          graphIndex,
          id: symbol.id,
          name: symbol.name,
          qualifiedName: symbol.qualifiedName,
          kind: symbol.kind,
          languageId: symbol.languageId,
          sourceFileId: symbol.sourceFileId,
          sourcePath: fileById.get(symbol.sourceFileId)?.path ?? null,
          range: symbol.range,
          provenance: {
            kind: symbol.provenance.kind,
            confidence: symbol.provenance.confidence ?? null,
            evidenceIds: symbol.provenance.evidenceIds,
          },
        },
        symbol.provenance.evidenceIds,
        queryTerms,
        requiredIds,
      ),
    );
  }
  for (const file of graph.sourceFiles) {
    const fileEvidenceIds = fileEvidenceById.get(file.id) ?? [];
    candidates.push(
      makeCandidate(
        5,
        {
          type: 'source-file',
          graphIndex,
          id: file.id,
          path: file.path,
          languageId: file.languageId,
          sizeBytes: file.sizeBytes,
          ...(file.contentDigest === undefined ? {} : { contentDigest: file.contentDigest }),
          evidenceIds: fileEvidenceIds,
        },
        fileEvidenceIds,
        queryTerms,
        requiredIds,
      ),
    );
  }
  return candidates;
}

export function prepareArchitectureContext(
  graphs: readonly ArchitectureGraph[],
  findings: readonly Finding[],
  question: string,
  tokenBudget: number,
  requiredIds: readonly StableId[] = [],
): InternalPreparedContext {
  const snapshots = graphs.map((graph, graphIndex) => ({
    graphIndex,
    graphId: graph.id,
    repositoryId: graph.repositoryId,
    revision: graph.revision ?? null,
  }));
  const evidenceById = new Map<StableId, Evidence>();
  for (const graph of graphs) {
    for (const evidence of graph.evidence) {
      evidenceById.set(evidence.id, evidence);
    }
  }
  const queryTerms = [...new Set(question.toLowerCase().match(/[a-z0-9_-]{2,}/g) ?? [])].sort();
  const candidates = graphs.flatMap((graph, graphIndex) =>
    candidatesForGraph(graph, graphIndex, evidenceById, queryTerms, requiredIds),
  );
  for (const finding of findings) {
    candidates.push(
      makeCandidate(
        3,
        {
          type: 'finding',
          id: finding.id,
          ruleId: finding.ruleId,
          category: finding.category,
          severity: finding.severity,
          confidence: finding.confidence ?? null,
          title: finding.title,
          description: finding.description,
          subjectIds: finding.subjectIds,
          evidenceIds: finding.evidenceIds,
        },
        finding.evidenceIds,
        queryTerms,
        requiredIds,
      ),
    );
  }
  candidates.sort((left, right) => {
    if (left.required !== right.required) {
      return left.required ? -1 : 1;
    }
    if (left.relevance !== right.relevance) {
      return right.relevance - left.relevance;
    }
    if (left.priority !== right.priority) {
      return left.priority - right.priority;
    }
    return left.serialized < right.serialized ? -1 : left.serialized > right.serialized ? 1 : 0;
  });

  const selected: ContextCandidate[] = [];
  const includedEvidenceIds = new Set<StableId>();
  let serializedCharacters = JSON.stringify({ snapshots, items: [], evidence: [] }).length;
  let estimatedTokens = Math.ceil((serializedCharacters * 1.2 + 256) / 4);
  if (estimatedTokens > tokenBudget) {
    throw new AIEngineError(
      'CONTEXT_BUDGET_EXCEEDED',
      'The context token budget is too small for architecture snapshot metadata.',
    );
  }

  let omittedItems = 0;
  for (const candidate of candidates) {
    const newEvidenceIds = candidate.evidenceIds.filter(
      (id) => !includedEvidenceIds.has(id) && evidenceById.has(id),
    );
    const additionalCharacters =
      candidate.serialized.length +
      2 +
      evidenceFor(evidenceById, newEvidenceIds)
        .map((item) => JSON.stringify(item).length + 2)
        .reduce((total, size) => total + size, 0);
    const nextEstimatedTokens = Math.ceil(
      ((serializedCharacters + additionalCharacters) * 1.2 + 256) / 4,
    );
    if (nextEstimatedTokens > tokenBudget) {
      omittedItems += 1;
      if (candidate.required) {
        throw new AIEngineError(
          'CONTEXT_BUDGET_EXCEEDED',
          'The context token budget cannot include the requested architecture entity.',
        );
      }
      continue;
    }
    selected.push(candidate);
    serializedCharacters += additionalCharacters;
    estimatedTokens = nextEstimatedTokens;
    for (const evidenceId of newEvidenceIds) {
      includedEvidenceIds.add(evidenceId);
    }
  }

  const missingRequired = requiredIds.filter(
    (id) => !selected.some((candidate) => candidate.referencedIds.includes(id)),
  );
  if (missingRequired.length > 0) {
    throw new AIEngineError(
      'INVALID_CONTEXT',
      'The requested architecture entity is unavailable in the prepared context.',
    );
  }
  const includedEvidence = evidenceFor(evidenceById, [...includedEvidenceIds]);
  const promptText = JSON.stringify({
    snapshots,
    items: selected.map((candidate) => candidate.record),
    evidence: includedEvidence,
  });
  return {
    promptText,
    includedEvidenceIds: [...includedEvidenceIds].sort(),
    omittedItems,
    estimatedTokens,
  };
}
