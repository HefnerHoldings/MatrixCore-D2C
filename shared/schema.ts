import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, uniqueIndex, real } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  role: text("role").notNull().default("admin"),
  displayName: text("display_name"),
  active: boolean("active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  lastLoginAt: true,
  createdAt: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

export const categories = pgTable("categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  content: text("content"),
  parentId: varchar("parent_id"),
  sortOrder: integer("sort_order").default(0),
  showInNav: boolean("show_in_nav").default(true),
  metaTitle: text("meta_title"),
  metaDescription: text("meta_description"),
  ogImage: text("og_image"),
  template: text("template").default("default"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertCategorySchema = createInsertSchema(categories).omit({
  id: true,
  createdAt: true,
});

export type InsertCategory = z.infer<typeof insertCategorySchema>;
export type Category = typeof categories.$inferSelect;

export const articles = pgTable("articles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  excerpt: text("excerpt"),
  content: text("content").notNull(),
  metaTitle: text("meta_title"),
  metaDescription: text("meta_description"),
  keywords: text("keywords"),
  categoryId: varchar("category_id").references(() => categories.id),
  status: text("status").notNull().default("draft"),
  publishedAt: timestamp("published_at"),
  scheduledAt: timestamp("scheduled_at"),
  unpublishAt: timestamp("unpublish_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  views: integer("views").default(0).notNull(),
  authorId: varchar("author_id").references(() => users.id),
  editedBy: varchar("edited_by").references(() => users.id),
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
  llmScore: integer("llm_score"),
  seoDetails: jsonb("seo_details"),
  llmDetails: jsonb("llm_details"),
  lastScoredAt: timestamp("last_scored_at"),
  refreshedAt: timestamp("refreshed_at"),
  refreshCount: integer("refresh_count").default(0),
  imageStatus: text("image_status").default("pending"),
  deletedAt: timestamp("deleted_at"),
}, (table) => [
  index("articles_status_idx").on(table.status),
  index("articles_category_idx").on(table.categoryId),
  index("articles_published_at_idx").on(table.publishedAt),
]);

export const insertArticleSchema = createInsertSchema(articles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  views: true,
  version: true,
});

export type InsertArticle = z.infer<typeof insertArticleSchema>;
export type Article = typeof articles.$inferSelect;

export const keywordSuggestions = pgTable("keyword_suggestions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  keyword: text("keyword").notNull(),
  searchVolume: integer("search_volume"),
  difficulty: integer("difficulty"),
  trend: text("trend"),
  suggested: boolean("suggested").default(true),
  used: boolean("used").default(false),
  relevanceScore: integer("relevance_score"),
  categoryId: varchar("category_id").references(() => categories.id),
  searchIntent: text("search_intent"),
  estimatedTraffic: integer("estimated_traffic"),
  isLongTail: boolean("is_long_tail").default(false),
  source: text("source").default("ai_generated"),
  approved: boolean("approved").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertKeywordSuggestionSchema = createInsertSchema(keywordSuggestions).omit({
  id: true,
  createdAt: true,
});

export type InsertKeywordSuggestion = z.infer<typeof insertKeywordSuggestionSchema>;
export type KeywordSuggestion = typeof keywordSuggestions.$inferSelect;

// Analytics: Sessions for tracking user journeys
export const sessions = pgTable("sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  visitorId: text("visitor_id").notNull(),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  utmTerm: text("utm_term"),
  utmContent: text("utm_content"),
  utmId: text("utm_id"),
  referrer: text("referrer"),
  landingPage: text("landing_page"),
  device: text("device"),
  browser: text("browser"),
  country: text("country"),
  trafficType: text("traffic_type"),
  firstSeen: timestamp("first_seen").defaultNow().notNull(),
  lastSeen: timestamp("last_seen").defaultNow().notNull(),
}, (table) => [
  index("sessions_visitor_idx").on(table.visitorId),
  index("sessions_traffic_type_idx").on(table.trafficType),
]);

export const insertSessionSchema = createInsertSchema(sessions).omit({
  id: true,
  firstSeen: true,
  lastSeen: true,
});

export type InsertSession = z.infer<typeof insertSessionSchema>;
export type Session = typeof sessions.$inferSelect;

// Analytics: Page views
export const pageViews = pgTable("page_views", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").references(() => sessions.id),
  visitorId: text("visitor_id").notNull(),
  url: text("url").notNull(),
  title: text("title"),
  referrer: text("referrer"),
  duration: integer("duration"),
  trafficType: text("traffic_type"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("page_views_session_idx").on(table.sessionId),
  index("page_views_created_at_idx").on(table.createdAt),
  index("page_views_url_idx").on(table.url),
  index("page_views_traffic_type_idx").on(table.trafficType),
]);

export const insertPageViewSchema = createInsertSchema(pageViews).omit({
  id: true,
  createdAt: true,
});

export type InsertPageView = z.infer<typeof insertPageViewSchema>;
export type PageView = typeof pageViews.$inferSelect;

// Analytics: Conversions (orders linked to sessions)
export const conversions = pgTable("conversions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").references(() => sessions.id),
  visitorId: text("visitor_id").notNull(),
  orderId: text("order_id"),
  value: integer("value"), // Beløp i kroner (NOK, heltall)
  currency: text("currency").default("NOK"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  landingPage: text("landing_page"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("conversions_created_at_idx").on(table.createdAt),
]);

export const insertConversionSchema = createInsertSchema(conversions).omit({
  id: true,
  createdAt: true,
});

export type InsertConversion = z.infer<typeof insertConversionSchema>;
export type Conversion = typeof conversions.$inferSelect;

// SEO: Page meta information and scores
export const pageSeo = pgTable("page_seo", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  path: text("path").notNull().unique(),
  title: text("title"),
  content: text("content"),
  metaTitle: text("meta_title"),
  metaDescription: text("meta_description"),
  keywords: text("keywords"),
  canonicalUrl: text("canonical_url"),
  ogTitle: text("og_title"),
  ogDescription: text("og_description"),
  ogImage: text("og_image"),
  seoScore: integer("seo_score"),
  lastAnalyzed: timestamp("last_analyzed"),
  issues: text("issues"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertPageSeoSchema = createInsertSchema(pageSeo).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertPageSeo = z.infer<typeof insertPageSeoSchema>;
export type PageSeo = typeof pageSeo.$inferSelect;

// Customers: Central customer intelligence table
export const customers = pgTable("customers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phone: text("phone").notNull().unique(),
  email: text("email"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  totalOrders: integer("total_orders").default(0),
  totalRevenue: integer("total_revenue").default(0), // Akkumulert omsetning i kroner (kun fullførte ordrer)
  cancelledOrders: integer("cancelled_orders").default(0),
  clv: integer("clv").default(0), // Kundelivstidsverdi i kroner
  fraudScore: integer("fraud_score").default(0),
  fraudFlags: text("fraud_flags"),
  isBlocked: boolean("is_blocked").default(false),
  firstUtmSource: text("first_utm_source"),
  firstUtmMedium: text("first_utm_medium"),
  firstUtmCampaign: text("first_utm_campaign"),
  firstLandingPage: text("first_landing_page"),
  firstReferrer: text("first_referrer"),
  lastUtmSource: text("last_utm_source"),
  lastUtmMedium: text("last_utm_medium"),
  lastUtmCampaign: text("last_utm_campaign"),
  rfmRecency: integer("rfm_recency"),
  rfmFrequency: integer("rfm_frequency"),
  rfmMonetary: integer("rfm_monetary"),
  rfmSegment: text("rfm_segment"),
  subscriptionStatus: text("subscription_status"),
  subscriptionStartDate: timestamp("subscription_start_date"),
  subscriptionCancelledDate: timestamp("subscription_cancelled_date"),
  subscriptionDurationDays: integer("subscription_duration_days"),
  totalRenewals: integer("total_renewals").default(0),
  nextPaymentDate: timestamp("next_payment_date"),
  firstOrderAt: timestamp("first_order_at"),
  lastOrderAt: timestamp("last_order_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("customers_email_idx").on(table.email),
  index("customers_fraud_score_idx").on(table.fraudScore),
  index("customers_rfm_segment_idx").on(table.rfmSegment),
  index("customers_sub_status_idx").on(table.subscriptionStatus),
]);

export const insertCustomerSchema = createInsertSchema(customers).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertCustomer = z.infer<typeof insertCustomerSchema>;
export type Customer = typeof customers.$inferSelect;
export type UpdateCustomer = Partial<InsertCustomer> & { updatedAt?: Date };

// Subscriptions: WooCommerce subscription lifecycle tracking
export const subscriptions = pgTable("subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").references(() => customers.id),
  wooSubscriptionId: text("woo_subscription_id").unique(),
  phone: text("phone"),
  status: text("status").notNull(),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  cancelledDate: timestamp("cancelled_date"),
  nextPaymentDate: timestamp("next_payment_date"),
  billingPeriod: text("billing_period"),
  billingInterval: integer("billing_interval").default(1),
  totalRenewals: integer("total_renewals").default(0),
  recurringAmount: integer("recurring_amount").default(0),
  relatedOrderIds: text("related_order_ids").array().default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("subscriptions_customer_idx").on(table.customerId),
  index("subscriptions_woo_id_idx").on(table.wooSubscriptionId),
  index("subscriptions_status_idx").on(table.status),
  index("subscriptions_phone_idx").on(table.phone),
]);

export const insertSubscriptionSchema = createInsertSchema(subscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSubscription = z.infer<typeof insertSubscriptionSchema>;
export type Subscription = typeof subscriptions.$inferSelect;

// Customer Addresses: Address history for fraud detection
export const customerAddresses = pgTable("customer_addresses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").references(() => customers.id),
  phone: text("phone").notNull(),
  address: text("address").notNull(),
  zipCode: text("zip_code").notNull(),
  city: text("city").notNull(),
  normalizedAddress: text("normalized_address"),
  addressHash: text("address_hash"),
  timesUsed: integer("times_used").default(1),
  lastUsedAt: timestamp("last_used_at").defaultNow(),
  names: text("names"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("customer_addresses_phone_idx").on(table.phone),
  index("customer_addresses_hash_idx").on(table.addressHash),
  index("customer_addresses_zip_idx").on(table.zipCode),
  index("cust_addr_hash_phone_idx").on(table.addressHash, table.phone),
]);

export const insertCustomerAddressSchema = createInsertSchema(customerAddresses).omit({
  id: true,
  createdAt: true,
});

export type InsertCustomerAddress = z.infer<typeof insertCustomerAddressSchema>;
export type CustomerAddress = typeof customerAddresses.$inferSelect;

// Orders: Local order tracking with attribution data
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
  orderValue: integer("order_value"), // Beløp i kroner (NOK, heltall) — f.eks. 228 = 228 kr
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
  index("orders_utm_source_idx").on(table.utmSource),
  index("orders_customer_idx").on(table.customerId),
  index("orders_woo_status_idx").on(table.wooStatus),
  index("orders_fraud_score_idx").on(table.fraudScore),
  index("orders_phone_idx").on(table.phone),
  index("orders_woo_order_id_idx").on(table.wooOrderId),
  index("orders_visitor_id_idx").on(table.visitorId),
  index("orders_phone_created_idx").on(table.phone, table.createdAt),
]);

export const insertOrderSchema = createInsertSchema(orders).omit({
  id: true,
  createdAt: true,
  fraudReviewedAt: true,
  wooSyncedAt: true,
  fbPurchaseFiredAt: true,
});

export type InsertOrder = z.infer<typeof insertOrderSchema>;
export type Order = typeof orders.$inferSelect;

// Keyword Rankings: Track SERP positions over time
export const keywordRankings = pgTable("keyword_rankings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  keywordId: varchar("keyword_id").references(() => keywordSuggestions.id),
  keyword: text("keyword").notNull(),
  position: integer("position"),
  previousPosition: integer("previous_position"),
  searchVolume: integer("search_volume"),
  difficulty: integer("difficulty"),
  url: text("url"),
  articleId: varchar("article_id"),
  serpSnapshot: jsonb("serp_snapshot"),
  checkedAt: timestamp("checked_at").defaultNow().notNull(),
}, (table) => [
  index("keyword_rankings_article_idx").on(table.articleId),
  index("keyword_rankings_checked_at_idx").on(table.checkedAt),
]);

