# Kjørings-rapport (utvid schedule_runs)

## What & Why

I dag ligger lærdommen fra hver automatiserings-kjøring spredt i fire ulike tabeller (`schedule_runs`, `ai_audit_logs`, `ai_quality_reports`/`image_variants`, `content_costs`) uten å bli aggregert. Det gjør det umulig å si "forrige uke: 3/3 publisert, snitt-kvalitet 72, kost faktisk 18% over estimat". Vi gjør `schedule_runs` til den ene sannhets­kilden for kjørings-rapport ved å utvide raden med aggregat-felter, og lar en bakgrunnsjobb fylle dem inn etter hvert som artikler fullføres.

Dette er fundamentet som de to neste oppgavene (forbedrings-motor og wizard) bygger på. Vi gjør det her som en isolert, trygg endring uten ny UI-flyt.

## Sannhets­kilder

- **`schedule_runs`** (utvides her): én rad per kjøring, holder både input-snapshot og aggregerte utfall.
- **`ai_audit_logs`** (uendret): aggregator joiner på `articleId` for å telle manuelle redigeringer.
- **`ai_quality_reports`** (uendret): aggregator henter snitt-score per kjøring.
- **`image_variants`** (uendret): aggregator henter snitt av `brand_fit_score`/`relevance_score`.
- **`content_costs`** (uendret): aggregator summerer faktisk NOK-kost per kjøring.
- **`pipeline_settings`** (uendret): leses for å snapshotte hvilke standarder som var aktive.
- **`ai_feedback_rules.sourceType`**: utvides med ny enum-verdi `"run_suggestion"` her, slik at neste oppgave (forbedrings-motor) kan skrive regler med korrekt opphav.

## Done looks like

- `schedule_runs`-tabellen har nye felter (mode, settings_snapshot, kost-felter, kvalitet-felter, antall manuelle redigeringer, suggestions-felter) og en migrasjon er kjørt.
- En bakgrunnsjobb populerer aggregat-feltene automatisk når en artikkel i kjøringen blir ferdig generert (eller når kjøringen markeres `completed`).
- Cron-baserte schedule-runs i `SchedulesTab`-flyten skriver til samme utvidede tabell — `Kjørehistorikk`-listen i `SchedulesTab.tsx` viser fortsatt de samme radene, nå med kvalitets- og kost-felt tilgjengelig.
- Et nytt "Siste kjøring"-kort i Autopilot Oversikt (`AutopilotSeksjon.tsx`) viser tall fra siste rad: "X/Y publisert", snitt-kvalitet, kost faktisk vs. estimert. Kortet har en "Se detaljer"-CTA som per nå bare scroller til `Kjørehistorikk`.
- `ai_feedback_rules.sourceType`-enum aksepterer `"run_suggestion"`, men ingen rader bruker det enda.

## Out of scope

- Ingen forslagsmotor som tolker tallene (kommer i neste oppgave).
- Ingen wizard-UI (kommer i den tredje oppgaven).
- Ingen endring av selve generator-pipelinen — vi hekter oss bare på eksisterende fullførings-hooks.
- Ingen ny tabell — vi utvider `schedule_runs`.

## Steps

1. **Schema-utvidelse** — Utvid `schedule_runs` i `shared/schema/content.ts` med: `mode` (enum: weekly/campaign/single, nullable for eksisterende rader), `settings_snapshot` (jsonb), `cost_estimated_nok` (numeric), `cost_actual_nok` (numeric), `quality_avg` (numeric), `image_quality_avg` (numeric), `manual_edits_count` (integer), `suggestions_generated` (jsonb), `suggestions_accepted` (jsonb). Utvid `ai_feedback_rules.sourceType` med `"run_suggestion"`. Generer Drizzle-migrasjon, oppdater insert/select-typer.

2. **Bakgrunns-aggregator** — Server-funksjon `aggregateScheduleRun(scheduleRunId)` i `server/storage.ts` (eller egen tjenestefil) som joiner `schedule_runs.articleId` → `ai_audit_logs` (manual edit-events), `ai_quality_reports` (artikkel-score), `image_variants` (snitt av kvalitets-scores), `content_costs` (sum NOK), og oppdaterer raden. Trigges fra eksisterende fullførings-hook i generator-pipelinen og fra cron-baserte schedule-runs.

3. **Snapshot ved kjøringsstart** — Sørg for at både `POST /api/admin/content-plan/generate-week`, `POST /api/admin/content-plan-items/:itemId/generate-now` og cron-utløste schedule-runs skriver `mode`, `settings_snapshot` (kopi av relevante `pipeline_settings`-felter) og `cost_estimated_nok` (basert på historisk snitt fra `content_costs`) ved kjøringsstart.

4. **"Siste kjøring"-kort i Autopilot Oversikt** — Nytt kort i `AutopilotSeksjon.tsx` Oversikt-fanen som leser siste `schedule_runs`-rad og viser: status (X/Y publisert), `quality_avg`, `image_quality_avg`, `cost_actual_nok` vs. `cost_estimated_nok`, `manual_edits_count`. Kortet har en "Se kjørehistorikk"-lenke til `SchedulesTab`.

5. **`SchedulesTab` viser nye felter** — Utvid `Kjørehistorikk`-listen i `SchedulesTab.tsx` slik at hver rad også viser snitt-kvalitet og kost (kompakt). Ingen ny side.

## Relevant files

- `shared/schema/content.ts`
- `server/storage.ts`
- `server/routes/content-experiments.ts`
- `server/routes/blueprints.ts`
- `client/src/components/admin/AutopilotSeksjon.tsx`
- `client/src/components/admin/SchedulesTab.tsx`
