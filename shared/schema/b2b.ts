// Task #2297 — B2B-funksjonalitet.
//
// Hierarki: business_account → business_users (innkjøpere med roller).
// Pris-listener (price_lists + items) tildeles kunder/segmenter via
// customer_price_list_assignments. Kjøps-godkjenninger blokker ordre over
// terskel. Tilbud (quotes) konverteres til ordre. Kreditt-sjekk lagres
// pr kunde. Kontrakts-priser sporer årlig volum.
//
// Pris-felter er ØRE (jf. gotcha i replit.md). _ore-suffiks brukes
// konsekvent for tydelighet.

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
// business_accounts — bedrift med flere innkjøpere.
// =====================================================================
export const BUSINESS_ACCOUNT_STATUSES = ["active", "suspended", "pending"] as const;
export type BusinessAccountStatus = (typeof BUSINESS_ACCOUNT_STATUSES)[number];

export const PAYMENT_TERMS_DAYS = [0, 14, 30, 60, 90] as const;

export const businessAccounts = pgTable("business_accounts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  organizationId: varchar("organization_id"),
  name: text("name").notNull(),
  orgNumber: text("org_number"),
  countryCode: text("country_code").default("NO"),
  billingEmail: text("billing_email"),
  billingAddress: jsonb("billing_address").default(sql`'{}'::jsonb`),
  // Kreditt
  creditLimitOre: integer("credit_limit_ore").notNull().default(0),
  creditCurrency: text("credit_currency").notNull().default("NOK"),
  paymentTermsDays: integer("payment_terms_days").notNull().default(14),
  // Krever admin-godkjenning ved beløp >= terskel (0 = av).
  approvalThresholdOre: integer("approval_threshold_ore").notNull().default(0),
  status: text("status").notNull().default("active"),
  notes: text("notes"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("business_accounts_tenant_idx").on(t.tenantId),
  index("business_accounts_org_idx").on(t.organizationId),
  index("business_accounts_status_idx").on(t.status),
  uniqueIndex("business_accounts_tenant_orgnr_uq").on(t.tenantId, t.orgNumber),
]);

export const insertBusinessAccountSchema = createInsertSchema(businessAccounts).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertBusinessAccount = z.infer<typeof insertBusinessAccountSchema>;
export type BusinessAccount = typeof businessAccounts.$inferSelect;

// =====================================================================
// business_users — knytter en kunde (customers.id) til en bedriftskonto
// med en rolle. En kunde kan tilhøre flere bedrifter (rare, men gyldig).
// =====================================================================
export const BUSINESS_USER_ROLES = ["admin", "purchaser", "viewer"] as const;
export type BusinessUserRole = (typeof BUSINESS_USER_ROLES)[number];

export const businessUsers = pgTable("business_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  businessAccountId: varchar("business_account_id").notNull().references(() => businessAccounts.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id").notNull(),
  role: text("role").notNull().default("purchaser"),
  // Personlig godkjennings-fullmakt: 0 = ingen, ellers = maks-beløp i øre
  // som denne brukeren selv kan bestille uten admin-godkjenning.
  canApproveAboveOre: integer("can_approve_above_ore").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  invitedAt: timestamp("invited_at"),
  acceptedAt: timestamp("accepted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("business_users_account_customer_uq").on(t.businessAccountId, t.customerId),
  index("business_users_customer_idx").on(t.customerId),
  index("business_users_role_idx").on(t.role),
]);

export const insertBusinessUserSchema = createInsertSchema(businessUsers).omit({
  id: true, createdAt: true,
});
export type InsertBusinessUser = z.infer<typeof insertBusinessUserSchema>;
export type BusinessUser = typeof businessUsers.$inferSelect;

// =====================================================================
// purchase_approvals — pending-kø for innkjøp som krever admin-godkjenning.
// =====================================================================
export const PURCHASE_APPROVAL_STATUSES = ["pending", "approved", "rejected", "expired"] as const;
export type PurchaseApprovalStatus = (typeof PURCHASE_APPROVAL_STATUSES)[number];

