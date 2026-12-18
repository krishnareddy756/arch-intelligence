import { z } from 'zod';
import {
  ConfidenceSchema,
  DOMAIN_SCHEMA_VERSION,
  ExtensionsSchema,
  idSchemaFor,
  LanguageIdSchema,
  RepositoryPathSchema,
  Sha256Schema,
  SourceRangeSchema,
  StableIdSchema,
  TimestampSchema,
} from './primitives.js';

const nonEmptyStringSchema = z.string().trim().min(1);
const uniqueStableIdsSchema = z
  .array(StableIdSchema)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: 'Identifiers must be unique.',
  });

export const RepositorySourceSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('local'),
      workspaceKey: nonEmptyStringSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('git'),
      provider: nonEmptyStringSchema,
      repositoryUrl: z.string().url(),
      revision: nonEmptyStringSchema,
      commitSha: z
        .string()
        .regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i)
        .optional(),
    })
    .strict(),
]);

export const RepositorySchema = z
  .object({
    id: idSchemaFor('repository'),
    name: nonEmptyStringSchema,
    source: RepositorySourceSchema,
    defaultBranch: nonEmptyStringSchema.optional(),
    createdAt: TimestampSchema,
    extensions: ExtensionsSchema,
  })
  .strict();

export const SourceFileSchema = z
  .object({
    id: idSchemaFor('source-file'),
    repositoryId: idSchemaFor('repository'),
    path: RepositoryPathSchema,
    languageId: LanguageIdSchema,
    sizeBytes: z.number().int().nonnegative(),
    contentDigest: Sha256Schema.optional(),
    mediaType: nonEmptyStringSchema.optional(),
  })
  .strict();

export const EvidenceLocatorSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('source-range'),
      sourceFileId: idSchemaFor('source-file'),
      range: SourceRangeSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('source-file'),
      sourceFileId: idSchemaFor('source-file'),
    })
    .strict(),
  z
    .object({
      kind: z.literal('git-revision'),
      revision: nonEmptyStringSchema,
      path: RepositoryPathSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('external-reference'),
      uri: z.string().url(),
      retrievedAt: TimestampSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('user-input'),
      field: nonEmptyStringSchema.optional(),
    })
    .strict(),
]);

export const EvidenceSchema = z
  .object({
    id: idSchemaFor('evidence'),
    locator: EvidenceLocatorSchema,
    extractorId: nonEmptyStringSchema,
    capturedAt: TimestampSchema,
    contentDigest: Sha256Schema.optional(),
    extensions: ExtensionsSchema,
  })
  .strict();

export const ProvenanceSchema = z
  .object({
    kind: z.enum(['observed', 'inferred', 'user-authored', 'unknown']),
    evidenceIds: z.array(idSchemaFor('evidence')).default([]),
    method: nonEmptyStringSchema,
    confidence: ConfidenceSchema.optional(),
    reason: nonEmptyStringSchema.optional(),
  })
  .strict()
  .superRefine((provenance, context) => {
    if (new Set(provenance.evidenceIds).size !== provenance.evidenceIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['evidenceIds'],
        message: 'Evidence identifiers must be unique.',
      });
    }

    if (
      (provenance.kind === 'observed' || provenance.kind === 'inferred') &&
      provenance.evidenceIds.length === 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['evidenceIds'],
        message: `${provenance.kind} provenance requires at least one evidence reference.`,
      });
    }

    if (provenance.kind === 'inferred' && provenance.confidence === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['confidence'],
        message: 'Inferred provenance requires a confidence value.',
      });
    }

    if (provenance.kind === 'unknown' && provenance.reason === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Unknown provenance requires an explanation.',
      });
    }
  });

