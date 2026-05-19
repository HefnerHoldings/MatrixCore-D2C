// Task #2493 — Tax-engine for utland (Kategori L).
// Multi-country tax engine: EU OSS, UK VAT, US sales tax (Avalara/TaxJar),
// customs declarations CN22/CN23 for ut-av-EØS-forsendelser.
//
// Hierarki: tenant velger provider per land (`tenant_tax_configs`),
// snapshot av sats brukt på hver ordre-linje (`tax_calculations`),
// satser cachet i `tax_rates`, customs-papirer i `customs_declarations`,
// VAT-VIES/HMRC-validering i `vat_number_validations`. Alle skatte-
// beregninger logges med `rate_table_version` for revisjons-spor.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// tax_rates — cachet sats-tabell per (land, produkt-kategori, gyldig-fra).
// "Built-in"-EU-rater seedes ved oppstart; eksterne providers (Avalara/
// TaxJar) cacher sine svar her med kort TTL. `version` bumpes hver gang
// admin re-pulle satsene, slik at audit kan re-konstruere hvilken sats
// som faktisk ble brukt.
// =====================================================================
export const TAX_PRODUCT_CATEGORIES = [
  "standard",
  "reduced",
  "super_reduced",
  "zero",
  "exempt",
  "ebook",
  "food",
  "clothing",
  "digital_service",
] as const;
export type TaxProductCategory = (typeof TAX_PRODUCT_CATEGORIES)[number];

export const TAX_PROVIDER_IDS = [
  "built-in-eu-vat",
  "built-in-uk-vat",
  "built-in-no-vat",
  "built-in-us-sales-tax",
  "avalara",
  "taxjar",
  "manual",
] as const;
export type TaxProviderId = (typeof TAX_PROVIDER_IDS)[number];

export const taxRates = pgTable("tax_rates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // ISO 3166-1 alpha-2.
  countryCode: text("country_code").notNull(),
  // ISO 3166-2 sub-region (US delstater "US-CA", "US-NY"). NULL for
  // land som har én rate på nasjonalt nivå.
  region: text("region"),
  // For US sales tax: ZIP eller by. NULL for EU/UK.
  postalCode: text("postal_code"),
  productCategory: text("product_category").notNull(),
  // Sats i basis-punkter (2500 = 25.00%). Lagres som int for å unngå
  // float-drift i sammenligninger og audit.
  rateBasisPoints: integer("rate_basis_points").notNull(),
  // Hvilken provider som rapporterte satsen. Brukes for cache-routing.
  providerId: text("provider_id").notNull().default("built-in-eu-vat"),
  // Versjon av sats-tabellen — bumpes ved hver `refreshTaxRates()`-kjøring.
  version: integer("version").notNull().default(1),
  validFrom: timestamp("valid_from").defaultNow().notNull(),
  validUntil: timestamp("valid_until"),
  // Fri-form notat ("EU OSS standardrate", "UK VAT standard").
  label: text("label"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("tax_rates_country_idx").on(table.countryCode),
  index("tax_rates_country_category_idx").on(table.countryCode, table.productCategory),
  index("tax_rates_provider_idx").on(table.providerId),
  uniqueIndex("tax_rates_lookup_uq")
    .on(table.countryCode, table.region, table.postalCode, table.productCategory, table.validFrom),
]);

export const insertTaxRateSchema = createInsertSchema(taxRates).omit({
  id: true,
  createdAt: true,
});
export type InsertTaxRate = z.infer<typeof insertTaxRateSchema>;
export type TaxRate = typeof taxRates.$inferSelect;

// =====================================================================
// tenant_tax_configs — per-tenant valg av provider og støttede land.
// Eksempel: tenant X støtter EU/UK med built-in, USA med Avalara.
// `apiCredentialsRef` peker til `connector_secrets`-tabellen — vi lagrer
// aldri rå API-nøkler her.
// =====================================================================
export const tenantTaxConfigs = pgTable("tenant_tax_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  countryCode: text("country_code").notNull(),
  providerId: text("provider_id").notNull(),
  // Tenantens egne registreringsnummer (OSS, UK VAT, US sales tax permit).
  registrationNumber: text("registration_number"),
  // Eksempelvis 'OSS-NO-123456' eller 'GB123456789'.
  apiCredentialsRef: varchar("api_credentials_ref"),
  isEnabled: boolean("is_enabled").notNull().default(true),
  // Manuell sats-overstyring (basis-points). Vinner over provider når satt.
  manualOverrideBasisPoints: integer("manual_override_basis_points"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("tenant_tax_configs_tenant_country_uq").on(table.tenantId, table.countryCode),
  index("tenant_tax_configs_tenant_idx").on(table.tenantId),
  index("tenant_tax_configs_provider_idx").on(table.providerId),
]);

