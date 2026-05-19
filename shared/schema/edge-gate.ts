// Task #2864 — MatrixCORE Edge-gate (proxy-lag for full kontroll).
//
// Tabellene her er sannhetskilden for premium-tilbudet der MatrixCORE
// sitter foran en kundes eksisterende WP/Woo-side og overtar
// forretnings-kritiske ruter (checkout, cart, produkt-personalisering,
// bot-vern) før requesten treffer kundens origin.
//
// Hierarki:
//   edge_gate_configs (én pr. tenant+domene)
//     └── edge_gate_route_rules (n: hvilke path-mønstre vi overtar)
//
// Telemetri:
//   edge_gate_metrics_5m  — buckets pr. 5min for latens, hit/miss, fallback
//   edge_gate_events      — error- og fallback-hendelser
//
// Tabellene MÅ ligge i `shared/schema/` (#2381 destruktiv-drift-guard) —
// ensure-funksjonen i `server/services/edge-gate/ensure-tables.ts`
// speiler bare definisjonen for friske DB-er.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  boolean,
  index,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// edge_gate_configs — per-tenant+domene-konfig for edge-runtimen.
// =====================================================================
export const edgeGateConfigs = pgTable("edge_gate_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  organizationId: varchar("organization_id"),
  frontId: varchar("front_id"),
  // Domenet som peker DNS mot edge-runtimen (eks. shop.kunde.no).
  domain: text("domain").notNull(),
  // Origin-URL hvor kundens WP/Woo (eller annet) faktisk lever.
  // Edge-runtimen passer-through hit for alle ikke-overtatte ruter.
  originUrl: text("origin_url").notNull(),
  // Runtime-valg: 'cloudflare' | 'node-proxy'. Se 23-matrixcore-edge-gate.md.
  runtime: text("runtime").notNull().default("node-proxy"),
  // Auth-modus mot origin: 'none' | 'shared-secret' | 'mtls'.
  authMode: text("auth_mode").notNull().default("none"),
  // Fail-mode: 'open' (slipp trafikken til origin uendret ved feil)
  // eller 'closed' (returner 503 og logg). Default 'open' for å unngå
  // at MatrixCORE-feil tar ned kundens butikk.
  failMode: text("fail_mode").notNull().default("open"),
  // Status: 'draft' | 'active' | 'paused'.
  status: text("status").notNull().default("draft"),
  // Cache-policy default for produktlister (TTL i sekunder).
  cacheDefaultTtlSec: integer("cache_default_ttl_sec").notNull().default(60),
  // Fri-form: shared secrets-referanser (peker til connector_secrets),
  // bot-vern-policy, geo-rules, m.m. Holdes løs for å unngå migrasjoner.
  settings: jsonb("settings").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("edge_gate_configs_domain_uq").on(t.domain),
  index("edge_gate_configs_tenant_idx").on(t.tenantId),
  index("edge_gate_configs_status_idx").on(t.status),
]);

export const insertEdgeGateConfigSchema = createInsertSchema(edgeGateConfigs).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertEdgeGateConfig = z.infer<typeof insertEdgeGateConfigSchema>;
export type EdgeGateConfig = typeof edgeGateConfigs.$inferSelect;

export const EDGE_GATE_RUNTIMES = ["cloudflare", "node-proxy"] as const;
export type EdgeGateRuntime = (typeof EDGE_GATE_RUNTIMES)[number];

export const EDGE_GATE_AUTH_MODES = ["none", "shared-secret", "mtls"] as const;
export type EdgeGateAuthMode = (typeof EDGE_GATE_AUTH_MODES)[number];

export const EDGE_GATE_FAIL_MODES = ["open", "closed"] as const;
export type EdgeGateFailMode = (typeof EDGE_GATE_FAIL_MODES)[number];

// =====================================================================
// edge_gate_route_rules — hvilke path-mønstre edge overtar, og hvordan.
//
// Eksempler:
//   /checkout            -> action='takeover', handler='checkout'
//   /cart                -> action='takeover', handler='cart'
//   /produkt/*           -> action='takeover', handler='product', cache_ttl=30
//   /api/wc/*            -> action='passthrough'
//   /wp-admin/*          -> action='passthrough' (kunden eier admin)
// =====================================================================
export const edgeGateRouteRules = pgTable("edge_gate_route_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  configId: varchar("config_id").notNull().references(() => edgeGateConfigs.id, { onDelete: "cascade" }),
  // Path-mønster. Støtter prefix-match og glob (`*` på slutten).
  pathPattern: text("path_pattern").notNull(),
  // Metode: 'ANY' eller spesifikk ('GET'|'POST'|...). 'ANY' default.
  method: text("method").notNull().default("ANY"),
  // 'takeover' (vi håndterer), 'passthrough' (rett til origin),
  // 'block' (avvis med 403, brukes for kjente bot-paths).
  action: text("action").notNull().default("takeover"),
  // Hvilken intern handler som tar over. Null for passthrough/block.
  //   'checkout' | 'cart' | 'product' | 'pim-list' | 'fraud-prescreen'
  handler: text("handler"),
  // Cache-TTL i sekunder (overstyrer config-default). Null = ingen cache.
  cacheTtlSec: integer("cache_ttl_sec"),
  // Cache-key-strategi: 'url' | 'url+cookie' | 'url+geo' | 'none'.
  cacheKeyStrategy: text("cache_key_strategy").notNull().default("url"),
  // Skal vi kjøre bot-vern + identitets-scoring før handler/origin?
  runBotShield: boolean("run_bot_shield").notNull().default(false),
  runIdentityScoring: boolean("run_identity_scoring").notNull().default(false),
  // Rekkefølge — lavere tall matches først.
  priority: integer("priority").notNull().default(100),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("edge_gate_route_rules_config_idx").on(t.configId, t.priority),
  uniqueIndex("edge_gate_route_rules_config_pattern_method_uq")
    .on(t.configId, t.pathPattern, t.method),
]);

