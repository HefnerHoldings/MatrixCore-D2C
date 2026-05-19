// Task #2764 — Modul N: App marketplace + extensions (datalag).
//
// Datamodell for tredjeparts-app-katalog, installasjoner, scope-grants,
// UI-extension-points, theme-marketplace og payouts. Selve sandbox-
// runtime, Stripe Connect-payout-eksekvering og iframe-rendering er
// gated bak `APP_MARKETPLACE_ENABLED` inntil sikkerhets-policyen
// (`docs/architecture/22-app-marketplace-policy.md`) er signert.
//
// Pris-felter er ØRE (jf. replit.md gotcha). Multi-tenant: alle
// installasjons-/payout-rader er scopet til `tenant_id`. App- og
// theme-katalogen er global (app-utvikler-eid).

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  integer,
  timestamp,
  boolean,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// marketplace_apps — utvikler-eid app i katalog.
// =====================================================================
export const APP_CATEGORIES = [
  "marketing",
  "analytics",
  "shipping",
  "accounting",
  "support",
  "content",
  "ai",
  "other",
] as const;
export type AppCategory = (typeof APP_CATEGORIES)[number];

export const APP_STATUSES = ["draft", "review", "approved", "suspended"] as const;
export type AppStatus = (typeof APP_STATUSES)[number];

export const marketplaceApps = pgTable(
  "marketplace_apps",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    developerSlug: text("developer_slug").notNull(),
    developerName: text("developer_name").notNull(),
    developerEmail: text("developer_email").notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    tagline: text("tagline"),
    description: text("description"),
    iconUrl: text("icon_url"),
    category: text("category").notNull().default("other"),
    homepageUrl: text("homepage_url"),
    supportUrl: text("support_url"),
    privacyUrl: text("privacy_url"),
    pricingType: text("pricing_type").notNull().default("free"),
    monthlyPriceOre: integer("monthly_price_ore").notNull().default(0),
    oneTimePriceOre: integer("one_time_price_ore").notNull().default(0),
    revenueShareBps: integer("revenue_share_bps").notNull().default(2000),
    status: text("status").notNull().default("draft"),
    rejectedReason: text("rejected_reason"),
    // Task #2873 — felles Stripe Connect-payout for app-utviklere. Samme
    // mekanikk som Modul M (vendor): Express-konto, OAuth-link, KYC-gate.
    developerStripeAccountId: text("developer_stripe_account_id"),
    developerCountry: text("developer_country").notNull().default("NO"),
    developerChargesEnabled: boolean("developer_charges_enabled").notNull().default(false),
    developerPayoutsEnabled: boolean("developer_payouts_enabled").notNull().default(false),
    developerKycCompletedAt: timestamp("developer_kyc_completed_at"),
    payoutCurrency: text("payout_currency").notNull().default("NOK"),
    payoutSchedule: text("payout_schedule").notNull().default("monthly"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    slugUq: uniqueIndex("marketplace_apps_slug_uq").on(t.slug),
    statusIdx: index("marketplace_apps_status_idx").on(t.status),
    categoryIdx: index("marketplace_apps_category_idx").on(t.category),
  }),
);

export const insertMarketplaceAppSchema = createInsertSchema(marketplaceApps).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertMarketplaceApp = z.infer<typeof insertMarketplaceAppSchema>;
export type MarketplaceApp = typeof marketplaceApps.$inferSelect;

// =====================================================================
// marketplace_app_versions — semver-versjoner med manifest og bundle.
// =====================================================================
export const marketplaceAppVersions = pgTable(
  "marketplace_app_versions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    appId: varchar("app_id").notNull().references(() => marketplaceApps.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    manifest: jsonb("manifest").notNull().default(sql`'{}'::jsonb`),
    bundleUrl: text("bundle_url"),
    bundleHash: text("bundle_hash"),
    requestedScopes: text("requested_scopes").array().notNull().default(sql`'{}'::text[]`),
    sandboxEndpoint: text("sandbox_endpoint"),
    publishedAt: timestamp("published_at"),
    isCurrent: boolean("is_current").notNull().default(false),
    changelog: text("changelog"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    appVersionUq: uniqueIndex("marketplace_app_versions_app_version_uq").on(t.appId, t.version),
    currentIdx: index("marketplace_app_versions_current_idx").on(t.appId, t.isCurrent),
  }),
);
export const insertMarketplaceAppVersionSchema = createInsertSchema(marketplaceAppVersions).omit({
  id: true,
  createdAt: true,
});
export type InsertMarketplaceAppVersion = z.infer<typeof insertMarketplaceAppVersionSchema>;
export type MarketplaceAppVersion = typeof marketplaceAppVersions.$inferSelect;

