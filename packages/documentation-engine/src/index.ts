import {
  ArchitectureGraphSchema,
  type ArchitectureGraph,
  type StableId,
} from '@arch-intelligence/contracts';
import { z } from 'zod';

const templateTokenPattern = /\{\{([a-zA-Z][a-zA-Z0-9]*)\}\}/g;
const allowedTemplateTokens = new Set([
  'title',
  'repository',
  'revision',
  'generatedAt',
  'summary',
  'components',
  'dependencies',
  'evidence',
]);

export const DocumentationTemplateSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    name: z.string().trim().min(1).max(120),
    body: z.string().min(1).max(20_000),
  })
  .strict()
  .superRefine((template, context) => {
    for (const match of template.body.matchAll(templateTokenPattern)) {
      const token = match[1];
      if (token !== undefined && !allowedTemplateTokens.has(token)) {
        context.addIssue({
          code: 'custom',
          path: ['body'],
          message: `Unsupported documentation template token: ${token}.`,
        });
      }
    }
  });

export type DocumentationTemplate = z.infer<typeof DocumentationTemplateSchema>;
export type DocumentationReportKind = 'architecture' | 'components' | 'dependencies';

export interface ArchitectureDecisionInput {
  title: string;
  context: string;
  decision: string;
  consequences: string;
  evidenceIds?: readonly StableId[];
}

export interface ArchitectureDocumentationOptions {
  repositoryName?: string;
  kind?: DocumentationReportKind;
  template?: DocumentationTemplate;
}

const defaultTemplates: Record<DocumentationReportKind, DocumentationTemplate> = {
  architecture: {
    id: 'architecture',
    name: 'Architecture report',
    body: [
      '# {{title}}',
      '',
      '> Repository: {{repository}}  ',
      '> Revision: {{revision}}  ',
      '> Generated: {{generatedAt}}',
      '',
      '## Summary',
      '',
      '{{summary}}',
      '',
      '## Components',
      '',
      '{{components}}',
      '',
      '## Dependencies',
      '',
      '{{dependencies}}',
      '',
      '## Evidence',
      '',
      '{{evidence}}',
      '',
    ].join('\n'),
  },
  components: {
    id: 'components',
    name: 'Component report',
    body: [
      '# {{title}}',
      '',
      '> Repository: {{repository}} · Revision: {{revision}}',
      '',
      '{{summary}}',
      '',
      '## Components',
      '',
      '{{components}}',
      '',
      '## Evidence',
      '',
      '{{evidence}}',
      '',
    ].join('\n'),
  },
  dependencies: {
    id: 'dependencies',
    name: 'Dependency report',
    body: [
      '# {{title}}',
      '',
      '> Repository: {{repository}} · Revision: {{revision}}',
      '',
      '{{summary}}',
      '',
      '## Dependencies',
      '',
      '{{dependencies}}',
      '',
      '## Evidence',
      '',
      '{{evidence}}',
      '',
    ].join('\n'),
  },
};

function validatedGraph(input: ArchitectureGraph): ArchitectureGraph {
  return ArchitectureGraphSchema.parse(input);
}

function inline(value: string): string {
  return value.replace(/[\\`*_{}[\]()#+.!|>]/g, '\\$&').replace(/\r?\n/g, ' ');
}

function code(value: string): string {
  return `\`${value.replace(/`/g, '\\`')}\``;
}

function evidenceForComponent(graph: ArchitectureGraph, componentId: StableId): StableId[] {
  const component = graph.components.find((item) => item.id === componentId);
  return component?.provenance.evidenceIds ?? [];
}