export const CodeSymbolSchema = z
  .object({
    id: idSchemaFor('code-symbol'),
    repositoryId: idSchemaFor('repository'),
    sourceFileId: idSchemaFor('source-file'),
    languageId: LanguageIdSchema,
    kind: nonEmptyStringSchema,
    name: nonEmptyStringSchema,
    qualifiedName: nonEmptyStringSchema,
    range: SourceRangeSchema,
    provenance: ProvenanceSchema,
    extensions: ExtensionsSchema,
  })
  .strict();

export const ArchitectureComponentSchema = z
  .object({
    id: idSchemaFor('architecture-component'),
    repositoryId: idSchemaFor('repository'),
    name: nonEmptyStringSchema,
    kind: nonEmptyStringSchema,
    description: nonEmptyStringSchema.optional(),
    sourceFileIds: uniqueStableIdsSchema.default([]),
    symbolIds: uniqueStableIdsSchema.default([]),
    tags: z.array(nonEmptyStringSchema).default([]),
    provenance: ProvenanceSchema,
    extensions: ExtensionsSchema,
  })
  .strict();

export const ArchitectureRelationshipSchema = z
  .object({
    id: idSchemaFor('architecture-relationship'),
    repositoryId: idSchemaFor('repository'),
    sourceComponentId: idSchemaFor('architecture-component'),
    targetComponentId: idSchemaFor('architecture-component'),
    kind: nonEmptyStringSchema,
    direction: z.enum(['directed', 'undirected']),
    confidence: ConfidenceSchema.optional(),
    provenance: ProvenanceSchema,
    extensions: ExtensionsSchema,
  })
  .strict();

const diagnosticSchema = z
  .object({
    code: nonEmptyStringSchema,
    severity: z.enum(['info', 'warning', 'error']),
    message: nonEmptyStringSchema,
    sourceFileId: idSchemaFor('source-file').optional(),
  })
  .strict();

const analysisStatisticsSchema = z
  .object({
    filesDiscovered: z.number().int().nonnegative(),
    filesAnalyzed: z.number().int().nonnegative(),
    symbolsDiscovered: z.number().int().nonnegative(),
    componentsDiscovered: z.number().int().nonnegative(),
    relationshipsDiscovered: z.number().int().nonnegative(),
  })
  .strict();

export const AnalysisRunSchema = z
  .object({
    id: idSchemaFor('analysis-run'),
    repositoryId: idSchemaFor('repository'),
    snapshotKey: nonEmptyStringSchema,
    status: z.enum(['running', 'completed', 'partial', 'failed', 'cancelled']),
    startedAt: TimestampSchema,
    finishedAt: TimestampSchema.optional(),
    analyzerVersions: z.record(z.string().min(1), nonEmptyStringSchema).default({}),
    statistics: analysisStatisticsSchema,
    diagnostics: z.array(diagnosticSchema).default([]),
    extensions: ExtensionsSchema,
  })
  .strict()
  .superRefine((run, context) => {
    if (run.status === 'running' && run.finishedAt !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['finishedAt'],
        message: 'A running analysis must not have a finish timestamp.',
      });
    }

    if (run.status !== 'running' && run.finishedAt === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['finishedAt'],
        message: 'A terminal analysis status requires a finish timestamp.',
      });
    }

    if (run.finishedAt !== undefined && Date.parse(run.finishedAt) < Date.parse(run.startedAt)) {
      context.addIssue({
        code: 'custom',
        path: ['finishedAt'],
        message: 'Finish timestamp must not precede start timestamp.',
      });
    }
  });

export const FindingSchema = z
  .object({
    id: idSchemaFor('finding'),
    analysisRunId: idSchemaFor('analysis-run'),
    ruleId: nonEmptyStringSchema,
    category: nonEmptyStringSchema,
    severity: z.enum(['info', 'low', 'medium', 'high', 'critical', 'unknown']),
    confidence: ConfidenceSchema.optional(),
    title: nonEmptyStringSchema,
    description: nonEmptyStringSchema,
    status: z.enum(['open', 'acknowledged', 'dismissed', 'resolved']),
    subjectIds: uniqueStableIdsSchema.default([]),
    evidenceIds: z.array(idSchemaFor('evidence')).min(1),
    createdAt: TimestampSchema,
    extensions: ExtensionsSchema,
  })
  .strict();

