# Recommendations + søk utvidelse (Kategori G)

## What & Why
Søk MVP-1 (#2444) leverte Typesense + did-you-mean + click-tracking. Gjenstår: G3 synonym-editor med bransje-pakker, G4 recommendation engine ("kjøpt sammen", "personlig for deg", "trending"), G5 A/B-rammeverk for relevans-tuning, G6 merchandising-regler (boost/bury/pin).

## Done looks like
- Synonym-editor i admin: bransje-pakker (mote, skjønnhet, tech) som start, AI foreslår nye basert på no-results-rapport.
- Recommendation engine: "kjøpt sammen" co-purchase-matrise, "personlig for deg" basert på event-stream, "trending" rullende 7d-vindu.
- Recommendations vises på produkt-side, handlekurv, e-post, og "min side"-dashboard.
- A/B-rammeverk: admin lager test (varianter A vs B for søk-ranking-vekt), trafikk splittes, lift-rapport per uke.
- Merchandising: pin produkt på top for et søkeord, boost/bury per produkt eller kategori, gyldig kun innenfor en kampanjeperiode.
- Recommendations + merchandising-resultater er audit-logget for analyse.

## Out of scope
- Visuelt søk (bilde-input).
- Voice search.
- Embeddings-basert semantisk søk (Typesense vektorsøk er en senere leveranse).

## Steps
1. **Datamodell** — `search_synonyms`, `recommendations_co_purchase`, `recommendations_personalized_cache`, `search_ab_tests`, `merchandising_rules` i `shared/schema/search-recommendations.ts`.
2. **Synonym-editor** — Admin-side: bransje-pakker som JSON-import, AI-forslag fra no-results-rapport, push-til-Typesense ved save.
3. **Co-purchase-matrise** — Nattlig job som regner ut produkt-par fra ordre-historikk, lagrer top 20 per produkt.
4. **Personalized recs** — `server/services/recommendations/personalized.ts` bruker CDP-event-stream + RFM-segment + Typesense-vektor for ranking.
5. **Trending-feed** — Rullende 7d-vindu på purchase-events, sorter etter velocity, eksponer via API.
6. **A/B-rammeverk** — Test-konfig (vekt-overrides), trafikk-splitt via cookie, click + conversion-tracking, lift-rapport.
7. **Merchandising-regel-editor** — Admin-side: pin/boost/bury per søkeord eller kategori, kampanjeperiode-felt, audit-logg.
8. **Storefront-integrasjon** — Recs-widgets på produkt + cart + min-side, e-post-mal med personalized recs.

## Relevant files
- `server/services/search/`
- `server/services/recommendations/`
- `server/services/cdp/`
- `shared/schema/search-recommendations.ts`
- `client/src/pages/admin/_shell/`
- `artifacts/storefront-template/`
