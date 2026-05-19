// Task #2790 — Kjøkken-skjerm for forhåndsbestilte retter.
//
// Restaurant-forhåndsbestillinger knyttet (valgfritt) til en booking, slik
// at kokken kan se hva som skal lages pr ankomst-tid og sette status
// (venter → i_gang → klar → servert). En enkel kø-tabell — meny-detaljer
// (navn, kategori) lagres som denormaliserte snapshot i `items` slik at
// kjøkken-visningen er selv-bærende uten join mot produkt-katalogen.
//
// Status pushes via realtime-broen `restaurant-kitchen-realtime.ts`.

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const restaurantKitchenOrders = pgTable(
  "restaurant_kitchen_orders",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    frontId: varchar("front_id"),
    bookingId: varchar("booking_id"),
    tableLabel: text("table_label").notNull(),
    guests: integer("guests").notNull().default(0),
    // Ankomst-tidspunkt (UTC timestamp). Brukes til å gruppere pr tid og
    // filtrere på dagen.
    arrivalAt: timestamp("arrival_at").notNull(),
    // venter | i_gang | klar | servert
    status: text("status").notNull().default("venter"),
    // Denormalisert liste av retter: [{ name, category, quantity, note? }]
    items: jsonb("items").notNull().default(sql`'[]'::jsonb`),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("rest_kitchen_tenant_arrival_idx").on(t.tenantId, t.arrivalAt),
    index("rest_kitchen_status_idx").on(t.status),
    index("rest_kitchen_booking_idx").on(t.bookingId),
  ],
);

export const KITCHEN_ORDER_STATUSES = [
  "venter",
  "i_gang",
  "klar",
  "servert",
] as const;
export type KitchenOrderStatus = (typeof KITCHEN_ORDER_STATUSES)[number];

export const kitchenOrderItemSchema = z.object({
  name: z.string().min(1),
  category: z.string().optional().nullable(),
  quantity: z.number().int().min(1).max(99),
  note: z.string().optional().nullable(),
});
export type KitchenOrderItem = z.infer<typeof kitchenOrderItemSchema>;

export const insertRestaurantKitchenOrderSchema = createInsertSchema(
  restaurantKitchenOrders,
).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertRestaurantKitchenOrder = z.infer<
  typeof insertRestaurantKitchenOrderSchema
>;
export type RestaurantKitchenOrder = typeof restaurantKitchenOrders.$inferSelect;
