// Task #2302 — Multi-channel salg.
//
// Datamodell for å selge samme katalog på mange kanaler: Google Shopping,
// Meta Commerce, Amazon, eBay, Etsy, TikTok Shop, Pinterest, fysisk POS.
// Tenanter administrerer produkter, lager og priser ett sted. Hver kanal-
// adapter (server/services/channels/*) leser denne tabellen for å vite
// hva som skal synkes.
//
// Hierarki:
//   channels                       — én rad per koblet kanal pr. tenant/front
//   product_channel_assignments    — hvilke produkter som er publisert hvor
//   channel_inventory_levels       — speilet lager pr. kanal/SKU
//   channel_orders                 — innkomne ordre fra kanaler (før mapping
//                                    til intern `orders`-tabell)
//   channel_sync_jobs              — audit-logg over hver sync-kjøring

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, index, uniqueIndex, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const CHANNEL_TYPES = [
  "google_shopping",
  "meta_commerce",
  "amazon",
  "ebay",
  "etsy",
  "komplett",
  "tiktok_shop",
  "pinterest",
  "pos",
  "live_shopping",
  "bambuser",
] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

export const CHANNEL_STATUSES = ["inactive", "active", "error", "pending_setup"] as const;
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

export const channels = pgTable("channels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  // Optional front anchor (NULL = tenant-wide). Brukes f.eks. for å la
  // hver storefront ha egen Google Merchant-konto, eller for å peke en
  // POS-terminal mot én bestemt nettbutikk.
  frontId: varchar("front_id"),
  type: text("type").notNull(),                 // CHANNEL_TYPES
  name: text("name").notNull(),                 // "Ditt Produkt – Google Shopping NO"
  status: text("status").notNull().default("pending_setup"),
  // Ikke-hemmelig konfig (merchant_id, marketplace_id, region, kategori-
  // mappinger, default lager, prislister, …). Hemmeligheter (API-keys,
  // refresh tokens) lagres i `connector_secrets` med matchende connectorId.
  settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
  // Public-feed slug for kanaler som eksponeres som signert URL
  // (Google Shopping XML, Meta Catalog CSV, lokal-lager-feed). NULL for
  // pull/push-kanaler (Amazon, eBay …).
  feedSlug: text("feed_slug"),
  feedSigningSecret: text("feed_signing_secret"),
  lastSyncAt: timestamp("last_sync_at"),
  lastSyncError: text("last_sync_error"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("channels_tenant_idx").on(table.tenantId),
  index("channels_type_idx").on(table.type),
  index("channels_status_idx").on(table.status),
  uniqueIndex("channels_tenant_type_name_uq").on(table.tenantId, table.type, table.name),
  uniqueIndex("channels_feed_slug_uq").on(table.feedSlug),
]);

export const insertChannelSchema = createInsertSchema(channels).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastSyncAt: true,
  lastSyncError: true,
  feedSigningSecret: true,
});
export type InsertChannel = z.infer<typeof insertChannelSchema>;
export type Channel = typeof channels.$inferSelect;

// =====================================================================
// product_channel_assignments — hvilke produkter er publisert i hvilken
// kanal. `channelSku` lar oss lagre kanal-spesifikk SKU/ASIN/listing-id
// uten å forurense produkt-master. `channelStatus` speiler kanalens
// publish-status (active|paused|rejected|pending_review|removed).
// =====================================================================
export const productChannelAssignments = pgTable("product_channel_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  channelId: varchar("channel_id").notNull(),
  productId: varchar("product_id").notNull(),
  channelSku: text("channel_sku"),
  channelListingId: text("channel_listing_id"),    // ASIN, eBay item-id, …
  channelStatus: text("channel_status").notNull().default("pending"),
  // Per-kanal pris-overstyring (i ØRE). NULL = bruk produktets ordinære pris.
  priceOverrideOre: integer("price_override_ore"),
  // Per-kanal kategori-mapping (Google taxonomy, Amazon Browse Node, …).
  categoryMapping: text("category_mapping"),
  lastSyncedAt: timestamp("last_synced_at"),
  lastError: text("last_error"),
  // Task #2455 — Når Amazon/Google avviser en oppføring lagrer vi en
  // menneskelig forklaring (årsak fra plattformen) her, og når admin
  // sist ble varslet via e-post i `rejectionNotifiedAt`. Når statusen
  // går tilbake til `active` nullstilles begge så et nytt avvik trigger
  // varsel på nytt.
  rejectionReason: text("rejection_reason"),
  rejectionNotifiedAt: timestamp("rejection_notified_at"),
  // Task #2724 — Tidsstempelet for når en avvisning FØRSTE gang ble
  // observert (uavhengig av om varsel er sendt). Brukes av det daglige
  // sammendraget for å skille "nye siste 24t" fra "fortsatt avvist fra
  // før". Nullstilles sammen med rejectionReason når oppføringen kommer
  // tilbake til active.
  rejectedFirstSeenAt: timestamp("rejected_first_seen_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("product_channel_assignments_uq").on(table.channelId, table.productId),
  index("product_channel_assignments_product_idx").on(table.productId),
  index("product_channel_assignments_channel_idx").on(table.channelId),
  index("product_channel_assignments_status_idx").on(table.channelStatus),
]);

