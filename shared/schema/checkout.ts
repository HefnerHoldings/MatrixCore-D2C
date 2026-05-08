// Task #225 — Ordre-arkitektur T4.
//
// Sentral datamodell for hele checkout-pipelinen: marked- og produkt-policy,
// identitets-graf, kreditt-policy + revisjons-logg, SMS-verifisering,
// bot-vern + fingerprint og tracking-firewall-køen.
//
// Hele pipelinen kjører sekvensielt og atomisk per ordre — disse tabellene
// er datasjelven til alle gates og må aldri leses utenfor de tilhørende
// service-modulene.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// market_policies — per marked: checkout-type, betalingsmetoder, valuta,
// MVA-sats, forfallsdager. Brukes av resolveCheckoutPolicy() når det ikke
// finnes per-produkt-overstyring.
// =====================================================================
export const CHECKOUT_TYPES = ["form_invoice", "form_payment", "cart"] as const;
export type CheckoutType = typeof CHECKOUT_TYPES[number];

export const marketPolicies = pgTable("market_policies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  marketCode: text("market_code").notNull().unique(), // ISO-3166 alpha-2 (NO, SE, DK, ...)
  label: text("label"),
  defaultCheckoutType: text("default_checkout_type").notNull().default("form_invoice"),
  // Hvilke betalingsmetoder som er gyldige for markedet. Tom = arver
  // fra fronts.allowedPaymentMethods + system_default.
  allowedPaymentMethods: text("allowed_payment_methods").array().default(sql`'{}'::text[]`),
  defaultPaymentMethod: text("default_payment_method"),
  currency: text("currency").notNull().default("NOK"),
  vatRate: integer("vat_rate").notNull().default(2500), // basispoeng (25 % = 2500)
  invoiceDueDays: integer("invoice_due_days").notNull().default(14),
  // Tillat faktura-fallback til PSP når kreditt-blokk?
  allowInvoiceFallback: boolean("allow_invoice_fallback").default(true),
  fallbackProviders: text("fallback_providers").array().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("market_policies_market_idx").on(table.marketCode),
  index("market_policies_active_idx").on(table.isActive),
]);

export const insertMarketPolicySchema = createInsertSchema(marketPolicies).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertMarketPolicy = z.infer<typeof insertMarketPolicySchema>;
export type MarketPolicy = typeof marketPolicies.$inferSelect;

// =====================================================================
// product_checkout_overrides — per SKU/produkt overstyring av checkout-
// type, tillatte betalingsmetoder, faktura-fallback. Mest spesifikk vinner.
// =====================================================================
export const productCheckoutOverrides = pgTable("product_checkout_overrides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").notNull(),
  marketCode: text("market_code"), // null = alle markeder
  checkoutType: text("checkout_type"),
  allowedPaymentMethods: text("allowed_payment_methods").array().default(sql`'{}'::text[]`),
  forceInvoiceOnly: boolean("force_invoice_only").default(false),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("product_checkout_overrides_product_idx").on(table.productId),
  index("product_checkout_overrides_market_idx").on(table.marketCode),
  uniqueIndex("product_checkout_overrides_product_market_uq").on(table.productId, table.marketCode),
]);

export const insertProductCheckoutOverrideSchema = createInsertSchema(productCheckoutOverrides).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProductCheckoutOverride = z.infer<typeof insertProductCheckoutOverrideSchema>;
export type ProductCheckoutOverride = typeof productCheckoutOverrides.$inferSelect;

// =====================================================================
// identity_nodes — node i identitets-grafen. Én node per normalisert
// telefon/e-post/adresse/navn på tvers av alle fronter.
// =====================================================================
export const IDENTITY_NODE_KINDS = ["phone", "email", "address", "name"] as const;
export type IdentityNodeKind = typeof IDENTITY_NODE_KINDS[number];

export const identityNodes = pgTable("identity_nodes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #300 — multi-tenant: defaultes til 'matrixcore' for alle eksisterende
  // rader; settes per tenant ved nye innskudd. Composite-index inkluderer
  // tenantId først for raskt per-tenant oppslag.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  kind: text("kind").notNull(),
  normalizedValue: text("normalized_value").notNull(),
  rawValue: text("raw_value"),
  occurrenceCount: integer("occurrence_count").default(1),
  firstSeenAt: timestamp("first_seen_at").defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  // Manuelle merknader, brukes av risiko-team.
  notes: text("notes"),
  isFlagged: boolean("is_flagged").default(false),
}, (table) => [
  uniqueIndex("identity_nodes_kind_value_uq").on(table.kind, table.normalizedValue),
  index("identity_nodes_kind_idx").on(table.kind),
  index("identity_nodes_flagged_idx").on(table.isFlagged),
  index("identity_nodes_tenant_idx").on(table.tenantId),
]);

