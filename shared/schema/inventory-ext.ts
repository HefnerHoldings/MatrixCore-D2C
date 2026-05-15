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
import { pgTable, text, varchar, timestamp, integer, index, jsonb, boolean, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { fronts } from "./fronts";
import { products } from "./intelligence";

// ---------------------------------------------------------------------------
// Task #1974 — Bundle-utvidelse (B-1).
// `kind` styrer hvordan bundlen skal renderes/sammensettes (B-4).
// `discountKind` + `discountValue` styrer pris-evaluatoren i
// `server/services/bundle-pricing.ts`. Verdi-tolkningen pr. kind:
//   - fixed_total              ⇒ `discountValue` = total pris (øre).
//   - percent_off_components   ⇒ `discountValue` = prosent (0–100).
//   - fixed_off_components     ⇒ `discountValue` = øre rabatt på sum av
//                                  komponent-priser.
//   - bxgy                     ⇒ `discountValue` = antall billigste gratis
//                                  (Buy X Get Y; Y leses som heltall).
// DB-håndheves via CHECK i `inventory-ext-ensure.ts`.
// ---------------------------------------------------------------------------
export const BUNDLE_KINDS = ["static", "dynamic", "seasonal", "gift_set"] as const;
export type BundleKind = (typeof BUNDLE_KINDS)[number];
export const bundleKindSchema = z.enum(BUNDLE_KINDS);

export const BUNDLE_DISCOUNT_KINDS = [
  "fixed_total",
  "percent_off_components",
  "fixed_off_components",
  "bxgy",
] as const;
export type BundleDiscountKind = (typeof BUNDLE_DISCOUNT_KINDS)[number];
export const bundleDiscountKindSchema = z.enum(BUNDLE_DISCOUNT_KINDS);

// ---------------------------------------------------------------------------
// Task #1969 — Transport-modus enum (delt mellom suppliers + purchaseOrders).
// DB-håndheves via CHECK-constraint i `inventory-ext-ensure.ts` (codebase
// bruker ikke pgEnum-typer for å unngå drizzle-kit ALTER TYPE-friksjon ved
// senere utvidelse). Speiles av `transportModeSchema` Zod-validator under,
// som rutene MÅ bruke ved create/update av PO-er og leverandører.
// ---------------------------------------------------------------------------

export const TRANSPORT_MODES = [
  "air_express",
  "air_freight",
  "sea_freight",
  "truck_eu",
] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];
export const transportModeSchema = z.enum(TRANSPORT_MODES);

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
  // Task #1969 — 3PL/multi-warehouse-fundament:
  //   isThreepl: er lageret operert av en ekstern 3PL-partner?
  //   threeplPartnerId: peker til `threepl_partners` (FK definert idempotent
  //     i ensure-skriptet for å unngå sirkulær Drizzle-introspeksjon ved
  //     `db:push`).
  //   servesCountries: ISO 3166-1 alpha-2-koder lageret betjener (NULL = arv
  //     fra default eller "alle"). Brukes av routing-engine i L-3.
  //   priority: lavere tall = høyere prioritet (default 100). Routing-engine
  //     velger lager med (a) dekker land, (b) har lager, (c) lavest priority.
  //   shipFrom*: overstyrer SHIPPING_FROM_*-env per lager. NULL = arv.
  isThreepl: boolean("is_3pl").default(false).notNull(),
  threeplPartnerId: varchar("threepl_partner_id"),
  // Task #2372 — Lønnsomhetsmotor: hvilken type fulfillment lageret tilbyr.
  // Brukes av Profit-Engine til å score frakt/COGS-komponenter etter metode.
  // Verdier: own_warehouse | third_party_3pl | dropship | cross_dock.
  fulfillmentKind: text("fulfillment_kind").notNull().default("own_warehouse"),
  servesCountries: text("serves_countries").array(),
  // Task #1971 — Postnummer-prefiks (lengste vinner) som lageret prefereres
  // for. NULL/tom = ingen postnumre-spesialisering. Lager med matchende
  // prefiks løftes foran lager som kun matcher land (innenfor stock-laget).
  // F.eks. ["0","1"] for Oslo-området når et eksternt lager skal ta sør-NO.
  servesPostalPrefixes: text("serves_postal_prefixes").array(),
  priority: integer("priority").default(100).notNull(),
  shipFromName: text("ship_from_name"),
  shipFromStreet: text("ship_from_street"),
  shipFromZip: text("ship_from_zip"),
  shipFromCity: text("ship_from_city"),
  shipFromCountry: text("ship_from_country"),
  shipFromEmail: text("ship_from_email"),
  shipFromPhone: text("ship_from_phone"),
  // Task #1973 — Lager-kapasitet (volum + vekt). Brukes til å varsle ved
  // PO-mottak / transfer-mottak når estimert tilgjengelig volum/vekt
  // overstiger lagerets kapasitet. NULL = ingen kapasitets-grense satt.
  capacityVolumeMl: integer("capacity_volume_ml"),
  capacityWeightG: integer("capacity_weight_g"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("warehouses_active_idx").on(table.isActive),
  index("warehouses_front_idx").on(table.frontId),
  index("warehouses_threepl_partner_idx").on(table.threeplPartnerId),
  index("warehouses_priority_idx").on(table.priority),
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
  // Task #1974 — Valgfri kobling til et "ekte" produkt i katalogen. Lar
  // bundlen vises som en variant av et hovedprodukt på storefronten (B-4)
  // uten at vi mister bundle-SKU-en som lager-trekker. ON DELETE SET NULL
  // så vi ikke kaskader-sletter bundles ved produkt-rydding.
  productId: varchar("product_id").references((): AnyPgColumn => products.id, { onDelete: "set null" }),
  // Bundle-variant — styrer rendering og hvilke regler scheduler/B-4 bruker.
  // CHECK i ensure-skriptet håndhever enum-verdiene.
  kind: text("kind").$type<BundleKind>().notNull().default("static"),
  // Tidsvindu for sesong/kampanje-bundles (B-3 scheduler flipper status
  // ved valid_from/valid_to). NULL = alltid gyldig.
  validFrom: timestamp("valid_from"),
  validTo: timestamp("valid_to"),
  // Rabatt-modell (se `BUNDLE_DISCOUNT_KINDS`-kommentaren for verdi-tolkning).
  discountKind: text("discount_kind").$type<BundleDiscountKind>(),
  discountValue: integer("discount_value"),
  imageUrl: text("image_url"),
  pickInstructions: text("pick_instructions"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("bundles_status_idx").on(table.status),
  index("bundles_product_idx").on(table.productId),
  index("bundles_kind_idx").on(table.kind),
  index("bundles_valid_from_idx").on(table.validFrom),
  index("bundles_valid_to_idx").on(table.validTo),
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
  // Task #1974 — FK til products. Etter backfill heves kolonnen til
  // NOT NULL via ensureInventoryExtTables() (betinget — kun når ingen
  // orphans finnes). FK er ON DELETE RESTRICT slik at admin ikke kan
  // slette et produkt som fortsatt er en bundle-komponent — bundlen må
  // ryddes først. Dette er strengere enn `bundles.product_id` (som er
  // SET NULL), men nødvendig fordi komponentene ER selve bundle-
  // strukturen.
  productId: varchar("product_id").references((): AnyPgColumn => products.id, { onDelete: "restrict" }),
  // Dynamiske bundles (kind=dynamic): valgfrie komponenter + bånd for
  // antall pr. komponent som kunden får velge. Static-bundles bruker
  // `quantity` (fast) og lar disse stå som default (false / 1 / 1).
  isOptional: boolean("is_optional").notNull().default(false),
  minQuantity: integer("min_quantity").notNull().default(1),
  maxQuantity: integer("max_quantity").notNull().default(1),
}, (table) => [
  uniqueIndex("bundle_components_bundle_sku_uq").on(table.bundleId, table.componentSku),
  index("bundle_components_component_idx").on(table.componentSku),
  index("bundle_components_product_idx").on(table.productId),
]);

