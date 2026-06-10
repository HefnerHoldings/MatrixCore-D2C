# Segmenter S-1: Fundament for recompute og versjonering

## What & Why
Segment-modulen (`/admin/nettbutikk/seg`) re-evaluerer regler fra scratch ved hver visning og hver sync, mister historikk når regler endres, og kan ikke trigge flows når kunder beveger seg inn/ut av segmenter. Dette steget legger datamodell- og scheduler-fundamentet som de tre andre sporene bygger på: materialiserte medlemskap (med per-segment-flagg), versjonshistorikk på regler, audit-logg, scheduler-recompute og entry/exit-events inn i marketing-orchestration.

## Done looks like
- Hvert segment kan settes til én av modusene: live, cached, materialized, frozen — valgbart i admin-UI.
- Materialiserte segmenter har en medlemstabell som oppdateres på en konfigurerbar frekvens (manuell, hourly, daily, realtime), og `member_count` + `last_computed_at` vises korrekt på listesiden uten ny SQL-skanning.
- Når en kunde entrer eller forlater et materialisert segment, sendes et event som marketing-orchestration kan trigge flows på.
- Hver endring av regel lagres som en versjon med tidsstempel og bruker, og kan vises i drawer.
- Frosne segmenter beholder medlemslisten uendret selv om regelen ville matchet andre kunder.
- Scheduler-jobben kjører idempotent og logger til eksisterende `automation_runs`-mønster.

## Out of scope
- Nye regel-felter, builder-løft, mal-bibliotek (S-2).
- Drawer-sammenligning, CSV-import/-eksport, trigger-konfig-UI (S-3).
- Klaviyo/TikTok/Snap/Pinterest-adaptere (S-4).

## Steps
1. **Schema-utvidelse** — Legg til `computation_mode`, `refresh_schedule`, `last_computed_at`, `member_count`, `frozen_at` på `audience_segments`. Opprett `audience_segment_members` (segment_id, customer_id, entered_at) og `audience_segment_history` (versjons-snapshots av rules + changed_by/changed_at). Idempotent ensure-pattern, push via `db:push --force`.

2. **Recompute-tjeneste** — Bygg en service som kjører evaluering for ett segment, diff-er mot eksisterende medlemmer, skriver inn nye/fjerner gamle, oppdaterer `member_count` + `last_computed_at`, og emitter entry/exit-events til marketing-orchestration sin trigger-bus. Respekter `frozen` (skal ikke endre medlemmer) og `live` (skal ikke materialisere).

3. **Scheduler-job** — Hook inn i `runHourlyTasks`/daglig-jobben. Velg segmenter basert på `refresh_schedule`, kjør recompute-tjenesten, idempotent pr. tidsvindu i `automation_runs` (kind=`segment_recompute`).

4. **Audit-hook på regel-endringer** — Wrap PATCH/POST i segment-routes så hver endring snapshotter forrige rules + meta inn i `audience_segment_history` før commit.

5. **Admin-UI for modus + historikk** — I `SegmentBygger.tsx` og `MalgruppeSegmentDetaljDrawer.tsx`: velger for `computation_mode` + `refresh_schedule`, "Frys segment"-knapp, og en historikk-fane i drawer som viser tidligere regelversjoner.

6. **Backfill** — Engangs-script som setter alle eksisterende segmenter til `live` (uendret oppførsel) og fyller `member_count` med dagens telling.

## Relevant files
- `client/src/pages/admin/_shell/Malgrupper.tsx`
- `client/src/pages/admin/_shell/SegmentBygger.tsx`
- `client/src/pages/admin/_shell/MalgruppeSegmentDetaljDrawer.tsx`
- `shared/schema/system.ts:296`
- `server/services/segment-service.ts`
- `server/scheduler`
