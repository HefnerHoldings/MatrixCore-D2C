// Task #2489 — Observability + cost-attribution.
//
// Tabellene her er sannhetskilden for:
//   • `ai_cost_events`         — én rad per AI-kall med token-bruk og kost
//   • `tenant_errors`          — fanget 5xx + uncaught exceptions
//   • `tenant_uptime_incidents`— hendelses-historikk for status-page
//   • `performance_budgets`    — per-front LCP/CLS-mål
//   • `performance_violations` — registrerte brudd på budsjett
//
// Tabellene MÅ ligge i `shared/schema/` (#2381 destruktiv-drift-guard) —
// ensure-funksjonen i `server/services/observability/ensure-tables.ts`
// speiler bare definisjonen for friske DB-er som ikke har kjørt
// `npm run db:push` ennå.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  doublePrecision,
  index,
  jsonb,
  uniqueIndex,
  boolean,
} from "drizzle-orm/pg-core";

// =====================================================================
// ai_cost_events — per-kall token-bruk + kost. Skrives av cost-tracker
// fra ai-provider.callAI(). Tagget med tenant + modul + modell + request_id.
// =====================================================================
export const aiCostEvents = pgTable("ai_cost_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  organizationId: varchar("organization_id"),
  frontId: varchar("front_id"),
  // Modul som genererte kallet — fritekst, eks: "orb", "article-gen",
  // "image-ai", "fraud-scoring", "automation". Filtreres av admin-graf.
  module: text("module").notNull(),
  // AI-leverandør og modell.
  provider: text("provider").notNull(),  // anthropic | openai
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  // Beregnet kost i USD (mikro-USD lagret som double for nøyaktighet).
  costUsd: doublePrecision("cost_usd").notNull().default(0),
  // Request-ID for å koble mot logger / tenant_errors.
  requestId: varchar("request_id"),
  // Korrelasjon mot automation_runs / orb-sesjoner / artikkel-jobber.
  correlationId: varchar("correlation_id"),
  // Latens i ms for kallet (best-effort).
  latencyMs: integer("latency_ms"),
  // Status: "ok" | "fallback" | "error".
  status: text("status").notNull().default("ok"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("ai_cost_events_tenant_created_idx").on(t.tenantId, t.createdAt.desc()),
  index("ai_cost_events_module_idx").on(t.tenantId, t.module, t.createdAt.desc()),
  index("ai_cost_events_model_idx").on(t.tenantId, t.model, t.createdAt.desc()),
  index("ai_cost_events_request_idx").on(t.requestId),
  index("ai_cost_events_created_idx").on(t.createdAt.desc()),
]);

export type AiCostEvent = typeof aiCostEvents.$inferSelect;
export type InsertAiCostEvent = typeof aiCostEvents.$inferInsert;

// =====================================================================
// tenant_errors — server-side feil tagget med tenant + request_id.
// Skrives av Express error-handler ved 5xx + uncaught exceptions.
// =====================================================================
export const tenantErrors = pgTable("tenant_errors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  organizationId: varchar("organization_id"),
  frontId: varchar("front_id"),
  requestId: varchar("request_id"),
  // HTTP-metadata.
  method: text("method"),
  path: text("path"),
  statusCode: integer("status_code"),
  // Error-payload.
  errorName: text("error_name"),
  errorMessage: text("error_message").notNull(),
  stackTrace: text("stack_trace"),
  // Source: "express" | "uncaught" | "unhandled-rejection" | "worker"
  source: text("source").notNull().default("express"),
  userAgent: text("user_agent"),
  ipAddress: text("ip_address"),
  // Acked: når en operatør har trykket "håndtert".
  acknowledgedAt: timestamp("acknowledged_at"),
  acknowledgedBy: varchar("acknowledged_by"),
  // Task #2758 — Stabil hash av (errorName + path + status + første
  // stack-frame). Brukes til å dedupe feil til grupper (Sentry-stil) og
  // til å oppdage NYE feil-grupper for varsel-utløsning.
  fingerprint: varchar("fingerprint"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("tenant_errors_tenant_created_idx").on(t.tenantId, t.createdAt.desc()),
  index("tenant_errors_unacked_idx").on(t.tenantId, t.acknowledgedAt),
  index("tenant_errors_status_idx").on(t.statusCode),
  index("tenant_errors_request_idx").on(t.requestId),
  index("tenant_errors_created_idx").on(t.createdAt.desc()),
  index("tenant_errors_fingerprint_idx").on(t.tenantId, t.fingerprint, t.createdAt.desc()),
]);

