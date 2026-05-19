// Task #2294 — Multi-tenant fundament.
//
// Hierarki: Tenant → Organization → Brand → Front (side).
// Eierskaps-tre + presentasjons-mange-til-mange via `front_brand_assortment`.
// Datadeling styres av `tenant_data_sharing_policy`. Cross-org tilgang for
// vanlige brukere går via `user_cross_org_grants`. Hver cross-org datalesning
// (kunder/fraud/lager osv.) skal logges i `cross_org_access_log`.
//
// Se `docs/multi-tenant-arkitektur.md` for full kontekst.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  index,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// tenants — én SaaS-kunde. Hefner Holdings er første tenant.
// =====================================================================
export const tenants = pgTable("tenants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  // Plan-tier (free / pro / enterprise) — knyttes til billing senere.
  plan: text("plan").notNull().default("internal"),
  status: text("status").notNull().default("active"), // active | suspended | trial
  // Default-domain (acme.matrixcore.app eller custom). Brukes av subdomene-
  // resolveren når SaaS-onboarding rulles ut.
  primaryDomain: text("primary_domain"),
  ownerUserId: varchar("owner_user_id"),
  // Plattform-defaults og merkenavn for hvit-merket admin (kommer senere).
  settings: jsonb("settings").default(sql`'{}'::jsonb`),
  // Task #2755 (Modul J) — data-residency pr. tenant. 'EU' (default)
  // | 'US' | 'global'. Brukes av compliance/residency-helperen for å
  // velge object-storage-bøtte og gate connector-aktivering.
  dataResidencyRegion: text("data_residency_region").notNull().default("EU"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("tenants_slug_idx").on(t.slug),
  index("tenants_status_idx").on(t.status),
]);

export const insertTenantSchema = createInsertSchema(tenants).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertTenant = z.infer<typeof insertTenantSchema>;
export type Tenant = typeof tenants.$inferSelect;

// =====================================================================
// organizations — ett selskap (juridisk enhet) under en tenant.
// =====================================================================
export const organizations = pgTable("organizations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  legalName: text("legal_name"),
  orgNumber: text("org_number"),
  countryCode: text("country_code").default("NO"),
  // Free-form firma-info (adresse, e-post, fakturaprofil-id). Holdes løs
  // for å unngå migrasjon ved nye felt.
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("organizations_tenant_slug_uq").on(t.tenantId, t.slug),
  index("organizations_tenant_idx").on(t.tenantId),
]);

export const insertOrganizationSchema = createInsertSchema(organizations).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertOrganization = z.infer<typeof insertOrganizationSchema>;
export type Organization = typeof organizations.$inferSelect;

// =====================================================================
// brands — ett merke. Eier produkter (IP). Hører til én org.
// =====================================================================
export const brands = pgTable("brands", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  // Brand-tokens (farger, font, tone-of-voice). Sentralisert her så fronter
  // som låner brandet kan arve identiteten i stedet for å duplisere.
  brandTokens: jsonb("brand_tokens").default(sql`'{}'::jsonb`),
  logoUrl: text("logo_url"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("brands_org_slug_uq").on(t.organizationId, t.slug),
  index("brands_organization_idx").on(t.organizationId),
]);

export const insertBrandSchema = createInsertSchema(brands).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertBrand = z.infer<typeof insertBrandSchema>;
export type Brand = typeof brands.$inferSelect;

// =====================================================================
// front_brand_assortment — hvilke brands en front får selge fra.
// (Mange-til-mange: en front kan presentere flere brands; et brand kan
// vises i flere fronter.)
// =====================================================================
export const frontBrandAssortment = pgTable("front_brand_assortment", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  brandId: varchar("brand_id").notNull().references(() => brands.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("active"), // active | paused
  // Tom array = alle kategorier; spesifiserte = kun disse.
  includedCategories: text("included_categories").array().default(sql`'{}'::text[]`),
  // Eksplisitt-eksklusjon av enkeltprodukter, selv om brandet ellers er åpent.
  excludedProductIds: text("excluded_product_ids").array().default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("front_brand_assortment_uq").on(t.frontId, t.brandId),
  index("front_brand_assortment_front_idx").on(t.frontId),
  index("front_brand_assortment_brand_idx").on(t.brandId),
]);

export const insertFrontBrandAssortmentSchema = createInsertSchema(frontBrandAssortment).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertFrontBrandAssortment = z.infer<typeof insertFrontBrandAssortmentSchema>;
export type FrontBrandAssortment = typeof frontBrandAssortment.$inferSelect;

