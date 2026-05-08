import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, real, foreignKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { articles, categories, users, keywordSuggestions } from "./core";

export const topicClusters = pgTable("topic_clusters", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  primaryKeyword: text("primary_keyword").notNull(),
  description: text("description"),
  pillarArticleId: varchar("pillar_article_id").references(() => articles.id, { onDelete: "set null" }),
  ownerId: varchar("owner_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("topic_clusters_pillar_idx").on(table.pillarArticleId),
]);

export const insertTopicClusterSchema = createInsertSchema(topicClusters).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertTopicCluster = z.infer<typeof insertTopicClusterSchema>;
export type TopicCluster = typeof topicClusters.$inferSelect;

export const mediaAssets = pgTable("media_assets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  filename: text("filename").notNull(),
  originalName: text("original_name"),
  mimeType: text("mime_type"),
  size: integer("size"),
  objectPath: text("object_path").notNull(),
  url: text("url"),
  altText: text("alt_text"),
  title: text("title"),
  description: text("description"),
  width: integer("width"),
  height: integer("height"),
  duration: integer("duration"),
  thumbnailPath: text("thumbnail_path"),
  tags: text("tags"),
  aiGenerated: boolean("ai_generated").default(false),
  focalPointX: integer("focal_point_x").default(50),
  focalPointY: integer("focal_point_y").default(50),
  cropData: text("crop_data"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const mediaRenditions = pgTable("media_renditions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mediaAssetId: varchar("media_asset_id").references(() => mediaAssets.id, { onDelete: "cascade" }).notNull(),
  name: text("name").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  size: integer("size"),
  objectPath: text("object_path").notNull(),
  url: text("url"),
  format: text("format"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const mediaUsage = pgTable("media_usage", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mediaAssetId: varchar("media_asset_id").references(() => mediaAssets.id, { onDelete: "cascade" }).notNull(),
  usageType: text("usage_type").notNull(),
  entityId: varchar("entity_id").notNull(),
  entityType: text("entity_type").notNull(),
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

export const structuredData = pgTable("structured_data", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  pageType: text("page_type").notNull(),
  pagePath: text("page_path"),
  articleId: varchar("article_id").references(() => articles.id),
  schemaType: text("schema_type").notNull(),
  jsonLd: text("json_ld").notNull(),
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

export const contentSchedules = pgTable("content_schedules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  frequency: text("frequency").notNull(),
  cronExpression: text("cron_expression"),
  categoryIds: text("category_ids"),
  keywords: text("keywords"),
  targetAudience: text("target_audience"),
  tone: text("tone"),
  articleLength: text("article_length").default("medium"),
  generateImage: boolean("generate_image").default(true),
  publishImmediately: boolean("publish_immediately").default(false),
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

export interface ScheduleRunSuggestion {
  type: string;
  label: string;
  autoChecked: boolean;
  payload: Record<string, unknown>;
}

export const SCHEDULE_RUN_MODES = ["scheduled", "manual", "single", "weekly", "campaign"] as const;
export type ScheduleRunMode = typeof SCHEDULE_RUN_MODES[number];

export const scheduleRuns = pgTable("schedule_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  scheduleId: varchar("schedule_id").references(() => contentSchedules.id),
  status: text("status").notNull(),
  articleId: varchar("article_id").references(() => articles.id),
  keyword: text("keyword"),
  categoryId: varchar("category_id"),
  imageGenerated: boolean("image_generated").default(false),
  errorMessage: text("error_message"),
  // Mode the run was triggered in: scheduled (cron), manual (run-now from cron schedule),
  // single (single plan item), weekly (generate-week batch), campaign (cluster series).
  mode: text("mode"),
  // Snapshot of pipeline settings + active blueprint/experiment at run start so that
  // historical reports stay accurate even if settings change later.
  settingsSnapshot: jsonb("settings_snapshot").$type<Record<string, unknown>>(),
  // Cost estimate captured at run start (NOK, fractional), and actual aggregated cost on completion.
  costEstimatedNok: real("cost_estimated_nok"),
  costActualNok: integer("cost_actual_nok"),
  // Average article quality score (0–100) and average image quality score (0–100).
  qualityAvg: integer("quality_avg"),
  imageQualityAvg: integer("image_quality_avg"),
  // Count of admin/manual edits recorded against the produced article(s).
  manualEditsCount: integer("manual_edits_count").default(0),
  // AI suggestions produced/accepted during this run.
  suggestionsGenerated: jsonb("suggestions_generated").$type<ScheduleRunSuggestion[]>(),
  suggestionsAccepted: jsonb("suggestions_accepted").$type<ScheduleRunSuggestion[]>(),
  // For runs created via wizard with a future "Planlegg til" timestamp: the moment the
  // background scheduler should dispatch this run. NULL means "run immediately".
  scheduledFor: timestamp("scheduled_for"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("schedule_runs_started_at_idx").on(table.startedAt),
  index("schedule_runs_article_idx").on(table.articleId),
  index("schedule_runs_status_scheduled_for_idx").on(table.status, table.scheduledFor),
]);

export const insertScheduleRunSchema = createInsertSchema(scheduleRuns).omit({
  id: true,
  startedAt: true,
  completedAt: true,
  suggestionsGenerated: true,
  suggestionsAccepted: true,
});

export type InsertScheduleRun = z.infer<typeof insertScheduleRunSchema>;
export type ScheduleRun = typeof scheduleRuns.$inferSelect;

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
  useVisualEngineV2: boolean("use_visual_engine_v2").default(false),
  visualEngineV2Variants: integer("visual_engine_v2_variants").default(3),
  visualEngineV2SimilarityThreshold: real("visual_engine_v2_similarity_threshold").default(0.85),
  // Task #637 — text novelty thresholds. Verdier i [0,1]. Score over rød terskel
  // utløser auto-regen av intro+konklusjon. Score mellom gul og rød markeres
  // for visning. Samme cosine-skala som visualEngineV2SimilarityThreshold.
  promptNoveltyThreshold: real("prompt_novelty_threshold").default(0.85),
  articleNoveltyThreshold: real("article_novelty_threshold").default(0.82),
  // Task #662 — terskler for daglig kvalitets-varsling.
  // `noveltyRedAlertPct`: andel røde novelty-rapporter (0–1) i siste 7 dager
  //   som utløser varsel når den passeres. Default 0.30 (30 %).
  // `autoRegenSuccessFloor`: min suksessrate (0–1) for auto-regen — varsel
  //   utløses når raten faller under terskelen og minst én regen ble forsøkt.
  //   Default 0.50 (50 %).
  // `noveltyAlertCooldownHours`: cooldown i timer mellom varsler per terskel
  //   slik at samme advarsel ikke spammer hver dag. Default 24t.
  noveltyRedAlertPct: real("novelty_red_alert_pct").default(0.30),
  autoRegenSuccessFloor: real("auto_regen_success_floor").default(0.50),
  noveltyAlertCooldownHours: integer("novelty_alert_cooldown_hours").default(24),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type PipelineSettings = typeof pipelineSettings.$inferSelect;

// Task #664 — historikk over endringer i `pipelineSettings`. Brukes som
// datakilde for "pipeline-versjon-bytter" som vises som vertikale linjer
// i kvalitets-dashbordets tidsserie. Hver rad er én logisk versjons-
// endring (én eller flere felt-bytter samlet i samme upsert), slik at
// redaksjonen kan korrelere regresjoner i novelty-fordelingen med en
// konkret konfig-endring.
export const pipelineSettingsChanges = pgTable("pipeline_settings_changes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  changedAt: timestamp("changed_at").defaultNow().notNull(),
  /** Kort, lesbar oppsummering — f.eks. "promptNoveltyThreshold: 0.85 → 0.90".
   *  Vises i tooltip på markørlinjen i tidsserien. */
  summary: text("summary").notNull(),
  /** Detaljert diff: { feltnavn: { from, to } } for hvert sporet felt
   *  som ble endret. Holdes som jsonb slik at vi kan utvide settet med
   *  sporede felt uten migrasjoner. */
  changedFields: jsonb("changed_fields").notNull().default({}),
}, (table) => [
  index("pipeline_settings_changes_changed_at_idx").on(table.changedAt),
]);

export type PipelineSettingsChange = typeof pipelineSettingsChanges.$inferSelect;

// ----------------------------------------------------------------------------
// Task #637 — Novelty engine + smart widget recommender
// ----------------------------------------------------------------------------

export interface NoveltyNeighbor {
  /** ID of either an article or an article_blueprint depending on context */
  id: string;
  /** Display title for the neighbor (article title eller blueprint angle/topic) */
  title: string;
  /** Cosine similarity (0–1) — høyere = likere */
  similarity: number;
  /** Hva slags embedding ble sammenliknet */
  kind?: "prompt" | "article" | "intro" | "conclusion";
  /** Optional URL/slug for at frontend kan dyplinke til naboen */
  slug?: string | null;
}

export type NoveltyStatus = "green" | "yellow" | "red";

export interface NoveltyReport {
  /** Maksimal cosine similarity mot historiske embeddings (0–1) */
  score: number;
  /** Trafikk-lys-status. Bestemmes av tersklene i pipeline_settings */
  status: NoveltyStatus;
  /** Tersklene som ble brukt da rapporten ble beregnet */
  thresholds: { yellow: number; red: number };
  /** Hva slags rapport: prompt-nivå (blueprint) eller artikkel-nivå */
  scope: "prompt" | "article";
  /** Topp 5 nærmeste naboer i historisk korpus */
  nearestNeighbors: NoveltyNeighbor[];
  /** Konkrete forslag på bokmål — hva brukeren bør endre */
  suggestion: string | null;
  /** Hvis scope === 'article', brytt ned per segment slik at vi kan vise
   *  "Skriv om intro/konklusjon" CTA på riktig sted */
  segments?: {
    intro: { score: number; status: NoveltyStatus };
    conclusion: { score: number; status: NoveltyStatus };
  };
  /** Om auto-regen ble forsøkt etter rød rapport (kun artikkel-scope) */
  autoRegenAttempted?: boolean;
  computedAt: string;
}

/** Hva slags Tiptap-widget anbefaleren foreslår.
 *  Bruker samme `data-type`-verdier som editor-widgets/*.tsx eksporterer. */
export const WIDGET_TYPES = [
  "toc-widget",
  "stats-widget",
  "accordion-widget",
  "pros-cons-widget",
  "callout",
  "checklist-widget",
  "cta-widget",
  "related-content-widget",
  "testimonial-widget",
  "image-gallery-widget",
  "embed-widget",
  "column-layout",
] as const;
export type WidgetType = typeof WIDGET_TYPES[number];

/** Hvor i artikkel-HTML widgeten skal injiseres. */
export type WidgetPosition =
  | "before-first-h2"
  | "after-first-h2"
  | "before-h2-index"
  | "after-h2-index"
  | "end-of-article";

export interface WidgetSuggestion {
  widgetType: WidgetType;
  position: WidgetPosition;
  /** For *-h2-index posisjoner: hvilken H2 (0-basert). Ignoreres ellers. */
  h2Index?: number;
  /** 0–1, høyere = sterkere anbefaling. >0.8 auto-injiseres. */
  confidence: number;
  /** Menneskelig forklaring på bokmål */
  reason: string;
  /** Tiptap data-attributter som widgeten trenger (varierer per type) */
  attrs?: Record<string, string>;
  /** Indre HTML (li, dt etc.) — ferdig generert ved injeksjon */
  bodyHtml?: string;
  injected: boolean;
  injectedAt?: string;
}

export const promptEmbeddings = pgTable("prompt_embeddings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  blueprintId: varchar("blueprint_id").references(() => articleBlueprints.id, { onDelete: "cascade" }).notNull(),
  /** Råteksten embeddingen ble laget av (topic + angle + hook + outline-headers).
   *  Lagres slik at vi kan re-validere ved threshold-endring. */
  promptText: text("prompt_text").notNull(),
  embedding: jsonb("embedding").$type<number[]>().notNull(),
  model: text("model").notNull().default("text-embedding-3-small"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("prompt_embeddings_blueprint_idx").on(table.blueprintId),
  index("prompt_embeddings_created_idx").on(table.createdAt),
]);

export type PromptEmbedding = typeof promptEmbeddings.$inferSelect;

export const ARTICLE_EMBEDDING_KINDS = ["full", "intro", "conclusion"] as const;
export type ArticleEmbeddingKind = typeof ARTICLE_EMBEDDING_KINDS[number];

export const articleEmbeddings = pgTable("article_embeddings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").references(() => articles.id, { onDelete: "cascade" }).notNull(),
  /** "full" = hele teksten, "intro"/"conclusion" = første/siste 800 tegn */
  kind: text("kind").notNull(),
  /** Tekst-snutten embeddingen ble laget av (debug + reprosessering) */
  sourceText: text("source_text").notNull(),
  embedding: jsonb("embedding").$type<number[]>().notNull(),
  model: text("model").notNull().default("text-embedding-3-small"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("article_embeddings_article_idx").on(table.articleId),
  index("article_embeddings_kind_idx").on(table.kind),
  index("article_embeddings_created_idx").on(table.createdAt),
]);

export type ArticleEmbedding = typeof articleEmbeddings.$inferSelect;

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

export const redirects = pgTable("redirects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  fromPath: text("from_path").notNull().unique(),
  toPath: text("to_path").notNull(),
  statusCode: integer("status_code").default(301),
  isActive: boolean("is_active").default(true),
  hitCount: integer("hit_count").default(0),
  lastHitAt: timestamp("last_hit_at"),
  articleId: varchar("article_id").references(() => articles.id),
  categoryId: varchar("category_id").references(() => categories.id),
  createdBy: text("created_by"),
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
  action: text("action").notNull(),
  userMessage: text("user_message"),
  aiResponse: text("ai_response"),
  suggestionType: text("suggestion_type"),
  suggestionPreview: text("suggestion_preview"),
  wasApplied: boolean("was_applied").default(false),
  metadata: text("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAiAuditLogSchema = createInsertSchema(aiAuditLogs).omit({
  id: true,
  createdAt: true,
});

export type InsertAiAuditLog = z.infer<typeof insertAiAuditLogSchema>;
export type AiAuditLog = typeof aiAuditLogs.$inferSelect;

export const newsletterSubscribers = pgTable("newsletter_subscribers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  firstName: text("first_name"),
  lastName: text("last_name"),
  phone: text("phone"),
  gender: text("gender"),
  ageGroup: text("age_group"),
  interests: text("interests"),
  consentGiven: boolean("consent_given").default(false).notNull(),
  consentText: text("consent_text"),
  consentTimestamp: timestamp("consent_timestamp"),
  status: text("status").default("active"),
  source: text("source"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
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

export const articleTemplates = pgTable("article_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  content: text("content").notNull(),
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
  toneOverride: text("tone_override"),
  targetAudienceOverride: text("target_audience_override"),
  articleLengthOverride: text("article_length_override"),
  imageCountOverride: integer("image_count_override"),
  internalLinkCountOverride: integer("internal_link_count_override"),
  widgetSetOverride: text("widget_set_override"),
  externalSourcesOverride: text("external_sources_override"),
  variantsCount: integer("variants_count").default(1),
  pillarArticleId: varchar("pillar_article_id").references(() => articles.id, { onDelete: "set null" }),
  clusterRole: text("cluster_role").default("standalone"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("content_plan_items_plan_idx").on(table.planId),
  index("content_plan_items_status_idx").on(table.status),
  index("content_plan_items_publish_date_idx").on(table.publishDate),
  index("content_plan_items_pillar_idx").on(table.pillarArticleId),
]);

export const insertContentPlanItemSchema = createInsertSchema(contentPlanItems).omit({
  id: true,
  createdAt: true,
});

export type InsertContentPlanItem = z.infer<typeof insertContentPlanItemSchema>;
export type ContentPlanItem = typeof contentPlanItems.$inferSelect;

export const BLUEPRINT_FUNNEL_STAGES = ["TOFU", "MOFU", "BOFU"] as const;
export type BlueprintFunnelStage = typeof BLUEPRINT_FUNNEL_STAGES[number];

export const BLUEPRINT_INTENT_TYPES = ["informational", "commercial", "transactional", "navigational"] as const;
export type BlueprintIntentType = typeof BLUEPRINT_INTENT_TYPES[number];

export const BLUEPRINT_CLUSTER_ROLES = ["pillar", "spoke", "standalone"] as const;
export type BlueprintClusterRole = typeof BLUEPRINT_CLUSTER_ROLES[number];

export const BLUEPRINT_STATUSES = ["draft", "approved", "used", "archived"] as const;
export type BlueprintStatus = typeof BLUEPRINT_STATUSES[number];

export interface BlueprintAngleAlternative {
  title: string;
  hook: string;
  rationale: string;
}

export interface BlueprintExternalSource {
  name: string;
  url: string;
  authority: number;
  approved: boolean;
  reason?: string;
}

export interface BlueprintInternalLink {
  slug: string;
  title: string;
  relevanceScore: number;
  reason: string;
  suggestedAnchor: string;
  approved: boolean;
}

export interface BlueprintImageConcept {
  motif: string;
  composition: string;
  lighting: string;
  colorTone: string;
  description: string;
}

export interface BlueprintOutlineSection {
  heading: string;
  level: "H2" | "H3";
}

export const articleBlueprints = pgTable("article_blueprints", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Eksplisitt FK-navn under PostgreSQL-grensa på 63 tegn — auto-navnet
  // `article_blueprints_content_plan_item_id_content_plan_items_id_fk`
  // er 65 tegn og blir trunkert, så drizzle-kit havner i en drift-loop.
  contentPlanItemId: varchar("content_plan_item_id").notNull(),
  articleId: varchar("article_id").references(() => articles.id, { onDelete: "set null" }),
  parentBlueprintId: varchar("parent_blueprint_id"),
  variantLabel: text("variant_label"),
  topic: text("topic").notNull(),
  primaryKeyword: text("primary_keyword").notNull(),
  angleTitle: text("angle_title"),
  angleHook: text("angle_hook"),
  angleAlternatives: jsonb("angle_alternatives").$type<BlueprintAngleAlternative[]>(),
  audienceSegment: text("audience_segment"),
  funnelStage: text("funnel_stage").default("MOFU"),
  intentType: text("intent_type").default("informational"),
  topicClusterId: varchar("topic_cluster_id").references(() => topicClusters.id, { onDelete: "set null" }),
  clusterRole: text("cluster_role").default("standalone"),
  toneOverride: text("tone_override"),
  articleLengthOverride: text("article_length_override"),
  suggestedWidgets: jsonb("suggested_widgets").$type<string[]>(),
  externalSources: jsonb("external_sources").$type<BlueprintExternalSource[]>(),
  internalLinks: jsonb("internal_links").$type<BlueprintInternalLink[]>(),
  imageConcept: jsonb("image_concept").$type<BlueprintImageConcept>(),
  imageConceptAlternatives: jsonb("image_concept_alternatives").$type<BlueprintImageConcept[]>(),
  outline: jsonb("outline").$type<BlueprintOutlineSection[]>(),
  estimatedCostNok: integer("estimated_cost_nok"),
  estimatedTimeMinutes: integer("estimated_time_minutes"),
  variantsCount: integer("variants_count").default(1),
  variantInstructions: jsonb("variant_instructions").$type<string[]>(),
  notes: text("notes"),
  status: text("status").default("draft").notNull(),
  approvedAt: timestamp("approved_at"),
  usedAt: timestamp("used_at"),
  // Task #637 — novelty rapport for selve blueprintet (prompt-nivå)
  noveltyReport: jsonb("novelty_report").$type<NoveltyReport>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.contentPlanItemId],
    foreignColumns: [contentPlanItems.id],
    name: "article_blueprints_plan_item_fk",
  }).onDelete("cascade"),
  index("article_blueprints_plan_item_idx").on(table.contentPlanItemId),
  index("article_blueprints_article_idx").on(table.articleId),
  index("article_blueprints_status_idx").on(table.status),
  index("article_blueprints_parent_idx").on(table.parentBlueprintId),
]);

export const insertArticleBlueprintSchema = createInsertSchema(articleBlueprints).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  approvedAt: true,
  usedAt: true,
});

export type InsertArticleBlueprint = z.infer<typeof insertArticleBlueprintSchema>;
export type ArticleBlueprint = typeof articleBlueprints.$inferSelect;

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

// Recognised values for ai_feedback_rules.source_type. Stored as plain text
// (no DB enum constraint) but documented here for type-safety in code.
export const AI_FEEDBACK_RULE_SOURCE_TYPES = [
  "manual",
  "performance_analysis",
  "review_feedback",
  "experiment_result",
  "run_suggestion",
] as const;
export type AiFeedbackRuleSourceType = typeof AI_FEEDBACK_RULE_SOURCE_TYPES[number];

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
  amountNok: integer("amount_nok"),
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
  embedding: jsonb("embedding").$type<number[]>(),
  embeddingDescription: text("embedding_description"),
  sectionIndex: integer("section_index"),
  sectionHeading: text("section_heading"),
  qualityScore: integer("quality_score"),
  costNok: integer("cost_nok"),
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

export const imageVariants = pgTable("image_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").references(() => articles.id, { onDelete: "cascade" }).notNull(),
  sectionIndex: integer("section_index").notNull(),
  sectionHeading: text("section_heading"),
  imageType: text("image_type").default("contextual"),
  imageUrl: text("image_url").notNull(),
  altText: text("alt_text"),
  prompt: text("prompt").notNull(),
  description: text("description"),
  method: text("method").notNull(),
  embedding: jsonb("embedding").$type<number[]>(),
  qualityScore: integer("quality_score"),
  brandFitScore: integer("brand_fit_score"),
  authenticityScore: integer("authenticity_score"),
  relevanceScore: integer("relevance_score"),
  criticReason: text("critic_reason"),
  similarityWarning: real("similarity_warning"),
  isSelected: boolean("is_selected").default(false).notNull(),
  costNok: integer("cost_nok"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("image_variants_article_idx").on(table.articleId),
  index("image_variants_section_idx").on(table.articleId, table.sectionIndex),
  index("image_variants_selected_idx").on(table.isSelected),
]);