export type TenantError = typeof tenantErrors.$inferSelect;
export type InsertTenantError = typeof tenantErrors.$inferInsert;

// =====================================================================
// tenant_error_groups — Sentry-stil dedup per (tenant, fingerprint).
// Brukes til å vise grupperte feil i admin og til å trigge varsel KUN
// første gang vi ser en ny fingerprint i tenanten (eller etter at en
// tidligere "resolved" gruppe har vært stille en stund — i praksis
// håndteres det av at adminen kvitterer/resolver i UI-en).
// =====================================================================
export const tenantErrorGroups = pgTable("tenant_error_groups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  fingerprint: varchar("fingerprint").notNull(),
  // Eksempel-felter (siste sett) for å vise i grupper-lista.
  errorName: text("error_name"),
  errorMessage: text("error_message"),
  path: text("path"),
  statusCode: integer("status_code"),
  // Tellere.
  occurrences: integer("occurrences").notNull().default(1),
  firstSeenAt: timestamp("first_seen_at").defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  // "open" | "acknowledged" | "resolved"
  status: text("status").notNull().default("open"),
  // Bokført varsel-sendingstid — vi varsler kun én gang per ny gruppe.
  notifiedAt: timestamp("notified_at"),
  resolvedAt: timestamp("resolved_at"),
  resolvedBy: varchar("resolved_by"),
}, (t) => [
  uniqueIndex("tenant_error_groups_tenant_fp_uq").on(t.tenantId, t.fingerprint),
  index("tenant_error_groups_tenant_last_seen_idx").on(t.tenantId, t.lastSeenAt.desc()),
  index("tenant_error_groups_status_idx").on(t.tenantId, t.status, t.lastSeenAt.desc()),
]);

export type TenantErrorGroup = typeof tenantErrorGroups.$inferSelect;
export type InsertTenantErrorGroup = typeof tenantErrorGroups.$inferInsert;

// =====================================================================
// tenant_uptime_incidents — manuelt opprettede eller automatisk-detekterte
// hendelser som vises på public status-page.
// =====================================================================
export const tenantUptimeIncidents = pgTable("tenant_uptime_incidents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  // Komponent: "storefront" | "checkout" | "admin" | "ai" | "email" | "sms"
  component: text("component").notNull(),
  // "investigating" | "identified" | "monitoring" | "resolved"
  status: text("status").notNull().default("investigating"),
  // Severity: "minor" | "major" | "critical"
  severity: text("severity").notNull().default("minor"),
  title: text("title").notNull(),
  description: text("description"),
  // Tidslinje av oppdateringer.
  updates: jsonb("updates").default(sql`'[]'::jsonb`),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("tenant_uptime_incidents_tenant_idx").on(t.tenantId, t.startedAt.desc()),
  index("tenant_uptime_incidents_unresolved_idx").on(t.tenantId, t.resolvedAt),
]);

export type TenantUptimeIncident = typeof tenantUptimeIncidents.$inferSelect;
export type InsertTenantUptimeIncident = typeof tenantUptimeIncidents.$inferInsert;

// =====================================================================
// performance_budgets — per-front LCP/CLS-mål.
// =====================================================================
export const performanceBudgets = pgTable("performance_budgets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  frontId: varchar("front_id").notNull(),
  // Metric: "lcp" | "cls" | "fid" | "inp" | "ttfb"
  metric: text("metric").notNull(),
  // Mål-verdi. ms for LCP/FID/INP/TTFB; score (0..1) for CLS.
  budgetValue: doublePrecision("budget_value").notNull(),
  // Når andelen brudd > violationRate (0..1) over `windowHours`, skal
  // varsel utløses.
  violationRate: doublePrecision("violation_rate").notNull().default(0.1),
  windowHours: integer("window_hours").notNull().default(24),
  alertEnabled: boolean("alert_enabled").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("performance_budgets_front_metric_uq").on(t.frontId, t.metric),
  index("performance_budgets_tenant_idx").on(t.tenantId),
]);

