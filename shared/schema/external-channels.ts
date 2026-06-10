import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// external_sales_channels – tenantens oppkoblinger mot Amazon/eBay
// =====================================================================
export const EXTERNAL_CHANNEL_TYPES = ["amazon", "ebay"] as const;
export type ExternalChannelType = (typeof EXTERNAL_CHANNEL_TYPES)[number];

export const externalSalesChannels = pgTable("external_sales_channels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  type: text("type").notNull(), // "amazon" eller "ebay"
  name: text("name").notNull(), // f.eks. "Amazon DE", "eBay UK"
  
  // Kryptert eller ren JSONB avhengig av sikkerhetsmodell i prosjektet (for nå lagrer vi rett i jsonb)
  credentials: jsonb("credentials").default(sql`'{}'::jsonb`),
  syncSettings: jsonb("sync_settings").default(sql`'{}'::jsonb`),
  
  isActive: boolean("is_active").notNull().default(true),
  lastSyncedAt: timestamp("last_synced_at"),
  
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("esc_tenant_idx").on(t.tenantId),
  index("esc_type_idx").on(t.type),
]);

export const insertExternalChannelSchema = createInsertSchema(externalSalesChannels).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertExternalChannel = z.infer<typeof insertExternalChannelSchema>;
export type ExternalChannel = typeof externalSalesChannels.$inferSelect;

// =====================================================================
// external_channel_products – kobling mellom lokalt produkt og ekstern ID
// =====================================================================
export const externalChannelProducts = pgTable("external_channel_products", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  channelId: varchar("channel_id").notNull().references(() => externalSalesChannels.id, { onDelete: "cascade" }),
  productId: varchar("product_id").notNull(), // peker løst mot products.id i MatrixCore
  externalId: text("external_id"), // ASIN eller eBay Item ID
  
  status: text("status").notNull().default("pending"), // pending, published, error
  errorMessage: text("error_message"),
  
  lastSyncedAt: timestamp("last_synced_at"),
  
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("ecp_channel_idx").on(t.channelId),
  index("ecp_product_idx").on(t.productId),
  uniqueIndex("ecp_channel_product_uq").on(t.channelId, t.productId),
]);

export const insertExternalChannelProductSchema = createInsertSchema(externalChannelProducts).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertExternalChannelProduct = z.infer<typeof insertExternalChannelProductSchema>;
export type ExternalChannelProduct = typeof externalChannelProducts.$inferSelect;
