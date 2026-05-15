// Task #2302 — POS / fysisk retail.
//
// `pos_terminals`: én rad pr. fysisk eller virtuell kasse (PWA, kiosk,
// tablet). Tenanten registrerer terminalen i admin og får et engangs-
// pairing-token som PWA-en bruker for å aktivere seg.
//
// `pos_shifts`: åpne/lukke kasse-økter. Inneholder kontant-telling
// ved åpning og lukking + summert salg pr. økt for daglig avstemming.
//
// `pos_transactions`: hver betaling i kassen (salg, retur). Refererer
// til en eksisterende `orders.id` når salget genererer en intern ordre,
// eller står alene for cash-only utenfor ordre-flyten.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, index, uniqueIndex, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const POS_TERMINAL_KINDS = ["pwa", "kiosk", "tablet", "stripe_terminal"] as const;
export type PosTerminalKind = (typeof POS_TERMINAL_KINDS)[number];

export const POS_TERMINAL_STATUSES = ["pending_pairing", "active", "disabled"] as const;
export type PosTerminalStatus = (typeof POS_TERMINAL_STATUSES)[number];

export const posTerminals = pgTable("pos_terminals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  frontId: varchar("front_id"),
  name: text("name").notNull(),                    // "Bryggen butikk – Kasse 1"
  location: text("location"),                      // "Bergen"
  kind: text("kind").notNull().default("pwa"),     // POS_TERMINAL_KINDS
  status: text("status").notNull().default("pending_pairing"),
  hardwareSerial: text("hardware_serial"),         // Stripe Terminal device-serial
  pairingToken: text("pairing_token"),             // engangs, fjernes ved aktivering
  // Task #2328 — persistent token PWA bruker som Bearer for `/api/pos/public/*`
  // etter pairing. Roteres ved unpair/disable.
  authToken: text("auth_token"),
  // PIN-låsing av PWA-en på enheten. Lagres som SHA-256(pin+salt).
  // Settes ved første pairing, brukes til å låse opp PWA-en etter idle.
  pinHash: text("pin_hash"),
  pinSalt: text("pin_salt"),
  pairedAt: timestamp("paired_at"),
  lastSeenAt: timestamp("last_seen_at"),
  // Konfig: kvitterings-printer (star|epson|zebra|none), default valuta,
  // åpne-økt-policy (require_cash_count: bool), kvitterings-mal-id.
  settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("pos_terminals_tenant_idx").on(table.tenantId),
  index("pos_terminals_status_idx").on(table.status),
  uniqueIndex("pos_terminals_tenant_name_uq").on(table.tenantId, table.name),
]);

export const insertPosTerminalSchema = createInsertSchema(posTerminals).omit({
  id: true, createdAt: true, updatedAt: true, pairedAt: true, lastSeenAt: true,
});
export type InsertPosTerminal = z.infer<typeof insertPosTerminalSchema>;
export type PosTerminal = typeof posTerminals.$inferSelect;

export const posShifts = pgTable("pos_shifts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  terminalId: varchar("terminal_id").notNull(),
  openedByUserId: varchar("opened_by_user_id").notNull(),
  closedByUserId: varchar("closed_by_user_id"),
  openedAt: timestamp("opened_at").defaultNow().notNull(),
  closedAt: timestamp("closed_at"),
  openingCashOre: integer("opening_cash_ore").notNull().default(0),
  closingCashOre: integer("closing_cash_ore"),
  expectedCashOre: integer("expected_cash_ore"),     // beregnet ved lukking
  totalSalesOre: integer("total_sales_ore").notNull().default(0),
  totalRefundsOre: integer("total_refunds_ore").notNull().default(0),
  transactionCount: integer("transaction_count").notNull().default(0),
  notes: text("notes"),
}, (table) => [
  index("pos_shifts_terminal_idx").on(table.terminalId),
  index("pos_shifts_opened_idx").on(table.openedAt),
]);

export type PosShift = typeof posShifts.$inferSelect;
export const insertPosShiftSchema = createInsertSchema(posShifts).omit({
  id: true, openedAt: true, closedAt: true, closedByUserId: true,
  closingCashOre: true, expectedCashOre: true, totalSalesOre: true,
  totalRefundsOre: true, transactionCount: true,
});
export type InsertPosShift = z.infer<typeof insertPosShiftSchema>;

export const POS_PAYMENT_METHODS = [
  "cash", "card_terminal", "stripe_terminal", "vipps_qr",
  "apple_pay", "google_pay", "gift_card", "invoice",
] as const;
export type PosPaymentMethod = (typeof POS_PAYMENT_METHODS)[number];

export const posTransactions = pgTable("pos_transactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  shiftId: varchar("shift_id").notNull(),
  terminalId: varchar("terminal_id").notNull(),
  orderId: varchar("order_id"),                    // -> orders.id
  refundOfId: varchar("refund_of_id"),             // -> pos_transactions.id (negativ)
  paymentMethod: text("payment_method").notNull(),
  amountOre: integer("amount_ore").notNull(),       // positiv salg, negativ retur
  currency: text("currency").notNull().default("NOK"),
  // Linjer (sku, navn, pris_ore, antall, mva). Lagres som JSON for raskt
  // gjenbruk i kvitterings-PDF.
  lines: jsonb("lines").notNull().default(sql`'[]'::jsonb`),
  // Metadata: receipt_no, customer_email (for e-post-kvittering),
  // psp_payment_intent (Stripe Terminal pi_…), kortlast-4.
  metadata: jsonb("metadata"),
  // Task #2328 — idempotency-nøkkel fra PWA. Når en offline-tx synces
  // flere ganger (retry på flaky nett) bruker vi denne for ON CONFLICT
  // DO NOTHING og returnerer den eksisterende raden i stedet.
  clientUuid: text("client_uuid"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("pos_transactions_shift_idx").on(table.shiftId),
  index("pos_transactions_terminal_idx").on(table.terminalId),
  index("pos_transactions_order_idx").on(table.orderId),
  index("pos_transactions_created_idx").on(table.createdAt),
  uniqueIndex("pos_transactions_client_uuid_uq").on(table.clientUuid),
]);

export type PosTransaction = typeof posTransactions.$inferSelect;
export const insertPosTransactionSchema = createInsertSchema(posTransactions).omit({
  id: true, createdAt: true,
});
export type InsertPosTransaction = z.infer<typeof insertPosTransactionSchema>;
