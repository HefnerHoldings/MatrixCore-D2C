// Task #226 (T5) — Stripe / PSP betalings-modul.
//
// `payments` er hode-tabellen for én PSP-transaksjon (én Stripe
// PaymentIntent eller én Vipps-betaling). Hver webhook-event for
// transaksjonen inserter en `payment_events`-rad (T1) og oppdaterer
// `payments`-status. Idempotens på webhook gjøres via UNIQUE-constraint
// på `payment_events.provider_event_id`.
//
// `payment_providers` holder per-front PSP-credentials. NULL frontId =
// system-default som alle fronter arver med mindre de har egen rad.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, bigint, boolean, index, uniqueIndex, jsonb, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// payment_providers — per-front PSP-konfigurasjon. Secrets lagres her
// (kryptert ved hvile via DB) og maskeres alltid i admin-respons.
// =====================================================================
export const paymentProviders = pgTable("payment_providers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),                  // null = system-default
  provider: text("provider").notNull(),          // 'stripe' | 'vipps' | 'klarna'
  mode: text("mode").notNull().default("test"),  // 'test' | 'live'
  accountLabel: text("account_label"),           // menneskelig beskrivelse
  publishableKey: text("publishable_key"),       // klient-side
  secretKey: text("secret_key"),                 // server-side, maskeres i API
  webhookSecret: text("webhook_secret"),         // signaturverifisering
  // config = vendor-spesifikke felter som ikke passer i de generiske kolonnene.
  // Vipps:  { subscriptionKey, merchantSerialNumber, clientId }
  // Klarna: { region: 'eu'|'na'|'oc', enabledProducts: string[] }
  config: jsonb("config").default(sql`'{}'::jsonb`),
  markets: text("markets").array().default(sql`'{}'::text[]`), // tom = alle
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("payment_providers_front_idx").on(table.frontId),
  index("payment_providers_provider_idx").on(table.provider),
  uniqueIndex("payment_providers_front_provider_uq").on(table.frontId, table.provider),
]);

export const insertPaymentProviderConfigSchema = createInsertSchema(paymentProviders).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPaymentProviderConfig = z.infer<typeof insertPaymentProviderConfigSchema>;
// Row-typen heter `PaymentProviderConfig` for å ikke kollidere med
// `PaymentProvider`-INTERFACET (server/services/payments/payment-provider.ts).
export type PaymentProviderConfig = typeof paymentProviders.$inferSelect;

// =====================================================================
// payments — hode-tabell. Én rad per Stripe PaymentIntent (eller én
// vendor-spesifikk transaksjon). Webhook-events oppdaterer status og
// inserter audit-rader i `payment_events` (eksisterende tabell, T1).
// =====================================================================
export const payments = pgTable("payments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id"),
  invoiceId: varchar("invoice_id"),
  subscriptionId: varchar("subscription_id"),
  frontId: varchar("front_id"),
  provider: text("provider").notNull(),                 // 'stripe' | …
  providerAccountId: varchar("provider_account_id"),    // -> payment_providers.id
  // Status-mønster speiler Stripe sitt: requires_action er 3DS-redirect.
  status: text("status").notNull().default("pending"),
  // 'pending' | 'requires_action' | 'succeeded' | 'failed' | 'cancelled'
  // 'refunded' | 'partially_refunded'
  amount: bigint("amount", { mode: "number" }).notNull(), // i øre
  currency: text("currency").notNull().default("NOK"),
  refundedAmount: bigint("refunded_amount", { mode: "number" }).notNull().default(0),
  // Stripe-spesifikke referanser. Andre PSP-er fyller relevante.
  providerPaymentIntentId: text("provider_payment_intent_id"),
  providerChargeId: text("provider_charge_id"),
  providerCustomerId: text("provider_customer_id"),
  providerSubscriptionId: text("provider_subscription_id"),
  providerCheckoutSessionId: text("provider_checkout_session_id"),
  // metadata = fri jsonb for vendor-spesifikke felter (last4, brand, etc.)
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  failureCode: text("failure_code"),
  failureMessage: text("failure_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("payments_order_idx").on(table.orderId),
  index("payments_invoice_idx").on(table.invoiceId),
  index("payments_subscription_idx").on(table.subscriptionId),
  index("payments_front_idx").on(table.frontId),
  index("payments_status_idx").on(table.status),
  index("payments_provider_idx").on(table.provider),
  uniqueIndex("payments_provider_intent_uq").on(table.provider, table.providerPaymentIntentId),
]);

