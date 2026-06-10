# Persister V1 legacy-tellere

## What & Why
Storefront-V1-rutene har in-memory tellere som teller hver gang en forespørsel må falle tilbake til legacy-koden via `callLegacy()`. Tellerne brukes av drift for å prioritere hvilke endepunkter som bør migreres bort fra legacy. Problemet: tellerne ligger i RAM og nullstilles hver gang admin-prosessen restartes — som er nettopp det som skjer hver gang noen bruker Storefront-deploy-panelet (siden hele poenget med panelet er restart). Drift mister derfor 24-timers-historikken sin akkurat når de trenger den mest.

## Done looks like
- Legacy-forward-events skrives til en ny Drizzle-tabell `storefront_legacy_forward_buckets` (timesbøtter per endepunkt-kind).
- Eksisterende `recordLegacyForward()` skriver fortsatt til in-memory bus for sub-second-latens, men flusher til DB hvert 60. sekund.
- Lese-API-et (`GET /api/admin/storefront-legacy-forwards`) returnerer historikk fra DB pluss live in-memory-buffer for siste minutt.
- Nattlig prune-jobb sletter rader eldre enn 30 dager (konfigurerbar via env `STOREFRONT_LEGACY_FORWARDS_RETENTION_DAYS` 7-365 og `system_settings`-nøkkel `storefront_legacy_forwards_retention`).
- Tellerne overlever admin-restart — drift ser fortsatt 24t-/7d-historikken etter at deploy-restart er fullført.
- "Tellere siden …"-undertekst viser `MIN(bucket_start)` fra DB, ikke prosess-oppstart-tid.

## Out of scope
- UI-endringer i Storefront-deploy-panelet (panelet bruker eksisterende endepunkt-format, ingen kontrakt-endring).
- Migrasjon av legacy-endepunkter til v1-handlere (selve poenget med tellerne er å prioritere dette arbeidet, ikke å gjøre det).

## Steps
1. **Schema** — Legg til `storefront_legacy_forward_buckets` (id, kind, bucket_start (time-truncated), count, sample_meta jsonb, created_at) med indeks på (kind, bucket_start) i `shared/schema/`-mappen. Push via `npm run db:push -- --force`.
2. **Service-rewrite** — Utvid `legacy-forwarding-telemetry.ts` med en bakgrunns-flusher som UPSERT-er buckets hvert 60. sekund og leser fra DB ved oppstart for å rehydrere in-memory-bufferet.
3. **Read-API** — Oppdater `GET /api/admin/storefront-legacy-forwards`-endepunktet til å returnere DB + live-buffer i samme respons-format som før (ingen klient-kontrakt-endring).
4. **Prune-jobb** — Legg til `processStorefrontLegacyForwardsPrune` i `server/scheduler/` med samme mønster som `processDriftskoSnoozeHistoryPrune`. Wire inn i `runDailyTasks`.
5. **Replit-md gotcha** — Oppdater retention-listen i replit.md under "Retention på telemetri-tabeller".
6. **Test** — Vitest-test som verifiserer at flush + rehydrering virker (HAS_DB-gating, samme mønster som `driftsko-snooze-history.test.ts`).

## Relevant files
- `server/services/legacy-forwarding-telemetry.ts`
- `server/routes/storefront-v1.ts:508`
- `server/routes/admin-storefront-deploy.ts`
- `server/scheduler/`
- `shared/schema/`
- `replit.md`