export const insertKeywordRankingSchema = createInsertSchema(keywordRankings).omit({
  id: true,
  checkedAt: true,
});

export type InsertKeywordRanking = z.infer<typeof insertKeywordRankingSchema>;
export type KeywordRanking = typeof keywordRankings.$inferSelect;

// Funnel Events: Track conversion funnel steps
export const funnelEvents = pgTable("funnel_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id"),
  visitorId: text("visitor_id").notNull(),
  step: text("step").notNull(), // 'landing', 'product_view', 'checkout_start', 'checkout_complete'
  page: text("page"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("funnel_events_visitor_idx").on(table.visitorId),
  index("funnel_events_created_at_idx").on(table.createdAt),
]);

export const insertFunnelEventSchema = createInsertSchema(funnelEvents).omit({
  id: true,
  createdAt: true,
});

export type InsertFunnelEvent = z.infer<typeof insertFunnelEventSchema>;
export type FunnelEvent = typeof funnelEvents.$inferSelect;

// AI Recommendations: Store AI-generated suggestions per section
export const aiRecommendations = pgTable("ai_recommendations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  section: text("section").notNull(), // 'dashboard', 'orders', 'articles', 'pages', 'keywords'
  type: text("type").notNull(), // 'optimization', 'content', 'seo', 'sales'
  priority: text("priority").default("medium"), // 'high', 'medium', 'low'
  title: text("title").notNull(),
  description: text("description").notNull(),
  actionType: text("action_type"), // 'optimize_page', 'create_content', 'fix_seo', etc.
  actionData: text("action_data"), // JSON string with action parameters
  status: text("status").default("pending"), // 'pending', 'applied', 'dismissed'
  impact: text("impact"), // 'high', 'medium', 'low'
  createdAt: timestamp("created_at").defaultNow().notNull(),
  appliedAt: timestamp("applied_at"),
});

export const insertAiRecommendationSchema = createInsertSchema(aiRecommendations).omit({
  id: true,
  createdAt: true,
  appliedAt: true,
});

export type InsertAiRecommendation = z.infer<typeof insertAiRecommendationSchema>;
export type AiRecommendation = typeof aiRecommendations.$inferSelect;

// Article SEO Analysis: Detailed SEO scores for articles
export const articleSeoAnalysis = pgTable("article_seo_analysis", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").references(() => articles.id),
  overallScore: integer("overall_score"),
  titleScore: integer("title_score"),
  metaScore: integer("meta_score"),
  contentScore: integer("content_score"),
  readabilityScore: integer("readability_score"),
  keywordDensity: integer("keyword_density"),
  wordCount: integer("word_count"),
  headingCount: integer("heading_count"),
  internalLinks: integer("internal_links"),
  externalLinks: integer("external_links"),
  imageCount: integer("image_count"),
  issues: text("issues"), // JSON array of issues
  suggestions: text("suggestions"), // JSON array of suggestions
  analyzedAt: timestamp("analyzed_at").defaultNow().notNull(),
});

export const insertArticleSeoAnalysisSchema = createInsertSchema(articleSeoAnalysis).omit({
  id: true,
  analyzedAt: true,
});

export type InsertArticleSeoAnalysis = z.infer<typeof insertArticleSeoAnalysisSchema>;
export type ArticleSeoAnalysis = typeof articleSeoAnalysis.$inferSelect;