export const insertPaymentSchema = createInsertSchema(payments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPayment = z.infer<typeof insertPaymentSchema>;
export type Payment = typeof payments.$inferSelect;

// =====================================================================
// Task #447 — Finans-avstemming og tviste-innboks
// =====================================================================
//
// `provider_payouts` = én utbetaling fra PSP til vår bankkonto.
//   - Stripe: én Payout, summen av alle BalanceTransactions i perioden.
//   - Klarna: én Settlement-rapport.
//   - Vipps:  én daglig oppgjørsrapport.
// `payout_lines` = nedbryting per ordre/refusjon innenfor én payout.
// `provider_disputes` = chargebacks/disputes fra alle 3 leverandører.

export const providerPayouts = pgTable("provider_payouts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  provider: text("provider").notNull(),                 // 'stripe' | 'vipps' | 'klarna'
  providerAccountId: varchar("provider_account_id"),    // -> payment_providers.id
  // Vendor-id: Stripe `po_…`, Klarna settlement-id, Vipps daglig-rapport-id
  externalId: text("external_id").notNull(),
  // Periode utbetalingen dekker (NB: dato i lokal tidssone for visning)
  periodStart: date("period_start"),
  periodEnd: date("period_end"),
  // Forventet ankomst på bankkonto (Stripe `arrival_date`, Klarna `payout_date`)
  expectedArrivalDate: date("expected_arrival_date"),
  status: text("status").notNull().default("pending"),
  // 'pending' | 'in_transit' | 'paid' | 'failed' | 'cancelled'
  // Beløp i øre
  grossAmount: bigint("gross_amount", { mode: "number" }).notNull().default(0),
  feeAmount: bigint("fee_amount", { mode: "number" }).notNull().default(0),
  netAmount: bigint("net_amount", { mode: "number" }).notNull().default(0),
  refundAmount: bigint("refund_amount", { mode: "number" }).notNull().default(0),
  currency: text("currency").notNull().default("NOK"),
  txCount: integer("tx_count").notNull().default(0),
  // bank_matched = vi har funnet en motsvarende rad i bank_transactions
  bankMatched: boolean("bank_matched").notNull().default(false),
  bankTransactionId: varchar("bank_transaction_id"),
  rawPayload: jsonb("raw_payload").default(sql`'{}'::jsonb`),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("provider_payouts_front_idx").on(table.frontId),
  index("provider_payouts_provider_idx").on(table.provider),
  index("provider_payouts_arrival_idx").on(table.expectedArrivalDate),
  index("provider_payouts_status_idx").on(table.status),
  uniqueIndex("provider_payouts_provider_external_uq").on(table.provider, table.externalId),
]);

export const insertProviderPayoutSchema = createInsertSchema(providerPayouts).omit({
  id: true,
  fetchedAt: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProviderPayout = z.infer<typeof insertProviderPayoutSchema>;
export type ProviderPayout = typeof providerPayouts.$inferSelect;

export const payoutLines = pgTable("payout_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  payoutId: varchar("payout_id").notNull(),
  // Stripe: balance_transaction.id, Klarna: capture_id, Vipps: transactionId
  externalId: text("external_id").notNull(),
  kind: text("kind").notNull(),
  // 'charge' | 'refund' | 'adjustment' | 'fee' | 'dispute' | 'payout' | 'other'
  orderId: varchar("order_id"),
  paymentId: varchar("payment_id"),
  description: text("description"),
  grossAmount: bigint("gross_amount", { mode: "number" }).notNull().default(0),
  feeAmount: bigint("fee_amount", { mode: "number" }).notNull().default(0),
  netAmount: bigint("net_amount", { mode: "number" }).notNull().default(0),
  currency: text("currency").notNull().default("NOK"),
  occurredAt: timestamp("occurred_at"),
  rawPayload: jsonb("raw_payload").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("payout_lines_payout_idx").on(table.payoutId),
  index("payout_lines_order_idx").on(table.orderId),
  index("payout_lines_payment_idx").on(table.paymentId),
  index("payout_lines_kind_idx").on(table.kind),
  uniqueIndex("payout_lines_external_uq").on(table.payoutId, table.externalId),
]);

export const insertPayoutLineSchema = createInsertSchema(payoutLines).omit({
  id: true,
  createdAt: true,
});
export type InsertPayoutLine = z.infer<typeof insertPayoutLineSchema>;
export type PayoutLine = typeof payoutLines.$inferSelect;

export const providerDisputes = pgTable("provider_disputes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  provider: text("provider").notNull(),                 // 'stripe' | 'vipps' | 'klarna'
  providerAccountId: varchar("provider_account_id"),
  // Vendor-id: Stripe `dp_…`, Klarna dispute-id, Vipps refusal-/dispute-id
  externalId: text("external_id").notNull(),
  orderId: varchar("order_id"),
  paymentId: varchar("payment_id"),
  // Beløp som er disputed (i øre)
  amount: bigint("amount", { mode: "number" }).notNull(),
  currency: text("currency").notNull().default("NOK"),
  reason: text("reason"),                               // f.eks. 'fraudulent', 'product_not_received'
  // Status mønster speiler Stripe: needs_response → under_review → won/lost/warning_closed
  status: text("status").notNull().default("needs_response"),
  // Frist for å levere bevis. NULL hvis disputen er lukket.
  evidenceDueBy: timestamp("evidence_due_by"),
  openedAt: timestamp("opened_at"),
  closedAt: timestamp("closed_at"),
  // Lokalt utkast / fritekst-respons. submittedEvidence settes når vi har
  // lastet opp til PSP. Liste av {filename, path, hash, size, uploadedAt}
  evidenceDraft: jsonb("evidence_draft").default(sql`'{}'::jsonb`),
  evidenceFiles: jsonb("evidence_files").default(sql`'[]'::jsonb`),
  submittedAt: timestamp("submitted_at"),
  submittedBy: varchar("submitted_by"),
  outcome: text("outcome"),                             // 'won' | 'lost' | null
  rawPayload: jsonb("raw_payload").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("provider_disputes_front_idx").on(table.frontId),
  index("provider_disputes_provider_idx").on(table.provider),
  index("provider_disputes_status_idx").on(table.status),
  index("provider_disputes_due_idx").on(table.evidenceDueBy),
  index("provider_disputes_order_idx").on(table.orderId),
  uniqueIndex("provider_disputes_provider_external_uq").on(table.provider, table.externalId),
]);