export const insertIdentityNodeSchema = createInsertSchema(identityNodes).omit({
  id: true,
  firstSeenAt: true,
  lastSeenAt: true,
});
export type InsertIdentityNode = z.infer<typeof insertIdentityNodeSchema>;
export type IdentityNode = typeof identityNodes.$inferSelect;

// =====================================================================
// identity_edges — observert sammenheng mellom to noder fra én ordre.
// Kantvekten øker når samme par ses i flere ordrer.
// =====================================================================
export const identityEdges = pgTable("identity_edges", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #300 — multi-tenant.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  nodeAId: varchar("node_a_id").notNull(),
  nodeBId: varchar("node_b_id").notNull(),
  orderId: varchar("order_id"),
  customerId: varchar("customer_id"),
  weight: integer("weight").default(1),
  observedAt: timestamp("observed_at").defaultNow().notNull(),
}, (table) => [
  index("identity_edges_a_idx").on(table.nodeAId),
  index("identity_edges_b_idx").on(table.nodeBId),
  index("identity_edges_order_idx").on(table.orderId),
  index("identity_edges_customer_idx").on(table.customerId),
  index("identity_edges_pair_idx").on(table.nodeAId, table.nodeBId),
  index("identity_edges_tenant_idx").on(table.tenantId),
]);

export const insertIdentityEdgeSchema = createInsertSchema(identityEdges).omit({
  id: true,
  observedAt: true,
});
export type InsertIdentityEdge = z.infer<typeof insertIdentityEdgeSchema>;
export type IdentityEdge = typeof identityEdges.$inferSelect;

// =====================================================================
// identity_mutation_log — audit av endringer i identitets-grafen som
// trigger fraud-signaler (samme tlf med ny adresse, ny e-post osv.).
// =====================================================================
export const identityMutationLog = pgTable("identity_mutation_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #300 — multi-tenant.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  orderId: varchar("order_id"),
  customerId: varchar("customer_id"),
  // F.eks. 'phone_new_address', 'email_reused_diff_phone', 'address_reused_diff_name'.
  mutationKind: text("mutation_kind").notNull(),
  triggeringNodeId: varchar("triggering_node_id"),
  relatedNodeIds: text("related_node_ids").array().default(sql`'{}'::text[]`),
  scoreDelta: integer("score_delta").default(0),
  details: jsonb("details").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("identity_mutation_log_order_idx").on(table.orderId),
  index("identity_mutation_log_customer_idx").on(table.customerId),
  index("identity_mutation_log_kind_idx").on(table.mutationKind),
  index("identity_mutation_log_tenant_idx").on(table.tenantId),
]);

export const insertIdentityMutationLogSchema = createInsertSchema(identityMutationLog).omit({
  id: true,
  createdAt: true,
});
export type InsertIdentityMutationLog = z.infer<typeof insertIdentityMutationLogSchema>;
export type IdentityMutationLog = typeof identityMutationLog.$inferSelect;

// =====================================================================
// credit_policies — kreditt-regler per scope (global/marked/segment).
// Maks åpen beløp, maks åpne fakturaer, maks forfalte, historisk inkasso,
// maks per ordre. CreditPolicyService merger spesifikk over generell.
// =====================================================================
export const CREDIT_POLICY_SCOPES = ["global", "market", "segment"] as const;
export type CreditPolicyScope = typeof CREDIT_POLICY_SCOPES[number];

export const creditPolicies = pgTable("credit_policies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  appliesTo: text("applies_to").notNull().default("global"),
  // Når appliesTo='market' settes marketCode, når 'segment' settes
  // segmentKey (f.eks. 'rfm_champion', 'rfm_at_risk').
  marketCode: text("market_code"),
  segmentKey: text("segment_key"),
  maxOutstandingAmount: integer("max_outstanding_amount").default(0),
  maxOutstandingCount: integer("max_outstanding_count").default(0),
  maxOverdueCount: integer("max_overdue_count").default(0),
  historicInkassoBlock: boolean("historic_inkasso_block").default(true),
  maxSinglePurchase: integer("max_single_purchase").default(0),
  // Tillat faktura-fallback til PSP når blokk?
  allowFallback: boolean("allow_fallback").default(true),
  fallbackProviders: text("fallback_providers").array().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("credit_policies_scope_idx").on(table.appliesTo),
  index("credit_policies_market_idx").on(table.marketCode),
  index("credit_policies_segment_idx").on(table.segmentKey),
  index("credit_policies_active_idx").on(table.isActive),
]);

