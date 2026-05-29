import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, uniqueIndex, real, foreignKey, primaryKey, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { fronts } from "./fronts";

export const adPlatformConnections = pgTable("ad_platform_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  platform: text("platform").notNull(),
  accountId: text("account_id"),
  accountName: text("account_name"),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  tokenExpiresAt: timestamp("token_expires_at"),
  status: text("status").notNull().default("disconnected"),
  lastSyncAt: timestamp("last_sync_at"),
  lastSuccessfulSync: timestamp("last_successful_sync"),
  consecutiveErrors: integer("consecutive_errors").default(0),
  syncFrequency: text("sync_frequency").default("3x_daily"),
  syncError: text("sync_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertAdPlatformConnectionSchema = createInsertSchema(adPlatformConnections).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertAdPlatformConnection = z.infer<typeof insertAdPlatformConnectionSchema>;
export type AdPlatformConnection = typeof adPlatformConnections.$inferSelect;

export const adSpend = pgTable("ad_spend", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  platform: text("platform").notNull(),
  campaignId: text("campaign_id"),
  campaignName: text("campaign_name"),
  adsetName: text("adset_name"),
  date: timestamp("date").notNull(),
  spend: integer("spend").notNull().default(0),
  impressions: integer("impressions").default(0),
  clicks: integer("clicks").default(0),
  conversions: integer("conversions_count").default(0),
  reach: integer("reach").default(0),
  cpm: integer("cpm").default(0),
  cpc: integer("cpc").default(0),
  ctr: integer("ctr").default(0),
  currency: text("currency").default("NOK"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ad_spend_platform_date_idx").on(table.platform, table.date),
  index("ad_spend_campaign_idx").on(table.campaignId),
  uniqueIndex("ad_spend_platform_campaign_date_uniq").on(table.platform, table.campaignId, table.date),
]);

export const insertAdSpendSchema = createInsertSchema(adSpend).omit({
  id: true,
  createdAt: true,
});

export type InsertAdSpend = z.infer<typeof insertAdSpendSchema>;
export type AdSpend = typeof adSpend.$inferSelect;

export const adCampaigns = pgTable("ad_campaigns", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  objective: text("objective").notNull().default("conversions"),
  status: text("status").notNull().default("draft"),
  platform: text("platform").default("custom"),
  targetAudience: jsonb("target_audience"),
  budget: integer("budget"),
  budgetType: text("budget_type").default("daily"),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  notes: text("notes"),
  totalSpend: integer("total_spend").default(0),
  totalConversions: integer("total_conversions").default(0),
  totalRevenue: integer("total_revenue").default(0),
  goalType: text("goal_type").default("conversions"),
  goalValue: integer("goal_value"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  shareToken: varchar("share_token").unique(),
  pricingModel: text("pricing_model").default("cpm"),
  partnerId: varchar("partner_id"),
  costPerUnit: integer("cost_per_unit"),
  articleId: varchar("article_id"),
  source: text("source").default("manual"),
  suggestedAngles: jsonb("suggested_angles"),
  // Task #717 — Front-tilhørighet for ad-kampanjer.
  // Når satt: kampanjen tilskrives denne fronten i natt-rapporten og i
  // partner-rapporter. Når null: arvet til default-fronten av rapport-
  // jobbene (bakoverkompatibelt med eksisterende rader). ON DELETE SET
  // NULL slik at sletting av en front ikke etterlater dangling FK-er;
  // rapporten faller tilbake til default-attribusjon for slike rader.
  frontId: varchar("front_id").references(() => fronts.id, { onDelete: "set null" }),
  // Task #740 — Cross-front bulk-publishing.
  // `sourceCampaignId` peker tilbake til original-kampanjen når denne er en
  // kopi publisert til en annen front. NULL = original / standalone. Self-FK
  // med ON DELETE SET NULL slik at sletting av kilden ikke etterlater
  // dangling FK-er; kopiene lever videre uavhengig.
  sourceCampaignId: varchar("source_campaign_id"),
  // Task #1086 — Auto-re-push når kilden oppdateres.
  // Når satt til true på en kopi-rad (sourceCampaignId IS NOT NULL), vil
  // PATCH/PUT på kilde-kampanjen automatisk re-pushe felter til denne
  // kopien. Per-front override på `name` bevares. Default false — opt-in
  // per kopi via Cross-front sync-panelet.
  autoRepush: boolean("auto_repush").default(false).notNull(),
  // Task #1231 — Sporer når kopien sist ble pushet (manuelt eller automatisk)
  // fra kilden. Sammenlignes med `updatedAt` for å oppdage lokale endringer
  // siden forrige push. NULL = aldri pushet etter opprettelse. Hvis
  // updatedAt > denne, hopper auto-repush over kopien og logger en
  // `cross_front_repush_auto_skipped`-audit-rad.
  // Task #1230 — Samme kolonne brukes av CrossFrontSyncIndicator for å vise
  // "Sist auto-synket: ..." per kopi og trigge toast når auto-sync har
  // forplantet seg til kopiene.
  lastAutoRepushedAt: timestamp("last_auto_repushed_at"),
  // Task #1492 — Pause auto-sync midlertidig på kilden. Settes på kilde-
  // raden (sourceCampaignId IS NULL) når editor jobber med en større
  // omskrivning. Mens true hopper `autoRepushCampaign` over alle pushes
  // for denne kilden uavhengig av per-kopi `autoRepush`-flagg. Default
  // false — opt-in via knapp i CrossFrontSyncIndicator.
  autoRepushPaused: boolean("auto_repush_paused").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("ad_campaigns_front_idx").on(table.frontId),
  index("ad_campaigns_source_campaign_idx").on(table.sourceCampaignId),
]);

export const insertAdCampaignSchema = createInsertSchema(adCampaigns).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertAdCampaign = z.infer<typeof insertAdCampaignSchema>;
export type AdCampaign = typeof adCampaigns.$inferSelect;

export const adSets = pgTable("ad_sets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull(),
  name: text("name").notNull(),
  format: text("format").notNull().default("native"),
  bannerSizes: text("banner_sizes").array().default(sql`'{}'::text[]`),
  placementTypes: text("placement_types").array().default(sql`'{}'::text[]`),
  status: text("status").notNull().default("active"),
  targeting: jsonb("targeting"),
  budget: integer("budget"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("ad_sets_campaign_idx").on(table.campaignId),
  index("ad_sets_format_idx").on(table.format),
]);

export const insertAdSetSchema = createInsertSchema(adSets).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertAdSet = z.infer<typeof insertAdSetSchema>;
export type AdSet = typeof adSets.$inferSelect;

export const campaignLandingPages = pgTable("campaign_landing_pages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull(),
  url: text("url").notNull(),
  label: text("label"),
  isDefault: boolean("is_default").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("campaign_lp_campaign_idx").on(table.campaignId),
]);

export const insertCampaignLandingPageSchema = createInsertSchema(campaignLandingPages).omit({
  id: true,
  createdAt: true,
});
export type InsertCampaignLandingPage = z.infer<typeof insertCampaignLandingPageSchema>;
export type CampaignLandingPage = typeof campaignLandingPages.$inferSelect;

// =====================================================================
// Subscription campaigns (task #194). Each row is a sales offer that
// links a landing page (+ optional UTM campaign) to a subscription plan
// and an optional start phase. Resolved on render and on POST /api/order/create
// so attribution flows all the way through to renewals.
// =====================================================================

export const subscriptionCampaigns = pgTable("subscription_campaigns", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  // Plan + optional starting phase (null = use the plan's natural phase 1).
  planId: varchar("plan_id").notNull(),
  startPhaseId: varchar("start_phase_id"),
  status: text("status").notNull().default("active"),
  validFrom: timestamp("valid_from"),
  validUntil: timestamp("valid_until"),
  // Display copy used by the resolver — fallbacks to the plan when null.
  heroTitle: text("hero_title"),
  heroSubtitle: text("hero_subtitle"),
  displayPriceText: text("display_price_text"),
  displayCycleText: text("display_cycle_text"),
  termsText: text("terms_text"),
  ctaLabel: text("cta_label"),
  // Optional explicit UTM campaign value the resolver can match on.
  utmCampaign: text("utm_campaign"),
  notes: text("notes"),
  // Task #623 — SEO-meta for landings-side rendret av storefront
  // (`/landing/:slug`). Faller tilbake på `heroTitle`/`heroSubtitle` i
  // storage-laget når disse er null så eksisterende kampanjer får
  // tittel/beskrivelse uten endring.
  metaTitle: text("meta_title"),
  metaDescription: text("meta_description"),
  ogImage: text("og_image"),
  // Task #1869: Når flere kampanjer matcher samme path/utm velger
  // resolveren den med høyest `priority`. Innenfor samme priority
  // splittes trafikken vektet etter `weight` (deterministisk hash på
  // visitor-id, slik at samme bruker ser samme variant).
  priority: integer("priority").notNull().default(0),
  weight: integer("weight").notNull().default(100),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("subscription_campaigns_slug_idx").on(table.slug),
  index("subscription_campaigns_plan_idx").on(table.planId),
  index("subscription_campaigns_status_idx").on(table.status),
  index("subscription_campaigns_utm_idx").on(table.utmCampaign),
  index("subscription_campaigns_priority_idx").on(table.priority),
]);

