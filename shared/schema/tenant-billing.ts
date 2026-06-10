// Task #486 — SaaS-økonomi: tenant-fakturering og ressurs-måling per front.
//
// Dette er plattform-fakturering (vi → kundene som eier fronter), ikke
// kundefaktura (front → sluttkunde). Tabeller:
//   - tenant_plans         — katalog (Start/Vekst/Skala) med kvoter og pris
//   - tenant_subscriptions — én rad per front: hvilken plan, neste faktura
//   - usage_metrics        — månedlig forbruk per front per metric
//   - tenant_invoices      — månedlig faktura per front (base + overstigning)
//   - tenant_quota_alerts  — dedup for varsler ved 80/95/100% terskel
//
// Skjemaet er medvitent enkelt: alle pris-/kvote-felt i ett "limits"-jsonb
// så vi kan justere uten migrasjon. Fakturaer regnes i øre (NOK).

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, bigint, boolean, index, uniqueIndex, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// Konstantar — metric-koder, plan-koder, terskler. Alle UI-strenger på
// norsk er i admin-shell; her holder vi kun kontrakt-kodene.
// =====================================================================
export const TENANT_USAGE_METRICS = [
  "orders",
  "emails",
  "sms",
  "ai_tokens",
  "storage_mb",
  "webhook_events",
  "workflow_runs",
] as const;
export type TenantUsageMetric = typeof TENANT_USAGE_METRICS[number];

export const TENANT_USAGE_METRIC_LABELS: Record<TenantUsageMetric, string> = {
  orders: "Ordre",
  emails: "E-post",
  sms: "SMS",
  ai_tokens: "AI-tokens",
  storage_mb: "Lagring (MB)",
  webhook_events: "Webhook-events",
  workflow_runs: "Workflow-kjøringer",
};

export const TENANT_PLAN_CODES = ["start", "vekst", "skala"] as const;
export type TenantPlanCode = typeof TENANT_PLAN_CODES[number];

export const TENANT_QUOTA_ALERT_THRESHOLDS = [80, 95, 100] as const;
export type TenantQuotaAlertThreshold = typeof TENANT_QUOTA_ALERT_THRESHOLDS[number];

// Forbrukts-kvote per metric. `Infinity` ikke tillatt i jsonb → -1 = ubegrenset.
export interface TenantPlanLimits {
  orders: number;
  emails: number;
  sms: number;
  ai_tokens: number;
  storage_mb: number;
  webhook_events: number;
  workflow_runs: number;
  // Per-front API rate-limit (requests per minute). -1 = ubegrenset.
  api_rate_per_min: number;
  // Maksimalt antall fronter denne planen tillater for én eier.
  max_fronts: number;
  // Hvilke Hubs (moduler) denne planen har tilgang til.
  unlocked_hubs: string[];
}

// Pris pr enhet over kvote-grensen (i øre). Brukes til overstigning.
export interface TenantPlanOverageRates {
  orders: number;
  emails: number;
  sms: number;
  ai_tokens: number;       // pris per 1000 tokens
  storage_mb: number;
  webhook_events: number;
  workflow_runs: number;
}

// =====================================================================
// tenant_plans — katalog. Standardplaner seedes ved oppstart hvis tom.
// =====================================================================
export const tenantPlans = pgTable("tenant_plans", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  // Månedspris i øre (NOK). 0 = gratis.
  monthlyPriceOre: bigint("monthly_price_ore", { mode: "number" }).notNull().default(0),
  // Kvoter per metric + per-front rate-limit. JSONB så det er trivielt
  // å legge til nye metric uten migrasjon.
  limits: jsonb("limits").$type<TenantPlanLimits>().notNull(),
  // Pris per enhet utover kvote (i øre).
  overageRates: jsonb("overage_rates").$type<TenantPlanOverageRates>().notNull(),
  isActive: boolean("is_active").notNull().default(true),
  // Sortering i UI (lavest først).
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("tenant_plans_code_idx").on(table.code),
  index("tenant_plans_active_idx").on(table.isActive),
]);

export const insertTenantPlanSchema = createInsertSchema(tenantPlans).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTenantPlan = z.infer<typeof insertTenantPlanSchema>;
export type TenantPlan = typeof tenantPlans.$inferSelect;

// =====================================================================
// tenant_subscriptions — én rad per front. Default-plan ("start") seedes
// for fronter som ikke har eksplisitt rad ved første oppslag.
// =====================================================================
export const tenantSubscriptions = pgTable("tenant_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull().unique(),
  planCode: text("plan_code").notNull(),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  // Neste faktura-periode (YYYY-MM). Settes til neste måned ved opprettelse.
  nextInvoicePeriod: text("next_invoice_period").notNull(),
  // Kanselleringsdato — hvis satt, kanselleres ved periode-slutt.
  cancelAt: timestamp("cancel_at"),
  // Per-front overstyring av plan-rate-limit (null = bruk plan-default).
  rateLimitOverride: integer("rate_limit_override"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("tenant_subscriptions_front_uq").on(table.frontId),
  index("tenant_subscriptions_plan_idx").on(table.planCode),
]);

