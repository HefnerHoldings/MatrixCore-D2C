# SS-4: Utvidet event-modell og kjøps-attribusjon

## What & Why
Dagens event-modell mangler posisjon, query_id (som binder impression → klikk → ordre), refinement- og abandon-signaler, og det finnes ingen kobling fra ordre tilbake til søket som drev kjøpet. Uten dette kan vi verken måle ROI på søk eller bygge frustrasjons- og funnel-vyene SS-5 trenger.

## Done looks like
- Hver søke-spørring får en server-tildelt `query_id` (uuid) som henger med på alle påfølgende impressions, klikk og refinements i samme sesjon.
- Nye event-typer lagres: `search_impression` (med posisjon), `search_refined` (fra-query → til-query, ms imellom), `search_abandoned` (dwell, exit-årsak).
- Event-tabellen har nye kolonner: `query_id`, `position`, `took_ms`, `had_typo_correction`, `device_class`, `from_query`.
- Ordre som inneholder produkter klikket fra et søk de siste 30 dagene markeres med `attribution_source = 'site_search'` + `search_query` + `days_to_purchase`.
- Et nightly job kjører attribusjons-matching idempotent; rerun gir samme resultat.

## Out of scope
- Visualisering av nye signaler i admin (SS-5).
- A/B-test-rammeverk og personalisering (SS-6).

## Steps
1. **Schema-utvidelse** — Legg `query_id uuid`, `position integer`, `took_ms integer`, `had_typo_correction boolean`, `device_class text`, `from_query text` på `search_analytics_events`. Indeks på `(query_id)` og `(visitor_hash, created_at)` for attribusjons-lookup. Drizzle + `db:push --force`.
2. **Klient-utvidelse** — Søke-servicen returnerer `queryId`; klienten (royal-tan + template) sender den med på impression/click/refined/abandoned. `device_class` utledes fra ua-parser på server.
3. **Refined/abandoned-deteksjon** — Klient-logikk: ny `search_performed` innen 5 s fra forrige med samme visitor_hash → `search_refined`. Unmount uten klikk innen 10 s → `search_abandoned`.
4. **Attribusjons-job** — Ny `server/scheduler/jobs/search-attribution.ts` (kjøres nightly via `runHourlyTasks`-mønster, idempotent pr. ordre): for hver ordre siste 24 t, finn siste `search_click` for visitor_hash/customer_id på minst ett bestilt produkt innen 30-dagers vindu, populer `orders.attribution_source` + `attribution_meta` (raw SQL — `orders` har ingen `updatedAt`).
5. **Tester** — query_id-binding gjennom impression→click→refined; attribusjons-job med edge-cases (flere søk, ingen klikk, gamle søk utenfor vindu).

## Relevant files
- `shared/schema/admin-modules.ts`
- `server/routes/storefront-v1.ts`
- `server/services/search-analytics-events-ensure.ts`
- `server/scheduler`
- `artifacts/storefront-royal-tan/src/pages/Home.tsx`
- `artifacts/storefront-template/src/pages/Sok.tsx`