// =====================================================================
// Task #623 — Landings-side-blokker per kampanje. Hver rad er én blokk
// (hero, features, testimonials, faq, cta, richtext, …) med fri-form
// `props` (jsonb) som storefront-komponenten plukker fra. Blokker er
// sortert med `position`. Når ingen rader finnes for en kampanje
// genererer storage-laget en auto-hero-blokk fra display-tekstene på
// `subscriptionCampaigns` slik at gamle kampanjer aldri går tomme.
// =====================================================================

export const CAMPAIGN_LANDING_BLOCK_KINDS = [
  "hero",
  "features",
  "testimonials",
  "faq",
  "cta",
  "richtext",
  "image",
  "video",
] as const;
export type CampaignLandingBlockKind = typeof CAMPAIGN_LANDING_BLOCK_KINDS[number];

export const campaignLandingBlocks = pgTable("campaign_landing_blocks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull(),
  position: integer("position").notNull().default(0),
  kind: text("kind").notNull(),
  props: jsonb("props").notNull().default(sql`'{}'::jsonb`),
  styling: jsonb("styling"),
  // Task #1119 — Per-segment overstyring av blokk-props (returning /
  // subscriber). `props` er Standard (anonymous) og `propsBySegment`
  // overstyrer per segment. Manglende segment-nøkler faller tilbake til
  // `props` på render-tid (samme mønster som SegmentHero).
  propsBySegment: jsonb("props_by_segment").$type<{
    returning?: Record<string, unknown> | null;
    subscriber?: Record<string, unknown> | null;
  } | null>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.campaignId],
    foreignColumns: [subscriptionCampaigns.id],
    name: "campaign_landing_blocks_campaign_fk",
  }).onDelete("cascade"),
  index("campaign_landing_blocks_campaign_pos_idx").on(table.campaignId, table.position),
]);

export const insertCampaignLandingBlockSchema = createInsertSchema(campaignLandingBlocks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCampaignLandingBlock = z.infer<typeof insertCampaignLandingBlockSchema>;
export type CampaignLandingBlock = typeof campaignLandingBlocks.$inferSelect;

export const insertSubscriptionCampaignSchema = createInsertSchema(subscriptionCampaigns).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSubscriptionCampaign = z.infer<typeof insertSubscriptionCampaignSchema>;
export type SubscriptionCampaign = typeof subscriptionCampaigns.$inferSelect;
export type UpdateSubscriptionCampaign = Partial<InsertSubscriptionCampaign> & { updatedAt?: Date };

// Many-to-one bindings from a public landing route ("/bestill", "/lp/oktober"
// or any other path) to a subscription campaign. The resolver picks the
// best match (path, then UTM, then slug) and falls through if nothing fits.
export const subscriptionCampaignPages = pgTable("subscription_campaign_pages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Eksplisitt FK-navn under PostgreSQL-grensa på 63 tegn — auto-navnet
  // trunkeres ellers og drizzle-kit oppdager aldri en match (drift-loop).
  campaignId: varchar("campaign_id").notNull(),
  // Stored normalized: lowercase, leading slash, no trailing slash, no query.
  pagePath: text("page_path").notNull(),
  isDefault: boolean("is_default").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.campaignId],
    foreignColumns: [subscriptionCampaigns.id],
    name: "subscription_campaign_pages_campaign_fk",
  }).onDelete("cascade"),
  index("subscription_campaign_pages_campaign_idx").on(table.campaignId),
  // Lookup by path (the resolver narrows by status afterwards). Intentionally
  // NOT unique: lifecycle operations like preparing a scheduled replacement
  // alongside the currently-active campaign require two rows on the same
  // path. The "one active campaign per path" invariant is enforced in
  // application code (see `replaceCampaignPages` in
  // server/storage/subscription-campaigns.ts).
  index("subscription_campaign_pages_path_idx").on(table.pagePath),
]);

export const insertSubscriptionCampaignPageSchema = createInsertSchema(subscriptionCampaignPages).omit({
  id: true,
  createdAt: true,
});
export type InsertSubscriptionCampaignPage = z.infer<typeof insertSubscriptionCampaignPageSchema>;
export type SubscriptionCampaignPage = typeof subscriptionCampaignPages.$inferSelect;

export const adCreatives = pgTable("ad_creatives", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull(),
  name: text("name").notNull(),
  copyFramework: text("copy_framework").default("benefit_focused"),
  primaryText: text("primary_text"),
  headline: text("headline"),
  description: text("description"),
  callToAction: text("call_to_action").default("SHOP_NOW"),
  imageUrl: text("image_url"),
  imagePath: text("image_path"),
  landingPageUrl: text("landing_page_url").default("https://betakaroten.plus"),
  status: text("status").notNull().default("draft"),
  aiGenerated: boolean("ai_generated").default(false),
  generationPrompt: text("generation_prompt"),
  generationContext: jsonb("generation_context"),
  studioProjectId: varchar("studio_project_id"),
  // Task #2113 — Utgående publisering til Meta/Google. Når en redaktør
  // publiserer en kreativ til en ekstern annonse-plattform lagrer vi
  // ekstern-id, plattform og kampanje-id her slik at neste read-side-sync
  // (`processAdSync` → `matchExternalAds`) kan matche spend tilbake til
  // den interne kreativen. `publishedBy` er admin-bruker (audit-spor).
  // `publishStatus` ved publisering = "published" | "failed" | "pending"
  // | "paused" ("paused" settes av Task #2125 pause-route).
  // Task #2124 — periodisk status-sync overskriver senere med plattformens
  // review-status: "active" | "paused" | "pending_review" | "rejected" |
  // "removed". `publishError` viser siste publisering-feil eller (ved
  // "rejected") plattformens review-feedback.
  externalPlatform: text("external_platform"),
  externalAdId: text("external_ad_id"),
  externalCampaignId: text("external_campaign_id"),
  publishedAt: timestamp("published_at"),
  publishedBy: text("published_by"),
  publishStatus: text("publish_status"),
  publishError: text("publish_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("ad_creatives_campaign_idx").on(table.campaignId),
  index("ad_creatives_external_idx").on(table.externalPlatform, table.externalAdId),
]);

export const insertAdCreativeSchema = createInsertSchema(adCreatives).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertAdCreative = z.infer<typeof insertAdCreativeSchema>;
export type AdCreative = typeof adCreatives.$inferSelect;

