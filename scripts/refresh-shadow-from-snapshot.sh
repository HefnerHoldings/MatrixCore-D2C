#!/usr/bin/env bash
# Task #3116 — Idempotent restore av siste prod-snapshot inn i shadow-DB-en.
#
# Brukes som `RLS_NIGHTLY_DRY_RUN_REFRESH_CMD` av `processRlsNightlyDryRun`
# (#3111). Den jobben setter `DATABASE_URL` til shadow-DB-en før den
# kjører oss, så vi leser den derfra.
#
# Snapshot-jobben (#3116, `server/scheduler/prod-snapshot-refresh.ts`)
# skriver siste dump-sti til `<dest>/latest.path`. Vi leser den filen og
# pg_restore-er inn i shadow-DB-en. Hvis pointer-filen mangler — fordi
# snapshot-jobben aldri har kjørt eller har feilet alle sine forsøk —
# avbryter vi med exit 0 (ikke 1), så dry-run-en kan fortsette mot
# eksisterende shadow-state i stedet for å falle helt ut.
#
# Etter restore kjører vi (valgfritt) `PROD_SNAPSHOT_MASK_SQL` for å
# maskere felt-nivå PII (kunde-emails, telefon-nummer osv.) — kolonne-
# nivå maskering kan ikke gjøres ved pg_dump-tid, bare ved restore.
#
# Exit-koder:
#   0 — restore OK, eller ingen snapshot finnes ennå (ikke en feil)
#   1 — restore feilet (logges av kallende jobb)
#   2 — guard avbrøt (DATABASE_URL mangler eller peker ikke på shadow)

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -z "${DATABASE_URL:-}" ]; then
  echo "::: refresh-shadow: DATABASE_URL er ikke satt — avbryter." >&2
  exit 2
fi

DEST_DIR="${PROD_SNAPSHOT_DEST_DIR:-$REPO_ROOT/.local/prod-snapshot}"
POINTER_FILE="$DEST_DIR/latest.path"

if [ ! -f "$POINTER_FILE" ]; then
  echo "::: refresh-shadow: ingen snapshot funnet ennå ($POINTER_FILE mangler). Hopper over restore."
  exit 0
fi

SNAPSHOT_PATH="$(head -n1 "$POINTER_FILE" | tr -d '[:space:]')"
if [ -z "$SNAPSHOT_PATH" ] || [ ! -f "$SNAPSHOT_PATH" ]; then
  echo "::: refresh-shadow: pointer peker på '$SNAPSHOT_PATH' som ikke finnes. Hopper over."
  exit 0
fi

# Safety-guard: bekreft at target-en faktisk er shadow/test (samme mønster
# som scripts/rls-dry-run.sh). Vi vil ALDRI restore en prod-dump inn i
# noe som ikke ser ut som en throwaway-DB.
DB_NAME="$(printf '%s' "$DATABASE_URL" | sed -E 's#^[^?]*/([^/?]+)(\?.*)?$#\1#')"
case "$DB_NAME" in
  *shadow*|*dryrun*|*dry_run*|*test*|*_test*|*ci*|*vitest*) ;;
  *)
    echo "::: refresh-shadow: AVBRUTT — '$DB_NAME' ser ikke ut som shadow/test-DB." >&2
    exit 2
    ;;
esac

PG_RESTORE_BIN="${PROD_SNAPSHOT_PG_RESTORE_BIN:-pg_restore}"

echo "::: refresh-shadow: pg_restore $SNAPSHOT_PATH -> $DB_NAME"
"$PG_RESTORE_BIN" \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --dbname="$DATABASE_URL" \
  "$SNAPSHOT_PATH"
RESTORE_EXIT=$?

if [ "$RESTORE_EXIT" -ne 0 ]; then
  echo "::: refresh-shadow: pg_restore feilet med exit $RESTORE_EXIT" >&2
  exit 1
fi

# Valgfri felt-nivå PII-maskering. Filen er forventet å være en SQL-fil
# med `UPDATE ... SET email = 'masked-' || id || '@example.invalid'`-
# style statements ihht. docs/architecture/17-tenant-rls-runbook.md.
MASK_SQL="${PROD_SNAPSHOT_MASK_SQL:-}"
if [ -n "$MASK_SQL" ] && [ -f "$MASK_SQL" ]; then
  echo "::: refresh-shadow: kjører PII-maskering ($MASK_SQL)"
  PSQL_BIN="${PROD_SNAPSHOT_PSQL_BIN:-psql}"
  "$PSQL_BIN" "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$MASK_SQL"
  MASK_EXIT=$?
  if [ "$MASK_EXIT" -ne 0 ]; then
    echo "::: refresh-shadow: PII-maskering feilet med exit $MASK_EXIT" >&2
    exit 1
  fi
fi

echo "::: refresh-shadow: ferdig."
exit 0