export type BundleComponent = typeof bundleComponents.$inferSelect;

// Task #1974 — Variant-valg per komponent. Brukes av dynamic-bundles der
// kunden velger f.eks. "smak" eller "størrelse" pr. komponent. En rad
// representerer ett valg-alternativ; storefronten (B-4) viser dem som
// radio/select. Lager-trekk skjer mot `variantSku` når kunden har valgt.
export const bundleVariants = pgTable("bundle_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bundleComponentId: varchar("bundle_component_id").notNull().references(() => bundleComponents.id, { onDelete: "cascade" }),
  variantSku: text("variant_sku").notNull(),
  productId: varchar("product_id").references((): AnyPgColumn => products.id, { onDelete: "set null" }),
  label: text("label").notNull(),
  // Per-variant pris-justering (øre, kan være negativ). NULL = ingen
  // justering, bruk komponentens standard-pris. Pris-evaluatoren tar
  // hensyn til dette når kunden har valgt en spesifikk variant.
  priceAdjustmentOre: integer("price_adjustment_ore"),
  isDefault: boolean("is_default").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("bundle_variants_component_sku_uq").on(table.bundleComponentId, table.variantSku),
  index("bundle_variants_component_idx").on(table.bundleComponentId),
]);

export type BundleVariant = typeof bundleVariants.$inferSelect;

