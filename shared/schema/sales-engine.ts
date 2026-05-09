// Sales Engine — Task #451. Manuelle ordre, B2B-prislister, MVA per land,
// salgs-tilbud (drafts) med betalingslenke, OSS/IOSS for EU-salg.
//
// Sammenheng:
//   - manuelle ordre = `orders.kind = 'manual'` (knytte til admin-bruker
//     via auditLog, ikke i denne fila).
//   - utkast/tilbud = egen `salesOffers`-tabell. Konverteres til
//     `orders.kind = 'draft'` ved aksept.
//   - B2B-prislister = `priceLists` + `priceListItems`, knyttet til
//     kunder via `priceListAssignments` (per kunde-id eller org.nr).
//   - MVA per land = `countryVatRates` (lookup). OSS/IOSS-merking
//     legges på faktura-linja som snapshot ved utstedelse.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// price_lists — B2B-prislister.
// =====================================================================
export const priceLists = pgTable("price_lists", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  currency: text("currency").notNull().default("NOK"),
  customerType: text("customer_type").notNull().default("b2b"), // 'b2b' | 'b2c' | 'wholesale'
  // Standard-rabatt (i hele prosent) som benyttes når et produkt ikke har
  // egen prislinje. 0 = bruk standardpris.
  defaultDiscountPct: integer("default_discount_pct").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("price_lists_active_idx").on(table.isActive),
  index("price_lists_type_idx").on(table.customerType),
]);

export const insertPriceListSchema = createInsertSchema(priceLists).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPriceList = z.infer<typeof insertPriceListSchema>;
export type PriceList = typeof priceLists.$inferSelect;

// =====================================================================
// price_list_items — pris pr. produkt i en prisliste.
// Identifiserer produkt med SKU eller produkt-slug for å unngå hard ref
// (produkter kan eksistere på flere fronter).
// =====================================================================
export const priceListItems = pgTable("price_list_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  priceListId: varchar("price_list_id").notNull().references(() => priceLists.id, { onDelete: "cascade" }),
  productSlug: text("product_slug"),
  sku: text("sku"),
  productName: text("product_name").notNull(),
  // Pris i øre, eks. mva.
  unitPriceExVat: integer("unit_price_ex_vat").notNull(),
  // Min. antall for å få denne prisen.
  minQty: integer("min_qty").notNull().default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("price_list_items_list_idx").on(table.priceListId),
  index("price_list_items_slug_idx").on(table.productSlug),
  index("price_list_items_sku_idx").on(table.sku),
  // Task #1945 — partielle unique-indekser hindrer at samme SKU eller
  // produkt-slug legges to ganger på samme prisliste. Begge kolonner er
  // nullable (et produkt kan identifiseres med enten sku ELLER slug),
  // derfor partial WHERE-klausul: NULL-er deltar ikke i unique-sjekken
  // og blokkerer ikke "linje uten sku/slug".
  uniqueIndex("price_list_items_list_sku_uq")
    .on(table.priceListId, table.sku)
    .where(sql`sku IS NOT NULL`),
  uniqueIndex("price_list_items_list_slug_uq")
    .on(table.priceListId, table.productSlug)
    .where(sql`product_slug IS NOT NULL`),
]);

export const insertPriceListItemSchema = createInsertSchema(priceListItems).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPriceListItem = z.infer<typeof insertPriceListItemSchema>;
export type PriceListItem = typeof priceListItems.$inferSelect;

// =====================================================================
// price_list_assignments — koble prisliste til kunde eller org.nr.
// (Org.nr-tilknytning brukes for B2B-kunder som ennå ikke er opprettet
// som customer-rad.)
// =====================================================================
export const priceListAssignments = pgTable("price_list_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  priceListId: varchar("price_list_id").notNull().references(() => priceLists.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id"),
  orgNumber: text("org_number"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // Task #1945 — `updatedAt` brukes som tie-breaker i
  // `resolvePriceListForCustomer`: ved flere matchende tildelinger av
  // samme type (kunde eller org.nr) vinner nyeste oppdaterte.
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("price_list_assignments_list_idx").on(table.priceListId),
  index("price_list_assignments_customer_idx").on(table.customerId),
  index("price_list_assignments_orgnr_idx").on(table.orgNumber),
]);

