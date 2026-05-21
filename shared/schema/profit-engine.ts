// Task #2372 — Lønnsomhetsmotor Fase 1.
//
// Sentral cost-stack: hva koster hvert ledd å levere et produkt, differensiert
// per kanal, fulfillment-metode og abo-syklus.
//
// Konvensjoner:
//   - Alle øre-felter har `_ore`-suffiks og lagres som int (ØRE).
//   - `amount_pct` er numeric prosent (12.5 = 12,5 %).
//   - `cycle_index` NULL = enhver syklus / ikke abo.
//   - Mest spesifikke match vinner i resolveren (se ProfitEngine).
import { sql } from "drizzle-orm";
import {
  pgTable,
  varchar,
  text,
  integer,
  boolean,
  numeric,
  date,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const COST_COMPONENT_TYPES = [
  "cogs",
  "inbound_freight",
  "storage",
  "fulfillment",
  "return_reserve",
  "overhead_allocation",
  "psp_fee",
  "marketing_cac",
] as const;
export type CostComponentType = (typeof COST_COMPONENT_TYPES)[number];

export const PROFIT_CHANNELS = [
  "b2c",
  "b2b",
  "subscription",
  "campaign",
  "wholesale_cross_org",
  "all",
] as const;
export type ProfitChannel = (typeof PROFIT_CHANNELS)[number];

export const FULFILLMENT_METHODS = [
  "own_warehouse",
  "threepl",
  "dropship_production",
  "dropship_supplier",
  "cross_dock",
  "all",
] as const;
export type FulfillmentMethod = (typeof FULFILLMENT_METHODS)[number];

export const COST_COMPONENT_SOURCES = [
  "manual",
  "po_avg",
  "computed",
  "rate_card",
  "psp_schedule",
] as const;
export type CostComponentSource = (typeof COST_COMPONENT_SOURCES)[number];

export const PRICING_RULE_SCOPES = ["product", "category", "brand", "tenant"] as const;
export type PricingRuleScope = (typeof PRICING_RULE_SCOPES)[number];

export const PRICING_RULE_SEVERITIES = ["warn", "block"] as const;
export type PricingRuleSeverity = (typeof PRICING_RULE_SEVERITIES)[number];

export const PSP_PROVIDERS = ["stripe", "vipps", "klarna", "invoice", "adyen"] as const;
export type PspProvider = (typeof PSP_PROVIDERS)[number];

// ---------------------------------------------------------------------------
// product_cost_components — fleksible kost-ledd per produkt med dimensjoner.
// ---------------------------------------------------------------------------
export const productCostComponents = pgTable("product_cost_components", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  productId: varchar("product_id"),
  categoryId: varchar("category_id"),
  brandId: varchar("brand_id"),
  componentType: text("component_type").notNull(),
  channel: text("channel").notNull().default("all"),
  fulfillmentMethod: text("fulfillment_method").notNull().default("all"),
  cycleIndex: integer("cycle_index"),
  cycleIndexMin: integer("cycle_index_min"),
  cycleIndexMax: integer("cycle_index_max"),
  amountOre: integer("amount_ore"),
  amountPct: numeric("amount_pct"),
  source: text("source").notNull().default("manual"),
  effectiveFrom: date("effective_from"),
  effectiveTo: date("effective_to"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("pcc_tenant_product_idx").on(table.tenantId, table.productId),
  index("pcc_lookup_idx").on(table.productId, table.componentType, table.channel, table.fulfillmentMethod),
  index("pcc_brand_idx").on(table.brandId),
  index("pcc_category_idx").on(table.categoryId),
]);

export const insertProductCostComponentSchema = createInsertSchema(productCostComponents).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProductCostComponent = z.infer<typeof insertProductCostComponentSchema>;
export type ProductCostComponent = typeof productCostComponents.$inferSelect;

// ---------------------------------------------------------------------------
// shipping_rate_cards — variabel frakt med opprinnelse.
// ---------------------------------------------------------------------------
export const shippingRateCards = pgTable("shipping_rate_cards", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  carrier: text("carrier").notNull(),
  serviceCode: text("service_code").notNull(),
  originWarehouseId: varchar("origin_warehouse_id"),
  originCountry: text("origin_country"),
  destinationZone: text("destination_zone").notNull(),
  weightMinGrams: integer("weight_min_grams").notNull().default(0),
  weightMaxGrams: integer("weight_max_grams").notNull().default(999999),
  baseCostOre: integer("base_cost_ore").notNull().default(0),
  perKgOre: integer("per_kg_ore").notNull().default(0),
  fuelSurchargePct: numeric("fuel_surcharge_pct").notNull().default("0"),
  effectiveFrom: date("effective_from"),
  effectiveTo: date("effective_to"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("src_lookup_idx").on(table.tenantId, table.carrier, table.serviceCode, table.destinationZone),
  index("src_origin_idx").on(table.originWarehouseId, table.originCountry),
]);

export const insertShippingRateCardSchema = createInsertSchema(shippingRateCards).omit({
  id: true,
  createdAt: true,
});
export type InsertShippingRateCard = z.infer<typeof insertShippingRateCardSchema>;
export type ShippingRateCard = typeof shippingRateCards.$inferSelect;

// ---------------------------------------------------------------------------
// psp_fee_schedules — gebyr per provider × scheme.
// ---------------------------------------------------------------------------
export const pspFeeSchedules = pgTable("psp_fee_schedules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  provider: text("provider").notNull(),
  scheme: text("scheme").notNull(),
  fixedFeeOre: integer("fixed_fee_ore").notNull().default(0),
  percentFee: numeric("percent_fee").notNull().default("0"),
  minFeeOre: integer("min_fee_ore"),
  maxFeeOre: integer("max_fee_ore"),
  currency: text("currency").notNull().default("NOK"),
  effectiveFrom: date("effective_from"),
  effectiveTo: date("effective_to"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("psp_lookup_idx").on(table.tenantId, table.provider, table.scheme, table.currency),
]);

export const insertPspFeeScheduleSchema = createInsertSchema(pspFeeSchedules).omit({
  id: true,
  createdAt: true,
});
export type InsertPspFeeSchedule = z.infer<typeof insertPspFeeScheduleSchema>;
export type PspFeeSchedule = typeof pspFeeSchedules.$inferSelect;

// ---------------------------------------------------------------------------
// pricing_rules — guardrails (Fase 1: bare varsler; Fase 3: håndhevelse).
// ---------------------------------------------------------------------------
export const pricingRules = pgTable("pricing_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  scope: text("scope").notNull(),
  scopeId: varchar("scope_id"),
  channel: text("channel").notNull().default("all"),
  fulfillmentMethod: text("fulfillment_method").notNull().default("all"),
  cycleIndexMin: integer("cycle_index_min"),
  cycleIndexMax: integer("cycle_index_max"),
  minMarginPct: numeric("min_margin_pct"),
  minPriceOre: integer("min_price_ore"),
  maxDiscountPct: numeric("max_discount_pct"),
  severity: text("severity").notNull().default("warn"),
  active: boolean("active").notNull().default(true),
  createdBy: varchar("created_by"),
  effectiveFrom: date("effective_from"),
  effectiveTo: date("effective_to"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("pr_scope_idx").on(table.tenantId, table.scope, table.scopeId),
  index("pr_active_idx").on(table.active),
]);

export const insertPricingRuleSchema = createInsertSchema(pricingRules).omit({
  id: true,
  createdAt: true,
});
export type InsertPricingRule = z.infer<typeof insertPricingRuleSchema>;
export type PricingRule = typeof pricingRules.$inferSelect;

// ---------------------------------------------------------------------------
// Task #2373 — Lønnsomhetsmotor Fase 2: snapshot av faktisk margin per ordre.
// `order_id` er PK; én rad pr. ordre. Alle øre-felter er ØRE.
// `scenario_snapshot` lagrer ProfitScenario som JSON for audit/replay.
// `recomputed_at` settes ved retur eller annen sen-justering.
// ---------------------------------------------------------------------------
import { jsonb, primaryKey } from "drizzle-orm/pg-core";
export const ordersActualEconomics = pgTable("orders_actual_economics", {
  orderId: varchar("order_id").notNull(),
  productId: varchar("product_id").notNull(),
  tenantId: varchar("tenant_id"),
  frontId: varchar("front_id"),
  brandId: varchar("brand_id"),
  channel: text("channel"),
  fulfillmentMethod: text("fulfillment_method"),
  cycleIndex: integer("cycle_index"),
  quantity: integer("quantity").notNull().default(1),
  cogsOre: integer("cogs_ore").notNull().default(0),
  inboundFreightOre: integer("inbound_freight_ore").notNull().default(0),
  fulfillmentOre: integer("fulfillment_ore").notNull().default(0),
  outboundFreightOre: integer("outbound_freight_ore").notNull().default(0),
  pspFeeOre: integer("psp_fee_ore").notNull().default(0),
  marketingCacOre: integer("marketing_cac_ore").notNull().default(0),
  returnReserveOre: integer("return_reserve_ore").notNull().default(0),
  returnCostOre: integer("return_cost_ore").notNull().default(0),
  overheadAllocationOre: integer("overhead_allocation_ore").notNull().default(0),
  grossRevenueOre: integer("gross_revenue_ore").notNull().default(0),
  vatOre: integer("vat_ore").notNull().default(0),
  netRevenueOre: integer("net_revenue_ore").notNull().default(0),
  totalCostOre: integer("total_cost_ore").notNull().default(0),
  contributionMarginOre: integer("contribution_margin_ore").notNull().default(0),
  contributionMarginPct: numeric("contribution_margin_pct"),
  estimatedMarginOre: integer("estimated_margin_ore"),
  estimatedMarginPct: numeric("estimated_margin_pct"),
  scenarioSnapshot: jsonb("scenario_snapshot").notNull().default(sql`'{}'::jsonb`),
  computedAt: timestamp("computed_at").defaultNow().notNull(),
  recomputedAt: timestamp("recomputed_at"),
}, (table) => [
  primaryKey({ columns: [table.orderId, table.productId] }),
  index("oae_tenant_idx").on(table.tenantId),
  index("oae_front_idx").on(table.frontId),
  index("oae_brand_idx").on(table.brandId),
  index("oae_product_idx").on(table.productId),
  index("oae_channel_idx").on(table.channel, table.fulfillmentMethod),
  index("oae_computed_idx").on(table.computedAt),
]);
export type OrdersActualEconomics = typeof ordersActualEconomics.$inferSelect;

// ---------------------------------------------------------------------------
// Task #2374 — Lønnsomhetsmotor Fase 3: LTV-segmenter + product overrides.
//
// `segment_key` er en stabil tekst-nøkkel (f.eks. `b2c-active`, `b2b-vip`,
// `subscription-cycle3plus`, `b2c-churned`). Recompute-jobben oppdaterer alle
// segmenter pr. tenant nattlig basert på rolling 6 mnd ordre-historikk.
// Konvensjon: alle aggregater i ØRE.
// ---------------------------------------------------------------------------
export const ltvSegments = pgTable("ltv_segments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  segmentKey: text("segment_key").notNull(),
  avgOrdersPerLifetime: numeric("avg_orders_per_lifetime").notNull().default("0"),
  avgOrderValueOre: integer("avg_order_value_ore").notNull().default(0),
  observedRetentionMonths: numeric("observed_retention_months").notNull().default("0"),
  churnRate: numeric("churn_rate").notNull().default("0"),
  cohortSize: integer("cohort_size").notNull().default(0),
  confidence: numeric("confidence").notNull().default("0"),
  computedAt: timestamp("computed_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("ltv_segments_tenant_key_uq").on(table.tenantId, table.segmentKey),
  index("ltv_segments_computed_idx").on(table.computedAt),
]);
export type LtvSegment = typeof ltvSegments.$inferSelect;
export const insertLtvSegmentSchema = createInsertSchema(ltvSegments).omit({
  id: true,
  computedAt: true,
});
export type InsertLtvSegment = z.infer<typeof insertLtvSegmentSchema>;

// product_segment_overrides — bind et produkt til et annet segment enn default.
export const productSegmentOverrides = pgTable("product_segment_overrides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  productId: varchar("product_id").notNull(),
  segmentKey: text("segment_key").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("pso_tenant_product_uq").on(table.tenantId, table.productId),
]);
export type ProductSegmentOverride = typeof productSegmentOverrides.$inferSelect;
export const insertProductSegmentOverrideSchema = createInsertSchema(productSegmentOverrides).omit({
  id: true,
  createdAt: true,
});
export type InsertProductSegmentOverride = z.infer<typeof insertProductSegmentOverrideSchema>;

