#!/bin/bash
set -e

echo "[post-merge] Ensuring database tables exist..."

psql "$DATABASE_URL" -c "CREATE TABLE IF NOT EXISTS ai_article_changes (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id VARCHAR NOT NULL REFERENCES articles(id),
  version_id VARCHAR REFERENCES article_versions(id),
  description TEXT NOT NULL,
  action_type TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW() NOT NULL
);" 2>&1 || echo "[post-merge] ai_article_changes table creation skipped (non-fatal)"

psql "$DATABASE_URL" -c "CREATE TABLE IF NOT EXISTS \"session\" (
  \"sid\" varchar NOT NULL COLLATE \"default\",
  \"sess\" json NOT NULL,
  \"expire\" timestamp(6) NOT NULL,
  CONSTRAINT \"session_pkey\" PRIMARY KEY (\"sid\") NOT DEFERRABLE INITIALLY IMMEDIATE
); CREATE INDEX IF NOT EXISTS \"IDX_session_expire\" ON \"session\" (\"expire\");" 2>&1 || echo "[post-merge] session table creation skipped (non-fatal)"

psql "$DATABASE_URL" -c "CREATE TABLE IF NOT EXISTS impression_events (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id varchar NOT NULL,
  campaign_id varchar,
  utm_content text,
  utm_id text,
  ip_hash text,
  user_agent text,
  referer text,
  created_at timestamp DEFAULT now() NOT NULL
); CREATE INDEX IF NOT EXISTS impression_events_variant_idx ON impression_events (variant_id); CREATE INDEX IF NOT EXISTS impression_events_created_idx ON impression_events (created_at);" 2>&1 || echo "[post-merge] impression_events table creation skipped (non-fatal)"

echo "[post-merge] Adding missing columns (safe, idempotent)..."

psql "$DATABASE_URL" -c "
  ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS platform text DEFAULT 'custom';
  ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS share_token varchar;
  ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS utm_source text;
  ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS utm_medium text;
  ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS goal_type text;
  ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS goal_value integer;
  ALTER TABLE ad_creative_variants ADD COLUMN IF NOT EXISTS utm_id text;
  ALTER TABLE ad_creative_variants ADD COLUMN IF NOT EXISTS utm_source text;
  ALTER TABLE ad_creative_variants ADD COLUMN IF NOT EXISTS utm_medium text;
  ALTER TABLE orders ADD COLUMN IF NOT EXISTS utm_id text;
  ALTER TABLE sessions ADD COLUMN IF NOT EXISTS utm_id text;
" 2>&1 || echo "[post-merge] column additions skipped (non-fatal)"

echo "[post-merge] Installing npm dependencies..."
npm install --no-audit 2>&1 || echo "[post-merge] npm install failed (non-fatal)"

echo "[post-merge] Pushing database schema..."
npx drizzle-kit push --force 2>&1 || echo "[post-merge] drizzle-kit push skipped or failed (non-fatal)"

echo "[post-merge] Done"
