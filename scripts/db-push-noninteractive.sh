#!/usr/bin/env bash
# Drive `npm run db:push --force` without a real terminal.
#
# Background: drizzle-kit's TUI puts up arrow-key prompts on rename and
# data-loss confirmations. The original implementation of this script
# piped carriage returns through `script(1)` to fake a tty, but the CLI
# reads stdin in raw mode and never picked up the keystrokes — so every
# task that touched the schema had to fall back to manual `psql` DDL
# (see notes in replit.md for tasks #201, #222 and #224 onwards).
#
# Task #571 replaced that with a real pty driven from Python. The
# wrapper streams stdout, watches for drizzle-kit's "❯" highlight on
# the choice line, waits for the prompt to settle, and then sends a
# single Enter — which selects the currently highlighted default:
#   - "+ create table"  / "+ create column"   (correct for new objects)
#   - "No, ... without truncating"            (safe for unique adds)
#   - "No, abort"                             (safe for data-loss prompts)
#
# IMPORTANT: This always picks "create" — never "rename" — so make sure
# any add+drop on the same table is intentional (the dropped columns
# will not survive). If you have actual renames, run `npm run db:push`
# interactively instead. For destructive drops, run `psql` directly
# first.
#
# Task #599 added the `pre_push_data_cleanup` step. drizzle-kit aborts
# with `column "X" of relation "Y" contains null values` whenever the
# schema declares a column NOT NULL but the live DB still has rows with
# NULL in that column. Historically that meant we had to ship a one-off
# `ALTER TABLE … SET DEFAULT … ; UPDATE …` migration before each push,
# and the symptom was a hard-failed deploy. We now backfill the known
# offenders here, idempotently, before invoking drizzle-kit. Add new
# entries here whenever a future schema change introduces another
# NOT NULL on an existing nullable column.
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

pre_push_data_cleanup() {
  if [ -z "${DATABASE_URL:-}" ]; then
    echo "[db-push] DATABASE_URL not set — skipping pre-push backfill."
    return 0
  fi

  if ! command -v psql >/dev/null 2>&1; then
    echo "[db-push] psql not available — skipping pre-push backfill."
    return 0
  fi

  echo "[db-push] Pre-push: backfilling rows that would block NOT NULL enforcement..."

  # tenant_registry.api_key_hash (Task #302/#599): matrixCORE-tenanten
  # ble seedet før kolonnen ble NOT NULL og har historisk hatt
  # `api_key_hash IS NULL`. Sentinel-hashen (64 nuller) er den samme
  # som `seedTenantRegistry()` og engine-API-et bruker for tenants
  # uten ekstern API-tilgang.
  psql "$DATABASE_URL" -v ON_ERROR_STOP=0 <<'EOSQL' >/dev/null 2>&1 || true
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'tenant_registry'
          AND column_name = 'api_key_hash'
      ) THEN
        UPDATE tenant_registry
           SET api_key_hash = '0000000000000000000000000000000000000000000000000000000000000000'
         WHERE api_key_hash IS NULL;
      END IF;
    END$$;
EOSQL

  echo "[db-push] Pre-push backfill complete."
}

pre_push_data_cleanup

exec python3 "$SCRIPT_DIR/db-push-pty.py" "$@"