export const adCreativeVariants = pgTable("ad_creative_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  creativeId: varchar("creative_id").notNull(),
  campaignId: varchar("campaign_id").notNull(),
  variantLabel: text("variant_label").notNull().default("A"),
  utmId: text("utm_id"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmContent: text("utm_content").notNull(),
  primaryText: text("primary_text"),
  headline: text("headline"),
  description: text("description"),
  callToAction: text("call_to_action").default("SHOP_NOW"),
  imageUrl: text("image_url"),
  imagePath: text("image_path"),
  logoUrl: text("logo_url"),
  trackingUrl: text("tracking_url"),
  status: text("status").notNull().default("active"),
  impressions: integer("impressions").default(0),
  clicks: integer("clicks").default(0),
  spend: integer("spend").default(0),
  conversions: integer("conversions").default(0),
  revenue: integer("revenue").default(0),
  cpa: integer("cpa").default(0),
  roas: text("roas").default("0"),
  ctr: text("ctr").default("0"),
  notes: text("notes"),
  adSetId: varchar("ad_set_id"),
  landingPageId: varchar("landing_page_id"),
  adFormat: text("ad_format"),
  bannerSize: text("banner_size"),
  placementType: text("placement_type"),
  partnerVisible: boolean("partner_visible").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("ad_variants_creative_idx").on(table.creativeId),
  index("ad_variants_campaign_idx").on(table.campaignId),
  index("ad_variants_utm_idx").on(table.utmContent),
  index("ad_variants_adset_idx").on(table.adSetId),
]);

export const insertAdCreativeVariantSchema = createInsertSchema(adCreativeVariants).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertAdCreativeVariant = z.infer<typeof insertAdCreativeVariantSchema>;
export type AdCreativeVariant = typeof adCreativeVariants.$inferSelect;

export const adPerformanceSnapshots = pgTable("ad_performance_snapshots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  variantId: varchar("variant_id").notNull(),
  platform: text("platform").default("internal"),
  date: timestamp("date").notNull(),
  impressions: integer("impressions").default(0),
  clicks: integer("clicks").default(0),
  spend: integer("spend").default(0),
  conversions: integer("conversions").default(0),
  revenue: integer("revenue").default(0),
  cpa: integer("cpa").default(0),
  roas: text("roas").default("0"),
  ctr: text("ctr").default("0"),
  frequency: text("frequency").default("0"),
  cpm: integer("cpm").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ad_perf_variant_date_idx").on(table.variantId, table.date),
]);

export const insertAdPerformanceSnapshotSchema = createInsertSchema(adPerformanceSnapshots).omit({
  id: true,
  createdAt: true,
});

export type InsertAdPerformanceSnapshot = z.infer<typeof insertAdPerformanceSnapshotSchema>;
export type AdPerformanceSnapshot = typeof adPerformanceSnapshots.$inferSelect;

export const admarketSyncLog = pgTable("admarket_sync_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  status: text("status").notNull().default("pending"),
  campaignsFound: integer("campaigns_found").default(0),
  campaignsMatched: integer("campaigns_matched").default(0),
  snapshotsCreated: integer("snapshots_created").default(0),
  errorMessage: text("error_message"),
  syncData: jsonb("sync_data"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAdmarketSyncLogSchema = createInsertSchema(admarketSyncLog).omit({
  id: true,
  createdAt: true,
});

export type InsertAdmarketSyncLog = z.infer<typeof insertAdmarketSyncLogSchema>;
export type AdmarketSyncLog = typeof admarketSyncLog.$inferSelect;

export const adSearchTerms = pgTable("ad_search_terms", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  platform: text("platform").notNull().default("google"),
  campaignId: text("campaign_id"),
  campaignName: text("campaign_name"),
  adGroupId: text("ad_group_id"),
  adGroupName: text("ad_group_name"),
  searchTerm: text("search_term").notNull(),
  matchType: text("match_type"),
  impressions: integer("impressions").default(0),
  clicks: integer("clicks").default(0),
  conversions: integer("conversions").default(0),
  spend: integer("spend").default(0),
  ctr: text("ctr").default("0"),
  conversionRate: text("conversion_rate").default("0"),
  date: timestamp("date").notNull(),
  syncedAt: timestamp("synced_at").defaultNow().notNull(),
}, (table) => [
  index("ad_search_terms_term_date_idx").on(table.searchTerm, table.date),
  index("ad_search_terms_campaign_date_idx").on(table.campaignId, table.date),
  uniqueIndex("ad_search_terms_term_campaign_date_uniq").on(table.searchTerm, table.campaignId, table.date),
]);

export const insertAdSearchTermSchema = createInsertSchema(adSearchTerms).omit({
  id: true,
  syncedAt: true,
});

export type InsertAdSearchTerm = z.infer<typeof insertAdSearchTermSchema>;
export type AdSearchTerm = typeof adSearchTerms.$inferSelect;

export const adLevelPerformance = pgTable("ad_level_performance", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  platform: text("platform").notNull(),
  campaignId: text("campaign_id"),
  campaignName: text("campaign_name"),
  adsetId: text("adset_id"),
  adsetName: text("adset_name"),
  adId: text("ad_id").notNull(),
  adName: text("ad_name"),
  headline: text("headline"),
  primaryText: text("primary_text"),
  description: text("description"),
  imageUrl: text("image_url"),
  impressions: integer("impressions").default(0),
  clicks: integer("clicks").default(0),
  conversions: integer("conversions").default(0),
  spend: integer("spend").default(0),
  ctr: text("ctr").default("0"),
  cpc: integer("cpc").default(0),
  cpa: integer("cpa").default(0),
  roas: text("roas").default("0"),
  reach: integer("reach").default(0),
  frequency: text("frequency").default("0"),
  date: timestamp("date").notNull(),
  syncedAt: timestamp("synced_at").defaultNow().notNull(),
}, (table) => [
  index("ad_level_perf_platform_ad_date_idx").on(table.platform, table.adId, table.date),
  index("ad_level_perf_campaign_date_idx").on(table.campaignId, table.date),
  uniqueIndex("ad_level_perf_platform_ad_date_uniq").on(table.platform, table.adId, table.date),
]);

export const insertAdLevelPerformanceSchema = createInsertSchema(adLevelPerformance).omit({
  id: true,
  syncedAt: true,
});

export type InsertAdLevelPerformance = z.infer<typeof insertAdLevelPerformanceSchema>;
export type AdLevelPerformance = typeof adLevelPerformance.$inferSelect;

