// Task #450 — Lager-utvidelser: warehouses, transfers, bundles, PO, bulk-pris.
//
// Vi legger til et utvidet lagermotor-skjema oppå `product_inventory`
// (som fortsatt eier "totalt antall per SKU" via WooCommerce-synk). Disse
// nye tabellene styrer lokasjons-fordeling, kit/bundle-sammensetning,
// innkjøps-ordrer mot leverandør og audit-logg over justeringer.
//
// Skjemaet brukes både fra `inventory-service` (fasade) og fra de nye
// admin-rutene under `/api/admin/warehouses`, `/api/admin/inventory/...`,
// `/api/admin/bundles` og `/api/admin/purchase-orders`. Eksisterende
// `decrementStockForOrder`-flyt rører ikke disse tabellene direkte ennå —
// de aktiveres via egen mottak-/justering-flyt for at innføringen skal
// være trygg å rulle ut uten at standalone-decrement endrer adferd.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, index, jsonb, boolean, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { fronts } from "./fronts";

// ---------------------------------------------------------------------------
// Warehouses + per-warehouse stock
// ---------------------------------------------------------------------------

export const warehouses = pgTable("warehouses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  type: text("type").notNull().default("internal"),
  address: text("address"),
  city: text("city"),
  zipCode: text("zip_code"),
  country: text("country").default("NO"),
  isDefault: boolean("is_default").default(false).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  notes: text("notes"),
  // Task #717 — Front-tilhørighet for lager. Lar natt-rapporten splitte
  // lavt-lager-varsler per front i stedet for å rapportere alt på default-
  // fronten. Null = lager arves til default-fronten (bakoverkompatibelt).
  // ON DELETE SET NULL — sletting av en front skal ikke kaskadere til
  // selve warehouse-recorden; lageret faller tilbake til default-front.
  frontId: varchar("front_id").references(() => fronts.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("warehouses_active_idx").on(table.isActive),
  index("warehouses_front_idx").on(table.frontId),
]);

export const insertWarehouseSchema = createInsertSchema(warehouses).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWarehouse = z.infer<typeof insertWarehouseSchema>;
export type Warehouse = typeof warehouses.$inferSelect;

export const stockPerWarehouse = pgTable("stock_per_warehouse", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  warehouseId: varchar("warehouse_id").notNull().references(() => warehouses.id, { onDelete: "cascade" }),
  sku: text("sku").notNull(),
  quantity: integer("quantity").notNull().default(0),
  reserved: integer("reserved").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("stock_per_warehouse_wh_sku_uq").on(table.warehouseId, table.sku),
  index("stock_per_warehouse_sku_idx").on(table.sku),
]);

export type StockPerWarehouse = typeof stockPerWarehouse.$inferSelect;

// ---------------------------------------------------------------------------
// Stock transfers between warehouses
// ---------------------------------------------------------------------------
//
// Status-livssyklus:
//   draft -> in_transit -> received (eller cancelled)
// Lagerbevegelser bokføres ved `received` (helt-mottak) eller per linje.

export const stockTransfers = pgTable("stock_transfers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  reference: text("reference").notNull().unique(),
  fromWarehouseId: varchar("from_warehouse_id").notNull().references(() => warehouses.id),
  toWarehouseId: varchar("to_warehouse_id").notNull().references(() => warehouses.id),
  status: text("status").notNull().default("draft"),
  notes: text("notes"),
  createdBy: text("created_by"),
  shippedAt: timestamp("shipped_at"),
  receivedAt: timestamp("received_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("stock_transfers_status_idx").on(table.status),
  index("stock_transfers_from_idx").on(table.fromWarehouseId),
  index("stock_transfers_to_idx").on(table.toWarehouseId),
]);

export const insertStockTransferSchema = createInsertSchema(stockTransfers).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertStockTransfer = z.infer<typeof insertStockTransferSchema>;
export type StockTransfer = typeof stockTransfers.$inferSelect;

export const stockTransferItems = pgTable("stock_transfer_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  transferId: varchar("transfer_id").notNull().references(() => stockTransfers.id, { onDelete: "cascade" }),
  sku: text("sku").notNull(),
  quantity: integer("quantity").notNull(),
  receivedQuantity: integer("received_quantity").default(0).notNull(),
}, (table) => [
  index("stock_transfer_items_transfer_idx").on(table.transferId),
]);

export type StockTransferItem = typeof stockTransferItems.$inferSelect;

// ---------------------------------------------------------------------------
// Bundles / kits
// ---------------------------------------------------------------------------
//
// Et bundle er et "produkt" (egen SKU) som ved bestilling trekker fra flere
// underliggende komponent-SKU-er. Komponentene må være lagerførte separat.

export const bundles = pgTable("bundles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bundleSku: text("bundle_sku").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  status: text("status").notNull().default("active"),
  priceOre: integer("price_ore"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("bundles_status_idx").on(table.status),
]);

