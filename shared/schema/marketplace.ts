// Task #2492 — Marketplace / multi-vendor MVP-1.
//
// Lar tenanter onboarde tredjeparts-vendors, splitte payouts via Stripe
// Connect og samle varer fra flere vendors i én handlekurv. MVP-1 dekker:
//  - Vendor-onboarding (bedrift, KYC, Stripe Connect Express).
//  - Egen vendor-portal-bruker (vendor_users) med rolle og passord-hash.
//  - Kommisjons-regler per vendor og/eller per kategori (%).
//  - Per-line splitt på `order_items` (vendor_id + vendor_amount_ore +
//    platform_commission_ore) — beregnes ved checkout-snapshot.
//  - Ukentlige payouts: aggregat-rad i `vendor_payouts` + radlinjer i
//    `vendor_payout_lines` som peker på order_items.
//
// Pris-felter er ØRE (jf. replit.md gotcha). Multi-tenant: alle rader er
// scopet til `tenant_id`. Vendor-portal-sesjoner forblir i sin egen
// session-store (settes opp i routes-laget) — ingen kobling til
// admin-/customer-sesjon.

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  integer,
  timestamp,
  boolean,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// vendors — selger-bedrift som tenant onboarder.
// =====================================================================
export const VENDOR_STATUSES = ["pending", "kyc_review", "active", "suspended", "rejected"] as const;
export type VendorStatus = (typeof VENDOR_STATUSES)[number];

export const VENDOR_PAYOUT_SCHEDULES = ["weekly", "biweekly", "monthly", "manual"] as const;
export type VendorPayoutSchedule = (typeof VENDOR_PAYOUT_SCHEDULES)[number];

export const vendors = pgTable("vendors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  organizationId: varchar("organization_id"),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  orgNumber: text("org_number"),
  countryCode: text("country_code").notNull().default("NO"),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  // Bank — kun IBAN i MVP-1. BIC valgfritt.
  iban: text("iban"),
  bic: text("bic"),
  // Stripe Connect Express. `stripeAccountId` settes etter onboarding-redirect.
  stripeAccountId: text("stripe_account_id"),
  stripeChargesEnabled: boolean("stripe_charges_enabled").notNull().default(false),
  stripePayoutsEnabled: boolean("stripe_payouts_enabled").notNull().default(false),
  // Default kommisjon i basispunkter (10000 = 100,00 %). Per-produkt og
  // per-kategori-regler i `vendor_commission_rules` overstyrer.
  defaultCommissionBps: integer("default_commission_bps").notNull().default(1500),
  payoutSchedule: text("payout_schedule").notNull().default("weekly"),
  payoutCurrency: text("payout_currency").notNull().default("NOK"),
  status: text("status").notNull().default("pending"),
  rejectedReason: text("rejected_reason"),
  // Task #2873 — katalog-publisering: vendor selv kan presentere seg i
  // butikken. `kycCompletedAt` settes første gang alle påkrevde KYC-docs
  // er approved + Stripe payouts_enabled — brukes som blokk-gate i payout.
  description: text("description"),
  logoUrl: text("logo_url"),
  bannerUrl: text("banner_url"),
  shippingPolicy: text("shipping_policy"),
  returnPolicy: text("return_policy"),
  kycCompletedAt: timestamp("kyc_completed_at"),
  payoutHoldReason: text("payout_hold_reason"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("vendors_tenant_idx").on(t.tenantId),
  index("vendors_status_idx").on(t.status),
  uniqueIndex("vendors_tenant_slug_uq").on(t.tenantId, t.slug),
  uniqueIndex("vendors_tenant_orgnr_uq").on(t.tenantId, t.orgNumber),
]);

export const insertVendorSchema = createInsertSchema(vendors).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertVendor = z.infer<typeof insertVendorSchema>;
export type Vendor = typeof vendors.$inferSelect;

// =====================================================================
// vendor_users — innlogging i vendor-portalen. Egen bruker-tabell (ikke
// `users`) fordi vendor-portalen er isolert fra admin/customer.
// =====================================================================
export const VENDOR_USER_ROLES = ["owner", "manager", "staff"] as const;
export type VendorUserRole = (typeof VENDOR_USER_ROLES)[number];