export const adOptimizationReports = pgTable("ad_optimization_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  reportJson: jsonb("report_json").notNull(),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type AdOptimizationReport = typeof adOptimizationReports.$inferSelect;

export const marketingWebhookKeys = pgTable("marketing_webhook_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  label: text("label").notNull(),
  keyHash: text("key_hash").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  platform: text("platform").default("all"),
  isActive: boolean("is_active").default(true).notNull(),
  lastUsedAt: timestamp("last_used_at"),
  requestCount: integer("request_count").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type MarketingWebhookKey = typeof marketingWebhookKeys.$inferSelect;

export const webhookSyncLog = pgTable("webhook_sync_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  keyId: varchar("key_id"),
  platform: text("platform").notNull(),
  entriesImported: integer("entries_imported").default(0).notNull(),
  entriesUpdated: integer("entries_updated").default(0).notNull(),
  entriesErrored: integer("entries_errored").default(0).notNull(),
  errorDetails: jsonb("error_details"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("webhook_sync_log_created_idx").on(table.createdAt),
]);

export type WebhookSyncLog = typeof webhookSyncLog.$inferSelect;

export const impressionEvents = pgTable("impression_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  variantId: varchar("variant_id").notNull(),
  campaignId: varchar("campaign_id").notNull(),
  utmId: text("utm_id"),
  utmContent: text("utm_content"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  referer: text("referer"),
  adSetId: varchar("ad_set_id"),
  bannerSize: text("banner_size"),
  placementType: text("placement_type"),
  publisherDomain: text("publisher_domain"),
  impressionId: text("impression_id"),
  // Task #3020 — Multi-touch attribution.
  // visitorId kobler interne annonse-impresjoner tilbake til en besøkende
  // (og via orders.visitor_id til en kunde). tenantId brukes for å scope
  // attributionsspørringene i profit-facts-snapshot slik at vi ikke
  // kryssbesmitter tenant-data. Begge er nullable for bakoverkompatibilitet.
  visitorId: text("visitor_id"),
  tenantId: varchar("tenant_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("impression_events_variant_idx").on(table.variantId),
  index("impression_events_campaign_idx").on(table.campaignId),
  index("impression_events_created_idx").on(table.createdAt),
  index("impression_events_impression_id_idx").on(table.impressionId),
  index("impression_events_visitor_idx").on(table.visitorId),
  index("impression_events_tenant_idx").on(table.tenantId),
]);

export const insertImpressionEventSchema = createInsertSchema(impressionEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertImpressionEvent = z.infer<typeof insertImpressionEventSchema>;
export type ImpressionEvent = typeof impressionEvents.$inferSelect;

export const clickEvents = pgTable("click_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  variantId: varchar("variant_id").notNull(),
  campaignId: varchar("campaign_id").notNull(),
  adSetId: varchar("ad_set_id"),
  landingPageUrl: text("landing_page_url"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  utmContent: text("utm_content"),
  adFormat: text("ad_format"),
  bannerSize: text("banner_size"),
  placementType: text("placement_type"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  referer: text("referer"),
  // Task #3020 — Multi-touch attribution.
  // visitorId kobler interne annonse-klikk tilbake til en besøkende og via
  // orders.visitor_id til en kunde. tenantId for tenant-scoping i snapshot.
  // Begge er nullable for bakoverkompatibilitet med eksisterende rader.
  visitorId: text("visitor_id"),
  tenantId: varchar("tenant_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("click_events_variant_idx").on(table.variantId),
  index("click_events_campaign_idx").on(table.campaignId),
  index("click_events_created_idx").on(table.createdAt),
  index("click_events_visitor_idx").on(table.visitorId),
  index("click_events_tenant_idx").on(table.tenantId),
]);

export const insertClickEventSchema = createInsertSchema(clickEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertClickEvent = z.infer<typeof insertClickEventSchema>;
export type ClickEvent = typeof clickEvents.$inferSelect;

export const marketingExperiments = pgTable("marketing_experiments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  status: text("status").notNull().default("planned"),
  productSlug: text("product_slug"),
  platforms: text("platforms").array().default(sql`'{}'::text[]`),
  landingPages: text("landing_pages").array().default(sql`'{}'::text[]`),
  adTypes: text("ad_types").array().default(sql`'{}'::text[]`),
  weeklyBudget: integer("weekly_budget"),
  totalBudget: integer("total_budget"),
  utmCampaign: text("utm_campaign"),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  plannedDurationWeeks: integer("planned_duration_weeks"),
  goalDescription: text("goal_description"),
  goalMetric: text("goal_metric"),
  goalTarget: real("goal_target"),
  variantALabel: text("variant_a_label"),
  variantBLabel: text("variant_b_label"),
  trafficSplitA: integer("traffic_split_a"),
  minSampleSize: integer("min_sample_size"),
  runtimeDays: integer("runtime_days"),
  significancePct: integer("significance_pct"),
  createdBy: text("created_by").default("human"),
  aiProposalId: varchar("ai_proposal_id"),
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at"),
  // Task #2118 — kobler eksperiment til en konkret ad-kampanje slik at
  // KampanjeDetalj kan vise eksperiment-panel og snarvei. Nullable for
  // bakoverkomp. med eksperimenter som ikke er kampanje-spesifikke.
  adCampaignId: varchar("ad_campaign_id"),
  // Task #2128 — vinner-variant ("A" eller "B"), settes når admin
  // avslutter eksperimentet og kårer en vinner fra KampanjeDetalj.
  winnerVariant: text("winner_variant"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("mkt_experiments_status_idx").on(table.status),
  index("mkt_experiments_product_idx").on(table.productSlug),
  index("mkt_experiments_ad_campaign_idx").on(table.adCampaignId),
]);

export const insertMarketingExperimentSchema = createInsertSchema(marketingExperiments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  approvedAt: true,
  winnerVariant: true,
});
export type InsertMarketingExperiment = z.infer<typeof insertMarketingExperimentSchema>;
export type MarketingExperiment = typeof marketingExperiments.$inferSelect;

export const experimentResults = pgTable("experiment_results", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  experimentId: varchar("experiment_id").references(() => marketingExperiments.id).notNull(),
  date: timestamp("date").notNull(),
  landingPage: text("landing_page"),
  adType: text("ad_type"),
  platform: text("platform"),
  visits: integer("visits").default(0),
  conversions: integer("conversions_count").default(0),
  spend: integer("spend").default(0),
  revenue: integer("revenue").default(0),
  conversionRate: real("conversion_rate"),
  cpa: real("cpa"),
  roas: real("roas"),
}, (table) => [
  index("exp_results_experiment_idx").on(table.experimentId),
  index("exp_results_date_idx").on(table.date),
]);

export const insertExperimentResultSchema = createInsertSchema(experimentResults).omit({
  id: true,
});
export type InsertExperimentResult = z.infer<typeof insertExperimentResultSchema>;
export type ExperimentResult = typeof experimentResults.$inferSelect;

export const experimentInsights = pgTable("experiment_insights", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  experimentId: varchar("experiment_id").references(() => marketingExperiments.id).notNull(),
  insightType: text("insight_type").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  confidence: real("confidence"),
  dataPoints: jsonb("data_points"),
  actionRecommendation: text("action_recommendation"),
  acknowledged: boolean("acknowledged").default(false),
  appliedToExperiment: varchar("applied_to_experiment"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("exp_insights_experiment_idx").on(table.experimentId),
  index("exp_insights_type_idx").on(table.insightType),
]);

export const insertExperimentInsightSchema = createInsertSchema(experimentInsights).omit({
  id: true,
  createdAt: true,
});
export type InsertExperimentInsight = z.infer<typeof insertExperimentInsightSchema>;
export type ExperimentInsight = typeof experimentInsights.$inferSelect;

export const marketingKnowledgeBase = pgTable("marketing_knowledge_base", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  category: text("category").notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  source: text("source").notNull(),
  sourceUrl: text("source_url"),
  sourceDate: timestamp("source_date"),
  tags: text("tags").array().default(sql`'{}'::text[]`),
  confidence: real("confidence").default(0.5),
  validUntil: timestamp("valid_until"),
  isActive: boolean("is_active").default(true).notNull(),
  supersededBy: varchar("superseded_by"),
  relatedEntries: integer("related_entries").array().default(sql`'{}'::int[]`),
  hypothesisStatus: text("hypothesis_status"),
  linkedExperimentId: varchar("linked_experiment_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("mkb_category_idx").on(table.category),
  index("mkb_active_idx").on(table.isActive),
  index("mkb_hypothesis_status_idx").on(table.hypothesisStatus),
]);

export const insertMarketingKnowledgeBaseSchema = createInsertSchema(marketingKnowledgeBase).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertMarketingKnowledgeBase = z.infer<typeof insertMarketingKnowledgeBaseSchema>;
export type MarketingKnowledgeBase = typeof marketingKnowledgeBase.$inferSelect;

export const aiStrategyProposals = pgTable("ai_strategy_proposals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  proposalType: text("proposal_type").notNull(),
  title: text("title").notNull(),
  rationale: text("rationale").notNull(),
  proposedAction: jsonb("proposed_action"),
  supportingEvidence: jsonb("supporting_evidence"),
  priority: text("priority").notNull().default("medium"),
  status: text("status").notNull().default("draft"),
  feedback: text("feedback"),
  proposedBy: text("proposed_by").default("ai_strategist"),
  reviewedBy: text("reviewed_by"),
  reviewedAt: timestamp("reviewed_at"),
  implementedExperimentId: varchar("implemented_experiment_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("ai_proposals_status_idx").on(table.status),
  index("ai_proposals_type_idx").on(table.proposalType),
  index("ai_proposals_priority_idx").on(table.priority),
]);

export const insertAiStrategyProposalSchema = createInsertSchema(aiStrategyProposals).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  reviewedAt: true,
});
export type InsertAiStrategyProposal = z.infer<typeof insertAiStrategyProposalSchema>;
export type AiStrategyProposal = typeof aiStrategyProposals.$inferSelect;

export const marketingResearchLog = pgTable("marketing_research_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  researchDate: timestamp("research_date").notNull(),
  topicsSearched: text("topics_searched").array().default(sql`'{}'::text[]`),
  findingsSummary: text("findings_summary"),
  newKnowledgeEntries: integer("new_knowledge_entries").default(0),
  sourcesChecked: jsonb("sources_checked"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("mkr_research_date_idx").on(table.researchDate),
]);

export const insertMarketingResearchLogSchema = createInsertSchema(marketingResearchLog).omit({
  id: true,
  createdAt: true,
});
export type InsertMarketingResearchLog = z.infer<typeof insertMarketingResearchLogSchema>;
export type MarketingResearchLog = typeof marketingResearchLog.$inferSelect;

export const productEconomics = pgTable("product_economics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productName: text("product_name").notNull(),
  productSlug: text("product_slug").notNull().unique(),
  introPrice: integer("intro_price").notNull(),
  monthlyPrice: integer("monthly_price").notNull(),
  shippingCostIntro: integer("shipping_cost_intro").notNull().default(0),
  shippingCostRecurring: integer("shipping_cost_recurring").notNull().default(0),
  cogsPerUnit: integer("cogs_per_unit").notNull().default(0),
  platformFeePercent: real("platform_fee_percent").notNull().default(0),
  expectedRetentionMonths: integer("expected_retention_months").notNull().default(1),
  // Task #1706 — Eksplisitt abonnement-rabatt i prosent. Når satt
  // overstyrer den compare-pris-avledningen i `deriveSubscriptionVm`
  // (storefront-v1) slik at fronter som bruker `comparePriceMinor` til
  // noe annet — eller ikke har den i det hele tatt — kan styre "Spar
  // X%"-tallet på produktsiden direkte. NULL = fall tilbake på dagens
  // compare-pris-avledning (uendret oppførsel for eksisterende rader).
  subscriptionDiscountPercent: integer("subscription_discount_percent"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("product_economics_slug_idx").on(table.productSlug),
]);

export const insertProductEconomicsSchema = createInsertSchema(productEconomics).omit({
  id: true,
  createdAt: true,
});
export type InsertProductEconomics = z.infer<typeof insertProductEconomicsSchema>;
export type ProductEconomics = typeof productEconomics.$inferSelect;

export const CREATIVE_ASSET_TYPES = ["image", "video", "template", "text"] as const;
export type CreativeAssetType = typeof CREATIVE_ASSET_TYPES[number];

export const CREATIVE_PROJECT_STATUSES = ["draft", "brief", "angles_generated", "copy_generated", "in_progress", "review", "approved", "archived"] as const;
export type CreativeProjectStatus = typeof CREATIVE_PROJECT_STATUSES[number];

export const PLATFORM_FORMATS = {
  meta_feed: { width: 1080, height: 1080, label: "Meta Feed (1080×1080)" },
  stories: { width: 1080, height: 1920, label: "Stories/TikTok/Snapchat (1080×1920)" },
  vg_native: { width: 1200, height: 627, label: "VG Native/Google Display (1200×627)" },
} as const;
export type PlatformFormat = keyof typeof PLATFORM_FORMATS;

export const creativeProjects = pgTable("creative_projects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  brief: jsonb("brief"),
  objective: text("objective"),
  targetAudience: text("target_audience"),
  message: text("message"),
  platforms: text("platforms").array().default(sql`'{}'::text[]`),
  mediaType: text("media_type").notNull().default("text"),
  tone: text("tone").default("professional"),
  numVariants: integer("num_variants").notNull().default(2),
  angles: jsonb("angles"),
  status: text("status").notNull().default("draft"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("creative_projects_status_idx").on(table.status),
]);

export const insertCreativeProjectSchema = createInsertSchema(creativeProjects).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCreativeProject = z.infer<typeof insertCreativeProjectSchema>;
export type CreativeProject = typeof creativeProjects.$inferSelect;

export const creativeAssets = pgTable("creative_assets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  projectId: varchar("project_id"),
  type: text("type").notNull().default("text"),
  platform: text("platform"),
  format: text("format"),
  dimensions: jsonb("dimensions").$type<{ width: number; height: number }>(),
  fileUrl: text("file_url"),
  filePath: text("file_path"),
  metadata: jsonb("metadata"),
  angleIndex: integer("angle_index"),
  variantLabel: text("variant_label"),
  content: jsonb("content"),
  status: text("status").notNull().default("draft"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("creative_assets_project_idx").on(table.projectId),
  index("creative_assets_type_idx").on(table.type),
  index("creative_assets_platform_idx").on(table.platform),
]);

export const insertCreativeAssetSchema = createInsertSchema(creativeAssets).omit({
  id: true,
  createdAt: true,
});
export type InsertCreativeAsset = z.infer<typeof insertCreativeAssetSchema>;
export type CreativeAsset = typeof creativeAssets.$inferSelect;

export const productReferenceImages = pgTable("product_reference_images", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  angle: text("angle"),
  originalUrl: text("original_url"),
  transparentUrl: text("transparent_url"),
  width: integer("width"),
  height: integer("height"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("product_ref_images_angle_idx").on(table.angle),
]);

export const insertProductReferenceImageSchema = createInsertSchema(productReferenceImages).omit({
  id: true,
  createdAt: true,
});
export type InsertProductReferenceImage = z.infer<typeof insertProductReferenceImageSchema>;
export type ProductReferenceImage = typeof productReferenceImages.$inferSelect;

export const videoRenderJobs = pgTable("video_render_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  status: text("status").notNull().default("pending"),
  templateId: text("template_id").notNull(),
  format: text("format").notNull().default("9:16"),
  durationSec: integer("duration_sec").notNull().default(6),
  props: jsonb("props").notNull(),
  outputPath: text("output_path"),
  outputUrl: text("output_url"),
  mediaAssetId: varchar("media_asset_id"),
  campaignId: varchar("campaign_id"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("video_render_status_idx").on(table.status),
  index("video_render_campaign_idx").on(table.campaignId),
]);

export const insertVideoRenderJobSchema = createInsertSchema(videoRenderJobs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertVideoRenderJob = z.infer<typeof insertVideoRenderJobSchema>;
export type VideoRenderJob = typeof videoRenderJobs.$inferSelect;

export const learningLoopPlaybooks = pgTable("learning_loop_playbooks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productSlug: text("product_slug").notNull(),
  productName: text("product_name").notNull(),
  winningHooks: jsonb("winning_hooks").$type<string[]>().default(sql`'[]'::jsonb`),
  winningTriggers: jsonb("winning_triggers").$type<string[]>().default(sql`'[]'::jsonb`),
  winningCtas: jsonb("winning_ctas").$type<string[]>().default(sql`'[]'::jsonb`),
  winningVisualPatterns: jsonb("winning_visual_patterns").$type<string[]>().default(sql`'[]'::jsonb`),
  losingPatterns: jsonb("losing_patterns").$type<string[]>().default(sql`'[]'::jsonb`),
  doNotRepeat: jsonb("do_not_repeat").$type<string[]>().default(sql`'[]'::jsonb`),
  bestPerformingTone: text("best_performing_tone"),
  bestAudience: text("best_audience"),
  avgWinningRoas: real("avg_winning_roas"),
  avgWinningCtr: real("avg_winning_ctr"),
  totalAnalysisRuns: integer("total_analysis_runs").default(0),
  notes: text("notes"),
  lastAnalysisAt: timestamp("last_analysis_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("learning_loop_playbooks_slug_idx").on(table.productSlug),
]);

export const insertLearningLoopPlaybookSchema = createInsertSchema(learningLoopPlaybooks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertLearningLoopPlaybook = z.infer<typeof insertLearningLoopPlaybookSchema>;
export type LearningLoopPlaybook = typeof learningLoopPlaybooks.$inferSelect;

export const creativeDnaTags = pgTable("creative_dna_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  variantId: varchar("variant_id").notNull(),
  campaignId: varchar("campaign_id").notNull(),
  hook: text("hook"),
  trigger: text("trigger"),
  cta: text("cta"),
  tone: text("tone"),
  visualPattern: text("visual_pattern"),
  copyFramework: text("copy_framework"),
  angleType: text("angle_type"),
  audienceSegment: text("audience_segment"),
  productSlug: text("product_slug"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("creative_dna_tags_variant_idx").on(table.variantId),
  index("creative_dna_tags_campaign_idx").on(table.campaignId),
  index("creative_dna_tags_product_idx").on(table.productSlug),
]);

export const insertCreativeDnaTagSchema = createInsertSchema(creativeDnaTags).omit({
  id: true,
  createdAt: true,
});
export type InsertCreativeDnaTag = z.infer<typeof insertCreativeDnaTagSchema>;
export type CreativeDnaTag = typeof creativeDnaTags.$inferSelect;

export const CAMPAIGN_PAGE_TYPES = ["conversion_lp", "native_advertorial", "editorial_review"] as const;
export type CampaignPageType = typeof CAMPAIGN_PAGE_TYPES[number];

export const CAMPAIGN_PAGE_STATUSES = ["draft", "review", "published", "archived"] as const;
export type CampaignPageStatus = typeof CAMPAIGN_PAGE_STATUSES[number];

export interface CampaignPageSection {
  id: string;
  type: string;
  content: Record<string, unknown>;
  order: number;
  // Task #765 — Segment-varianter per blokk. `content` er Standard
  // (anonymous-segmentet), og `contentBySegment` overstyrer per
  // returning/subscriber. Manglende segment-nøkler faller tilbake til
  // `content` på render-tid (samme mønster som SegmentHero).
  contentBySegment?: {
    returning?: Record<string, unknown> | null;
    subscriber?: Record<string, unknown> | null;
  };
}

export interface CampaignPageSeoMeta {
  title: string;
  description: string;
  keywords?: string;
  ogImage?: string;
  noIndex?: boolean;
}

export const campaignPages = pgTable("campaign_pages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id"),
  pageType: text("page_type").notNull().default("conversion_lp"),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  status: text("status").notNull().default("draft"),
  sections: jsonb("sections").$type<CampaignPageSection[]>().default(sql`'[]'::jsonb`),
  seoMeta: jsonb("seo_meta").$type<CampaignPageSeoMeta>(),
  angle: text("angle"),
  tone: text("tone"),
  productProfileId: varchar("product_profile_id"),
  messageMatchScore: real("message_match_score"),
  messageMatchDetails: jsonb("message_match_details").$type<{ adText: string; lpSummary: string; matchedElements: string[]; suggestions: string[] }>(),
  abVariantOf: varchar("ab_variant_of"),
  abVariantLabel: text("ab_variant_label"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  utmContent: text("utm_content"),
  conversionChecks: jsonb("conversion_checks").$type<{ hasHero: boolean; hasUsp: boolean; hasSocialProof: boolean; hasCta: boolean; isMobileOptimized: boolean }>(),
  views: integer("views").default(0),
  conversions: integer("conversions").default(0),
  // Task #1544 — Splitt totalt antall konverteringer i direkte (utmContent
  // eller `/lp/<slug>` på selve checkouten) vs indirekte (kunden gikk via
  // produkt-siden, men `touchpoints` viser at hen så landings-siden i
  // attribusjons-vinduet). Summen av direkte + indirekte = `conversions`,
  // slik at marketing kan se hvor mye av CVR-løftet som faktisk kommer
  // fra "lekkasje-stien" og ikke bare ren landings-side-trafikk.
  directConversions: integer("direct_conversions").default(0),
  indirectConversions: integer("indirect_conversions").default(0),
  // Task #1520 — Per-segment trafikk-/konverteringstellere. Skrives av
  // `/api/lp/:slug` (views) basert på segmentet som faktisk ble servert,
  // slik at admin kan se hvor mye trafikk hvert kunde-segment får og
  // vurdere om varianten er verdt å vedlikeholde. Strukturen er
  // `{ anonymous?: number; returning?: number; subscriber?: number }`.
  viewsBySegment: jsonb("views_by_segment").$type<{ anonymous?: number; returning?: number; subscriber?: number }>().default(sql`'{}'::jsonb`),
  conversionsBySegment: jsonb("conversions_by_segment").$type<{ anonymous?: number; returning?: number; subscriber?: number }>().default(sql`'{}'::jsonb`),
  // Task #1585 — Splitt direkte vs indirekte konverteringer pr (side ×
  // segment). `conversionsBySegment` holder totalen pr segment (uendret),
  // men marketing trenger å se hvor mye av segment-CVR-en som faktisk
  // kommer fra ren landings-side-trafikk vs "lekkasje-stien" (LP →
  // produkt → kjøp). Strukturen pr segment speiler `direct_conversions`
  // / `indirect_conversions`-totalene: `{ direct?: number; indirect?: number }`.
  conversionsBySegmentAttribution: jsonb("conversions_by_segment_attribution")
    .$type<{
      anonymous?: { direct?: number; indirect?: number };
      returning?: { direct?: number; indirect?: number };
      subscriber?: { direct?: number; indirect?: number };
    }>()
    .default(sql`'{}'::jsonb`),
  generationInput: jsonb("generation_input"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  publishedAt: timestamp("published_at"),
}, (table) => [
  index("campaign_pages_campaign_idx").on(table.campaignId),
  index("campaign_pages_slug_idx").on(table.slug),
  index("campaign_pages_type_idx").on(table.pageType),
  index("campaign_pages_status_idx").on(table.status),
  index("campaign_pages_ab_variant_idx").on(table.abVariantOf),
]);

export const insertCampaignPageSchema = createInsertSchema(campaignPages).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  publishedAt: true,
});
export type InsertCampaignPage = z.infer<typeof insertCampaignPageSchema>;
export type CampaignPage = typeof campaignPages.$inferSelect;

// Task #1535 — Daglig tidsserie for views pr landings-side pr segment.
// `campaign_pages.viewsBySegment` er en akkumulert teller; den viser
// totalen, men ikke om en variant nettopp har stoppet å levere eller
// trafikken bare er jevn. Vi skriver én rad pr (page_id, segment, day)
// fra `/api/lp/:slug` slik at LandingsBygger kan tegne en sparkline pr
// segment for siste 30 dager. `day` er kalenderdato i UTC (samme som
// resten av rapport-jobbene); små skjevheter mellom UTC og Europe/Oslo
// er akseptable for visning av trend.
//
// Task #1539 — Retention: rader for ARKIVERTE landingssider skal IKKE
// pruned. "Arkiv-trend"-visningen i LandingsBygger trenger eldre rader
// for å vise hva som faktisk skjedde før/etter en variant ble pauset.
// Eventuell fremtidig prune-jobb må derfor JOIN-e mot
// `campaign_pages.status` og hoppe over rader der status = 'archived'.
//
// Task #1540 — `conversions` legges til samme rad slik at vi også får en
// daglig tidsserie for konverteringer pr (page, segment). Bumpes fra
// `recordCampaignPageConversion` på samme måte som `views` bumpes fra
// `/api/lp/:slug`. Det gir CVR-trend pr segment, ikke bare totaltrafikk,
// så vi oppdager varianter som slutter å konvertere selv om trafikken
// holder seg.
export const campaignPageSegmentViewsDaily = pgTable("campaign_page_segment_views_daily", {
  pageId: varchar("page_id").notNull(),
  segment: text("segment").notNull(),
  day: date("day").notNull(),
  views: integer("views").notNull().default(0),
  conversions: integer("conversions").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.pageId, table.segment, table.day] }),
  index("campaign_page_segment_views_daily_page_idx").on(table.pageId),
  index("campaign_page_segment_views_daily_day_idx").on(table.day),
]);
export type CampaignPageSegmentViewDaily = typeof campaignPageSegmentViewsDaily.$inferSelect;