// Media Assets: Store uploaded images and videos
export const mediaAssets = pgTable("media_assets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(), // 'image', 'video'
  filename: text("filename").notNull(),
  originalName: text("original_name"),
  mimeType: text("mime_type"),
  size: integer("size"),
  objectPath: text("object_path").notNull(), // Path in object storage
  url: text("url"), // Public URL if available
  altText: text("alt_text"),
  title: text("title"),
  description: text("description"),
  width: integer("width"),
  height: integer("height"),
  duration: integer("duration"), // For videos, in seconds
  thumbnailPath: text("thumbnail_path"), // For videos
  tags: text("tags"), // Comma-separated tags
  aiGenerated: boolean("ai_generated").default(false),
  focalPointX: integer("focal_point_x").default(50), // Focal point X percentage (0-100)
  focalPointY: integer("focal_point_y").default(50), // Focal point Y percentage (0-100)
  cropData: text("crop_data"), // JSON string with crop settings {x, y, width, height}
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Media Renditions: Different sizes/crops of original media
export const mediaRenditions = pgTable("media_renditions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mediaAssetId: varchar("media_asset_id").references(() => mediaAssets.id, { onDelete: "cascade" }).notNull(),
  name: text("name").notNull(), // 'thumbnail', 'medium', 'large', 'og-image'
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  size: integer("size"),
  objectPath: text("object_path").notNull(),
  url: text("url"),
  format: text("format"), // 'webp', 'jpeg', 'png'
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Media Usage: Track where media is used
export const mediaUsage = pgTable("media_usage", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mediaAssetId: varchar("media_asset_id").references(() => mediaAssets.id, { onDelete: "cascade" }).notNull(),
  usageType: text("usage_type").notNull(), // 'article_featured', 'article_content', 'category', 'page'
  entityId: varchar("entity_id").notNull(), // article id, category id, page id
  entityType: text("entity_type").notNull(), // 'article', 'category', 'page'
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertMediaAssetSchema = createInsertSchema(mediaAssets).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertMediaAsset = z.infer<typeof insertMediaAssetSchema>;
export type MediaAsset = typeof mediaAssets.$inferSelect;

export const insertMediaRenditionSchema = createInsertSchema(mediaRenditions).omit({
  id: true,
  createdAt: true,
});
export type InsertMediaRendition = z.infer<typeof insertMediaRenditionSchema>;
export type MediaRendition = typeof mediaRenditions.$inferSelect;

export const insertMediaUsageSchema = createInsertSchema(mediaUsage).omit({
  id: true,
  createdAt: true,
});
export type InsertMediaUsage = z.infer<typeof insertMediaUsageSchema>;
export type MediaUsage = typeof mediaUsage.$inferSelect;

// Structured Data: JSON-LD schemas for SEO/LLM
export const structuredData = pgTable("structured_data", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  pageType: text("page_type").notNull(), // 'article', 'product', 'faq', 'howto', 'organization'
  pagePath: text("page_path"),
  articleId: varchar("article_id").references(() => articles.id),
  schemaType: text("schema_type").notNull(), // 'Article', 'Product', 'FAQPage', 'HowTo', etc.
  jsonLd: text("json_ld").notNull(), // The actual JSON-LD content
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertStructuredDataSchema = createInsertSchema(structuredData).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertStructuredData = z.infer<typeof insertStructuredDataSchema>;
export type StructuredData = typeof structuredData.$inferSelect;

// Content Schedules: Automated content production scheduling
export const contentSchedules = pgTable("content_schedules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  frequency: text("frequency").notNull(), // 'daily', 'weekly', 'monthly', 'custom'
  cronExpression: text("cron_expression"), // For custom schedules, e.g., "0 9 * * 1" (Mondays at 9am)
  categoryIds: text("category_ids"), // Comma-separated category IDs to rotate through
  keywords: text("keywords"), // Pool of keywords/topics to use (comma-separated)
  targetAudience: text("target_audience"),
  tone: text("tone"), // 'professional', 'friendly', 'scientific'
  articleLength: text("article_length").default("medium"), // 'short', 'medium', 'long'
  generateImage: boolean("generate_image").default(true),
  publishImmediately: boolean("publish_immediately").default(false), // false = save as draft
  maxArticlesPerRun: integer("max_articles_per_run").default(1),
  isActive: boolean("is_active").default(true),
  nextRunAt: timestamp("next_run_at"),
  lastRunAt: timestamp("last_run_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertContentScheduleSchema = createInsertSchema(contentSchedules).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastRunAt: true,
});

export type InsertContentSchedule = z.infer<typeof insertContentScheduleSchema>;
export type ContentSchedule = typeof contentSchedules.$inferSelect;

// Schedule Runs: Audit log of scheduled content generation runs
export const scheduleRuns = pgTable("schedule_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  scheduleId: varchar("schedule_id").references(() => contentSchedules.id),
  status: text("status").notNull(), // 'running', 'completed', 'failed'
  articleId: varchar("article_id").references(() => articles.id),
  keyword: text("keyword"),
  categoryId: varchar("category_id"),
  imageGenerated: boolean("image_generated").default(false),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});

export const insertScheduleRunSchema = createInsertSchema(scheduleRuns).omit({
  id: true,
  startedAt: true,
  completedAt: true,
});

export type InsertScheduleRun = z.infer<typeof insertScheduleRunSchema>;
export type ScheduleRun = typeof scheduleRuns.$inferSelect;

// Content Proposals: AI-generated topic suggestions with approval pipeline
export const contentProposals = pgTable("content_proposals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  keyword: text("keyword").notNull(),
  title: text("title").notNull(),
  reasoning: text("reasoning").notNull(),
  introPreview: text("intro_preview").notNull(),
  status: text("status").notNull().default("suggested"),
  outline: text("outline"),
  generatedContent: text("generated_content"),
  articleId: varchar("article_id").references(() => articles.id),
  categoryId: varchar("category_id").references(() => categories.id),
  targetAudience: text("target_audience"),
  tone: text("tone"),
  articleLength: text("article_length").default("medium"),
  scheduledDate: timestamp("scheduled_date"),
  internalLinks: text("internal_links"),
  externalLinks: text("external_links"),
  faqItems: text("faq_items"),
  structuredDataJson: text("structured_data_json"),
  featuredImageUrl: text("featured_image_url"),
  plannedImageCount: integer("planned_image_count"),
  contentGoal: text("content_goal"),
  contentGoals: text("content_goals"),
  searchIntent: text("search_intent"),
  editorialNotes: text("editorial_notes"),
  keywordVolume: integer("keyword_volume"),
  keywordDifficulty: integer("keyword_difficulty"),
  keywordCpc: text("keyword_cpc"),
  keywordCompetition: text("keyword_competition"),
  keywordTrend: text("keyword_trend"),
  reviewedBy: varchar("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("proposals_status_idx").on(table.status),
  index("proposals_scheduled_idx").on(table.scheduledDate),
]);

export const insertContentProposalSchema = createInsertSchema(contentProposals).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  reviewedAt: true,
});

export type InsertContentProposal = z.infer<typeof insertContentProposalSchema>;
export type ContentProposal = typeof contentProposals.$inferSelect;

// Pipeline Settings: Configuration for automatic content production
export const pipelineSettings = pgTable("pipeline_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articlesPerWeek: integer("articles_per_week").default(3),
  focusKeywords: text("focus_keywords"),
  focusTopics: text("focus_topics"),
  defaultTone: text("default_tone").default("informativ"),
  defaultAudience: text("default_audience").default("Norske kvinner 25-55 år interessert i hudpleie, solbrunhet og skjønnhet"),
  defaultLength: text("default_length").default("medium"),
  autoGenerateProposals: boolean("auto_generate_proposals").default(true),
  lastProposalGeneratedAt: timestamp("last_proposal_generated_at"),
  styleGuide: text("style_guide"),
  publishDays: text("publish_days"),
  categoryDistribution: text("category_distribution"),
  articleTypeDistribution: text("article_type_distribution"),
  reviewerEmail: text("reviewer_email"),
  reviewerName: text("reviewer_name"),
  brandMentionLevel: text("brand_mention_level").default("subtle"),
  imagePreference: text("image_preference").default("stock"),
  maxRevisionRounds: integer("max_revision_rounds").default(3),
  generationHour: integer("generation_hour").default(6),
  daysBeforePublish: integer("days_before_publish").default(3),
  autoPublish: boolean("auto_publish").default(false),
  researchEnabled: boolean("research_enabled").default(false),
  researchFrequency: integer("research_frequency").default(1),
  pillarFrequency: integer("pillar_frequency").default(2),
  lastResearchRunAt: timestamp("last_research_run_at"),
  lastKeywordIndex: integer("last_keyword_index").default(0),
  lastUsedStyleIndex: integer("last_used_style_index").default(0),
  lastUsedImageStyleIndex: integer("last_used_image_style_index").default(0),
  contentPhase: text("content_phase").default("mofu"),
  imageStyleDirective: text("image_style_directive").default("Nordisk utseende: Personene i bildene skal ha typisk nordisk/skandinavisk utseende med lyst hår, lys hud og naturlige trekk. Miljøet skal reflektere skandinavisk estetikk — rent, minimalistisk, naturlig lys."),
  autoApproveProposals: boolean("auto_approve_proposals").default(false),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type PipelineSettings = typeof pipelineSettings.$inferSelect;

// Article Versions: Track article revision history
export const articleVersions = pgTable("article_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").references(() => articles.id).notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  excerpt: text("excerpt"),
  versionNumber: integer("version_number").notNull(),
  createdBy: varchar("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertArticleVersionSchema = createInsertSchema(articleVersions).omit({
  id: true,
  createdAt: true,
});

export type InsertArticleVersion = z.infer<typeof insertArticleVersionSchema>;
export type ArticleVersion = typeof articleVersions.$inferSelect;

export const aiArticleChanges = pgTable("ai_article_changes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").references(() => articles.id).notNull(),
  versionId: varchar("version_id").references(() => articleVersions.id),
  description: text("description").notNull(),
  actionType: text("action_type").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAiArticleChangeSchema = createInsertSchema(aiArticleChanges).omit({
  id: true,
  createdAt: true,
});

export type InsertAiArticleChange = z.infer<typeof insertAiArticleChangeSchema>;
export type AiArticleChange = typeof aiArticleChanges.$inferSelect;

// URL Redirects: Automatic 301 redirects when slugs change
export const redirects = pgTable("redirects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  fromPath: text("from_path").notNull().unique(),
  toPath: text("to_path").notNull(),
  statusCode: integer("status_code").default(301), // 301 permanent, 302 temporary
  isActive: boolean("is_active").default(true),
  hitCount: integer("hit_count").default(0),
  lastHitAt: timestamp("last_hit_at"),
  articleId: varchar("article_id").references(() => articles.id),
  categoryId: varchar("category_id").references(() => categories.id),
  createdBy: text("created_by"), // 'auto' for automatic, username for manual
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertRedirectSchema = createInsertSchema(redirects).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  hitCount: true,
  lastHitAt: true,
});

export type InsertRedirect = z.infer<typeof insertRedirectSchema>;
export type Redirect = typeof redirects.$inferSelect;

export const aiAuditLogs = pgTable("ai_audit_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").references(() => articles.id),
  action: text("action").notNull(), // 'copilot_chat', 'generate_article', 'improve_article'
  userMessage: text("user_message"),
  aiResponse: text("ai_response"),
  suggestionType: text("suggestion_type"), // 'content', 'title', 'seo', 'improvement'
  suggestionPreview: text("suggestion_preview"),
  wasApplied: boolean("was_applied").default(false),
  metadata: text("metadata"), // JSON string for additional context
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAiAuditLogSchema = createInsertSchema(aiAuditLogs).omit({
  id: true,
  createdAt: true,
});

export type InsertAiAuditLog = z.infer<typeof insertAiAuditLogSchema>;
export type AiAuditLog = typeof aiAuditLogs.$inferSelect;

// Newsletter Subscribers: Multi-brand newsletter with interest categories
export const newsletterSubscribers = pgTable("newsletter_subscribers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Contact info
  email: text("email").notNull().unique(),
  firstName: text("first_name"),
  lastName: text("last_name"),
  phone: text("phone"),
  // Demographics
  gender: text("gender"), // 'mann', 'kvinne', 'annet'
  ageGroup: text("age_group"), // '18-24', '25-34', '35-44', '45-54', '55+'
  // Interest categories (JSON array of selected interests)
  interests: text("interests"), // JSON: ['solbrun', 'hudpleie', 'trening', etc.]
  // Consent and status
  consentGiven: boolean("consent_given").default(false).notNull(),
  consentText: text("consent_text"), // The consent text shown at signup
  consentTimestamp: timestamp("consent_timestamp"),
  status: text("status").default("active"), // 'active', 'unsubscribed', 'bounced'
  // Tracking
  source: text("source"), // 'footer', 'popup', 'checkout', etc.
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  // Timestamps
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  unsubscribedAt: timestamp("unsubscribed_at"),
});

export const insertNewsletterSubscriberSchema = createInsertSchema(newsletterSubscribers).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  unsubscribedAt: true,
});

export type InsertNewsletterSubscriber = z.infer<typeof insertNewsletterSubscriberSchema>;
export type NewsletterSubscriber = typeof newsletterSubscribers.$inferSelect;

// Article Templates
export const articleTemplates = pgTable("article_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  content: text("content").notNull(), // Template content with placeholders
  categoryId: varchar("category_id").references(() => categories.id),
  isDefault: boolean("is_default").default(false),
  usageCount: integer("usage_count").default(0),
  createdBy: varchar("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertArticleTemplateSchema = createInsertSchema(articleTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  usageCount: true,
});