export const insertTenantSubscriptionSchema = createInsertSchema(tenantSubscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTenantSubscription = z.infer<typeof insertTenantSubscriptionSchema>;
export type TenantSubscription = typeof tenantSubscriptions.$inferSelect;

// =====================================================================
// usage_metrics — UPSERT-tabell, én rad per (front, metric, periode).
// `value` er kumulativ for hele måneden. `lastUpdatedAt` brukes til
// dedup ved overlappende skriv.
// =====================================================================
export const usageMetrics = pgTable("usage_metrics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  metric: text("metric").notNull(),
  // YYYY-MM (UTC).
  period: text("period").notNull(),
  value: bigint("value", { mode: "number" }).notNull().default(0),
  lastUpdatedAt: timestamp("last_updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("usage_metrics_front_metric_period_uq").on(table.frontId, table.metric, table.period),
  index("usage_metrics_front_idx").on(table.frontId),
  index("usage_metrics_period_idx").on(table.period),
  index("usage_metrics_metric_idx").on(table.metric),
]);

export const insertUsageMetricSchema = createInsertSchema(usageMetrics).omit({
  id: true,
  createdAt: true,
  lastUpdatedAt: true,
});
export type InsertUsageMetric = z.infer<typeof insertUsageMetricSchema>;
export type UsageMetric = typeof usageMetrics.$inferSelect;

// =====================================================================
// tenant_invoices — månedlig faktura per front. `status` styrer livssyklus.
//   draft → issued → paid | cancelled
// `lineItems` lagres som jsonb-snapshot (base + overstigninger per metric)
// så fakturaen er reproduserbar selv om plan-prisen endres senere.
// =====================================================================
export const TENANT_INVOICE_STATUSES = ["draft", "issued", "paid", "cancelled"] as const;
export type TenantInvoiceStatus = typeof TENANT_INVOICE_STATUSES[number];

export interface TenantInvoiceLineItem {
  kind: "base" | "overage";
  metric?: TenantUsageMetric;
  description: string;
  quantity: number;
  unitPriceOre: number;
  amountOre: number;
}

// Snapshot av plan-grenser slik de gjaldt da fakturaen ble utstedt. Lagres
// så historiske grafer kan vurdere "over kvote" mot den planen som faktisk
// gjaldt i perioden, ikke nåværende plan etter en evt. oppgradering.
export interface TenantPlanSnapshot {
  planCode: string;
  planName: string;
  monthlyPriceOre: number;
  limits: TenantPlanLimits;
  overageRates: TenantPlanOverageRates;
}

export const tenantInvoices = pgTable("tenant_invoices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  // YYYY-MM (UTC) — perioden fakturaen dekker.
  period: text("period").notNull(),
  planCode: text("plan_code").notNull(),
  invoiceNumber: text("invoice_number"),
  baseAmountOre: bigint("base_amount_ore", { mode: "number" }).notNull().default(0),
  overageAmountOre: bigint("overage_amount_ore", { mode: "number" }).notNull().default(0),
  totalAmountOre: bigint("total_amount_ore", { mode: "number" }).notNull().default(0),
  currency: text("currency").notNull().default("NOK"),
  status: text("status").notNull().default("draft"),
  lineItems: jsonb("line_items").$type<TenantInvoiceLineItem[]>().notNull().default(sql`'[]'::jsonb`),
  // Snapshot av planen (kvoter + priser) på utstedingstidspunktet. Brukes
  // til historisk korrekt "over kvote"-vurdering i forbruksgrafen selv om
  // fronten senere bytter plan. Nullable for bakoverkompatibilitet med
  // eksisterende fakturaer fra før Task #964.
  planSnapshot: jsonb("plan_snapshot").$type<TenantPlanSnapshot | null>(),
  pdfUrl: text("pdf_url"),
  // Hvor fakturaen er sendt (e-postadresser), satt etter mail-utsendelse.
  sentToEmails: text("sent_to_emails").array().default(sql`'{}'::text[]`),
  issuedAt: timestamp("issued_at"),
  sentAt: timestamp("sent_at"),
  paidAt: timestamp("paid_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("tenant_invoices_front_period_uq").on(table.frontId, table.period),
  index("tenant_invoices_front_idx").on(table.frontId),
  index("tenant_invoices_period_idx").on(table.period),
  index("tenant_invoices_status_idx").on(table.status),
]);

export const insertTenantInvoiceSchema = createInsertSchema(tenantInvoices).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTenantInvoice = z.infer<typeof insertTenantInvoiceSchema>;
export type TenantInvoice = typeof tenantInvoices.$inferSelect;

// =====================================================================
// tenant_quota_alerts — append-only logg + dedup for varsel-utsending.
// Én rad per (front, metric, periode, terskel) sikrer at vi ikke spammer
// front-eier flere ganger pr måned for samme terskel.
// =====================================================================
export const tenantQuotaAlerts = pgTable("tenant_quota_alerts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  metric: text("metric").notNull(),
  period: text("period").notNull(),
  threshold: integer("threshold").notNull(), // 80 | 95 | 100
  usageValue: bigint("usage_value", { mode: "number" }).notNull(),
  quotaValue: bigint("quota_value", { mode: "number" }).notNull(),
  notifiedAt: timestamp("notified_at").defaultNow().notNull(),
  notifiedEmails: text("notified_emails").array().default(sql`'{}'::text[]`),
}, (table) => [
  uniqueIndex("tenant_quota_alerts_uq").on(table.frontId, table.metric, table.period, table.threshold),
  index("tenant_quota_alerts_front_idx").on(table.frontId),
  index("tenant_quota_alerts_period_idx").on(table.period),
]);