export const analysisRuns = pgTable("analysis_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull().default("campaign"),
  campaignId: varchar("campaign_id"),
  productSlug: text("product_slug"),
  status: text("status").notNull().default("pending"),
  winningPatterns: jsonb("winning_patterns").$type<Array<{ pattern: string; score: number; occurrences: number }>>().default(sql`'[]'::jsonb`),
  losingPatterns: jsonb("losing_patterns").$type<Array<{ pattern: string; score: number; occurrences: number }>>().default(sql`'[]'::jsonb`),
  hookPerformance: jsonb("hook_performance").$type<Record<string, { impressions: number; clicks: number; conversions: number; roas: number; ctr: number }>>().default(sql`'{}'::jsonb`),
  ctaPerformance: jsonb("cta_performance").$type<Record<string, { impressions: number; clicks: number; conversions: number; roas: number; ctr: number }>>().default(sql`'{}'::jsonb`),
  visualPatternPerformance: jsonb("visual_pattern_performance").$type<Record<string, { impressions: number; clicks: number; conversions: number; roas: number; ctr: number }>>().default(sql`'{}'::jsonb`),
  nextTestRecommendations: jsonb("next_test_recommendations").$type<Array<{ recommendation: string; rationale: string; priority: string }>>().default(sql`'[]'::jsonb`),
  summary: text("summary"),
  variantsAnalyzed: integer("variants_analyzed").default(0),
  playbookUpdated: boolean("playbook_updated").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("analysis_runs_campaign_idx").on(table.campaignId),
  index("analysis_runs_product_idx").on(table.productSlug),
  index("analysis_runs_status_idx").on(table.status),
]);