export const purchaseApprovals = pgTable("purchase_approvals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  businessAccountId: varchar("business_account_id").notNull().references(() => businessAccounts.id, { onDelete: "cascade" }),
  // Frem til ordren faktisk opprettes ligger payload her som jsonb
  // (kurv-snapshot, leverings-adresse, PO-ref). Ved approval persisteres
  // ordren og order_id settes.
  orderId: varchar("order_id"),
  cartSnapshot: jsonb("cart_snapshot").default(sql`'{}'::jsonb`),
  amountOre: integer("amount_ore").notNull(),
  currency: text("currency").notNull().default("NOK"),
  purchaseOrderRef: text("purchase_order_ref"),
  requestedByCustomerId: varchar("requested_by_customer_id").notNull(),
  decidedByCustomerId: varchar("decided_by_customer_id"),
  status: text("status").notNull().default("pending"),
  comment: text("comment"),
  requestedAt: timestamp("requested_at").defaultNow().notNull(),
  decidedAt: timestamp("decided_at"),
  expiresAt: timestamp("expires_at"),
}, (t) => [
  index("purchase_approvals_account_idx").on(t.businessAccountId),
  index("purchase_approvals_status_idx").on(t.status),
  index("purchase_approvals_requested_idx").on(t.requestedAt),
]);

export const insertPurchaseApprovalSchema = createInsertSchema(purchaseApprovals).omit({
  id: true, requestedAt: true, decidedAt: true,
});
export type InsertPurchaseApproval = z.infer<typeof insertPurchaseApprovalSchema>;
export type PurchaseApproval = typeof purchaseApprovals.$inferSelect;

// =====================================================================
// price_lists — pris-ark per (valuta, tenant, periode).
// =====================================================================
export const b2bPriceLists = pgTable("b2b_price_lists", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  currency: text("currency").notNull().default("NOK"),
  // Lavere = vinner ved konflikt (1 = topp-prioritet).
  priority: integer("priority").notNull().default(100),
  validFrom: timestamp("valid_from"),
  validTo: timestamp("valid_to"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("b2b_price_lists_tenant_idx").on(t.tenantId),
  index("b2b_price_lists_active_idx").on(t.isActive),
  index("b2b_price_lists_currency_idx").on(t.currency),
]);

export const insertB2bPriceListSchema = createInsertSchema(b2bPriceLists).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertB2bPriceList = z.infer<typeof insertB2bPriceListSchema>;
export type B2bPriceList = typeof b2bPriceLists.$inferSelect;

// =====================================================================
// price_list_items — linjer i et pris-ark, med volum-trapper.
// (priceListId, productId, variantId, minQuantity) er logisk unik —
// flere rader for samme produkt med ulike minQuantity = volum-trapp.
// =====================================================================
export const b2bPriceListItems = pgTable("b2b_price_list_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  priceListId: varchar("price_list_id").notNull().references(() => b2bPriceLists.id, { onDelete: "cascade" }),
  productId: varchar("product_id").notNull(),
  variantId: varchar("variant_id"),
  minQuantity: integer("min_quantity").notNull().default(1),
  priceOre: integer("price_ore").notNull(),
}, (t) => [
  index("b2b_price_list_items_list_idx").on(t.priceListId),
  index("b2b_price_list_items_product_idx").on(t.productId),
  uniqueIndex("b2b_price_list_items_uq").on(t.priceListId, t.productId, t.variantId, t.minQuantity),
]);

export const insertB2bPriceListItemSchema = createInsertSchema(b2bPriceListItems).omit({
  id: true,
});
export type InsertB2bPriceListItem = z.infer<typeof insertB2bPriceListItemSchema>;
export type B2bPriceListItem = typeof b2bPriceListItems.$inferSelect;

// =====================================================================
// customer_price_list_assignments — knytter pris-ark til kunde eller
// bedriftskonto. Én av (customerId, businessAccountId) skal være satt.
// =====================================================================
export const customerPriceListAssignments = pgTable("b2b_customer_price_list_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  priceListId: varchar("price_list_id").notNull().references(() => b2bPriceLists.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id"),
  businessAccountId: varchar("business_account_id"),
  segmentKey: text("segment_key"),
  priority: integer("priority").notNull().default(100),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("b2b_cpla_list_idx").on(t.priceListId),
  index("b2b_cpla_customer_idx").on(t.customerId),
  index("b2b_cpla_account_idx").on(t.businessAccountId),
  index("b2b_cpla_segment_idx").on(t.segmentKey),
]);

