# DB T-E: Retention og partisjonering for vekst-tabeller

## What & Why
`tracking_events`, `audit_logs` og `system_events` er de tre raskest-voksende tabellene i MatrixCORE. De har i dag minimal retention og ingen partisjonering. Uten tiltak vil de over tid sluke disk, gjøre VACUUM smertefullt og degradere queryer som filtrerer på tidsperioder.

Audit fant:
- `tracking_events`: ingen pruning, ingen partisjonering
- `audit_logs`: bare `created_at`-indeks (mangler `(tenant_id, created_at)` — fikses i T-C)
- `system_events`: brukes som catch-all uten struktur

Dette er tyngre arbeid enn T-C/T-D. Krever skikkelig migrasjons-plan og kjøre-vindu i prod.

## Done looks like
- Retention-policy definert pr tabell i `system_settings` (default-verdier dokumentert i replit.md-archive "Retention på telemetri-tabeller").
- Nattlig pruning-jobb i scheduler som sletter rader eldre enn retention-vinduet, batched (≤ 10k rader pr iterasjon, sleep mellom), idempotent.
- `tracking_events` partisjonert etter måned (`created_at`) — eldste partisjoner droppes i stedet for `DELETE` for å unngå bloat.
- `audit_logs` enten partisjonert etter måned eller med samme batched-pruning (avhengig av compliance-krav — minimum 24 mnd retention pr GDPR).
- `system_events` får en `event_type`-kolonne med CHECK og en indeks; eldgammelt innhold prunes.
- `docs/architecture/23-telemetry-retention.md` dokumenterer alle policies, hvordan endre dem, og hvordan partisjonering vedlikeholdes.
- Eksisterende telemetri-queries (orb-events, tracking-firewall, audit-logger) regresserer ikke — verifisert med eksisterende tester.

## Out of scope
- Migrere telemetri til ekstern lagring (ClickHouse, BigQuery) — egen større beslutning.
- Endre selve schema for tracking-event-format (kun retention/struktur).
- Slette historisk data utover hva retention-policyen tilsier.

## Steps

1. **Policy-inventar**: Bestem default-retention pr tabell:
   - `tracking_events`: 90 dager (justerbart pr tenant)
   - `audit_logs`: 24 måneder (GDPR-minimum)
   - `system_events`: 30 dager
   - `telemetry_orb_events`, `telemetry_*`-familien: les eksisterende defaults fra archive "Retention på telemetri-tabeller"
   Skriv `docs/architecture/23-telemetry-retention.md` med alle defaults og override-mekanisme (`system_settings` nøkkel `retention.<table>.days`).
2. **Partisjonering av `tracking_events`**:
   - Lag ny tabell `tracking_events_partitioned` med `PARTITION BY RANGE (created_at)`.
   - Skriv migrasjon: bulk-kopier eksisterende data inn (batched), bytt navn atomisk i kort vedlikeholds-vindu.
   - Lag månedsvise partisjoner 12 mnd frem; nattlig jobb i scheduler oppretter neste partisjon og dropper eldste.
3. **`audit_logs`**: Velg mellom (a) partisjonering som tracking, eller (b) batched pruning med streng compliance-sjekk. Dokumentér valg.
4. **`system_events`**: Legg til `event_type text` (med CHECK over kjent liste) + `(tenant_id, event_type, created_at)`-indeks. Batched pruning eldre enn 30 dager.
5. **Nattlig pruning-jobb**: I `server/scheduler/index.ts` legg til `pruneRetentionJob`. Idempotent (`automation_runs.idempotency_key = retention:<table>:<date>`). Kjør for hver retention-styrt tabell, batched, med backoff.
6. **Override pr tenant**: Lese `system_settings.retention_overrides` (JSONB) — tenant kan forlenge retention hvis abonnementet tillater det (kompis-feature, ikke kritisk for MVP — kan stubbes).
7. **Verifikasjon**: Kjør på dev-DB med kunstig stor `tracking_events` (1M rader spredt over 18 mnd), måling av pruning-tid + bekreftelse på at queries fortsatt går raskt.

## Architectural constraints
- Partisjonering med Drizzle: Drizzle støtter ikke deklarativ partisjonering. Bruk `ensurePartitionedTables()`-funksjon med raw SQL i bootstrap. Schema-definisjonen i Drizzle må matche topp-tabellen for typene.
- Pruning-jobb må respektere RLS — bruk `withTenantScope('*', tx => …)` for platform-runs.
- Aldri DELETE i én stor batch — alltid LIMIT + LOOP for å unngå lås-lange-tx.
- Tenant-override må fail-safe til default (ikke evig retention).

## Relevant files
- `shared/schema/audit.ts`
- `shared/schema/tracking.ts` (om finnes — ellers `shared/schema/telemetry.ts`)
- `server/scheduler/index.ts`
- `server/services/tracking-firewall.ts`
- `docs/architecture/gotchas-archive.md` (les eksisterende "Retention på telemetri-tabeller"-seksjon)