export const insertCreditPolicySchema = createInsertSchema(creditPolicies).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCreditPolicy = z.infer<typeof insertCreditPolicySchema>;
export type CreditPolicy = typeof creditPolicies.$inferSelect;

// =====================================================================
// credit_check_log — snapshot per beslutning. Holder bevisbyrden hvis
// en kunde klager på at faktura ble nektet.
// =====================================================================
export const creditCheckLog = pgTable("credit_check_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id"),
  orderId: varchar("order_id"),
  frontId: varchar("front_id"),
  marketCode: text("market_code"),
  policyId: varchar("policy_id"),
  decision: text("decision").notNull(), // 'allowed' | 'blocked' | 'fallback'
  blockReason: text("block_reason"),
  // Tallene som ble brukt: { outstandingAmount, outstandingCount,
  // overdueCount, hasInkassoHistory, requestedAmount, ... }
  snapshot: jsonb("snapshot").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("credit_check_log_customer_idx").on(table.customerId),
  index("credit_check_log_order_idx").on(table.orderId),
  index("credit_check_log_front_idx").on(table.frontId),
  index("credit_check_log_decision_idx").on(table.decision),
]);

export const insertCreditCheckLogSchema = createInsertSchema(creditCheckLog).omit({
  id: true,
  createdAt: true,
});
export type InsertCreditCheckLog = z.infer<typeof insertCreditCheckLogSchema>;
export type CreditCheckLog = typeof creditCheckLog.$inferSelect;

// =====================================================================
// checkout_verifications — separat fra customer_login_codes. SMS-koder
// for ordre-pipelinen: bcrypt-hash, 10 min TTL, 5 forsøk.
// =====================================================================
export const VERIFICATION_STATUSES = ["pending", "consumed", "expired", "cancelled"] as const;
export type VerificationStatus = typeof VERIFICATION_STATUSES[number];

export const checkoutVerifications = pgTable("checkout_verifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phone: text("phone").notNull(),
  orderDraftId: varchar("order_draft_id"),
  codeHash: text("code_hash").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").default(0),
  expiresAt: timestamp("expires_at").notNull(),
  consumedAt: timestamp("consumed_at"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  // Token returnert ved confirm — gyldig kun innenfor pipelinen og kort tid.
  confirmationToken: text("confirmation_token"),
  confirmationTokenExpiresAt: timestamp("confirmation_token_expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("checkout_verifications_phone_idx").on(table.phone),
  index("checkout_verifications_draft_idx").on(table.orderDraftId),
  index("checkout_verifications_status_idx").on(table.status),
  index("checkout_verifications_expires_idx").on(table.expiresAt),
  index("checkout_verifications_token_idx").on(table.confirmationToken),
]);

export const insertCheckoutVerificationSchema = createInsertSchema(checkoutVerifications).omit({
  id: true,
  createdAt: true,
  consumedAt: true,
});
export type InsertCheckoutVerification = z.infer<typeof insertCheckoutVerificationSchema>;
export type CheckoutVerification = typeof checkoutVerifications.$inferSelect;

// =====================================================================
// checkout_attempts — rate-limit-tracking per IP og per telefon. Brukes
// av bot-vernet og SMS-verifiserings-mengdebegrensning.
// =====================================================================
export const checkoutAttempts = pgTable("checkout_attempts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // 'submit' | 'sms_request' | 'sms_confirm'
  attemptKind: text("attempt_kind").notNull(),
  ipAddress: text("ip_address"),
  phone: text("phone"),
  orderDraftId: varchar("order_draft_id"),
  // 'allowed' | 'rate_limited' | 'honeypot' | 'too_fast' | 'blacklisted'
  outcome: text("outcome").notNull(),
  reason: text("reason"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("checkout_attempts_ip_idx").on(table.ipAddress),
  index("checkout_attempts_phone_idx").on(table.phone),
  index("checkout_attempts_kind_idx").on(table.attemptKind),
  index("checkout_attempts_created_idx").on(table.createdAt),
]);

export const insertCheckoutAttemptSchema = createInsertSchema(checkoutAttempts).omit({
  id: true,
  createdAt: true,
});
export type InsertCheckoutAttempt = z.infer<typeof insertCheckoutAttemptSchema>;
export type CheckoutAttempt = typeof checkoutAttempts.$inferSelect;

// =====================================================================
// order_fingerprints — bevisbyrde per ordre. IP, UA, skjerm, tidssone,
// canvas/audio-hash, doNotTrack, sessionRecording-URL.
// =====================================================================
export const orderFingerprints = pgTable("order_fingerprints", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #300 — multi-tenant.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  orderId: varchar("order_id").notNull().unique(),
  ipAddress: text("ip_address"),
  ipCountry: text("ip_country"),
  userAgent: text("user_agent"),
  screenWidth: integer("screen_width"),
  screenHeight: integer("screen_height"),
  pixelRatio: integer("pixel_ratio"),
  timezone: text("timezone"),
  language: text("language"),
  canvasHash: text("canvas_hash"),
  audioHash: text("audio_hash"),
  webglVendor: text("webgl_vendor"),
  doNotTrack: boolean("do_not_track").default(false),
  fbp: text("fbp"),
  fbc: text("fbc"),
  sessionRecordingUrl: text("session_recording_url"),
  // Submit-tid målt fra første render til form-submit (ms). < 3000 = bot.
  submitTimeMs: integer("submit_time_ms"),
  honeypotFilled: boolean("honeypot_filled").default(false),
  extra: jsonb("extra").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("order_fingerprints_ip_idx").on(table.ipAddress),
  index("order_fingerprints_country_idx").on(table.ipCountry),
  index("order_fingerprints_canvas_idx").on(table.canvasHash),
  index("order_fingerprints_tenant_idx").on(table.tenantId),
]);