export const adDemographicPerformance = pgTable("ad_demographic_performance", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  platform: text("platform").notNull(),
  campaignId: text("campaign_id"),
  campaignName: text("campaign_name"),
  adId: text("ad_id"),
  adName: text("ad_name"),
  date: timestamp("date").notNull(),
  ageRange: text("age_range").default("all").notNull(),
  gender: text("gender").default("all").notNull(),
  region: text("region").default("all").notNull(),
  device: text("device").default("all").notNull(),
  placement: text("placement").default("all").notNull(),
  impressions: integer("impressions").default(0),
  clicks: integer("clicks").default(0),
  conversions: integer("conversions").default(0),
  spend: integer("spend").default(0),
  revenue: integer("revenue").default(0),
  ctr: text("ctr").default("0"),
  cpa: integer("cpa").default(0),
  roas: text("roas").default("0"),
  syncedAt: timestamp("synced_at").defaultNow().notNull(),
}, (table) => [
  index("ad_demo_perf_platform_date_idx").on(table.platform, table.date),
  index("ad_demo_perf_campaign_idx").on(table.campaignId, table.date),
  index("ad_demo_perf_ad_idx").on(table.adId, table.date),
  index("ad_demo_perf_age_idx").on(table.ageRange),
  index("ad_demo_perf_gender_idx").on(table.gender),
  uniqueIndex("ad_demo_perf_uniq").on(table.platform, table.adId, table.date, table.ageRange, table.gender, table.region, table.device, table.placement),
]);

