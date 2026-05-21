# Telemetri-retention og partisjonering

Task #2980 (DB T-E). Dokumenterer hvordan vekst-tabellene i MatrixCORE holdes på en sunn størrelse, hvor retention konfigureres, og hvordan partisjonering kan slås på når en tabell vokser ut av batched DELETE.

## Hvorfor

Telemetri-tabellene (tracking-events, audit-logger, system-events, AI-latency-samples osv.) vokser lineært med trafikk og brukere. Uten retention vokser de ubegrenset og gjør både `pg_dump`, indeks-vedlikehold og admin-dashbordet tregt. Vi har valgt to mønstre:

1. **Batched DELETE med retention pr. tabell** (default-tilnærming). Funker bra opp til ~50 mill. rader.
2. **Månedlig RANGE-partisjonering på `created_at`** (opt-in). Brukes når en tabell passerer ~50 mill. rader eller når DELETE-er begynner å konkurrere med skriving. Da dropper vi hele partisjoner i stedet.

## Tabeller dekket av nattlig prune-jobb

Alle jobber kjører fra `runDailyTasks` i `server/scheduler/index.ts` og loggføres i `automation_runs` (én rad pr. kjøring, med `reference_id='global'`).

| Tabell | Prune-jobb | Default retention | system_settings-nøkkel | Env-override | Range |
| --- | --- | --- | --- | --- | --- |
| `audit_logs` | `processActivityLogPrune` (Task #2280) | 365 d | `activity_log_retention` | `ACTIVITY_LOG_RETENTION_DAYS` | 30–1825 |
| `system_events` | `processSystemEventsPrune` (Task #2980) | 30 d | `system_events_retention` | `SYSTEM_EVENTS_RETENTION_DAYS` | 7–365 |
| `referral_tracking_events` | `processReferralTrackingEventsPrune` (Task #2980) | 90 d | `referral_tracking_events_retention` | `REFERRAL_TRACKING_EVENTS_RETENTION_DAYS` | 30–730 |
| `storefront_product_events` | `processStorefrontProductEventsPrune` | 365 d | `storefront_product_events_retention` | — | — |
| `ai_suggestion_latency_samples` | `processAiSuggestionLatencyPrune` (Task #2211) | 30 d | `ai_suggestion_latency_retention` | `AI_SUGGESTION_LATENCY_RETENTION_DAYS` | 1–365 |
| `driftsko_alert_snooze_history` | `processDriftskoSnoozeHistoryPrune` | 90 d | (env-only) | `DRIFTSKO_SNOOZE_HISTORY_RETENTION_DAYS` | 7–365 |
| `storefront_legacy_forward_buckets` | `processStorefrontLegacyForwardsPrune` (Task #2267) | 30 d | `storefront_legacy_forwards_retention` | `STOREFRONT_LEGACY_FORWARDS_RETENTION_DAYS` | 7–365 |
| `cdp_model_accuracy_history` | `processCdpAccuracyHistoryPrune` (Task #2361) | 365 d | `cdp_accuracy_history_retention` | `CDP_ACCURACY_HISTORY_RETENTION_DAYS` | 30–730 |

## Konfigurasjons-mønster

Retention-konfig følger samme skjema overalt:

```json
{
  "retentionDays": 30,
  "updatedAt": "2026-05-20T08:00:00.000Z",
  "updatedBy": "andre@hefnerholdings.com"
}
```

Oppslags-rekkefølge i hver jobb:

1. Les `system_settings.<key>`. Hvis raden finnes og validerer mot Zod-skjemaet, bruk den.
2. Hvis validering feiler eller raden mangler, sjekk env-overriden. Verdier utenfor `[min, max]` klippes til nærmeste grense.
3. Hvis ingen av delene er satt, bruk hard-kodet default.

Endringer i `system_settings` plukkes opp ved neste kjøring — ingen restart trengs. Env-vars krever restart.

## Batched DELETE

Store DELETE-er holder skrive-lås på siden i lang tid og kan blokkere INSERT-er på en het tracking-tabell. Vi bruker `batchedRetentionDelete` i `server/services/db-partition-helper.ts`:

```ts
await batchedRetentionDelete({
  table: "system_events",
  cutoff: new Date(Date.now() - retentionDays * 86_400_000),
  batchSize: 10_000,
  sleepMsBetween: 50,
});
```

SQL-en blir:

```sql
WITH victims AS (
  SELECT ctid FROM <table>
  WHERE created_at < '<cutoff>'
  LIMIT 10000
)
DELETE FROM <table> t USING victims v WHERE t.ctid = v.ctid;
```

Looper inntil en iterasjon returnerer < `batchSize` rader, eller `maxIterations` (default 100) nås. Returnerer `{ totalDeleted, iterations, hitMaxIterations }`. Hvis `hitMaxIterations=true` flere dager på rad, hev batch-størrelsen eller vurder partisjonering.

## Partisjonering (opt-in)

Hjelperne `ensureMonthlyPartitions` og `dropExpiredMonthlyPartitions` (samme fil) håndterer månedlige RANGE-partisjoner:

- Partisjons-navn: `<table>_y<YYYY>m<MM>`.
- `ensureMonthlyPartitions(table, monthsAhead)` oppretter idempotent partisjoner for inneværende måned + N fremover (default 12).
- `dropExpiredMonthlyPartitions(table, retentionMonths)` dropper partisjoner hvis nedre grense er eldre enn cutoff.
- Begge no-op'er trygt hvis tabellen ikke er deklarert `PARTITION BY RANGE (created_at)`.

### Slik konverterer du en tabell til partisjonert

Krever vedlikeholds-vindu (kort skrive-pause) — gjøres manuelt, ikke fra jobben:

1. Lag ny topp-tabell:
   ```sql
   CREATE TABLE <table>_new (LIKE <table> INCLUDING ALL)
     PARTITION BY RANGE (created_at);
   ```
2. Opprett bakover- og fremover-partisjoner som dekker alle eksisterende rader + 12 mnd fremover.
3. `INSERT INTO <table>_new SELECT * FROM <table>;` (batch hvis stor).
4. Atomic rename i transaksjon:
   ```sql
   BEGIN;
   ALTER TABLE <table> RENAME TO <table>_old;
   ALTER TABLE <table>_new RENAME TO <table>;
   COMMIT;
   ```
5. Verifiser at `ensureMonthlyPartitions(table)` nå rapporterer `created` for kommende måneder.
6. Bytt prune-jobben fra `batchedRetentionDelete` til `dropExpiredMonthlyPartitions` for tabellen.
7. Drop `<table>_old` etter dobbel-sjekk.

Drizzle støtter ikke deklarativ partisjonering — skjemaet beskriver topp-tabellen som vanlig, og partisjons-DDL kjøres som raw SQL.

### Når bør vi partisjonere?

Tommelfingerregler:

- Tabell > 50 mill. rader, eller
- Daglig batched DELETE bruker > 5 min, eller
- `hitMaxIterations` rapporteres flere dager på rad, eller
- `pg_dump`/`pg_restore`/indeks-rebuild tar uakseptabelt lang tid.

Pr. mai 2026 er INGEN av MatrixCORE-tabellene konvertert. `referral_tracking_events` er den mest sannsynlige neste kandidaten når referral-programmet skalerer.

## Operasjons-runbook

**Endre retention midlertidig** (f.eks. for granskning):

```sql
INSERT INTO system_settings (key, value) VALUES (
  'system_events_retention',
  '{"retentionDays": 90, "updatedAt": "2026-05-20T00:00:00Z", "updatedBy": "andre@hefnerholdings.com"}'
)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
```

Neste nattlige kjøring bruker ny verdi. Husk å resette etter granskningen.

**Kjør prune ad-hoc**:

```ts
import { processSystemEventsPrune } from "./server/scheduler/system-events-prune";
await processSystemEventsPrune();
```

**Sjekk siste kjøring**:

```sql
SELECT started_at, finished_at, status, error_message, details
FROM automation_runs
WHERE kind IN ('system_events_prune', 'referral_tracking_events_prune', 'activity_log_prune')
ORDER BY started_at DESC LIMIT 10;
```

## Relaterte dokumenter

- `docs/architecture/gotchas-archive.md` — seksjonen "Retention på telemetri-tabeller" har sammendraget.
- `server/services/db-partition-helper.ts` — kilden til alle hjelpere.
- `server/scheduler/index.ts` — wiring inn i `runDailyTasks`.
