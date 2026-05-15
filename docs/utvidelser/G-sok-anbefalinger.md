# G. Søk + anbefalinger

## Status pr. mai 2026

**Levert:**
- `search_analytics_events` utvidet med `query_id`, `took_ms`, `had_typo_correction`, `device_class`, `from_query`, `session_id`, `visitor_id` + tilhørende indekser. Fundament for "no-results"-rapport, latens-overvåking og A/B-tuning.
- Eksisterende co-purchase-grunnlag i `order_lines` + `ml-kmeans`/TensorFlow.js i stacken — klar for batch-jobbing.

**Gjenstår:** Hele G1–G6 — Typesense/Meili-oppsett pr. tenant, real-time-indeksering, synonym-editor, did-you-mean, recommendation engine (kjøpt sammen / lignende / personlig / trending), A/B-rammeverk, kuratert merchandising (pin/boost/bury).

## Mål + verdi

Søk og anbefalinger er den raskeste hev-stangen for konvertering på en moden katalog. I dag har storefronts kun Postgres-FTS-fallback (via `merchandising_rules.queryNorm` + LIKE), ingen synonymer, ingen "mente du", ingen co-purchase-blokker på PDP eller takkesiden, og ingen A/B-styrt rangering. Med Typesense-as-a-service per tenant + nattlig trent recommendation-stack får vi: sub-50 ms søk, 30 % færre no-result-treff via synonymer + fuzzy, 10–20 % høyere AOV via "kjøpt sammen", og personalisert rangering når H.identity_resolution er på.

## Funksjoner

