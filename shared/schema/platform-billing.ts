// Task #2248 — Plattform-fakturering for MatrixCore (vi → kunde-firmaet
// som eier admin-kontoen). Dette er nivået over `tenant-billing.ts`-tabellene
// (som handler om per-front kvoter): her samler vi månedens forbruk per
// admin-tenant til EN faktura per (tenant, periode).

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, bigint, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const PLATFORM_BILLING_DEFAULT_TENANT = "default";

// ========== platform_invoices ==========
export const platformInvoices = pgTable("platform_invoices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: text("tenant_id").notNull().default(PLATFORM_BILLING_DEFAULT_TENANT),
  invoiceNumber: text("invoice_number").notNull().unique(),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  subtotalOre: bigint("subtotal_ore", { mode: "number" }).notNull().default(0),
  vatOre: bigint("vat_ore", { mode: "number" }).notNull().default(0),
  totalOre: bigint("total_ore", { mode: "number" }).notNull().default(0),
  currency: text("currency").notNull().default("NOK"),
  status: text("status").notNull().default("issued"),
  kid: text("kid"),
  dueAt: timestamp("due_at"),
  paidAt: timestamp("paid_at"),
  paidReference: text("paid_reference"),
  notifiedAt: timestamp("notified_at"),
  meta: jsonb("meta").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("platform_invoices_tenant_period_uq").on(table.tenantId, table.periodStart, table.periodEnd),
  index("platform_invoices_status_idx").on(table.status),
  index("platform_invoices_tenant_idx").on(table.tenantId),
]);

export type PlatformInvoice = typeof platformInvoices.$inferSelect;
export const insertPlatformInvoiceSchema = createInsertSchema(platformInvoices).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertPlatformInvoice = z.infer<typeof insertPlatformInvoiceSchema>;

// ========== platform_invoice_lines ==========
export const platformInvoiceLines = pgTable("platform_invoice_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceId: varchar("invoice_id").notNull(),
  kind: text("kind").notNull(),
  description: text("description").notNull(),
  metric: text("metric"),
  quantity: integer("quantity").notNull().default(1),
  unitPriceOre: bigint("unit_price_ore", { mode: "number" }).notNull().default(0),
  amountOre: bigint("amount_ore", { mode: "number" }).notNull().default(0),
  vatRate: integer("vat_rate").notNull().default(25),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("platform_invoice_lines_invoice_idx").on(table.invoiceId),
]);

export type PlatformInvoiceLine = typeof platformInvoiceLines.$inferSelect;
export const insertPlatformInvoiceLineSchema = createInsertSchema(platformInvoiceLines).omit({
  id: true, createdAt: true,
});
export type InsertPlatformInvoiceLine = z.infer<typeof insertPlatformInvoiceLineSchema>;

// ========== platform_usage_periods ==========
export const platformUsagePeriods = pgTable("platform_usage_periods", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: text("tenant_id").notNull().default(PLATFORM_BILLING_DEFAULT_TENANT),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  invoiceId: varchar("invoice_id"),
  aiGenerations: integer("ai_generations").notNull().default(0),
  apiCalls: bigint("api_calls", { mode: "number" }).notNull().default(0),
  emailsSent: integer("emails_sent").notNull().default(0),
  smsSent: integer("sms_sent").notNull().default(0),
  storageBytes: bigint("storage_bytes", { mode: "number" }).notNull().default(0),
  activeUsers: integer("active_users").notNull().default(0),
  measuredAt: timestamp("measured_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("platform_usage_periods_tenant_uq").on(table.tenantId, table.periodStart, table.periodEnd),
]);

export type PlatformUsagePeriod = typeof platformUsagePeriods.$inferSelect;

// ========== platform_invoice_events ==========
// Audit-spor for hver faktura (created/issued/paid/notified/voided).
export const platformInvoiceEvents = pgTable("platform_invoice_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceId: varchar("invoice_id").notNull(),
  kind: text("kind").notNull(),
  message: text("message"),
  meta: jsonb("meta").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("platform_invoice_events_invoice_idx").on(table.invoiceId),
]);

export type PlatformInvoiceEvent = typeof platformInvoiceEvents.$inferSelect;

export const PLATFORM_INVOICE_STATUSES = ["draft", "issued", "paid", "overdue", "void"] as const;
export type PlatformInvoiceStatus = typeof PLATFORM_INVOICE_STATUSES[number];