// Task #1974 — Audit-logg for bundle-mutasjoner. Vi bruker en dedikert
// tabell (ikke det generelle `audit_log`) fordi bundles har egen
// før/etter-diff-form og fordi B-2/B-3-tasks vil legge til rikere
// felt-spesifikk diff (komponenter inn/ut, status-flips fra scheduler).
// `action`: 'create' | 'update' | 'delete' | 'status_toggle'.
// `diff` lagres som JSONB med formen:
//   { before: {...}, after: {...}, changedFields: ["name","status",...] }
// Manglende `actor` betyr automatisk endring (scheduler/backfill).
export const bundleAuditLog = pgTable("bundle_audit_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bundleId: varchar("bundle_id").notNull(),
  bundleSku: text("bundle_sku"),
  action: text("action").notNull(),
  actor: text("actor"),
  diff: jsonb("diff").$type<{
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    changedFields?: string[];
  }>().default(sql`'{}'::jsonb`).notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("bundle_audit_log_bundle_idx").on(table.bundleId, table.createdAt),
  index("bundle_audit_log_action_idx").on(table.action),
  index("bundle_audit_log_created_idx").on(table.createdAt),
]);

export type BundleAuditLog = typeof bundleAuditLog.$inferSelect;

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
  // Task #1976 — Lar oss koble klikket til etterfølgende `cart_add` /
  // `purchase` via felles session_id (cookie-sesjon i Express). Brukes
  // av `getBundleFunnel` for å rangere komponent-klikk → kurv → kjøp.
  sessionId: varchar("session_id"),
  visitorHash: varchar("visitor_hash"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("bundle_component_clicks_bundle_idx").on(table.bundleId, table.createdAt),
  index("bundle_component_clicks_component_idx").on(table.componentSku),
  index("bundle_component_clicks_created_idx").on(table.createdAt),
  index("bundle_component_clicks_session_idx").on(table.sessionId),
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
  // Task #1969 — strukturert FK mot suppliers-katalog. Beholder
  // `supplierName/Email/Contact` for bakover-kompatibilitet (free-text PO-er
  // fra før katalogen eksisterte). Backfill setter `supplierId` på
  // eksisterende rader basert på supplierName.
  supplierId: varchar("supplier_id").references((): AnyPgColumn => suppliers.id, { onDelete: "set null" }),
  warehouseId: varchar("warehouse_id").references(() => warehouses.id),
  status: text("status").notNull().default("draft"),
  // 'draft' | 'sent' | 'partially_received' | 'received' | 'cancelled'
  // Task #1969 — transport- og toll-felter. NULL er gyldig for legacy-PO-er
  // og styres i UI som "ikke valgt". Routing/auto-PO-modul i L-4 fyller
  // disse automatisk basert på supplier-default + lead-time-vinduer.
  // Constrained via DB CHECK i `inventory-ext-ensure.ts` (codebase bruker
  // ikke pgEnum-typer for å unngå drizzle-kit ALTER TYPE-friksjon ved
  // utvidelse). Validering speiles av `transportModeSchema` Zod under.
  transportMode: text("transport_mode").$type<TransportMode>(),
  etd: timestamp("etd"), // estimated time of departure (fra leverandør)
  eta: timestamp("eta"), // estimated time of arrival (på lager)
  incoterm: text("incoterm"), // 'EXW' | 'FCA' | 'FOB' | 'CIF' | 'DDP' | ...
  customsValueOre: integer("customs_value_ore"),
  customsCurrency: text("customs_currency"),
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
  index("purchase_orders_supplier_idx").on(table.supplierId),
  index("purchase_orders_eta_idx").on(table.eta),
]);