export const insertImageVariantSchema = createInsertSchema(imageVariants).omit({
  id: true,
  createdAt: true,
});
export type InsertImageVariant = z.infer<typeof insertImageVariantSchema>;
export type ImageVariant = typeof imageVariants.$inferSelect;

export const EXPERIMENT_TYPES = [
  "article_length",
  "tone",
  "cta_strategy",
  "image_style",
  "publish_frequency",
] as const;

export type ExperimentType = typeof EXPERIMENT_TYPES[number];

export const EXPERIMENT_STATUSES = ["active", "completed", "reverted"] as const;
export type ExperimentStatus = typeof EXPERIMENT_STATUSES[number];

export const contentExperiments = pgTable("content_experiments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  type: text("type").notNull(),
  baselineSettings: jsonb("baseline_settings").notNull(),
  experimentSettings: jsonb("experiment_settings").notNull(),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date").notNull(),
  status: text("status").default("active").notNull(),
  baselineMetrics: jsonb("baseline_metrics"),
  experimentMetrics: jsonb("experiment_metrics"),
  aiRecommendation: text("ai_recommendation"),
  userDecision: text("user_decision"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("content_experiments_status_idx").on(table.status),
  index("content_experiments_type_idx").on(table.type),
  index("content_experiments_end_date_idx").on(table.endDate),
]);