export const insertAdDemographicPerformanceSchema = createInsertSchema(adDemographicPerformance).omit({
  id: true,
  syncedAt: true,
});
export type InsertAdDemographicPerformance = z.infer<typeof insertAdDemographicPerformanceSchema>;
export type AdDemographicPerformance = typeof adDemographicPerformance.$inferSelect;

export const campaignReports = pgTable("campaign_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  reportType: text("report_type").notNull().default("weekly"),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  summary: text("summary"),
  topVariants: jsonb("top_variants").$type<Array<{ id: string; label: string; roas: number; cpa: number; impressions: number }>>().default(sql`'[]'::jsonb`),
  bottomVariants: jsonb("bottom_variants").$type<Array<{ id: string; label: string; roas: number; cpa: number; impressions: number }>>().default(sql`'[]'::jsonb`),
  demographicInsights: jsonb("demographic_insights").$type<Array<{ dimension: string; value: string; roas: number; ctr: number; impressions: number }>>().default(sql`'[]'::jsonb`),
  landingPagePerformance: jsonb("landing_page_performance").$type<Array<{ url: string; visits: number; conversions: number; convRate: number }>>().default(sql`'[]'::jsonb`),
  fatigueAlerts: jsonb("fatigue_alerts").$type<Array<{ variantId: string; label: string; peakRoas: number; currentRoas: number; daysSincePeak: number }>>().default(sql`'[]'::jsonb`),
  recommendations: jsonb("recommendations").$type<string[]>().default(sql`'[]'::jsonb`),
  targetingSuggestions: jsonb("targeting_suggestions").$type<Array<{ creative: string; suggestion: string; rationale: string }>>().default(sql`'[]'::jsonb`),
  aiGeneratedContent: text("ai_generated_content"),
  campaignId: varchar("campaign_id"),
  partnerId: varchar("partner_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("campaign_reports_type_idx").on(table.reportType),
  index("campaign_reports_period_idx").on(table.periodStart, table.periodEnd),
  index("campaign_reports_campaign_idx").on(table.campaignId),
  index("campaign_reports_partner_idx").on(table.partnerId),
]);

export const campaignPacks = pgTable("campaign_packs", {
  id: varchar("id").primaryKey(),
  brief: jsonb("brief").notNull(),
  status: text("status").notNull().default("pending"),
  progress: integer("progress").notNull().default(0),
  statusMessage: text("status_message").notNull().default(""),
  angles: jsonb("angles").default(sql`'[]'::jsonb`),
  platformCopy: jsonb("platform_copy").default(sql`'[]'::jsonb`),
  mainImageUrl: text("main_image_url"),
  imageExports: jsonb("image_exports").default(sql`'[]'::jsonb`),
  videos: jsonb("videos").default(sql`'[]'::jsonb`),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("campaign_packs_status_idx").on(table.status),
  index("campaign_packs_created_idx").on(table.createdAt),
]);

export const insertCampaignPackSchema = createInsertSchema(campaignPacks).omit({
  createdAt: true,
});
export type InsertCampaignPack = z.infer<typeof insertCampaignPackSchema>;
export type CampaignPack = typeof campaignPacks.$inferSelect;

export const VARIANT_REQUEST_STATUSES = ["requested", "in_progress", "completed", "rejected"] as const;
export type VariantRequestStatus = typeof VARIANT_REQUEST_STATUSES[number];

export const partnerVariantRequests = pgTable("partner_variant_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  partnerId: varchar("partner_id").notNull(),
  campaignId: varchar("campaign_id").notNull(),
  description: text("description").notNull(),
  status: text("status").notNull().default("requested"),
  adminNotes: text("admin_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("pvr_partner_idx").on(table.partnerId),
  index("pvr_campaign_idx").on(table.campaignId),
  index("pvr_status_idx").on(table.status),
]);

export const insertPartnerVariantRequestSchema = createInsertSchema(partnerVariantRequests).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPartnerVariantRequest = z.infer<typeof insertPartnerVariantRequestSchema>;
export type PartnerVariantRequest = typeof partnerVariantRequests.$inferSelect;

export const CAMPAIGN_ARTICLE_LINK_TYPES = ["primary", "related", "lp_referrer", "auto"] as const;
export type CampaignArticleLinkType = typeof CAMPAIGN_ARTICLE_LINK_TYPES[number];

export const campaignArticleLinks = pgTable("campaign_article_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull(),
  articleId: varchar("article_id").notNull(),
  linkType: text("link_type").notNull().default("related"),
  notes: text("notes"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("campaign_article_links_campaign_idx").on(table.campaignId),
  index("campaign_article_links_article_idx").on(table.articleId),
  uniqueIndex("campaign_article_links_unique").on(table.campaignId, table.articleId),
]);

export const insertCampaignArticleLinkSchema = createInsertSchema(campaignArticleLinks).omit({
  id: true,
  createdAt: true,
});
export type InsertCampaignArticleLink = z.infer<typeof insertCampaignArticleLinkSchema>;

