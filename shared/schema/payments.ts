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
import { pgTable, text, varchar, timestamp, integer, bigint, boolean, index, uniqueIndex, jsonb } from "drizzle-orm/pg-core";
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
