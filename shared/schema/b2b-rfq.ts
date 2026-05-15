// Task #2441 (Kategori D) — RFQ-tabeller for B2B.
//
// rfq_requests + rfq_lines er en ny ressurs som skiller seg fra b2b_quotes:
// RFQ er kundens etterspørsel ("be om pris"), b2b_quotes er admins svar
// (tilbud). En RFQ kan konverteres til ett eller flere quotes.
//
// Audit: rfq_audit logger endringer på pris/godkjenning for sporbarhet.
//
// Pris-felter er ØRE (jf. gotcha i replit.md).

import { sql } from "drizzle-orm";
import {
  pgTable, text, varchar, integer, timestamp, jsonb, index, uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const RFQ_STATUSES = ["new", "in_review", "quoted", "won", "lost", "expired"] as const;
export type RfqStatus = (typeof RFQ_STATUSES)[number];

export const rfqRequests = pgTable("rfq_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  rfqNumber: text("rfq_number").notNull(),
  businessAccountId: varchar("business_account_id"),
  customerId: varchar("customer_id"),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  currency: text("currency").notNull().default("NOK"),
  message: text("message"),
  status: text("status").notNull().default("new"),
  assignedToUserId: varchar("assigned_to_user_id"),
  quoteId: varchar("quote_id"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("rfq_requests_tenant_number_uq").on(t.tenantId, t.rfqNumber),
  index("rfq_requests_tenant_idx").on(t.tenantId),
  index("rfq_requests_status_idx").on(t.status),
  index("rfq_requests_account_idx").on(t.businessAccountId),
]);

export const insertRfqRequestSchema = createInsertSchema(rfqRequests).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertRfqRequest = z.infer<typeof insertRfqRequestSchema>;
export type RfqRequest = typeof rfqRequests.$inferSelect;

export const rfqLines = pgTable("rfq_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  rfqId: varchar("rfq_id").notNull().references(() => rfqRequests.id, { onDelete: "cascade" }),
  productId: varchar("product_id"),
  variantId: varchar("variant_id"),
  description: text("description").notNull(),
  sku: text("sku"),
  quantity: integer("quantity").notNull().default(1),
  // Optional: kundens budsjett-mål (øre per stk).
  targetUnitPriceOre: integer("target_unit_price_ore"),
  notes: text("notes"),
  position: integer("position").notNull().default(0),
}, (t) => [
  index("rfq_lines_rfq_idx").on(t.rfqId),
]);

export const insertRfqLineSchema = createInsertSchema(rfqLines).omit({ id: true });
export type InsertRfqLine = z.infer<typeof insertRfqLineSchema>;
export type RfqLine = typeof rfqLines.$inferSelect;

// Audit-logg for RFQ + quote endringer (pris-overstyring, godkjenning).
export const RFQ_AUDIT_ACTIONS = [
  "rfq.created", "rfq.assigned", "rfq.status_changed",
  "quote.created", "quote.line_price_overridden", "quote.sent",
  "quote.accepted", "quote.rejected", "quote.converted_to_order",
  "approval.requested", "approval.approved", "approval.rejected",
  "credit.gate_triggered",
  "rfq.unified_price_list_created",
] as const;
export type RfqAuditAction = (typeof RFQ_AUDIT_ACTIONS)[number];

export const rfqAudit = pgTable("rfq_audit", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  rfqId: varchar("rfq_id"),
  quoteId: varchar("quote_id"),
  approvalId: varchar("approval_id"),
  action: text("action").notNull(),
  actorUserId: varchar("actor_user_id"),
  actorCustomerId: varchar("actor_customer_id"),
  details: jsonb("details").notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("rfq_audit_tenant_idx").on(t.tenantId),
  index("rfq_audit_rfq_idx").on(t.rfqId),
  index("rfq_audit_quote_idx").on(t.quoteId),
  index("rfq_audit_created_idx").on(t.createdAt),
]);

export const insertRfqAuditSchema = createInsertSchema(rfqAudit).omit({
  id: true, createdAt: true,
});
export type InsertRfqAudit = z.infer<typeof insertRfqAuditSchema>;
export type RfqAuditRow = typeof rfqAudit.$inferSelect;