export type PerformanceBudget = typeof performanceBudgets.$inferSelect;
export type InsertPerformanceBudget = typeof performanceBudgets.$inferInsert;

// =====================================================================
// performance_violations — hver gang storefronten rapporterer en metric
// som ligger over budsjett, skrives en rad her.
// =====================================================================
export const performanceViolations = pgTable("performance_violations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  frontId: varchar("front_id").notNull(),
  metric: text("metric").notNull(),
  observedValue: doublePrecision("observed_value").notNull(),
  budgetValue: doublePrecision("budget_value").notNull(),
  // URL og brukeragent for å kunne reproduserer.
  pageUrl: text("page_url"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("performance_violations_front_idx").on(t.frontId, t.createdAt.desc()),
  index("performance_violations_metric_idx").on(t.frontId, t.metric, t.createdAt.desc()),
  index("performance_violations_tenant_idx").on(t.tenantId, t.createdAt.desc()),
]);

export type PerformanceViolation = typeof performanceViolations.$inferSelect;
export type InsertPerformanceViolation = typeof performanceViolations.$inferInsert;

// Pris-tabell (USD per million tokens). Brukt av cost-tracker for å regne
// `cost_usd` på lagringstidspunkt slik at gamle rader ikke endrer kost
// hvis prisen senere oppdateres.
export const AI_MODEL_PRICING_PER_MTOK: Record<string, { input: number; output: number }> = {
  // Anthropic Claude (per prising 2025-Q2)
  "claude-sonnet-4-20250514": { input: 3.0, output: 15.0 },
  "claude-3-5-sonnet-20241022": { input: 3.0, output: 15.0 },
  "claude-3-5-sonnet-latest": { input: 3.0, output: 15.0 },
  "claude-3-opus-20240229": { input: 15.0, output: 75.0 },
  "claude-3-haiku-20240307": { input: 0.25, output: 1.25 },
  // OpenAI
  "gpt-4o": { input: 2.5, output: 10.0 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  "gpt-4-turbo": { input: 10.0, output: 30.0 },
  "gpt-4": { input: 30.0, output: 60.0 },
  "gpt-3.5-turbo": { input: 0.5, output: 1.5 },
  // Default-fallback som brukes hvis modellen ikke er kjent.
  "_default": { input: 3.0, output: 15.0 },
};

export function calcAiCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = AI_MODEL_PRICING_PER_MTOK[model] ?? AI_MODEL_PRICING_PER_MTOK._default;
  const inCost = (inputTokens / 1_000_000) * price.input;
  const outCost = (outputTokens / 1_000_000) * price.output;
  return inCost + outCost;
}

// AI-modul-konvensjon — brukes som default `module`-tag når caller ikke
// oppgir en. Frihet for ad-hoc verdier i tillegg.
export const AI_MODULES = [
  "orb",
  "article-gen",
  "image-ai",
  "fraud-scoring",
  "automation",
  "ads-creative",
  "campaign-pack",
  "support",
  "analytics",
  "other",
] as const;
export type AiModule = (typeof AI_MODULES)[number];

// Performance-metrikk-konvensjon.
// Task #2533 — `fcp` lagt til. Storefront-template rapporterer LCP/CLS/INP/FCP/TTFB
// via web-vitals-pakken; `fid` beholdes for bakoverkompatibilitet med eldre rapporter.
export const PERFORMANCE_METRICS = ["lcp", "cls", "fid", "inp", "fcp", "ttfb"] as const;
export type PerformanceMetric = (typeof PERFORMANCE_METRICS)[number];

// Default-budsjett (Web Vitals "good"-terskler).
export const PERFORMANCE_DEFAULTS: Record<PerformanceMetric, number> = {
  lcp: 2500,   // ms
  cls: 0.1,    // unitless
  fid: 100,    // ms
  inp: 200,    // ms
  fcp: 1800,   // ms
  ttfb: 800,   // ms
};