export const insertPurchaseOrderSchema = createInsertSchema(purchaseOrders).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  // Speil DB-CHECK på purchase_orders.transport_mode — håndhev enum
  // også på API-grensen (ikke bare i DB).
  transportMode: transportModeSchema.nullish(),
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

// ---------------------------------------------------------------------------
// Task #1970 — Stykk-forecast per SKU per warehouse + ABC/XYZ.
// ---------------------------------------------------------------------------
//
// `demand_forecasts` lagrer den siste persisterte stykk-prognosen pr.
// (sku, warehouse_id, horizon). UNIQUE-indeks gjør UPSERT trivielt så
// daglig job kan kjøre idempotent. `warehouse_id = NULL` betyr "global"
// (sum av alle warehouses) — brukes både for fallback når SKU ikke har
// per-warehouse-fordeling og for et samlet katalog-bilde.
//
// `forecastP50` / `forecastP90` er per-dag prognose-bånd i stykk
// (ikke kroner) — én entry pr. dag i `forecastDates`. Modellen er den
// samme Holt-Winters-kjernen som `income-forecast.ts`, gjenbrukt via
// `server/services/demand-forecast.ts`. Histroisk daglig stykk-salg
// inkl. abo-bidrag lagres for transparens i UI/audit.

export const demandForecasts = pgTable("demand_forecasts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sku: text("sku").notNull(),
  // Null = global forecast på tvers av lagre.
  warehouseId: varchar("warehouse_id").references(() => warehouses.id, { onDelete: "cascade" }),
  horizonDays: integer("horizon_days").notNull().default(90),
  generatedAt: timestamp("generated_at").defaultNow().notNull(),
  modelVersion: text("model_version").notNull().default("holt-winters-v1"),
  // Historisk daglig etterspørsel i stykk (siste 90 dager) — for graf og audit.
  historyDates: jsonb("history_dates").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
  historyUnits: jsonb("history_units").$type<number[]>().default(sql`'[]'::jsonb`).notNull(),
  // Forecast-vindu.
  forecastDates: jsonb("forecast_dates").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
  forecastP50: jsonb("forecast_p50").$type<number[]>().default(sql`'[]'::jsonb`).notNull(),
  forecastP90: jsonb("forecast_p90").$type<number[]>().default(sql`'[]'::jsonb`).notNull(),
  // Aggregater for hurtig oppslag i listevisninger.
  total30P50: integer("total_30_p50").notNull().default(0),
  total30P90: integer("total_30_p90").notNull().default(0),
  total60P50: integer("total_60_p50").notNull().default(0),
  total90P50: integer("total_90_p50").notNull().default(0),
  total90P90: integer("total_90_p90").notNull().default(0),
  // Nyttig diagnostikk for "hvorfor ser prognosen ut som den gjør":
  // gjennomsnittlig daglig stykk-bidrag fra abonnement (fast-tikk) vs.
  // engangs-salg (regressert via Holt-Winters).
  avgDailySubscriptionUnits: integer("avg_daily_subscription_units").notNull().default(0),
  avgDailyOneTimeUnits: integer("avg_daily_one_time_units").notNull().default(0),
}, (table) => [
  uniqueIndex("demand_forecasts_sku_wh_horizon_uq").on(table.sku, table.warehouseId, table.horizonDays),
  index("demand_forecasts_sku_idx").on(table.sku),
  index("demand_forecasts_wh_idx").on(table.warehouseId),
  index("demand_forecasts_generated_idx").on(table.generatedAt),
]);

