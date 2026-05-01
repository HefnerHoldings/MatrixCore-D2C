#!/bin/bash
set -e

echo "[post-merge] Installing npm dependencies..."
npm install --no-audit 2>&1 || echo "[post-merge] npm install failed (non-fatal)"

echo "[post-merge] Pushing database schema with Drizzle..."

push_success=false

# Task #599: bruk db-push-noninteractive.sh slik at den kjører pre-push
# data-cleanup (backfill av NULL-verdier som ellers blokkerer NOT NULL)
# før drizzle-kit. Tidligere kjørte vi `drizzle-kit push --force` direkte
# her, og det krasjet hver gang en eksisterende kolonne ble erklært
# NOT NULL i schema mens DB fortsatt hadde NULL-rader (typisk
# `tenant_registry.api_key_hash` for matrixCORE-tenanten).
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if bash "$SCRIPT_DIR/db-push-noninteractive.sh" 2>&1; then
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
  # Task #599: safety DDL-blokken er kraftig slanket. Tidligere måtte vi
  # vedlikeholde duplikater av en stor del av schema-en her som siste
  # forsvarslinje hver gang `drizzle-kit push` krasjet. Nå fungerer
  # push reliabelt (se `db-push-noninteractive.sh`), så vi har bare
  # én rest-DDL: `session`-tabellen som express-session krever for at
  # appen i det hele tatt skal kunne starte etter et tomt DB-restore.
  # Resten av tidligere DDL er fjernet — alle kolonnene er definert i
  # `shared/schema/*` og synkes av drizzle-kit ved neste deploy.
  echo "[post-merge] Schema sync failed — running minimal safety DDL (session-table only)"

  psql "$DATABASE_URL" <<'EOSQL' 2>&1 || true
    CREATE TABLE IF NOT EXISTS "session" (
      "sid" varchar NOT NULL COLLATE "default",
      "sess" json NOT NULL,
      "expire" timestamp(6) NOT NULL,
      CONSTRAINT "session_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE
    );
    CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
EOSQL

  echo "[post-merge] Safety DDL completed"
fi

echo "[post-merge] Done"
