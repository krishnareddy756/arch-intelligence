import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { AnalysisCache } from '@arch-intelligence/code-analyzer';
import type {
  AnalysisRun,
  ArchitectureGraph,
  Diagram,
  StableId,
} from '@arch-intelligence/contracts';
import { Pool, type PoolClient } from 'pg';
import type {
  AnalysisRecord,
  ApplicationStore,
  MonitoringRecord,
  ProjectRecord,
  RepositoryRecord,
} from './store.js';

interface DatabaseAnalysis {
  id: StableId;
  repository_id: StableId;
  status: AnalysisRecord['status'];
  progress: number;
  started_at: Date;
  finished_at: Date | null;
  graph_id: StableId | null;
  error_message: string | null;
  analysis_run: AnalysisRun | null;
}

function mapAnalysis(row: DatabaseAnalysis): AnalysisRecord {
  return {
    id: row.id,
    repositoryId: row.repository_id,
    status: row.status,
    progress: row.progress,
    startedAt: row.started_at.toISOString(),
    ...(row.finished_at === null ? {} : { finishedAt: row.finished_at.toISOString() }),
    ...(row.graph_id === null ? {} : { graphId: row.graph_id }),
    ...(row.error_message === null ? {} : { errorMessage: row.error_message }),
    ...(row.analysis_run === null ? {} : { analysisRun: row.analysis_run }),
  };
}

export class PostgresStore implements ApplicationStore {
  constructor(private readonly pool: Pool) {}

  async migrate(): Promise<void> {
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         version TEXT PRIMARY KEY,
         applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    );
    for (const migration of ['001_initial', '002_monitoring']) {
      const result = await this.pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations WHERE version = $1',
        [migration],
      );
      if (result.rowCount !== 0) {
        continue;
      }