### G1. Søk-as-a-service (Typesense per tenant)
- Én Typesense-collection per (tenant, dokument-type): `products_<tenantId>`, `articles_<tenantId>`, `categories_<tenantId>`, `help_<tenantId>`. Per-front filtrering via `front_ids: string[]`-facet (utledet fra `front_brand_assortment`).
- Real-time indeksering: produkt/artikkel-mutasjoner publiserer event på `searchIndexBus` → `indexer-worker` debouncer 500 ms → upserter dokument. Slett trigger `delete_by_id`. Bulk-rebuild via `rebuild_jobs` (idempotent, kan re-kjøres).
- Adapter-pattern: `SearchTransport`-interface med `TypesenseTransport` + `PostgresFtsTransport`-fallback (når env-variabel `TYPESENSE_URL` mangler eller `searchIndexes.transport='postgres-fts'`). Aldri 500 til storefront — fall alltid tilbake til FTS.
- Per-tenant API-key (scoped til collection-prefix) lagres i `connector_secrets` (samme mønster som Bambuser #2379), ALDRI i `searchIndexes.settings`.
- Sub-50 ms p95 mål. Cache-warming ved boot (top-100 queries pr. front).

### G2. Synonym-ordbøker (per tenant + språk + bransje)
- Tre nivåer: `industry_pack` (delt, read-only) → `tenant_synonyms` (kuratert) → `front_overrides` (kun for én front). Resolveren slår sammen i prioritert rekkefølge.
- Bransje-startpakker leveres som JSON-fixtures i `server/services/search/synonym-packs/`: `beauty.json`, `helsekost.json`, `bygg.json`, `mote.json`, `mat.json`, `b2b-industri.json`. Installasjon idempotent via `searchSynonymPacksInstalled` (PK: tenant + pack + locale).
- AI-foreslåtte synonymer fra mislykkede søk: nattlig jobb scanner `search_analytics_events WHERE results_count = 0`, klyngrer queries med ml-kmeans (Levenshtein-features), kaller Claude med top-5-mest-frekvente, lagrer som `pending` i `searchSynonymAiSuggestions`.
- Synonym-typer: `equivalent` (toveis, "krem ↔ creme"), `one_way` (enveis, "iphone → smarttelefon"), `stop_word` (filtreres bort).

### G3. Stavekontroll, fuzzy, "mente du …?"
- Typesense `num_typos: 2` for queries < 4 tegn = 1, ellers 2. Token-basert fuzzy på navn + tags.
- "Mente du X?"-banner: når `results_count < 3` AND Typesense returnerer en `corrected_query`-kandidat med `score > 0.6`. Logges som `had_typo_correction = true` på `search_analytics_events`.
- Auto-utvidelse: hvis `results_count = 0` og fuzzy-rewrite gir > 5 treff, server kjører søket på nytt med rewriten og setter `from_query = original` på event-raden.
- Diakritikk-strip + lowercase + bokmål/nynorsk-bro (`ø→o`, `å→a`) i `normalizeQuery()` (samme som dagens `prepareSearchQuery`).

### G4. Recommendation engine
- **Kjøpt sammen** — `co_purchase_matrix` (allerede i skjema) re-bygges nattlig: SELECT par fra siste 180 d ordre med `support ≥ 5`, lift ≥ 1.2. Topp 20 pr. produkt cachet i `SharedCache` (TTL 24 t).
- **Ofte sett etter** — sesjons-sekvens-mining på `cdp_events.event_name='product_view'` (avhenger av H). Markov-overgangsmatrise pr. (frontId, fra-produkt → til-produkt), beregnet i `sessionSequenceJob`.
- **Personlig for deg** — krever H.identity_resolution. Kombinerer: (a) embedding-similarity mellom kjøpte produkter og kandidater, (b) collaborative filtering via TensorFlow.js (ml-kmeans-klynger på kunde-vektorer), (c) tier-boost fra membership. Vektet sum, terskel 0.4. Anonyme får trending-fallback.
- **Lignende produkter** — cosine-similarity mot `productEmbeddings` (OpenAI `text-embedding-3-small`, 384-dim, allerede i skjema). Beregnes inkrementelt ved produkt-endring (hash av navn+beskrivelse i `sourceHash`).
- **Trending nå** — sliding 24 t-vindu på `cdp_events` (view + add_to_cart vektet 1:3), pr. (front, kategori). Refreshes hver time.
- **Bestselger-fallback** — siste 30 d ordre-volum, pr. front. Brukes når andre signaler er tomme.

### G5. A/B-testbar relevans-tuning
- `recommendation_experiments` (lagres som ny tabell — se §4). En tenant kan kjøre flere eksperimenter samtidig (egen `placement`: pdp_bought_together / category_top / search_results / cart_upsell).
- Variant-tildeling: deterministisk hash av (`customerId ?? visitorHash`, `experimentId`) mod 100, mappet mot `traffic_split` (f.eks. `{control: 50, variant_a: 30, variant_b: 20}`). Bucket lagres på event-raden, ikke i klient-state.
- Metrics: CTR (clicks/impressions), AddToCartRate, RevenueLiftOre. Beregnes fra `recommendationEvents` + join mot `orders` via `customer_id`/`visitor_hash`.
- Auto-promotering: når `Σ events ≥ 5000 per variant` og `lift_p_value < 0.05` (Wilson interval), markerer eksperimentet som `winner_promoted` og oppdaterer `defaultRankerByPlacement`.

### G6. Kuratert merchandising (pin/boost/bury)
- `merchandisingRules` (allerede i skjema): `action ∈ {pin, boost, bury}`, `weight`, `priority`, `validFrom/To`, `front_id`, `query_norm`. Tom `query_norm` = "category-wide" regel (gjelder hele en kategori).
- Søke-pipeline: Typesense → applyMerchandising(results, rules) → re-rank.
- Drag-og-drop-prioritering i admin, regler kan ha `valid_from/to` for sesong-kampanjer (f.eks. boost vinter-pakke 1. nov–28. feb).
- Cross-front beskyttelse: `bury` på utgåtte produkter aktiveres automatisk via `productLifecycleHook` (markerer `tags: ['discontinued']` → `bury` med vekt 0.1).

## Datamodell

Flere tabeller eksisterer allerede i `shared/schema/search-recommendations.ts` (Task #2303): `merchandisingRules`, `coPurchaseMatrix`, `productEmbeddings`, `searchIndexes`, `searchSynonymPacksInstalled`, `searchSynonymAiSuggestions`, `recommendationEvents`. Nye tabeller som mangler:

```ts
// shared/schema/search-recommendations.ts (utvidelser)

// Kuraterte synonymer per tenant (separate fra industry packs).
export const searchSynonyms = pgTable("search_synonyms", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  frontId: varchar("front_id"), // null = gjelder alle fronter i tenant
  locale: text("locale").notNull().default("nb"),
  kind: text("kind").notNull(), // equivalent | one_way | stop_word
  // Equivalent: alle tokens er likestilt. One_way: tokens[0] → tokens[1..N].
  tokens: text("tokens").array().notNull().default(sql`ARRAY[]::text[]`),
  source: text("source").notNull().default("manual"), // manual | ai_approved | pack
  packKey: text("pack_key"), // satt når source=pack
  isActive: boolean("is_active").notNull().default(true),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("search_synonyms_tenant_idx").on(t.tenantId, t.locale),
  index("search_synonyms_front_idx").on(t.frontId),
  index("search_synonyms_active_idx").on(t.tenantId, t.isActive),
]);

// Recommendation-eksperimenter (A/B-rammeverk).
export const recommendationExperiments = pgTable("recommendation_experiments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  frontId: varchar("front_id"), // null = alle fronter i tenant
  name: text("name").notNull(),
  placement: text("placement").notNull(), // pdp_bought_together | search_results | category_top | cart_upsell | takk_recommendations
  status: text("status").notNull().default("draft"), // draft | running | paused | winner_promoted | archived
  // Variant-konfig: { control: { ranker: 'lift', boost: {} }, variant_a: { ranker: 'embedding_cosine', ... } }
  variants: jsonb("variants").notNull().default(sql`'{}'::jsonb`),
  // Trafikk-split i prosent: { control: 50, variant_a: 50 }. Sum = 100.
  trafficSplit: jsonb("traffic_split").notNull().default(sql`'{}'::jsonb`),
  startedAt: timestamp("started_at"),
  endedAt: timestamp("ended_at"),
  winnerVariantKey: text("winner_variant_key"),
  liftSummary: jsonb("lift_summary").default(sql`'{}'::jsonb`), // { ctr_lift: 0.12, p_value: 0.03 }
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("recommendation_experiments_tenant_idx").on(t.tenantId, t.status),
  index("recommendation_experiments_front_idx").on(t.frontId),
]);

// Trending-cache (re-bygges hver time).
export const trendingProducts = pgTable("trending_products", {
  frontId: varchar("front_id").notNull(),
  categoryId: varchar("category_id"), // null = front-wide
  productId: varchar("product_id").notNull(),
  trendScore: real("trend_score").notNull(),
  windowStart: timestamp("window_start").notNull(),
  computedAt: timestamp("computed_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("trending_products_pk").on(t.frontId, t.categoryId, t.productId),
  index("trending_products_score_idx").on(t.frontId, t.trendScore),
]);

// Indeks-rebuild-jobb (idempotent + observerbar).
export const searchIndexRebuildJobs = pgTable("search_index_rebuild_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  documentType: text("document_type").notNull(),
  status: text("status").notNull().default("queued"), // queued | running | done | failed
  idempotencyKey: text("idempotency_key").notNull(),
  documentsTotal: integer("documents_total").notNull().default(0),
  documentsProcessed: integer("documents_processed").notNull().default(0),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  errorMessage: text("error_message"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("search_index_rebuild_jobs_idem").on(t.tenantId, t.idempotencyKey),
  index("search_index_rebuild_jobs_status_idx").on(t.status),
]);

// Sesjons-sekvens-modell ("ofte sett etter").
export const productSequenceTransitions = pgTable("product_sequence_transitions", {
  frontId: varchar("front_id").notNull(),
  fromProductId: varchar("from_product_id").notNull(),
  toProductId: varchar("to_product_id").notNull(),
  transitionCount: integer("transition_count").notNull().default(0),
  probability: real("probability").notNull().default(0),
  lastComputedAt: timestamp("last_computed_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("product_sequence_transitions_pk").on(t.frontId, t.fromProductId, t.toProductId),
  index("product_sequence_transitions_from_idx").on(t.frontId, t.fromProductId, t.probability),
]);
```

NB: `coPurchaseMatrix`, `productEmbeddings`, `searchIndexes`, `searchSynonymAiSuggestions`, `searchSynonymPacksInstalled`, `recommendationEvents`, `merchandisingRules` mangler `tenantId`-FK i dagens skjema (de har `tenant_id` som varchar uten `references`). Migrasjon i Sprint 0-T2 skal hekte FK-en.

## Kode-arkitektur

```
server/services/search/
  ├── transports/
  │     ├── typesense-transport.ts        # SearchTransport-impl mot Typesense
  │     ├── postgres-fts-transport.ts     # Fallback (bruker tsvector)
  │     └── transport-registry.ts         # Velger transport basert på env+config
  ├── indexer.ts                          # Bygger dokumenter, bulk + incremental
  ├── indexer-worker.ts                   # Konsumerer searchIndexBus, debouncer
  ├── search-api.ts                       # Hoved-søke-endepunkt + augmentering
  ├── synonyms.ts                         # CRUD + resolver (pack→tenant→front)
  ├── synonym-packs/                      # JSON-fixtures pr bransje
  │     ├── beauty.json
  │     ├── helsekost.json
  │     └── ...
  ├── merchandising.ts                    # apply pin/boost/bury på resultater
  ├── query-suggestions.ts                # Autocomplete + did-you-mean
  ├── ai-synonym-discovery.ts             # Nattlig: scan no-results, foreslå
  └── normalize.ts                        # diakritikk, lowercase, ø/å-bro

server/services/recommendations/
  ├── co-purchase.ts                      # Re-bygger coPurchaseMatrix
  ├── embeddings.ts                       # OpenAI-kall + lagring
  ├── similar.ts                          # Cosine-similarity-resolver
  ├── personalized.ts                     # Vektet vurdering (krever H)
  ├── trending.ts                         # Sliding window
  ├── bestseller.ts                       # 30-d ordre-volum
  ├── sequence-mining.ts                  # Markov fra cdp_events
  ├── ranker-registry.ts                  # Pluggbare rankers
  └── ab-test.ts                          # Variant-bucketing + lift-stat

server/scheduler/
  ├── search-jobs.ts                      # Index-rebuild, AI-synonyms
  └── recommendation-jobs.ts              # Co-purchase, embeddings, trending

server/routes/
  ├── admin-search.ts                     # /api/admin/search/*
  ├── admin-recommendations.ts            # /api/admin/recommendations/*
  └── public-search.ts                    # /api/storefront/v1/search*

client/src/pages/admin/_shell/innsikt/
  ├── SokKonsoll.tsx                      # Hoved-side /admin/innsikt/sok
  ├── SokSynonymer.tsx                    # /admin/innsikt/sok/synonymer
  ├── SokMerchandising.tsx                # /admin/innsikt/sok/merchandising
  ├── SokAiForslag.tsx                    # /admin/innsikt/sok/ai-forslag
  ├── AnbefalingerOversikt.tsx            # /admin/innsikt/anbefalinger
  ├── AnbefalingerEksperiment.tsx         # /admin/innsikt/anbefalinger/eksperiment/:id
  └── AnbefalingerWidgetKonfig.tsx        # /admin/innsikt/anbefalinger/widgets

client/src/components/admin/search/
  ├── SynonymEditor.tsx
  ├── MerchandisingRulesTable.tsx
  ├── NoResultsRapport.tsx
  ├── IndexRebuildPanel.tsx
  └── SearchLiveboard.tsx

client/src/components/admin/recommendations/
  ├── CoPurchaseHeatmap.tsx
  ├── ExperimentBuilder.tsx
  ├── VariantConfigCard.tsx
  ├── LiftChart.tsx
  └── WidgetPlacementMatrix.tsx

shared/schema/search-recommendations.ts   # utvides (se §4)
shared/contracts/search-v1.ts             # ny: Zod-kontrakter for storefront-API
```

Kjerne-signaturer:

```ts
// server/services/search/transports/typesense-transport.ts
export interface SearchTransport {
  upsert(collection: string, doc: SearchDocument): Promise<void>;
  bulkUpsert(collection: string, docs: SearchDocument[]): Promise<{ ok: number; failed: number }>;
  delete(collection: string, id: string): Promise<void>;
  search(collection: string, params: SearchParams): Promise<SearchResults>;
  ensureCollection(collection: string, schema: CollectionSchema): Promise<void>;
  health(): Promise<{ ok: boolean; latencyMs: number }>;
}

// server/services/search/search-api.ts
export interface SearchRequest {
  tenantId: string;
  frontId: string;
  query: string;
  filters?: Record<string, string | string[]>;
  facets?: string[];
  page?: number;
  perPage?: number;
  experimentBucket?: string;
}
export async function executeSearch(req: SearchRequest): Promise<SearchResponse>;

// server/services/search/synonyms.ts
export async function resolveSynonyms(
  tenantId: string,
  frontId: string | null,
  locale: string,
): Promise<ResolvedSynonymSet>;
export async function installIndustryPack(
  tenantId: string,
  packKey: string,
  locale: string,
  actorUserId: string,
): Promise<{ installedRules: number }>;

// server/services/recommendations/co-purchase.ts
export async function rebuildCoPurchaseMatrix(opts: {
  tenantId: string;
  windowDays?: number;        // default 180
  minSupport?: number;        // default 5
  minLift?: number;           // default 1.2
  idempotencyKey: string;
}): Promise<{ pairsWritten: number; tookMs: number }>;

// server/services/recommendations/personalized.ts
export async function rankPersonalized(opts: {
  customerId: string | null;
  visitorHash: string;
  frontId: string;
  candidatePool: string[];
  placement: RecommendationPlacement;
}): Promise<RankedProduct[]>;

// server/services/recommendations/ab-test.ts
export function assignVariant(
  experimentId: string,
  subjectKey: string,             // customerId ?? visitorHash
  trafficSplit: Record<string, number>,
): string;
export async function recordExperimentEvent(input: RecommendationEventInput): Promise<void>;
export async function computeLiftSummary(experimentId: string): Promise<LiftSummary>;
```

## API-endepunkter

### Public (storefront)

| Metode | Path | Request (Zod-skisse) | Response |
|---|---|---|---|
| GET | `/api/storefront/v1/search` | `{ q: string; filters?: Record<string,string\|string[]>; page?: number; perPage?: number; sort?: string }` | `{ results: ProductHit[]; facets: Facet[]; total: number; queryId: string; correctedQuery?: string; tookMs: number }` |
| GET | `/api/storefront/v1/search/suggest` | `{ q: string; limit?: number }` | `{ suggestions: Array<{ text: string; type: 'query'\|'product'\|'category' }> }` |
| GET | `/api/storefront/v1/recommendations/:placement` | `{ sourceProductId?: string; categoryId?: string; limit?: number; visitorId: string }` | `{ products: ProductRecommendation[]; experimentId?: string; variantKey?: string }` |
| POST | `/api/storefront/v1/search/click` | `{ queryId: string; productId: string; position: number }` | `{ ok: true }` |
| POST | `/api/storefront/v1/recommendations/event` | `{ blockType: string; sourceProductId?: string; productId: string; eventName: 'impression'\|'click'\|'add_to_cart'; experimentId?: string; variantKey?: string; position: number }` | `{ ok: true }` |

### Admin

| Metode | Path | Request | Response |
|---|---|---|---|
| GET | `/api/admin/search/indexes` | — | `{ indexes: SearchIndexRow[] }` |
| POST | `/api/admin/search/indexes/:type/rebuild` | `{ idempotencyKey: string }` | `{ jobId: string; status: 'queued' }` |
| GET | `/api/admin/search/indexes/jobs/:id` | — | `SearchIndexRebuildJob` |
| GET | `/api/admin/search/synonyms` | `{ frontId?: string; locale?: string }` | `{ synonyms: SearchSynonym[] }` |
| POST | `/api/admin/search/synonyms` | `{ kind, tokens[], frontId?, locale }` | `SearchSynonym` |
| PATCH | `/api/admin/search/synonyms/:id` | `Partial<SearchSynonym>` | `SearchSynonym` |
| DELETE | `/api/admin/search/synonyms/:id` | — | `{ ok: true }` |
| POST | `/api/admin/search/synonyms/install-pack` | `{ packKey, locale }` | `{ installedRules: number }` |
| GET | `/api/admin/search/ai-suggestions` | `{ status?: 'pending'\|'approved'\|'rejected' }` | `{ suggestions: SearchSynonymAiSuggestion[] }` |
| POST | `/api/admin/search/ai-suggestions/:id/decide` | `{ decision: 'approve'\|'reject' }` | `SearchSynonymAiSuggestion` |
| GET | `/api/admin/search/merchandising-rules` | `{ frontId? }` | `{ rules: MerchandisingRule[] }` |
| POST | `/api/admin/search/merchandising-rules` | `InsertMerchandisingRule` | `MerchandisingRule` |
| GET | `/api/admin/search/no-results-report` | `{ from, to, frontId? }` | `{ rows: Array<{ query: string; count: number; lastSeen: string }> }` |
| GET | `/api/admin/recommendations/co-purchase/:productId` | `{ limit?: number }` | `{ pairs: CoPurchasePair[] }` |
| POST | `/api/admin/recommendations/embeddings/recompute` | `{ productIds?: string[]; idempotencyKey: string }` | `{ jobId: string }` |
| GET | `/api/admin/recommendations/experiments` | `{ status? }` | `{ experiments: RecommendationExperiment[] }` |
| POST | `/api/admin/recommendations/experiments` | `InsertRecommendationExperiment` | `RecommendationExperiment` |
| POST | `/api/admin/recommendations/experiments/:id/start` | — | `RecommendationExperiment` |
| POST | `/api/admin/recommendations/experiments/:id/promote-winner` | `{ variantKey }` | `RecommendationExperiment` |
| GET | `/api/admin/recommendations/experiments/:id/lift` | — | `LiftSummary` |

Alle admin-endepunkter krever `req.tenantContext` med rolle ∈ {`platform_super_admin`, `tenant_owner`, `org_admin`, `brand_admin`} for skrive-operasjoner; `operator` + `read_only` får kun GET. Cross-front-rules krever `front_admin` på minst én front i tenant.

Alle muterende endepunkter krever `Idempotency-Key`-header (samme mønster som `accounting_sync_log` i Tripletex #2376) — lagres i `searchIndexRebuildJobs.idempotencyKey` og `recommendation_events`-dedupe på (frontId, idempotencyKey).

## UI-overflater

```
/admin/innsikt/sok                          → SokKonsoll
  ├── Liveboard-kort: top-10 queries siste time, no-result-rate %, p95 latens
  ├── Tab "Synonymer"     → /admin/innsikt/sok/synonymer
  ├── Tab "Merchandising" → /admin/innsikt/sok/merchandising
  ├── Tab "AI-forslag"    → /admin/innsikt/sok/ai-forslag
  └── Tab "Indekser"      → IndexRebuildPanel (rebuild-knapp pr type)

/admin/innsikt/sok/synonymer                → SokSynonymer
  ├── Pakke-installer (dropdown bransje + locale + "Installer"-knapp)
  ├── Tabell: tokens, kind, kilde, aktiv, redigér/slett
  └── "Ny synonym"-drawer (SynonymEditor)

/admin/innsikt/sok/merchandising            → SokMerchandising
  ├── Filter: front, query
  ├── MerchandisingRulesTable (drag-rad = endre priority)
  └── "Ny regel"-drawer

/admin/innsikt/sok/ai-forslag               → SokAiForslag
  └── Tabell: source_query, suggested_terms, confidence, "Godta"/"Avvis"

/admin/innsikt/anbefalinger                 → AnbefalingerOversikt
  ├── KPI-kort: aktive eksperimenter, gjennomsnittlig CTR, revenue-lift sum
  ├── CoPurchaseHeatmap (top-30 produkter vs lift)
  └── Tabell over eksperimenter (status, lift, p-value, dager kjørt)

/admin/innsikt/anbefalinger/eksperiment/:id → AnbefalingerEksperiment
  ├── ExperimentBuilder (variants, traffic split, placement)
  ├── LiftChart (CTR + AddToCart + Revenue pr dag, pr variant)
  └── "Promotér vinner"-knapp (når p < 0.05)

/admin/innsikt/anbefalinger/widgets         → AnbefalingerWidgetKonfig
  └── WidgetPlacementMatrix: rader = placements (PDP, kurv, takk, kategori-topp),
      kolonner = fronter, celler = aktiv block-type + ranker
```

Alle sider ligger i `.admin-nerve-scope` (samme mønster som resten av NerveShell). All tekst på hverdagsnorsk, ingen emojis.

## Avhengigheter

**Kryss-kategori:**
- **A. BaaS** — søk eksponert som intern + ekstern API via samme rate-limit-laget.
- **C. PIM** — Typesense-indekserer leser fra PIM-master (`products` med `brand_id`, `category_ids`). Endring i PIM emitterer `pim.product.updated` → `searchIndexBus`.
- **H. CDP** — `cdp_events` (view, add_to_cart, purchase) er datakilden for trending + sequence-mining. `identity_resolution` er hard-krav for personalisering.
- **F. Membership** — tier brukes som boost-feature i personalized ranker.
- **D. B2B** — egen indeks-variant med kun B2B-synlige produkter (filtrert via `front_brand_assortment` + `b2b_visibility`).

**Tekniske eksterne (npm + tjenester):**
- `typesense` (npm) — official Node-klient.
- `openai` (allerede) — embeddings via `text-embedding-3-small`.
- `@tensorflow/tfjs-node` (allerede) — collaborative filtering.
- `ml-kmeans` (allerede) — query-klyngrer + customer-vektor-klyngrer.
- `string-similarity` eller `fastest-levenshtein` — fuzzy-rewrite.
- `simple-statistics` — Wilson interval + chi-square for A/B-signifikans.
- Self-hostet Typesense Docker (1 vCPU + 2 GB RAM holder for MVP < 500k docs/tenant).

**Env-variabler:**
- `TYPESENSE_URL`, `TYPESENSE_ADMIN_API_KEY` (fallback når tenant-spesifikk key mangler).
- `RECOMMENDATIONS_EMBEDDING_MODEL` (default `text-embedding-3-small`).
- `RECOMMENDATIONS_AB_MIN_SAMPLE` (default 5000).
- `SEARCH_FALLBACK_TRANSPORT` (default `postgres-fts`).

## Sprint 0

| # | Tittel | Beskrivelse | Akseptanse | Filer |
|---|---|---|---|---|
| T1 | Typesense-adapter + transport-registry | Implementér `SearchTransport`-interface med Typesense + Postgres-FTS-impls. Registry velger basert på env. | `health()` returnerer ok mot lokal Typesense Docker; FTS-fallback fungerer uten env; ingen 500 til storefront ved feil; unit-test for begge | `server/services/search/transports/*.ts`, `server/services/search/transport-registry.ts` |
| T2 | Skjema-utvidelse + tenant_id FK | Legg til `searchSynonyms`, `recommendationExperiments`, `trendingProducts`, `searchIndexRebuildJobs`, `productSequenceTransitions`. Hekt `tenantId`-FK på eksisterende #2303-tabeller. | Drizzle-push grønn uten destruktiv-drift-flagg; alle nye tabeller har `tenant_id`-FK; insert-schemas (Zod) genererert | `shared/schema/search-recommendations.ts`, `migrations/<n>_search_recs_tenant_fk.sql` |
| T3 | Indexer-worker + searchIndexBus | Bygg event-bus (postgres-notify), debouncer 500 ms, bulk-upsert mot Typesense, slett-håndtering. | Endring i `products` propagerer til Typesense-collection innen 1 s; bulk-rebuild-job (T7) oppdaterer `searchIndexRebuildJobs.documentsProcessed` live; unit-test for debouncer | `server/services/search/indexer.ts`, `server/services/search/indexer-worker.ts`, `server/scheduler/search-jobs.ts` |
| T4 | Public søk-endepunkt + Zod-kontrakt | Implementér `GET /api/storefront/v1/search` med facets, paginering, queryId-tracking, korrigert-query. | Returnerer p95 < 50 ms på 10k-dok-katalog; setter `search_analytics_events` med `query_id`, `took_ms`, `had_typo_correction`; per-front filter via `front_brand_assortment` | `server/routes/public-search.ts`, `server/services/search/search-api.ts`, `shared/contracts/search-v1.ts` |
| T5 | Synonym-resolver + 5 industry packs | Bygg pack→tenant→front-merge. Lever JSON-fixtures for 5 bransjer. CRUD-endepunkter + install-pack. | `installIndustryPack('beauty', 'nb')` skriver ≥ 30 regler; resolver merger uten duplikater; tre-nivå overskriving fungerer | `server/services/search/synonyms.ts`, `server/services/search/synonym-packs/*.json`, `server/routes/admin-search.ts` |
| T6 | Co-purchase nattlig job | Re-bygg `coPurchaseMatrix` fra siste 180 d ordre med support ≥ 5, lift ≥ 1.2. Idempotent via `idempotencyKey`. | Job ferdig på < 2 min for 100k ordre; lift beregnes korrekt på fixture-data; cache i `SharedCache` invalidert ved ny bygg | `server/services/recommendations/co-purchase.ts`, `server/scheduler/recommendation-jobs.ts` |
| T7 | Admin søk-konsoll (skjelet + liveboard) | Bygg `/admin/innsikt/sok` med liveboard-kort, indeks-rebuild-knapp, no-results-rapport-tab. | Rebuild-knapp trigger `searchIndexRebuildJobs`-rad; liveboard viser top-10 queries siste time fra `search_analytics_events`; no-results-tabell paginerer | `client/src/pages/admin/_shell/innsikt/SokKonsoll.tsx`, `client/src/components/admin/search/*.tsx` |
| T8 | Recommendation-event-tracker (public) | Implementér `POST /api/storefront/v1/recommendations/event` + storefront-SDK-helper. | Event lagret i `recommendation_events` med dedupe på (frontId, sessionKey, eventName, productId) innen 1 min; storefront-SDK eksponerer `trackRecImpression/click` | `server/routes/public-search.ts`, `packages/storefront-sdk/src/recommendations.ts` |

## Milepæler

| Milepæl | Innhold | Estimat | Leveranse |
|---|---|---|---|
| **MVP-1** | T1–T4 + minimum admin-rebuild-knapp | 2 uker | Typesense-søk live på én front, fall-back fungerer, no-results logges |
| **MVP-2** | T5 + AI-synonym-discovery (nattlig) + admin-editor | 1.5 uker | Synonym-pakker installerbare, AI-forslag i admin, "mente du"-banner aktiv |
| **V1**  | Merchandising-regler (pin/boost/bury) + admin-UI med drag-prioritet | 1 uke | Sesong-kampanjer kan pinnes; rapport over hvilke regler trigger flest treff |
| **V1.1** | T6 (co-purchase) + PDP-blokk "kjøpt sammen" på storefront-template | 1.5 uker | Live "kjøpt sammen" på alle PDP-er, fallback til bestselger |
| **V2**  | Embeddings + lignende-produkter + similar-blokk på PDP | 1.5 uker | OpenAI-embeddings nattlig, cosine-similarity-cache, similar-blokk live |
| **V2.1** | Trending + sequence-mining + kategori-topp-blokk | 1.5 uker | Kategori-sider viser trending top-12, "ofte sett etter"-blokk på PDP |
| **V3**  | Personalisert ranker + identity-resolution-bro mot H | 2 uker | Innloggede + identifiserte besøkende får personlig søke-rangering og rec-blokker |
| **V3.1** | A/B-rammeverk: experiments-tabell, variant-bucketing, lift-rapport | 1.5 uker | Tenant kan kjøre 2+ rankers samtidig per placement; auto-promote ved p < 0.05 |
| **V3.2** | Cross-language + nynorsk-bro + locale-spesifikk synonym-resolver | 1 uke | Søk "krem" treffer "creme", "skogtur" treffer "skogstur" (nb/nn-bridge) |

Total: ca. 13 uker MVP→V3.2 for én engineer; parallelliserbart 7–8 uker med to.

## Risiko + åpne valg

1. **Hostet vs selvhostet Typesense.** Typesense Cloud koster $$ (fra ~$50/mnd pr. cluster), selvhostet Docker krever ops. *Tiltak*: start selvhostet i prod-cluster med daglig snapshot til S3; flytt til Cloud kun hvis vi treffer ≥ 5 tenants med høy QPS. Postgres-FTS-fallback gjør at vi aldri er helt avhengige.
2. **Per-tenant indeks vs delt indeks med tenant-filter.** Per-tenant er sikrere (ingen cross-leak-risiko) men dyrere på små tenants. *Valg*: per-tenant for products/articles; delt for `help_articles` (offentlig). *Fallback*: hvis mer enn 100 tenants, vurder delt indeks med `tenant_id`-filter + Typesense API-key-scoping.
3. **Embedding-kostnad ved katalog-vekst.** 100k produkter × 500 tokens × $0.02/1M = ~$1 første run, men re-embed ved navn-endring kan eksplodere. *Tiltak*: hash av (name + shortDescription) i `sourceHash`; embed kun ved endring; daglig budsjett-cap på 50k produkter.
4. **Personalisering vs personvern.** Personalisert ranker krever stabil `customerId` eller `visitor_hash` med samtykke (H.identity_resolution). Anonyme uten samtykke får aldri personalisert. *Tiltak*: hard gate i `personalized.ts` mot `consentTier ≥ functional`; logger nektet-tilfelle for revisjon.
5. **A/B-signifikans på små fronter.** En liten front med 200 ordre/mnd vil aldri nå 5000-events-terskelen. *Tiltak*: tillat manuell promote uavhengig av p-value når operator har overstyringsrett; visuell varsel "for lite trafikk for stat. signifikans".
6. **Synonym-overlapping og syklus-deteksjon.** "krem ↔ lotion ↔ pleie" kan blåse opp queryen. *Tiltak*: max-utvidelse 8 termer pr. query; sykkel-detektor i `synonyms.ts` med union-find.
7. **Cold-start på nye fronter.** Ingen ordre → tom co-purchase, ingen views → tom trending. *Tiltak*: globaltenant-bestseller-fallback (anonymisert pr. brand-kategori); manuelle picks via merchandising-regler.
8. **Indeks-rebuild-pause ved stor katalog.** 500k produkter × 5 ms upsert = 40 min. *Tiltak*: alias-swap-mønster (bygg `products_<tenantId>_v2`, swap, slett v1) for null nedetid; chunked 1000-batch.
9. **Latency på embeddings-kall fra OpenAI.** 200 ms per request × 100k produkter = lang tid sekvensielt. *Tiltak*: batch 100 produkter per kall, parallell-faktor 5, total < 1 t for 100k.
10. **Auto-utvidelse skjuler intent.** Bruker søker "iphone" og får "smarttelefon"-treff uten å vite det. *Tiltak*: alltid vis korrigert-query-banner med "Søk i stedet etter iphone" som ren rewrite-out.

## Performance/skaleringsbudsjett

| Metrikk | P50 | P95 | Throughput |
|---|---|---|---|
| `GET /api/storefront/v1/search` (Typesense) | 18 ms | 48 ms | 200 QPS / tenant |
| `GET /api/storefront/v1/search` (FTS-fallback) | 45 ms | 180 ms | 50 QPS / tenant |
| `GET /api/storefront/v1/search/suggest` | 8 ms | 25 ms | 500 QPS / tenant |
| `GET /api/storefront/v1/recommendations/:placement` | 22 ms | 60 ms | 150 QPS / tenant |
| `POST /api/storefront/v1/recommendations/event` | 6 ms | 18 ms | 1000 QPS / tenant (fire-and-forget) |
| Indexer-debounce → Typesense roundtrip | 80 ms | 250 ms | 100 upsert/s pr indexer-worker |
| Co-purchase nattlig rebuild (100k ordre) | — | < 2 min | — |
| Embeddings nattlig (10k endrede) | — | < 30 min | — |

**Lagrings-vekst-prognose (per tenant, antatt 50k produkter, 200k ordre/år):**

| Tabell | Rader/år | GB/år |
|---|---|---|
| `recommendation_events` | ~80M (impressions dominerer) | ~9 GB |
| `search_analytics_events` | ~12M | ~1.4 GB |
| `co_purchase_matrix` | ~200k pairs (etter terskel) | ~30 MB |
| `product_embeddings` | 50k × 384 floats | ~75 MB |
| `product_sequence_transitions` | ~500k | ~80 MB |
| `trending_products` | ~5k (rolling) | < 5 MB |
| `merchandising_rules` | < 5k | < 1 MB |
| `search_synonyms` | < 10k | < 2 MB |

**Tiltak ved vekst:**
- `recommendation_events` partisjoneres på `created_at` månedlig + auto-drop > 13 mnd (kun aggregater beholdes i `liftSummary`).
- `search_analytics_events` rolling 90 d-detalj + årlig aggregat-snapshot i `search_query_aggregates` (egen tabell, leveres i V3).
- Typesense disk-bruk: ~50k docs × 5 KB = 250 MB pr. tenant; 100 tenants = 25 GB → fortsatt én Typesense-node.
