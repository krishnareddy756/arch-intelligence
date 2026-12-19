import {
  DOMAIN_SCHEMA_VERSION,
  type ArchitectureComponent,
  type ArchitectureGraph,
  type ArchitectureRelationship,
  type CodeSymbol,
  type Evidence,
  type SourceFile,
} from '@arch-intelligence/contracts';
import {
  createArchitectureComponentId,
  createArchitectureGraphId,
  createArchitectureRelationshipId,
  createCodeSymbolId,
  createEvidenceId,
  createRepositoryId,
  createSourceFileId,
} from '@arch-intelligence/core';

const repositoryId = createRepositoryId('fixture:arch-intelligence-visualization');
const generatedAt = '2026-01-15T12:00:00.000Z';

const fileDefinitions = [
  { path: 'examples/web/client.ts', languageId: 'typescript', sizeBytes: 840 },
  { path: 'examples/api/routes.ts', languageId: 'typescript', sizeBytes: 1_240 },
  { path: 'examples/orders/service.ts', languageId: 'typescript', sizeBytes: 1_680 },
  { path: 'examples/orders/store.ts', languageId: 'typescript', sizeBytes: 920 },
  { path: 'examples/assistant/provider.ts', languageId: 'typescript', sizeBytes: 710 },
] as const;

const sourceFiles: SourceFile[] = fileDefinitions.map((file) => ({
  id: createSourceFileId(repositoryId, file.path),
  repositoryId,
  path: file.path,
  languageId: file.languageId,
  sizeBytes: file.sizeBytes,
}));

const evidence: Evidence[] = sourceFiles.map((sourceFile, index) => ({
  id: createEvidenceId(sourceFile.id, 'illustrative-fixture'),
  locator: {
    kind: 'source-range',
    sourceFileId: sourceFile.id,
    range: {
      start: { line: index * 6 + 1, column: 0 },
      end: { line: index * 6 + 4, column: 1 },
    },
  },
  extractorId: 'illustrative-fixture',
  capturedAt: generatedAt,
  extensions: {},
}));

const componentDefinitions = [
  { name: 'Browser client', kind: 'client', path: fileDefinitions[0].path, tag: 'ui' },
  { name: 'HTTP API', kind: 'service', path: fileDefinitions[1].path, tag: 'http' },
  { name: 'Orders service', kind: 'service', path: fileDefinitions[2].path, tag: 'domain' },
  { name: 'Orders store', kind: 'repository', path: fileDefinitions[3].path, tag: 'persistence' },
  {
    name: 'Model provider',
    kind: 'external-integration',
    path: fileDefinitions[4].path,
    tag: 'optional',
  },
] as const;

const components: ArchitectureComponent[] = componentDefinitions.map((definition) => {
  const sourceFile = sourceFiles.find((file) => file.path === definition.path);
  const sourceEvidence = evidence.find(
    (item) => item.locator.kind === 'source-range' && item.locator.sourceFileId === sourceFile?.id,
  );
  if (sourceFile === undefined || sourceEvidence === undefined) {
    throw new Error('Illustrative graph fixture references missing source metadata.');
  }
  return {
    id: createArchitectureComponentId(repositoryId, definition.kind, definition.name),
    repositoryId,
    name: definition.name,
    kind: definition.kind,
    description: `Illustrative ${definition.kind} in the local visualization fixture.`,
    sourceFileIds: [sourceFile.id],
    symbolIds: [],
    tags: [definition.tag],
    provenance: {
      kind: 'observed',
      evidenceIds: [sourceEvidence.id],
      method: 'controlled-example-data',
      reason: 'This example graph is authored for the visualization preview.',
    },
    extensions: {},
  };
});

const symbolDefinitions = [
  { name: 'WebClient', kind: 'class', componentName: 'Browser client', fileIndex: 0 },
  { name: 'ApiRoutes', kind: 'class', componentName: 'HTTP API', fileIndex: 1 },
  { name: 'OrdersService', kind: 'class', componentName: 'Orders service', fileIndex: 2 },
  { name: 'OrdersStore', kind: 'class', componentName: 'Orders store', fileIndex: 3 },
  { name: 'ModelClient', kind: 'class', componentName: 'Model provider', fileIndex: 4 },
] as const;