export const insertTenantQuotaAlertSchema = createInsertSchema(tenantQuotaAlerts).omit({
  id: true,
  notifiedAt: true,
});
export type InsertTenantQuotaAlert = z.infer<typeof insertTenantQuotaAlertSchema>;
export type TenantQuotaAlert = typeof tenantQuotaAlerts.$inferSelect;

// =====================================================================
// Standard plan-katalog — seedes ved første oppstart hvis tabellen er tom.
// Pris i øre. Kvoter er konservative; admin kan justere via UI.
// =====================================================================
export const DEFAULT_TENANT_PLANS: Array<{
  code: TenantPlanCode;
  name: string;
  description: string;
  monthlyPriceOre: number;
  limits: TenantPlanLimits;
  overageRates: TenantPlanOverageRates;
  sortOrder: number;
}> = [
  {
    code: "start",
    name: "Start",
    description: "For nye fronter med lite trafikk. Inkluderer 1 front og kjernekvoter.",
    monthlyPriceOre: 49_900_00, // 49 900 NOK / måned (49 900,00 NOK)
    limits: {
      orders: 200,
      emails: 5_000,
      sms: 200,
      ai_tokens: 200_000,
      storage_mb: 2_000,
      webhook_events: 10_000,
      workflow_runs: 1_000,
      api_rate_per_min: 60,
      max_fronts: 1,
      unlocked_hubs: ["nettbutikk"], // Kun kjerneplattformen (Free/Start)
    },
    overageRates: {
      orders: 200, // 2,00 NOK per ekstra ordre
      emails: 5,
      sms: 100,
      ai_tokens: 50,
      storage_mb: 25,
      webhook_events: 2,
      workflow_runs: 50,
    },
    sortOrder: 10,
  },
  {
    code: "vekst",
    name: "Vekst",
    description: "For voksende fronter — opp til 5 fronter under én eier.",
    monthlyPriceOre: 149_900_00,
    limits: {
      orders: 2_000,
      emails: 50_000,
      sms: 2_000,
      ai_tokens: 2_000_000,
      storage_mb: 20_000,
      webhook_events: 100_000,
      workflow_runs: 10_000,
      api_rate_per_min: 240,
      max_fronts: 5,
      unlocked_hubs: ["nettbutikk", "innhold", "marked", "service"], // Ekstra Hubs
    },
    overageRates: {
      orders: 150,
      emails: 4,
      sms: 80,
      ai_tokens: 40,
      storage_mb: 20,
      webhook_events: 1,
      workflow_runs: 30,
    },
    sortOrder: 20,
  },
  {
    code: "skala",
    name: "Skala",
    description: "Ubegrenset antall fronter og høye kvoter for stort volum.",
    monthlyPriceOre: 499_900_00,
    limits: {
      orders: 20_000,
      emails: 500_000,
      sms: 20_000,
      ai_tokens: 20_000_000,
      storage_mb: 200_000,
      webhook_events: 1_000_000,
      workflow_runs: 100_000,
      api_rate_per_min: 1_200,
      max_fronts: -1,
      unlocked_hubs: ["nettbutikk", "innhold", "marked", "service", "b2b", "booking", "salg"], // Alle Hubs
    },
    overageRates: {
      orders: 100,
      emails: 3,
      sms: 60,
      ai_tokens: 30,
      storage_mb: 15,
      webhook_events: 1,
      workflow_runs: 20,
    },
    sortOrder: 30,
  },
];
