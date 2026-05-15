-- Task #2382 — Article Hub & Autopilot innholdsmotor.
-- Speiler shared/schema/article-hub-extras.ts.

CREATE TABLE IF NOT EXISTS article_quality_reports (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id VARCHAR NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  overall_score INTEGER NOT NULL,
  hook_strength INTEGER NOT NULL,
  genericity_score INTEGER NOT NULL,
  clarity_score INTEGER NOT NULL,
  funnel_fit_score INTEGER NOT NULL,
  verdict TEXT NOT NULL,
  report JSONB NOT NULL,
  generated_by VARCHAR REFERENCES users(id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS article_quality_reports_article_idx
  ON article_quality_reports(article_id, created_at);

CREATE TABLE IF NOT EXISTS article_edit_locks (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id VARCHAR NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  surface TEXT NOT NULL,
  user_id VARCHAR NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT,
  acquired_at TIMESTAMP NOT NULL DEFAULT NOW(),
  heartbeat_at TIMESTAMP NOT NULL DEFAULT NOW(),
  base_version INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS article_edit_locks_article_surface_uq
  ON article_edit_locks(article_id, surface);
CREATE INDEX IF NOT EXISTS article_edit_locks_article_idx
  ON article_edit_locks(article_id);

CREATE TABLE IF NOT EXISTS schedule_run_retries (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_run_id VARCHAR NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 1,
  last_error TEXT,
  next_attempt_at TIMESTAMP,
  exhausted INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS schedule_run_retries_run_uq
  ON schedule_run_retries(schedule_run_id);
CREATE INDEX IF NOT EXISTS schedule_run_retries_next_idx
  ON schedule_run_retries(next_attempt_at);