export const insertOrderFingerprintSchema = createInsertSchema(orderFingerprints).omit({
  id: true,
  createdAt: true,
});
export type InsertOrderFingerprint = z.infer<typeof insertOrderFingerprintSchema>;
export type OrderFingerprint = typeof orderFingerprints.$inferSelect;

// =====================================================================
// pending_tracking_queue — events som er holdt tilbake av tracking-
// firewall (orders.trackingGateStatus = 'pending_review'). Flushes av
// `tracking-flush-tick` cron når status går til 'approved'.
// =====================================================================
export const TRACKING_EVENT_KINDS = [
  "purchase_capi",
  "purchase_pixel",
  "purchase_gads",
  "purchase_ga4",
  "purchase_tiktok",
  "subscribe_capi",
  "lead_capi",
] as const;
export type TrackingEventKind = typeof TRACKING_EVENT_KINDS[number];

export const PENDING_TRACKING_STATUSES = ["queued", "fired", "discarded", "failed"] as const;

export const pendingTrackingQueue = pgTable("pending_tracking_queue", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  eventKind: text("event_kind").notNull(),
  payload: jsonb("payload").notNull().default(sql`'{}'::jsonb`),
  status: text("status").notNull().default("queued"),
  // Original ordre-tidspunkt — brukes som event_time når events flushes.
  // Meta godtar 7 dager bakover.
  originalEventTime: timestamp("original_event_time").notNull(),
  firedAt: timestamp("fired_at"),
  attemptCount: integer("attempt_count").default(0),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("pending_tracking_queue_order_idx").on(table.orderId),
  index("pending_tracking_queue_status_idx").on(table.status),
  index("pending_tracking_queue_kind_idx").on(table.eventKind),
]);

export const insertPendingTrackingQueueSchema = createInsertSchema(pendingTrackingQueue).omit({
  id: true,
  createdAt: true,
  firedAt: true,
});
export type InsertPendingTrackingQueue = z.infer<typeof insertPendingTrackingQueueSchema>;
export type PendingTrackingQueueRow = typeof pendingTrackingQueue.$inferSelect;

// =====================================================================
// discarded_tracking_log — audit av events som ble forkastet fordi
// orders.trackingGateStatus = 'rejected'. Aldri fyrt mot eksterne API-er.
// =====================================================================
export const discardedTrackingLog = pgTable("discarded_tracking_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  eventKind: text("event_kind").notNull(),
  payload: jsonb("payload").notNull().default(sql`'{}'::jsonb`),
  reason: text("reason").notNull(),
  rejectedBy: text("rejected_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("discarded_tracking_log_order_idx").on(table.orderId),
  index("discarded_tracking_log_kind_idx").on(table.eventKind),
]);

