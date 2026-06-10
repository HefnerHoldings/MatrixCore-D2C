# Kategori G — Søk + anbefalinger MVP-1

## What & Why
Search_analytics-skjemaet er på plass; resten av søk-stacken mangler. MVP-1 introduserer Typesense som søk-as-a-service, synonym-admin, og en enkel "kjøpt sammen"-recommendation. A/B-testbar relevans og personalisering kommer i V1/V2.

## Done looks like
- En tenant kan se Typesense-indeks-status pr. brand i `/admin/innsikt/sok`.
- Storefront-søk via `GET /api/storefront/v1/search?q=...` returnerer typo-tolerant treff fra Typesense innen 100 ms P95.
- "Mente du …"-forslag vises ved typo (Typesense `typo_corrections`).
- Synonym-admin (`/admin/innsikt/sok/synonymer`) lar admin legge til (sykkel = bicycle) per språk + brand.
- Et "kjøpt sammen"-felt vises på produkt-detalj-side, beregnet fra ordre-historikk via daglig job (`rebuildCoPurchaseMatrix`).
- Klikk på treff logges i `search_analytics_events` med `query_id` og `from_query` for trakt-analyse.

## Out of scope
- Personalisert ranking (krever H.identity_resolution mer modent) — V1.1.
- A/B-testbar relevans-tuning med bandit — V2.
- "Ofte sett etter"-recommendation (sequence transitions) — V1.
- Trending-produkter — V1.

## Steps
1. **Typesense-deployment** — Selv-hostet Typesense i samme container eller eget Replit-deployment; helsesjekk-endepunkt.
2. **SearchTransport-adapter** — `server/services/search/search-transport.ts` med pluggbart Typesense (default) eller Meilisearch-fallback.
3. **Indeks-bygger** — `server/services/search/index-builder.ts` som bygger ett Typesense-collection pr. tenant+brand, med fields fra PIM-master.
4. **Skjema** — `searchSynonyms`, `searchIndexRebuildJobs`, `coPurchaseMatrix`, alle `tenant_id` + `brand_id`.
5. **Re-index-trigger** — Hekt på PIM-publisering (kategori C) — endring i produkt → enqueue rebuild-job for affected brand.
6. **Storefront-endepunkt** — `GET /api/storefront/v1/search` som proxy mot Typesense med tenant/brand-context fra storefront-resolver.
7. **Co-purchase-job** — Nattlig `rebuildCoPurchaseMatrix(tenantId)` som scanner siste 90 dagers ordrer og fyller `co_purchase_matrix`.
8. **Admin-UI** — `/admin/innsikt/sok` (status + manuell rebuild), `/admin/innsikt/sok/synonymer` (CRUD), `/admin/innsikt/sok/treff-analyse` (top searches + null-result-rate).

Krever C.PIM (ren produkt-master som indeks-kilde). Kan starte før H er moden, men personalisering blir tom inntil H.identity_resolution leverer customer-historikk.

## Relevant files
- `docs/utvidelser/G-sok-anbefalinger.md`
- `shared/schema/search-analytics.ts`