export const vendorUsers = pgTable("vendor_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  vendorId: varchar("vendor_id").notNull().references(() => vendors.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  // bcrypt-hash. Sett via /api/vendor/auth/set-password etter invite-token.
  passwordHash: text("password_hash"),
  inviteToken: text("invite_token"),
  inviteExpiresAt: timestamp("invite_expires_at"),
  role: text("role").notNull().default("owner"),
  isActive: boolean("is_active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("vendor_users_vendor_idx").on(t.vendorId),
  uniqueIndex("vendor_users_vendor_email_uq").on(t.vendorId, t.email),
]);

export const insertVendorUserSchema = createInsertSchema(vendorUsers).omit({
  id: true, createdAt: true, updatedAt: true, passwordHash: true, inviteToken: true,
  inviteExpiresAt: true, lastLoginAt: true,
});
export type InsertVendorUser = z.infer<typeof insertVendorUserSchema>;
export type VendorUser = typeof vendorUsers.$inferSelect;

// =====================================================================
// vendor_kyc_docs — opplastede KYC-dokumenter (eier-bevis, ID, registrering).
// Selve fila lagres i object-storage (eller annen DAM); her holder vi
// referansen + state-maskin for godkjenning.
// =====================================================================
export const VENDOR_KYC_DOC_KINDS = ["company_registration", "owner_id", "bank_proof", "tax_certificate", "other"] as const;
export type VendorKycDocKind = (typeof VENDOR_KYC_DOC_KINDS)[number];

export const VENDOR_KYC_DOC_STATUSES = ["uploaded", "approved", "rejected"] as const;
export type VendorKycDocStatus = (typeof VENDOR_KYC_DOC_STATUSES)[number];

export const vendorKycDocs = pgTable("vendor_kyc_docs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  vendorId: varchar("vendor_id").notNull().references(() => vendors.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  fileName: text("file_name").notNull(),
  storageKey: text("storage_key").notNull(),
  contentType: text("content_type"),
  sizeBytes: integer("size_bytes"),
  status: text("status").notNull().default("uploaded"),
  reviewerNote: text("reviewer_note"),
  reviewedBy: varchar("reviewed_by"),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("vendor_kyc_docs_vendor_idx").on(t.vendorId),
  index("vendor_kyc_docs_status_idx").on(t.status),
]);

export const insertVendorKycDocSchema = createInsertSchema(vendorKycDocs).omit({
  id: true, createdAt: true, reviewedBy: true, reviewedAt: true, reviewerNote: true,
});
export type InsertVendorKycDoc = z.infer<typeof insertVendorKycDocSchema>;
export type VendorKycDoc = typeof vendorKycDocs.$inferSelect;

// =====================================================================
// vendor_commission_rules — kommisjon per vendor + valgfri kategori-scope.
// Bps = basispunkter (10000 = 100 %). Ved checkout-splitt velges mest
// spesifikk regel (kategori-match foran vendor-default).
// =====================================================================
export const vendorCommissionRules = pgTable("vendor_commission_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  vendorId: varchar("vendor_id").notNull().references(() => vendors.id, { onDelete: "cascade" }),
  // NULL = gjelder alle kategorier for denne vendoren.
  categorySlug: text("category_slug"),
  // Task #2873 — produkt-spesifikk regel; NULL = alle produkter.
  // Mest spesifikk vinner: product > category > vendor_default.
  productId: varchar("product_id"),
  commissionBps: integer("commission_bps").notNull(),
  // Minimums-plattform-kommisjon i øre (gulv pr. linje). 0 = ingen gulv.
  minAmountOre: integer("min_amount_ore").notNull().default(0),
  // Staffing: [{ thresholdOre: 0, bps: 1500 }, { thresholdOre: 1000000, bps: 1000 }]
  // — sortert; bps som matcher høyeste threshold<=lineTotal velges.
  tierRules: jsonb("tier_rules"),
  notes: text("notes"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("vendor_commission_rules_tenant_idx").on(t.tenantId),
  index("vendor_commission_rules_vendor_idx").on(t.vendorId),
  uniqueIndex("vendor_commission_rules_vendor_category_uq").on(t.vendorId, t.categorySlug),
  index("vendor_commission_rules_product_idx").on(t.productId),
]);

export const insertVendorCommissionRuleSchema = createInsertSchema(vendorCommissionRules).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertVendorCommissionRule = z.infer<typeof insertVendorCommissionRuleSchema>;
export type VendorCommissionRule = typeof vendorCommissionRules.$inferSelect;

