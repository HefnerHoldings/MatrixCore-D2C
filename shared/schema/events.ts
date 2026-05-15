// Task #2298 — Event-billetter med QR + sesongspass.
//
// Tabeller:
//   - events           → eventer med start/slutt + maks-kapasitet
//   - ticket_types     → billett-typer (standard/VIP/tidlig-fugl)
//   - tickets          → utstedte billetter med QR-token + scan-status
//   - season_passes    → sesongspass / abonnements-medlemskap
//
// Pris-felter (`priceOre`) er ØRE.
// QR-koden er en signert/random token lagret i `qrToken`. Klienten
// bygger selve QR-bildet (data-URL eller SVG) ut fra denne strengen.

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  boolean,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// events
// =====================================================================
export const events = pgTable(
  "events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    frontId: varchar("front_id"),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    venueName: text("venue_name"),
    venueAddress: text("venue_address"),
    startsAt: timestamp("starts_at").notNull(),
    endsAt: timestamp("ends_at").notNull(),
    capacity: integer("capacity").notNull().default(0),
    status: text("status").notNull().default("draft"), // draft | published | cancelled | completed
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("events_tenant_slug_uq").on(t.tenantId, t.slug),
    index("events_tenant_idx").on(t.tenantId),
    index("events_front_idx").on(t.frontId),
    index("events_status_idx").on(t.status),
    index("events_starts_at_idx").on(t.startsAt),
  ],
);
export const insertEventSchema = createInsertSchema(events).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertEvent = z.infer<typeof insertEventSchema>;
export type Event = typeof events.$inferSelect;

// =====================================================================
// ticket_types — kategorier av billetter pr event.
// `soldQuantity` oppdateres ved kjøp; `maxQuantity` 0 = ubegrenset.
// =====================================================================
export const ticketTypes = pgTable(
  "ticket_types",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    eventId: varchar("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    priceOre: integer("price_ore").notNull().default(0),
    maxQuantity: integer("max_quantity").notNull().default(0),
    soldQuantity: integer("sold_quantity").notNull().default(0),
    salesOpenAt: timestamp("sales_open_at"),
    salesCloseAt: timestamp("sales_close_at"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("ticket_types_event_idx").on(t.eventId)],
);
export const insertTicketTypeSchema = createInsertSchema(ticketTypes).omit({
  id: true,
  createdAt: true,
  soldQuantity: true,
});
export type InsertTicketType = z.infer<typeof insertTicketTypeSchema>;
export type TicketType = typeof ticketTypes.$inferSelect;

// =====================================================================
// tickets — utstedte billetter med QR-token.
// =====================================================================
export const tickets = pgTable(
  "tickets",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    ticketTypeId: varchar("ticket_type_id")
      .notNull()
      .references(() => ticketTypes.id),
    eventId: varchar("event_id")
      .notNull()
      .references(() => events.id),
    customerId: varchar("customer_id"),
    holderName: text("holder_name").notNull(),
    holderEmail: text("holder_email").notNull(),
    qrToken: text("qr_token").notNull(),
    status: text("status").notNull().default("valid"), // valid | scanned | refunded | cancelled
    scannedAt: timestamp("scanned_at"),
    scannedByUserId: varchar("scanned_by_user_id"),
    seasonPassId: varchar("season_pass_id"),
    pricePaidOre: integer("price_paid_ore").notNull().default(0),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("tickets_qr_token_uq").on(t.qrToken),
    index("tickets_event_idx").on(t.eventId),
    index("tickets_type_idx").on(t.ticketTypeId),
    index("tickets_customer_idx").on(t.customerId),
    index("tickets_status_idx").on(t.status),
    index("tickets_payment_intent_idx").on(t.stripePaymentIntentId),
  ],
);
export const insertTicketSchema = createInsertSchema(tickets).omit({
  id: true,
  createdAt: true,
  scannedAt: true,
  scannedByUserId: true,
});
export type InsertTicket = z.infer<typeof insertTicketSchema>;
export type Ticket = typeof tickets.$inferSelect;

// =====================================================================
// season_passes — sesongspass / abonnements-medlemskap.
// `includedEventFilter` kan f.eks. være { category: "yoga" } eller en
// liste { eventIds: [...] } — tolkes av tickets-utsteder.
// =====================================================================
export const seasonPasses = pgTable(
  "season_passes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    customerId: varchar("customer_id").notNull(),
    name: text("name").notNull(),
    validFrom: timestamp("valid_from").notNull(),
    validTo: timestamp("valid_to").notNull(),
    includedEventFilter: jsonb("included_event_filter")
      .notNull()
      .default(sql`'{}'::jsonb`),
    pricePaidOre: integer("price_paid_ore").notNull().default(0),
    status: text("status").notNull().default("active"), // active | expired | cancelled
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("season_passes_tenant_idx").on(t.tenantId),
    index("season_passes_customer_idx").on(t.customerId),
    index("season_passes_status_idx").on(t.status),
  ],
);
export const insertSeasonPassSchema = createInsertSchema(seasonPasses).omit({
  id: true,
  createdAt: true,
});
export type InsertSeasonPass = z.infer<typeof insertSeasonPassSchema>;
export type SeasonPass = typeof seasonPasses.$inferSelect;