export const insertCustomerPriceListAssignmentSchema = createInsertSchema(customerPriceListAssignments).omit({
  id: true, createdAt: true,
});
export type InsertCustomerPriceListAssignment = z.infer<typeof insertCustomerPriceListAssignmentSchema>;
export type CustomerPriceListAssignment = typeof customerPriceListAssignments.$inferSelect;

// =====================================================================
// quotes — RFQ → tilbud → ordre.
// =====================================================================
export const B2B_QUOTE_STATUSES = ["draft", "sent", "viewed", "accepted", "rejected", "expired", "converted"] as const;
export type B2bQuoteStatus = (typeof B2B_QUOTE_STATUSES)[number];

export const b2bQuotes = pgTable("b2b_quotes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  quoteNumber: text("quote_number").notNull(),
  businessAccountId: varchar("business_account_id"),
  customerId: varchar("customer_id"),
  status: text("status").notNull().default("draft"),
  currency: text("currency").notNull().default("NOK"),
  subtotalOre: integer("subtotal_ore").notNull().default(0),
  vatOre: integer("vat_ore").notNull().default(0),
  discountOre: integer("discount_ore").notNull().default(0),
  totalOre: integer("total_ore").notNull().default(0),
  validUntil: timestamp("valid_until"),
  notesInternal: text("notes_internal"),
  notesCustomer: text("notes_customer"),
  pdfUrl: text("pdf_url"),
  publicToken: text("public_token"),
  sentAt: timestamp("sent_at"),
  viewedAt: timestamp("viewed_at"),
  acceptedAt: timestamp("accepted_at"),
  rejectedAt: timestamp("rejected_at"),
  convertedOrderId: varchar("converted_order_id"),
  createdByUserId: varchar("created_by_user_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("b2b_quotes_tenant_number_uq").on(t.tenantId, t.quoteNumber),
  index("b2b_quotes_account_idx").on(t.businessAccountId),
  index("b2b_quotes_customer_idx").on(t.customerId),
  index("b2b_quotes_status_idx").on(t.status),
  uniqueIndex("b2b_quotes_public_token_uq").on(t.publicToken),
]);

export const insertB2bQuoteSchema = createInsertSchema(b2bQuotes).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertB2bQuote = z.infer<typeof insertB2bQuoteSchema>;
export type B2bQuote = typeof b2bQuotes.$inferSelect;

// =====================================================================
// quote_lines — linjer i et tilbud.
// =====================================================================
export const b2bQuoteLines = pgTable("b2b_quote_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  quoteId: varchar("quote_id").notNull().references(() => b2bQuotes.id, { onDelete: "cascade" }),
  productId: varchar("product_id"),
  variantId: varchar("variant_id"),
  // Snapshot av navn/SKU så tilbudet er stabilt selv om produktet endres.
  description: text("description").notNull(),
  sku: text("sku"),
  quantity: integer("quantity").notNull().default(1),
  unitPriceOre: integer("unit_price_ore").notNull(),
  discountOre: integer("discount_ore").notNull().default(0),
  vatRate: integer("vat_rate").notNull().default(25),
  position: integer("position").notNull().default(0),
}, (t) => [
  index("b2b_quote_lines_quote_idx").on(t.quoteId),
]);

export const insertB2bQuoteLineSchema = createInsertSchema(b2bQuoteLines).omit({
  id: true,
});
export type InsertB2bQuoteLine = z.infer<typeof insertB2bQuoteLineSchema>;
export type B2bQuoteLine = typeof b2bQuoteLines.$inferSelect;

// =====================================================================
// credit_checks — historikk + cache av kreditt-sjekker (Task #2377).
// `expiresAt` brukes som cache-ttl: når en ny check forespørres og siste
// rad ikke er utløpt, gjenbruker `runCreditCheck` resultatet i stedet
// for å hamre provider-API-et. `tenantId` lagres for audit/scope.
// `paymentHistory` er normalisert payment-historikk fra provider
// (on_time/late/default-tellinger m.m.) — `riskBand` er hvit/gul/rød.
// =====================================================================
export const CREDIT_CHECK_PROVIDERS = ["bisnode", "experian", "lindorff", "manual", "stub"] as const;
export type CreditCheckProvider = (typeof CREDIT_CHECK_PROVIDERS)[number];

export const CREDIT_RISK_BANDS = ["white", "yellow", "red", "unknown"] as const;
export type CreditRiskBand = (typeof CREDIT_RISK_BANDS)[number];

