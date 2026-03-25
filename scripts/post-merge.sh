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

echo "[post-merge] Pushing database schema..."
npx drizzle-kit push --force 2>&1 || echo "[post-merge] drizzle-kit push skipped or failed (non-fatal)"

echo "[post-merge] Done"