// =====================================================================
// marketplace_app_installations — tenant installerer en versjon.
// =====================================================================
export const APP_INSTALLATION_STATUSES = ["pending", "active", "suspended", "uninstalled"] as const;
export type AppInstallationStatus = (typeof APP_INSTALLATION_STATUSES)[number];

export const marketplaceAppInstallations = pgTable(
  "marketplace_app_installations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    appId: varchar("app_id").notNull().references(() => marketplaceApps.id, { onDelete: "restrict" }),
    versionId: varchar("version_id").notNull().references(() => marketplaceAppVersions.id),
    installedByUserId: varchar("installed_by_user_id"),
    status: text("status").notNull().default("pending"),
    settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
    suspendedReason: text("suspended_reason"),
    installedAt: timestamp("installed_at").defaultNow().notNull(),
    uninstalledAt: timestamp("uninstalled_at"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    tenantAppUq: uniqueIndex("marketplace_app_installations_tenant_app_uq").on(t.tenantId, t.appId),
    tenantIdx: index("marketplace_app_installations_tenant_idx").on(t.tenantId),
    statusIdx: index("marketplace_app_installations_status_idx").on(t.status),
  }),
);
export const insertMarketplaceAppInstallationSchema = createInsertSchema(marketplaceAppInstallations).omit({
  id: true,
  installedAt: true,
  updatedAt: true,
});
export type InsertMarketplaceAppInstallation = z.infer<typeof insertMarketplaceAppInstallationSchema>;
export type MarketplaceAppInstallation = typeof marketplaceAppInstallations.$inferSelect;

// =====================================================================
// marketplace_app_scope_grants — per-scope godkjenning + revoke-spor.
// =====================================================================
export const marketplaceAppScopeGrants = pgTable(
  "marketplace_app_scope_grants",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    installationId: varchar("installation_id").notNull().references(() => marketplaceAppInstallations.id, { onDelete: "cascade" }),
    tenantId: varchar("tenant_id").notNull(),
    scope: text("scope").notNull(),
    grantedAt: timestamp("granted_at").defaultNow().notNull(),
    grantedByUserId: varchar("granted_by_user_id"),
    revokedAt: timestamp("revoked_at"),
    revokedByUserId: varchar("revoked_by_user_id"),
  },
  (t) => ({
    installScopeUq: uniqueIndex("marketplace_scope_grants_install_scope_uq").on(t.installationId, t.scope),
    tenantIdx: index("marketplace_scope_grants_tenant_idx").on(t.tenantId),
  }),
);
export const insertMarketplaceAppScopeGrantSchema = createInsertSchema(marketplaceAppScopeGrants).omit({
  id: true,
  grantedAt: true,
});
export type InsertMarketplaceAppScopeGrant = z.infer<typeof insertMarketplaceAppScopeGrantSchema>;
export type MarketplaceAppScopeGrant = typeof marketplaceAppScopeGrants.$inferSelect;

// =====================================================================
// marketplace_app_ui_extensions — slot-baserte UI-utvidelser.
// =====================================================================
export const UI_EXTENSION_SLOTS = [
  "admin.order.detail.tab",
  "admin.product.sidebar.widget",
  "admin.customer.detail.tab",
  "admin.dashboard.widget",
] as const;
export type UiExtensionSlot = (typeof UI_EXTENSION_SLOTS)[number];

