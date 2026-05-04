#!/usr/bin/env bash
# Kjør alle node:test-filer under server/ med tsx, og deretter
# Vitest-suiten for storefront-fronten. Brukes som `test`-validation
# (se .local/skills/validation) slik at ett enkelt testrun fanger
# regresjoner både i backend og i storefront-fronten.
#
# Begge suitene kjøres alltid — slik at en feilende server-test ikke
# maskerer en feilende front-test (eller motsatt). Skriptet ender med
# exit-koden til den siste feilende suiten, eller 0 hvis alt er grønt.
#
# Pre-step (Task #571): synker test-DB-schemaet mot `shared/schema/*` før
# vi kjører testene. Integration-testene (f.eks.
# `server/services/payments/webhook-handlers.integration.test.ts`)
# bruker Drizzle `.returning()` mot `orders` og krasjer med
# `column "kind" does not exist` hvis DATABASE_URL peker på en DB der
# nye kolonner ikke er pushet. Vi kjører en ikke-interaktiv `db:push`
# (driven via `scripts/db-push-pty.py`) slik at validation-flowen er
# selv-helbredende. Kan skippes med `SKIP_DB_SYNC=1` lokalt hvis du
# kjenner DB-en er i synk og vil spare ~10s.
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

OVERALL_EXIT=0

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL not set — skipping schema-sync pre-step. Tests that need DB will skip themselves."
elif [ "${SKIP_DB_SYNC:-0}" = "1" ]; then
  echo "SKIP_DB_SYNC=1 — hopper over schema-sync."
else
  echo "Synker test-DB-schema mot shared/schema/* (db-push-noninteractive)..."
  bash "$REPO_ROOT/scripts/db-push-noninteractive.sh"
  DB_SYNC_EXIT=$?
  if [ "$DB_SYNC_EXIT" -ne 0 ]; then
    echo "::: schema-sync FAILED (exit $DB_SYNC_EXIT). Fortsetter likevel — tester kan rapportere mer presise schema-feil."
    OVERALL_EXIT=$DB_SYNC_EXIT
  fi
  echo
fi

mapfile -t TEST_FILES < <(find server scripts -name '*.test.ts' -not -path '*/node_modules/*' | sort)

if [ "${#TEST_FILES[@]}" -eq 0 ]; then
  echo "No server test files found under server/"
else
  echo "Running ${#TEST_FILES[@]} server test file(s):"
  printf '  - %s\n' "${TEST_FILES[@]}"
  echo
  # --test-force-exit: kreves for integrasjonstester som booter Express +
  # stubber storage/db. Slike tester etterlater åpne handles (pg pool,
  # fire-and-forget bakgrunnsjobber) som ellers vil holde prosessen i live.
  npx tsx --test --test-force-exit "${TEST_FILES[@]}"
  SERVER_EXIT=$?
  if [ "$SERVER_EXIT" -ne 0 ]; then
    OVERALL_EXIT=$SERVER_EXIT
    echo
    echo "::: Server tests FAILED (exit $SERVER_EXIT). Fortsetter med front-tester."
  fi
fi

STOREFRONT_DIR="$REPO_ROOT/artifacts/storefront-template"
if [ -f "$STOREFRONT_DIR/vitest.config.ts" ] || [ -f "$STOREFRONT_DIR/vitest.config.js" ]; then
  echo
  echo "Running storefront frontend Vitest suite in $STOREFRONT_DIR"
  echo
  (cd "$STOREFRONT_DIR" && npx vitest run)
  FRONT_EXIT=$?
  if [ "$FRONT_EXIT" -ne 0 ]; then
    OVERALL_EXIT=$FRONT_EXIT
    echo
    echo "::: Storefront frontend tests FAILED (exit $FRONT_EXIT)."
  fi
else
  echo "No Vitest config found in $STOREFRONT_DIR, skipping frontend tests."
fi

# Task #1015 — komponent-tester for admin-shell (client/src/**). Egen
# Vitest-config (`vitest.config.ts` i repo-roten) bruker jsdom +
# @testing-library/react. Suiten dekker bl.a. RecurringAlertsSection
# (Task #1015) og openMappingForEdit-flyten i Integrasjoner (Task #990),
# og kjøres som del av validation-stega slik at toggle / status-badge /
# CSV-eksport / alarm-navigasjons-regresjoner fanges på lik linje med
# backend-tester.
if [ -f "$REPO_ROOT/vitest.config.ts" ]; then
  echo
  echo "Running client (admin-shell) Vitest suite via $REPO_ROOT/vitest.config.ts"
  echo
  (cd "$REPO_ROOT" && npx vitest run --config vitest.config.ts)
  CLIENT_EXIT=$?
  if [ "$CLIENT_EXIT" -ne 0 ]; then
    OVERALL_EXIT=$CLIENT_EXIT
    echo
    echo "::: Client (admin-shell) tests FAILED (exit $CLIENT_EXIT)."
  fi
else
  echo "No vitest.config.ts at repo root — skipping client (admin-shell) tests."
fi

# Task #638 — Kontrakt-smoke for Hello-Front. Kjøres bare når serveren
# faktisk er oppe (workflow `Start application` lytter på :5000), ellers
# ville smoke-en alltid feile i en ren CI-kjøring. Vi pinger /api/health
# og hopper over hvis ingen server svarer — dette holder run-tests.sh
# trygg å kjøre lokalt og som validation step.
SMOKE_BASE="${CONTRACT_SMOKE_BASE:-http://localhost:5000}"
SMOKE_SLUG="${CONTRACT_SMOKE_SLUG:-hello-front}"
if [ "${SKIP_CONTRACT_SMOKE:-0}" = "1" ]; then
  echo
  echo "SKIP_CONTRACT_SMOKE=1 — hopper over Hello-Front kontrakt-smoke."
elif curl --silent --fail --max-time 2 "$SMOKE_BASE/api/health" >/dev/null 2>&1; then
  echo
  echo "Kjører Hello-Front kontrakt-smoke mot $SMOKE_BASE (slug=$SMOKE_SLUG)..."
  BASE_URL="$SMOKE_BASE" npx tsx "$REPO_ROOT/scripts/contract-smoke.ts" --slug="$SMOKE_SLUG"
  SMOKE_EXIT=$?
  if [ "$SMOKE_EXIT" -ne 0 ]; then
    OVERALL_EXIT=$SMOKE_EXIT
    echo
    echo "::: Hello-Front kontrakt-smoke FAILED (exit $SMOKE_EXIT)."
  fi
else
  echo
  echo "Ingen lokal server på $SMOKE_BASE/api/health — hopper over kontrakt-smoke."
  echo "Sett SMOKE_BASE eller start workflow «Start application» for å kjøre den."
fi

exit "$OVERALL_EXIT"
