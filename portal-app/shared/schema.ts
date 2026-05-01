import { pgTable, text, varchar, integer, boolean, timestamp, real, index, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import { z } from "zod";

export const PORTAL_MODULES = ["kampanjer", "artikler", "salg", "svindel", "varsler"] as const;
export type PortalModuleType = typeof PORTAL_MODULES[number];

export const articles = pgTable("articles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  excerpt: text("excerpt"),
  content: text("content").notNull(),
  metaTitle: text("meta_title"),
  metaDescription: text("meta_description"),
  keywords: text("keywords"),
  categoryId: varchar("category_id"),
  status: text("status").notNull().default("draft"),
  publishedAt: timestamp("published_at"),
  scheduledAt: timestamp("scheduled_at"),
  unpublishAt: timestamp("unpublish_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  views: integer("views").default(0).notNull(),
  authorId: varchar("author_id"),
  editedBy: varchar("edited_by"),
  version: integer("version").default(1).notNull(),
  ctaHeadline: text("cta_headline"),
  ctaSubheadline: text("cta_subheadline"),
  ctaCallToAction: text("cta_call_to_action"),
  featuredImageUrl: text("featured_image_url"),
  featuredImageAlt: text("featured_image_alt"),
  canonicalUrl: text("canonical_url"),
  noIndex: boolean("no_index").default(false),
  noFollow: boolean("no_follow").default(false),
  ogTitle: text("og_title"),
  ogDescription: text("og_description"),
  ogImage: text("og_image"),
  twitterTitle: text("twitter_title"),
  twitterDescription: text("twitter_description"),
  twitterImage: text("twitter_image"),
  reviewStatus: text("review_status"),
  reviewToken: text("review_token"),
  reviewTokenExpires: timestamp("review_token_expires"),
  aiQualityScore: integer("ai_quality_score"),
  contentCostTokens: integer("content_cost_tokens").default(0),
  planItemId: varchar("plan_item_id"),
  searchPhrase: text("search_phrase"),
  faqSchema: jsonb("faq_schema"),
  shortAnswer: text("short_answer"),
  definitions: jsonb("definitions"),
  howToSteps: jsonb("how_to_steps"),
  citations: jsonb("citations"),
  articleInternalLinks: jsonb("article_internal_links"),
  articleExternalLinks: jsonb("article_external_links"),
  seoScore: integer("seo_score"),
  readabilityScore: integer("readability_score"),
});

export const orders = pgTable("orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  wooOrderId: text("woo_order_id"),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  address: text("address"),
  zipCode: text("zip_code"),
  city: text("city"),
  orderValue: integer("order_value"),
  currency: text("currency").default("NOK"),
  status: text("status").default("pending"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  utmTerm: text("utm_term"),
  utmContent: text("utm_content"),
  utmId: text("utm_id"),
  referrer: text("referrer"),
  landingPage: text("landing_page"),
  sessionId: varchar("session_id"),
  visitorId: text("visitor_id"),
  gclid: text("gclid"),
  fbclid: text("fbclid"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  deviceType: text("device_type"),
  fraudScore: integer("fraud_score").default(0),
  fraudFlags: text("fraud_flags"),
  fraudReviewed: boolean("fraud_reviewed").default(false),
  fraudReviewedBy: text("fraud_reviewed_by"),
  fraudReviewedAt: timestamp("fraud_reviewed_at"),
  wooStatus: text("woo_status"),
  wooSyncedAt: timestamp("woo_synced_at"),
  wooNotes: text("woo_notes"),
  sessionPages: integer("session_pages"),
  sessionEntry: text("session_entry"),
  sessionDuration: integer("session_duration"),
  screenWidth: integer("screen_width"),
  scrollDepthOnCheckout: integer("scroll_depth_checkout"),
  fbEventId: text("fb_event_id"),
  fbPurchaseFired: boolean("fb_purchase_fired").default(false),
  fbPurchaseFiredAt: timestamp("fb_purchase_fired_at"),
  customerId: varchar("customer_id"),
  retryCount: integer("retry_count").default(0),
  reviewRequestSentAt: timestamp("review_request_sent_at"),
  processingStartedAt: timestamp("processing_started_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("orders_created_at_idx").on(table.createdAt),
  index("orders_status_idx").on(table.status),
  index("orders_fraud_score_idx").on(table.fraudScore),
]);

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
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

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
  variantName: text("variant_name"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("ad_variants_campaign_idx").on(table.campaignId),
]);

export const portalUsers = pgTable("portal_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
  // Task #706 — abonnerer på daglig 06:00 Oslo natt-rapport per front.
  nightReportSubscribed: boolean("night_report_subscribed").notNull().default(false),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertPortalUserSchema = createInsertSchema(portalUsers).omit({
  id: true,
  lastLoginAt: true,
  createdAt: true,
});
export type InsertPortalUser = z.infer<typeof insertPortalUserSchema>;
export type PortalUser = typeof portalUsers.$inferSelect;

export const portalUserModules = pgTable("portal_user_modules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => portalUsers.id, { onDelete: "cascade" }),
  module: text("module").notNull(),
  campaignId: varchar("campaign_id").references(() => adCampaigns.id),
}, (table) => [
  index("portal_user_modules_user_idx").on(table.userId),
]);

export const insertPortalUserModuleSchema = createInsertSchema(portalUserModules).omit({
  id: true,
});
export type InsertPortalUserModule = z.infer<typeof insertPortalUserModuleSchema>;
export type PortalUserModule = typeof portalUserModules.$inferSelect;

export const portalAlerts = pgTable("portal_alerts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => portalUsers.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id").references(() => adCampaigns.id),
  kpiType: text("kpi_type").notNull(),
  operator: text("operator").notNull(),
  threshold: real("threshold").notNull(),
  alertLevel: text("alert_level").notNull().default("info"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("portal_alerts_user_idx").on(table.userId),
]);

export const insertPortalAlertSchema = createInsertSchema(portalAlerts).omit({
  id: true,
  createdAt: true,
});
export type InsertPortalAlert = z.infer<typeof insertPortalAlertSchema>;
export type PortalAlert = typeof portalAlerts.$inferSelect;

export const alertEvents = pgTable("alert_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  alertId: varchar("alert_id").notNull().references(() => portalAlerts.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => portalUsers.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id"),
  kpiType: text("kpi_type").notNull(),
  actualValue: real("actual_value").notNull(),
  threshold: real("threshold").notNull(),
  operator: text("operator").notNull(),
  alertLevel: text("alert_level").notNull(),
  read: boolean("read").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("alert_events_user_idx").on(table.userId),
  index("alert_events_read_idx").on(table.read),
  index("alert_events_created_idx").on(table.createdAt),
]);

export const insertAlertEventSchema = createInsertSchema(alertEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertAlertEvent = z.infer<typeof insertAlertEventSchema>;
export type AlertEvent = typeof alertEvents.$inferSelect;