export const insertProviderDisputeSchema = createInsertSchema(providerDisputes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProviderDispute = z.infer<typeof insertProviderDisputeSchema>;
export type ProviderDispute = typeof providerDisputes.$inferSelect;

// =====================================================================
// psp_webhook_events — Task #3143 PSP event ledger.
//
// Sentralisert logg over alle innkommende PSP webhook-events på tvers
// av Stripe, Vipps og Klarna. Skrives som første steg i hver webhook-
// handler, FØR forretningslogikken kjøres, slik at vi har en komplett
// revisjonsspor uavhengig av om prosesseringen lykkes.
//
// Skiller seg fra `payment_events` (som er dedupe-tabellen for
// idempotent webhook-prosessering) ved at den inneholder rik metadata:
// normalizedPayload, retryCount, linkedActionId — og er tilgjengelig
// for replay via /api/admin/webhooks/events/:id/replay.
//
// Dedupe via UNIQUE på (provider, event_id) — duplikater avvises stille.
// =====================================================================
export const pspWebhookEvents = pgTable("psp_webhook_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  provider: text("provider").notNull(),              // 'stripe' | 'vipps' | 'klarna'
  eventId: text("event_id").notNull(),               // PSP-side event-id
  eventType: text("event_type").notNull(),           // f.eks. 'payment_intent.succeeded'
  customerId: text("customer_id"),                   // PSP customer id (hvis tilgjengelig)
  subscriptionId: text("subscription_id"),           // intern subscription id (hvis tilgjengelig)
  tenantId: varchar("tenant_id"),                    // NULL = platform-event uten tenant-kontekst
  frontId: varchar("front_id"),                      // NULL = system-default
  rawPayload: jsonb("raw_payload").notNull().default(sql`'{}'::jsonb`),
  normalizedPayload: jsonb("normalized_payload").default(sql`'{}'::jsonb`),
  // processedAt settes til now() i handlingssteget etter at forretnings-
  // logikken har kjørt. NULL betyr at eventet er logget men ikke prosessert
  // (f.eks. ved feil i handlingssteget).
  processedAt: timestamp("processed_at"),
  // dedupKey er (provider + ':' + eventId) for rask oppslag uten JOIN.
  dedupKey: text("dedup_key").notNull(),
  retryCount: integer("retry_count").notNull().default(0),
  // linkedActionId peker til den interne aksjonen som ble trigget
  // av dette eventet (ordreId, invoiceId, subscription-fornyelse-id, o.l.).
  linkedActionId: varchar("linked_action_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("psp_webhook_events_dedup_uq").on(table.provider, table.eventId),
  index("psp_webhook_events_provider_idx").on(table.provider),
  index("psp_webhook_events_event_type_idx").on(table.eventType),
  index("psp_webhook_events_created_idx").on(table.createdAt),
  index("psp_webhook_events_subscription_idx").on(table.subscriptionId),
  index("psp_webhook_events_tenant_idx").on(table.tenantId),
]);

export const insertPspWebhookEventSchema = createInsertSchema(pspWebhookEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertPspWebhookEvent = z.infer<typeof insertPspWebhookEventSchema>;
export type PspWebhookEvent = typeof pspWebhookEvents.$inferSelect;
