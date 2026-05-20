import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, real } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  role: text("role").notNull().default("admin"),
  displayName: text("display_name"),
  // Task #2926 — Per-bruker avatar-URL som vises i kunde-vendt chat-widget
  // (storefront ChatBubble) når agenten har overtatt samtalen. NULL = vis
  // generisk ikon. Lagres som ekstern URL (CDN/objects-path); selve
  // opplastingen håndteres separat. Vi eksponerer aldri e-post eller intern
  // user-id i widget-svaret — kun displayName + avatarUrl.
  avatarUrl: text("avatar_url"),
  // Task #2935 — Stilling/tittel og team/avdeling for admin-brukeren. Vises i
  // den kunde-vendte chat-popoveren (ChatBubble) under agentens navn, og kan
  // settes av brukeren selv i `/innstillinger`. Begge er valgfrie — popoveren
  // faller pent tilbake til generisk "Kundestøtte" hvis ingen er satt.
  title: text("title"),
  team: text("team"),
  active: boolean("active").notNull().default(true),
  // Multi-front: knytter en admin-bruker til én front. NULL = global tilgang
  // (typisk superadmin). Brukes til å hindre kryss-front-tilgang på
  // faktura-, betalings- og ordre-endepunkter.
  frontId: varchar("front_id"),
  // Task #1668 — Per-admin foretrukket UI-språk for admin-grensesnittet
  // (storefront og kundeportal har egne språkpipelines og påvirkes ikke).
  // ISO 639-1: "nb" (norsk bokmål, default) eller "en" (engelsk).
  preferredLocale: varchar("preferred_locale", { length: 8 }),
  // Task #1672 — Per-admin foretrukket tidssone for visning av tidsstempler
  // i admin-UIet (IANA-navn, f.eks. "Europe/Oslo"). NULL = bruker default
  // (Europe/Oslo). Påvirker kun admin; storefront/kundeportal er upåvirket.
  preferredTimezone: varchar("preferred_timezone", { length: 64 }),
  // Task #1672 — Per-admin foretrukket datoformat. Tillatte verdier:
  //   "dd.MM.yyyy" (norsk, default)
  //   "yyyy-MM-dd" (ISO)
  //   "MM/dd/yyyy" (US)
  //   "dd/MM/yyyy" (EU)
  preferredDateFormat: varchar("preferred_date_format", { length: 32 }),
  // Task #2389 — Per-admin lagret tidsrom for dashboard og rapporter
  // (lønnsomhets-rapport, ROI-eksport). Tall i dager (7/30/90/365).
  dashboardPeriodDays: integer("dashboard_period_days"),
  // Task #2286 — Per-bruker ekstra permission-flagg utover rolle. Brukes
  // foreløpig av aktivitets-/audit-feeden ("audit:read") for å gi vanlige
  // admins tilgang til loggen uten at PII (e-post, full IP, kunde-ID,
  // payload-felter) lekkes. Superadmin har implisitt alle flagg.
  extraPermissions: text("extra_permissions").array().notNull().default(sql`ARRAY[]::text[]`),
  // Task #2695 — TOTP-hemmelighet for 2FA-steg-opp etter SSO-pålogging.
  // Lagres som base32. NULL = brukeren har ikke enrolled enda. Settes
  // første gang en force2fa-konfigurert SSO-bruker fullfører enrolment
  // på /admin/innlogging/2fa. `totpEnabledAt` settes ved første
  // vellykket verifisering så vi kan skille "generert men ikke
  // aktivert" fra "aktivert".
  totpSecret: text("totp_secret"),
  totpEnabledAt: timestamp("totp_enabled_at"),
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
  pillarArticleId: varchar("pillar_article_id"),
  clusterRole: text("cluster_role").default("standalone"),
  // Task #637 — novelty + smart widget recommender
  noveltyReport: jsonb("novelty_report"),
  widgetSuggestions: jsonb("widget_suggestions"),
  // Task #740 — Cross-front bulk-publishing.
  // `frontId` knytter en artikkel til en spesifikk front. NULL = global
  // (legacy / felles innhold). FK settes opp i migrasjonen for å unngå
  // sirkulær import mellom core.ts og fronts.ts.
  frontId: varchar("front_id"),
  // `sourceArticleId` peker tilbake til original-artikkelen når dette er
  // en kopi publisert til en annen front via «Publiser til flere fronter».
  // NULL = original / standalone artikkel. Self-FK med ON DELETE SET NULL
  // slik at sletting av kilden ikke etterlater dangling FK-er; kopiene
  // lever videre uavhengig.
  sourceArticleId: varchar("source_article_id"),
  // Task #1086 — Auto-re-push når kilden oppdateres.
  // Når satt til true på en kopi-rad (en rad med sourceArticleId IS NOT NULL),
  // vil PUT på kilde-artikkelen automatisk re-pushe innholds-feltene til
  // denne kopien. Per-front overrides (title/slug/featuredImageUrl) bevares.
  // Default false — opt-in per kopi via Cross-front sync-panelet.
  autoRepush: boolean("auto_repush").default(false).notNull(),
  // Task #2442 — Membership MVP-1: gating av Article Hub-artikler.
  // FK til `membership_tiers.id` (ikke deklarert her for å unngå
  // sirkulær import — håndheves via tenant-filter i gating-helper).
  // NULL = åpent for alle. Smooth-paywall: vis `paywallVisiblePct` av
  // `content` for ikke-medlemmer (0 = full lås, 100 = ingen lås).
  requiredMembershipTierId: varchar("required_membership_tier_id"),
  paywallVisiblePct: integer("paywall_visible_pct").default(0).notNull(),
  // Task #1231 — Sporer når kopien sist ble pushet (manuelt eller automatisk)
  // fra kilden. Sammenlignes med `updatedAt` for å avgjøre om kopien er
  // lokalt redigert siden forrige push. Settes til now() ved opprettelse
  // av kopien og oppdateres ved hver vellykket push (manuell eller auto).
  // NULL behandles konservativt som "ukjent baseline" → auto-repush hopper
  // over (skal i praksis ikke oppstå etter migrasjon 0028 som backfiller
  // eksisterende kopier til created_at). Hvis updatedAt > denne, har en
  // partner-redaktør gjort lokale endringer; auto-repush hopper da over og
  // logger en `cross_front_repush_auto_skipped`-audit-rad.
  // Task #1230 — Samme kolonne brukes av CrossFrontSyncIndicator for å vise
  // "Sist auto-synket: ..." per kopi og trigge toast når en lagring har
  // forplantet seg til kopiene.
  lastAutoRepushedAt: timestamp("last_auto_repushed_at"),
  // Task #1492 — Pause auto-sync midlertidig på kilden.
  // Settes på en kilde-rad (sourceArticleId IS NULL) når editor jobber med
  // en større omskrivning og ikke vil at hver mellomlagring skal forplante
  // seg til alle kopier. Mens true hopper `autoRepushArticle` over alle
  // pushes for denne kilden uavhengig av per-kopi `autoRepush`-flagg.
  // Default false — opt-in via knapp i CrossFrontSyncIndicator.
  autoRepushPaused: boolean("auto_repush_paused").default(false).notNull(),
  // Task #34 — Per-artikkel-overstyring av Bilde-AI 2.0.
  // NULL = følg global pipeline-innstilling (default). true/false = tving
  // motoren på/av kun for denne artikkelen, uavhengig av global bryter.
  // `useVisualEngineV2VariantsOverride` gjelder kun når override = true;
  // NULL = bruk globalt antall varianter.
  useVisualEngineV2Override: boolean("use_visual_engine_v2_override"),
  visualEngineV2VariantsOverride: integer("visual_engine_v2_variants_override"),
}, (table) => [
  index("articles_status_idx").on(table.status),
  index("articles_category_idx").on(table.categoryId),
  index("articles_published_at_idx").on(table.publishedAt),
  index("articles_pillar_idx").on(table.pillarArticleId),
  index("articles_cluster_role_idx").on(table.clusterRole),
  index("articles_front_idx").on(table.frontId),
  index("articles_source_article_idx").on(table.sourceArticleId),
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

export type ArticleSummary = Pick<Article,
  | "id" | "title" | "slug" | "status" | "excerpt"
  | "publishedAt" | "views" | "categoryId" | "featuredImageUrl" | "featuredImageAlt"
  | "authorId" | "createdAt" | "updatedAt" | "keywords" | "metaTitle" | "metaDescription"
  | "imageStatus" | "deletedAt" | "scheduledAt" | "unpublishAt"
  | "seoScore" | "readabilityScore" | "aiQualityScore"
  | "sourceArticleId"
>;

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

export const sessions = pgTable("sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #300 — multi-tenant. Defaultes til 'matrixcore' for alle eksisterende
  // sesjoner; settes per tenant ved nye innskudd fra Invoyo / andre eiendommer.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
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
  // Task #333 — admin-trafikk telles, men flagges slik at rapporter kan
  // filtrere bort intern trafikk via WHERE sessions.is_admin = false.
  isAdmin: boolean("is_admin").notNull().default(false),
  firstSeen: timestamp("first_seen").defaultNow().notNull(),
  lastSeen: timestamp("last_seen").defaultNow().notNull(),
}, (table) => [
  index("sessions_visitor_idx").on(table.visitorId),
  index("sessions_traffic_type_idx").on(table.trafficType),
  index("sessions_tenant_idx").on(table.tenantId),
  index("sessions_is_admin_idx").on(table.isAdmin),
]);

