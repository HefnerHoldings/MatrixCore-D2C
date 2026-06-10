# Kunder K-3: Hovedside, segment-bygger og automation

## What & Why
Løfter selve KundeVerkstedet-hovedsiden og SegmentBygger til et reelt arbeidsverktøy: filter-bar, masseaksjoner, front-filter, geo-heatmap, cohort-tabell, segment-overlapps-matrise, og nye segment-regler (NPS, health_score, tags). Kobler segmenter til automation-triggere så "kunde entrer/forlater segment" kan utløse e-post/SMS/oppgave automatisk.

## Done looks like
- **Filter-bar** øverst på KundeVerkstedet: segment, RFM-tier, front, land, tag, abo-status, dato-range, fritekst. State i URL-query for delbarhet.
- **Masseaksjoner**: velg kunder via checkbox → Tag, send e-post, send SMS, eksporter CSV (med kolonnevalg), tildel segment, anonymiser/slett.
- **Front-filter** vises automatisk når multi-front er aktivt; superadmin kan velge "alle fronter".
- **Geo-heatmap-widget**: by/postnummer-fordeling på Norges-kart, klikk → filtrer listen.
- **Cohort-analyse**: heat-tabell (registrerings-måned × retention-måned), eksporterbar.
- **Segment-overlapps-matrise**: viser overlapp i prosent mellom topp-segmenter, klikkbar for drill-down.
- **SegmentBygger** har nye regler: `nps_score` (>=, <, dato-vindu), `health_score` (range), `tags include/exclude`, `predicted_next_order_at` (innen X dager).
- **Segment-trigger-flow**: når kunde entrer/forlater et segment → utløs handling (e-post-mal, SMS-mal, opprett `customer_task`, push til Klaviyo). Konfigureres pr segment i MalgruppeSegmentDetaljDrawer.
- **Win-back-template** med auto-trigger ved `health_score`-fall > X over Y dager.
- CSV-eksport lar admin velge kolonner (i dag full-dump).

## Out of scope
- B2B-spesifikke visninger og kreditt — K-4.
- Look-alike-segment via cluster-analyse — K-4 strategisk.
- Endringer i Kunde360-drawer (det er K-2).

## Steps
1. **Filter-bar + URL-state** — Ny `KundeFilterBar`-komponent, query-param-sync, server-route som tar alle filtrene.
2. **Masseaksjoner** — Multi-select i tabellen, action-bar nederst, backend-routes for hver aksjon med `requireAdmin` + `mutationLimit`.
3. **Front-filter** — Conditional rendering basert på sessionFrontId/role, dropdown med fronter.
4. **Geo-heatmap** — SVG/leaflet-kart over Norge med by-aggregering fra `customers.city` + postnummer.
5. **Cohort-tabell** — Aggregat-query: kunder gruppert på registrerings-måned, retention beregnes fra ordre-aktivitet pr påfølgende måned.
6. **Segment-overlaps** — Beregn pairwise overlap mellom segmenter (precompute nattlig), vis matrise-tabell.
7. **Nye segment-regler** — Utvid `segment-service.ts` med `nps_score`, `health_score`, `tags`, `predicted_next_order_at`. Oppdater SegmentBygger-UI med tilsvarende regel-typer.
8. **Segment-trigger-flow** — Diff-detektor (cron eller event-basert) som finner kunder som har entret/forlatt et segment siden forrige kjøring, og utløser konfigurerte handlinger via eksisterende automation-engine.
9. **Win-back-auto-trigger** — Bygger på trigger-flow + health-history fra K-1.
10. **CSV-kolonnevalg** — Eksport-modal med checkboxes for kolonner.

## Relevant files
- `client/src/pages/admin/_shell/KundeVerkstedet.tsx`
- `client/src/pages/admin/_shell/SegmentBygger.tsx`
- `client/src/pages/admin/_shell/MalgruppeSegmentDetaljDrawer.tsx`
- `server/services/segment-service.ts`
- `server/routes/` (admin customer + segment routes)
- `shared/schema/orders.ts`