export const creativeFeedback = pgTable("creative_feedback", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  creativeId: varchar("creative_id").notNull(),
  variantId: varchar("variant_id"),
  raterId: varchar("rater_id"),
  raterName: text("rater_name"),
  rating: integer("rating").notNull(),
  notes: text("notes"),
  judgeScore: real("judge_score"),
  judgeNotes: text("judge_notes"),
  judgeModel: text("judge_model"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("creative_feedback_creative_idx").on(table.creativeId),
  index("creative_feedback_variant_idx").on(table.variantId),
  index("creative_feedback_rater_idx").on(table.raterId),
]);

export const insertCreativeFeedbackSchema = createInsertSchema(creativeFeedback).omit({
  id: true,
  createdAt: true,
  judgeScore: true,
  judgeNotes: true,
  judgeModel: true,
}).extend({
  rating: z.number().int().min(1).max(5),
  notes: z.string().max(2000).optional().nullable(),
  variantId: z.string().optional().nullable(),
});
export type InsertCreativeFeedback = z.infer<typeof insertCreativeFeedbackSchema>;
export type CreativeFeedback = typeof creativeFeedback.$inferSelect;
export type CampaignArticleLink = typeof campaignArticleLinks.$inferSelect;

// ---------------------------------------------------------------------
// Task #452 — Ad-orkestrering: marketing flows, push subscriptions,
// publish-log og cross-channel-utsendelser.
// ---------------------------------------------------------------------

// Versjonert flow-definisjon for visuell flow-builder. `definition`
// inneholder hele canvas-en (noder + kanter) som JSON. Hver lagring som
// skifter fra utkast til aktiv øker `version` med 1.
export const marketingFlows = pgTable("marketing_flows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  description: text("description"),
  trigger: text("trigger").notNull().default("manual"),
  channels: text("channels").array().notNull().default(sql`'{email}'::text[]`),
  definition: jsonb("definition").notNull().default(sql`'{"nodes":[],"edges":[]}'::jsonb`),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("draft"),
  isActive: boolean("is_active").notNull().default(false),
  lastRunAt: timestamp("last_run_at"),
  // Task #2116 — Cross-front-publisering: peker tilbake til kilden når
  // raden er en kopi opprettet via "Publiser til andre fronts".
  sourceFlowId: varchar("source_flow_id"),
  autoRepush: boolean("auto_repush").notNull().default(false),
  autoRepushPaused: boolean("auto_repush_paused").notNull().default(false),
  lastAutoRepushedAt: timestamp("last_auto_repushed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("marketing_flows_front_idx").on(table.frontId),
  index("marketing_flows_status_idx").on(table.status),
  index("marketing_flows_source_idx").on(table.sourceFlowId),
]);

export const insertMarketingFlowSchema = createInsertSchema(marketingFlows).omit({
  id: true,
  version: true,
  lastRunAt: true,
  sourceFlowId: true,
  autoRepush: true,
  autoRepushPaused: true,
  lastAutoRepushedAt: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertMarketingFlow = z.infer<typeof insertMarketingFlowSchema>;
export type MarketingFlow = typeof marketingFlows.$inferSelect;

// Web push / PWA push subscriptions per nettleser. `customerId` settes
// hvis abonnenten er innlogget, ellers null (anonymous device).
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id"),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent"),
  topics: text("topics").array().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").notNull().default(true),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("push_subscriptions_endpoint_uniq").on(table.endpoint),
  index("push_subscriptions_customer_idx").on(table.customerId),
  index("push_subscriptions_active_idx").on(table.isActive),
]);

export const insertPushSubscriptionSchema = createInsertSchema(pushSubscriptions).omit({
  id: true,
  lastSeenAt: true,
  createdAt: true,
});
export type InsertPushSubscription = z.infer<typeof insertPushSubscriptionSchema>;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;

// Audit-logg for "Publiser til Meta/Google/TikTok"-handlinger og
// budsjett-justeringer som er sendt til ad-plattformene.
export const marketingPublishLog = pgTable("marketing_publish_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull(),
  platform: text("platform").notNull(),
  action: text("action").notNull(),
  status: text("status").notNull().default("pending"),
  externalId: text("external_id"),
  requestedBudget: integer("requested_budget"),
  payload: jsonb("payload"),
  responseSummary: text("response_summary"),
  error: text("error"),
  initiatedBy: varchar("initiated_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("marketing_publish_log_campaign_idx").on(table.campaignId),
  index("marketing_publish_log_platform_idx").on(table.platform),
  index("marketing_publish_log_created_idx").on(table.createdAt),
]);

export const insertMarketingPublishLogSchema = createInsertSchema(marketingPublishLog).omit({
  id: true,
  createdAt: true,
});
export type InsertMarketingPublishLog = z.infer<typeof insertMarketingPublishLogSchema>;
export type MarketingPublishLog = typeof marketingPublishLog.$inferSelect;

// Task #1536 — Telemetri for auto-pause-prompten i CrossFrontSyncIndicator.
// Hver gang prompten vises, aksepteres, avvises eller utløses automatisk
// logger klienten en rad her. Aggregeres ukentlig i et lite admin-dashbord
// (Innsikt → Cross-front auto-pause) slik at vi kan justere
// `system_settings.cross_front_auto_pause_tuning` med faktiske tall i
// stedet for magefølelse.
//
// `eventType`-verdier holdes i synk med EVENT_TYPES i
// `server/routes/cross-front-publishing.ts`:
//   - "auto_pause_prompt_shown"      (burst-prompt vist til editor)
//   - "auto_pause_prompt_accepted"   (editor klikket «Pause auto-sync»)
//   - "auto_pause_prompt_dismissed"  (editor klikket «Ikke nå»)
//   - "auto_pause_auto_triggered"    (preferanse «alltid pause» trigget pause)
//
// `burstCount` = antall lagringer som ble talt i vinduet på trigger-
// tidspunktet (kun satt for shown/auto_triggered). `burstSpanMs` =
// tidsspenn fra første til siste lagring i bursten (samme tilfeller).
// `entityType` er "article" eller "ad_campaign", `entityId` er kilde-
// raden. `frontId` kopieres fra kilden så vi kan filtrere per front.
export const crossFrontAutoPauseEvents = pgTable("cross_front_auto_pause_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventType: text("event_type").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: varchar("entity_id").notNull(),
  frontId: varchar("front_id"),
  userId: varchar("user_id"),
  burstCount: integer("burst_count"),
  burstSpanMs: integer("burst_span_ms"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("cf_auto_pause_events_created_idx").on(table.createdAt),
  index("cf_auto_pause_events_type_idx").on(table.eventType),
  index("cf_auto_pause_events_front_idx").on(table.frontId),
]);

export const insertCrossFrontAutoPauseEventSchema = createInsertSchema(crossFrontAutoPauseEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertCrossFrontAutoPauseEvent = z.infer<typeof insertCrossFrontAutoPauseEventSchema>;
export type CrossFrontAutoPauseEvent = typeof crossFrontAutoPauseEvents.$inferSelect;

// Cross-channel-send: én melding fanned ut på e-post + SMS + push
// basert på prefererte kanal pr. mottaker.
export const crossChannelSends = pgTable("cross_channel_sends", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  audienceSegmentId: varchar("audience_segment_id"),
  message: jsonb("message").notNull(),
  priority: text("priority").array().notNull().default(sql`'{push,email,sms}'::text[]`),
  status: text("status").notNull().default("draft"),
  totalReached: integer("total_reached").default(0),
  channelStats: jsonb("channel_stats").default(sql`'{}'::jsonb`),
  scheduledAt: timestamp("scheduled_at"),
  sentAt: timestamp("sent_at"),
  initiatedBy: varchar("initiated_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("cross_channel_sends_front_idx").on(table.frontId),
  index("cross_channel_sends_status_idx").on(table.status),
  index("cross_channel_sends_created_idx").on(table.createdAt),
]);

export const insertCrossChannelSendSchema = createInsertSchema(crossChannelSends).omit({
  id: true,
  totalReached: true,
  channelStats: true,
  sentAt: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCrossChannelSend = z.infer<typeof insertCrossChannelSendSchema>;
export type CrossChannelSend = typeof crossChannelSends.$inferSelect;
