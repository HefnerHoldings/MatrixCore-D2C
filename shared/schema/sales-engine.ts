// Sales Engine — Task #451. Manuelle ordre, MVA per land, salgs-tilbud
// (drafts) med betalingslenke, OSS/IOSS for EU-salg.
//
// Sammenheng:
//   - manuelle ordre = `orders.kind = 'manual'` (knytte til admin-bruker
//     via auditLog, ikke i denne fila).
//   - utkast/tilbud = egen `salesOffers`-tabell. Konverteres til
//     `orders.kind = 'draft'` ved aksept.
//   - B2B-prislister = `unified_price_lists` (Task #2375 / #2412). De
//     gamle `price_lists`/`price_list_items`/`price_list_assignments`
//     er fjernet i Task #2412.
//   - MVA per land = `countryVatRates` (lookup). OSS/IOSS-merking
//     legges på faktura-linja som snapshot ved utstedelse.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, jsonb, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Task #2412 — `priceLists`, `priceListItems`, `priceListAssignments`
// (legacy Sales-Engine pris-lister) er fjernet. Bruk `unified_price_lists`-
// modellen i `shared/schema/unified-pricing.ts` via `resolveUnifiedPrice`
// (`server/services/profit-engine/price-resolver.ts`).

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