// =====================================================================
// vendor_payouts — aggregat per vendor for én payout-runde.
// `grossOre` = sum av vendor-andel før plattform-kommisjon. `feeOre` =
// plattform-kommisjon. `netOre` = grossOre - feeOre - refunderte beløp.
// =====================================================================
export const VENDOR_PAYOUT_STATUSES = [
  "pending", "processing", "paid", "failed", "cancelled",
] as const;
export type VendorPayoutStatus = (typeof VENDOR_PAYOUT_STATUSES)[number];

export const vendorPayouts = pgTable("vendor_payouts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  vendorId: varchar("vendor_id").notNull().references(() => vendors.id, { onDelete: "cascade" }),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  currency: text("currency").notNull().default("NOK"),
  grossOre: integer("gross_ore").notNull().default(0),
  feeOre: integer("fee_ore").notNull().default(0),
  refundOre: integer("refund_ore").notNull().default(0),
  netOre: integer("net_ore").notNull().default(0),
  lineCount: integer("line_count").notNull().default(0),
  status: text("status").notNull().default("pending"),
  // Stripe Connect transfer/payout-ID etter trigger.
  stripeTransferId: text("stripe_transfer_id"),
  stripePayoutId: text("stripe_payout_id"),
  failureReason: text("failure_reason"),
  // Idempotency-key brukt mot Stripe — sikrer at scheduler-retry ikke
  // dobbel-utbetaler. Sett ved første transfer-forsøk.
  idempotencyKey: text("idempotency_key"),
  triggeredBy: varchar("triggered_by"),
  triggeredAt: timestamp("triggered_at"),
  paidAt: timestamp("paid_at"),
  reportPdfKey: text("report_pdf_key"),
  // Task #2873 — maskinlesbar CSV-rapport (regnskap-import). Lagret i
  // samme PRIVATE_OBJECT_DIR som PDF, signert URL via egen endpoint.
  reportCsvKey: text("report_csv_key"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("vendor_payouts_tenant_idx").on(t.tenantId),
  index("vendor_payouts_vendor_idx").on(t.vendorId),
  index("vendor_payouts_status_idx").on(t.status),
  uniqueIndex("vendor_payouts_vendor_period_uq").on(t.vendorId, t.periodStart, t.periodEnd),
]);

export const insertVendorPayoutSchema = createInsertSchema(vendorPayouts).omit({
  id: true, createdAt: true, updatedAt: true, stripeTransferId: true, stripePayoutId: true,
  failureReason: true, idempotencyKey: true, triggeredAt: true, paidAt: true, reportPdfKey: true,
});
export type InsertVendorPayout = z.infer<typeof insertVendorPayoutSchema>;
export type VendorPayout = typeof vendorPayouts.$inferSelect;

// =====================================================================
// vendor_payout_lines — sporbarhet fra payout-aggregat til hver
// order_item som inngikk. Lar vendor-rapporten liste hver linje + lar
// oss reversere ved refund.
// =====================================================================
export const vendorPayoutLines = pgTable("vendor_payout_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  payoutId: varchar("payout_id").notNull().references(() => vendorPayouts.id, { onDelete: "cascade" }),
  orderItemId: varchar("order_item_id").notNull(),
  orderId: varchar("order_id").notNull(),
  vendorAmountOre: integer("vendor_amount_ore").notNull(),
  platformCommissionOre: integer("platform_commission_ore").notNull(),
  productName: text("product_name").notNull(),
  quantity: integer("quantity").notNull().default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("vendor_payout_lines_payout_idx").on(t.payoutId),
  index("vendor_payout_lines_order_idx").on(t.orderId),
  uniqueIndex("vendor_payout_lines_item_uq").on(t.orderItemId),
]);

export const insertVendorPayoutLineSchema = createInsertSchema(vendorPayoutLines).omit({
  id: true, createdAt: true,
});
export type InsertVendorPayoutLine = z.infer<typeof insertVendorPayoutLineSchema>;
export type VendorPayoutLine = typeof vendorPayoutLines.$inferSelect;

// =====================================================================
// vendor_fulfillment_orders — Task #2763 (Modul M full leveranse).
// Når en ordre har varer fra flere vendors lager vi én fulfillment-ordre
// pr. vendor slik at hver vendor kan pakke og sende uavhengig. En ordre
// med kun én vendor får én fulfillment-rad; en ordre med tre vendors får
// tre rader som peker tilbake på samme parent_order_id. Linjene
// (vendor_fulfillment_items) speiler order_items 1-til-1 men tilhører
// vendor-fulfillment-orden, slik at vendor-portalen kan vise "mine ordrer
// å pakke" uten å lekke andre vendors linjer fra samme felles handlekurv.
// =====================================================================
export const VENDOR_FULFILLMENT_STATUSES = [
  "pending", "picking", "shipped", "delivered", "cancelled",
] as const;
export type VendorFulfillmentStatus = (typeof VENDOR_FULFILLMENT_STATUSES)[number];