export const insertTenantTaxConfigSchema = createInsertSchema(tenantTaxConfigs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTenantTaxConfig = z.infer<typeof insertTenantTaxConfigSchema>;
export type TenantTaxConfig = typeof tenantTaxConfigs.$inferSelect;

// =====================================================================
// tax_calculations — snapshot per ordre-linje av sats brukt + provider
// + audit-versjon. Brukes til OSS-aggregasjon og som bevis-spor.
// =====================================================================
export const taxCalculations = pgTable("tax_calculations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  orderItemId: varchar("order_item_id"),
  tenantId: varchar("tenant_id"),
  countryCode: text("country_code").notNull(),
  region: text("region"),
  postalCode: text("postal_code"),
  productCategory: text("product_category").notNull().default("standard"),
  // Beløp i ØRE som satsen ble anvendt på (eks. mva).
  taxableAmountOre: integer("taxable_amount_ore").notNull(),
  rateBasisPoints: integer("rate_basis_points").notNull(),
  // Beregnet skatt (ØRE).
  taxAmountOre: integer("tax_amount_ore").notNull(),
  providerId: text("provider_id").notNull(),
  // Hvilken sats-versjon var aktiv — pekes mot tax_rates.version.
  rateTableVersion: integer("rate_table_version").notNull().default(1),
  // OSS/IOSS-skjema som denne linjen rapporteres under (eu_oss, eu_ioss,
  // uk_vat, us_sales_tax, none).
  reportingScheme: text("reporting_scheme").notNull().default("none"),
  // Reverse-charge B2B-flag.
  reverseCharge: boolean("reverse_charge").notNull().default(false),
  // Fri-form audit (raw provider-respons).
  providerResponse: jsonb("provider_response"),
  calculatedAt: timestamp("calculated_at").defaultNow().notNull(),
}, (table) => [
  index("tax_calculations_order_idx").on(table.orderId),
  index("tax_calculations_order_item_idx").on(table.orderItemId),
  index("tax_calculations_tenant_idx").on(table.tenantId),
  index("tax_calculations_country_idx").on(table.countryCode),
  index("tax_calculations_scheme_idx").on(table.reportingScheme),
  index("tax_calculations_calculated_idx").on(table.calculatedAt),
]);

export const insertTaxCalculationSchema = createInsertSchema(taxCalculations).omit({
  id: true,
  calculatedAt: true,
});
export type InsertTaxCalculation = z.infer<typeof insertTaxCalculationSchema>;
export type TaxCalculation = typeof taxCalculations.$inferSelect;

// =====================================================================
// vat_number_validations — cache av VAT-VIES/HMRC-oppslag (24t TTL).
// =====================================================================
export const vatNumberValidations = pgTable("vat_number_validations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  countryCode: text("country_code").notNull(),
  vatNumber: text("vat_number").notNull(),
  isValid: boolean("is_valid").notNull(),
  registeredName: text("registered_name"),
  registeredAddress: text("registered_address"),
  providerId: text("provider_id").notNull(),
  rawResponse: jsonb("raw_response"),
  validatedAt: timestamp("validated_at").defaultNow().notNull(),
  // Skal anses utløpt etter 24t — service-laget kapper på dette.
  expiresAt: timestamp("expires_at").notNull(),
}, (table) => [
  uniqueIndex("vat_number_validations_lookup_uq").on(table.countryCode, table.vatNumber),
  index("vat_number_validations_expires_idx").on(table.expiresAt),
]);

export const insertVatNumberValidationSchema = createInsertSchema(vatNumberValidations).omit({
  id: true,
  validatedAt: true,
});
export type InsertVatNumberValidation = z.infer<typeof insertVatNumberValidationSchema>;
export type VatNumberValidation = typeof vatNumberValidations.$inferSelect;

// =====================================================================
// customs_declarations — CN22/CN23 generert for ut-av-EØS-forsendelser.
// Linkes til shipment-id (PostNord/Bring); PDF lagres som path/URL.
// =====================================================================
export const CUSTOMS_FORM_TYPES = ["CN22", "CN23"] as const;
export type CustomsFormType = (typeof CUSTOMS_FORM_TYPES)[number];