// ---------------------------------------------------------------------------
// Task #3015 — Blended attribution og SKU-profitt-dashboard.
//
// `profit_facts` er en immutable per-(tenant, day, channel, campaign, product)
// rad som lagrer alle råstoff-tallene for blended-attribution + SKU-profitt.
// Re-kjøring for samme dag overskriver kun den dagens rader (UPSERT på unique-
// nøkkel). Historikken endres aldri når COGS oppdateres bakover.
//
// `channel` er ad-platform-key: meta | google | tiktok | email | organic |
// direct | referral | other. `campaign_id` er ad-konnektor-ID eller NULL.
// Konvensjon: alle øre-felter er ØRE.
// ---------------------------------------------------------------------------
export const ATTRIBUTION_MODELS = ["last_touch", "time_decay", "position_based"] as const;
export type AttributionModel = (typeof ATTRIBUTION_MODELS)[number];

export const PROFIT_FACT_CHANNELS = [
  "meta", "google", "tiktok", "email", "organic", "direct", "referral", "other",
] as const;
export type ProfitFactChannel = (typeof PROFIT_FACT_CHANNELS)[number];

export const profitFacts = pgTable("profit_facts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  day: date("day").notNull(),
  channel: text("channel").notNull(),
  campaignId: text("campaign_id"),
  campaignName: text("campaign_name"),
  productId: varchar("product_id"),
  sku: text("sku"),
  productName: text("product_name"),
  units: integer("units").notNull().default(0),
  ordersCount: integer("orders_count").notNull().default(0),
  revenueOre: integer("revenue_ore").notNull().default(0),
  cogsOre: integer("cogs_ore").notNull().default(0),
  shippingCostOre: integer("shipping_cost_ore").notNull().default(0),
  pspFeeOre: integer("psp_fee_ore").notNull().default(0),
  refundsOre: integer("refunds_ore").notNull().default(0),
  returnsCostOre: integer("returns_cost_ore").notNull().default(0),
  attributedAdSpendOre: integer("attributed_ad_spend_ore").notNull().default(0),
  attributionModel: text("attribution_model").notNull().default("last_touch"),
  computedAt: timestamp("computed_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("profit_facts_unique_idx").on(
    table.tenantId, table.day, table.channel, table.campaignId, table.productId,
  ),
  index("profit_facts_tenant_day_idx").on(table.tenantId, table.day),
  index("profit_facts_channel_idx").on(table.channel),
  index("profit_facts_product_idx").on(table.productId),
]);
export type ProfitFact = typeof profitFacts.$inferSelect;
export const insertProfitFactSchema = createInsertSchema(profitFacts).omit({
  id: true, computedAt: true,
});
export type InsertProfitFact = z.infer<typeof insertProfitFactSchema>;