export const ArchitectureGraphSchema = z
  .object({
    schemaVersion: z.literal(DOMAIN_SCHEMA_VERSION),
    id: idSchemaFor('architecture-graph'),
    repositoryId: idSchemaFor('repository'),
    revision: nonEmptyStringSchema.optional(),
    generatedAt: TimestampSchema,
    sourceFiles: z.array(SourceFileSchema).default([]),
    symbols: z.array(CodeSymbolSchema).default([]),
    components: z.array(ArchitectureComponentSchema).default([]),
    relationships: z.array(ArchitectureRelationshipSchema).default([]),
    evidence: z.array(EvidenceSchema).default([]),
    extensions: ExtensionsSchema,
  })
  .strict()
  .superRefine((graph, context) => {
    const sourceFileIds = new Set(graph.sourceFiles.map((file) => file.id));
    const symbolIds = new Set(graph.symbols.map((symbol) => symbol.id));
    const componentIds = new Set(graph.components.map((component) => component.id));
    const evidenceIds = new Set(graph.evidence.map((evidence) => evidence.id));
    const checkUniqueIds = (
      records: readonly { id: string }[],
      path: (string | number)[],
      label: string,
    ) => {
      const seen = new Set<string>();
      records.forEach((record, index) => {
        if (seen.has(record.id)) {
          context.addIssue({
            code: 'custom',
            path: [...path, index, 'id'],
            message: `Duplicate ${label} identifier.`,
          });
        }
        seen.add(record.id);
      });
    };
    const checkProvenance = (evidenceReferences: readonly string[], path: (string | number)[]) => {
      evidenceReferences.forEach((evidenceId, index) => {
        if (!evidenceIds.has(evidenceId)) {
          context.addIssue({
            code: 'custom',
            path: [...path, index],
            message: 'Provenance references evidence that is not present in the graph.',
          });
        }
      });
    };

    checkUniqueIds(graph.sourceFiles, ['sourceFiles'], 'source file');
    checkUniqueIds(graph.symbols, ['symbols'], 'symbol');
    checkUniqueIds(graph.components, ['components'], 'component');
    checkUniqueIds(graph.relationships, ['relationships'], 'relationship');
    checkUniqueIds(graph.evidence, ['evidence'], 'evidence');

    graph.sourceFiles.forEach((file, index) => {
      if (file.repositoryId !== graph.repositoryId) {
        context.addIssue({
          code: 'custom',
          path: ['sourceFiles', index, 'repositoryId'],
          message: 'Source file belongs to a different repository.',
        });
      }
    });

    graph.symbols.forEach((symbol, index) => {
      if (symbol.repositoryId !== graph.repositoryId) {
        context.addIssue({
          code: 'custom',
          path: ['symbols', index, 'repositoryId'],
          message: 'Symbol belongs to a different repository.',
        });
      }
      if (!sourceFileIds.has(symbol.sourceFileId)) {
        context.addIssue({
          code: 'custom',
          path: ['symbols', index, 'sourceFileId'],
          message: 'Symbol references a source file that is not present in the graph.',
        });
      }
      checkProvenance(symbol.provenance.evidenceIds, [
        'symbols',
        index,
        'provenance',
        'evidenceIds',
      ]);
    });

    graph.components.forEach((component, index) => {
      if (component.repositoryId !== graph.repositoryId) {
        context.addIssue({
          code: 'custom',
          path: ['components', index, 'repositoryId'],
          message: 'Component belongs to a different repository.',
        });
      }
      component.sourceFileIds.forEach((sourceFileId, referenceIndex) => {
        if (!sourceFileIds.has(sourceFileId)) {
          context.addIssue({
            code: 'custom',
            path: ['components', index, 'sourceFileIds', referenceIndex],
            message: 'Component references a source file that is not present in the graph.',
          });
        }
      });
      component.symbolIds.forEach((symbolId, referenceIndex) => {
        if (!symbolIds.has(symbolId)) {
          context.addIssue({
            code: 'custom',
            path: ['components', index, 'symbolIds', referenceIndex],
            message: 'Component references a symbol that is not present in the graph.',
          });
        }
      });
      checkProvenance(component.provenance.evidenceIds, [
        'components',
        index,
        'provenance',
        'evidenceIds',
      ]);
    });

    graph.relationships.forEach((relationship, index) => {
      if (relationship.repositoryId !== graph.repositoryId) {
        context.addIssue({
          code: 'custom',
          path: ['relationships', index, 'repositoryId'],
          message: 'Relationship belongs to a different repository.',
        });
      }
      if (!componentIds.has(relationship.sourceComponentId)) {
        context.addIssue({
          code: 'custom',
          path: ['relationships', index, 'sourceComponentId'],
          message: 'Relationship source component is not present in the graph.',
        });
      }
      if (!componentIds.has(relationship.targetComponentId)) {
        context.addIssue({
          code: 'custom',
          path: ['relationships', index, 'targetComponentId'],
          message: 'Relationship target component is not present in the graph.',
        });
      }
      checkProvenance(relationship.provenance.evidenceIds, [
        'relationships',
        index,
        'provenance',
        'evidenceIds',
      ]);
    });

    graph.evidence.forEach((item, index) => {
      if (
        (item.locator.kind === 'source-range' || item.locator.kind === 'source-file') &&
        !sourceFileIds.has(item.locator.sourceFileId)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['evidence', index, 'locator', 'sourceFileId'],
          message: 'Evidence references a source file that is not present in the graph.',
        });
      }
    });
  });