function componentReport(graph: ArchitectureGraph): string {
  if (graph.components.length === 0) {
    return '_No components were discovered._';
  }
  const files = new Map(graph.sourceFiles.map((file) => [file.id, file.path]));
  return [...graph.components]
    .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
    .map((component) => {
      const sourcePaths = component.sourceFileIds
        .map((id) => files.get(id))
        .filter((value): value is string => value !== undefined)
        .sort();
      const evidence = evidenceForComponent(graph, component.id);
      return [
        `### ${inline(component.name)}`,
        '',
        `- Kind: ${inline(component.kind)}`,
        `- Provenance: ${inline(component.provenance.kind)} via ${inline(component.provenance.method)}`,
        `- Source files: ${sourcePaths.length === 0 ? 'None recorded' : sourcePaths.map(code).join(', ')}`,
        `- Evidence: ${evidence.length === 0 ? 'None recorded' : evidence.map((id) => `[${id}](#evidence-${id})`).join(', ')}`,
        component.description === undefined
          ? ''
          : `- Description: ${inline(component.description)}`,
        component.tags.length === 0 ? '' : `- Tags: ${component.tags.map(inline).join(', ')}`,
      ]
        .filter((line) => line.length > 0)
        .join('\n');
    })
    .join('\n\n');
}

function dependencyReport(graph: ArchitectureGraph): string {
  if (graph.relationships.length === 0) {
    return '_No architecture dependencies were discovered._';
  }
  const components = new Map(graph.components.map((component) => [component.id, component]));
  return [...graph.relationships]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((relationship) => {
      const source = components.get(relationship.sourceComponentId);
      const target = components.get(relationship.targetComponentId);
      const evidence = relationship.provenance.evidenceIds;
      return [
        `- ${inline(source?.name ?? relationship.sourceComponentId)} → ${inline(target?.name ?? relationship.targetComponentId)} (${inline(relationship.kind)})`,
        `  - Provenance: ${inline(relationship.provenance.kind)} via ${inline(relationship.provenance.method)}`,
        `  - Confidence: ${relationship.confidence === undefined ? 'not provided' : relationship.confidence}`,
        `  - Evidence: ${evidence.length === 0 ? 'None recorded' : evidence.map((id) => `[${id}](#evidence-${id})`).join(', ')}`,
      ].join('\n');
    })
    .join('\n');
}

function evidenceReport(graph: ArchitectureGraph): string {
  if (graph.evidence.length === 0) {
    return '_No evidence records are available._';
  }
  const files = new Map(graph.sourceFiles.map((file) => [file.id, file.path]));
  return [...graph.evidence]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((evidence) => {
      const locator = evidence.locator;
      const location =
        locator.kind === 'source-range'
          ? `${files.get(locator.sourceFileId) ?? locator.sourceFileId}:${locator.range.start.line}:${locator.range.start.column}`
          : locator.kind === 'source-file'
            ? (files.get(locator.sourceFileId) ?? locator.sourceFileId)
            : locator.kind === 'git-revision'
              ? `${locator.revision}${locator.path === undefined ? '' : `:${locator.path}`}`
              : locator.kind === 'external-reference'
                ? locator.uri
                : (locator.field ?? 'user input');
      return `<a id="evidence-${evidence.id}"></a>\n- ${code(evidence.id)} — ${code(location)} · ${inline(evidence.extractorId)} · ${evidence.contentDigest === undefined ? 'no content digest' : `SHA-256 ${evidence.contentDigest}`}`;
    })
    .join('\n');
}

function makeValues(
  graph: ArchitectureGraph,
  repositoryName: string | undefined,
): Record<string, string> {
  return {
    title: 'Architecture documentation',
    repository: inline(repositoryName ?? graph.repositoryId),
    revision: inline(graph.revision ?? graph.id),
    generatedAt: graph.generatedAt,
    summary: [
      `- Components: ${graph.components.length}`,
      `- Dependencies: ${graph.relationships.length}`,
      `- Source files: ${graph.sourceFiles.length}`,
      `- Evidence records: ${graph.evidence.length}`,
    ].join('\n'),
    components: componentReport(graph),
    dependencies: dependencyReport(graph),
    evidence: evidenceReport(graph),
  };
}

function renderTemplate(template: DocumentationTemplate, values: Record<string, string>): string {
  const validated = DocumentationTemplateSchema.parse(template);
  return validated.body.replace(templateTokenPattern, (_token, name: string) => {
    const value = values[name];
    if (value === undefined) {
      throw new TypeError(`Unsupported documentation template token: ${name}.`);
    }
    return value;
  });
}

export function getDefaultDocumentationTemplates(): DocumentationTemplate[] {
  return Object.values(defaultTemplates).map((template) => ({ ...template }));
}

export function generateArchitectureDocumentation(
  input: ArchitectureGraph,
  options: ArchitectureDocumentationOptions = {},
): string {
  const graph = validatedGraph(input);
  const kind = options.kind ?? 'architecture';
  const template = DocumentationTemplateSchema.parse(options.template ?? defaultTemplates[kind]);
  const values = makeValues(graph, options.repositoryName);
  values.title = inline(template.name);
  return renderTemplate(template, values);
}

export function generateArchitectureDecisionRecord(
  input: ArchitectureGraph,
  decision: ArchitectureDecisionInput,
): string {
  const graph = validatedGraph(input);
  const title = decision.title.trim();
  if (
    title.length === 0 ||
    title.length > 200 ||
    decision.context.trim().length === 0 ||
    decision.context.length > 20_000 ||
    decision.decision.trim().length === 0 ||
    decision.decision.length > 20_000 ||
    decision.consequences.trim().length === 0 ||
    decision.consequences.length > 20_000
  ) {
    throw new TypeError(
      'Decision records require bounded title, context, decision, and consequences.',
    );
  }
  const evidenceIds = [...new Set(decision.evidenceIds ?? [])].sort();
  const evidence = new Set(graph.evidence.map((item) => item.id));
  if (evidenceIds.some((id) => !evidence.has(id))) {
    throw new TypeError('Decision records may reference only evidence from the selected graph.');
  }
  const evidenceSection =
    evidenceIds.length === 0
      ? '_No evidence was selected._'
      : evidenceIds.map((id) => `[${id}](#evidence-${id})`).join(', ');
  const evidenceRecords = evidenceReport({
    ...graph,
    evidence: graph.evidence.filter((item) => evidenceIds.includes(item.id)),
  });
  return [
    `# ${inline(title)}`,
    '',
    `- Graph: ${code(graph.id)}`,
    `- Revision: ${code(graph.revision ?? 'unspecified')}`,
    `- Created: ${graph.generatedAt}`,
    '',
    '## Context',
    '',
    decision.context.trim(),
    '',
    '## Decision',
    '',
    decision.decision.trim(),
    '',
    '## Consequences',
    '',
    decision.consequences.trim(),
    '',
    '## Evidence links',
    '',
    evidenceSection,
    '',
    '## Evidence details',
    '',
    evidenceRecords,
    '',
  ].join('\n');
}
