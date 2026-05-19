// Task #2615 — Persistert oversikt over auto-refusjoner som ble utløst når
// booking eller billett-utstedelse feilet ETTER vellykket Stripe-betaling.
// Brukes til å vise refusjons-historikk i `/min-side` og som "kvittering"
// kunden får på e-post når pengene refunderes uten at de selv handlet.
//
// Én rad per refusjon. `stripePaymentIntentId` har UNIQUE-constraint slik
// at gjentatte feil-retries på samme intent ikke produserer duplikater
// (refundPaymentIntentIfCharged er allerede idempotent på Stripe-siden
// fordi en allerede refundert intent får `status="not_charged"` neste
// gang). Persisten skjer fail-soft — hvis insert feiler, går vi videre
// med å returnere refunded-response til klienten uansett.

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const autoRefunds = pgTable(
  "auto_refunds",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id"),
    frontId: varchar("front_id"),
    // 'booking_prepayment' | 'ticket_purchase' osv. — speiler `kind` på
    // Stripe-metadata-en.
    kind: text("kind").notNull(),
    stripePaymentIntentId: text("stripe_payment_intent_id").notNull(),
    stripeRefundId: text("stripe_refund_id"),
    // 'refunded' (faktisk refusjon) | 'intent_cancelled' (uncaptured hold
    // sluppet) — speiler `reason` fra AutoRefundResult.
    reason: text("reason").notNull(),
    amountOre: integer("amount_ore").notNull(),
    currency: text("currency").notNull().default("nok"),
    // Den originale feilen som utløste refusjonen ("slot_taken",
    // "ticket_capacity_exceeded" osv.) — vises i UI som "Årsak".
    originalError: text("original_error").notNull(),
    // E-posten kunden oppga i checkout, brukt til å matche refusjonen mot
    // innlogget kunde i Min Side.
    contactEmail: text("contact_email"),
    // Fri-form ekstra-kontekst (serviceId, eventId, ticketTypeId, quantity).
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("auto_refunds_intent_uq").on(table.stripePaymentIntentId),
    index("auto_refunds_email_idx").on(table.contactEmail),
    index("auto_refunds_tenant_idx").on(table.tenantId),
    index("auto_refunds_created_idx").on(table.createdAt),
  ],
);

export const insertAutoRefundSchema = createInsertSchema(autoRefunds).omit({
  id: true,
  createdAt: true,
});
export type InsertAutoRefund = z.infer<typeof insertAutoRefundSchema>;
export type AutoRefund = typeof autoRefunds.$inferSelect;