export const insertDiscardedTrackingLogSchema = createInsertSchema(discardedTrackingLog).omit({
  id: true,
  createdAt: true,
});
export type InsertDiscardedTrackingLog = z.infer<typeof insertDiscardedTrackingLogSchema>;
export type DiscardedTrackingLog = typeof discardedTrackingLog.$inferSelect;

// =====================================================================
// phone_blacklist — admin-kuratert + auto-utvidet ved bekreftet svindel.
// Hit i denne lista gir +100 score = automatisk blokk.
// =====================================================================
export const phoneBlacklist = pgTable("phone_blacklist", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #300 — multi-tenant. 'shared' tillates senere for cross-tenant lister.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  phone: text("phone").notNull().unique(), // normalisert (E.164)
  reason: text("reason").notNull(),
  // 'admin' | 'auto_fraud' | 'auto_chargeback' | 'auto_inkasso'
  source: text("source").notNull().default("admin"),
  addedBy: text("added_by"),
  relatedOrderId: varchar("related_order_id"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("phone_blacklist_phone_idx").on(table.phone),
  index("phone_blacklist_active_idx").on(table.isActive),
  index("phone_blacklist_source_idx").on(table.source),
  index("phone_blacklist_tenant_idx").on(table.tenantId),
]);

export const insertPhoneBlacklistSchema = createInsertSchema(phoneBlacklist).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPhoneBlacklist = z.infer<typeof insertPhoneBlacklistSchema>;
export type PhoneBlacklistRow = typeof phoneBlacklist.$inferSelect;

// =====================================================================
// Verdier som brukes som streng-konstanter i koden — sentralisert her
// så frontend og backend kan importere fra @shared/schema.
// =====================================================================
export const TRACKING_GATE_STATUSES = [
  "approved",
  "pending_review",
  "rejected",
] as const;
export type TrackingGateStatus = typeof TRACKING_GATE_STATUSES[number];

export const ORDER_VERIFICATION_STATUSES = [
  "not_required",
  "required",
  "pending",
  "verified",
  "expired",
  "failed",
] as const;
export type OrderVerificationStatus = typeof ORDER_VERIFICATION_STATUSES[number];

export const CREDIT_STATUSES = [
  "ok",
  "watch",
  "blocked",
  "whitelisted",
  "blacklisted",
] as const;
export type CreditStatus = typeof CREDIT_STATUSES[number];

// =====================================================================
// fraud_decisions — audit-logg for ALLE manuelle admin-beslutninger på
// fraud-held / pending_review-ordre. Hver Tillat / Avvis / Eskaler skriver
// én rad så vi kan beregne falsk-positiv-rate, vise historikk per ordre,
// og gi feedback til ML-treneren (via behavioral_profiles.manualLabel).
// Task #1758.
// =====================================================================
export const FRAUD_DECISION_ACTIONS = ["approve", "reject", "escalate"] as const;
export type FraudDecisionAction = typeof FRAUD_DECISION_ACTIONS[number];

export const fraudDecisions = pgTable("fraud_decisions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  action: text("action").notNull(), // 'approve' | 'reject' | 'escalate'
  // Score på handlings-tidspunkt — fryses så analyse av falsk-positiv-rate
  // og terskel-tuning ikke kontamineres av senere re-scoring.
  scoreAtTime: integer("score_at_time"),
  oldGateStatus: text("old_gate_status"),
  newGateStatus: text("new_gate_status"),
  oldOrderStatus: text("old_order_status"),
  newOrderStatus: text("new_order_status"),
  reason: text("reason"),
  adminId: text("admin_id").notNull(), // e-post / username — fail-soft til 'admin'
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("fraud_decisions_order_idx").on(table.orderId),
  index("fraud_decisions_admin_idx").on(table.adminId),
  index("fraud_decisions_created_idx").on(table.createdAt),
]);

export const insertFraudDecisionSchema = createInsertSchema(fraudDecisions).omit({
  id: true,
  createdAt: true,
});
export type InsertFraudDecision = z.infer<typeof insertFraudDecisionSchema>;
export type FraudDecisionRow = typeof fraudDecisions.$inferSelect;
