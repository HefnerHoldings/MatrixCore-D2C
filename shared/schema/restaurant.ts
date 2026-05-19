// Task #2789 — Restaurant-booking: bord-velger + forhåndsbestilt meny.
//
// Tabeller:
//   - restaurant_tables             → fysiske bord pr (tenant, front, service)
//   - restaurant_menu_items         → meny-katalog pr (tenant, front, service)
//   - booking_menu_preorders        → linjer pr booking (rett-id, antall, notat)
//
// `bookings` får i tillegg `table_id`, `party_size`, `seating_minutes`
// (se shared/schema/booking.ts — Task #2789-felter).
//
// Pris-felter er ØRE.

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
import { services, bookings } from "./booking";

// =====================================================================
// restaurant_tables — én rad pr fysisk bord i restaurantsalen.
// `x`/`y` er prosent-koordinater (0-100) for plassering i sal-planen.
// =====================================================================
export const restaurantTables = pgTable(
  "restaurant_tables",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    frontId: varchar("front_id"),
    serviceId: varchar("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    seats: integer("seats").notNull().default(2),
    shape: text("shape").notNull().default("rund"), // rund | rektangel | kvadrat
    posX: integer("pos_x").notNull().default(0),
    posY: integer("pos_y").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("restaurant_tables_service_idx").on(t.serviceId),
    index("restaurant_tables_tenant_idx").on(t.tenantId),
    uniqueIndex("restaurant_tables_service_name_uq").on(t.serviceId, t.name),
  ],
);
export const insertRestaurantTableSchema = createInsertSchema(restaurantTables).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertRestaurantTable = z.infer<typeof insertRestaurantTableSchema>;
export type RestaurantTable = typeof restaurantTables.$inferSelect;

// =====================================================================
// restaurant_menu_items — meny pr service. `allergens` er fri-tekst-array.
// =====================================================================
export const restaurantMenuItems = pgTable(
  "restaurant_menu_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    frontId: varchar("front_id"),
    serviceId: varchar("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    priceOre: integer("price_ore").notNull().default(0),
    category: text("category").notNull().default("hovedrett"),
    allergens: jsonb("allergens").notNull().default(sql`'[]'::jsonb`),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("restaurant_menu_service_idx").on(t.serviceId),
    index("restaurant_menu_tenant_idx").on(t.tenantId),
    uniqueIndex("restaurant_menu_service_slug_uq").on(t.serviceId, t.slug),
  ],
);
export const insertRestaurantMenuItemSchema = createInsertSchema(restaurantMenuItems).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertRestaurantMenuItem = z.infer<typeof insertRestaurantMenuItemSchema>;
export type RestaurantMenuItem = typeof restaurantMenuItems.$inferSelect;

// =====================================================================
// booking_menu_preorders — én rad pr forhåndsbestilt rett på en booking.
// `unitPriceOre` + `snapshotName` fryses ved insert så historikken
// ikke endrer seg når menyen oppdateres senere.
// =====================================================================
export const bookingMenuPreorders = pgTable(
  "booking_menu_preorders",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    bookingId: varchar("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    menuItemId: varchar("menu_item_id")
      .notNull()
      .references(() => restaurantMenuItems.id),
    qty: integer("qty").notNull().default(1),
    note: text("note"),
    unitPriceOre: integer("unit_price_ore").notNull().default(0),
    snapshotName: text("snapshot_name").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("booking_menu_preorders_booking_idx").on(t.bookingId),
    index("booking_menu_preorders_item_idx").on(t.menuItemId),
  ],
);
export const insertBookingMenuPreorderSchema = createInsertSchema(bookingMenuPreorders).omit({
  id: true,
  createdAt: true,
});
export type InsertBookingMenuPreorder = z.infer<typeof insertBookingMenuPreorderSchema>;
export type BookingMenuPreorder = typeof bookingMenuPreorders.$inferSelect;
