// Task #2755 — Modul J: Compliance + tilgjengelighet.
//
// Tre tabeller:
//   1. `wcag_scan_runs` — nattlig WCAG 2.2 (axe-core) skann per front.
//   2. `dpa_templates`  — Data Processing Agreement-maler per integrasjon
//                          (Stripe, Resend, Twilio, ...).
//   3. `dpa_acceptances` — signaturer pr. (tenant, template_version).
//
// `tenants.data_residency_region` ligger i `multi-tenant.ts` (kolonnen er
// lagt til der), og brukes av residency-helperen for å tvinge object-
// storage og replica-valg pr. tenant.

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  jsonb,
  boolean,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// wcag_scan_runs — én rad per nattlig skann av en front.
// `findings` er axe-core sin JSON-rapport (kun violations + summary).
// =====================================================================
export const wcagScanRuns = pgTable("wcag_scan_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  tenantId: varchar("tenant_id"),
  url: text("url").notNull(),
  // 'queued' | 'running' | 'completed' | 'failed'
  status: text("status").notNull().default("queued"),
  // WCAG 2.2 A / AA / AAA — vi defaulter til AA.
  conformanceLevel: text("conformance_level").notNull().default("AA"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
  violationCount: integer("violation_count").notNull().default(0),
  criticalCount: integer("critical_count").notNull().default(0),
  seriousCount: integer("serious_count").notNull().default(0),
  moderateCount: integer("moderate_count").notNull().default(0),
  minorCount: integer("minor_count").notNull().default(0),
  // Score 0-100. 100 = ingen violations.
  score: integer("score").notNull().default(0),
  // Axe-core violations-array, kappet til 50 for å unngå oppblåste rader.
  findings: jsonb("findings").notNull().default(sql`'[]'::jsonb`),
  errorMessage: text("error_message"),
  triggeredBy: text("triggered_by").notNull().default("scheduler"),
  // Task #2781 — Settes når et nedslag-varsel er sendt på e-post til
  // front-eier. Brukes til throttling (maks én e-post pr. front pr. uke).
  alertEmailSentAt: timestamp("alert_email_sent_at"),
}, (t) => [
  index("wcag_scan_runs_front_idx").on(t.frontId),
  index("wcag_scan_runs_tenant_idx").on(t.tenantId),
  index("wcag_scan_runs_started_idx").on(t.startedAt),
  index("wcag_scan_runs_alert_email_idx").on(t.frontId, t.alertEmailSentAt),
]);

export const insertWcagScanRunSchema = createInsertSchema(wcagScanRuns).omit({
  id: true, startedAt: true,
});
export type InsertWcagScanRun = z.infer<typeof insertWcagScanRunSchema>;
export type WcagScanRun = typeof wcagScanRuns.$inferSelect;

// =====================================================================
// dpa_templates — en versjonert DPA-mal per integrasjons-leverandør.
// `provider` matcher connector-kind/provider-strengen som brukes i
// `connectors_installed` (eks: "stripe", "resend", "twilio").
// =====================================================================
export const dpaTemplates = pgTable("dpa_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  provider: text("provider").notNull(),
  title: text("title").notNull(),
  version: integer("version").notNull().default(1),
  bodyMd: text("body_md").notNull(),
  // Kort sub-prosessor-liste (navn + land + formål) som vises i UI.
  subprocessors: jsonb("subprocessors").notNull().default(sql`'[]'::jsonb`),
  // 'EU' | 'US' | 'global'
  dataRegion: text("data_region").notNull().default("EU"),
  effectiveAt: timestamp("effective_at").defaultNow().notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("dpa_templates_provider_version_uq").on(t.provider, t.version),
  index("dpa_templates_provider_idx").on(t.provider),
  index("dpa_templates_active_idx").on(t.isActive),
]);

export const insertDpaTemplateSchema = createInsertSchema(dpaTemplates).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertDpaTemplate = z.infer<typeof insertDpaTemplateSchema>;
export type DpaTemplate = typeof dpaTemplates.$inferSelect;

// =====================================================================
// dpa_acceptances — én signatur pr. (tenant, template_id). Uten en
// acceptance kan ikke connector for provider aktiveres for tenanten.
// Snapshot av tittel/versjon så historikken overlever sletting av mal.
// =====================================================================
export const dpaAcceptances = pgTable("dpa_acceptances", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  templateId: varchar("template_id").notNull(),
  provider: text("provider").notNull(),
  templateVersion: integer("template_version").notNull(),
  templateTitle: text("template_title").notNull(),
  // Hvem som signerte — fullt navn + e-post + rolle, snapshottet.
  acceptedByUserId: varchar("accepted_by_user_id"),
  acceptedByName: text("accepted_by_name"),
  acceptedByEmail: text("accepted_by_email"),
  acceptedByRole: text("accepted_by_role"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  acceptedAt: timestamp("accepted_at").defaultNow().notNull(),
  // Hvis tenant senere reviderer en ny versjon, settes denne med
  // signature-id'en til nyere rad så vi har en lenket historikk.
  supersededBy: varchar("superseded_by"),
}, (t) => [
  uniqueIndex("dpa_acceptances_tenant_template_uq").on(t.tenantId, t.templateId),
  index("dpa_acceptances_tenant_idx").on(t.tenantId),
  index("dpa_acceptances_provider_idx").on(t.provider),
]);

export const insertDpaAcceptanceSchema = createInsertSchema(dpaAcceptances).omit({
  id: true, acceptedAt: true,
});
export type InsertDpaAcceptance = z.infer<typeof insertDpaAcceptanceSchema>;
export type DpaAcceptance = typeof dpaAcceptances.$inferSelect;
