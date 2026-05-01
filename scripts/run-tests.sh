#!/usr/bin/env bash
# Kjør alle node:test-filer under server/ med tsx, og deretter
# Vitest-suiten for storefront-fronten. Brukes som `test`-validation
# (se .local/skills/validation) slik at ett enkelt testrun fanger
# regresjoner både i backend og i storefront-fronten.
#
# Begge suitene kjøres alltid — slik at en feilende server-test ikke
# maskerer en feilende front-test (eller motsatt). Skriptet ender med
# exit-koden til den siste feilende suiten, eller 0 hvis alt er grønt.
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

OVERALL_EXIT=0

mapfile -t TEST_FILES < <(find server -name '*.test.ts' -not -path '*/node_modules/*' | sort)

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

exit "$OVERALL_EXIT"
