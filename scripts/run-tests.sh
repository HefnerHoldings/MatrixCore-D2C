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

# Guard: integrasjonstestene skriver ekte rader (ordre, kunder, gavekort,
# nyhetsbrev osv.) til den DB-en `DATABASE_URL` peker på. Kjør de derfor
# ALDRI mot dev/prod-DB-en — bare mot en DB som er eksplisitt merket som
# test. Aksepterte markører i DB-navnet: `test`, `_test`, `ci`, `vitest`.
# Override (på eget ansvar) med ALLOW_TEST_AGAINST_NON_TEST_DB=1.
if [ -n "${DATABASE_URL:-}" ] && [ "${ALLOW_TEST_AGAINST_NON_TEST_DB:-0}" != "1" ]; then
  DB_NAME="$(printf '%s' "$DATABASE_URL" | sed -E 's#^[^?]*/([^/?]+)(\?.*)?$#\1#')"
  case "$DB_NAME" in
    *test*|*_test*|*ci*|*vitest*) ;;
    *)
      echo "::: AVBRUTT: DATABASE_URL peker på en DB ('$DB_NAME') som ikke ser ut som"
      echo "::: en test-DB. Integrasjonstestene skriver Ola-ordre, customer-fallback-kunder,"
      echo "::: nyhetsbrev-stubs osv. og vil forurense dev-DB-en."
      echo ":::"
      echo "::: Løsning:"
      echo ":::   1. Provisjon en egen test-DB og sett DATABASE_URL til den"
      echo ":::      (DB-navnet må inneholde 'test', '_test', 'ci' eller 'vitest'), eller"
      echo ":::   2. kjør med ALLOW_TEST_AGAINST_NON_TEST_DB=1 hvis du VET hva du gjør."
      exit 2
      ;;
  esac
fi

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL not set — skipping schema-sync pre-step. Tests that need DB will skip themselves."
elif [ "${SKIP_DB_SYNC:-0}" = "1" ]; then
  echo "SKIP_DB_SYNC=1 — hopper over schema-sync."
else
  echo "Synker test-DB-schema mot shared/schema/* (db-push-noninteractive)..."
  bash "$REPO_ROOT/scripts/db-push-noninteractive.sh"
  DB_SYNC_EXIT=$?
  # Task #2988 — Eksplisitt exit-mønster når drizzle-kit blokkeres av
  # destruktive prompts. `db-push-filter.py` returnerer 3 når loggen
  # inneholder DROP TABLE/COLUMN/INDEX/CONSTRAINT. Drizzle-kit selv
  # avbryter også non-zero hvis "No, abort" velges på et data-loss-
  # prompt. I begge tilfeller vil constraint-/integrasjons-testene under
  # kjøre mot en out-of-sync test-DB og produsere kryptiske feil — så
  # vi aborterer her med en tydelig melding i stedet for å fortsette.
  if [ "$DB_SYNC_EXIT" -eq 3 ]; then
    echo
    echo "::: AVBRUTT: schema-sync oppdaget destruktive endringer (DROP TABLE/"
    echo "::: COLUMN/INDEX/CONSTRAINT) som ble auto-avvist av db-push-filter."
    echo ":::"
    echo "::: Slik fortsetter du:"
    echo ":::   1. Legg objektet tilbake i shared/schema/, ELLER"
    echo ":::   2. anerkjenn dropp-en: ALLOW_DESTRUCTIVE_DB_PUSH=1 npm run db:push -- --force"
    echo ":::      og kjør test-suiten på nytt."
    exit "$DB_SYNC_EXIT"
  elif [ "$DB_SYNC_EXIT" -ne 0 ]; then
    echo
    echo "::: AVBRUTT: schema-sync FAILED (exit $DB_SYNC_EXIT)."
    echo "::: Test-DB-en er ikke i synk med shared/schema/* — constraint- og"
    echo "::: integrasjons-testene ville rapportert misvisende feil. Løs"
    echo "::: schema-feilen først (kjør 'bash scripts/db-push-noninteractive.sh'"
    echo "::: lokalt for å se hele drizzle-kit-loggen) og prøv igjen."
    exit "$DB_SYNC_EXIT"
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