export const creditChecks = pgTable("credit_checks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  businessAccountId: varchar("business_account_id").references(() => businessAccounts.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id"),
  provider: text("provider").notNull().default("stub"),
  // 0–100, høyere = bedre kreditt.
  score: integer("score"),
  recommendedLimitOre: integer("recommended_limit_ore"),
  riskBand: text("risk_band"),
  paymentHistory: jsonb("payment_history").default(sql`'{}'::jsonb`),
  rawResponse: jsonb("raw_response").default(sql`'{}'::jsonb`),
  status: text("status").notNull().default("ok"),
  errorMessage: text("error_message"),
  requestedByUserId: varchar("requested_by_user_id"),
  checkedAt: timestamp("checked_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at"),
}, (t) => [
  index("credit_checks_account_idx").on(t.businessAccountId),
  index("credit_checks_customer_idx").on(t.customerId),
  index("credit_checks_checked_idx").on(t.checkedAt),
  index("credit_checks_tenant_idx").on(t.tenantId),
  index("credit_checks_expires_idx").on(t.expiresAt),
]);

export const insertCreditCheckSchema = createInsertSchema(creditChecks).omit({
  id: true, checkedAt: true,
});
export type InsertCreditCheck = z.infer<typeof insertCreditCheckSchema>;
export type CreditCheck = typeof creditChecks.$inferSelect;

// =====================================================================
// b2b_credit_provider_config — pr. tenant pluggbar provider-config.
// `credentialsSecretRef` peker (uten å lagre selve nøkkelen) på en
// sentralisert nøkkel — i praksis en env-var-prefix (f.eks. `BISNODE`).
// `settings` kan inneholde sandbox-flagg, market-kode etc. som ikke er
// hemmelig.
// =====================================================================
export const b2bCreditProviderConfig = pgTable("b2b_credit_provider_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  provider: text("provider").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  // Pekere — ikke selve hemmelighetene. Tjenesten leser env-vars som
  // `${credentialsSecretRef}_API_KEY` etc. når feltet er satt.
  credentialsSecretRef: text("credentials_secret_ref"),
  settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
  // Cache-TTL for kredittsjekker (sekunder). Default 30 dager.
  cacheTtlSeconds: integer("cache_ttl_seconds").notNull().default(60 * 60 * 24 * 30),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("b2b_credit_provider_config_tenant_provider_uq").on(t.tenantId, t.provider),
  index("b2b_credit_provider_config_default_idx").on(t.tenantId, t.isDefault),
]);

export const insertB2bCreditProviderConfigSchema = createInsertSchema(b2bCreditProviderConfig).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertB2bCreditProviderConfig = z.infer<typeof insertB2bCreditProviderConfigSchema>;
export type B2bCreditProviderConfig = typeof b2bCreditProviderConfig.$inferSelect;

// =====================================================================
// contract_pricing_agreements — volum-trapps-avtaler.
// tier-jsonb: [{ minVolume: number, priceOre: number }, ...] sortert
// stigende.
// =====================================================================
export const contractPricingAgreements = pgTable("contract_pricing_agreements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  businessAccountId: varchar("business_account_id").notNull().references(() => businessAccounts.id, { onDelete: "cascade" }),
  productId: varchar("product_id").notNull(),
  variantId: varchar("variant_id"),
  tiers: jsonb("tiers").notNull().default(sql`'[]'::jsonb`),
  year: integer("year").notNull(),
  currentVolume: integer("current_volume").notNull().default(0),
  currentTierMinVolume: integer("current_tier_min_volume").notNull().default(0),
  status: text("status").notNull().default("active"),
  validFrom: timestamp("valid_from"),
  validTo: timestamp("valid_to"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("contract_pricing_account_idx").on(t.businessAccountId),
  index("contract_pricing_product_idx").on(t.productId),
  uniqueIndex("contract_pricing_uq").on(t.businessAccountId, t.productId, t.variantId, t.year),
]);

export const insertContractPricingAgreementSchema = createInsertSchema(contractPricingAgreements).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertContractPricingAgreement = z.infer<typeof insertContractPricingAgreementSchema>;
export type ContractPricingAgreement = typeof contractPricingAgreements.$inferSelect;

export const contractTierSchema = z.object({
  minVolume: z.number().int().nonnegative(),
  priceOre: z.number().int().nonnegative(),
});
export type ContractTier = z.infer<typeof contractTierSchema>;
