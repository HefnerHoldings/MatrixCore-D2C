// Task #2375 — Lønnsomhetsmotor Fase 4: Unified prisliste-modell.
//
// Erstatter `price_lists` (Sales Engine) + `b2b_price_lists` (B2B) med
// én sannhetskilde som dekker alle kanaler (b2c / b2b / subscription /
// campaign / wholesale_cross_org / all). Gamle tabellene beholdes i en
// soak-periode (>= 1 uke i prod) før de droppes — feature-flag
// `UNIFIED_PRICING_ENABLED` styrer hvilken resolver som kjører i
// runtime, men dataene migreres samtidig så begge sett kan eksistere
// parallelt under verifisering.
//
// Konvensjoner:
//   - Pris-felter er ØRE (jf. replit.md). `price_ore` på items.
//   - `priority` LAVERE = vinner ved konflikt (matcher b2bPriceLists og
//     pricing-rules). 1 = topp, 100 = default.
//   - `channel` matcher PROFIT_CHANNELS i shared/schema/profit-engine.ts.
//   - `fulfillment_method` matcher FULFILLMENT_METHODS samme sted.
//   - cycle-felter brukes for abo-fornyelse (intro = cycleIndex=1,
//     recurring = cycleIndex>=2, lojalitet = cycleIndex>=N).

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  integer,
  boolean,
  timestamp,
  date,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const UNIFIED_PRICE_LIST_CHANNELS = [
  "b2c",
  "b2b",
  "subscription",
  "campaign",
  "wholesale_cross_org",
  "all",
] as const;
export type UnifiedPriceListChannel = (typeof UNIFIED_PRICE_LIST_CHANNELS)[number];

// =====================================================================
// unified_price_lists
// =====================================================================
export const unifiedPriceLists = pgTable("unified_price_lists", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  organizationId: varchar("organization_id"),
  brandId: varchar("brand_id"),
  name: text("name").notNull(),
  description: text("description"),
  currency: text("currency").notNull().default("NOK"),
  channel: text("channel").notNull().default("all"),
  // Lavere = vinner ved konflikt mellom flere matchende lister.
  priority: integer("priority").notNull().default(100),
  // Standard-rabatt (hele prosent) brukt når et produkt mangler eksplisitt
  // linje. 0 = bruk produktets basis-pris uendret.
  defaultDiscountPct: integer("default_discount_pct").notNull().default(0),
  effectiveFrom: timestamp("effective_from"),
  effectiveTo: timestamp("effective_to"),
  active: boolean("active").notNull().default(true),
  // Spor opphavet — null = opprettet direkte i unified-modellen.
  // 'sales_engine' = migrert fra price_lists.
  // 'b2b' = migrert fra b2b_price_lists.
  legacySource: text("legacy_source"),
  legacySourceId: varchar("legacy_source_id"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("upl_tenant_idx").on(t.tenantId),
  index("upl_active_idx").on(t.active),
  index("upl_channel_idx").on(t.channel),
  index("upl_legacy_idx").on(t.legacySource, t.legacySourceId),
]);

export const insertUnifiedPriceListSchema = createInsertSchema(unifiedPriceLists).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertUnifiedPriceList = z.infer<typeof insertUnifiedPriceListSchema>;
export type UnifiedPriceList = typeof unifiedPriceLists.$inferSelect;

// =====================================================================
// unified_price_list_items
//
// Identifiseres med `productId` (B2B-stil, harde refs) ELLER produkt-slug
// / sku (Sales-Engine-stil, soft refs som overlever produkt-recreate).
// Minst ett av { productId, productSlug, sku } må være satt — håndheves
// av resolveren, ikke DB-en (NULL-er er tillatt så samme tabell støtter
// begge identifiserings-stiler).
// =====================================================================
export const unifiedPriceListItems = pgTable("unified_price_list_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  priceListId: varchar("price_list_id").notNull().references(() => unifiedPriceLists.id, { onDelete: "cascade" }),
  productId: varchar("product_id"),
  variantId: varchar("variant_id"),
  productSlug: text("product_slug"),
  sku: text("sku"),
  productName: text("product_name"),
  priceOre: integer("price_ore").notNull(),
  minQuantity: integer("min_quantity").notNull().default(1),
  // Dimensjoner som speiler ProfitScenario:
  fulfillmentMethod: text("fulfillment_method").notNull().default("all"),
  cycleIndexMin: integer("cycle_index_min"),
  cycleIndexMax: integer("cycle_index_max"),
  effectiveFrom: timestamp("effective_from"),
  effectiveTo: timestamp("effective_to"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("upli_list_idx").on(t.priceListId),
  index("upli_product_idx").on(t.productId),
  index("upli_slug_idx").on(t.productSlug),
  index("upli_sku_idx").on(t.sku),
]);

export const insertUnifiedPriceListItemSchema = createInsertSchema(unifiedPriceListItems).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertUnifiedPriceListItem = z.infer<typeof insertUnifiedPriceListItemSchema>;
export type UnifiedPriceListItem = typeof unifiedPriceListItems.$inferSelect;

// =====================================================================
// unified_price_list_assignments
//
// Knytter en prisliste til en kunde, en bedriftskonto, et segment, eller
// et organisasjonsnummer (sistnevnte for B2B-kunder som ennå ikke er
// opprettet som customer-rad). Minst ett av identifikator-feltene må
// være satt (resolveren ignorer rader uten match).
// =====================================================================
export const unifiedPriceListAssignments = pgTable("unified_price_list_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  priceListId: varchar("price_list_id").notNull().references(() => unifiedPriceLists.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id"),
  businessAccountId: varchar("business_account_id"),
  segmentKey: text("segment_key"),
  orgNumber: text("org_number"),
  // Lavere = vinner ved konflikt på assignment-nivå.
  priority: integer("priority").notNull().default(100),
  effectiveFrom: timestamp("effective_from"),
  effectiveTo: timestamp("effective_to"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("upla_list_idx").on(t.priceListId),
  index("upla_customer_idx").on(t.customerId),
  index("upla_account_idx").on(t.businessAccountId),
  index("upla_segment_idx").on(t.segmentKey),
  index("upla_orgnr_idx").on(t.orgNumber),
]);

export const insertUnifiedPriceListAssignmentSchema = createInsertSchema(unifiedPriceListAssignments).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertUnifiedPriceListAssignment = z.infer<typeof insertUnifiedPriceListAssignmentSchema>;
export type UnifiedPriceListAssignment = typeof unifiedPriceListAssignments.$inferSelect;
