import type { StableId } from '@arch-intelligence/contracts';

export interface DependencyNode {
  id: StableId;
  name: string;
}

export interface DependencyEdge {
  sourceId: StableId;
  targetId: StableId;
  evidenceId: StableId;
}

export interface DependencyGraphInput {
  nodes: readonly DependencyNode[];
  edges: readonly DependencyEdge[];
  evidenceIds: ReadonlySet<StableId>;
}

export interface DependencyAnalysisOptions {
  maxFanOut?: number;
  maxFanIn?: number;
}

export interface DependencyCycle {
  nodeIds: StableId[];
  evidenceIds: StableId[];
}

export interface DependencyCoupling {
  nodeId: StableId;
  inDegree: number;
  outDegree: number;
}

export interface DependencyFinding {
  ruleId: 'dependency.circular-dependency' | 'dependency.high-fan-out' | 'dependency.high-fan-in';
  subjectIds: StableId[];
  evidenceIds: StableId[];
  severity: 'medium' | 'high';
  metric: number;
  threshold: number;
}

export interface DependencyDiagnostic {
  code: 'DUPLICATE_NODE' | 'DANGLING_EDGE' | 'MISSING_EVIDENCE';
  message: string;
  sourceId?: StableId;
  targetId?: StableId;
}

export interface DependencyAnalysisResult {
  cycles: DependencyCycle[];
  coupling: DependencyCoupling[];
  findings: DependencyFinding[];
  diagnostics: DependencyDiagnostic[];
}
