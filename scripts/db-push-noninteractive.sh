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

  # customers.tenant_id (Task #2979): kolonnen var historisk nullable og
  # ble backfilt av `ensureMultiTenantBootstrap()` ved server-boot. Når
  # vi nå deklarerer den som NOT NULL i Drizzle-schemaet vil drizzle-kit
  # avbryte hvis det fortsatt finnes NULL-rader i test/dev-DB-en. Vi
  # backfiller idempotent her — samme verdi som bootstrap-en bruker.
  psql "$DATABASE_URL" -v ON_ERROR_STOP=0 <<'EOSQL' >/dev/null 2>&1 || true
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'customers'
          AND column_name = 'tenant_id'
      ) THEN
        UPDATE customers SET tenant_id = 'matrixcore' WHERE tenant_id IS NULL;
      END IF;
    END$$;
EOSQL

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

# Task #745: gjør schema-sync helt stille på kosmetisk drift, men la
# reelle endringer skinne tydelig.
#
# drizzle-kit v0.31.4 har en kjent diff-bug der den alltid re-emitterer
# SET DEFAULT for array- og jsonb-kolonner selv om Postgres allerede har
# eksakt samme default-uttrykk. ~50 slike ALTER-statements har derfor
# støyet ved hver `db:push`. De er idempotente no-ops, men de skjulte
# faktiske drift-hendelser.
#
# Strategi:
#  1. Kjør drizzle-kit via pty-wrapperen med --verbose, men FANG hele
#     output i en tempfil i stedet for å streame den til terminalen.
#  2. Etterpå klassifiserer vi hver emitterte statement med et SNEVERT
#     mønster som kun matcher de kjente false-positivene (verdier som
#     starter med '{' og slutter med '}' — array- og jsonb-objekt-
#     literaler). En reell default-endring til f.eks. `'pending'::text`
#     eller `0::int` matcher ikke og rapporteres som reell drift.
#  3. Vi printer en kort statuslinje når DB er ren, eller listen over
#     reelle endringer hvis noe har endret seg.
#  4. Hvis drizzle-kit feiler (non-zero exit), dumper vi hele rå-output
#     slik at utvikler kan diagnostisere — vi vil aldri svelge feil.
LOG=$(mktemp -t db-push.XXXXXX.log)
SNAPSHOT=$(mktemp -t db-push-defaults.XXXXXX.json)
trap 'rm -f "$LOG" "$SNAPSHOT"' EXIT

# Snapshot ALLE kolonne-defaults FØR vi kjører drizzle-kit. Filteret
# bruker dette for å avgjøre om en SET DEFAULT-statement er kosmetisk
# (DB hadde allerede samme verdi -> drizzle-kit diff-bug) eller reell
# (verdien faktisk endret seg). Å querye etter push ville feilaktig
# matche, fordi push allerede har applisert den nye verdien.
if [ -n "${DATABASE_URL:-}" ] && command -v psql >/dev/null 2>&1; then
  psql "$DATABASE_URL" -At <<'EOSQL' >"$SNAPSHOT" 2>/dev/null || echo "{}" >"$SNAPSHOT"
SELECT json_object_agg(
  c.relname || '.' || a.attname,
  pg_get_expr(d.adbin, d.adrelid)
)
FROM pg_attrdef d
JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
JOIN pg_class c ON c.oid = d.adrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public';
EOSQL
  # psql med tom resultatrad kan returnere blank linje -> normaliser
  if ! [ -s "$SNAPSHOT" ] || [ "$(head -c1 "$SNAPSHOT")" != "{" ]; then
    echo "{}" >"$SNAPSHOT"
  fi
else
  echo "{}" >"$SNAPSHOT"
fi

set +e
python3 "$SCRIPT_DIR/db-push-pty.py" "$@" >"$LOG" 2>&1
RC=$?
set -e

if [ "$RC" -ne 0 ]; then
  # Drizzle feilet: dump rå-loggen så feilen kan diagnostiseres, og
  # propager statusen videre.
  cat "$LOG"
  echo "[db-push] FEIL: drizzle-kit avsluttet med exit-kode $RC." >&2
  exit "$RC"
fi

# Suksess: la db-push-filter klassifisere statementene semantisk
# mot pre-push-snapshotet. Filteret returnerer non-zero hvis loggen
# tydeligvis inneholder DDL som ikke kan parses (fail-open).
#
# Bare send --pre-defaults når vi faktisk har et brukbart, ikke-tomt
# snapshot. Hvis psql ikke er tilgjengelig (f.eks. minimal CI-image)
# eller DATABASE_URL mangler, faller filteret tilbake til den smale
# syntaks-baserte allow-listen i stedet for å se på en tom DB som
# "alle defaults er nye = alle er reelle".
SNAP_CONTENT=$(cat "$SNAPSHOT" 2>/dev/null || echo "{}")
if [ "$SNAP_CONTENT" != "{}" ] && [ -n "$SNAP_CONTENT" ]; then
  python3 "$SCRIPT_DIR/db-push-filter.py" --pre-defaults "$SNAPSHOT" "$LOG"
else
  python3 "$SCRIPT_DIR/db-push-filter.py" "$LOG"
fi
FILTER_RC=$?

exit "$FILTER_RC"
