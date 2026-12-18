import type {
  ArchitectureComponent,
  ArchitectureGraph,
  ArchitectureRelationship,
  CodeSymbol,
  Diagram,
  Evidence,
  Finding,
  SourceFile,
} from '@arch-intelligence/core';
import type { JsonValue, StableId } from '@arch-intelligence/contracts';
import type { PluginCategory } from './schemas.js';
import type { PluginExecutionContext } from './context.js';

export interface PluginExtensionContracts {
  'language-analyzer': {
    input: {
      repositoryId: StableId;
      files: readonly SourceFile[];
      sourceTextByFileId: Readonly<Record<string, string>>;
    };
    output: {
      symbols: readonly CodeSymbol[];
      evidence: readonly Evidence[];
    };
  };
  'architecture-discovery': {
    input: { graph: ArchitectureGraph };
    output: {
      components: readonly ArchitectureComponent[];
      relationships: readonly ArchitectureRelationship[];
    };
  };
  'diagram-generator': {
    input: { graph: ArchitectureGraph };
    output: Diagram;
  };
  'documentation-generator': {
    input: { graph: ArchitectureGraph; format: 'markdown' | 'html' | 'json' };
    output: { fileName: string; mediaType: string; content: string };
  };
  'security-analyzer': {
    input: {
      graph: ArchitectureGraph;
      files: readonly SourceFile[];
      sourceTextByFileId: Readonly<Record<string, string>>;
    };
    output: readonly Finding[];
  };
  'dependency-analyzer': {
    input: {
      graph: ArchitectureGraph;
      files: readonly SourceFile[];
      sourceTextByFileId: Readonly<Record<string, string>>;
    };
    output: readonly Finding[];
  };
  'ai-provider': {
    input: JsonValue;
    output: JsonValue;
  };
  'coding-agent-adapter': {
    input: JsonValue;
    output: JsonValue;
  };
}

export interface PluginExtensionHandler<Category extends PluginCategory> {
  handle(
    input: PluginExtensionContracts[Category]['input'],
    context: PluginExecutionContext,
  ): Promise<PluginExtensionContracts[Category]['output']>;
}

export type PluginExtensionHandlers = Partial<{
  [Category in PluginCategory]: PluginExtensionHandler<Category>;
}>;