export const insertBundleSchema = createInsertSchema(bundles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBundle = z.infer<typeof insertBundleSchema>;
export type Bundle = typeof bundles.$inferSelect;

export const bundleComponents = pgTable("bundle_components", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bundleId: varchar("bundle_id").notNull().references(() => bundles.id, { onDelete: "cascade" }),
  componentSku: text("component_sku").notNull(),
  quantity: integer("quantity").notNull().default(1),
}, (table) => [
  uniqueIndex("bundle_components_bundle_sku_uq").on(table.bundleId, table.componentSku),
  index("bundle_components_component_idx").on(table.componentSku),
]);

export type BundleComponent = typeof bundleComponents.$inferSelect;

// Task #938 — Per-komponent klikk-logg for bundles. Storefront emitter
// `product_click` med `source: bundle_component` og `bundleId` /
// `componentSku` i payloaden; vi lagrer en rad per klikk så admin kan
// vise siste 30 dager med klikk-fordeling per komponent i en bundle.
export const bundleComponentClicks = pgTable("bundle_component_clicks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bundleId: varchar("bundle_id").notNull(),
  bundleSku: text("bundle_sku"),
  componentSku: text("component_sku").notNull(),
  productId: varchar("product_id"),
  url: text("url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("bundle_component_clicks_bundle_idx").on(table.bundleId, table.createdAt),
  index("bundle_component_clicks_component_idx").on(table.componentSku),
  index("bundle_component_clicks_created_idx").on(table.createdAt),
]);

export type BundleComponentClick = typeof bundleComponentClicks.$inferSelect;

// ---------------------------------------------------------------------------
// Purchase orders mot leverandør
// ---------------------------------------------------------------------------

export const purchaseOrders = pgTable("purchase_orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  poNumber: text("po_number").notNull().unique(),
  supplierName: text("supplier_name").notNull(),
  supplierEmail: text("supplier_email"),
  supplierContact: text("supplier_contact"),
  warehouseId: varchar("warehouse_id").references(() => warehouses.id),
  status: text("status").notNull().default("draft"),
  // 'draft' | 'sent' | 'partially_received' | 'received' | 'cancelled'
  expectedDelivery: timestamp("expected_delivery"),
  totalOre: integer("total_ore").default(0).notNull(),
  currency: text("currency").default("NOK").notNull(),
  notes: text("notes"),
  createdBy: text("created_by"),
  sentAt: timestamp("sent_at"),
  closedAt: timestamp("closed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("purchase_orders_status_idx").on(table.status),
  index("purchase_orders_warehouse_idx").on(table.warehouseId),
  index("purchase_orders_expected_idx").on(table.expectedDelivery),
]);

export const insertPurchaseOrderSchema = createInsertSchema(purchaseOrders).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPurchaseOrder = z.infer<typeof insertPurchaseOrderSchema>;
export type PurchaseOrder = typeof purchaseOrders.$inferSelect;

export const purchaseOrderLines = pgTable("purchase_order_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  purchaseOrderId: varchar("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  sku: text("sku").notNull(),
  productName: text("product_name").notNull(),
  quantity: integer("quantity").notNull(),
  receivedQuantity: integer("received_quantity").default(0).notNull(),
  unitPriceOre: integer("unit_price_ore").default(0).notNull(),
}, (table) => [
  index("po_lines_po_idx").on(table.purchaseOrderId),
  index("po_lines_sku_idx").on(table.sku),
]);

export type PurchaseOrderLine = typeof purchaseOrderLines.$inferSelect;

export const poReceipts = pgTable("po_receipts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  purchaseOrderId: varchar("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  receivedAt: timestamp("received_at").defaultNow().notNull(),
  receivedBy: text("received_by"),
  warehouseId: varchar("warehouse_id").references(() => warehouses.id),
  notes: text("notes"),
  // Per-line received: [{ lineId, sku, quantity }]
  lines: jsonb("lines").$type<Array<{ lineId: string; sku: string; quantity: number }>>().default(sql`'[]'::jsonb`).notNull(),
}, (table) => [
  index("po_receipts_po_idx").on(table.purchaseOrderId),
  index("po_receipts_received_idx").on(table.receivedAt),
]);

export type PoReceipt = typeof poReceipts.$inferSelect;

// ---------------------------------------------------------------------------
// Stock adjustments — audit logg for "hvem-hva-når" (tellinger, manuell juster)
// ---------------------------------------------------------------------------

export const stockAdjustments = pgTable("stock_adjustments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  warehouseId: varchar("warehouse_id").references(() => warehouses.id),
  sku: text("sku").notNull(),
  delta: integer("delta").notNull(),
  reason: text("reason").notNull(), // 'count', 'damage', 'transfer_in', 'transfer_out', 'po_receipt', 'manual'
  reference: text("reference"), // e.g. PO-123 / TR-456
  notes: text("notes"),
  performedBy: text("performed_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("stock_adjustments_sku_idx").on(table.sku),
  index("stock_adjustments_warehouse_idx").on(table.warehouseId),
  index("stock_adjustments_created_idx").on(table.createdAt),
]);

export type StockAdjustment = typeof stockAdjustments.$inferSelect;