export const insertEdgeGateRouteRuleSchema = createInsertSchema(edgeGateRouteRules).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertEdgeGateRouteRule = z.infer<typeof insertEdgeGateRouteRuleSchema>;
export type EdgeGateRouteRule = typeof edgeGateRouteRules.$inferSelect;

export const EDGE_GATE_ROUTE_ACTIONS = ["takeover", "passthrough", "block"] as const;
export type EdgeGateRouteAction = (typeof EDGE_GATE_ROUTE_ACTIONS)[number];

export const EDGE_GATE_ROUTE_HANDLERS = [
  "checkout",
  "cart",
  "product",
  "pim-list",
  "fraud-prescreen",
] as const;
export type EdgeGateRouteHandler = (typeof EDGE_GATE_ROUTE_HANDLERS)[number];

// =====================================================================
// edge_gate_metrics_5m — pre-aggregerte metrikker pr. 5-min bucket.
// Skrives av edge-runtimen via /api/internal/edge-gate/metrics-ingest.
// Brukes av admin-dashboard for latens-, hit/miss- og fallback-graf.
// =====================================================================
export const edgeGateMetrics5m = pgTable("edge_gate_metrics_5m", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  configId: varchar("config_id").notNull().references(() => edgeGateConfigs.id, { onDelete: "cascade" }),
  tenantId: varchar("tenant_id").notNull(),
  // Bucket-start (UTC), avrundet til nærmeste 5 min.
  bucketStart: timestamp("bucket_start").notNull(),
  // Hvilken handler / action denne raden gjelder.
  handler: text("handler"),         // null = passthrough
  action: text("action").notNull(), // 'takeover' | 'passthrough' | 'block'
  // Tellere.
  requests: integer("requests").notNull().default(0),
  cacheHits: integer("cache_hits").notNull().default(0),
  cacheMisses: integer("cache_misses").notNull().default(0),
  originFallbacks: integer("origin_fallbacks").notNull().default(0),
  errors: integer("errors").notNull().default(0),
  botBlocks: integer("bot_blocks").notNull().default(0),
  // Latens-aggregater (ms).
  latencyP50Ms: integer("latency_p50_ms"),
  latencyP95Ms: integer("latency_p95_ms"),
  latencyP99Ms: integer("latency_p99_ms"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("edge_gate_metrics_5m_bucket_uq")
    .on(t.configId, t.bucketStart, t.handler, t.action),
  index("edge_gate_metrics_5m_tenant_bucket_idx")
    .on(t.tenantId, t.bucketStart.desc()),
]);

export type EdgeGateMetric5m = typeof edgeGateMetrics5m.$inferSelect;
export type InsertEdgeGateMetric5m = typeof edgeGateMetrics5m.$inferInsert;

// =====================================================================
// edge_gate_events — uvanlige hendelser (fallbacks, errors, bot-blocks).
// Holdes som tynn rad-strøm for forensikk; prunes nattlig (retention 30 d).
// =====================================================================
export const edgeGateEvents = pgTable("edge_gate_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  configId: varchar("config_id").notNull().references(() => edgeGateConfigs.id, { onDelete: "cascade" }),
  tenantId: varchar("tenant_id").notNull(),
  kind: text("kind").notNull(), // 'fallback' | 'error' | 'bot_block' | 'rule_miss'
  path: text("path").notNull(),
  method: text("method"),
  status: integer("status"),
  latencyMs: integer("latency_ms"),
  handler: text("handler"),
  message: text("message"),
  // Frittstående metadata: rule_id, fraud-score, user-agent, geo, etc.
  meta: jsonb("meta").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("edge_gate_events_config_created_idx").on(t.configId, t.createdAt.desc()),
  index("edge_gate_events_tenant_kind_idx").on(t.tenantId, t.kind, t.createdAt.desc()),
]);

export type EdgeGateEvent = typeof edgeGateEvents.$inferSelect;
export type InsertEdgeGateEvent = typeof edgeGateEvents.$inferInsert;

export const EDGE_GATE_EVENT_KINDS = [
  "fallback",
  "error",
  "bot_block",
  "rule_miss",
] as const;
export type EdgeGateEventKind = (typeof EDGE_GATE_EVENT_KINDS)[number];