# Task #812 — Klient/admin Vitest-suite. Egen config (vitest.config.client.ts)
# fordi client-en bruker andre alias enn storefront-templatet. Kjøres alltid
# slik at en feilende admin-test ikke maskerer en feilende storefront-test.
CLIENT_VITEST_CONFIG="$REPO_ROOT/vitest.config.client.ts"
if [ -f "$CLIENT_VITEST_CONFIG" ]; then
  echo
  echo "Running admin/client Vitest suite ($CLIENT_VITEST_CONFIG)"
  echo
  (cd "$REPO_ROOT" && npx vitest --config "$CLIENT_VITEST_CONFIG" run)
  CLIENT_EXIT=$?
  if [ "$CLIENT_EXIT" -ne 0 ]; then
    OVERALL_EXIT=$CLIENT_EXIT
    echo
    echo "::: Admin/client tests FAILED (exit $CLIENT_EXIT)."
  fi
else
  echo "No client Vitest config at $CLIENT_VITEST_CONFIG, skipping client tests."
fi

# Task #638 / #645 — Kontrakt-smoke for Hello-Front, alltid en del av
# test-suiten. Strategi:
#   1. Hvis det allerede kjører en server på CONTRACT_SMOKE_BASE
#      (default :5000 — workflow «Start application»), bruker vi den.
#   2. Ellers booter vi en egen test-server med `tsx server/index.ts`
#      på en ledig port og venter på `/api/health`. Den ekte boot-en
#      kjører `ensureHelloFront`, så `hello-front`-slug-en finnes når
#      smoke-en kjører. Vi rydder alltid opp prosessen i exit-trap.
#   3. Smoke-feil propagerer til OVERALL_EXIT — CI/test-runs faller
#      hvis en front bryter storefront-kontrakten.
#
# Kan skippes med SKIP_CONTRACT_SMOKE=1 (f.eks. når DATABASE_URL ikke er
# satt og man bare vil kjøre rene unit-tester lokalt).
SMOKE_BASE="${CONTRACT_SMOKE_BASE:-http://localhost:5000}"
SMOKE_SLUG="${CONTRACT_SMOKE_SLUG:-hello-front}"
SMOKE_SERVER_PID=""
SMOKE_SERVER_LOG=""

