#!/usr/bin/env bash
# Task #3099 — Dry-run for RLS-prod-hardening.
#
# Kjører test-suiten med `RLS_ENFORCED=true` slik at Postgres
# `FORCE ROW LEVEL SECURITY` håndheves på `orders`, `customers`,
# `communication_logs`, `audit_logs`, `dsar_requests`. Eventuelle
# test-feil samles og oversettes til "rute X mangler scope" — det er
# nettopp det vi vil vite før vi vrir på flagget i prod.
#
# Bruks-mønster:
#
#   # 1) Provisjon en isolert shadow-DB (kopi av prod-snapshot):
#   createdb matrixcore_rls_shadow
#   pg_restore -d matrixcore_rls_shadow prod-snapshot.dump
#
#   # 2) Kjør dry-run mot den. Skriptet nekter å kjøre mot DB-er som
#   #    ikke har 'shadow', 'dryrun' eller 'test' i navnet — for å
#   #    hindre at noen ved et uhell hardener prod-DB-en (FORCE RLS
#   #    blokkerer alle queries som ikke setter GUC).
#   DATABASE_URL=postgresql://.../matrixcore_rls_shadow \
#     bash scripts/rls-dry-run.sh
#
# Skriptet er bevisst en wrapper rundt `scripts/run-tests.sh` — vi vil
# at SAMME test-suite som CI kjører skal fyre med RLS enforcing, slik
# at vi fanger glemt-scope-regresjoner på tvers av hele backenden.
#
# Exit-koder:
#   0 — alle tester grønne under FORCE RLS (trygt å skru på flagget)
#   1 — én eller flere tester feilet; se rapport for funn
#   2 — fail-safe-guard avbrøt (ikke en test-DB)
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# -----------------------------------------------------------------------------
# 1. Safety-guard: nekt kjøring mot ikke-test-DB.
# -----------------------------------------------------------------------------
if [ -z "${DATABASE_URL:-}" ]; then
  echo "::: AVBRUTT: DATABASE_URL er ikke satt. Pek på en isolert shadow-DB."
  exit 2
fi

DB_NAME="$(printf '%s' "$DATABASE_URL" | sed -E 's#^[^?]*/([^/?]+)(\?.*)?$#\1#')"
case "$DB_NAME" in
  *shadow*|*dryrun*|*dry_run*|*test*|*_test*|*ci*|*vitest*) ;;
  *)
    cat <<EOF
::: AVBRUTT: DATABASE_URL peker på '$DB_NAME' som ikke ser ut som en
::: shadow-/test-DB. Skriptet aktiverer 'FORCE ROW LEVEL SECURITY' på
::: orders/customers/communication_logs/audit_logs/dsar_requests, som
::: vil blokkere ALLE queries som ikke setter app.current_tenant_id.
:::
::: Provisjon en kopi (createdb matrixcore_rls_shadow + pg_restore) og
::: pek DATABASE_URL dit. DB-navnet må inneholde 'shadow', 'dryrun' eller
::: 'test' for at guarden skal slippe forbi.
EOF
    exit 2
    ;;
esac

REPORT_DIR="${RLS_DRY_RUN_REPORT_DIR:-$REPO_ROOT/.local/rls-dry-run}"
mkdir -p "$REPORT_DIR"
RUN_TS="$(date -u +%Y%m%dT%H%M%SZ)"
TEST_LOG="$REPORT_DIR/test-output-$RUN_TS.log"
REPORT_FILE="$REPORT_DIR/report-$RUN_TS.txt"

echo "::: RLS dry-run starter"
echo ":::   DB:       $DB_NAME"
echo ":::   Log:      $TEST_LOG"
echo ":::   Rapport:  $REPORT_FILE"
echo

# -----------------------------------------------------------------------------
# 2. Aktiver FORCE RLS på sjekk-tabellene før vi kjører testene.
#    `ensureTenantRlsPolicies()` gjør det automatisk når RLS_ENFORCED=true,
#    men vi gjør det eksplisitt her også for å sikre at FORCE er på selv
#    om en eldre policy-snapshot ligger i shadow-DB-en.
# -----------------------------------------------------------------------------
echo "::: Aktiverer FORCE ROW LEVEL SECURITY på de fem RLS-tabellene..."
RLS_ENFORCED=true npx tsx --eval "
  import('./server/services/tenant-rls-ensure.ts').then(async (m) => {
    await m.ensureTenantRlsPolicies();
    console.log('[ok] policy ensure ferdig under RLS_ENFORCED=true');
    process.exit(0);
  }).catch((err) => {
    console.error('[fail] ensureTenantRlsPolicies:', err?.message || err);
    process.exit(1);
  });
" || {
  echo "::: AVBRUTT: kunne ikke aktivere FORCE RLS. Sjekk DB-tilgang."
  exit 1
}

# -----------------------------------------------------------------------------
# 3. Kjør test-suiten under enforcing-modus. Vi fanger både stdout og
#    stderr til loggen så `rls-dry-run-parse.mjs` kan grave i den.
# -----------------------------------------------------------------------------
echo
echo "::: Kjører test-suiten med RLS_ENFORCED=true (kan ta noen minutter)..."
# `run-tests.sh` har sin egen DB-navne-guard som bare aksepterer
# 'test|_test|ci|vitest'. Vi har allerede en strengere guard øverst som
# tillater 'shadow|dryrun' i tillegg, så vi setter
# ALLOW_TEST_AGAINST_NON_TEST_DB=1 for å la run-tests.sh slippe forbi
# sin egen guard når DB-navnet er f.eks. 'matrixcore_rls_shadow'.
set +e
RLS_ENFORCED=true ALLOW_TEST_AGAINST_NON_TEST_DB=1 \
  bash "$REPO_ROOT/scripts/run-tests.sh" >"$TEST_LOG" 2>&1
TEST_EXIT=$?
set -e

# -----------------------------------------------------------------------------
# 4. Restore: skru FORCE av igjen så shadow-DB-en kan brukes til andre
#    eksperimenter uten å blokkere alle queries.
# -----------------------------------------------------------------------------
echo
echo "::: Ruller tilbake til NO FORCE ROW LEVEL SECURITY..."
RLS_ENFORCED=false npx tsx --eval "
  import('./server/services/tenant-rls-ensure.ts').then(async (m) => {
    await m.ensureTenantRlsPolicies();
    console.log('[ok] tilbake til permissive mode');
    process.exit(0);
  }).catch((err) => {
    console.error('[warn] kunne ikke rulle tilbake:', err?.message || err);
    process.exit(0);
  });
" || true

# -----------------------------------------------------------------------------
# 5. Parser test-loggen og skriver en menneskelig rapport.
# -----------------------------------------------------------------------------
echo
echo "::: Analyserer test-output..."
node "$REPO_ROOT/scripts/rls-dry-run-parse.mjs" "$TEST_LOG" "$TEST_EXIT" \
  | tee "$REPORT_FILE"

echo
if [ "$TEST_EXIT" -eq 0 ]; then
  echo "::: DRY-RUN GRØNN — trygt å sette RLS_ENFORCED=true i staging."
else
  echo "::: DRY-RUN RØD — se rapport over og fiks funn før prod."
fi
exit "$TEST_EXIT"