// ---------------------------------------------------------------------------
// Task #1883 — Inventory event audit (rikere før/etter-snapshot).
// Ny tabell, parallelt med stock_adjustments. Skiller seg ved å lagre
// før/etter-quantity og før/etter-version slik at vi kan rekonstruere
// lager-tilstand på et gitt tidspunkt uten å summere alle delta fra
// start. stock_adjustments beholdes for bakover-kompatibilitet med
// eksisterende admin-vy.
// ---------------------------------------------------------------------------

export const inventoryEvent = pgTable("inventory_event", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  actor: text("actor"),
  sku: text("sku").notNull(),
  warehouseId: varchar("warehouse_id").references(() => warehouses.id),
  delta: integer("delta").notNull(),
  beforeQty: integer("before_qty"),
  afterQty: integer("after_qty"),
  beforeVersion: integer("before_version"),
  afterVersion: integer("after_version"),
  reason: text("reason").notNull(),
  reference: text("reference"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("inventory_event_sku_idx").on(table.sku),
  index("inventory_event_created_idx").on(table.createdAt),
  index("inventory_event_warehouse_idx").on(table.warehouseId),
]);

export type InventoryEvent = typeof inventoryEvent.$inferSelect;

// ---------------------------------------------------------------------------
// Bulk price imports — historikk + diff-preview
// ---------------------------------------------------------------------------

export const bulkPriceImports = pgTable("bulk_price_imports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  filename: text("filename"),
  status: text("status").notNull().default("preview"), // 'preview' | 'applied' | 'cancelled'
  rowsTotal: integer("rows_total").default(0).notNull(),
  rowsChanged: integer("rows_changed").default(0).notNull(),
  rowsApplied: integer("rows_applied").default(0).notNull(),
  // Full diff: [{ sku, oldPriceOre, newPriceOre, productName }]
  diff: jsonb("diff").$type<Array<{
    sku: string;
    productName: string | null;
    oldPriceOre: number | null;
    newPriceOre: number | null;
  }>>().default(sql`'[]'::jsonb`).notNull(),
  createdBy: text("created_by"),
  appliedAt: timestamp("applied_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("bulk_price_imports_status_idx").on(table.status),
  index("bulk_price_imports_created_idx").on(table.createdAt),
]);

export type BulkPriceImport = typeof bulkPriceImports.$inferSelect;

// ---------------------------------------------------------------------------
// Bulk price import drafts — to-stegs flyt med eksplisitt confirm + rollback
// ---------------------------------------------------------------------------
//
// Task #1884 — `bulk_price_imports` mangler eksplisitt draft/confirm/rollback-
// separasjon (alle rader er enten "preview" eller "applied" og har ingen
// utløp eller forbindelse mellom forward- og reverse-import).
//
// `bulk_price_import_drafts`:
//   - status: 'draft' | 'applied' | 'expired' | 'cancelled' | 'reversed'
//   - file_hash: SHA-256 av kildefilen, hindrer dobbel-confirm av samme draft.
//   - expires_at: 24 timer etter opprettelse (cron rydder utgåtte drafts).
//   - applied_at: når confirm endelig kjørte SQL UPDATE-ene.
//   - reverses_id: peker på den opprinnelige draften som denne ruller tilbake
//     (NULL for vanlige drafts; satt for reverse-drafts).
//   - rollback_until: 7 dager etter applied; etter dette nektes rollback.

export interface BulkPriceDiffEntry {
  sku: string;
  productName: string | null;
  oldPriceOre: number | null;
  newPriceOre: number | null;
  // Klassifisering for gruppering i UI:
  //   'increase' — pris opp
  //   'decrease' — pris ned
  //   'new'      — SKU har ikke tidligere pris i product_inventory
  //   'unknown'  — SKU finnes ikke i product_inventory (kan ikke oppdateres)
  //   'unchanged' — pris uendret (vises ikke i confirm-modal, men telles)
  kind: "increase" | "decrease" | "new" | "unknown" | "unchanged";
}

export const bulkPriceImportDrafts = pgTable("bulk_price_import_drafts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  filename: text("filename"),
  fileHash: text("file_hash"),
  status: text("status").notNull().default("draft"),
  rowsTotal: integer("rows_total").default(0).notNull(),
  rowsChanged: integer("rows_changed").default(0).notNull(),
  rowsApplied: integer("rows_applied").default(0).notNull(),
  diff: jsonb("diff").$type<BulkPriceDiffEntry[]>().default(sql`'[]'::jsonb`).notNull(),
  createdBy: text("created_by"),
  expiresAt: timestamp("expires_at"),
  appliedAt: timestamp("applied_at"),
  rollbackUntil: timestamp("rollback_until"),
  reversesId: varchar("reverses_id"),
  reversedById: varchar("reversed_by_id"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("bulk_price_import_drafts_status_idx").on(table.status),
  index("bulk_price_import_drafts_created_idx").on(table.createdAt),
  index("bulk_price_import_drafts_expires_idx").on(table.expiresAt),
]);

export type BulkPriceImportDraft = typeof bulkPriceImportDrafts.$inferSelect;