export const customsDeclarations = pgTable("customs_declarations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  shipmentId: varchar("shipment_id"),
  formType: text("form_type").notNull(),
  // Land pakken sendes TIL.
  destinationCountry: text("destination_country").notNull(),
  // Land pakken sendes FRA (norsk avsender).
  originCountry: text("origin_country").notNull().default("NO"),
  // Total-verdi i euro-cent (CN-skjemaer er denominert i €).
  totalValueEurCents: integer("total_value_eur_cents").notNull(),
  currency: text("currency").notNull().default("EUR"),
  // JSON-array: { hsCode, description, quantity, unitValueEurCents,
  //               weightGrams, originCountry }
  contents: jsonb("contents").notNull(),
  totalWeightGrams: integer("total_weight_grams").notNull(),
  // Hvor PDF-en er lagret (objekt-storage path eller URL).
  pdfPath: text("pdf_path"),
  // Opp-til-dato status: 'generated' | 'submitted_to_carrier' | 'cleared' | 'rejected'.
  status: text("status").notNull().default("generated"),
  carrierReference: text("carrier_reference"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("customs_declarations_order_idx").on(table.orderId),
  index("customs_declarations_shipment_idx").on(table.shipmentId),
  index("customs_declarations_destination_idx").on(table.destinationCountry),
  index("customs_declarations_status_idx").on(table.status),
]);

export const insertCustomsDeclarationSchema = createInsertSchema(customsDeclarations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCustomsDeclaration = z.infer<typeof insertCustomsDeclarationSchema>;
export type CustomsDeclaration = typeof customsDeclarations.$inferSelect;

// =====================================================================
// tax_oss_reports — kvartalsvis eksport-jobb. Idempotent på (year, quarter).
// =====================================================================
export const taxOssReports = pgTable("tax_oss_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  year: integer("year").notNull(),
  quarter: integer("quarter").notNull(),
  scheme: text("scheme").notNull().default("eu_oss"),
  // Antall ordre-linjer aggregert.
  lineCount: integer("line_count").notNull(),
  // Sum skatt (ØRE).
  totalTaxOre: integer("total_tax_ore").notNull(),
  // Per-land-aggregat: { "DE": { taxableAmountOre, taxOre, rateBp } }.
  perCountry: jsonb("per_country").notNull(),
  xmlPath: text("xml_path"),
  // Sjekksum for revisor — SHA256 av XML-filen.
  xmlSha256: text("xml_sha256"),
  // Task #2872 — NOK/EUR-kursen brukt ved generering. Persisteres slik at
  // re-render av eksisterende rapport produserer identisk XML/CSV (samme
  // sha256). Lagres som heltall = kurs × 10_000 (4 desimaler) for å unngå
  // floating-point-drift mellom Node og PG. Nullable for historiske rader
  // generert før denne kolonnen fantes (faller tilbake til ECB/11.5).
  nokPerEurX10000: integer("nok_per_eur_x10000"),
  status: text("status").notNull().default("generated"),
  generatedBy: text("generated_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("tax_oss_reports_tenant_period_uq").on(table.tenantId, table.year, table.quarter, table.scheme),
  index("tax_oss_reports_tenant_idx").on(table.tenantId),
  index("tax_oss_reports_period_idx").on(table.year, table.quarter),
]);

export const insertTaxOssReportSchema = createInsertSchema(taxOssReports).omit({
  id: true,
  createdAt: true,
});
export type InsertTaxOssReport = z.infer<typeof insertTaxOssReportSchema>;
export type TaxOssReport = typeof taxOssReports.$inferSelect;

// =====================================================================
// tenant_tax_rate_overrides — Task #2872: per-tenant overstyring av
// MVA-sats pr. (land, region, produkt-kategori). Vinner over provider-
// beregning og over `tenant_tax_configs.manualOverrideBasisPoints`
// (som er country-level fallback). Brukes når en tenant har spesielle
// satser pga registrering i et bestemt land (f.eks. redusert sats
// for digitale tjenester i FR) som ikke matcher built-in-defaultene.
// =====================================================================
export const tenantTaxRateOverrides = pgTable("tenant_tax_rate_overrides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  countryCode: text("country_code").notNull(),
  region: text("region"),
  productCategory: text("product_category").notNull(),
  rateBasisPoints: integer("rate_basis_points").notNull(),
  // Hvilket OSS/MVA-skjema satsen rapporteres under (eu_oss/uk_vat/...).
  reportingScheme: text("reporting_scheme").notNull().default("eu_oss"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("tenant_tax_rate_overrides_lookup_uq")
    .on(table.tenantId, table.countryCode, table.region, table.productCategory),
  index("tenant_tax_rate_overrides_tenant_idx").on(table.tenantId),
  index("tenant_tax_rate_overrides_country_idx").on(table.countryCode),
]);

export const insertTenantTaxRateOverrideSchema = createInsertSchema(tenantTaxRateOverrides).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTenantTaxRateOverride = z.infer<typeof insertTenantTaxRateOverrideSchema>;
export type TenantTaxRateOverride = typeof tenantTaxRateOverrides.$inferSelect;