export const insertProductChannelAssignmentSchema = createInsertSchema(productChannelAssignments).omit({
  id: true, createdAt: true, updatedAt: true, lastSyncedAt: true, lastError: true,
});
export type InsertProductChannelAssignment = z.infer<typeof insertProductChannelAssignmentSchema>;
export type ProductChannelAssignment = typeof productChannelAssignments.$inferSelect;

// =====================================================================
// channel_inventory_levels — speilet lager pr. kanal/SKU. Brukes til å
// se hva kanalen "tror" lageret er, slik at vi kan oppdage drift mellom
// vår sannhet (warehouses) og kanalens cache.
// =====================================================================
export const channelInventoryLevels = pgTable("channel_inventory_levels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  channelId: varchar("channel_id").notNull(),
  sku: text("sku").notNull(),
  quantity: integer("quantity").notNull().default(0),
  reservedQuantity: integer("reserved_quantity").notNull().default(0),
  lastSyncedAt: timestamp("last_synced_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("channel_inventory_levels_uq").on(table.channelId, table.sku),
  index("channel_inventory_levels_channel_idx").on(table.channelId),
]);

export type ChannelInventoryLevel = typeof channelInventoryLevels.$inferSelect;

// =====================================================================
// channel_orders — innkomne ordrer fra kanaler. Lagres rått først, så
// mappes til intern `orders.id` av `channel-router`-en. `rawPayload`
// beholdes for replay/debugging.
// =====================================================================
export const channelOrders = pgTable("channel_orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  channelId: varchar("channel_id").notNull(),
  channelOrderId: text("channel_order_id").notNull(),  // Amazon order-id, eBay order-id, …
  internalOrderId: varchar("internal_order_id"),       // -> orders.id når mappet
  status: text("status").notNull().default("received"), // received|processing|fulfilled|cancelled|failed
  amountOre: integer("amount_ore"),
  currency: text("currency"),
  customerEmail: text("customer_email"),
  rawPayload: jsonb("raw_payload").notNull(),
  lastError: text("last_error"),
  receivedAt: timestamp("received_at").defaultNow().notNull(),
  processedAt: timestamp("processed_at"),
}, (table) => [
  uniqueIndex("channel_orders_dedupe_uq").on(table.channelId, table.channelOrderId),
  index("channel_orders_channel_idx").on(table.channelId),
  index("channel_orders_status_idx").on(table.status),
  index("channel_orders_received_idx").on(table.receivedAt),
]);

export type ChannelOrder = typeof channelOrders.$inferSelect;

// =====================================================================
// channel_sync_jobs — én rad pr. sync-kjøring (manuell eller scheduler).
// `type` = products|inventory|prices|orders|feed_rebuild.
// =====================================================================
export const CHANNEL_SYNC_TYPES = ["products", "inventory", "prices", "orders", "feed_rebuild"] as const;
export type ChannelSyncType = (typeof CHANNEL_SYNC_TYPES)[number];

export const channelSyncJobs = pgTable("channel_sync_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  channelId: varchar("channel_id").notNull(),
  type: text("type").notNull(),
  status: text("status").notNull().default("running"), // running|completed|failed
  itemsProcessed: integer("items_processed").notNull().default(0),
  itemsFailed: integer("items_failed").notNull().default(0),
  errors: jsonb("errors"),
  message: text("message"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
}, (table) => [
  index("channel_sync_jobs_channel_idx").on(table.channelId),
  index("channel_sync_jobs_type_idx").on(table.type),
  index("channel_sync_jobs_started_idx").on(table.startedAt),
]);

export type ChannelSyncJob = typeof channelSyncJobs.$inferSelect;
