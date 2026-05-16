// Task #2296 — PIM (Product Information Management).
//
// Sentralt produkt-master. `products`-raden er sannhet; `product_versions`
// snapshotter hvert godkjente innhold-sett. `product_translations` og
// `product_channel_overrides` lar samme produkt presenteres ulikt pr. locale
// og kanal uten å duplisere master-raden.
//
// State-maskin (master_status på products): draft → review → approved →
// published. Approval-workflow logger transisjoner i product_version_events.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  index,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const PRODUCT_MASTER_STATUSES = ["draft", "review", "approved", "published", "archived"] as const;
export type ProductMasterStatus = (typeof PRODUCT_MASTER_STATUSES)[number];

// =====================================================================
// product_versions — versjons-historikk pr. produkt.
// `payload` er full snapshot av alle redigerbare felter på publiserings-
// tidspunktet (name, description, attributes, basePriceOre osv.). `status`
// følger samme state-maskin som products.master_status.
// =====================================================================
export const productVersions = pgTable("product_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").notNull(),
  versionNumber: integer("version_number").notNull(),
  status: text("status").notNull().default("draft"),
  payload: jsonb("payload").notNull().$type<Record<string, unknown>>(),
  notes: text("notes"),
  createdBy: varchar("created_by"),
  reviewedBy: varchar("reviewed_by"),
  approvedBy: varchar("approved_by"),
  publishedBy: varchar("published_by"),
  reviewedAt: timestamp("reviewed_at"),
  approvedAt: timestamp("approved_at"),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("product_versions_product_version_uq").on(t.productId, t.versionNumber),
  index("product_versions_product_idx").on(t.productId),
  index("product_versions_status_idx").on(t.status),
]);

export const insertProductVersionSchema = createInsertSchema(productVersions).omit({
  id: true, createdAt: true,
});
export type InsertProductVersion = z.infer<typeof insertProductVersionSchema>;
export type ProductVersion = typeof productVersions.$inferSelect;

// =====================================================================
// product_version_events — audit-spor for state-transisjoner.
// =====================================================================
export const productVersionEvents = pgTable("product_version_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  versionId: varchar("version_id").notNull(),
  productId: varchar("product_id").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  actorId: varchar("actor_id"),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("product_version_events_version_idx").on(t.versionId),
  index("product_version_events_product_idx").on(t.productId, t.createdAt),
]);

export type ProductVersionEvent = typeof productVersionEvents.$inferSelect;

// =====================================================================
// product_attribute_schemas — JSON Schema for hva en produkt-kategori
// MÅ ha av attributter. Per (tenant, kategori-slug). Brukes av
// approval-workflow til å validere før publisering.
// =====================================================================
export interface AttributeFieldDef {
  key: string;
  label: string;
  type: "string" | "number" | "boolean" | "enum" | "list";
  required?: boolean;
  enumValues?: string[];
  unit?: string;
  description?: string;
}

export const productAttributeSchemas = pgTable("product_attribute_schemas", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  category: text("category").notNull(),
  fields: jsonb("fields").notNull().$type<AttributeFieldDef[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("product_attribute_schemas_tenant_category_uq").on(t.tenantId, t.category),
  index("product_attribute_schemas_tenant_idx").on(t.tenantId),
]);

export const insertProductAttributeSchema = createInsertSchema(productAttributeSchemas).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertProductAttributeSchema = z.infer<typeof insertProductAttributeSchema>;
export type ProductAttributeSchema = typeof productAttributeSchemas.$inferSelect;

// =====================================================================
// product_translations — multi-language felter (name, description,
// short_description, seo_title, seo_description, ...). Én rad pr.
// (product, locale, field).
// =====================================================================
export const PRODUCT_TRANSLATABLE_FIELDS = [
  "name",
  "description",
  "short_description",
  "seo_title",
  "seo_description",
] as const;
export type ProductTranslatableField = (typeof PRODUCT_TRANSLATABLE_FIELDS)[number];