const symbols: CodeSymbol[] = symbolDefinitions.map((definition, index) => {
  const sourceFile = sourceFiles[definition.fileIndex];
  const sourceEvidence = evidence[definition.fileIndex];
  if (sourceFile === undefined || sourceEvidence === undefined) {
    throw new Error('Illustrative graph fixture references a missing symbol source.');
  }
  return {
    id: createCodeSymbolId(sourceFile.id, 'typescript', definition.name, definition.kind),
    repositoryId,
    sourceFileId: sourceFile.id,
    languageId: 'typescript',
    kind: definition.kind,
    name: definition.name,
    qualifiedName: definition.name,
    range: {
      start: { line: index * 6 + 1, column: 0 },
      end: { line: index * 6 + 4, column: 1 },
    },
    provenance: {
      kind: 'observed',
      evidenceIds: [sourceEvidence.id],
      method: 'controlled-example-data',
    },
    extensions: {},
  };
});

for (const definition of symbolDefinitions) {
  const component = components.find((item) => item.name === definition.componentName);
  const symbol = symbols.find((item) => item.name === definition.name);
  if (component !== undefined && symbol !== undefined) {
    component.symbolIds = [symbol.id];
  }
}

const relationshipDefinitions = [
  { source: 'Browser client', target: 'HTTP API', kind: 'calls', evidenceIndex: 0 },
  { source: 'HTTP API', target: 'Orders service', kind: 'routes to', evidenceIndex: 1 },
  { source: 'Orders service', target: 'Orders store', kind: 'reads and writes', evidenceIndex: 2 },
  { source: 'HTTP API', target: 'Model provider', kind: 'optionally requests', evidenceIndex: 1 },
] as const;

const relationships: ArchitectureRelationship[] = relationshipDefinitions.map((definition) => {
  const source = components.find((component) => component.name === definition.source);
  const target = components.find((component) => component.name === definition.target);
  const supportingEvidence = evidence[definition.evidenceIndex];
  if (source === undefined || target === undefined || supportingEvidence === undefined) {
    throw new Error('Illustrative graph fixture contains an incomplete relationship.');
  }
  return {
    id: createArchitectureRelationshipId(
      repositoryId,
      source.id,
      target.id,
      definition.kind,
      'illustrative-fixture',
    ),
    repositoryId,
    sourceComponentId: source.id,
    targetComponentId: target.id,
    kind: definition.kind,
    direction: 'directed',
    provenance: {
      kind: 'observed',
      evidenceIds: [supportingEvidence.id],
      method: 'controlled-example-data',
    },
    extensions: {},
  };
});

export const demoGraph: ArchitectureGraph = {
  schemaVersion: DOMAIN_SCHEMA_VERSION,
  id: createArchitectureGraphId(repositoryId, 'visualization-preview', 'fixture-v1'),
  repositoryId,
  revision: 'illustrative-v1',
  generatedAt,
  sourceFiles,
  symbols,
  components,
  relationships,
  evidence,
  extensions: { 'demo:fixture': true },
};

export const demoSequence = {
  title: 'Illustrative order request',
  participants: [
    { id: 'browser', label: 'Browser client' },
    { id: 'api', label: 'HTTP API' },
    { id: 'service', label: 'Orders service' },
  ],
  messages: [
    { from: 'browser', to: 'api', label: 'GET /orders' },
    { from: 'api', to: 'service', label: 'list orders' },
    { from: 'service', to: 'api', label: 'order list' },
  ],
};

export const demoRagWorkflow = {
  title: 'Illustrative RAG workflow',
  steps: [
    { id: 'question', label: 'User question', kind: 'input' },
    { id: 'retrieve', label: 'Retrieve context', kind: 'retrieval' },
    { id: 'ground', label: 'Ground response', kind: 'context' },
    { id: 'answer', label: 'Return answer', kind: 'output' },
  ],
  transitions: [
    { from: 'question', to: 'retrieve' },
    { from: 'retrieve', to: 'ground', label: 'retrieved context' },
    { from: 'ground', to: 'answer' },
  ],
};

export const demoAgentWorkflow = {
  title: 'Illustrative agent workflow',
  steps: [
    { id: 'request', label: 'User request', kind: 'input' },
    { id: 'plan', label: 'Plan task', kind: 'planning' },
    { id: 'tool', label: 'Request tool action', kind: 'tool' },
    { id: 'review', label: 'Review result', kind: 'review' },
  ],
  transitions: [
    { from: 'request', to: 'plan' },
    { from: 'plan', to: 'tool' },
    { from: 'tool', to: 'review' },
  ],
};