export const vendorFulfillmentOrders = pgTable("vendor_fulfillment_orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  vendorId: varchar("vendor_id").notNull().references(() => vendors.id, { onDelete: "cascade" }),
  parentOrderId: varchar("parent_order_id").notNull(),
  status: text("status").notNull().default("pending"),
  lineCount: integer("line_count").notNull().default(0),
  vendorTotalOre: integer("vendor_total_ore").notNull().default(0),
  platformCommissionOre: integer("platform_commission_ore").notNull().default(0),
  carrier: text("carrier"),
  trackingNumber: text("tracking_number"),
  shippedAt: timestamp("shipped_at"),
  deliveredAt: timestamp("delivered_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("vendor_fulfillment_orders_tenant_idx").on(t.tenantId),
  index("vendor_fulfillment_orders_vendor_idx").on(t.vendorId),
  index("vendor_fulfillment_orders_parent_idx").on(t.parentOrderId),
  index("vendor_fulfillment_orders_status_idx").on(t.status),
  uniqueIndex("vendor_fulfillment_orders_vendor_order_uq").on(t.vendorId, t.parentOrderId),
]);

export const insertVendorFulfillmentOrderSchema = createInsertSchema(vendorFulfillmentOrders).omit({
  id: true, createdAt: true, updatedAt: true, shippedAt: true, deliveredAt: true,
});
export type InsertVendorFulfillmentOrder = z.infer<typeof insertVendorFulfillmentOrderSchema>;
export type VendorFulfillmentOrder = typeof vendorFulfillmentOrders.$inferSelect;

export const vendorFulfillmentItems = pgTable("vendor_fulfillment_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  fulfillmentOrderId: varchar("fulfillment_order_id").notNull().references(() => vendorFulfillmentOrders.id, { onDelete: "cascade" }),
  orderItemId: varchar("order_item_id").notNull(),
  productName: text("product_name").notNull(),
  sku: text("sku"),
  quantity: integer("quantity").notNull().default(1),
  vendorAmountOre: integer("vendor_amount_ore").notNull().default(0),
  platformCommissionOre: integer("platform_commission_ore").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("vendor_fulfillment_items_order_idx").on(t.fulfillmentOrderId),
  uniqueIndex("vendor_fulfillment_items_orderitem_uq").on(t.orderItemId),
]);

export type VendorFulfillmentItem = typeof vendorFulfillmentItems.$inferSelect;

// =====================================================================
// Task #2873 — marketplace_payout_audit_log: revisjons-spor for alle
// payout-livshendelser (aggregert, trigget, transferert, blokkert,
// rapport-generert). Brukes både for Modul M (vendor) og Modul N (app
// developer) — diskriminert via `subjectKind`.
// =====================================================================
export const PAYOUT_AUDIT_SUBJECT_KINDS = ["vendor", "app_developer"] as const;
export type PayoutAuditSubjectKind = (typeof PAYOUT_AUDIT_SUBJECT_KINDS)[number];

export const PAYOUT_AUDIT_ACTIONS = [
  "aggregated", "triggered", "transferred", "blocked_kyc",
  "blocked_missing_account", "failed", "report_generated",
  "manual_override", "status_changed",
] as const;
export type PayoutAuditAction = (typeof PAYOUT_AUDIT_ACTIONS)[number];

export const marketplacePayoutAuditLog = pgTable("marketplace_payout_audit_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  subjectKind: text("subject_kind").notNull(),
  subjectId: varchar("subject_id").notNull(),
  payoutId: varchar("payout_id"),
  action: text("action").notNull(),
  actorId: varchar("actor_id"),
  amountOre: integer("amount_ore"),
  currency: text("currency"),
  reason: text("reason"),
  details: jsonb("details"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("marketplace_payout_audit_tenant_idx").on(t.tenantId),
  index("marketplace_payout_audit_subject_idx").on(t.subjectKind, t.subjectId),
  index("marketplace_payout_audit_payout_idx").on(t.payoutId),
]);

export type MarketplacePayoutAudit = typeof marketplacePayoutAuditLog.$inferSelect;