export const insertContentExperimentSchema = createInsertSchema(contentExperiments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertContentExperiment = z.infer<typeof insertContentExperimentSchema>;
export type ContentExperiment = typeof contentExperiments.$inferSelect;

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

// ----------------------------------------------------------------------------
// Task #1138 — Auto-fyll AI-kø fra SEO-radar og cluster-gap
// ----------------------------------------------------------------------------
// Singleton-tabell som styrer auto-fyll-jobben. Én rad ⇒ vi laster row-0 ved
// oppstart og oppretter default hvis tom. Default: terskel 5, daglig cap 3,
// månedlig budsjett 5000 NOK, alle kilder på, master-bryter på.
export const contentAutoFillSettings = pgTable("content_autofill_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  enabled: boolean("enabled").notNull().default(true),
  threshold: integer("threshold").notNull().default(5),
  dailyCap: integer("daily_cap").notNull().default(3),
  monthlyBudgetNok: integer("monthly_budget_nok").notNull().default(5000),
  sourcesEnabled: jsonb("sources_enabled").notNull().default(sql`'{"seoGap":true,"clusterGap":true,"seasonal":true}'::jsonb`),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertContentAutoFillSettingsSchema = createInsertSchema(contentAutoFillSettings).omit({
  id: true,
  updatedAt: true,
});
export type InsertContentAutoFillSettings = z.infer<typeof insertContentAutoFillSettingsSchema>;
export type ContentAutoFillSettings = typeof contentAutoFillSettings.$inferSelect;

// Logg over alle auto-fyll-handlinger. Brukes til pulsbåndet «Auto-fylt: N i
// dag», til badge-oppslag i Artikler/Studio og til debugging.
export const contentAutoFillRuns = pgTable("content_autofill_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  source: text("source").notNull(), // "seo_gap" | "cluster_gap" | "seasonal"
  topic: text("topic").notNull(),
  reason: text("reason"),
  planItemId: varchar("plan_item_id"),
  articleId: varchar("article_id"),
  status: text("status").notNull().default("queued"), // queued | generated | failed | skipped
  costNok: real("cost_nok").default(0),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("content_autofill_runs_created_idx").on(table.createdAt),
  index("content_autofill_runs_plan_item_idx").on(table.planItemId),
  index("content_autofill_runs_article_idx").on(table.articleId),
]);

export const insertContentAutoFillRunSchema = createInsertSchema(contentAutoFillRuns).omit({
  id: true,
  createdAt: true,
});
export type InsertContentAutoFillRun = z.infer<typeof insertContentAutoFillRunSchema>;
export type ContentAutoFillRun = typeof contentAutoFillRuns.$inferSelect;


// Task #1192 — Logg over alle omplanlegginger (drag-drop og POSTs til
// /api/admin/content/upcoming/:id/reschedule og /postpone). Vises i
// artikkel-hub-sidebaren slik at redaktørene ser hvem som flyttet
// artikkelen, fra hvilket tidspunkt til hvilket og når.
export const articleRescheduleLog = pgTable("article_reschedule_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").notNull(),
  oldScheduledAt: timestamp("old_scheduled_at"),
  newScheduledAt: timestamp("new_scheduled_at").notNull(),
  userId: varchar("user_id"),
  source: text("source").notNull().default("reschedule"), // reschedule | postpone
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("article_reschedule_log_article_idx").on(table.articleId, table.createdAt),
]);

export const insertArticleRescheduleLogSchema = createInsertSchema(articleRescheduleLog).omit({
  id: true,
  createdAt: true,
});
export type InsertArticleRescheduleLog = z.infer<typeof insertArticleRescheduleLogSchema>;
export type ArticleRescheduleLog = typeof articleRescheduleLog.$inferSelect;
