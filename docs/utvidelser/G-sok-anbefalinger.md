# G. Søk + anbefalinger

## Status pr. mai 2026

**Levert:**
- `search_analytics_events` utvidet med `query_id`, `took_ms`, `had_typo_correction`, `device_class`, `from_query`, `session_id`, `visitor_id` + tilhørende indekser. Fundament for "no-results"-rapport, latens-overvåking og A/B-tuning.
- Eksisterende co-purchase-grunnlag i `order_lines` + `ml-kmeans`/TensorFlow.js i stacken — klar for batch-jobbing.

**Gjenstår:** Hele G1–G6 — Typesense/Meili-oppsett pr. tenant, real-time-indeksering, synonym-editor, did-you-mean, recommendation engine (kjøpt sammen / lignende / personlig / trending), A/B-rammeverk, kuratert merchandising (pin/boost/bury).

## Mål + verdi
Forventet baseline for moderne netthandel. Per i dag har storefronts enkel "list og filtrer". Med ekte søk-as-a-service og recommendation engine kan vi løfte konvertering 10–30% på alle storefronts samtidig — én infrastruktur, mange kunder.

## Funksjoner

### G1. Søk-as-a-service
- Full-text search på produkter, artikler, hjelp-artikler, kategorier.
- Real-time indeksering ved produkt-endring (event-drevet).
- Per-tenant indeks (ingen krysslekkasje).
- Per-front filter (`fronten viser kun produkter den har tilgang til via front_brand_assortment`).
- Sub-50ms p95 latens.

### G2. Synonym-ordbøker
- Pr (tenant, språk) definerbare synonymer ("klipp" = "haircut", "creme" = "krem").
- Bransje-startpakker (bygg, beauty, helsekost, mote, mat).
- AI-foreslåtte synonymer basert på mislykkede søk.

### G3. Stavekontroll, fuzzy-match, "mente du...?"
- Levenshtein-distanse på query-tokens.
- "Mente du X?"-banner ved 0 treff men nær-match finnes.
- Auto-utvidelse av query med korrigerte termer (transparent for bruker).

### G4. Recommendation engine
- **"Kjøpt sammen"** — co-purchase matrise fra `order_lines`.
- **"Ofte sett etter"** — sesjons-basert sekvens-mining.
- **"Personlig for deg"** — kombinerer kjøps-historikk + atferd + tier (membership).
- **"Lignende produkter"** — vector-embeddings (OpenAI eller lokal model).
- **"Trending nå"** — sliding-window pr kategori.
- Fallback til "bestselgere" for nye/anonyme brukere.

### G5. A/B-testbar relevans-tuning
- To eller flere ranking-modeller kan kjøres samtidig.
- Tildel bruker en variant deterministisk (hash av kunde-id eller cookie).
- Track CTR + add-to-cart + purchase pr variant.
- Auto-promotering av vinner etter signifikans.

### G6. Kuratert merchandising
- Pin produkter på toppen av visse søk ("solkrem" → vis Royal Tan først).
- Boost/burry-regler ("aldri vis utgåtte produkter på toppen").
- Sesong-kampanjer (boost vinter-produkter Nov–Feb).
- Per-front overstyringer.

## Verktøy + tredjeparts-tjenester
- **Typesense** (open source, hostet eller selvhostet) — anbefalt for MVP. Lett, rask, god relevans out-of-the-box.
- **Meilisearch** — alternativ, lik mange punkter.
- **OpenSearch** — for hvis vi senere trenger mer kompleksitet (tungt).
- **OpenAI embeddings** (`text-embedding-3-small`) for vector-similarity.
- **`@huggingface/inference`** alternativ for embeddings (billigere).
- **`recombee`** eller **`Algolia Recommend`** som ferdig recommendation-engine (vurderes vs egen bygging).
- **`mlmatrix`** / `ml-kmeans` (har) for co-purchase clustering.

## Backend vi setter opp selv
- `server/services/search/` — kjerne:
  - `indexer.ts` — bygger og oppdaterer Typesense-indeks
  - `search-api.ts` — proxy + result-augmentering (legg til stock + price)
  - `synonyms.ts` — ordbok-administrasjon
  - `merchandising.ts` — pin/boost/bury-regler
  - `query-suggestions.ts` — autocomplete + "did you mean"
- `server/services/recommendations/` — kjerne:
  - `co-purchase.ts` — matrise-bygging fra ordre
  - `embeddings.ts` — produkt-embedding-generering + lagring
  - `personalized.ts` — pr-bruker-rangering
  - `ab-test.ts` — variant-tildeling + tracking
