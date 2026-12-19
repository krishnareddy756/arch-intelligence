import { randomUUID } from 'node:crypto';
import type {
  AnalysisRun,
  ArchitectureGraph,
  Diagram,
  StableId,
} from '@arch-intelligence/contracts';
import type { AnalysisCache } from '@arch-intelligence/code-analyzer';

export interface MonitoringRecord {
  repositoryId: StableId;
  enabled: boolean;
  intervalMinutes: number;
  lastCheckedAt?: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: string;
}

export interface RepositoryRecord {
  id: StableId;
  projectId: string;
  name: string;
  rootPath: string;
  createdAt: string;
}

export interface AnalysisRecord {
  id: StableId;
  repositoryId: StableId;
  status: 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
  progress: number;
  startedAt: string;
  finishedAt?: string;
  graphId?: StableId;
  errorMessage?: string;
  analysisRun?: AnalysisRun;
}

export interface ApplicationStore {
  isReady(): Promise<boolean>;
  close(): Promise<void>;
  listProjects(): Promise<ProjectRecord[]>;
  createProject(name: string): Promise<ProjectRecord>;
  listRepositories(projectId?: string): Promise<RepositoryRecord[]>;
  getRepository(repositoryId: string): Promise<RepositoryRecord | undefined>;
  createRepository(repository: Omit<RepositoryRecord, 'createdAt'>): Promise<RepositoryRecord>;
  createAnalysis(record: AnalysisRecord): Promise<void>;
  updateAnalysis(record: AnalysisRecord): Promise<void>;
  completeAnalysis(
    record: AnalysisRecord,
    analysisRun: AnalysisRun,
    graph: ArchitectureGraph,
    cache?: AnalysisCache,
  ): Promise<void>;
  getAnalysisCache(repositoryId: string): Promise<AnalysisCache | undefined>;
  saveAnalysisCache(repositoryId: string, cache: AnalysisCache): Promise<void>;
  getMonitoring(repositoryId: string): Promise<MonitoringRecord | undefined>;
  listMonitoring(): Promise<MonitoringRecord[]>;
  saveMonitoring(record: MonitoringRecord): Promise<void>;
  markMonitoringChecked(repositoryId: string, checkedAt: string): Promise<void>;
  listAnalysisHistory(repositoryId: string): Promise<AnalysisRecord[]>;
  pruneAnalysisHistory(repositoryId: string): Promise<void>;
  getAnalysis(runId: string): Promise<AnalysisRecord | undefined>;
  getLatestGraph(repositoryId: string): Promise<ArchitectureGraph | undefined>;
  getGraph(graphId: string): Promise<ArchitectureGraph | undefined>;
  getDiagram(graphId: string, diagramType: string): Promise<Diagram | undefined>;
  saveDiagram(diagram: Diagram): Promise<void>;
  getPreferences(userId: string): Promise<Record<string, unknown>>;
  savePreferences(userId: string, preferences: Record<string, unknown>): Promise<void>;
}

export class MemoryStore implements ApplicationStore {
  private readonly projects = new Map<string, ProjectRecord>();
  private readonly repositories = new Map<string, RepositoryRecord>();
  private readonly analyses = new Map<string, AnalysisRecord>();
  private readonly graphs = new Map<string, ArchitectureGraph>();
  private readonly diagrams = new Map<string, Diagram>();
  private readonly preferences = new Map<string, Record<string, unknown>>();
  private readonly analysisCaches = new Map<string, AnalysisCache>();
  private readonly monitoring = new Map<string, MonitoringRecord>();

