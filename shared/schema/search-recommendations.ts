// Task #2303 — Søk + anbefalinger.
//
// Nye tabeller for:
//   - merchandising_rules: pin/boost/bury pr (front, query, periode)
//   - co_purchase_matrix: "kjøpt sammen"-statistikk fra order_lines
//   - product_embeddings: vector-embeddings for "lignende produkter"
//   - search_indexes: katalog over Typesense-indekser pr tenant
//   - search_synonym_packs_installed: hvilke bransje-startpakker en
//     tenant har importert (idempotent re-installasjon)
//   - search_synonym_ai_suggestions: AI-foreslåtte synonymer fra
//     mislykkede søk (admin må godkjenne før de blir aktive synonymer)
//
// Skjema-objektene kjøres gjennom `db:push`-pipen, men vi har også
// idempotente `ensureTable`-fall-backs i tjenestelaget slik at
// produksjons-deploys uten Drizzle-push (workspace-test) ikke krasjer.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, jsonb, index, uniqueIndex, real } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const MERCHANDISING_ACTIONS = ["pin", "boost", "bury"] as const;
export type MerchandisingAction = (typeof MERCHANDISING_ACTIONS)[number];

export const merchandisingRules = pgTable(
  "merchandising_rules",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id"),
    frontId: varchar("front_id"),
    // Lowercased + diakritikk-stripped query (matcher prepareSearchQuery).
    queryNorm: text("query_norm").notNull(),
    // pin = løfte til topp; boost = multipliser rank; bury = skyv ned.
    action: text("action").notNull(),
    productIds: text("product_ids").array().notNull().default(sql`ARRAY[]::text[]`),
    // Task #2499 — kategori-targeting. En regel kan gjelde alle produkter
    // i en kategori (+ underkategorier hvis service-laget bruker
    // closure-tabellen). Tomt array = kun produkt-ID-listen styrer.
    categoryIds: text("category_ids").array().notNull().default(sql`ARRAY[]::text[]`),
    // For boost/bury: multiplier (1.5 boost / 0.3 bury). For pin: ignorert.
    weight: real("weight").notNull().default(1),
    priority: integer("priority").notNull().default(100),
    validFrom: timestamp("valid_from"),
    validTo: timestamp("valid_to"),
    note: text("note"),
    createdBy: varchar("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    frontQueryIdx: index("merchandising_rules_front_query_idx").on(table.frontId, table.queryNorm),
    priorityIdx: index("merchandising_rules_priority_idx").on(table.priority),
  }),
);

export const insertMerchandisingRuleSchema = createInsertSchema(merchandisingRules, {
  action: z.enum(MERCHANDISING_ACTIONS),
  queryNorm: z.string().min(1).max(256),
  weight: z.number().min(0).max(10),
  priority: z.number().int().min(0).max(1_000_000),
  productIds: z.array(z.string().uuid().or(z.string().min(1))),
}).omit({ id: true, createdAt: true, updatedAt: true });

export type MerchandisingRule = typeof merchandisingRules.$inferSelect;
export type InsertMerchandisingRule = z.infer<typeof insertMerchandisingRuleSchema>;

// ---------------------------------------------------------------------
// Co-purchase matrix.
// Symmetri: vi lagrer KUN ordnede par (a < b lex.) for å halvere
// rad-antall. Spørringer normaliserer paret før oppslag.
// `lift` = (P(a,b) / (P(a) * P(b))) — viser hvor mye "mer enn tilfeldig"
// to produkter sees sammen. `support` = antall ordrer paret er sett i.
// ---------------------------------------------------------------------

export const coPurchaseMatrix = pgTable(
  "co_purchase_matrix",
  {
    productAId: varchar("product_a_id").notNull(),
    productBId: varchar("product_b_id").notNull(),
    support: integer("support").notNull().default(0),
    confidenceAtoB: real("confidence_a_to_b").notNull().default(0),
    confidenceBtoA: real("confidence_b_to_a").notNull().default(0),
    lift: real("lift").notNull().default(0),
    lastComputedAt: timestamp("last_computed_at").defaultNow().notNull(),
  },
  (table) => ({
    pk: uniqueIndex("co_purchase_matrix_pk").on(table.productAId, table.productBId),
    aIdx: index("co_purchase_matrix_a_idx").on(table.productAId),
    bIdx: index("co_purchase_matrix_b_idx").on(table.productBId),
    liftIdx: index("co_purchase_matrix_lift_idx").on(table.lift),
  }),
);

export type CoPurchaseRow = typeof coPurchaseMatrix.$inferSelect;

// ---------------------------------------------------------------------
// Product embeddings — én rad per produkt og modell-versjon.
// Vector lagres som JSON-array i `vector_json` (Postgres pgvector er
// ikke garantert tilgjengelig). Cosine-similarity beregnes i Node.
// ---------------------------------------------------------------------

export const productEmbeddings = pgTable(
  "product_embeddings",
  {
    productId: varchar("product_id").notNull(),
    model: text("model").notNull().default("text-embedding-3-small"),
    dim: integer("dim").notNull(),
    vectorJson: jsonb("vector_json").notNull(),
    sourceHash: text("source_hash").notNull(),
    computedAt: timestamp("computed_at").defaultNow().notNull(),
  },
  (table) => ({
    pk: uniqueIndex("product_embeddings_pk").on(table.productId, table.model),
    modelIdx: index("product_embeddings_model_idx").on(table.model),
  }),
);

