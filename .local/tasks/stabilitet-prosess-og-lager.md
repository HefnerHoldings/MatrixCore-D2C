# Prosess-stabilitet + lager-race-audit

## What & Why
Raske, lavrisiko-fixes som tetter hull i prosess-håndtering og lager-konsistens. Hver enkelt er liten, men samlet løfter de drift-stabiliteten merkbart og koster lite. Ingen overlapp med webhook-idempotens-tasken (T-A) eller pågående prosjekter-arbeid (#2966/#2967).

## Done looks like
- `unhandledRejection` trigger `gracefulShutdown` på samme måte som `uncaughtException` (med konfigurerbar overstyring for kjente "trygge" rejections som ikke skal felle prosessen).
- `recordTenantError` i Express error-middleware ventes på (med kort timeout) og har en fallback-log-skriver (stderr + valgfri fil) hvis DB-skriv feiler — incident-loggen tapes ikke lenger.
- Global Express-feilmiddleware skiller tydeligere på error-klasser (Zod-valideringsfeil → 422, auth → 401/403, kjente domain-errors → 4xx med kode, ukjente → 5xx redigert).
- Audit-rapport (`docs/architecture/21-inventory-race-audit.md`) som lister alle skriv-stier til `inventory_items`, `stock_movements` og lignende, og markerer hvilke som har `SELECT … FOR UPDATE` og hvilke som mangler. Mangler fikses der det er åpenbart trygt (lager-dekrement, reservasjons-konvertering, retur-økning).
- Sekvens-nummerering (`billing/sequence.ts`) auditeres for samme race-mønster — bruker `FOR UPDATE` eller `INSERT … RETURNING` med UNIQUE-constraint som tilbakefall.
- Scheduler får en enkel "currently-running"-status-tabell (eller in-memory + heartbeat) slik at en krasj kan plukke opp gjenværende jobber neste tick i stedet for å re-kjøre hele settet — første versjon er minimal (loggføring + skip-hvis-allerede-kjørt-siste-N-min for tunge jobber).
- WooCommerce in-memory token-bucket erstattes med Postgres-backed kvote-teller (samme tabell-mønster som `rate_limits`) så multi-node-deploy ikke kan sprenge raten — eller dokumentert som "akseptert risiko" hvis prod kun kjører 1 node.
- Nye tester: en for `unhandledRejection`-shutdown-flagg, en for error-middleware-fallback-log, og minst én ny race-test for lager-stien som mangler `FOR UPDATE`.

## Out of scope
- Webhook-idempotens (egen task T-A).
- `paymentEventBus` postgres-notify-reliability — egen senere.
- Stor refaktor av scheduler til en ekte queue (BullMQ/Temporal) — kun minimal resume-state nå.
- Endring av lager-modellen eller flytting til event-sourced inventory.
- Ny logging-infrastruktur — bruk eksisterende `logger`.

## Steps

1. **Prosess-handlers**: I `server/index.ts`: lift `unhandledRejection` til samme behandling som `uncaughtException` (graceful shutdown med konfigurerbar liste over kjente harmløse rejections via `UNHANDLED_REJECTION_IGNORE` env). Test ved å kaste en bevisst rejection i dev.
2. **Error-middleware**: Gjør `recordTenantError`-kallet awaited med 2s timeout. Wrap i try/catch; ved feil fall tilbake til `logger.error` med samme payload + en `INCIDENT_RECORDING_FAILED`-prefiks. Differensier 4xx (kjente klasser) vs 5xx (resten) tydeligere — Zod → 422 med felt-detaljer, NotFound → 404, Forbidden → 403.
3. **Lager-audit**: Grep `server/services/inventory/` og alle steder som UPDATE-er `inventory_items.quantity_on_hand` eller `reserved`. Lag rapport `docs/architecture/21-inventory-race-audit.md`. Fiks åpenbare mangler ved å wrappe i transaksjon + `SELECT … FOR UPDATE` på inventory-raden.
4. **Sekvens-audit**: Les `billing/sequence.ts` og evt. ordre-nummer-sekvens. Bekreft at de allerede er race-trygge; hvis ikke, fiks.
5. **Scheduler resume-state**: I `server/scheduler/index.ts` — for hver "tung" jobb (subscription-renewal, abandoned-cart, invoice-issue) sjekk om `automation_runs` har en `started_at` siste N minutter uten `completed_at` og skip i så fall (forhindrer dobbel-kjøring etter krasj-restart). Minimal — full state-machine kan komme senere.
6. **WooCommerce token-bucket**: Erstatt in-memory `TokenBucket` i `server/services/woocommerce/outbound.ts` med Postgres-backed teller (samme mønster som eksisterende `rate_limits`-tabell hvis den finnes — ellers en `outbound_rate_state`-mini-tabell). Hvis prod kun har 1 node, dokumentér aksept i koden + audit-rapporten i T-A.
7. **Tester**:
   - Vitest-test som kaster en `unhandledRejection` i en isolert prosess og verifiserer at shutdown-handler-en sender SIGTERM (eller setter et flag).
   - Test for error-middleware-fallback: mock `recordTenantError` til å kaste, sjekk at `logger.error` får `INCIDENT_RECORDING_FAILED`.
   - Race-test for et nylig fikset lager-skriv (parallelt 100 dekrement-kall, forvent korrekt sum).

## Architectural constraints
- Test-DB-guard krever `DATABASE_URL` med `test`/`ci`/`vitest` — bruk `ALLOW_TEST_AGAINST_NON_TEST_DB=1` kun lokalt.
- Bruk eksisterende `logger` — ikke introduser ny logger.
- Scheduler-skip-logikken må ikke blokkere første kjøring etter normal serverrestart (sjekk `started_at` < 10 min ELLER `process_pid` matcher).
- WooCommerce-tabellen må scopes pr. (tenant_id, site_id) for raten.

## Relevant files
- `server/index.ts:159-183,312-337`
- `server/scheduler/index.ts:248-257`
- `server/services/woocommerce/outbound.ts:55,138`
- `server/services/inventory/`
- `server/services/billing/sequence.ts`
- `server/db-scope.ts`