// =====================================================================
// cross_org_wholesale_agreements — når et selskap selger en annens
// produkter (cross-org sortiment). UI + accounting-flyt kommer senere;
// tabellen finnes her så data-modellen er på plass.
// =====================================================================
export const crossOrgWholesaleAgreements = pgTable("cross_org_wholesale_agreements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  sellerOrgId: varchar("seller_org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  buyerOrgId: varchar("buyer_org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  brandId: varchar("brand_id").notNull().references(() => brands.id, { onDelete: "cascade" }),
  // Vilkår: pris-prosent, kommisjon, avtaletekst etc.
  terms: jsonb("terms").default(sql`'{}'::jsonb`),
  status: text("status").notNull().default("draft"), // draft | active | terminated
  validFrom: timestamp("valid_from"),
  validTo: timestamp("valid_to"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("cross_org_wholesale_tenant_idx").on(t.tenantId),
  index("cross_org_wholesale_seller_idx").on(t.sellerOrgId),
  index("cross_org_wholesale_buyer_idx").on(t.buyerOrgId),
]);

export type CrossOrgWholesaleAgreement = typeof crossOrgWholesaleAgreements.$inferSelect;

// =====================================================================
// tenant_data_sharing_policy — pr. tenant + datadomene. Avgjør hvordan
// data lagres delt mellom orgs i samme tenant.
//
// Domene-konvensjoner (sharingDomain):
//   "customers"           — alltid delt (innebygget); rad finnes for
//                            sporing.
//   "fraud_signals"       — alltid delt.
//   "products"            — kan deles per tenant_owner-valg.
//   "inventory"           — opt-in, krever consent.
//   "marketing_segments"  — per-grant only.
//   "accounting"          — alltid isolert.
//
// `sharingMode`: "always-shared" | "shared" | "per-grant" | "isolated".
// =====================================================================
export const tenantDataSharingPolicy = pgTable("tenant_data_sharing_policy", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  sharingDomain: text("sharing_domain").notNull(),
  sharingMode: text("sharing_mode").notNull().default("isolated"),
  // Tom array = alle orgs i tenant; spesifiserte = kun disse.
  scopeOrgIds: text("scope_org_ids").array().default(sql`'{}'::text[]`),
  requiresConsent: boolean("requires_consent").notNull().default(false),
  // Hvilke orgs har bekreftet delingen (konsent-flyt). Tom = ikke krevd.
  consentingOrgIds: text("consenting_org_ids").array().default(sql`'{}'::text[]`),
  notes: text("notes"),
  updatedBy: varchar("updated_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("tenant_data_sharing_policy_uq").on(t.tenantId, t.sharingDomain),
  index("tenant_data_sharing_policy_tenant_idx").on(t.tenantId),
]);

export const SHARING_MODES = ["always-shared", "shared", "per-grant", "isolated"] as const;
export type SharingMode = typeof SHARING_MODES[number];

export const SHARING_DOMAINS = [
  "customers",
  "fraud_signals",
  "products",
  "inventory",
  "marketing_segments",
  "accounting",
  "orders",
  "subscriptions",
] as const;
export type SharingDomain = typeof SHARING_DOMAINS[number];

// Innebygde defaults — `customers` og `fraud_signals` er ALLTID delt
// på tenant-nivå (ikke konfigurerbart). Andre defaultes til isolated
// inntil tenant_owner åpner dem.
export const SHARING_DOMAIN_DEFAULTS: Record<SharingDomain, SharingMode> = {
  customers: "always-shared",
  fraud_signals: "always-shared",
  products: "isolated",
  inventory: "isolated",
  marketing_segments: "per-grant",
  accounting: "isolated",
  orders: "isolated",
  subscriptions: "isolated",
};

export type TenantDataSharingPolicy = typeof tenantDataSharingPolicy.$inferSelect;

// =====================================================================
// user_cross_org_grants — eksplisitt tildelt cross-org permission
// (`cross_org_view:customers`, `cross_org_view:fraud`, …) for
// brukere som ikke er tenant_owner / org_admin.
// =====================================================================
export const userCrossOrgGrants = pgTable("user_cross_org_grants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull(),
  permission: text("permission").notNull(), // f.eks. cross_org_view:customers
  // Hvilke orgs grant-en gjelder for. Tom = alle orgs i tenant.
  scopeOrgIds: text("scope_org_ids").array().default(sql`'{}'::text[]`),
  grantedBy: varchar("granted_by"),
  grantedAt: timestamp("granted_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at"),
  revokedAt: timestamp("revoked_at"),
  revokedBy: varchar("revoked_by"),
  notes: text("notes"),
}, (t) => [
  uniqueIndex("user_cross_org_grants_uq").on(t.tenantId, t.userId, t.permission),
  index("user_cross_org_grants_user_idx").on(t.userId),
  index("user_cross_org_grants_tenant_idx").on(t.tenantId),
]);

export const CROSS_ORG_PERMISSIONS = [
  "cross_org_view:customers",
  "cross_org_view:fraud",
  "cross_org_view:orders",
  "cross_org_view:subscriptions",
  "cross_org_view:inventory",
  "cross_org_view:products",
  "cross_org_view:marketing_segments",
  "cross_org_view:accounting",
  "cross_org_view:reports",
] as const;
export type CrossOrgPermission = typeof CROSS_ORG_PERMISSIONS[number];

export type UserCrossOrgGrant = typeof userCrossOrgGrants.$inferSelect;

// =====================================================================
// cross_org_access_log — hver gang en bruker leser data fra en annen
// org enn sin primære, logges det. For sporing, GDPR og personvern.
// =====================================================================
export const crossOrgAccessLog = pgTable("cross_org_access_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  userId: varchar("user_id").notNull(),
  sourceOrgId: varchar("source_org_id"),
  targetOrgId: varchar("target_org_id").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: text("resource_id"),
  // "via_role" | "via_grant" — hvordan tilgangen ble innvilget.
  accessVia: text("access_via").notNull().default("via_role"),
  permission: text("permission"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("cross_org_access_log_tenant_idx").on(t.tenantId),
  index("cross_org_access_log_user_idx").on(t.userId),
  index("cross_org_access_log_target_org_idx").on(t.targetOrgId),
  index("cross_org_access_log_resource_idx").on(t.resourceType, t.createdAt.desc()),
  index("cross_org_access_log_created_idx").on(t.createdAt.desc()),
]);

export type CrossOrgAccessLog = typeof crossOrgAccessLog.$inferSelect;