export type ProductEmbedding = typeof productEmbeddings.$inferSelect;

// ---------------------------------------------------------------------
// Search-indekser (katalog) — peker på Typesense-collections pr tenant.
// Når Typesense ikke er konfigurert ligger `transport='postgres-fts'`
// og raden fungerer som telemetri.
// ---------------------------------------------------------------------

export const searchIndexes = pgTable(
  "search_indexes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id"),
    indexName: text("index_name").notNull(),
    documentType: text("document_type").notNull(), // products | articles | categories
    transport: text("transport").notNull().default("postgres-fts"),
    documentCount: integer("document_count").notNull().default(0),
    lastRebuiltAt: timestamp("last_rebuilt_at"),
    lastErrorAt: timestamp("last_error_at"),
    lastErrorMessage: text("last_error_message"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    tenantTypeIdx: uniqueIndex("search_indexes_tenant_type_idx").on(table.tenantId, table.documentType),
  }),
);

export type SearchIndexRow = typeof searchIndexes.$inferSelect;

// ---------------------------------------------------------------------
// Synonym-startpakker (industri).
// ---------------------------------------------------------------------

export const searchSynonymPacksInstalled = pgTable(
  "search_synonym_packs_installed",
  {
    tenantId: varchar("tenant_id").notNull(),
    packKey: text("pack_key").notNull(),
    locale: text("locale").notNull().default("nb"),
    installedRules: integer("installed_rules").notNull().default(0),
    installedAt: timestamp("installed_at").defaultNow().notNull(),
  },
  (table) => ({
    pk: uniqueIndex("search_synonym_packs_installed_pk").on(table.tenantId, table.packKey, table.locale),
  }),
);

export type InstalledSynonymPack = typeof searchSynonymPacksInstalled.$inferSelect;

// ---------------------------------------------------------------------
// AI-foreslåtte synonymer — ligger i `pending` til admin godkjenner.
// ---------------------------------------------------------------------

export const SYNONYM_SUGGESTION_STATUSES = ["pending", "approved", "rejected"] as const;
export type SynonymSuggestionStatus = (typeof SYNONYM_SUGGESTION_STATUSES)[number];

export const searchSynonymAiSuggestions = pgTable(
  "search_synonym_ai_suggestions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id"),
    frontId: varchar("front_id"),
    locale: text("locale").notNull().default("nb"),
    sourceQuery: text("source_query").notNull(),
    suggestedTerms: text("suggested_terms").array().notNull().default(sql`ARRAY[]::text[]`),
    rationale: text("rationale"),
    confidence: real("confidence").notNull().default(0),
    status: text("status").notNull().default("pending"),
    decidedBy: varchar("decided_by"),
    decidedAt: timestamp("decided_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    statusIdx: index("search_synonym_ai_suggestions_status_idx").on(table.status),
    frontIdx: index("search_synonym_ai_suggestions_front_idx").on(table.frontId),
  }),
);

export type SearchSynonymAiSuggestion = typeof searchSynonymAiSuggestions.$inferSelect;

// ---------------------------------------------------------------------
// Recommendation events — for A/B-rapportering på rec-blokker.
// (Re-bruker mønsteret fra search_analytics_events.)
// ---------------------------------------------------------------------

export const RECOMMENDATION_BLOCK_TYPES = [
  "bought_together",
  "similar",
  "personalized",
  "trending",
  "bestseller",
] as const;
export type RecommendationBlockType = (typeof RECOMMENDATION_BLOCK_TYPES)[number];

export const recommendationEvents = pgTable(
  "recommendation_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    frontId: varchar("front_id"),
    blockType: text("block_type").notNull(),
    sourceProductId: varchar("source_product_id"),
    productId: varchar("product_id"),
    customerId: varchar("customer_id"),
    visitorHash: text("visitor_hash"),
    experimentId: varchar("experiment_id"),
    variantKey: text("variant_key"),
    eventName: text("event_name").notNull(), // impression | click | add_to_cart | purchase
    position: integer("position"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    blockIdx: index("recommendation_events_block_idx").on(table.blockType, table.eventName),
    sourceIdx: index("recommendation_events_source_idx").on(table.sourceProductId),
    expIdx: index("recommendation_events_exp_idx").on(table.experimentId, table.variantKey),
    createdIdx: index("recommendation_events_created_idx").on(table.createdAt),
  }),
);

export type RecommendationEvent = typeof recommendationEvents.$inferSelect;

// ---------------------------------------------------------------------
// Task #2499 — Personalized recs cache.
// Lagrer ferdig-rangerte hits per (customer | visitor) for kort
// horisont (30 min) slik at høy-trafikk produkt-sider og e-post-jobber
// kan slå opp uten å re-rangere via co-purchase + embeddings.
// `payload` = JSON-array av `{ productId, source, score }` (RecHit).
// ---------------------------------------------------------------------
export const recommendationsPersonalizedCache = pgTable(
  "recommendations_personalized_cache",
  {
    cacheKey: text("cache_key").primaryKey(),
    frontId: varchar("front_id"),
    customerId: varchar("customer_id"),
    visitorHash: text("visitor_hash"),
    payload: jsonb("payload").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    expiresIdx: index("recommendations_personalized_cache_expires_idx").on(table.expiresAt),
    customerIdx: index("recommendations_personalized_cache_customer_idx").on(table.customerId),
  }),
);

export type RecommendationsPersonalizedCacheRow = typeof recommendationsPersonalizedCache.$inferSelect;
