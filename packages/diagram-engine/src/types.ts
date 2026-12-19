import type { ArchitectureGraph, Diagram, StableId } from '@arch-intelligence/contracts';

export const DIAGRAM_TYPES = [
  'c4-context',
  'c4-container',
  'component',
  'dependency',
  'uml-class',
  'sequence',
  'data-flow',
  'rag-workflow',
  'agent-workflow',
] as const;

export type DiagramType = (typeof DIAGRAM_TYPES)[number];
export type GraphDiagramType = Exclude<DiagramType, 'sequence' | 'rag-workflow' | 'agent-workflow'>;

export interface DiagramGenerationOptions {
  title?: string;
  layout?: 'grid' | 'layered';
}

export interface SequenceParticipant {
  id: string;
  label: string;
}

export interface SequenceMessage {
  from: string;
  to: string;
  label: string;
  evidenceIds?: StableId[];
}

export interface SequenceDiagramSpec {
  title: string;
  participants: SequenceParticipant[];
  messages: SequenceMessage[];
}

export interface WorkflowStep {
  id: string;
  label: string;
  kind: string;
  evidenceIds?: StableId[];
}

export interface WorkflowTransition {
  from: string;
  to: string;
  label?: string;
  evidenceIds?: StableId[];
}

export interface WorkflowDiagramSpec {
  title: string;
  steps: WorkflowStep[];
  transitions: WorkflowTransition[];
}

export interface DiagramDocument {
  diagram: Diagram;
  graph: ArchitectureGraph;
}
