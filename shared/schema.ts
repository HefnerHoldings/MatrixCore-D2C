import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index } from "drizzle-orm/pg-core";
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
  referrer: text("referrer"),
  landingPage: text("landing_page"),
  device: text("device"),
  browser: text("browser"),
  country: text("country"),
  firstSeen: timestamp("first_seen").defaultNow().notNull(),
  lastSeen: timestamp("last_seen").defaultNow().notNull(),
});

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
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("page_views_session_idx").on(table.sessionId),
  index("page_views_created_at_idx").on(table.createdAt),
  index("page_views_url_idx").on(table.url),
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
  value: integer("value"),
  currency: text("currency").default("NOK"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  landingPage: text("landing_page"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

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
  orderValue: integer("order_value"),
  currency: text("currency").default("NOK"),
  status: text("status").default("pending"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  utmTerm: text("utm_term"),
  utmContent: text("utm_content"),
  referrer: text("referrer"),
  landingPage: text("landing_page"),
  sessionId: varchar("session_id"),
  visitorId: text("visitor_id"),
  gclid: text("gclid"),
  fbclid: text("fbclid"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("orders_created_at_idx").on(table.createdAt),
  index("orders_status_idx").on(table.status),
  index("orders_utm_source_idx").on(table.utmSource),
]);

export const insertOrderSchema = createInsertSchema(orders).omit({
  id: true,
  createdAt: true,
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
  checkedAt: timestamp("checked_at").defaultNow().notNull(),
});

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
});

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
  solbrunGlod: integer("solbrun_glod"), // Natural tan glow result
  hudkvalitet: integer("hudkvalitet"), // Skin quality improvement
  har: integer("har"), // Hair health/shine
  negler: integer("negler"), // Nail strength
  generellEffekt: integer("generell_effekt"), // Overall effectiveness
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

// ============ DATABASE INDEXES ============
// These SQL commands should be run to improve query performance:
// CREATE INDEX idx_articles_status ON articles(status);
// CREATE INDEX idx_articles_slug ON articles(slug);
// CREATE INDEX idx_articles_category ON articles(category_id);
// CREATE INDEX idx_articles_published ON articles(published_at);
// CREATE INDEX idx_categories_slug ON categories(slug);
// CREATE INDEX idx_categories_parent ON categories(parent_id);
// CREATE INDEX idx_page_views_session ON page_views(session_id);
// CREATE INDEX idx_page_views_created ON page_views(created_at);
// CREATE INDEX idx_orders_status ON orders(status);
// CREATE INDEX idx_orders_created ON orders(created_at);
// CREATE INDEX idx_product_reviews_status ON product_reviews(status);
// CREATE INDEX idx_video_reviews_status ON video_reviews(status);
