-- Task #2203 — Lagre per-call latency-samples for AI-forslag-endepunktet
-- (`/api/admin/articles/:id/suggestions`) så vi kan aggregere p50/p95
-- og varsle når p95 sklir over SLO-grensen på 2 s.
CREATE TABLE IF NOT EXISTS ai_suggestion_latency_samples (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  field TEXT NOT NULL,
  ttft_ms INTEGER,
  total_ms INTEGER NOT NULL,
  cached BOOLEAN NOT NULL DEFAULT FALSE,
  success BOOLEAN NOT NULL DEFAULT TRUE,
  occurred_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ai_suggestion_latency_time_idx
  ON ai_suggestion_latency_samples(occurred_at);
CREATE INDEX IF NOT EXISTS ai_suggestion_latency_field_time_idx
  ON ai_suggestion_latency_samples(field, occurred_at);