- `server/scheduler/recommendation-jobs.ts`:
  - Daglig: re-bygg co-purchase matrise
  - Daglig: oppdater embeddings for endrede produkter
  - Hver time: oppdater "trending"-vinduer

## Datamodell-skisse

```ts
// shared/schema/search.ts
search_indexes (tenant_id, index_name, document_count, last_rebuilt_at)
synonyms (id, tenant_id, locale, terms[], status)
merchandising_rules (id, tenant_id, front_id, query_pattern, action, target_product_ids[], priority, valid_from, valid_to)
search_queries_log (id, tenant_id, front_id, customer_id, query, results_count, clicked_position, created_at)  -- for "no-results"-analyse

// shared/schema/recommendations.ts
co_purchase_matrix (product_a_id, product_b_id, count, lift_score, last_computed_at)
product_embeddings (product_id, model, vector, computed_at)
recommendation_experiments (id, tenant_id, name, variants_jsonb, traffic_split_jsonb, status, started_at)
recommendation_events (id, experiment_id, variant, customer_id, action, product_id, position, created_at)
```

Typesense-indeks (definert via JSON-schema):
```json
{
  "name": "products_<tenant_id>",
  "fields": [
    { "name": "id", "type": "string" },
    { "name": "name", "type": "string", "locale": "no" },
    { "name": "description", "type": "string", "locale": "no" },
    { "name": "brand_id", "type": "string", "facet": true },
    { "name": "category_ids", "type": "string[]", "facet": true },
    { "name": "front_ids", "type": "string[]", "facet": true },
    { "name": "price_ore", "type": "int32", "facet": true },
    { "name": "in_stock", "type": "bool", "facet": true },
    { "name": "tags", "type": "string[]", "facet": true },
    { "name": "embedding", "type": "float[]", "num_dim": 384, "optional": true }
  ],
  "default_sorting_field": "popularity_score"
}
```

## Public API-endepunkter
- `GET /api/v1/search?q=...&front_id=...&filter=...` — full search
- `GET /api/v1/search/suggest?q=...` — autocomplete
- `GET /api/v1/products/:id/recommendations?type=bought-together` — anbefalinger
- `POST /api/v1/search/synonyms` — admin-CRUD
- `POST /api/v1/search/merchandising-rules` — admin-CRUD

## UI-overflater i admin
- **Søk-konsoll** (under `/admin/innsikt/sok`):
  - Real-time søk-liveboard (mest søkte termer, no-result-rate)
  - Synonym-editor pr språk
  - Merchandising-regler (drag-drop priority)
  - "No results"-rapport med AI-foreslåtte synonymer
- **Anbefalinger** (under `/admin/innsikt/anbefalinger`):
  - Co-purchase oversikt
  - Eksperimenter (A/B med konverterings-graf)
  - Trending-listen
- **Storefront-widget-konfigurator**:
  - Hvilke anbefalings-blokker som vises hvor (PDP, kurv, post-checkout)

## Avhengigheter
- **A. BaaS** — søk eksponert som intern + extern API.
- **C. PIM** — Typesense indekserer fra master, så PIM må være kilde.
- Co-purchase trenger ren ordre-data (har).
- **H. CDP** — personaliserte anbefalinger forbruker CDP-events.

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Typesense-oppsett + indekser pr tenant + basic search-API | 1.5 uker |
| **MVP-2** | Indeks-pipeline (event-drevet på produkt-endring) | 1 uke |
| **V1** | Synonymer + stavekontroll + "did you mean" | 1.5 uker |
| **V1.1** | Merchandising-regler (pin/boost/bury) | 1 uke |
| **V2** | Co-purchase recommendations + bestselger-fallback | 2 uker |
| **V2.1** | Vector embeddings + lignende-produkter | 1.5 uker |
| **V3** | Personaliserte anbefalinger (kombinerer signaler) | 2 uker |
| **V3.1** | A/B-testing-rammeverk for relevans | 1.5 uker |

## Risiko + åpne valg
1. **Hostet vs selvhostet Typesense** — Typesense Cloud er enkelt, men $$$. Selvhostet Docker-container på 1 vCPU er nok for MVP.
2. **Indeksering ved skalering** — bulk re-index ved 100k+ produkter må køre i bakgrunn uten å blokkere admin.
3. **Embedding-kostnad** — `text-embedding-3-small` er ~$0.02 per 1M tokens. 100k produkter á ~500 tokens = ~$1. Lavt, men dobbelt-sjekk ved katalog-vekst.
4. **Personalisering vs personvern** — anonyme brukere bør ikke få "personlige" anbefalinger som indikerer profilering uten samtykke.
5. **Cold-start** — nye fronter har ingen co-purchase-data. Fallback til kategori-trending eller manuelle picks.