export type DemandForecast = typeof demandForecasts.$inferSelect;

// ---------------------------------------------------------------------------
// Task #1973 — Forecast-treffsikkerhet (MAPE) + Cross-warehouse balansering.
// ---------------------------------------------------------------------------
//
// `forecast_accuracy_snapshots` lagrer (sku, warehouse_id, snapshot_date,
// forecast_p50_units, actual_units). En enkel daglig job tar gårsdagens
// forecast (P50, dag 0 i forecastDates) og sammenligner mot dagens faktiske
// salg (units), så vi kan beregne MAPE pr. SKU over tid.
//
// `inventory_balancing_suggestions` lagrer utkast-forslag fra batch-jobben
// for cross-warehouse-rebalansering. Admin kan godkjenne (→ stock_transfer)
// eller avvise.

export const forecastAccuracySnapshots = pgTable("forecast_accuracy_snapshots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sku: text("sku").notNull(),
  warehouseId: varchar("warehouse_id").references(() => warehouses.id, { onDelete: "cascade" }),
  snapshotDate: timestamp("snapshot_date").notNull(),
  forecastP50Units: integer("forecast_p50_units").notNull().default(0),
  actualUnits: integer("actual_units").notNull().default(0),
  modelVersion: text("model_version").notNull().default("holt-winters-v1"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("forecast_accuracy_sku_wh_date_uq").on(table.sku, table.warehouseId, table.snapshotDate),
  index("forecast_accuracy_sku_idx").on(table.sku),
  index("forecast_accuracy_date_idx").on(table.snapshotDate),
]);

export type ForecastAccuracySnapshot = typeof forecastAccuracySnapshots.$inferSelect;

export const inventoryBalancingSuggestions = pgTable("inventory_balancing_suggestions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sku: text("sku").notNull(),
  fromWarehouseId: varchar("from_warehouse_id").notNull().references(() => warehouses.id, { onDelete: "cascade" }),
  toWarehouseId: varchar("to_warehouse_id").notNull().references(() => warehouses.id, { onDelete: "cascade" }),
  suggestedQuantity: integer("suggested_quantity").notNull(),
  reason: text("reason").notNull(),
  // 'pending' | 'approved' | 'rejected' | 'expired'
  status: text("status").notNull().default("pending"),
  approvedTransferId: varchar("approved_transfer_id"),
  notes: text("notes"),
  generatedAt: timestamp("generated_at").defaultNow().notNull(),
  decidedAt: timestamp("decided_at"),
  decidedBy: text("decided_by"),
}, (table) => [
  index("inv_balancing_status_idx").on(table.status),
  index("inv_balancing_sku_idx").on(table.sku),
  index("inv_balancing_generated_idx").on(table.generatedAt),
]);

export type InventoryBalancingSuggestion = typeof inventoryBalancingSuggestions.$inferSelect;

// ---------------------------------------------------------------------------
// Task #1969 — Suppliers, 3PL-partners, per-SKU per-warehouse innstillinger
// ---------------------------------------------------------------------------
//
// Disse tre tabellene danner fundamentet for L-2..L-5 (forecast, routing,
// transport/toll). De er bevisst tomme på funksjonalitet i denne tasken —
// kun datamodell + backfill. UI og forretningslogikk kommer i senere tasks.

