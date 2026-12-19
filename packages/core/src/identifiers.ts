import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { EntityIdKind, StableId } from '@arch-intelligence/contracts';

const validIdKinds = new Set<string>([
  'repository',
  'source-file',
  'code-symbol',
  'architecture-component',
  'architecture-relationship',
  'architecture-graph',
  'diagram',
  'diagram-node',
  'diagram-edge',
  'analysis-run',
  'finding',
  'evidence',
]);

export function createStableId(kind: EntityIdKind, identityParts: readonly string[]): StableId {
  if (!validIdKinds.has(kind)) {
    throw new TypeError(`Unsupported identifier namespace: ${String(kind)}`);
  }
  if (identityParts.length === 0 || identityParts.some((part) => part.trim().length === 0)) {
    throw new TypeError('Stable identifiers require non-empty identity parts.');
  }

  const canonicalIdentity = JSON.stringify([
    kind,
    identityParts.map((part) => part.normalize('NFC')),
  ]);
  const digest = bytesToHex(sha256(utf8ToBytes(canonicalIdentity)));
  return `${kind}_${digest}`;
}

export function normalizeRepositoryPath(path: string): string {
  if (path.includes('\0')) {
    throw new TypeError('Repository paths must not contain a null character.');
  }

  const normalizedPath = path.normalize('NFC').replace(/\\/g, '/');
  if (normalizedPath.startsWith('/') || /^[a-z]:/i.test(normalizedPath)) {
    throw new TypeError('Repository paths must be relative to the repository root.');
  }

  const segments = normalizedPath.split('/');
  if (segments.some((segment) => segment === '..')) {
    throw new TypeError('Repository paths must not traverse above the repository root.');
  }

  const canonicalPath = segments.filter((segment) => segment !== '' && segment !== '.').join('/');
  if (canonicalPath.length === 0) {
    throw new TypeError('Repository paths must identify a file.');
  }

  return canonicalPath;
}

export function createRepositoryId(identityKey: string): StableId {
  return createStableId('repository', [identityKey]);
}

export function createSourceFileId(repositoryId: StableId, path: string): StableId {
  return createStableId('source-file', [repositoryId, normalizeRepositoryPath(path)]);
}

export function createCodeSymbolId(
  sourceFileId: StableId,
  languageId: string,
  qualifiedName: string,
  symbolKind: string,
): StableId {
  return createStableId('code-symbol', [
    sourceFileId,
    languageId.normalize('NFC').toLowerCase(),
    qualifiedName.normalize('NFC'),
    symbolKind.normalize('NFC'),
  ]);
}

export function createArchitectureComponentId(
  repositoryId: StableId,
  componentKind: string,
  qualifiedName: string,
): StableId {
  return createStableId('architecture-component', [
    repositoryId,
    componentKind.normalize('NFC'),
    qualifiedName.normalize('NFC'),
  ]);
}

export function createArchitectureRelationshipId(
  repositoryId: StableId,
  sourceComponentId: StableId,
  targetComponentId: StableId,
  relationshipKind: string,
  discriminator = 'default',
): StableId {
  return createStableId('architecture-relationship', [
    repositoryId,
    sourceComponentId,
    targetComponentId,
    relationshipKind.normalize('NFC'),
    discriminator.normalize('NFC'),
  ]);
}

export function createArchitectureGraphId(
  repositoryId: StableId,
  snapshotKey: string,
  analyzerVersion: string,
): StableId {
  return createStableId('architecture-graph', [repositoryId, snapshotKey, analyzerVersion]);
}

export function createDiagramId(graphId: StableId, diagramType: string, viewKey: string): StableId {
  return createStableId('diagram', [graphId, diagramType, viewKey]);
}

export function createAnalysisRunId(
  repositoryId: StableId,
  snapshotKey: string,
  configurationFingerprint: string,
  runKey: string,
): StableId {
  return createStableId('analysis-run', [
    repositoryId,
    snapshotKey,
    configurationFingerprint,
    runKey,
  ]);
}

function sortedUnique(parts: readonly StableId[], label: string): string[] {
  if (parts.length === 0) {
    throw new TypeError(`${label} requires at least one identifier.`);
  }
  if (new Set(parts).size !== parts.length) {
    throw new TypeError(`${label} identifiers must be unique.`);
  }
  return [...parts].sort();
}

export function createDiagramNodeId(
  diagramId: StableId,
  componentIds: readonly StableId[],
): StableId {
  return createStableId('diagram-node', [
    diagramId,
    JSON.stringify(sortedUnique(componentIds, 'Node')),
  ]);
}

export function createDiagramEdgeId(
  diagramId: StableId,
  relationshipIds: readonly StableId[],
): StableId {
  return createStableId('diagram-edge', [
    diagramId,
    JSON.stringify(sortedUnique(relationshipIds, 'Edge')),
  ]);
}

export function createEvidenceId(
  locatorKey: string,
  extractorId: string,
  contentDigest = 'no-content-digest',
): StableId {
  return createStableId('evidence', [locatorKey, extractorId, contentDigest]);
}

export function createFindingId(
  analysisRunId: StableId,
  ruleId: string,
  subjectIds: readonly StableId[],
  evidenceIds: readonly StableId[],
): StableId {
  if (new Set(subjectIds).size !== subjectIds.length) {
    throw new TypeError('Finding subject identifiers must be unique.');
  }

  return createStableId('finding', [
    analysisRunId,
    ruleId,
    JSON.stringify([...new Set(subjectIds)].sort()),
    JSON.stringify(sortedUnique(evidenceIds, 'Finding evidence')),
  ]);
}