// ---------------------------------------------------------------------------
// profit_alert_rules — admin-konfigurerte regler som evalueres nattlig og
// dispatcher driftsko-alarm når terskel-vilkår oppfylles.
//
// Eksempler:
//   - {metric:'sku_margin_ore', operator:'lt', threshold:0, windowDays:21, scope:'product'}
//   - {metric:'roas', operator:'pct_change', threshold:-30, windowDays:14, scope:'channel'}
// ---------------------------------------------------------------------------
export const PROFIT_ALERT_METRICS = [
  "sku_margin_ore",
  "sku_margin_pct",
  "roas",
  "ncac_ore",
  "mer",
  "ad_spend_ore",
  "channel_revenue_ore",
] as const;
export type ProfitAlertMetric = (typeof PROFIT_ALERT_METRICS)[number];

export const PROFIT_ALERT_OPERATORS = ["lt", "gt", "lte", "gte", "pct_change"] as const;
export type ProfitAlertOperator = (typeof PROFIT_ALERT_OPERATORS)[number];

export const PROFIT_ALERT_SCOPES = ["tenant", "channel", "campaign", "product"] as const;
export type ProfitAlertScope = (typeof PROFIT_ALERT_SCOPES)[number];

export const profitAlertRules = pgTable("profit_alert_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  name: text("name").notNull(),
  metric: text("metric").notNull(),
  operator: text("operator").notNull(),
  threshold: numeric("threshold").notNull(),
  windowDays: integer("window_days").notNull().default(7),
  scope: text("scope").notNull().default("tenant"),
  scopeFilter: jsonb("scope_filter").default(sql`'{}'::jsonb`),
  consecutivePeriods: integer("consecutive_periods").notNull().default(1),
  active: boolean("active").notNull().default(true),
  createdBy: varchar("created_by"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  lastEvaluatedAt: timestamp("last_evaluated_at"),
  lastTriggeredAt: timestamp("last_triggered_at"),
}, (table) => [
  index("profit_alert_rules_tenant_idx").on(table.tenantId),
  index("profit_alert_rules_active_idx").on(table.active),
]);
export type ProfitAlertRule = typeof profitAlertRules.$inferSelect;
export const insertProfitAlertRuleSchema = createInsertSchema(profitAlertRules).omit({
  id: true, createdAt: true, lastEvaluatedAt: true, lastTriggeredAt: true,
});
export type InsertProfitAlertRule = z.infer<typeof insertProfitAlertRuleSchema>;