export const suppliers = pgTable("suppliers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  country: text("country"), // ISO-alpha-2 hvor leverandøren befinner seg
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  // Default transport-modi rangert (mest brukt først). Auto-PO i L-4
  // velger første modus som passer lead-time-vinduet.
  defaultTransportModes: text("default_transport_modes").array(),
  // Lead-time bånd (kalenderdager fra ordre til levering på lager).
  // NULL = ukjent, da brukes 30/45 som konservativ default i L-4.
  leadTimeMinDays: integer("lead_time_min_days"),
  leadTimeMaxDays: integer("lead_time_max_days"),
  currency: text("currency").default("NOK").notNull(),
  incoterm: text("incoterm"), // default incoterm for nye PO-er
  notes: text("notes"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("suppliers_active_idx").on(table.isActive),
  index("suppliers_country_idx").on(table.country),
  uniqueIndex("suppliers_name_uq").on(table.name),
]);

export const insertSupplierSchema = createInsertSchema(suppliers).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  // Speil DB-CHECK på suppliers.default_transport_modes — kun gyldige
  // transport-modi tillates inn via API.
  defaultTransportModes: z.array(transportModeSchema).nullish(),
});
export type InsertSupplier = z.infer<typeof insertSupplierSchema>;
export type Supplier = typeof suppliers.$inferSelect;

// 3PL-partners — migrert fra `system_settings.threepl_partners`.
// `defaultWarehouseId` peker tilbake på det fysiske lageret partneren
// pakker fra, slik at pull-API-et i `server/routes/threepl.ts` vet hvor
// inkommende shipped/cancelled-events hører til. Sirkulær FK
// (warehouses.threepl_partner_id ↔ threepl_partners.default_warehouse_id)
// er løst ved at begge sider er nullable og FK-ene legges til idempotent
// av `ensureInventoryExtTables()` etter at begge tabellene eksisterer.
export const threeplPartners = pgTable("threepl_partners", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  apiKeyHash: text("api_key_hash"),       // sha256(apiKey)
  hmacSecret: text("hmac_secret"),
  // Begrens partner til disse front-id-ene. NULL = alle fronter.
  allowedFronts: text("allowed_fronts").array(),
  rateLimitPerMin: integer("rate_limit_per_min").default(120).notNull(),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  // Hvilket fysisk lager partneren pakker fra. Hver 3PL-partner har
  // typisk ett primært lager; sjeldne unntak håndteres ved å la flere
  // warehouses peke på samme partner via warehouses.threepl_partner_id.
  defaultWarehouseId: varchar("default_warehouse_id"),
  isActive: boolean("is_active").default(true).notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("threepl_partners_active_idx").on(table.isActive),
  index("threepl_partners_warehouse_idx").on(table.defaultWarehouseId),
]);

export const insertThreeplPartnerSchema = createInsertSchema(threeplPartners).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertThreeplPartner = z.infer<typeof insertThreeplPartnerSchema>;
export type ThreeplPartner = typeof threeplPartners.$inferSelect;

// Per-SKU per-warehouse-innstillinger. Brukes av forecast (L-2) og
// routing-engine (L-3). NULL/manglende rad = arv fra globale defaults
// på `product_inventory.low_stock_threshold` og leverandørens lead-time.
export const inventorySettingsPerSkuWarehouse = pgTable("inventory_settings_per_sku_warehouse", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sku: text("sku").notNull(),
  warehouseId: varchar("warehouse_id").notNull().references(() => warehouses.id, { onDelete: "cascade" }),
  safetyStock: integer("safety_stock"),
  reorderPoint: integer("reorder_point"),
  maxStock: integer("max_stock"),
  // Override per-SKU per-warehouse; NULL = arv fra supplier.leadTimeMaxDays.
  leadTimeDaysOverride: integer("lead_time_days_override"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("inv_settings_sku_wh_uq").on(table.sku, table.warehouseId),
  index("inv_settings_warehouse_idx").on(table.warehouseId),
]);

