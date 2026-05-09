// Task #1963 — Rabatt R-1.
//
// Egen modul for `discount_codes` + det nye `discount_code_uses`-sporet
// som lar oss:
//   1. Refund-aware telleverk:        en rad per innløsning, status
//      (`active`/`refunded`/`cancelled`) styrer om koden er forbrukt.
//   2. `maxUsesPerCustomer`-håndhevelse: vi teller aktive innløsninger
//      pr. kunde (id, ellers e-post/telefon-fallback for gjest).
//   3. Admin-revisjon: nøyaktig hvilke ordrer som har brukt hver kode.
//
// Tabellen er flyttet ut av `system.ts` for konvensjons-ryddighet —
// `system.ts` re-eksporterer fortsatt symbolene så ingen import-stier
// brekker.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const discountCodes = pgTable("discount_codes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: text("code").notNull(),
  description: text("description"),
  discountType: text("discount_type").notNull().default("percentage"),
  discountValue: integer("discount_value").notNull().default(0),
  minOrderValue: integer("min_order_value").default(0),
  maxUses: integer("max_uses"),
  maxUsesPerCustomer: integer("max_uses_per_customer").default(1),
  usesCount: integer("uses_count").notNull().default(0),
  startsAt: timestamp("starts_at"),
  expiresAt: timestamp("expires_at"),
  isActive: boolean("is_active").notNull().default(true),
  stackable: boolean("stackable").notNull().default(false),
  channels: text("channels").array().default(sql`'{}'::text[]`),
  audience: text("audience"),
  // Målretting: front + scope. frontId=null betyr alle fronter.
  // scope: 'all' | 'products' | 'categories'. scopeIds er produkt- eller kategori-IDer.
  frontId: varchar("front_id"),
  scope: text("scope").notNull().default("all"),
  scopeIds: text("scope_ids").array().default(sql`'{}'::text[]`),
  createdByUserId: varchar("created_by_user_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("discount_codes_code_idx").on(table.code),
  index("discount_codes_active_idx").on(table.isActive, table.expiresAt),
  index("discount_codes_front_idx").on(table.frontId),
]);

export const insertDiscountCodeSchema = createInsertSchema(discountCodes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  usesCount: true,
});
export type InsertDiscountCode = z.infer<typeof insertDiscountCodeSchema>;
export type DiscountCode = typeof discountCodes.$inferSelect;

// Task #1963 — Per-innløsning audit + refund-aware telleverk.
//
// Én rad pr. faktisk innløsning ved checkout. `status` styres av
// ordre-livssyklusen: settes til `refunded` eller `cancelled` når
// ordren går til refund/cancel, og bare `active`-rader teller mot
// `maxUses` / `maxUsesPerCustomer`. `customer_email_norm` /
// `customer_phone_norm` snapshot-es slik at gjeste-kjøp uten
// `customer_id` likevel kan håndheves pr. unik kunde.
export const DISCOUNT_CODE_USE_STATUSES = ["active", "refunded", "cancelled"] as const;
export type DiscountCodeUseStatus = (typeof DISCOUNT_CODE_USE_STATUSES)[number];

export const discountCodeUses = pgTable("discount_code_uses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  discountCodeId: varchar("discount_code_id").notNull().references(() => discountCodes.id, { onDelete: "cascade" }),
  orderId: varchar("order_id").notNull(),
  customerId: varchar("customer_id"),
  customerEmailNorm: text("customer_email_norm"),
  customerPhoneNorm: text("customer_phone_norm"),
  frontId: varchar("front_id"),
  amountOre: integer("amount_ore").notNull().default(0),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  refundedAt: timestamp("refunded_at"),
}, (table) => [
  // Én rad pr. (kode, ordre) — beskytter mot dobbel-innsetting hvis
  // pipelinen retries og ordre-id-en gjenbrukes.
  uniqueIndex("discount_code_uses_code_order_uidx").on(table.discountCodeId, table.orderId),
  index("discount_code_uses_code_status_idx").on(table.discountCodeId, table.status),
  index("discount_code_uses_customer_idx").on(table.customerId),
  index("discount_code_uses_email_idx").on(table.customerEmailNorm),
  index("discount_code_uses_phone_idx").on(table.customerPhoneNorm),
  index("discount_code_uses_order_idx").on(table.orderId),
]);

export const insertDiscountCodeUseSchema = createInsertSchema(discountCodeUses).omit({
  id: true,
  createdAt: true,
  refundedAt: true,
});
export type InsertDiscountCodeUse = z.infer<typeof insertDiscountCodeUseSchema>;
export type DiscountCodeUse = typeof discountCodeUses.$inferSelect;