export type InsertArticleTemplate = z.infer<typeof insertArticleTemplateSchema>;
export type ArticleTemplate = typeof articleTemplates.$inferSelect;

// Sites (multi-site management with WooCommerce and Stripe)
export const sites = pgTable("sites", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  displayName: text("display_name"),
  siteType: text("site_type").default("woocommerce"),
  baseUrl: text("base_url").notNull(),
  wooConsumerKey: text("woo_consumer_key"),
  wooConsumerSecret: text("woo_consumer_secret"),
  themeColor: text("theme_color").default("#D4AF37"),
  logoUrl: text("logo_url"),
  stripeEnabled: boolean("stripe_enabled").default(false),
  stripePublishableKey: text("stripe_publishable_key"),
  stripeSecretKey: text("stripe_secret_key"),
  stripeWebhookSecret: text("stripe_webhook_secret"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertSiteSchema = createInsertSchema(sites).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSite = z.infer<typeof insertSiteSchema>;
export type Site = typeof sites.$inferSelect;

// API Keys for external access
export const apiKeys = pgTable("api_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  keyPrefix: text("key_prefix").notNull(),
  permissions: text("permissions").array().default([]),
  rateLimit: integer("rate_limit").default(1000),
  isActive: boolean("is_active").default(true),
  lastUsedAt: timestamp("last_used_at"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertApiKeySchema = createInsertSchema(apiKeys).omit({
  id: true,
  createdAt: true,
  lastUsedAt: true,
});

export type InsertApiKey = z.infer<typeof insertApiKeySchema>;
export type ApiKey = typeof apiKeys.$inferSelect;

// Webhooks for real-time event notifications
export const webhooks = pgTable("webhooks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  url: text("url").notNull(),
  secret: text("secret").notNull(),
  events: text("events").array().default([]),
  isActive: boolean("is_active").default(true),
  lastTriggeredAt: timestamp("last_triggered_at"),
  failureCount: integer("failure_count").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertWebhookSchema = createInsertSchema(webhooks).omit({
  id: true,
  createdAt: true,
  lastTriggeredAt: true,
  failureCount: true,
});

export type InsertWebhook = z.infer<typeof insertWebhookSchema>;
export type Webhook = typeof webhooks.$inferSelect;

// Webhook delivery logs
export const webhookDeliveries = pgTable("webhook_deliveries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  webhookId: varchar("webhook_id").references(() => webhooks.id).notNull(),
  event: text("event").notNull(),
  payload: text("payload").notNull(),
  responseStatus: integer("response_status"),
  responseBody: text("response_body"),
  success: boolean("success").default(false),
  attemptCount: integer("attempt_count").default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;

// Product Reviews: Written customer reviews with ratings
export const productReviews = pgTable("product_reviews", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").references(() => orders.id),
  customerEmail: text("customer_email").notNull(),
  customerName: text("customer_name").notNull(),
  rating: integer("rating").notNull(), // 1-5 stars
  title: text("title").notNull(),
  content: text("content").notNull(),
  // Attribute ratings (1-5 each) - specific to Royal Tan
  gyllenGlod: integer("gyllen_glod"),
  hudkvalitet: integer("hudkvalitet"),
  opplevdVerdi: integer("opplevd_verdi"),
  brukervennlighet: integer("brukervennlighet"),
  villeAnbefalt: integer("ville_anbefalt"),
  reviewToken: varchar("review_token").unique(),
  // Images attached to review
  images: text("images"), // JSON array of image URLs
  // Moderation
  status: text("status").default("pending"), // 'pending', 'approved', 'rejected'
  rejectionReason: text("rejection_reason"),
  verifiedPurchase: boolean("verified_purchase").default(false),
  // Engagement
  helpfulCount: integer("helpful_count").default(0),
  notHelpfulCount: integer("not_helpful_count").default(0),
  // Reward
  rewardCode: text("reward_code"),
  rewardSent: boolean("reward_sent").default(false),
  rewardSentAt: timestamp("reward_sent_at"),
  // Timestamps
  createdAt: timestamp("created_at").defaultNow().notNull(),
  approvedAt: timestamp("approved_at"),
  moderatedBy: varchar("moderated_by"),
});

export const insertProductReviewSchema = createInsertSchema(productReviews).omit({
  id: true,
  createdAt: true,
  approvedAt: true,
  helpfulCount: true,
  notHelpfulCount: true,
  rewardSent: true,
  rewardSentAt: true,
});

export type InsertProductReview = z.infer<typeof insertProductReviewSchema>;
export type ProductReview = typeof productReviews.$inferSelect;

// Video Reviews: Video testimonials from customers
export const videoReviews = pgTable("video_reviews", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Customer info
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  birthdate: text("birthdate"),
  socialMediaLink: text("social_media_link"),
  // Video content
  videoUrl: text("video_url").notNull(), // Object storage URL
  videoPath: text("video_path"), // Object storage path
  thumbnailUrl: text("thumbnail_url"),
  duration: integer("duration"), // Video duration in seconds
  // Moderation
  status: text("status").default("pending"), // 'pending', 'approved', 'rejected'
  rejectionReason: text("rejection_reason"),
  moderatorNotes: text("moderator_notes"), // Internal notes
  // Reward
  giftCardCode: text("gift_card_code"),
  giftCardSent: boolean("gift_card_sent").default(false),
  giftCardSentAt: timestamp("gift_card_sent_at"),
  // Terms acceptance
  termsAccepted: boolean("terms_accepted").default(false),
  ageConfirmed: boolean("age_confirmed").default(false), // 18+
  // Timestamps
  createdAt: timestamp("created_at").defaultNow().notNull(),
  approvedAt: timestamp("approved_at"),
  moderatedBy: varchar("moderated_by"),
});

export const insertVideoReviewSchema = createInsertSchema(videoReviews).omit({
  id: true,
  createdAt: true,
  approvedAt: true,
  giftCardSent: true,
  giftCardSentAt: true,
});

export type InsertVideoReview = z.infer<typeof insertVideoReviewSchema>;
export type VideoReview = typeof videoReviews.$inferSelect;

// Review Helpful Votes: Track who voted on which reviews
export const reviewHelpfulVotes = pgTable("review_helpful_votes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  reviewId: varchar("review_id").references(() => productReviews.id).notNull(),
  visitorId: text("visitor_id").notNull(),
  isHelpful: boolean("is_helpful").notNull(), // true = helpful, false = not helpful
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type ReviewHelpfulVote = typeof reviewHelpfulVotes.$inferSelect;

// A/B Tests: Content variant testing for conversion optimization
export const abTests = pgTable("ab_tests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  page: text("page").notNull(),
  element: text("element").notNull(),
  status: text("status").notNull().default("draft"),
  variants: text("variants").notNull(),
  trafficSplit: integer("traffic_split").default(50),
  winnerVariant: text("winner_variant"),
  startedAt: timestamp("started_at"),
  endedAt: timestamp("ended_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ab_tests_status_idx").on(table.status),
  index("ab_tests_page_idx").on(table.page),
]);

export const insertAbTestSchema = createInsertSchema(abTests).omit({
  id: true,
  createdAt: true,
  startedAt: true,
  endedAt: true,
  winnerVariant: true,
});

export type InsertAbTest = z.infer<typeof insertAbTestSchema>;
export type AbTest = typeof abTests.$inferSelect;

// A/B Test Impressions: Track which variant each visitor sees
export const abTestImpressions = pgTable("ab_test_impressions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  testId: varchar("test_id").references(() => abTests.id).notNull(),
  visitorId: text("visitor_id").notNull(),
  variant: text("variant").notNull(),
  converted: boolean("converted").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ab_impressions_test_idx").on(table.testId),
  index("ab_impressions_visitor_idx").on(table.visitorId),
]);

export const insertAbTestImpressionSchema = createInsertSchema(abTestImpressions).omit({
  id: true,
  createdAt: true,
  converted: true,
});

export type InsertAbTestImpression = z.infer<typeof insertAbTestImpressionSchema>;
export type AbTestImpression = typeof abTestImpressions.$inferSelect;

// Touchpoints: Behavioral tracking per page visit
export const touchpoints = pgTable("touchpoints", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id"),
  visitorId: text("visitor_id").notNull(),
  page: text("page").notNull(),
  scrollDepthMax: integer("scroll_depth_max"),
  scrollDepthAvg: integer("scroll_depth_avg"),
  timeOnPageMs: integer("time_on_page_ms"),
  ctaClicks: text("cta_clicks"),
  ctaClickCount: integer("cta_click_count").default(0),
  formInteractions: integer("form_interactions").default(0),
  exitIntent: boolean("exit_intent").default(false),
  exitIntentCount: integer("exit_intent_count").default(0),
  bounced: boolean("bounced").default(false),
  screenWidth: integer("screen_width"),
  screenHeight: integer("screen_height"),
  deviceType: text("device_type"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("touchpoints_visitor_idx").on(table.visitorId),
  index("touchpoints_session_idx").on(table.sessionId),
  index("touchpoints_page_idx").on(table.page),
]);

export const insertTouchpointSchema = createInsertSchema(touchpoints).omit({
  id: true,
  createdAt: true,
});

export type InsertTouchpoint = z.infer<typeof insertTouchpointSchema>;
export type Touchpoint = typeof touchpoints.$inferSelect;

// Facebook Event Log: Audit trail for CAPI events
export const fbEventLog = pgTable("fb_event_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventName: text("event_name").notNull(),
  eventId: text("event_id").notNull(),
  eventTime: integer("event_time").notNull(),
  eventSourceUrl: text("event_source_url"),
  actionSource: text("action_source").default("website"),
  hasEmail: boolean("has_email").default(false),
  hasPhone: boolean("has_phone").default(false),
  hasFirstName: boolean("has_fn").default(false),
  hasLastName: boolean("has_ln").default(false),
  hasExternalId: boolean("has_external_id").default(false),
  hasFbp: boolean("has_fbp").default(false),
  hasFbc: boolean("has_fbc").default(false),
  hasIp: boolean("has_ip").default(false),
  hasUserAgent: boolean("has_ua").default(false),
  hasCity: boolean("has_city").default(false),
  hasZip: boolean("has_zip").default(false),
  hasCountry: boolean("has_country").default(false),
  hasContents: boolean("has_contents").default(false),
  paramCount: integer("param_count").default(0),
  success: boolean("success").default(false),
  errorMessage: text("error_message"),
  fbResponseId: text("fb_response_id"),
  orderId: text("order_id"),
  wooOrderId: text("woo_order_id"),
  visitorId: text("visitor_id"),
  isDelayed: boolean("is_delayed").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("fb_event_log_event_name_idx").on(table.eventName),
  index("fb_event_log_created_idx").on(table.createdAt),
  index("fb_event_log_order_idx").on(table.orderId),
  index("fb_event_log_success_idx").on(table.success),
  index("fb_log_event_created_idx").on(table.eventName, table.createdAt),
]);

export const insertFbEventLogSchema = createInsertSchema(fbEventLog).omit({
  id: true,
  createdAt: true,
});

export type InsertFbEventLog = z.infer<typeof insertFbEventLogSchema>;
export type FbEventLog = typeof fbEventLog.$inferSelect;

// Pending Conversions: Delayed Purchase event queue
export const pendingConversions = pgTable("pending_conversions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").references(() => orders.id),
  wooOrderId: text("woo_order_id").unique(),
  eventId: text("event_id").notNull(),
  eventSourceUrl: text("event_source_url").notNull(),
  email: text("email"),
  phone: text("phone"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  city: text("city"),
  zipCode: text("zip_code"),
  externalId: text("external_id"),
  clientIpAddress: text("client_ip_address"),
  clientUserAgent: text("client_user_agent"),
  fbc: text("fbc"),
  fbp: text("fbp"),
  orderValue: integer("order_value").notNull(), // Beløp i kroner (NOK, heltall)
  currency: text("currency").default("NOK"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  utmTerm: text("utm_term"),
  utmContent: text("utm_content"),
  status: text("status").default("pending"),
  firedAt: timestamp("fired_at"),
  cancelledAt: timestamp("cancelled_at"),
  cancelReason: text("cancel_reason"),
  fraudScore: integer("fraud_score").default(0),
  fraudBlocked: boolean("fraud_blocked").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("pending_conv_status_idx").on(table.status),
  index("pending_conv_woo_idx").on(table.wooOrderId),
  index("pending_conv_order_idx").on(table.orderId),
  index("pending_conv_status_created_idx").on(table.status, table.createdAt),
]);

export const insertPendingConversionSchema = createInsertSchema(pendingConversions).omit({
  id: true,
  createdAt: true,
  firedAt: true,
  cancelledAt: true,
});

export type InsertPendingConversion = z.infer<typeof insertPendingConversionSchema>;
export type PendingConversion = typeof pendingConversions.$inferSelect;

// Fraud Profiles: Known-bad identifiers from historical fraud
export const fraudProfiles = pgTable("fraud_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phone: text("phone"),
  email: text("email"),
  ipAddress: text("ip_address"),
  addressHash: text("address_hash"),
  source: text("source").notNull(),
  wooOrderId: text("woo_order_id"),
  riskType: text("risk_type").notNull(),
  severity: text("severity").default("medium"),
  details: text("details"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at"),
}, (table) => [
  index("fraud_profiles_phone_idx").on(table.phone),
  index("fraud_profiles_email_idx").on(table.email),
  index("fraud_profiles_ip_idx").on(table.ipAddress),
  index("fraud_profiles_hash_idx").on(table.addressHash),
  index("fraud_profiles_active_idx").on(table.isActive),
]);

export const insertFraudProfileSchema = createInsertSchema(fraudProfiles).omit({
  id: true,
  createdAt: true,
});

export type InsertFraudProfile = z.infer<typeof insertFraudProfileSchema>;
export type FraudProfile = typeof fraudProfiles.$inferSelect;

// WooCommerce Sync Log: Track sync operations
export const wooSyncLog = pgTable("woo_sync_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  syncType: text("sync_type").notNull(),
  status: text("status").notNull(),
  recordsProcessed: integer("records_processed").default(0),
  recordsCreated: integer("records_created").default(0),
  recordsUpdated: integer("records_updated").default(0),
  errors: text("errors"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
  duration: integer("duration"),
});

export const insertWooSyncLogSchema = createInsertSchema(wooSyncLog).omit({
  id: true,
  startedAt: true,
  completedAt: true,
});

export type InsertWooSyncLog = z.infer<typeof insertWooSyncLogSchema>;
export type WooSyncLog = typeof wooSyncLog.$inferSelect;

// Visitor Profiles: Enriched visitor device/browser data
export const visitorProfiles = pgTable("visitor_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  visitorId: text("visitor_id").notNull(),
  language: text("language"),
  languages: text("languages"),
  timezone: text("timezone"),
  os: text("os"),
  platform: text("platform"),
  screenWidth: integer("screen_width"),
  screenHeight: integer("screen_height"),
  screenColorDepth: integer("screen_color_depth"),
  viewportWidth: integer("viewport_width"),
  viewportHeight: integer("viewport_height"),
  devicePixelRatio: text("device_pixel_ratio"),
  connectionType: text("connection_type"),
  connectionDownlink: text("connection_downlink"),
  connectionRtt: integer("connection_rtt"),
  cpuCores: integer("cpu_cores"),
  deviceMemory: text("device_memory"),
  touchSupport: boolean("touch_support"),
  maxTouchPoints: integer("max_touch_points"),
  cookiesEnabled: boolean("cookies_enabled"),
  doNotTrack: boolean("do_not_track"),
  gpuVendor: text("gpu_vendor"),
  gpuRenderer: text("gpu_renderer"),
  adBlocker: boolean("ad_blocker"),
  visitCount: integer("visit_count").default(0),
  pluginCount: integer("plugin_count"),
  ipAddress: text("ip_address"),
  ipCity: text("ip_city"),
  ipRegion: text("ip_region"),
  ipCountry: text("ip_country"),
  ipIsp: text("ip_isp"),
  ipTimezone: text("ip_timezone"),
  ipLat: text("ip_lat"),
  ipLon: text("ip_lon"),
  browserName: text("browser_name"),
  browserVersion: text("browser_version"),
  osVersion: text("os_version"),
  deviceBrand: text("device_brand"),
  deviceModel: text("device_model"),
  userAgent: text("user_agent"),
  vpnSuspected: boolean("vpn_suspected").default(false),
  vpnReason: text("vpn_reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("visitor_profiles_visitor_idx").on(table.visitorId),
]);

export const insertVisitorProfileSchema = createInsertSchema(visitorProfiles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertVisitorProfile = z.infer<typeof insertVisitorProfileSchema>;
export type VisitorProfile = typeof visitorProfiles.$inferSelect;

export const abandonedCarts = pgTable("abandoned_carts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  visitorId: text("visitor_id"),
  sessionId: text("session_id"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  zipCode: text("zip_code"),
  city: text("city"),
  recoveryToken: text("recovery_token").notNull().unique(),
  emailSent: boolean("email_sent").default(false),
  emailSentAt: timestamp("email_sent_at"),
  smsSent: boolean("sms_sent").default(false),
  smsSentAt: timestamp("sms_sent_at"),
  recovered: boolean("recovered").default(false),
  recoveredAt: timestamp("recovered_at"),
  convertedOrderId: text("converted_order_id"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("abandoned_carts_email_idx").on(table.email),
  index("abandoned_carts_phone_idx").on(table.phone),
  index("abandoned_carts_token_idx").on(table.recoveryToken),
  index("abandoned_carts_visitor_idx").on(table.visitorId),
]);

export const insertAbandonedCartSchema = createInsertSchema(abandonedCarts).omit({
  id: true,
  emailSent: true,
  emailSentAt: true,
  smsSent: true,
  smsSentAt: true,
  recovered: true,
  recoveredAt: true,
  convertedOrderId: true,
  createdAt: true,
});

export type InsertAbandonedCart = z.infer<typeof insertAbandonedCartSchema>;
export type AbandonedCart = typeof abandonedCarts.$inferSelect;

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

// Dashboard Settings (conversion definitions, display preferences)
export const dashboardSettings = pgTable("dashboard_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type DashboardSetting = typeof dashboardSettings.$inferSelect;

// Audience Segments (rule-based customer segments for retargeting)
export const audienceSegments = pgTable("audience_segments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  rules: jsonb("rules").notNull(),
  estimatedSize: integer("estimated_size").default(0),
  platforms: text("platforms").array().default(sql`'{}'::text[]`),
  syncFrequency: text("sync_frequency").default("daily"),
  isActive: boolean("is_active").default(true).notNull(),
  segmentType: text("segment_type").default("custom_audience"),
  lookalikePercentage: integer("lookalike_percentage").default(1),
  includeCustomerValue: boolean("include_customer_value").default(false),
  remoteLookalikeAudienceId: text("remote_lookalike_audience_id"),
  lastSyncAt: timestamp("last_sync_at"),
  remoteMetaAudienceId: text("remote_meta_audience_id"),
  remoteGoogleAudienceId: text("remote_google_audience_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("audience_segments_active_idx").on(table.isActive),
  index("audience_segments_type_idx").on(table.segmentType),
]);

export const insertAudienceSegmentSchema = createInsertSchema(audienceSegments).omit({
  id: true,
  estimatedSize: true,
  lastSyncAt: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertAudienceSegment = z.infer<typeof insertAudienceSegmentSchema>;
export type AudienceSegment = typeof audienceSegments.$inferSelect;

// Audience Sync Runs (history of syncs to platforms)
export const audienceSyncRuns = pgTable("audience_sync_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  segmentId: varchar("segment_id").references(() => audienceSegments.id),
  platform: text("platform").notNull(),
  status: text("status").notNull().default("pending"),
  audienceId: text("audience_id"),
  audienceName: text("audience_name"),
  matchedUsers: integer("matched_users").default(0),
  exportedUsers: integer("exported_users").default(0),
  errorMessage: text("error_message"),
  remoteJobResourceName: text("remote_job_resource_name"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("audience_sync_runs_segment_idx").on(table.segmentId),
  index("audience_sync_runs_status_idx").on(table.status),
]);

export type AudienceSyncRun = typeof audienceSyncRuns.$inferSelect;

// Audience Platform Connections (Meta, Google, TikTok, Snapchat for audience sync)
export const audiencePlatformConnections = pgTable("audience_platform_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  platform: text("platform").notNull(),
  accountId: text("account_id"),
  accountName: text("account_name"),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  adAccountId: text("ad_account_id"),
  tokenExpiresAt: timestamp("token_expires_at"),
  status: text("status").notNull().default("disconnected"),
  capabilities: text("capabilities").array().default(sql`'{}'::text[]`),
  lastSyncAt: timestamp("last_sync_at"),
  syncError: text("sync_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type AudiencePlatformConnection = typeof audiencePlatformConnections.$inferSelect;

export const contentPlans = pgTable("content_plans", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  month: integer("month").notNull(),
  year: integer("year").notNull(),
  status: text("status").notNull().default("draft"),
  totalArticles: integer("total_articles").default(0),
  approvedBy: varchar("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("content_plans_month_year_idx").on(table.month, table.year),
]);

export const insertContentPlanSchema = createInsertSchema(contentPlans).omit({
  id: true,
  approvedAt: true,
  createdAt: true,
});

export type InsertContentPlan = z.infer<typeof insertContentPlanSchema>;
export type ContentPlan = typeof contentPlans.$inferSelect;

export const contentPlanItems = pgTable("content_plan_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  planId: varchar("plan_id").references(() => contentPlans.id).notNull(),
  keywordId: varchar("keyword_id").references(() => keywordSuggestions.id),
  searchPhrase: text("search_phrase").notNull(),
  categoryId: varchar("category_id").references(() => categories.id),
  publishDate: timestamp("publish_date").notNull(),
  dayOfWeek: text("day_of_week"),
  status: text("status").notNull().default("planned"),
  track: text("track").default("pillar"),
  articleId: varchar("article_id").references(() => articles.id),
  estimatedVolume: integer("estimated_volume"),
  estimatedTraffic: integer("estimated_traffic"),
  competition: text("competition"),
  relevanceScore: integer("relevance_score"),
  estimatedValue: integer("estimated_value"),
  notes: text("notes"),
  searchIntent: text("search_intent"),
  articleTemplate: text("article_template"),
  lastError: text("last_error"),
  generationStage: text("generation_stage"),
  llmFocus: text("llm_focus"),
  contentBrief: text("content_brief"),
  plannedInternalLinks: text("planned_internal_links"),
  similarityWarning: text("similarity_warning"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("content_plan_items_plan_idx").on(table.planId),
  index("content_plan_items_status_idx").on(table.status),
  index("content_plan_items_publish_date_idx").on(table.publishDate),
]);

export const insertContentPlanItemSchema = createInsertSchema(contentPlanItems).omit({
  id: true,
  createdAt: true,
});

export type InsertContentPlanItem = z.infer<typeof insertContentPlanItemSchema>;
export type ContentPlanItem = typeof contentPlanItems.$inferSelect;

export const reviewComments = pgTable("review_comments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").references(() => articles.id).notNull(),
  sectionIndex: integer("section_index").notNull(),
  sectionType: text("section_type"),
  sectionPreview: text("section_preview"),
  comment: text("comment").notNull(),
  actionTaken: text("action_taken"),
  reviewerEmail: text("reviewer_email"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertReviewCommentSchema = createInsertSchema(reviewComments).omit({
  id: true,
  createdAt: true,
});

export type InsertReviewComment = z.infer<typeof insertReviewCommentSchema>;
export type ReviewComment = typeof reviewComments.$inferSelect;

export const aiFeedbackRules = pgTable("ai_feedback_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  rule: text("rule").notNull(),
  ruleType: text("rule_type").default("style"),
  sourceType: text("source_type"),
  sourceId: varchar("source_id"),
  category: text("category"),
  weight: integer("weight").default(5),
  timesApplied: integer("times_applied").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAiFeedbackRuleSchema = createInsertSchema(aiFeedbackRules).omit({
  id: true,
  createdAt: true,
});

export type InsertAiFeedbackRule = z.infer<typeof insertAiFeedbackRuleSchema>;
export type AiFeedbackRule = typeof aiFeedbackRules.$inferSelect;

export const magicLinks = pgTable("magic_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  token: text("token").notNull().unique(),
  userId: varchar("user_id").references(() => users.id),
  articleId: varchar("article_id").references(() => articles.id).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("magic_links_token_idx").on(table.token),
  index("magic_links_article_idx").on(table.articleId),
]);

export type MagicLink = typeof magicLinks.$inferSelect;

export const contentCosts = pgTable("content_costs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").references(() => articles.id).notNull(),
  costType: text("cost_type").notNull(),
  amountTokens: integer("amount_tokens"),
  amountNok: integer("amount_nok"), // Kostnad i kroner (NOK, heltall — til tross for kolonnenavnet)
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("content_costs_article_idx").on(table.articleId),
]);

export const insertContentCostSchema = createInsertSchema(contentCosts).omit({
  id: true,
  createdAt: true,
});

export type InsertContentCost = z.infer<typeof insertContentCostSchema>;
export type ContentCost = typeof contentCosts.$inferSelect;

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

export const adCampaigns = pgTable("ad_campaigns", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  objective: text("objective").notNull().default("conversions"),
  status: text("status").notNull().default("draft"),
  platform: text("platform").default("custom"),
  targetAudience: jsonb("target_audience"),
  budget: integer("budget"), // Budsjett i kroner (NOK, heltall)
  budgetType: text("budget_type").default("daily"),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  notes: text("notes"),
  totalSpend: integer("total_spend").default(0), // Forbruk i kroner
  totalConversions: integer("total_conversions").default(0),
  totalRevenue: integer("total_revenue").default(0), // Inntekt i kroner
  goalType: text("goal_type").default("conversions"), // klikk/konverteringer/omsetning/cpa
  goalValue: integer("goal_value"), // Målverdi (antall eller kr)
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  shareToken: varchar("share_token").unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertAdCampaignSchema = createInsertSchema(adCampaigns).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertAdCampaign = z.infer<typeof insertAdCampaignSchema>;
export type AdCampaign = typeof adCampaigns.$inferSelect;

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
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("ad_creatives_campaign_idx").on(table.campaignId),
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
  spend: integer("spend").default(0), // Forbruk i kroner
  conversions: integer("conversions").default(0),
  revenue: integer("revenue").default(0), // Inntekt i kroner
  cpa: integer("cpa").default(0), // Kostnad per konvertering i kroner
  roas: text("roas").default("0"),
  ctr: text("ctr").default("0"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("ad_variants_creative_idx").on(table.creativeId),
  index("ad_variants_campaign_idx").on(table.campaignId),
  index("ad_variants_utm_idx").on(table.utmContent),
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

export const dropoutProfiles = pgTable("dropout_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  visitorId: text("visitor_id").notNull(),
  sessionId: text("session_id"),
  pagesVisited: text("pages_visited").array().default(sql`'{}'::text[]`),
  pagesMissing: text("pages_missing").array().default(sql`'{}'::text[]`),
  totalTimeMs: integer("total_time_ms").default(0),
  maxScrollDepth: integer("max_scroll_depth").default(0),
  ctaClicks: text("cta_clicks").array().default(sql`'{}'::text[]`),
  exitPage: text("exit_page"),
  exitIntentCount: integer("exit_intent_count").default(0),
  searchTerm: text("search_term"),
  deviceType: text("device_type"),
  contentCategoriesViewed: text("content_categories_viewed").array().default(sql`'{}'::text[]`),
  funnelStageReached: text("funnel_stage_reached"),
  hypothesisCategory: text("hypothesis_category"),
  hypothesisConfidence: real("hypothesis_confidence").default(0),
  hypothesisReasoning: text("hypothesis_reasoning"),
  recommendedTreatment: text("recommended_treatment"),
  treatmentDelivered: text("treatment_delivered"),
  treatmentPlatform: text("treatment_platform"),
  returned: boolean("returned").default(false),
  returnedAt: timestamp("returned_at"),
  returnedVia: text("returned_via"),
  converted: boolean("converted").default(false),
  convertedAt: timestamp("converted_at"),
  convertedOrderId: text("converted_order_id"),
  hypothesisConfirmed: boolean("hypothesis_confirmed"),
  visitorCluster: integer("visitor_cluster"),
  conversionProbability: real("conversion_probability"),
  analyzedAt: timestamp("analyzed_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("dropout_profiles_visitor_idx").on(table.visitorId),
  index("dropout_profiles_session_idx").on(table.sessionId),
  index("dropout_profiles_hypothesis_idx").on(table.hypothesisCategory),
  index("dropout_profiles_converted_idx").on(table.converted),
  index("dropout_profiles_cluster_idx").on(table.visitorCluster),
]);

export const insertDropoutProfileSchema = createInsertSchema(dropoutProfiles).omit({
  id: true,
  analyzedAt: true,
  createdAt: true,
});

export type InsertDropoutProfile = z.infer<typeof insertDropoutProfileSchema>;
export type DropoutProfile = typeof dropoutProfiles.$inferSelect;

export const hypothesisPerformance = pgTable("hypothesis_performance", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  hypothesisCategory: text("hypothesis_category").notNull(),
  triggerPattern: jsonb("trigger_pattern"),
  clusterId: integer("cluster_id"),
  totalHypotheses: integer("total_hypotheses").default(0),
  treatmentsDelivered: integer("treatments_delivered").default(0),
  returned: integer("returned").default(0),
  converted: integer("converted").default(0),
  confirmed: integer("confirmed").default(0),
  returnRate: real("return_rate").default(0),
  conversionRate: real("conversion_rate").default(0),
  confirmationRate: real("confirmation_rate").default(0),
  avgTimeToReturnHours: real("avg_time_to_return_hours"),
  bestTreatment: text("best_treatment"),
  bestPlatform: text("best_platform"),
  byDevice: jsonb("by_device"),
  byChannel: jsonb("by_channel"),
  lastComputedAt: timestamp("last_computed_at").defaultNow(),
}, (table) => [
  index("hypothesis_perf_category_idx").on(table.hypothesisCategory),
  index("hypothesis_perf_cluster_idx").on(table.clusterId),
]);

export const insertHypothesisPerformanceSchema = createInsertSchema(hypothesisPerformance).omit({
  id: true,
  lastComputedAt: true,
});
export type InsertHypothesisPerformance = z.infer<typeof insertHypothesisPerformanceSchema>;
export type HypothesisPerformance = typeof hypothesisPerformance.$inferSelect;

export const visitorClusters = pgTable("visitor_clusters", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  clusterId: integer("cluster_id").notNull(),
  clusterName: text("cluster_name").notNull(),
  centroid: jsonb("centroid"),
  size: integer("size").default(0),
  conversionRate: real("conversion_rate").default(0),
  avgConversionProbability: real("avg_conversion_probability").default(0),
  dominantHypothesis: text("dominant_hypothesis"),
  bestTreatment: text("best_treatment"),
  bestPlatform: text("best_platform"),
  description: text("description"),
  computedAt: timestamp("computed_at").defaultNow().notNull(),
}, (table) => [
  index("visitor_clusters_cluster_id_idx").on(table.clusterId),
]);

export const insertVisitorClusterSchema = createInsertSchema(visitorClusters).omit({
  id: true,
  computedAt: true,
});
export type InsertVisitorCluster = z.infer<typeof insertVisitorClusterSchema>;
export type VisitorCluster = typeof visitorClusters.$inferSelect;

export const mlModelVersions = pgTable("ml_model_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  modelType: text("model_type").notNull(),
  version: integer("version").notNull(),
  accuracy: real("accuracy"),
  samplesTrained: integer("samples_trained").default(0),
  featureImportance: jsonb("feature_importance"),
  trainedAt: timestamp("trained_at").defaultNow().notNull(),
  active: boolean("active").default(true).notNull(),
}, (table) => [
  index("ml_model_versions_type_idx").on(table.modelType),
  index("ml_model_versions_active_idx").on(table.active),
]);

export const insertMlModelVersionSchema = createInsertSchema(mlModelVersions).omit({
  id: true,
  trainedAt: true,
});
export type InsertMlModelVersion = z.infer<typeof insertMlModelVersionSchema>;
export type MlModelVersion = typeof mlModelVersions.$inferSelect;

export const exitIntentChats = pgTable("exit_intent_chats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  visitorId: text("visitor_id").notNull(),
  sessionId: text("session_id"),
  messages: jsonb("messages").default(sql`'[]'::jsonb`),
  messagesCount: integer("messages_count").default(0),
  userContext: jsonb("user_context"),
  outcome: text("outcome").default("closed"),
  converted: boolean("converted").default(false),
  convertedOrderId: text("converted_order_id"),
  dropoutCategory: text("dropout_category"),
  openedAt: timestamp("opened_at").defaultNow().notNull(),
  closedAt: timestamp("closed_at"),
}, (table) => [
  index("exit_intent_chats_visitor_idx").on(table.visitorId),
  index("exit_intent_chats_outcome_idx").on(table.outcome),
]);

export const insertExitIntentChatSchema = createInsertSchema(exitIntentChats).omit({
  id: true,
  openedAt: true,
});
export type InsertExitIntentChat = z.infer<typeof insertExitIntentChatSchema>;
export type ExitIntentChat = typeof exitIntentChats.$inferSelect;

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
  createdBy: text("created_by").default("human"),
  aiProposalId: varchar("ai_proposal_id"),
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("mkt_experiments_status_idx").on(table.status),
  index("mkt_experiments_product_idx").on(table.productSlug),
]);

export const insertMarketingExperimentSchema = createInsertSchema(marketingExperiments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  approvedAt: true,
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

export const contentTuningLog = pgTable("content_tuning_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phase: text("phase").notNull(),
  adjustmentType: text("adjustment_type").notNull(),
  field: text("field").notNull(),
  oldValue: text("old_value"),
  newValue: text("new_value"),
  reason: text("reason"),
  confidence: real("confidence"),
  dataPoints: integer("data_points").default(0),
  appliedAt: timestamp("applied_at").defaultNow().notNull(),
});

export const insertContentTuningLogSchema = createInsertSchema(contentTuningLog).omit({
  id: true,
  appliedAt: true,
});
export type InsertContentTuningLog = z.infer<typeof insertContentTuningLogSchema>;
export type ContentTuningLog = typeof contentTuningLog.$inferSelect;

export const dashboardGoals = pgTable("dashboard_goals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  metric: text("metric").notNull(),
  targetValue: real("target_value").notNull(),
  currentValue: real("current_value").default(0),
  period: text("period").notNull().default("monthly"),
  active: boolean("active").default(true),
  deadline: timestamp("deadline"),
  description: text("description"),
  category: text("category").default("custom"),
  aiSuggested: boolean("ai_suggested").default(false),
  aiAnalysis: text("ai_analysis"),
  aiAnalysisDate: timestamp("ai_analysis_date"),
  milestones: jsonb("milestones").$type<Array<{ value: number; label: string; reached: boolean }>>(),
  tactics: jsonb("tactics").$type<Array<{ title: string; description: string; status: string; priority: string }>>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertDashboardGoalSchema = createInsertSchema(dashboardGoals).omit({
  id: true,
  currentValue: true,
  aiAnalysis: true,
  aiAnalysisDate: true,
  createdAt: true,
});
export type InsertDashboardGoal = z.infer<typeof insertDashboardGoalSchema>;
export type DashboardGoal = typeof dashboardGoals.$inferSelect;

export const systemEvents = pgTable("system_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  title: text("title").notNull(),
  detail: text("detail"),
  severity: text("severity").default("info"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("system_events_created_at_idx").on(table.createdAt),
]);

export const insertSystemEventSchema = createInsertSchema(systemEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertSystemEvent = z.infer<typeof insertSystemEventSchema>;

export const aiConversations = pgTable("ai_conversations", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  sessionId: text("session_id").notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  toolCalls: jsonb("tool_calls"),
  toolResults: jsonb("tool_results"),
  activeTab: text("active_tab"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAiConversationSchema = createInsertSchema(aiConversations).omit({
  createdAt: true,
});
export type InsertAiConversation = z.infer<typeof insertAiConversationSchema>;
export type AiConversation = typeof aiConversations.$inferSelect;

export const aiReminders = pgTable("ai_reminders", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  dueAt: timestamp("due_at").notNull(),
  status: text("status").notNull().default("pending"),
  actionType: text("action_type"),
  actionPayload: jsonb("action_payload"),
  createdBy: text("created_by").notNull().default("ai"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});

export const insertAiReminderSchema = createInsertSchema(aiReminders).omit({
  createdAt: true,
  completedAt: true,
});
export type InsertAiReminder = z.infer<typeof insertAiReminderSchema>;
export type AiReminder = typeof aiReminders.$inferSelect;

export const customerHistory = pgTable("customer_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phone: text("phone").notNull().unique(),
  email: text("email"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  totalWooOrders: integer("total_woo_orders").default(0),
  completedOrders: integer("completed_orders").default(0),
  cancelledOrders: integer("cancelled_orders").default(0),
  refundedOrders: integer("refunded_orders").default(0),
  failedOrders: integer("failed_orders").default(0),
  totalSpent: integer("total_spent").default(0),
  cancellationRate: integer("cancellation_rate").default(0),
  firstOrderDate: timestamp("first_order_date"),
  lastOrderDate: timestamp("last_order_date"),
  subscriptionStatus: text("subscription_status"),
  subscriptionCancelCount: integer("subscription_cancel_count").default(0),
  subscriptionRestartCount: integer("subscription_restart_count").default(0),
  shortestSubscriptionDays: integer("shortest_subscription_days"),
  riskLevel: text("risk_level").default("low"),
  riskScore: integer("risk_score").default(0),
  riskFlags: text("risk_flags"),
  lastSyncedAt: timestamp("last_synced_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("customer_history_phone_idx").on(table.phone),
  index("customer_history_risk_idx").on(table.riskLevel),
  index("customer_history_risk_score_idx").on(table.riskScore),
]);

export type CustomerHistory = typeof customerHistory.$inferSelect;

export const imagePromptFeedback = pgTable("image_prompt_feedback", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").notNull(),
  sectionContext: text("section_context"),
  originalQuery: text("original_query"),
  suggestedPrompt: text("suggested_prompt").notNull(),
  reasoning: text("reasoning").notNull(),
  userFeedback: text("user_feedback"),
  correctedPrompt: text("corrected_prompt"),
  wasApproved: boolean("was_approved").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type ImagePromptFeedback = typeof imagePromptFeedback.$inferSelect;

export const siteSettings = pgTable("site_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(),
  value: text("value"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertSiteSettingSchema = createInsertSchema(siteSettings).omit({
  id: true,
  updatedAt: true,
});

export type InsertSiteSetting = z.infer<typeof insertSiteSettingSchema>;
export type SiteSetting = typeof siteSettings.$inferSelect;

export const aiContextSnapshots = pgTable("ai_context_snapshots", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  snapshotType: text("snapshot_type").notNull(),
  data: jsonb("data").notNull().default({}),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type SystemEvent = typeof systemEvents.$inferSelect;

export const auditLogs = pgTable("audit_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  adminUser: text("admin_user").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  details: jsonb("details"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("audit_logs_created_at_idx").on(table.createdAt),
  index("audit_logs_action_idx").on(table.action),
  index("audit_logs_entity_type_idx").on(table.entityType),
  index("audit_logs_admin_user_idx").on(table.adminUser),
]);

export const insertAuditLogSchema = createInsertSchema(auditLogs).omit({
  id: true,
  createdAt: true,
});
export type InsertAuditLog = z.infer<typeof insertAuditLogSchema>;
export type AuditLog = typeof auditLogs.$inferSelect;

export const aiCitationChecks = pgTable("ai_citation_checks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  keyword: text("keyword").notNull(),
  platform: text("platform").notNull(),
  cited: boolean("cited").default(false).notNull(),
  citationSnippet: text("citation_snippet"),
  competitorsCited: jsonb("competitors_cited"),
  shareOfVoice: integer("share_of_voice").default(0),
  checkedAt: timestamp("checked_at").defaultNow().notNull(),
}, (table) => [
  index("ai_citation_keyword_idx").on(table.keyword),
  index("ai_citation_checked_idx").on(table.checkedAt),
]);

export const insertAiCitationCheckSchema = createInsertSchema(aiCitationChecks).omit({
  id: true,
  checkedAt: true,
});
export type InsertAiCitationCheck = z.infer<typeof insertAiCitationCheckSchema>;
export type AiCitationCheck = typeof aiCitationChecks.$inferSelect;

export const cannibalizationReports = pgTable("cannibalization_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  keyword: text("keyword").notNull(),
  organicPosition: integer("organic_position"),
  organicClicks: integer("organic_clicks").default(0),
  organicImpressions: integer("organic_impressions").default(0),
  paidClicks: integer("paid_clicks").default(0),
  paidSpend: integer("paid_spend").default(0),
  paidCpa: integer("paid_cpa").default(0),
  articleId: varchar("article_id"),
  recommendation: text("recommendation"),
  potentialSavings: integer("potential_savings").default(0),
  status: text("status").default("open").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("cannibalization_keyword_idx").on(table.keyword),
  index("cannibalization_created_idx").on(table.createdAt),
]);

export const insertCannibalizationReportSchema = createInsertSchema(cannibalizationReports).omit({
  id: true,
  createdAt: true,
});
export type InsertCannibalizationReport = z.infer<typeof insertCannibalizationReportSchema>;
export type CannibalizationReport = typeof cannibalizationReports.$inferSelect;

export const IMAGE_MOTIF_CATEGORIES = [
  "strand_kyst",
  "basseng_spa",
  "aktiv_utendors",
  "mat_ingredienser",
  "livsstil_venner",
  "morgenrutine_bad",
  "natur_solnedgang",
  "tanning_sol",
] as const;

export type ImageMotifCategory = typeof IMAGE_MOTIF_CATEGORIES[number];

export const IMAGE_COMPOSITIONS = [
  "narbilde",
  "vidvinkel",
  "ovenfra",
  "detalj_makro",
  "portrett_miljo",
] as const;

export type ImageComposition = typeof IMAGE_COMPOSITIONS[number];

export const IMAGE_LIGHTINGS = [
  "gyllen_morgen",
  "hard_middag",
  "myk_oversky",
  "solnedgang_gyllen",
  "blatime",
] as const;

export type ImageLighting = typeof IMAGE_LIGHTINGS[number];

export const IMAGE_COLOR_TONES = [
  "varm_gyllen",
  "kjolig_blagronn",
  "jordfarger",
  "pastellmyk",
  "kontrast_frisk",
] as const;

export type ImageColorTone = typeof IMAGE_COLOR_TONES[number];

export const imageLog = pgTable("image_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").notNull(),
  motifCategory: text("motif_category").notNull(),
  prompt: text("prompt").notNull(),
  method: text("method").notNull(),
  imageUrl: text("image_url"),
  aiDescription: text("ai_description"),
  imageType: text("image_type").default("contextual"),
  composition: text("composition"),
  lighting: text("lighting"),
  colorTone: text("color_tone"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("image_log_article_idx").on(table.articleId),
  index("image_log_category_idx").on(table.motifCategory),
  index("image_log_created_idx").on(table.createdAt),
]);

export const insertImageLogSchema = createInsertSchema(imageLog).omit({
  id: true,
  createdAt: true,
});
export type InsertImageLog = z.infer<typeof insertImageLogSchema>;
export type ImageLog = typeof imageLog.$inferSelect;

export const trackedKeywords = pgTable("tracked_keywords", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  keyword: text("keyword").notNull(),
  country: text("country").default("NOR"),
  source: text("source").default("manual"),
  articleId: varchar("article_id"),
  isActive: boolean("is_active").default(true),
  position: integer("position"),
  previousPosition: integer("previous_position"),
  clicks: integer("clicks").default(0),
  impressions: integer("impressions").default(0),
  ctr: real("ctr"),
  lastCheckedAt: timestamp("last_checked_at"),
  positionHistory: jsonb("position_history"),
  serpSnapshot: jsonb("serp_snapshot"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("tracked_keywords_keyword_idx").on(table.keyword),
  index("tracked_keywords_article_idx").on(table.articleId),
  index("tracked_keywords_active_idx").on(table.isActive),
]);

export const insertTrackedKeywordSchema = createInsertSchema(trackedKeywords).omit({
  id: true,
  createdAt: true,
  lastCheckedAt: true,
});
export type InsertTrackedKeyword = z.infer<typeof insertTrackedKeywordSchema>;
export type TrackedKeyword = typeof trackedKeywords.$inferSelect;

// Orb AI Memory — persistent preferences, patterns, brand knowledge
export const orbMemory = pgTable("orb_memory", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
  category: text("category").notNull().default("general"),
  confidence: real("confidence").default(1.0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("orb_memory_key_unique_idx").on(table.key),
  index("orb_memory_category_idx").on(table.category),
]);

export const insertOrbMemorySchema = createInsertSchema(orbMemory).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertOrbMemory = z.infer<typeof insertOrbMemorySchema>;
export type OrbMemory = typeof orbMemory.$inferSelect;

// Orb AI Conversations — persistent cross-session chat history
export const orbConversations = pgTable("orb_conversations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: text("session_id").notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  toolCalls: jsonb("tool_calls"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("orb_conversations_session_idx").on(table.sessionId),
  index("orb_conversations_created_idx").on(table.createdAt),
]);

export const insertOrbConversationSchema = createInsertSchema(orbConversations).omit({
  id: true,
  createdAt: true,
});
export type InsertOrbConversation = z.infer<typeof insertOrbConversationSchema>;
export type OrbConversation = typeof orbConversations.$inferSelect;

// Orb AI Notifications — proactive alerts waiting to be delivered
export const orbNotifications = pgTable("orb_notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  severity: text("severity").notNull().default("info"),
  read: boolean("read").notNull().default(false),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("orb_notifications_read_idx").on(table.read),
  index("orb_notifications_created_idx").on(table.createdAt),
]);

export const insertOrbNotificationSchema = createInsertSchema(orbNotifications).omit({
  id: true,
  createdAt: true,
});
export type InsertOrbNotification = z.infer<typeof insertOrbNotificationSchema>;
export type OrbNotification = typeof orbNotifications.$inferSelect;

// Impression Events: raw pixel tracking data per variant
export const impressionEvents = pgTable("impression_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  variantId: varchar("variant_id").notNull(),
  campaignId: varchar("campaign_id").notNull(),
  utmId: text("utm_id"),
  utmContent: text("utm_content"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  referer: text("referer"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("impression_events_variant_idx").on(table.variantId),
  index("impression_events_campaign_idx").on(table.campaignId),
  index("impression_events_created_idx").on(table.createdAt),
]);

export const insertImpressionEventSchema = createInsertSchema(impressionEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertImpressionEvent = z.infer<typeof insertImpressionEventSchema>;
export type ImpressionEvent = typeof impressionEvents.$inferSelect;

export const PORTAL_MODULES = ["kampanjer", "artikler", "salg", "svindel", "varsler"] as const;
export type PortalModule = typeof PORTAL_MODULES[number];

export const portalUsers = pgTable("portal_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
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

export const partners = pgTable("partners", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  utmSources: text("utm_sources").array().default(sql`'{}'::text[]`).notNull(),
  campaignIds: text("campaign_ids").array().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("partners_email_idx").on(table.email),
  index("partners_active_idx").on(table.isActive),
]);

export const insertPartnerSchema = createInsertSchema(partners).omit({
  id: true,
  createdAt: true,
});
export type InsertPartner = z.infer<typeof insertPartnerSchema>;
export type Partner = typeof partners.$inferSelect;

export const adminNotifications = pgTable("admin_notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  link: text("link"),
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("admin_notif_read_idx").on(table.isRead),
  index("admin_notif_created_idx").on(table.createdAt),
  index("admin_notif_type_idx").on(table.type),
]);

export const insertAdminNotificationSchema = createInsertSchema(adminNotifications).omit({
  id: true,
  createdAt: true,
});
export type InsertAdminNotification = z.infer<typeof insertAdminNotificationSchema>;
export type AdminNotification = typeof adminNotifications.$inferSelect;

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