export const productTranslations = pgTable("product_translations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").notNull(),
  locale: text("locale").notNull(),
  field: text("field").notNull(),
  value: text("value").notNull(),
  // 'manual' | 'ai' — slik at AI-oversettelser kan markeres "trenger review".
  source: text("source").notNull().default("manual"),
  reviewedAt: timestamp("reviewed_at"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("product_translations_product_locale_field_uq").on(t.productId, t.locale, t.field),
  index("product_translations_product_idx").on(t.productId),
  index("product_translations_locale_idx").on(t.locale),
]);

export const insertProductTranslationSchema = createInsertSchema(productTranslations).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertProductTranslation = z.infer<typeof insertProductTranslationSchema>;
export type ProductTranslation = typeof productTranslations.$inferSelect;

// =====================================================================
// product_channel_overrides — per-kanal felt-overstyringer.
// `channel_key` = 'google_shopping' | 'meta_catalog' | 'amazon' | ...
// `field` matcher kanal-mappingens målfelt (title, description, gtin,
// brand, category, image_link osv.). Når en override mangler bruker
// feed-generatoren default fra products + translations.
// =====================================================================
export const productChannelOverrides = pgTable("product_channel_overrides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").notNull(),
  channelKey: text("channel_key").notNull(),
  field: text("field").notNull(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("product_channel_overrides_uq").on(t.productId, t.channelKey, t.field),
  index("product_channel_overrides_product_idx").on(t.productId),
  index("product_channel_overrides_channel_idx").on(t.channelKey),
]);

export type ProductChannelOverride = typeof productChannelOverrides.$inferSelect;

// =====================================================================
// channel_field_mappings — globalt definerbar mapping per (tenant,
// kategori → kanal). Sier hvilke kanal-felt som er required, og
// hvilken kilde-felt-key (master.<field>, translation.<locale>.<field>,
// attribute.<key>) som bygger feed-verdien. Brukes av required-field-
// validatoren i approval-workflowen.
// =====================================================================
export interface ChannelFieldRule {
  field: string;        // kanalens målfelt (f.eks. "title")
  source: string;       // source-key (f.eks. "translation.en.name")
  required?: boolean;
  fallback?: string;
}

export const channelFieldMappings = pgTable("channel_field_mappings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  channelKey: text("channel_key").notNull(),
  category: text("category").notNull().default("*"), // "*" = gjelder alle kategorier
  rules: jsonb("rules").notNull().$type<ChannelFieldRule[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("channel_field_mappings_uq").on(t.tenantId, t.channelKey, t.category),
]);

export type ChannelFieldMapping = typeof channelFieldMappings.$inferSelect;

// =====================================================================
// product_feeds — definerte feed-output (Google Shopping XML,
// Meta Catalog CSV, ...). En signert public URL pr. tenant + feed slik
// at bare riktige tjenester kan hente.
// =====================================================================
export const PRODUCT_FEED_FORMATS = ["google_shopping_xml", "meta_catalog_csv"] as const;
export type ProductFeedFormat = (typeof PRODUCT_FEED_FORMATS)[number];

export const productFeeds = pgTable("product_feeds", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  brandId: varchar("brand_id"),
  name: text("name").notNull(),
  format: text("format").notNull(),
  // Public slug i URL: /feeds/<tenantSlug>/<feedSlug>.<ext>
  slug: text("slug").notNull(),
  // HMAC-signering: feed-URL inneholder &sig=hmac(secret, slug+date) med
  // 7d-gyldighet for konsumenter som Google Merchant Center.
  signingSecret: text("signing_secret").notNull(),
  // Filter på hvilke produkter som inngår. NULL = alle aktive på brand.
  filterStatus: text("filter_status").default("published"),
  // Default-locale for tekst-felter; channel-overrides vinner uansett.
  locale: text("locale").notNull().default("nb"),
  currency: text("currency").notNull().default("NOK"),
  lastBuiltAt: timestamp("last_built_at"),
  lastBuiltSize: integer("last_built_size"),
  lastBuiltItemCount: integer("last_built_item_count"),
  lastError: text("last_error"),
  // Cache av siste feed-output i objektlager (path eller URL).
  cachedOutputPath: text("cached_output_path"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("product_feeds_tenant_slug_uq").on(t.tenantId, t.slug),
  index("product_feeds_tenant_idx").on(t.tenantId),
]);