export const marketplaceAppUiExtensions = pgTable(
  "marketplace_app_ui_extensions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    versionId: varchar("version_id").notNull().references(() => marketplaceAppVersions.id, { onDelete: "cascade" }),
    slot: text("slot").notNull(),
    label: text("label").notNull(),
    iframeUrl: text("iframe_url").notNull(),
    postmessagePubkey: text("postmessage_pubkey"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    versionSlotIdx: index("marketplace_ui_ext_version_slot_idx").on(t.versionId, t.slot),
  }),
);
export const insertMarketplaceAppUiExtensionSchema = createInsertSchema(marketplaceAppUiExtensions).omit({
  id: true,
  createdAt: true,
});
export type InsertMarketplaceAppUiExtension = z.infer<typeof insertMarketplaceAppUiExtensionSchema>;
export type MarketplaceAppUiExtension = typeof marketplaceAppUiExtensions.$inferSelect;

// =====================================================================
// marketplace_theme_bundles — storefront-template-marketplace.
// =====================================================================
export const THEME_STATUSES = ["draft", "review", "approved", "suspended"] as const;
export type ThemeStatus = (typeof THEME_STATUSES)[number];

export const marketplaceThemeBundles = pgTable(
  "marketplace_theme_bundles",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    developerSlug: text("developer_slug").notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    previewUrl: text("preview_url"),
    bundleUrl: text("bundle_url"),
    bundleHash: text("bundle_hash"),
    bundleSignature: text("bundle_signature"),
    version: text("version").notNull().default("0.1.0"),
    priceOre: integer("price_ore").notNull().default(0),
    revenueShareBps: integer("revenue_share_bps").notNull().default(2000),
    status: text("status").notNull().default("draft"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    devSlugUq: uniqueIndex("marketplace_theme_bundles_dev_slug_uq").on(t.developerSlug, t.slug),
    statusIdx: index("marketplace_theme_bundles_status_idx").on(t.status),
  }),
);
export const insertMarketplaceThemeBundleSchema = createInsertSchema(marketplaceThemeBundles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertMarketplaceThemeBundle = z.infer<typeof insertMarketplaceThemeBundleSchema>;
export type MarketplaceThemeBundle = typeof marketplaceThemeBundles.$inferSelect;

// =====================================================================
// marketplace_app_payouts — periode-payouts per app-utvikler per tenant.
// =====================================================================
export const APP_PAYOUT_STATUSES = ["pending", "paid", "failed"] as const;
export type AppPayoutStatus = (typeof APP_PAYOUT_STATUSES)[number];

export const marketplaceAppPayouts = pgTable(
  "marketplace_app_payouts",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    appId: varchar("app_id").notNull().references(() => marketplaceApps.id),
    periodStart: timestamp("period_start").notNull(),
    periodEnd: timestamp("period_end").notNull(),
    grossOre: integer("gross_ore").notNull().default(0),
    platformFeeOre: integer("platform_fee_ore").notNull().default(0),
    vendorPayoutOre: integer("vendor_payout_ore").notNull().default(0),
    currency: text("currency").notNull().default("NOK"),
    status: text("status").notNull().default("pending"),
    stripeTransferId: text("stripe_transfer_id"),
    // Task #2873 — felles payout-rør med Modul M.
    stripePayoutId: text("stripe_payout_id"),
    idempotencyKey: text("idempotency_key"),
    failureReason: text("failure_reason"),
    reportPdfKey: text("report_pdf_key"),
    reportCsvKey: text("report_csv_key"),
    installationCount: integer("installation_count").notNull().default(0),
    triggeredBy: varchar("triggered_by"),
    triggeredAt: timestamp("triggered_at"),
    paidAt: timestamp("paid_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    tenantAppPeriodUq: uniqueIndex("marketplace_app_payouts_tenant_app_period_uq").on(t.tenantId, t.appId, t.periodStart),
    statusIdx: index("marketplace_app_payouts_status_idx").on(t.status),
  }),
);
export const insertMarketplaceAppPayoutSchema = createInsertSchema(marketplaceAppPayouts).omit({
  id: true,
  createdAt: true,
});
export type InsertMarketplaceAppPayout = z.infer<typeof insertMarketplaceAppPayoutSchema>;
export type MarketplaceAppPayout = typeof marketplaceAppPayouts.$inferSelect;