      let sql: string | undefined;
      for (const url of [
        new URL(`../migrations/${migration}.sql`, import.meta.url),
        new URL(`../../migrations/${migration}.sql`, import.meta.url),
      ]) {
        try {
          sql = await readFile(fileURLToPath(url), 'utf8');
          break;
        } catch (error) {
          if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
            throw error;
          }
        }
      }
      if (sql === undefined) {
        throw new Error(`Database migration ${migration} was not found.`);
      }

      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations(version) VALUES ($1)', [migration]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
  }

  async isReady(): Promise<boolean> {
    await this.pool.query('SELECT 1');
    return true;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async listProjects(): Promise<ProjectRecord[]> {
    const result = await this.pool.query<ProjectRecord>(
      'SELECT id, name, created_at AS "createdAt" FROM projects ORDER BY created_at',
    );
    return result.rows;
  }

  async createProject(name: string): Promise<ProjectRecord> {
    const result = await this.pool.query<ProjectRecord>(
      `INSERT INTO projects(id, name) VALUES (gen_random_uuid(), $1)
       RETURNING id, name, created_at AS "createdAt"`,
      [name],
    );
    return result.rows[0]!;
  }

  async listRepositories(projectId?: string): Promise<RepositoryRecord[]> {
    const result =
      projectId === undefined
        ? await this.pool.query<RepositoryRecord>(
            `SELECT id, project_id AS "projectId", name, root_path AS "rootPath",
                    created_at AS "createdAt"
             FROM repositories ORDER BY created_at`,
          )
        : await this.pool.query<RepositoryRecord>(
            `SELECT id, project_id AS "projectId", name, root_path AS "rootPath",
                    created_at AS "createdAt"
             FROM repositories WHERE project_id = $1 ORDER BY created_at`,
            [projectId],
          );
    return result.rows;
  }

  async getRepository(repositoryId: string): Promise<RepositoryRecord | undefined> {
    const result = await this.pool.query<RepositoryRecord>(
      `SELECT id, project_id AS "projectId", name, root_path AS "rootPath",
              created_at AS "createdAt"
       FROM repositories WHERE id = $1`,
      [repositoryId],
    );
    return result.rows[0];
  }

  async createRepository(
    repository: Omit<RepositoryRecord, 'createdAt'>,
  ): Promise<RepositoryRecord> {
    const result = await this.pool.query<RepositoryRecord>(
      `INSERT INTO repositories(id, project_id, name, root_path)
       VALUES ($1, $2, $3, $4)
       RETURNING id, project_id AS "projectId", name, root_path AS "rootPath",
                 created_at AS "createdAt"`,
      [repository.id, repository.projectId, repository.name, repository.rootPath],
    );
    return result.rows[0]!;
  }

  async createAnalysis(record: AnalysisRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO analysis_runs(id, repository_id, status, progress, started_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [record.id, record.repositoryId, record.status, record.progress, record.startedAt],
    );
  }

  async updateAnalysis(record: AnalysisRecord): Promise<void> {
    await this.pool.query(
      `UPDATE analysis_runs
       SET status = $2, progress = $3, finished_at = $4, graph_id = $5,
           error_message = $6, analysis_run = $7
       WHERE id = $1`,
      [
        record.id,
        record.status,
        record.progress,
        record.finishedAt ?? null,
        record.graphId ?? null,
        record.errorMessage ?? null,
        record.analysisRun ?? null,
      ],
    );
  }

  async completeAnalysis(
    record: AnalysisRecord,
    analysisRun: AnalysisRun,
    graph: ArchitectureGraph,
    cache?: AnalysisCache,
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO architecture_graphs(id, repository_id, analysis_run_id, graph)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET graph = EXCLUDED.graph,
                                        analysis_run_id = EXCLUDED.analysis_run_id,
                                        created_at = now()`,
        [graph.id, graph.repositoryId, record.id, graph],
      );
      await client.query(
        `UPDATE analysis_runs
         SET status = $2, progress = 100, finished_at = $3, graph_id = $4,
             error_message = NULL, analysis_run = $5
         WHERE id = $1`,
        [record.id, record.status, record.finishedAt, graph.id, analysisRun],
      );
      if (cache !== undefined) {
        await client.query(
          `INSERT INTO analysis_caches(repository_id, cache, updated_at)
           VALUES ($1, $2, now())
           ON CONFLICT (repository_id)
           DO UPDATE SET cache = EXCLUDED.cache, updated_at = EXCLUDED.updated_at`,
          [record.repositoryId, cache],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async getAnalysisCache(repositoryId: string): Promise<AnalysisCache | undefined> {
    const result = await this.pool.query<{ cache: AnalysisCache }>(
      'SELECT cache FROM analysis_caches WHERE repository_id = $1',
      [repositoryId],
    );
    return result.rows[0]?.cache;
  }

  async saveAnalysisCache(repositoryId: string, cache: AnalysisCache): Promise<void> {
    await this.pool.query(
      `INSERT INTO analysis_caches(repository_id, cache, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (repository_id)
       DO UPDATE SET cache = EXCLUDED.cache, updated_at = EXCLUDED.updated_at`,
      [repositoryId, cache],
    );
  }

  async getMonitoring(repositoryId: string): Promise<MonitoringRecord | undefined> {
    const result = await this.pool.query<{
      repository_id: StableId;
      enabled: boolean;
      interval_minutes: number;
      last_checked_at: Date | null;
    }>(
      `SELECT repository_id, enabled, interval_minutes, last_checked_at
       FROM repository_monitoring WHERE repository_id = $1`,
      [repositoryId],
    );
    const row = result.rows[0];
    return row === undefined
      ? undefined
      : {
          repositoryId: row.repository_id,
          enabled: row.enabled,
          intervalMinutes: row.interval_minutes,
          ...(row.last_checked_at === null
            ? {}
            : { lastCheckedAt: row.last_checked_at.toISOString() }),
        };
  }

  async listMonitoring(): Promise<MonitoringRecord[]> {
    const result = await this.pool.query<{
      repository_id: StableId;
      enabled: boolean;
      interval_minutes: number;
      last_checked_at: Date | null;
    }>(
      `SELECT repository_id, enabled, interval_minutes, last_checked_at
       FROM repository_monitoring WHERE enabled = true`,
    );
    return result.rows.map((row) => ({
      repositoryId: row.repository_id,
      enabled: row.enabled,
      intervalMinutes: row.interval_minutes,
      ...(row.last_checked_at === null ? {} : { lastCheckedAt: row.last_checked_at.toISOString() }),
    }));
  }

  async saveMonitoring(record: MonitoringRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO repository_monitoring(repository_id, enabled, interval_minutes, last_checked_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (repository_id)
       DO UPDATE SET enabled = EXCLUDED.enabled,
                     interval_minutes = EXCLUDED.interval_minutes,
                     last_checked_at = EXCLUDED.last_checked_at`,
      [record.repositoryId, record.enabled, record.intervalMinutes, record.lastCheckedAt ?? null],
    );
  }

  async markMonitoringChecked(repositoryId: string, checkedAt: string): Promise<void> {
    await this.pool.query(
      'UPDATE repository_monitoring SET last_checked_at = $2 WHERE repository_id = $1',
      [repositoryId, checkedAt],
    );
  }

  async listAnalysisHistory(repositoryId: string): Promise<AnalysisRecord[]> {
    const result = await this.pool.query<DatabaseAnalysis>(
      `SELECT id, repository_id, status, progress, started_at, finished_at,
              graph_id, error_message, analysis_run
       FROM analysis_runs WHERE repository_id = $1
       ORDER BY started_at DESC LIMIT 100`,
      [repositoryId],
    );
    return result.rows.map(mapAnalysis);
  }

  async pruneAnalysisHistory(repositoryId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM analysis_runs
       WHERE repository_id = $1
         AND (started_at < now() - interval '90 days'
              OR id NOT IN (
                SELECT id FROM analysis_runs
                WHERE repository_id = $1 ORDER BY started_at DESC LIMIT 100
              ))`,
      [repositoryId],
    );
  }

  async getAnalysis(runId: string): Promise<AnalysisRecord | undefined> {
    const result = await this.pool.query<DatabaseAnalysis>(
      `SELECT id, repository_id, status, progress, started_at, finished_at,
              graph_id, error_message, analysis_run
       FROM analysis_runs WHERE id = $1`,
      [runId],
    );
    const row = result.rows[0];
    return row === undefined ? undefined : mapAnalysis(row);
  }

  async getLatestGraph(repositoryId: string): Promise<ArchitectureGraph | undefined> {
    const result = await this.pool.query<{ graph: ArchitectureGraph }>(
      `SELECT graph FROM architecture_graphs
       WHERE repository_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [repositoryId],
    );
    return result.rows[0]?.graph;
  }

  async getGraph(graphId: string): Promise<ArchitectureGraph | undefined> {
    const result = await this.pool.query<{ graph: ArchitectureGraph }>(
      'SELECT graph FROM architecture_graphs WHERE id = $1',
      [graphId],
    );
    return result.rows[0]?.graph;
  }

  async getDiagram(graphId: string, diagramType: string): Promise<Diagram | undefined> {
    const result = await this.pool.query<{ document: Diagram }>(
      'SELECT document FROM diagrams WHERE graph_id = $1 AND diagram_type = $2',
      [graphId, diagramType],
    );
    return result.rows[0]?.document;
  }

  async saveDiagram(diagram: Diagram): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO diagrams(id, graph_id, diagram_type, document, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (graph_id, diagram_type)
         DO UPDATE SET document = EXCLUDED.document, updated_at = EXCLUDED.updated_at`,
        [diagram.id, diagram.graphId, diagram.diagramType, diagram, diagram.updatedAt],
      );
      await client.query('DELETE FROM diagram_annotations WHERE diagram_id = $1', [diagram.id]);
      const annotations = [
        ...diagram.nodes
          .filter((node) => typeof node.extensions['diagram-engine:annotation'] === 'string')
          .map((node) => ({
            kind: 'node' as const,
            id: node.id,
            text: node.extensions['diagram-engine:annotation'] as string,
          })),
        ...diagram.edges
          .filter((edge) => typeof edge.extensions['diagram-engine:annotation'] === 'string')
          .map((edge) => ({
            kind: 'edge' as const,
            id: edge.id,
            text: edge.extensions['diagram-engine:annotation'] as string,
          })),
      ];
      for (const annotation of annotations) {
        await client.query(
          `INSERT INTO diagram_annotations(diagram_id, element_type, element_id, annotation)
           VALUES ($1, $2, $3, $4)`,
          [diagram.id, annotation.kind, annotation.id, annotation.text],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async getPreferences(userId: string): Promise<Record<string, unknown>> {
    const result = await this.pool.query<{ preferences: Record<string, unknown> }>(
      'SELECT preferences FROM user_preferences WHERE user_id = $1',
      [userId],
    );
    return result.rows[0]?.preferences ?? {};
  }

  async savePreferences(userId: string, preferences: Record<string, unknown>): Promise<void> {
    await this.pool.query(
      `INSERT INTO user_preferences(user_id, preferences) VALUES ($1, $2)
       ON CONFLICT (user_id)
       DO UPDATE SET preferences = EXCLUDED.preferences, updated_at = now()`,
      [userId, preferences],
    );
  }
}

export async function connectPostgres(databaseUrl: string): Promise<PostgresStore> {
  const pool = new Pool({ connectionString: databaseUrl, max: 10, idleTimeoutMillis: 30_000 });
  const store = new PostgresStore(pool);
  try {
    await store.migrate();
  } catch (error) {
    await store.close();
    throw error;
  }
  return store;
}

export type { PoolClient };