export const DiagramNodeSchema = z
  .object({
    id: idSchemaFor('diagram-node'),
    origin: z.enum(['discovered', 'user-authored']),
    componentIds: z.array(idSchemaFor('architecture-component')).default([]),
    label: nonEmptyStringSchema,
    position: z
      .object({
        x: z.number(),
        y: z.number(),
      })
      .strict(),
    extensions: ExtensionsSchema,
  })
  .strict()
  .superRefine((node, context) => {
    if (new Set(node.componentIds).size !== node.componentIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['componentIds'],
        message: 'Component identifiers must be unique.',
      });
    }
    if (node.origin === 'discovered' && node.componentIds.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['componentIds'],
        message: 'A discovered diagram node must reference at least one component.',
      });
    }
  });

export const DiagramEdgeSchema = z
  .object({
    id: idSchemaFor('diagram-edge'),
    origin: z.enum(['discovered', 'user-authored']),
    relationshipIds: z.array(idSchemaFor('architecture-relationship')).default([]),
    sourceNodeId: idSchemaFor('diagram-node'),
    targetNodeId: idSchemaFor('diagram-node'),
    label: nonEmptyStringSchema.optional(),
    waypoints: z
      .array(
        z
          .object({
            x: z.number(),
            y: z.number(),
          })
          .strict(),
      )
      .default([]),
    extensions: ExtensionsSchema,
  })
  .strict()
  .superRefine((edge, context) => {
    if (new Set(edge.relationshipIds).size !== edge.relationshipIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['relationshipIds'],
        message: 'Relationship identifiers must be unique.',
      });
    }
    if (edge.origin === 'discovered' && edge.relationshipIds.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['relationshipIds'],
        message: 'A discovered diagram edge must reference at least one relationship.',
      });
    }
  });

