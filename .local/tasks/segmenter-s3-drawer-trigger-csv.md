# Segmenter S-3: Drawer-løft, trigger-flows og CSV import/eksport

## What & Why
Segment-drawer viser i dag bare regelteksten, antall personer og sync-status. Det mangler verdi-sammenligning vs base, tidsserie for medlemstall, oversikt over hvilke kampanjer/flows som bruker segmentet, automatisk trigger-konfig på inn/ut-events, og CSV-import/-eksport for statiske lister. Dette steget bygger oppå S-1 sine entry/exit-events og materialiserte medlemmer.

## Done looks like
- Drawer viser sammenligning vs base: AOV-multiple, CLV-multiple, churn-risk-multiple ("VIP har 4.2x AOV vs basen").
- Drawer viser tidsserie over medlemstall (basert på `audience_segment_members.entered_at` + scheduler-snapshots).
- Drawer viser "Brukt i"-seksjon med klikkbare lenker til kampanjer, e-post-flows og push-flows som refererer segmentet.
- Trigger-konfig: per segment kan man velge "Når kunde entrer → utløs flow X" og "Når kunde forlater → utløs flow Y" (binder mot marketing-orchestration).
- CSV-eksport av medlemmer med audit-logg (formål, bruker, tidsstempel) og samtykke-sjekk.
- CSV-import oppretter et statisk segment fra en e-post/telefon-liste (computation_mode = frozen, members lastes inn direkte).

## Out of scope
- Nye regel-felter, builder-løft (S-2).
- Klaviyo/TikTok/Snap/Pinterest-adaptere (S-4).

## Steps
1. **Sammenligning-vs-base-aggregat** — Server-endpoint som returnerer AOV/CLV/churn-risk for et segment og for full base, og rapporterer multiplum. Cache resultatet pr. segment med kort TTL.

2. **Tidsserie-endpoint** — Daglige snapshots av `member_count` lagres av scheduler i en lett tabell (`audience_segment_size_snapshots`); endpoint returnerer siste N dager.

3. **"Brukt i"-oppslag** — Søk gjennom marketing-orchestration-flows og campaigns etter referanser til segmentId. Returner liste med navn + lenker.

4. **Trigger-konfig** — Ny tabell `audience_segment_triggers` (segment_id, event_type ENUM('entry','exit'), flow_id). Hook i recompute-tjenesten fra S-1: når event emitteres, finn matchende triggers og kall flow-runner.

5. **CSV-eksport** — Endpoint som streamer medlemmer (e-post hashet ELLER klartekst basert på samtykke-flag) og logger eksporten i en `data_export_audit`-tabell med formål.

6. **CSV-import** — Upload-endpoint som tar CSV med e-post/telefon, matcher mot `customers`, oppretter et frozen segment med disse som medlemmer, og rapporterer ikke-matchende rader.

7. **Drawer-UI** — Utvid `MalgruppeSegmentDetaljDrawer.tsx` med faner: Oversikt, Sammenligning, Tidsserie, Brukt-i, Triggers, Eksport/Import.

## Relevant files
- `client/src/pages/admin/_shell/MalgruppeSegmentDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/Malgrupper.tsx`
- `server/services/segment-service.ts`
- `server/services/marketing-orchestration` (flow-builder + flow-runner)
- `shared/schema/system.ts:296`
