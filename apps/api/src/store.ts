import { randomUUID } from 'node:crypto';
import type {
  AnalysisRun,
  ArchitectureGraph,
  Diagram,
  StableId,
} from '@arch-intelligence/contracts';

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
  ): Promise<void>;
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
  ): Promise<void> {
    this.analyses.set(record.id, { ...record, analysisRun });
    this.graphs.set(graph.id, graph);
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