export const insertProductFeedSchema = createInsertSchema(productFeeds).omit({
  id: true, createdAt: true, updatedAt: true,
  lastBuiltAt: true, lastBuiltSize: true, lastBuiltItemCount: true,
  lastError: true, cachedOutputPath: true, signingSecret: true,
});
export type InsertProductFeed = z.infer<typeof insertProductFeedSchema>;
export type ProductFeed = typeof productFeeds.$inferSelect;

// =====================================================================
// product_attribute_validations — Task #2439 (PIM/DAM MVP-1).
// Resultatet av en attribute-/kanal-validering kjørt mot en versjon.
// `severity = 'error'` blokkerer publisering (fail-closed-gate i
// approval-workflow); `'warning'` vises bare i UI. `channelKey = null`
// betyr master-validering (felter required uavhengig av kanal).
// Hver kjøring sletter forrige rad-sett for samme (versionId, channelKey)
// så listen alltid representerer siste sjekk — ingen historisk støy.
// =====================================================================
export const productAttributeValidations = pgTable("product_attribute_validations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  brandId: varchar("brand_id"),
  productId: varchar("product_id").notNull(),
  versionId: varchar("version_id"),
  channelKey: text("channel_key"), // null = master-validering
  field: text("field").notNull(),
  severity: text("severity").notNull().default("error"), // 'error' | 'warning'
  message: text("message").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("pav_product_idx").on(t.productId, t.createdAt),
  index("pav_version_idx").on(t.versionId),
  index("pav_tenant_idx").on(t.tenantId),
]);

export type ProductAttributeValidation = typeof productAttributeValidations.$inferSelect;

// =====================================================================
// product_variant_matrix — Task #2439. Lagrer akse-spec pr. produkt
// (kilde for variant-matrise-editoren). Vi holder dette adskilt fra
// `products.attributes.variantAxes` så generator-logikken kan rulle ut
// nye akser uten å først rote i master-versjons-payloaden.
// =====================================================================
export interface VariantMatrixAxis {
  key: string;
  label: string;
  values: string[];
}

export const productVariantMatrix = pgTable("product_variant_matrix", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  brandId: varchar("brand_id"),
  productId: varchar("product_id").notNull(),
  axes: jsonb("axes").notNull().$type<VariantMatrixAxis[]>(),
  // SKU-mønster ({sku}-{size}-{color}) — om null brukes default i
  // generateSku().
  skuPattern: text("sku_pattern"),
  // Markerte (axisValuesJson) som "ikke tilgjengelig" og hoppes ved
  // generering. Lagret som array av JSON-strings for O(1) Set-oppslag.
  excludedCombinations: jsonb("excluded_combinations").$type<string[]>().default(sql`'[]'::jsonb`),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("product_variant_matrix_product_uq").on(t.productId),
  index("product_variant_matrix_tenant_idx").on(t.tenantId),
]);

export type ProductVariantMatrix = typeof productVariantMatrix.$inferSelect;

// =====================================================================
// Task #2496 — `product_channel_projections`.
// AI-oversettelses-tjenesten skriver pr. (product, channel, locale) en
// projeksjon her: ferdig-resolved tittel/beskrivelse/tags som kanaler
// (Google Shopping nb-NO, Meta Catalog en-US, ...) kan lese uten å gå
// via translations-tabellen + override-laget pr. request.
//
// `localeData` er fri-form { name, description, tags, ... } slik at
// kanal-spesifikke felter kan legges på uten skjema-migrering.
// `source = 'ai' | 'manual'` så vi kan filtrere "trenger review" og
// auto-overskriving fra AI-jobben hopper over manuelle rader.
// =====================================================================
export const productChannelProjections = pgTable("product_channel_projections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  productId: varchar("product_id").notNull(),
  channelKey: text("channel_key").notNull().default("default"),
  locale: text("locale").notNull(),
  localeData: jsonb("locale_data").notNull().$type<Record<string, unknown>>(),
  source: text("source").notNull().default("manual"),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("product_channel_projections_uq").on(t.productId, t.channelKey, t.locale),
  index("product_channel_projections_tenant_idx").on(t.tenantId),
  index("product_channel_projections_locale_idx").on(t.locale),
]);

export type ProductChannelProjection = typeof productChannelProjections.$inferSelect;