export const DiagramSchema = z
  .object({
    schemaVersion: z.literal(DOMAIN_SCHEMA_VERSION),
    id: idSchemaFor('diagram'),
    graphId: idSchemaFor('architecture-graph'),
    diagramType: z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/),
    title: nonEmptyStringSchema,
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
    nodes: z.array(DiagramNodeSchema).default([]),
    edges: z.array(DiagramEdgeSchema).default([]),
    extensions: ExtensionsSchema,
  })
  .strict()
  .superRefine((diagram, context) => {
    const nodeIds = new Set<string>();
    diagram.nodes.forEach((node, index) => {
      if (nodeIds.has(node.id)) {
        context.addIssue({
          code: 'custom',
          path: ['nodes', index, 'id'],
          message: 'Diagram node identifiers must be unique.',
        });
      }
      nodeIds.add(node.id);
    });

    const edgeIds = new Set<string>();
    diagram.edges.forEach((edge, index) => {
      if (edgeIds.has(edge.id)) {
        context.addIssue({
          code: 'custom',
          path: ['edges', index, 'id'],
          message: 'Diagram edge identifiers must be unique.',
        });
      }
      edgeIds.add(edge.id);

      if (!nodeIds.has(edge.sourceNodeId)) {
        context.addIssue({
          code: 'custom',
          path: ['edges', index, 'sourceNodeId'],
          message: 'Diagram edge source node is not present in the diagram.',
        });
      }
      if (!nodeIds.has(edge.targetNodeId)) {
        context.addIssue({
          code: 'custom',
          path: ['edges', index, 'targetNodeId'],
          message: 'Diagram edge target node is not present in the diagram.',
        });
      }
    });

    if (Date.parse(diagram.updatedAt) < Date.parse(diagram.createdAt)) {
      context.addIssue({
        code: 'custom',
        path: ['updatedAt'],
        message: 'Diagram update timestamp must not precede its creation timestamp.',
      });
    }
  });

const pluginIdentifierSchema = z
  .string()
  .regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/);
const semanticVersionSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);

export const PluginPermissionSchema = z.enum([
  'repository.read',
  'network.request',
  'filesystem.read',
  'process.spawn',
]);

export const PluginMetadataSchema = z
  .object({
    manifestVersion: z.literal(1),
    pluginId: pluginIdentifierSchema,
    displayName: nonEmptyStringSchema,
    version: semanticVersionSchema,
    compatibleApiRange: nonEmptyStringSchema,
    description: nonEmptyStringSchema,
    capabilities: z.array(nonEmptyStringSchema).default([]),
    requestedPermissions: z.array(PluginPermissionSchema).default([]),
    extensions: ExtensionsSchema,
  })
  .strict()
  .superRefine((metadata, context) => {
    if (new Set(metadata.capabilities).size !== metadata.capabilities.length) {
      context.addIssue({
        code: 'custom',
        path: ['capabilities'],
        message: 'Plugin capabilities must be unique.',
      });
    }
    if (new Set(metadata.requestedPermissions).size !== metadata.requestedPermissions.length) {
      context.addIssue({
        code: 'custom',
        path: ['requestedPermissions'],
        message: 'Plugin permissions must be unique.',
      });
    }
  });

export type RepositorySource = z.infer<typeof RepositorySourceSchema>;
export type Repository = z.infer<typeof RepositorySchema>;
export type SourceFile = z.infer<typeof SourceFileSchema>;
export type EvidenceLocator = z.infer<typeof EvidenceLocatorSchema>;
export type Evidence = z.infer<typeof EvidenceSchema>;
export type Provenance = z.infer<typeof ProvenanceSchema>;
export type CodeSymbol = z.infer<typeof CodeSymbolSchema>;
export type ArchitectureComponent = z.infer<typeof ArchitectureComponentSchema>;
export type ArchitectureRelationship = z.infer<typeof ArchitectureRelationshipSchema>;
export type AnalysisRun = z.infer<typeof AnalysisRunSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type ArchitectureGraph = z.infer<typeof ArchitectureGraphSchema>;
export type Diagram = z.infer<typeof DiagramSchema>;
export type DiagramNode = z.infer<typeof DiagramNodeSchema>;
export type DiagramEdge = z.infer<typeof DiagramEdgeSchema>;
export type PluginMetadata = z.infer<typeof PluginMetadataSchema>;
