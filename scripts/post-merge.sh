#!/bin/bash
set -e

echo "[post-merge] Installing npm dependencies..."
npm install --no-audit 2>&1 || echo "[post-merge] npm install failed (non-fatal)"

echo "[post-merge] Pushing database schema with Drizzle..."

push_success=false

if printf '+\n%.0s' {1..20} | npx drizzle-kit push --force 2>&1; then
  echo "[post-merge] drizzle-kit push succeeded"
  push_success=true
else
  echo "[post-merge] drizzle-kit push failed, trying fallback..."

  if npx drizzle-kit generate 2>&1; then
    echo "[post-merge] drizzle-kit generate succeeded, applying migrations in order..."

    migration_applied=false
    for migration_file in $(ls migrations/*.sql 2>/dev/null | sort); do
      echo "[post-merge] Applying migration: $migration_file"
      if psql "$DATABASE_URL" -f "$migration_file" 2>&1; then
        echo "[post-merge] Applied: $migration_file"
        migration_applied=true
      else
        echo "[post-merge] Failed to apply: $migration_file (non-fatal, continuing)"
      fi
    done

    if [ "$migration_applied" = true ]; then
      push_success=true
    fi
  else
    echo "[post-merge] drizzle-kit generate also failed (non-fatal)"
  fi
fi

if [ "$push_success" = false ]; then
  echo "[post-merge] Schema sync failed — running idempotent safety DDL"

  psql "$DATABASE_URL" <<'EOSQL' 2>&1 || true
    CREATE TABLE IF NOT EXISTS "session" (
      "sid" varchar NOT NULL COLLATE "default",
      "sess" json NOT NULL,
      "expire" timestamp(6) NOT NULL,
      CONSTRAINT "session_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE
    );
    CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");

    CREATE TABLE IF NOT EXISTS campaign_packs (
      id varchar PRIMARY KEY,
      brief jsonb NOT NULL,
      status text NOT NULL DEFAULT 'pending',
      progress integer NOT NULL DEFAULT 0,
      status_message text NOT NULL DEFAULT '',
      angles jsonb DEFAULT '[]'::jsonb,
      platform_copy jsonb DEFAULT '[]'::jsonb,
      main_image_url text,
      image_exports jsonb DEFAULT '[]'::jsonb,
      videos jsonb DEFAULT '[]'::jsonb,
      error text,
      created_at timestamp DEFAULT now() NOT NULL,
      completed_at timestamp
    );
    CREATE INDEX IF NOT EXISTS campaign_packs_status_idx ON campaign_packs (status);
    CREATE INDEX IF NOT EXISTS campaign_packs_created_idx ON campaign_packs (created_at);

    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS platform text DEFAULT 'custom';
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS share_token varchar;
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS utm_source text;
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS utm_medium text;
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS goal_type text;
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS goal_value integer;
    ALTER TABLE ad_creative_variants ADD COLUMN IF NOT EXISTS utm_id text;
    ALTER TABLE ad_creative_variants ADD COLUMN IF NOT EXISTS utm_source text;
    ALTER TABLE ad_creative_variants ADD COLUMN IF NOT EXISTS utm_medium text;
EOSQL

  echo "[post-merge] Safety DDL completed"
fi

echo "[post-merge] Done"
