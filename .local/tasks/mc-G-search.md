# Søk + anbefalinger

## What & Why
Forventet baseline for moderne netthandel. Bygger søk-as-a-service med Typesense + recommendation engine + A/B-testbar relevans. Løfter konvertering 10–30% på alle storefronts samtidig. Avhenger av PIM (kategori C) som indekserings-kilde.

## Done looks like
- Typesense kjører selvhostet med per-tenant-indeks for produkter + artikler + kategorier
- Real-time indeksering ved produkt-endring (event-drevet)
- Storefront-søk har sub-50ms p95 latens med filter, facetter, fuzzy-match og "mente du..."
- Synonym-ordbok pr (tenant, språk) med bransje-startpakker
- AI foreslår synonymer fra mislykkede søk
- Merchandising-regler: pin/boost/bury pr (front, query)
- Recommendation engine: "kjøpt sammen", "lignende", "personlig for deg" med fallback til bestselgere
- A/B-testing-rammeverk for relevans-tuning med auto-promotering av vinner

## Out of scope
- Algolia/Recombee som ferdig-tjeneste (vi bygger egen Typesense + co-purchase)
- Hostet Typesense Cloud (selvhostet i Docker)

## Steps
1. **Typesense-oppsett + indekserings-pipeline** — Selvhostet Typesense-container. Pr-tenant-indekser. Indexer-tjeneste lytter på produkt-endrings-events og oppdaterer indeks. Backfill av eksisterende katalog.
2. **Search-API + storefront-bridge** — `/api/v1/search`-endepunkt med filter, facetter, paginering. Storefront-SDK-helper for search-widget. Result-augmentering med live pris + lager.
3. **Synonymer + stavekontroll + did-you-mean** — `synonyms`-tabell pr (tenant, locale). Bransje-startpakker. Fuzzy-match + "mente du..."-banner. AI-forslag fra `search_queries_log`.
4. **Merchandising-regler** — `merchandising_rules` (pin/boost/bury) pr (front, query, tidsperiode). Admin-UI med drag-drop priority.
5. **Co-purchase + bestselger-recs** — Daglig job bygger `co_purchase_matrix` fra `order_lines`. Anbefalings-API for "kjøpt sammen" + bestselger-fallback. Trending pr kategori (sliding window).
6. **Vector-embeddings + personaliserte recs + A/B** — Daglig generering av `product_embeddings` (OpenAI text-embedding-3-small). Lignende-produkter via vector-similarity. Personaliserte recs fra (kjøpshistorikk + atferd + tier). A/B-rammeverk med deterministisk variant-tildeling og auto-promotering.

## Relevant files
- `docs/utvidelser/G-sok-anbefalinger.md`
- `packages/storefront-sdk/`
- `server/services/`
- `server/scheduler/`
- `shared/schema/`