cleanup_smoke_server() {
  if [ -n "$SMOKE_SERVER_PID" ] && kill -0 "$SMOKE_SERVER_PID" 2>/dev/null; then
    echo "Stopper midlertidig kontrakt-smoke-server (pid=$SMOKE_SERVER_PID)..."
    kill "$SMOKE_SERVER_PID" 2>/dev/null || true
    # Gi den et sekund på å rydde opp før vi tvinger.
    for _ in 1 2 3 4 5; do
      kill -0 "$SMOKE_SERVER_PID" 2>/dev/null || break
      sleep 1
    done
    kill -9 "$SMOKE_SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup_smoke_server EXIT

# Finn en ledig TCP-port (Python er alltid tilgjengelig i Replit-imaget).
find_free_port() {
  python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()'
}

# Vent på /api/health i opp til ~60s.
wait_for_health() {
  local url="$1"
  for _ in $(seq 1 60); do
    if curl --silent --fail --max-time 2 "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

if [ "${SKIP_CONTRACT_SMOKE:-0}" = "1" ]; then
  echo
  echo "SKIP_CONTRACT_SMOKE=1 — hopper over Hello-Front kontrakt-smoke."
else
  echo
  if curl --silent --fail --max-time 2 "$SMOKE_BASE/api/health" >/dev/null 2>&1; then
    echo "Bruker eksisterende server på $SMOKE_BASE for kontrakt-smoke."
  elif [ -z "${DATABASE_URL:-}" ]; then
    echo "DATABASE_URL ikke satt — kan ikke boote test-server for kontrakt-smoke."
    echo "::: Hello-Front kontrakt-smoke FAILED (mangler DATABASE_URL)."
    OVERALL_EXIT=1
    SMOKE_BASE=""
  else
    SMOKE_PORT="$(find_free_port)"
    SMOKE_BASE="http://127.0.0.1:${SMOKE_PORT}"
    SMOKE_SERVER_LOG="$(mktemp -t contract-smoke-server.XXXXXX.log)"
    echo "Ingen kjørende server — booter midlertidig test-server på port $SMOKE_PORT."
    echo "Server-log: $SMOKE_SERVER_LOG"
    # NODE_ENV=development er bevisst valgt slik at server/index.ts ikke
    # forsøker å bygge dist/-static og slik at vite-dev-middleware kan
    # boote uten et bygg-steg. Smoke-en treffer kun /api/* og bryr seg
    # ikke om frontend-html.
    NODE_ENV=development PORT="$SMOKE_PORT" \
      npx tsx "$REPO_ROOT/server/index.ts" >"$SMOKE_SERVER_LOG" 2>&1 &
    SMOKE_SERVER_PID=$!
    if ! wait_for_health "$SMOKE_BASE/api/health"; then
      echo "::: Test-serveren kom aldri til /api/health innen tidsfristen."
      echo "--- siste 80 linjer fra $SMOKE_SERVER_LOG ---"
      tail -n 80 "$SMOKE_SERVER_LOG" || true
      echo "::: Hello-Front kontrakt-smoke FAILED (server-boot)."
      OVERALL_EXIT=1
      SMOKE_BASE=""
    fi
  fi

  if [ -n "$SMOKE_BASE" ]; then
    echo
    echo "Kjører Hello-Front kontrakt-smoke mot $SMOKE_BASE (slug=$SMOKE_SLUG)..."
    BASE_URL="$SMOKE_BASE" npx tsx "$REPO_ROOT/scripts/contract-smoke.ts" --slug="$SMOKE_SLUG"
    SMOKE_EXIT=$?
    if [ "$SMOKE_EXIT" -ne 0 ]; then
      OVERALL_EXIT=$SMOKE_EXIT
      echo
      echo "::: Hello-Front kontrakt-smoke FAILED (exit $SMOKE_EXIT)."
    fi
  fi
fi

# Task #800 — Stub-audit smoke for de ti tidligere stub-endepunktene
# (`scripts/smoke-test-stub-audit.ts`). Følger samme mønster som
# Hello-Front kontrakt-smoke: kjøres bare når `/api/health` svarer
# (gjenbruker samme `$SMOKE_BASE` som ble booted/funnet over), ellers
# hoppes den over slik at run-tests.sh forblir trygg å kjøre i en ren CI
# uten kjørende server. Kjøres FØR `cleanup_smoke_server` slik at en
# midlertidig boot-et test-server fortsatt er i live.
if [ "${SKIP_STUB_AUDIT_SMOKE:-0}" = "1" ]; then
  echo
  echo "SKIP_STUB_AUDIT_SMOKE=1 — hopper over stub-audit smoke."
elif [ -n "$SMOKE_BASE" ] && curl --silent --fail --max-time 2 "$SMOKE_BASE/api/health" >/dev/null 2>&1; then
  echo
  echo "Kjører stub-audit smoke mot $SMOKE_BASE..."
  BASE_URL="$SMOKE_BASE" npx tsx "$REPO_ROOT/scripts/smoke-test-stub-audit.ts"
  STUB_SMOKE_EXIT=$?
  if [ "$STUB_SMOKE_EXIT" -ne 0 ]; then
    OVERALL_EXIT=$STUB_SMOKE_EXIT
    echo
    echo "::: Stub-audit smoke FAILED (exit $STUB_SMOKE_EXIT)."
  fi
else
  echo
  echo "Ingen lokal server på \$SMOKE_BASE/api/health — hopper over stub-audit smoke."
fi

cleanup_smoke_server
SMOKE_SERVER_PID=""

# Task #953 — Lint-guard mot nakne fetch()-kall i partner-portalen.
# Hindrer at en ny section legger til fetch("/api/partner/...") uten
# `credentials: "include"` og bryter cross-subdomene-innloggingen.
echo
echo "Sjekker at portalen ikke har nakne fetch()-kall..."
node "$REPO_ROOT/scripts/check-portal-no-naked-fetch.mjs"
PORTAL_FETCH_EXIT=$?
if [ "$PORTAL_FETCH_EXIT" -ne 0 ]; then
  OVERALL_EXIT=$PORTAL_FETCH_EXIT
  echo
  echo "::: Portal naken-fetch-sjekk FAILED (exit $PORTAL_FETCH_EXIT)."
fi

# Task #1560 — Lint-guard mot nakne fetch()-kall i kunde-portalen
# (Min side). Samme problem-mønster som partner-portalen: en ny seksjon
# kan glemme `credentials: "include"`/tenant-headeren og bryte
# SMS/e-post-login uten at noen merker det før produksjon.
echo
echo "Sjekker at Min side ikke har nakne fetch()-kall..."
node "$REPO_ROOT/scripts/check-min-side-no-naked-fetch.mjs"
MIN_SIDE_FETCH_EXIT=$?
if [ "$MIN_SIDE_FETCH_EXIT" -ne 0 ]; then
  OVERALL_EXIT=$MIN_SIDE_FETCH_EXIT
  echo
  echo "::: Min side naken-fetch-sjekk FAILED (exit $MIN_SIDE_FETCH_EXIT)."
fi

# Task #1730 — i18n lint-guard: fanger opp hardkodet norsk tekst (æ/ø/å)
# i admin .tsx-filer som ikke er pakket inn i t("...") i18n-kall.
# Hindrer at nye admin-komponenter introduserer hardkodet tekst som ikke
# kan oversettes.
echo
echo "Sjekker at admin-komponenter ikke har hardkodet norsk tekst (i18n-lint)..."
node "$REPO_ROOT/scripts/check-admin-i18n.mjs"
I18N_EXIT=$?
if [ "$I18N_EXIT" -ne 0 ]; then
  OVERALL_EXIT=$I18N_EXIT
  echo
  echo "::: Admin i18n-lint FAILED (exit $I18N_EXIT)."
fi

# Task #1888 — Cache-invalideringssjekk. Fanger opp katalog-mutasjoner
# (products / product_images / product_inventory / product_economics /
# bundles / stock_per_warehouse) som glemmer å kalle
# `invalidateStorefrontProductsCache()` eller `withCacheInvalidation(scope, fn)`.
# Bygget bryter med tydelig norsk feilmelding hvis en ny fil glemmer
# invalidering — uten dette ville en stale storefront-list-cache (60s TTL)
# vist gamle priser/lager helt til neste evict.
echo
echo "Sjekker at katalog-mutasjoner kaller cache-invalidering..."
node "$REPO_ROOT/scripts/check-cache-invalidation.mjs"
CACHE_INVALIDATION_EXIT=$?
if [ "$CACHE_INVALIDATION_EXIT" -ne 0 ]; then
  OVERALL_EXIT=$CACHE_INVALIDATION_EXIT
  echo
  echo "::: Cache-invalideringssjekk FAILED (exit $CACHE_INVALIDATION_EXIT)."
fi

# Task #1912 — Regresjonstester for `isFunctionBody()`-scope-deteksjonen
# i cache-invalideringslint-en. Fanger TS-konstruksjoner (generics,
# intersection/union-retur-typer, type-literal-retur, overloads,
# dekoratører) som tidligere lurte scope-walkeren og kunne maskere
# uwrappede mutasjoner som ren-kode.
echo
echo "Kjører enhets-tester for isFunctionBody (cache-invalideringslint)..."
npx tsx --test "$REPO_ROOT/scripts/check-cache-invalidation.test.mjs"
CACHE_INVALIDATION_TEST_EXIT=$?
if [ "$CACHE_INVALIDATION_TEST_EXIT" -ne 0 ]; then
  OVERALL_EXIT=$CACHE_INVALIDATION_TEST_EXIT
  echo
  echo "::: isFunctionBody-tester FAILED (exit $CACHE_INVALIDATION_TEST_EXIT)."
fi

# Task #1728 — Lint-guard mot hardkodet norsk tekst (æ/ø/å) i admin-komponenter.
# Bruker en ratchet-baseline (scripts/.norwegian-i18n-baseline.json) slik at
# eksisterende violations er grandfathered inn, men nye regressions feiler CI.
# Kjør med --update-baseline for å låse ny baseline etter at violations er redusert.
echo
echo "Sjekker at admin-komponenter ikke introduserer ny hardkodet norsk tekst..."
node "$REPO_ROOT/scripts/check-admin-no-hardcoded-norwegian.mjs"
NORWEGIAN_EXIT=$?
if [ "$NORWEGIAN_EXIT" -ne 0 ]; then
  OVERALL_EXIT=$NORWEGIAN_EXIT
  echo
  echo "::: Admin norsk-tekst-sjekk FAILED (exit $NORWEGIAN_EXIT)."
fi

# Task #3025 — Helpdesk-agent eval-suite. Kjører JSON-cases gjennom
# en deterministisk mock-LLM-fixture og asserter at decision matcher
# forventet utfall (intent-presisjon) og at ingen destruktive verktøy
# slipper utenom HITL-køen. Skriver drift-rapport til
# helpdesk-agent-evals/drift-report.json som kan lastes opp som CI-
# artefakt for trending av kvalitet over tid.
HELPDESK_EVAL_DIR="$REPO_ROOT/helpdesk-agent-evals"
if [ -f "$HELPDESK_EVAL_DIR/vitest.config.ts" ]; then
  echo
  echo "Kjører helpdesk-agent eval-suite ($HELPDESK_EVAL_DIR)..."
  (cd "$HELPDESK_EVAL_DIR" && npx vitest run)
  HELPDESK_EVAL_EXIT=$?
  if [ "$HELPDESK_EVAL_EXIT" -ne 0 ]; then
    OVERALL_EXIT=$HELPDESK_EVAL_EXIT
    echo
    echo "::: Helpdesk-agent eval-suite FAILED (exit $HELPDESK_EVAL_EXIT)."
    echo "::: Se helpdesk-agent-evals/drift-report.json for failed_cases."
  fi
fi

exit "$OVERALL_EXIT"