export const insertInventorySettingsPerSkuWarehouseSchema = createInsertSchema(
  inventorySettingsPerSkuWarehouse,
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertInventorySettingsPerSkuWarehouse = z.infer<
  typeof insertInventorySettingsPerSkuWarehouseSchema
>;
export type InventorySettingsPerSkuWarehouse = typeof inventorySettingsPerSkuWarehouse.$inferSelect;

// ---------------------------------------------------------------------------
// Task #1972 — HS-koder pr. SKU + toll-/MVA-bilag pr. PO-mottak.
// ---------------------------------------------------------------------------
//
// `productHsCodes` lagrer toll-tariff-koden (HS) for hvert SKU sammen med
// duty-/MVA-sats og standard enhetsvekt brukt av transport-strategi-
// simulatoren. NULL-rad = SKU har ingen HS-kode satt og kan ikke beregne
// toll automatisk ved mottak fra ikke-EØS-leverandører.
//
// `customsEntries` lagrer kalkulert toll + import-MVA for hver mottak
// (po_receipt) som genererte et bilag i `accounting_entries`. Idempotent
// pr. (purchaseOrderId, receiptId) — én rad pr. mottak.

export const productHsCodes = pgTable("product_hs_codes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sku: text("sku").notNull(),
  hsCode: text("hs_code").notNull(),
  // Toll-sats i prosent (0-100). 0 for de fleste varer som er tollfrie.
  dutyRatePct: integer("duty_rate_pct").notNull().default(0),
  // MVA-sats ved innførsel (typisk 25 i Norge).
  vatRatePct: integer("vat_rate_pct").notNull().default(25),
  // Opprinnelsesland (ISO-alpha-2). Brukes til frihandelsavtale-vurdering
  // og som default `customs_origin_country` på PO-er.
  originCountry: text("origin_country"),
  // Standard enhetsvekt (gram) — brukes av transport-strategi-simulator
  // til å regne ut frakt-pris-per-kg.
  unitWeightGrams: integer("unit_weight_grams"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("product_hs_codes_sku_uq").on(table.sku),
  index("product_hs_codes_hs_idx").on(table.hsCode),
]);

export const insertProductHsCodeSchema = createInsertSchema(productHsCodes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  dutyRatePct: z.number().int().min(0).max(100),
  vatRatePct: z.number().int().min(0).max(100),
});
export type InsertProductHsCode = z.infer<typeof insertProductHsCodeSchema>;
export type ProductHsCode = typeof productHsCodes.$inferSelect;

export const customsEntries = pgTable("customs_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  purchaseOrderId: varchar("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  receiptId: varchar("receipt_id").notNull().references(() => poReceipts.id, { onDelete: "cascade" }),
  // Snapshot av tariff-grunnlag — bevart selv om HS-rad endres senere.
  customsValueOre: integer("customs_value_ore").notNull(),
  customsCurrency: text("customs_currency").notNull().default("NOK"),
  dutyOre: integer("duty_ore").notNull().default(0),
  vatOre: integer("vat_ore").notNull().default(0),
  // Sammendrag av HS-kode-bidrag (én rad pr. SKU i mottaket):
  //   [{ sku, hsCode, qty, lineValueOre, dutyRatePct, vatRatePct, dutyOre, vatOre }]
  hsBreakdown: jsonb("hs_breakdown").$type<Array<{
    sku: string;
    hsCode: string | null;
    qty: number;
    lineValueOre: number;
    dutyRatePct: number;
    vatRatePct: number;
    dutyOre: number;
    vatOre: number;
  }>>().default(sql`'[]'::jsonb`).notNull(),
  voucherNumber: text("voucher_number"),
  accountingPeriodId: varchar("accounting_period_id"),
  postedAt: timestamp("posted_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("customs_entries_receipt_uq").on(table.receiptId),
  index("customs_entries_po_idx").on(table.purchaseOrderId),
  index("customs_entries_voucher_idx").on(table.voucherNumber),
]);

export type CustomsEntry = typeof customsEntries.$inferSelect;
