CREATE TABLE projects (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE repositories (
  id TEXT PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  root_path TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, root_path)
);

CREATE TABLE analysis_runs (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'partial', 'failed', 'cancelled')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  graph_id TEXT,
  error_message TEXT,
  analysis_run JSONB
);

CREATE INDEX analysis_runs_repository_started_idx
  ON analysis_runs (repository_id, started_at DESC);

CREATE TABLE architecture_graphs (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  analysis_run_id TEXT NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
  graph JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE analysis_runs
  ADD CONSTRAINT analysis_runs_graph_fk
  FOREIGN KEY (graph_id) REFERENCES architecture_graphs(id) ON DELETE SET NULL;

CREATE INDEX architecture_graphs_repository_created_idx
  ON architecture_graphs (repository_id, created_at DESC);

CREATE TABLE diagrams (
  id TEXT PRIMARY KEY,
  graph_id TEXT NOT NULL REFERENCES architecture_graphs(id) ON DELETE CASCADE,
  diagram_type TEXT NOT NULL,
  document JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  UNIQUE (graph_id, diagram_type)
);

CREATE TABLE diagram_annotations (
  diagram_id TEXT NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
  element_type TEXT NOT NULL CHECK (element_type IN ('node', 'edge')),
  element_id TEXT NOT NULL,
  annotation TEXT NOT NULL CHECK (length(annotation) <= 4000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (diagram_id, element_type, element_id)
);

CREATE TABLE user_preferences (
  user_id TEXT PRIMARY KEY,
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