  async isReady(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {}

  async listProjects(): Promise<ProjectRecord[]> {
    return [...this.projects.values()];
  }

  async createProject(name: string): Promise<ProjectRecord> {
    const project = { id: randomUUID(), name, createdAt: new Date().toISOString() };
    this.projects.set(project.id, project);
    return project;
  }

  async listRepositories(projectId?: string): Promise<RepositoryRecord[]> {
    return [...this.repositories.values()].filter(
      (repository) => projectId === undefined || repository.projectId === projectId,
    );
  }

  async getRepository(repositoryId: string): Promise<RepositoryRecord | undefined> {
    return this.repositories.get(repositoryId);
  }

  async createRepository(
    repository: Omit<RepositoryRecord, 'createdAt'>,
  ): Promise<RepositoryRecord> {
    const created = { ...repository, createdAt: new Date().toISOString() };
    this.repositories.set(created.id, created);
    return created;
  }

  async createAnalysis(record: AnalysisRecord): Promise<void> {
    this.analyses.set(record.id, record);
  }

  async updateAnalysis(record: AnalysisRecord): Promise<void> {
    this.analyses.set(record.id, record);
  }

  async completeAnalysis(
    record: AnalysisRecord,
    analysisRun: AnalysisRun,
    graph: ArchitectureGraph,
    cache?: AnalysisCache,
  ): Promise<void> {
    this.analyses.set(record.id, { ...record, analysisRun });
    this.graphs.set(graph.id, graph);
    if (cache !== undefined) {
      this.analysisCaches.set(record.repositoryId, cache);
    }
  }

  async getAnalysisCache(repositoryId: string): Promise<AnalysisCache | undefined> {
    return this.analysisCaches.get(repositoryId);
  }

  async saveAnalysisCache(repositoryId: string, cache: AnalysisCache): Promise<void> {
    this.analysisCaches.set(repositoryId, cache);
  }

  async getMonitoring(repositoryId: string): Promise<MonitoringRecord | undefined> {
    return this.monitoring.get(repositoryId);
  }

  async listMonitoring(): Promise<MonitoringRecord[]> {
    return [...this.monitoring.values()].filter((item) => item.enabled);
  }

  async saveMonitoring(record: MonitoringRecord): Promise<void> {
    this.monitoring.set(record.repositoryId, record);
  }

  async markMonitoringChecked(repositoryId: string, checkedAt: string): Promise<void> {
    const current = this.monitoring.get(repositoryId);
    if (current !== undefined) {
      this.monitoring.set(repositoryId, { ...current, lastCheckedAt: checkedAt });
    }
  }

  async listAnalysisHistory(repositoryId: string): Promise<AnalysisRecord[]> {
    return [...this.analyses.values()]
      .filter((record) => record.repositoryId === repositoryId)
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt))
      .slice(0, 100);
  }

  async pruneAnalysisHistory(repositoryId: string): Promise<void> {
    const records = [...this.analyses.values()]
      .filter((record) => record.repositoryId === repositoryId)
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    for (const [index, record] of records.entries()) {
      if (index >= 100 || Date.parse(record.startedAt) < cutoff) {
        this.analyses.delete(record.id);
        const graphStillReferenced =
          record.graphId !== undefined &&
          [...this.analyses.values()].some((item) => item.graphId === record.graphId);
        if (record.graphId !== undefined && !graphStillReferenced) {
          this.graphs.delete(record.graphId);
          for (const [diagramId, diagram] of this.diagrams) {
            if (diagram.graphId === record.graphId) {
              this.diagrams.delete(diagramId);
            }
          }
        }
      }
    }
  }

  async getAnalysis(runId: string): Promise<AnalysisRecord | undefined> {
    return this.analyses.get(runId);
  }

  async getLatestGraph(repositoryId: string): Promise<ArchitectureGraph | undefined> {
    return [...this.graphs.values()]
      .filter((graph) => graph.repositoryId === repositoryId)
      .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt))[0];
  }

  async getGraph(graphId: string): Promise<ArchitectureGraph | undefined> {
    return this.graphs.get(graphId);
  }

  async getDiagram(graphId: string, diagramType: string): Promise<Diagram | undefined> {
    return [...this.diagrams.values()].find(
      (diagram) => diagram.graphId === graphId && diagram.diagramType === diagramType,
    );
  }

  async saveDiagram(diagram: Diagram): Promise<void> {
    this.diagrams.set(diagram.id, diagram);
  }

  async getPreferences(userId: string): Promise<Record<string, unknown>> {
    return this.preferences.get(userId) ?? {};
  }

  async savePreferences(userId: string, preferences: Record<string, unknown>): Promise<void> {
    this.preferences.set(userId, preferences);
  }
}
