import type {
  AnalysisRun,
  ArchitectureGraph,
  Evidence,
  Finding,
  StableId,
} from '@arch-intelligence/contracts';
import type { AnalysisResult } from '@arch-intelligence/code-analyzer';
import type {
  DependencyAnalysisResult,
  DependencyAnalysisOptions,
} from '@arch-intelligence/dependency-analyzer';

export interface ArchitectureDetection {
  identity: string;
  kind: string;
  name: string;
  description?: string;
  sourceFileIds: readonly StableId[];
  symbolIds: readonly StableId[];
  evidenceIds: readonly StableId[];
  confidence: number;
  tags?: readonly string[];
}

export interface ArchitectureDetectionRule {
  id: string;
  detect(analysis: AnalysisResult): readonly ArchitectureDetection[];
}

export interface ArchitectureDiscoveryOptions {
  generatedAt?: string;
  revision?: string;
  configurationKey?: string;
  includeDefaultRules?: boolean;
  detectionRules?: readonly ArchitectureDetectionRule[];
  dependencyAnalysis?: DependencyAnalysisOptions;
  externalImportMatcher?: (languageId: string, specifier: string) => boolean;
}

export interface ArchitectureDiscoveryDiagnostic {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
  path?: string;
  sourceFileId?: StableId;
}

export interface ArchitectureDiscoveryMetrics {
  sourceFilesAccepted: number;
  symbolsAccepted: number;
  evidenceAccepted: number;
  componentsDiscovered: number;
  relationshipsDiscovered: number;
  findingsDiscovered: number;
}

export interface ArchitectureDiscoveryResult {
  graph: ArchitectureGraph;
  analysisRun: AnalysisRun;
  findings: Finding[];
  diagnostics: ArchitectureDiscoveryDiagnostic[];
  dependencyAnalysis: DependencyAnalysisResult;
  metrics: ArchitectureDiscoveryMetrics;
  evidence: Evidence[];
}