export const insertSessionSchema = createInsertSchema(sessions).omit({
  id: true,
  firstSeen: true,
  lastSeen: true,
});

export type InsertSession = z.infer<typeof insertSessionSchema>;
export type Session = typeof sessions.$inferSelect;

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
}, (table) => [
  index("conversions_created_at_idx").on(table.createdAt),
]);

export const insertConversionSchema = createInsertSchema(conversions).omit({
  id: true,
  createdAt: true,
});

export type InsertConversion = z.infer<typeof insertConversionSchema>;
export type Conversion = typeof conversions.$inferSelect;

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

export const funnelEvents = pgTable("funnel_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id"),
  visitorId: text("visitor_id").notNull(),
  step: text("step").notNull(),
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

export const aiRecommendations = pgTable("ai_recommendations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  section: text("section").notNull(),
  type: text("type").notNull(),
  priority: text("priority").default("medium"),
  title: text("title").notNull(),
  description: text("description").notNull(),
  actionType: text("action_type"),
  actionData: text("action_data"),
  status: text("status").default("pending"),
  impact: text("impact"),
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
  issues: text("issues"),
  suggestions: text("suggestions"),
  analyzedAt: timestamp("analyzed_at").defaultNow().notNull(),
});

export const insertArticleSeoAnalysisSchema = createInsertSchema(articleSeoAnalysis).omit({
  id: true,
  analyzedAt: true,
});

export type InsertArticleSeoAnalysis = z.infer<typeof insertArticleSeoAnalysisSchema>;
export type ArticleSeoAnalysis = typeof articleSeoAnalysis.$inferSelect;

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
