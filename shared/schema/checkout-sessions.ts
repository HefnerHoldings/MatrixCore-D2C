// Task #2301 — State-maskin for checkout-sesjoner og post-checkout-oppsalg.
//
// `checkout_sessions` er sentral state-maskin på tvers av PSPs:
//   pending → authorized → captured → extended (under oppsalg-vindu)
//   extended → captured (etter siste capture)
//   pending  → cancelled  (timeout / abandonment)
//
// Hver `upsell_offers`-rad er ett tilbud som vises på post-checkout-
// suksess-skjermen. Status:
//   queued → presented → accepted → charged
//   queued → presented → declined
//   queued → presented → failed   (PSP avviste off-session-charge)
//
// `psp_adapter_state` lagrer PSP-spesifikk state som må overleve mellom
// kall (Stripe `payment_method_id`, Vipps `agreement_id`, Klarna
// `order_id`/`reservation_id`).
//
// Se `docs/sidetyper-og-checkout-mekanikk.md`.

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  bigint,
  integer,
  index,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const CHECKOUT_SESSION_STATUSES = [
  "pending",
  "authorized",
  "captured",
  "extended",
  "cancelled",
  "expired",
] as const;
export type CheckoutSessionStatus = typeof CHECKOUT_SESSION_STATUSES[number];

export const CHECKOUT_SESSION_PSPS = [
  "faktura",
  "stripe",
  "vipps",
  "klarna",
] as const;
export type CheckoutSessionPsp = typeof CHECKOUT_SESSION_PSPS[number];

// =====================================================================
// checkout_sessions — én rad per checkout-flyt. Har en livstid på
// tvers av første-kjøp og oppsalg-tunnel.
// =====================================================================
export const checkoutSessions = pgTable("checkout_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  // Etter at order er opprettet — null mens vi er i pre-order steg.
  orderId: varchar("order_id"),
  customerId: varchar("customer_id"),
  psp: text("psp").notNull(),
  status: text("status").notNull().default("pending"),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull().default(0),
  currency: text("currency").notNull().default("NOK"),
  // Når oppsalg-vinduet stenger og vi må capture / utstede faktura.
  // Settes når vi går til `authorized`/`extended`. Background-jobben
  // som lukker sesjoner sjekker denne.
  upsellWindowExpiresAt: timestamp("upsell_window_expires_at"),
  // Når selve sesjonen utløper (rydder bort glemte/avbrutte sesjoner).
  expiresAt: timestamp("expires_at"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("checkout_sessions_front_idx").on(table.frontId),
  index("checkout_sessions_order_idx").on(table.orderId),
  index("checkout_sessions_customer_idx").on(table.customerId),
  index("checkout_sessions_status_idx").on(table.status),
  index("checkout_sessions_window_idx").on(table.upsellWindowExpiresAt),
]);

export const insertCheckoutSessionSchema = createInsertSchema(checkoutSessions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCheckoutSession = z.infer<typeof insertCheckoutSessionSchema>;
export type CheckoutSession = typeof checkoutSessions.$inferSelect;

// =====================================================================
// upsell_offers — én rad per tilbud som vises i oppsalg-skjermen.
// =====================================================================
export const UPSELL_OFFER_STATUSES = [
  "queued",
  "presented",
  "accepted",
  "declined",
  "charged",
  "failed",
  "expired",
] as const;
export type UpsellOfferStatus = typeof UPSELL_OFFER_STATUSES[number];

export const upsellOffers = pgTable("upsell_offers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sourceSessionId: varchar("source_session_id").notNull(),
  brandId: varchar("brand_id"),
  productId: varchar("product_id").notNull(),
  variantId: varchar("variant_id"),
  position: integer("position").notNull().default(0),
  // Pris i øre når tilbudet ble generert (pin pris så kunden ikke blir
  // feilbelastet ved senere prisendring).
  unitPriceMinor: bigint("unit_price_minor", { mode: "number" }).notNull(),
  currency: text("currency").notNull().default("NOK"),
  status: text("status").notNull().default("queued"),
  // Score fra anbefalings-motoren (cross-brand assortment-aware).
  score: integer("score").notNull().default(0),
  presentedAt: timestamp("presented_at"),
  acceptedAt: timestamp("accepted_at"),
  declinedAt: timestamp("declined_at"),
  // Hvis akseptert: payment-id som ble opprettet (off-session charge,
  // ny faktura-linje, Klarna update_order_lines).
  paymentId: varchar("payment_id"),
  failureReason: text("failure_reason"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("upsell_offers_session_idx").on(table.sourceSessionId),
  index("upsell_offers_brand_idx").on(table.brandId),
  index("upsell_offers_product_idx").on(table.productId),
  index("upsell_offers_status_idx").on(table.status),
  uniqueIndex("upsell_offers_session_position_uq").on(table.sourceSessionId, table.position),
]);

export const insertUpsellOfferSchema = createInsertSchema(upsellOffers).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertUpsellOffer = z.infer<typeof insertUpsellOfferSchema>;
export type UpsellOffer = typeof upsellOffers.$inferSelect;

// =====================================================================
// psp_adapter_state — PSP-spesifikk state lagret pr sesjon.
// Stripe:  { paymentMethodId, customerId, requires3ds }
// Vipps:   { agreementId, recurring: bool }
// Klarna:  { orderId, reservationId, authExpiresAt }
// Faktura: { invoiceId, issuanceDelayMinutes, scheduledIssueAt }
// =====================================================================
export const pspAdapterState = pgTable("psp_adapter_state", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  psp: text("psp").notNull(),
  rawState: jsonb("raw_state").default(sql`'{}'::jsonb`).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("psp_adapter_state_session_uq").on(table.sessionId),
  index("psp_adapter_state_psp_idx").on(table.psp),
]);

export const insertPspAdapterStateSchema = createInsertSchema(pspAdapterState).omit({
  id: true,
  updatedAt: true,
});
export type InsertPspAdapterState = z.infer<typeof insertPspAdapterStateSchema>;
export type PspAdapterState = typeof pspAdapterState.$inferSelect;