export const insertPriceListAssignmentSchema = createInsertSchema(priceListAssignments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

// Task #1945 — eksplisitt allow-list for PATCH /price-list-items/:id.
// Hindrer at klienten kan endre `id`, `priceListId`, tidsstempler, eller
// hoppe en linje over til en annen prisliste via en latskaps-bug.
export const updatePriceListItemSchema = z.object({
  productName: z.string().min(1).optional(),
  productSlug: z.string().nullable().optional(),
  sku: z.string().nullable().optional(),
  unitPriceExVat: z.number().int().nonnegative().optional(),
  minQty: z.number().int().min(1).optional(),
}).strict();
export type UpdatePriceListItem = z.infer<typeof updatePriceListItemSchema>;
export type InsertPriceListAssignment = z.infer<typeof insertPriceListAssignmentSchema>;
export type PriceListAssignment = typeof priceListAssignments.$inferSelect;

// =====================================================================
// sales_offers — utkast/tilbud med betalingslenke.
// `token` brukes på offentlig URL (kunden ser tilbudet uten innlogging).
// `convertedOrderId` settes når tilbudet blir akseptert og opprettet
// som ordre.
// =====================================================================
export const salesOffers = pgTable("sales_offers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Engangs-token brukt i offentlig URL (/tilbud/:token).
  token: varchar("token").notNull().unique(),
  frontId: varchar("front_id"),
  customerId: varchar("customer_id"),
  // Snapshot av kundedata ved opprettelse. Kunden kan endre seg etterpå.
  customerName: text("customer_name").notNull(),
  customerEmail: text("customer_email"),
  customerPhone: text("customer_phone"),
  customerCompanyName: text("customer_company_name"),
  customerOrgNumber: text("customer_org_number"),
  customerAddress: text("customer_address"),
  customerZipCode: text("customer_zip_code"),
  customerCity: text("customer_city"),
  customerCountryCode: text("customer_country_code").notNull().default("NO"),
  // 'draft' | 'sent' | 'viewed' | 'accepted' | 'declined' | 'expired' | 'cancelled'
  status: text("status").notNull().default("draft"),
  kind: text("kind").notNull().default("quote"), // 'quote' | 'draft_order'
  // Linjer (snapshot). Hver linje: { sku, productName, qty, unitPriceExVat, vatRate, sum }
  lines: jsonb("lines").notNull().default(sql`'[]'::jsonb`),
  // Pris-snapshots
  subtotalExVat: integer("subtotal_ex_vat").notNull().default(0),
  vatTotal: integer("vat_total").notNull().default(0),
  totalIncVat: integer("total_inc_vat").notNull().default(0),
  currency: text("currency").notNull().default("NOK"),
  // VAT-håndtering: 'standard' | 'oss' | 'ioss' | 'reverse_charge' | 'exempt'
  vatTreatment: text("vat_treatment").notNull().default("standard"),
  ossScheme: text("oss_scheme"), // 'oss' | 'ioss' | null
  // Frist — utløper hvis ikke akseptert.
  expiresAt: timestamp("expires_at"),
  // Betalingslenke (Stripe / Vipps payment link). Null til betaling konfigurert.
  paymentLinkUrl: text("payment_link_url"),
  paymentMethod: text("payment_method"), // 'invoice' | 'stripe' | 'vipps' | 'klarna'
  paymentTerms: text("payment_terms"), // 'net14' | 'net30' | 'prepaid'
  // Audit / konvertering
  sentAt: timestamp("sent_at"),
  viewedAt: timestamp("viewed_at"),
  acceptedAt: timestamp("accepted_at"),
  convertedOrderId: varchar("converted_order_id"),
  convertedInvoiceId: varchar("converted_invoice_id"),
  notes: text("notes"),
  internalNotes: text("internal_notes"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("sales_offers_status_idx").on(table.status),
  index("sales_offers_customer_idx").on(table.customerId),
  index("sales_offers_orgnr_idx").on(table.customerOrgNumber),
  index("sales_offers_front_idx").on(table.frontId),
  index("sales_offers_expires_idx").on(table.expiresAt),
]);

export const insertSalesOfferSchema = createInsertSchema(salesOffers).omit({
  id: true,
  token: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSalesOffer = z.infer<typeof insertSalesOfferSchema>;
export type SalesOffer = typeof salesOffers.$inferSelect;

// =====================================================================
// country_vat_rates — MVA-sats per land. Brukt av faktura-utstedelse for
// å snapshotte korrekt sats. OSS/IOSS-merking på lookup-nivå.
// =====================================================================
export const countryVatRates = pgTable("country_vat_rates", {
  countryCode: varchar("country_code").primaryKey(), // ISO 3166-1 alpha-2
  countryName: text("country_name").notNull(),
  // Standard-sats i hele prosent (Norge: 25, Sverige: 25, Danmark: 25, Tyskland: 19, …).
  standardRate: integer("standard_rate").notNull().default(25),
  // Redusert sats (matvarer/næring) hvis tilgjengelig — frivillig.
  reducedRate: integer("reduced_rate"),
  // EU-medlem? Påvirker OSS/IOSS-håndtering.
  isEu: boolean("is_eu").notNull().default(false),
  // Standard OSS/IOSS-skjema for salg til dette landet:
  //   - 'oss'  : One-Stop Shop (varer < 150 € eller tjenester til EU-forbrukere)
  //   - 'ioss' : Import One-Stop Shop (varer fra utenfor EU)
  //   - null   : ingen — bruk standard nasjonal sats / reverse charge for B2B
  defaultOssScheme: text("default_oss_scheme"),
  // Distance-selling threshold (beløp i øre, NOK-ekv). Når terskel overskrides
  // må man registrere seg i landet og bruke landets sats.
  distanceSellingThresholdOre: integer("distance_selling_threshold_ore"),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("country_vat_rates_eu_idx").on(table.isEu),
  index("country_vat_rates_active_idx").on(table.isActive),
]);

export const insertCountryVatRateSchema = createInsertSchema(countryVatRates).omit({
  updatedAt: true,
});
export type InsertCountryVatRate = z.infer<typeof insertCountryVatRateSchema>;
export type CountryVatRate = typeof countryVatRates.$inferSelect;