// ---------------------------------------------------------------------------
// ai_artifacts — versjonerte AI-genererte oppsummeringer (insights). Brukes
// av profit-insights-jobben for ukentlig oppsummering. `kind` lar oss
// gjenbruke tabellen for andre AI-artefakter (rapport-sammendrag, brandbook-
// dryss). `source_pointers` peker tilbake til (table, ids) som ble brukt
// som input — for kvalitets-måling og rev-trace.
// ---------------------------------------------------------------------------
export const aiArtifacts = pgTable("ai_artifacts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  kind: text("kind").notNull(),
  scopeKey: text("scope_key"),
  periodStart: date("period_start"),
  periodEnd: date("period_end"),
  version: integer("version").notNull().default(1),
  model: text("model"),
  promptHash: text("prompt_hash"),
  bodyMd: text("body_md").notNull(),
  sourcePointers: jsonb("source_pointers").default(sql`'{}'::jsonb`),
  qualityScore: numeric("quality_score"),
  qualityNotes: text("quality_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ai_artifacts_tenant_kind_idx").on(table.tenantId, table.kind),
  index("ai_artifacts_period_idx").on(table.periodEnd),
]);
export type AiArtifact = typeof aiArtifacts.$inferSelect;
export const insertAiArtifactSchema = createInsertSchema(aiArtifacts).omit({
  id: true, createdAt: true,
});
export type InsertAiArtifact = z.infer<typeof insertAiArtifactSchema>;
