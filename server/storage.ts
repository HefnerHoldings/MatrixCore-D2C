import { db } from "./db";
import { eq, desc, and, gte, lte, sql, count, ilike, or } from "drizzle-orm";
import { 
  type User, type InsertUser, users,
  type Category, type InsertCategory, categories,
  type Article, type InsertArticle, articles,
  type KeywordSuggestion, type InsertKeywordSuggestion, keywordSuggestions,
  type Session, type InsertSession, sessions,
  type PageView, type InsertPageView, pageViews,
  type Conversion, type InsertConversion, conversions,
  type PageSeo, type InsertPageSeo, pageSeo,
  type Order, type InsertOrder, orders,
  type KeywordRanking, type InsertKeywordRanking, keywordRankings,
  type FunnelEvent, type InsertFunnelEvent, funnelEvents,
  type AiRecommendation, type InsertAiRecommendation, aiRecommendations,
  type ArticleSeoAnalysis, type InsertArticleSeoAnalysis, articleSeoAnalysis,
  type MediaAsset, type InsertMediaAsset, mediaAssets,
  type MediaUsage, type InsertMediaUsage, mediaUsage,
  type MediaRendition, type InsertMediaRendition, mediaRenditions,
  type StructuredData, type InsertStructuredData, structuredData,
  type ContentSchedule, type InsertContentSchedule, contentSchedules,
  type ScheduleRun, type InsertScheduleRun, scheduleRuns,
  type ArticleVersion, type InsertArticleVersion, articleVersions,
  type Redirect, type InsertRedirect, redirects,
  type AiAuditLog, type InsertAiAuditLog, aiAuditLogs,
  type NewsletterSubscriber, type InsertNewsletterSubscriber, newsletterSubscribers,
  type ArticleTemplate, type InsertArticleTemplate, articleTemplates,
  type Site, type InsertSite, sites,
  type ApiKey, type InsertApiKey, apiKeys,
  type Webhook, type InsertWebhook, webhooks,
  type WebhookDelivery, webhookDeliveries,
  type ProductReview, type InsertProductReview, productReviews,
  type VideoReview, type InsertVideoReview, videoReviews,
  type ReviewHelpfulVote, reviewHelpfulVotes,
  type ContentProposal, type InsertContentProposal, contentProposals,
  type PipelineSettings, pipelineSettings
} from "@shared/schema";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  
  getCategories(): Promise<Category[]>;
  getCategoryBySlug(slug: string): Promise<Category | undefined>;
  getCategoryById(id: string): Promise<Category | undefined>;
  getChildCategories(parentId: string): Promise<Category[]>;
  getTopLevelCategories(): Promise<Category[]>;
  createCategory(category: InsertCategory): Promise<Category>;
  updateCategory(id: string, category: Partial<InsertCategory>): Promise<Category | undefined>;
  deleteCategory(id: string): Promise<boolean>;
  
  getArticles(options?: { status?: string; categoryId?: string; limit?: number }): Promise<Article[]>;
  getArticleBySlug(slug: string, publishedOnly?: boolean): Promise<Article | undefined>;
  getArticleById(id: string): Promise<Article | undefined>;
  getArticlesByCategory(categorySlug: string): Promise<Article[]>;
  createArticle(article: InsertArticle): Promise<Article>;
  updateArticle(id: string, article: Partial<InsertArticle>): Promise<Article | undefined>;
  updateArticleWithVersionCheck(id: string, article: Partial<InsertArticle>, expectedVersion: number): Promise<{ success: boolean; article?: Article; conflict?: boolean }>;
  deleteArticle(id: string): Promise<boolean>;
  incrementArticleViews(id: string): Promise<number>;
  getScheduledArticles(): Promise<Article[]>;
  publishScheduledArticles(): Promise<number>;
  getArticlesToUnpublish(): Promise<Article[]>;
  unpublishScheduledArticles(): Promise<number>;
  
  getKeywordSuggestions(options?: { used?: boolean }): Promise<KeywordSuggestion[]>;
  createKeywordSuggestion(keyword: InsertKeywordSuggestion): Promise<KeywordSuggestion>;
  markKeywordAsUsed(id: string): Promise<void>;
  deleteKeywordSuggestion(id: string): Promise<boolean>;
  
  getArticleStats(): Promise<{ totalArticles: number; publishedArticles: number; draftArticles: number; scheduledArticles: number; totalViews: number }>;
  
  // Analytics
  createSession(session: InsertSession): Promise<Session>;
  getSession(id: string): Promise<Session | undefined>;
  getSessionByVisitorId(visitorId: string): Promise<Session | undefined>;
  updateSessionLastSeen(id: string): Promise<void>;
  updateSessionAttribution(id: string, attrs: { utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null; utmContent?: string | null; utmTerm?: string | null }): Promise<void>;
  
  createPageView(pageView: InsertPageView): Promise<PageView>;
  getPageViews(options?: { startDate?: Date; endDate?: Date; limit?: number }): Promise<PageView[]>;
  
  createConversion(conversion: InsertConversion): Promise<Conversion>;
  getConversions(options?: { startDate?: Date; endDate?: Date }): Promise<Conversion[]>;
  
  getAnalyticsOverview(days?: number): Promise<{
    totalPageViews: number;
    uniqueVisitors: number;
    totalConversions: number;
    conversionRate: number;
    topSources: { source: string; count: number }[];
    topPages: { url: string; count: number }[];
  }>;
  
  // Page SEO
  getPageSeo(path: string): Promise<PageSeo | undefined>;
  getAllPageSeo(): Promise<PageSeo[]>;
  upsertPageSeo(seo: InsertPageSeo): Promise<PageSeo>;
  
  // Orders
  createOrder(order: InsertOrder): Promise<Order>;
  getOrders(options?: { limit?: number; startDate?: Date }): Promise<Order[]>;
  getOrderById(id: string): Promise<Order | undefined>;
  updateOrderStatus(id: string, status: string): Promise<Order | undefined>;
  getOrderStats(days?: number): Promise<{
    totalOrders: number;
    completedOrders: number;
    failedOrders: number;
    totalRevenue: number;
    averageOrderValue: number;
    ordersBySource: { source: string; count: number; revenue: number }[];
    ordersByStatus: { status: string; count: number }[];
  }>;

  // Funnel Events
  createFunnelEvent(event: InsertFunnelEvent): Promise<FunnelEvent>;
  getFunnelStats(days?: number): Promise<{
    landing: number;
    productView: number;
    checkoutStart: number;
    checkoutComplete: number;
    dropOffRates: { step: string; rate: number }[];
  }>;

  // Keyword Rankings
  createKeywordRanking(ranking: InsertKeywordRanking): Promise<KeywordRanking>;
  getKeywordRankings(): Promise<KeywordRanking[]>;
  getKeywordRankingHistory(keyword: string, days?: number): Promise<KeywordRanking[]>;

  // AI Recommendations
  createAiRecommendation(rec: InsertAiRecommendation): Promise<AiRecommendation>;
  getAiRecommendations(section?: string): Promise<AiRecommendation[]>;
  updateAiRecommendationStatus(id: string, status: string): Promise<AiRecommendation | undefined>;
  dismissAiRecommendation(id: string): Promise<void>;

  // Article SEO Analysis
  createArticleSeoAnalysis(analysis: InsertArticleSeoAnalysis): Promise<ArticleSeoAnalysis>;
  getArticleSeoAnalysis(articleId: string): Promise<ArticleSeoAnalysis | undefined>;
  getAllArticleSeoAnalyses(): Promise<ArticleSeoAnalysis[]>;

  // Media Assets
  getMediaAssets(options?: { type?: string; search?: string; limit?: number }): Promise<MediaAsset[]>;
  getMediaAssetById(id: string): Promise<MediaAsset | undefined>;
  createMediaAsset(asset: InsertMediaAsset): Promise<MediaAsset>;
  updateMediaAsset(id: string, data: Partial<InsertMediaAsset>): Promise<MediaAsset | undefined>;
  deleteMediaAsset(id: string): Promise<boolean>;

  // Media Usage Tracking
  getMediaUsage(mediaAssetId: string): Promise<MediaUsage[]>;
  trackMediaUsage(usage: InsertMediaUsage): Promise<MediaUsage>;
  removeMediaUsage(mediaAssetId: string, entityId: string, entityType: string): Promise<boolean>;
  getMediaUsedIn(entityId: string, entityType: string): Promise<MediaAsset[]>;

  // Media Renditions
  getMediaRenditions(mediaAssetId: string): Promise<MediaRendition[]>;
  createMediaRendition(rendition: InsertMediaRendition): Promise<MediaRendition>;
  deleteMediaRenditions(mediaAssetId: string): Promise<boolean>;

  // Structured Data
  getStructuredData(options?: { pageType?: string; pagePath?: string }): Promise<StructuredData[]>;
  getStructuredDataById(id: string): Promise<StructuredData | undefined>;
  createStructuredData(data: InsertStructuredData): Promise<StructuredData>;
  updateStructuredData(id: string, data: Partial<InsertStructuredData>): Promise<StructuredData | undefined>;
  deleteStructuredData(id: string): Promise<boolean>;

  // Content Schedules
  getContentSchedules(): Promise<ContentSchedule[]>;
  getContentScheduleById(id: string): Promise<ContentSchedule | undefined>;
  getDueSchedules(): Promise<ContentSchedule[]>;
  createContentSchedule(schedule: InsertContentSchedule): Promise<ContentSchedule>;
  updateContentSchedule(id: string, schedule: Partial<InsertContentSchedule>): Promise<ContentSchedule | undefined>;
  deleteContentSchedule(id: string): Promise<boolean>;
  updateScheduleNextRun(id: string, nextRunAt: Date, lastRunAt?: Date): Promise<void>;

  // Schedule Runs
  createScheduleRun(run: InsertScheduleRun): Promise<ScheduleRun>;
  updateScheduleRun(id: string, data: Partial<InsertScheduleRun>): Promise<ScheduleRun | undefined>;
  getScheduleRuns(scheduleId?: string, limit?: number): Promise<ScheduleRun[]>;

  // Article Versions
  getArticleVersions(articleId: string): Promise<ArticleVersion[]>;
  createArticleVersion(version: InsertArticleVersion): Promise<ArticleVersion>;
  getLatestVersionNumber(articleId: string): Promise<number>;
  getArticleVersionById(id: string): Promise<ArticleVersion | undefined>;

  // Redirects
  getRedirects(options?: { isActive?: boolean; limit?: number }): Promise<Redirect[]>;
  getRedirectByFromPath(fromPath: string): Promise<Redirect | undefined>;
  createRedirect(redirect: InsertRedirect): Promise<Redirect>;
  updateRedirect(id: string, data: Partial<InsertRedirect>): Promise<Redirect | undefined>;
  deleteRedirect(id: string): Promise<boolean>;
  incrementRedirectHitCount(id: string): Promise<void>;
  createAutoRedirect(fromPath: string, toPath: string, articleId?: string, categoryId?: string): Promise<Redirect>;

  // AI Audit Logs
  createAiAuditLog(log: InsertAiAuditLog): Promise<AiAuditLog>;
  getAiAuditLogs(options?: { articleId?: string; limit?: number }): Promise<AiAuditLog[]>;
  markAuditLogApplied(id: string): Promise<void>;

  // Newsletter
  getNewsletterSubscribers(options?: { status?: string; limit?: number; offset?: number }): Promise<NewsletterSubscriber[]>;
  getNewsletterSubscriberByEmail(email: string): Promise<NewsletterSubscriber | undefined>;
  createNewsletterSubscriber(subscriber: InsertNewsletterSubscriber): Promise<NewsletterSubscriber>;
  updateNewsletterSubscriber(id: string, subscriber: Partial<InsertNewsletterSubscriber>): Promise<NewsletterSubscriber | undefined>;
  deleteNewsletterSubscriber(id: string): Promise<boolean>;
  getNewsletterStats(): Promise<{ total: number; active: number; unsubscribed: number }>;

  // Article Templates
  getArticleTemplates(): Promise<ArticleTemplate[]>;
  getArticleTemplateById(id: string): Promise<ArticleTemplate | undefined>;
  createArticleTemplate(template: InsertArticleTemplate): Promise<ArticleTemplate>;
  updateArticleTemplate(id: string, template: Partial<InsertArticleTemplate>): Promise<ArticleTemplate | undefined>;
  deleteArticleTemplate(id: string): Promise<boolean>;
  incrementTemplateUsage(id: string): Promise<void>;

  // Product Reviews
  getProductReviews(options?: { status?: string; limit?: number }): Promise<ProductReview[]>;
  getProductReviewById(id: string): Promise<ProductReview | undefined>;
  createProductReview(review: InsertProductReview): Promise<ProductReview>;
  updateProductReview(id: string, review: Partial<InsertProductReview>): Promise<ProductReview | undefined>;
  approveProductReview(id: string, rewardCode: string): Promise<ProductReview | undefined>;
  rejectProductReview(id: string, reason: string): Promise<ProductReview | undefined>;
  deleteProductReview(id: string): Promise<boolean>;
  voteReviewHelpful(reviewId: string, visitorId: string, isHelpful: boolean): Promise<void>;
  getReviewStats(): Promise<{
    totalReviews: number;
    approvedReviews: number;
    pendingReviews: number;
    averageRating: number;
    attributeAverages: {
      solbrunGlod: number;
      hudkvalitet: number;
      har: number;
      negler: number;
      generellEffekt: number;
    };
  }>;

  // Video Reviews
  getVideoReviews(options?: { status?: string; limit?: number }): Promise<VideoReview[]>;
  getVideoReviewById(id: string): Promise<VideoReview | undefined>;
  createVideoReview(review: InsertVideoReview): Promise<VideoReview>;
  updateVideoReview(id: string, review: Partial<InsertVideoReview>): Promise<VideoReview | undefined>;
  approveVideoReview(id: string, giftCardCode: string): Promise<VideoReview | undefined>;
  rejectVideoReview(id: string, reason: string): Promise<VideoReview | undefined>;
  deleteVideoReview(id: string): Promise<boolean>;
  markProductReviewRewardSent(id: string): Promise<ProductReview | undefined>;
  markVideoReviewGiftSent(id: string): Promise<VideoReview | undefined>;

  // Content Pipeline
  getContentProposals(options?: { status?: string; limit?: number }): Promise<ContentProposal[]>;
  getContentProposalById(id: string): Promise<ContentProposal | undefined>;
  createContentProposal(proposal: InsertContentProposal): Promise<ContentProposal>;
  updateContentProposal(id: string, data: Partial<InsertContentProposal>): Promise<ContentProposal | undefined>;
  deleteContentProposal(id: string): Promise<boolean>;
  getContentProposalsByDateRange(start: Date, end: Date): Promise<ContentProposal[]>;
  getPipelineSettings(): Promise<PipelineSettings | undefined>;
  upsertPipelineSettings(settings: Partial<PipelineSettings>): Promise<PipelineSettings>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async getCategories(): Promise<Category[]> {
    return db.select().from(categories).orderBy(categories.sortOrder, categories.name);
  }

  async getCategoryBySlug(slug: string): Promise<Category | undefined> {
    const [category] = await db.select().from(categories).where(eq(categories.slug, slug));
    return category;
  }

  async getCategoryById(id: string): Promise<Category | undefined> {
    const [category] = await db.select().from(categories).where(eq(categories.id, id));
    return category;
  }

  async getChildCategories(parentId: string): Promise<Category[]> {
    return db.select().from(categories)
      .where(eq(categories.parentId, parentId))
      .orderBy(categories.sortOrder, categories.name);
  }

  async getTopLevelCategories(): Promise<Category[]> {
    return db.select().from(categories)
      .where(sql`${categories.parentId} IS NULL`)
      .orderBy(categories.sortOrder, categories.name);
  }

  async createCategory(category: InsertCategory): Promise<Category> {
    const [newCategory] = await db.insert(categories).values(category).returning();
    return newCategory;
  }

  async updateCategory(id: string, category: Partial<InsertCategory>): Promise<Category | undefined> {
    const [updated] = await db.update(categories).set(category).where(eq(categories.id, id)).returning();
    return updated;
  }

  async deleteCategory(id: string): Promise<boolean> {
    const result = await db.delete(categories).where(eq(categories.id, id));
    return true;
  }

  async getArticles(options?: { status?: string; categoryId?: string; limit?: number }): Promise<Article[]> {
    let query = db.select().from(articles);
    
    const conditions = [];
    if (options?.status) {
      conditions.push(eq(articles.status, options.status));
    }
    if (options?.categoryId) {
      conditions.push(eq(articles.categoryId, options.categoryId));
    }
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as typeof query;
    }
    
    query = query.orderBy(desc(articles.createdAt)) as typeof query;
    
    if (options?.limit) {
      query = query.limit(options.limit) as typeof query;
    }
    
    return query;
  }

  async getArticleBySlug(slug: string, publishedOnly: boolean = true): Promise<Article | undefined> {
    if (publishedOnly) {
      const [article] = await db.select().from(articles)
        .where(and(eq(articles.slug, slug), eq(articles.status, "published")));
      return article;
    }
    const [article] = await db.select().from(articles).where(eq(articles.slug, slug));
    return article;
  }

  async getArticleById(id: string): Promise<Article | undefined> {
    const [article] = await db.select().from(articles).where(eq(articles.id, id));
    return article;
  }

  async getArticlesByCategory(categorySlug: string): Promise<Article[]> {
    const category = await this.getCategoryBySlug(categorySlug);
    if (!category) return [];
    
    return db.select()
      .from(articles)
      .where(and(
        eq(articles.categoryId, category.id),
        eq(articles.status, "published")
      ))
      .orderBy(desc(articles.publishedAt));
  }

  async createArticle(article: InsertArticle): Promise<Article> {
    const [newArticle] = await db.insert(articles).values({
      ...article,
      updatedAt: new Date(),
    }).returning();
    return newArticle;
  }

  async updateArticle(id: string, article: Partial<InsertArticle>): Promise<Article | undefined> {
    const [updated] = await db.update(articles).set({
      ...article,
      updatedAt: new Date(),
    }).where(eq(articles.id, id)).returning();
    return updated;
  }

  async deleteArticle(id: string): Promise<boolean> {
    await db.delete(articles).where(eq(articles.id, id));
    return true;
  }

  async incrementArticleViews(id: string): Promise<number> {
    const [updated] = await db.update(articles)
      .set({ views: sql`${articles.views} + 1` })
      .where(eq(articles.id, id))
      .returning({ views: articles.views });
    return updated?.views || 0;
  }

  async getScheduledArticles(): Promise<Article[]> {
    const now = new Date();
    return db.select()
      .from(articles)
      .where(and(
        eq(articles.status, "scheduled"),
        lte(articles.scheduledAt, now)
      ));
  }

  async publishScheduledArticles(): Promise<number> {
    const now = new Date();
    const scheduled = await this.getScheduledArticles();
    
    for (const article of scheduled) {
      await db.update(articles)
        .set({ 
          status: "published", 
          publishedAt: now,
          updatedAt: now 
        })
        .where(eq(articles.id, article.id));
    }
    
    return scheduled.length;
  }

  async getArticlesToUnpublish(): Promise<Article[]> {
    const now = new Date();
    return db.select()
      .from(articles)
      .where(and(
        eq(articles.status, "published"),
        lte(articles.unpublishAt, now)
      ));
  }

  async unpublishScheduledArticles(): Promise<number> {
    const now = new Date();
    const toUnpublish = await this.getArticlesToUnpublish();
    
    for (const article of toUnpublish) {
      await db.update(articles)
        .set({ 
          status: "archived", 
          unpublishAt: null,
          updatedAt: now 
        })
        .where(eq(articles.id, article.id));
    }
    
    return toUnpublish.length;
  }

  async updateArticleWithVersionCheck(
    id: string, 
    article: Partial<InsertArticle>, 
    expectedVersion: number
  ): Promise<{ success: boolean; article?: Article; conflict?: boolean }> {
    const current = await this.getArticleById(id);
    if (!current) return { success: false };
    
    if (current.version !== expectedVersion) {
      return { success: false, conflict: true, article: current };
    }
    
    const [updated] = await db.update(articles).set({
      ...article,
      version: current.version + 1,
      updatedAt: new Date(),
    }).where(and(
      eq(articles.id, id),
      eq(articles.version, expectedVersion)
    )).returning();
    
    if (!updated) {
      const latest = await this.getArticleById(id);
      return { success: false, conflict: true, article: latest };
    }
    
    return { success: true, article: updated };
  }

  async getKeywordSuggestions(options?: { used?: boolean }): Promise<KeywordSuggestion[]> {
    if (options?.used !== undefined) {
      return db.select()
        .from(keywordSuggestions)
        .where(eq(keywordSuggestions.used, options.used))
        .orderBy(desc(keywordSuggestions.createdAt));
    }
    return db.select().from(keywordSuggestions).orderBy(desc(keywordSuggestions.createdAt));
  }

  async createKeywordSuggestion(keyword: InsertKeywordSuggestion): Promise<KeywordSuggestion> {
    const [newKeyword] = await db.insert(keywordSuggestions).values(keyword).returning();
    return newKeyword;
  }

  async markKeywordAsUsed(id: string): Promise<void> {
    await db.update(keywordSuggestions)
      .set({ used: true })
      .where(eq(keywordSuggestions.id, id));
  }

  async deleteKeywordSuggestion(id: string): Promise<boolean> {
    await db.delete(keywordSuggestions).where(eq(keywordSuggestions.id, id));
    return true;
  }

  async getArticleStats(): Promise<{ totalArticles: number; publishedArticles: number; draftArticles: number; scheduledArticles: number; totalViews: number }> {
    const allArticles = await db.select().from(articles);
    
    return {
      totalArticles: allArticles.length,
      publishedArticles: allArticles.filter((a: Article) => a.status === "published").length,
      draftArticles: allArticles.filter((a: Article) => a.status === "draft").length,
      scheduledArticles: allArticles.filter((a: Article) => a.status === "scheduled").length,
      totalViews: allArticles.reduce((sum: number, a: Article) => sum + (a.views || 0), 0),
    };
  }

  // Analytics - Sessions
  async createSession(session: InsertSession): Promise<Session> {
    const [newSession] = await db.insert(sessions).values(session).returning();
    return newSession;
  }

  async getSession(id: string): Promise<Session | undefined> {
    const [session] = await db.select().from(sessions).where(eq(sessions.id, id));
    return session;
  }

  async getSessionByVisitorId(visitorId: string): Promise<Session | undefined> {
    const [session] = await db.select()
      .from(sessions)
      .where(eq(sessions.visitorId, visitorId))
      .orderBy(desc(sessions.lastSeen))
      .limit(1);
    return session;
  }

  async updateSessionLastSeen(id: string): Promise<void> {
    await db.update(sessions)
      .set({ lastSeen: new Date() })
      .where(eq(sessions.id, id));
  }

  async updateSessionAttribution(id: string, attrs: { utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null; utmContent?: string | null; utmTerm?: string | null }): Promise<void> {
    const updates: Record<string, unknown> = {};
    if (attrs.utmSource) updates.utmSource = attrs.utmSource;
    if (attrs.utmMedium) updates.utmMedium = attrs.utmMedium;
    if (attrs.utmCampaign) updates.utmCampaign = attrs.utmCampaign;
    if (attrs.utmContent) updates.utmContent = attrs.utmContent;
    if (attrs.utmTerm) updates.utmTerm = attrs.utmTerm;
    if (Object.keys(updates).length > 0) {
      await db.update(sessions).set(updates).where(eq(sessions.id, id));
    }
  }

  // Analytics - Page Views
  async createPageView(pageView: InsertPageView): Promise<PageView> {
    const [newPageView] = await db.insert(pageViews).values(pageView).returning();
    return newPageView;
  }

  async getPageViews(options?: { startDate?: Date; endDate?: Date; limit?: number }): Promise<PageView[]> {
    let query = db.select().from(pageViews);
    const conditions = [];
    
    if (options?.startDate) {
      conditions.push(gte(pageViews.createdAt, options.startDate));
    }
    if (options?.endDate) {
      conditions.push(lte(pageViews.createdAt, options.endDate));
    }
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as typeof query;
    }
    
    query = query.orderBy(desc(pageViews.createdAt)) as typeof query;
    
    if (options?.limit) {
      query = query.limit(options.limit) as typeof query;
    }
    
    return query;
  }

  // Analytics - Conversions
  async createConversion(conversion: InsertConversion): Promise<Conversion> {
    const [newConversion] = await db.insert(conversions).values(conversion).returning();
    return newConversion;
  }

  async getConversions(options?: { startDate?: Date; endDate?: Date }): Promise<Conversion[]> {
    let query = db.select().from(conversions);
    const conditions = [];
    
    if (options?.startDate) {
      conditions.push(gte(conversions.createdAt, options.startDate));
    }
    if (options?.endDate) {
      conditions.push(lte(conversions.createdAt, options.endDate));
    }
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as typeof query;
    }
    
    return query.orderBy(desc(conversions.createdAt));
  }

  // Analytics - Overview
  async getAnalyticsOverview(days: number = 30): Promise<{
    totalPageViews: number;
    uniqueVisitors: number;
    totalConversions: number;
    conversionRate: number;
    topSources: { source: string; count: number }[];
    topPages: { url: string; count: number }[];
  }> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const allPageViews = await this.getPageViews({ startDate });
    const allConversions = await this.getConversions({ startDate });
    
    const uniqueVisitors = new Set(allPageViews.map(pv => pv.visitorId)).size;
    
    // Top sources from sessions
    const allSessions = await db.select().from(sessions)
      .where(gte(sessions.firstSeen, startDate));
    
    const sourceCounts: Record<string, number> = {};
    allSessions.forEach(s => {
      const source = s.utmSource || s.referrer || "direct";
      sourceCounts[source] = (sourceCounts[source] || 0) + 1;
    });
    
    const topSources = Object.entries(sourceCounts)
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Top pages
    const pageCounts: Record<string, number> = {};
    allPageViews.forEach(pv => {
      pageCounts[pv.url] = (pageCounts[pv.url] || 0) + 1;
    });
    
    const topPages = Object.entries(pageCounts)
      .map(([url, count]) => ({ url, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const conversionRate = uniqueVisitors > 0 
      ? (allConversions.length / uniqueVisitors) * 100 
      : 0;

    return {
      totalPageViews: allPageViews.length,
      uniqueVisitors,
      totalConversions: allConversions.length,
      conversionRate: Math.round(conversionRate * 100) / 100,
      topSources,
      topPages,
    };
  }

  // Page SEO
  async getPageSeo(path: string): Promise<PageSeo | undefined> {
    const [seo] = await db.select().from(pageSeo).where(eq(pageSeo.path, path));
    return seo;
  }

  async getAllPageSeo(): Promise<PageSeo[]> {
    return db.select().from(pageSeo).orderBy(pageSeo.path);
  }

  async upsertPageSeo(seo: InsertPageSeo): Promise<PageSeo> {
    const existing = await this.getPageSeo(seo.path);
    if (existing) {
      const [updated] = await db.update(pageSeo)
        .set({ ...seo, updatedAt: new Date() })
        .where(eq(pageSeo.path, seo.path))
        .returning();
      return updated;
    }
    const [newSeo] = await db.insert(pageSeo).values(seo).returning();
    return newSeo;
  }

  // Orders
  async createOrder(order: InsertOrder): Promise<Order> {
    const [newOrder] = await db.insert(orders).values(order).returning();
    return newOrder;
  }

  async getOrders(options?: { limit?: number; startDate?: Date }): Promise<Order[]> {
    const conditions = [];
    if (options?.startDate) {
      conditions.push(gte(orders.createdAt, options.startDate));
    }
    
    const query = db.select().from(orders);
    if (conditions.length > 0) {
      return query.where(and(...conditions)).orderBy(desc(orders.createdAt)).limit(options?.limit || 100);
    }
    return query.orderBy(desc(orders.createdAt)).limit(options?.limit || 100);
  }

  async getOrderById(id: string): Promise<Order | undefined> {
    const [order] = await db.select().from(orders).where(eq(orders.id, id));
    return order;
  }

  async updateOrderStatus(id: string, status: string): Promise<Order | undefined> {
    const [updated] = await db.update(orders).set({ status }).where(eq(orders.id, id)).returning();
    return updated;
  }

  async getOrderStats(days: number = 30): Promise<{
    totalOrders: number;
    completedOrders: number;
    failedOrders: number;
    totalRevenue: number;
    averageOrderValue: number;
    ordersBySource: { source: string; count: number; revenue: number }[];
    ordersByStatus: { status: string; count: number }[];
  }> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const allOrders = await this.getOrders({ startDate });
    
    const completedOrders = allOrders.filter(o => o.status === "completed");
    const failedOrders = allOrders.filter(o => o.status === "failed");
    const totalRevenue = completedOrders.reduce((sum, o) => sum + (o.orderValue || 0), 0);
    const averageOrderValue = completedOrders.length > 0 ? totalRevenue / completedOrders.length : 0;

    const sourceStats: Record<string, { count: number; revenue: number }> = {};
    allOrders.forEach(order => {
      const source = order.utmSource || "direct";
      if (!sourceStats[source]) {
        sourceStats[source] = { count: 0, revenue: 0 };
      }
      sourceStats[source].count++;
      if (order.status === "completed") {
        sourceStats[source].revenue += order.orderValue || 0;
      }
    });

    const statusCounts: Record<string, number> = {};
    allOrders.forEach(order => {
      const status = order.status || "pending";
      statusCounts[status] = (statusCounts[status] || 0) + 1;
    });

    return {
      totalOrders: allOrders.length,
      completedOrders: completedOrders.length,
      failedOrders: failedOrders.length,
      totalRevenue,
      averageOrderValue: Math.round(averageOrderValue),
      ordersBySource: Object.entries(sourceStats)
        .map(([source, data]) => ({ source, ...data }))
        .sort((a, b) => b.count - a.count),
      ordersByStatus: Object.entries(statusCounts)
        .map(([status, count]) => ({ status, count }))
        .sort((a, b) => b.count - a.count),
    };
  }

  // Funnel Events
  async createFunnelEvent(event: InsertFunnelEvent): Promise<FunnelEvent> {
    const [newEvent] = await db.insert(funnelEvents).values(event).returning();
    return newEvent;
  }

  async getFunnelStats(days: number = 30): Promise<{
    landing: number;
    productView: number;
    checkoutStart: number;
    checkoutComplete: number;
    dropOffRates: { step: string; rate: number }[];
  }> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const events = await db.select().from(funnelEvents)
      .where(gte(funnelEvents.createdAt, startDate));

    const stepCounts = {
      landing: events.filter(e => e.step === "landing").length,
      productView: events.filter(e => e.step === "product_view").length,
      checkoutStart: events.filter(e => e.step === "checkout_start").length,
      checkoutComplete: events.filter(e => e.step === "checkout_complete").length,
    };

    const dropOffRates = [
      { 
        step: "Landing → Produkt", 
        rate: stepCounts.landing > 0 ? Math.round((1 - stepCounts.productView / stepCounts.landing) * 100) : 0 
      },
      { 
        step: "Produkt → Bestilling", 
        rate: stepCounts.productView > 0 ? Math.round((1 - stepCounts.checkoutStart / stepCounts.productView) * 100) : 0 
      },
      { 
        step: "Bestilling → Fullført", 
        rate: stepCounts.checkoutStart > 0 ? Math.round((1 - stepCounts.checkoutComplete / stepCounts.checkoutStart) * 100) : 0 
      },
    ];

    return { ...stepCounts, dropOffRates };
  }

  // Keyword Rankings
  async createKeywordRanking(ranking: InsertKeywordRanking): Promise<KeywordRanking> {
    const [newRanking] = await db.insert(keywordRankings).values(ranking).returning();
    return newRanking;
  }

  async getKeywordRankings(): Promise<KeywordRanking[]> {
    return db.select().from(keywordRankings).orderBy(desc(keywordRankings.checkedAt));
  }

  async getKeywordRankingHistory(keyword: string, days: number = 30): Promise<KeywordRanking[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    
    return db.select().from(keywordRankings)
      .where(and(
        eq(keywordRankings.keyword, keyword),
        gte(keywordRankings.checkedAt, startDate)
      ))
      .orderBy(desc(keywordRankings.checkedAt));
  }

  // AI Recommendations
  async createAiRecommendation(rec: InsertAiRecommendation): Promise<AiRecommendation> {
    const [newRec] = await db.insert(aiRecommendations).values(rec).returning();
    return newRec;
  }

  async getAiRecommendations(section?: string): Promise<AiRecommendation[]> {
    if (section) {
      return db.select().from(aiRecommendations)
        .where(and(
          eq(aiRecommendations.section, section),
          eq(aiRecommendations.status, "pending")
        ))
        .orderBy(desc(aiRecommendations.createdAt));
    }
    return db.select().from(aiRecommendations)
      .where(eq(aiRecommendations.status, "pending"))
      .orderBy(desc(aiRecommendations.createdAt));
  }

  async updateAiRecommendationStatus(id: string, status: string): Promise<AiRecommendation | undefined> {
    const [updated] = await db.update(aiRecommendations)
      .set({ status, appliedAt: status === "applied" ? new Date() : null })
      .where(eq(aiRecommendations.id, id))
      .returning();
    return updated;
  }

  async dismissAiRecommendation(id: string): Promise<void> {
    await db.update(aiRecommendations)
      .set({ status: "dismissed" })
      .where(eq(aiRecommendations.id, id));
  }

  // Article SEO Analysis
  async createArticleSeoAnalysis(analysis: InsertArticleSeoAnalysis): Promise<ArticleSeoAnalysis> {
    const existing = analysis.articleId ? await this.getArticleSeoAnalysis(analysis.articleId) : null;
    if (existing) {
      const [updated] = await db.update(articleSeoAnalysis)
        .set({ ...analysis, analyzedAt: new Date() })
        .where(eq(articleSeoAnalysis.articleId, analysis.articleId!))
        .returning();
      return updated;
    }
    const [newAnalysis] = await db.insert(articleSeoAnalysis).values(analysis).returning();
    return newAnalysis;
  }

  async getArticleSeoAnalysis(articleId: string): Promise<ArticleSeoAnalysis | undefined> {
    const [analysis] = await db.select().from(articleSeoAnalysis)
      .where(eq(articleSeoAnalysis.articleId, articleId));
    return analysis;
  }

  async getAllArticleSeoAnalyses(): Promise<ArticleSeoAnalysis[]> {
    return db.select().from(articleSeoAnalysis).orderBy(desc(articleSeoAnalysis.analyzedAt));
  }

  // Media Assets
  async getMediaAssets(options?: { type?: string; search?: string; limit?: number }): Promise<MediaAsset[]> {
    let query = db.select().from(mediaAssets);
    
    const conditions = [];
    if (options?.type && options.type !== "all") {
      conditions.push(eq(mediaAssets.type, options.type));
    }
    if (options?.search) {
      conditions.push(or(
        ilike(mediaAssets.filename, `%${options.search}%`),
        ilike(mediaAssets.title, `%${options.search}%`),
        ilike(mediaAssets.altText, `%${options.search}%`)
      ));
    }
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as typeof query;
    }
    
    query = query.orderBy(desc(mediaAssets.createdAt)) as typeof query;
    
    if (options?.limit) {
      query = query.limit(options.limit) as typeof query;
    }
    
    return query;
  }

  async getMediaAssetById(id: string): Promise<MediaAsset | undefined> {
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
    return asset;
  }

  async createMediaAsset(asset: InsertMediaAsset): Promise<MediaAsset> {
    const [newAsset] = await db.insert(mediaAssets).values(asset).returning();
    return newAsset;
  }

  async updateMediaAsset(id: string, data: Partial<InsertMediaAsset>): Promise<MediaAsset | undefined> {
    const [updated] = await db.update(mediaAssets)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(mediaAssets.id, id))
      .returning();
    return updated;
  }

  async deleteMediaAsset(id: string): Promise<boolean> {
    await db.delete(mediaAssets).where(eq(mediaAssets.id, id));
    return true;
  }

  // Media Usage Tracking
  async getMediaUsage(mediaAssetId: string): Promise<MediaUsage[]> {
    return db.select()
      .from(mediaUsage)
      .where(eq(mediaUsage.mediaAssetId, mediaAssetId))
      .orderBy(desc(mediaUsage.createdAt));
  }

  async trackMediaUsage(usage: InsertMediaUsage): Promise<MediaUsage> {
    const existing = await db.select()
      .from(mediaUsage)
      .where(and(
        eq(mediaUsage.mediaAssetId, usage.mediaAssetId),
        eq(mediaUsage.entityId, usage.entityId),
        eq(mediaUsage.entityType, usage.entityType)
      ));
    
    if (existing.length > 0) {
      return existing[0];
    }

    const [created] = await db.insert(mediaUsage).values(usage).returning();
    return created;
  }

  async removeMediaUsage(mediaAssetId: string, entityId: string, entityType: string): Promise<boolean> {
    await db.delete(mediaUsage).where(
      and(
        eq(mediaUsage.mediaAssetId, mediaAssetId),
        eq(mediaUsage.entityId, entityId),
        eq(mediaUsage.entityType, entityType)
      )
    );
    return true;
  }

  async getMediaUsedIn(entityId: string, entityType: string): Promise<MediaAsset[]> {
    const usages = await db.select()
      .from(mediaUsage)
      .where(and(
        eq(mediaUsage.entityId, entityId),
        eq(mediaUsage.entityType, entityType)
      ));
    
    if (usages.length === 0) return [];

    const assetIds = usages.map(u => u.mediaAssetId);
    return db.select()
      .from(mediaAssets)
      .where(sql`${mediaAssets.id} = ANY(${assetIds})`);
  }

  // Media Renditions
  async getMediaRenditions(mediaAssetId: string): Promise<MediaRendition[]> {
    return db.select()
      .from(mediaRenditions)
      .where(eq(mediaRenditions.mediaAssetId, mediaAssetId))
      .orderBy(mediaRenditions.name);
  }

  async createMediaRendition(rendition: InsertMediaRendition): Promise<MediaRendition> {
    const [created] = await db.insert(mediaRenditions).values(rendition).returning();
    return created;
  }

  async deleteMediaRenditions(mediaAssetId: string): Promise<boolean> {
    await db.delete(mediaRenditions).where(eq(mediaRenditions.mediaAssetId, mediaAssetId));
    return true;
  }

  // Structured Data
  async getStructuredData(options?: { pageType?: string; pagePath?: string }): Promise<StructuredData[]> {
    let query = db.select().from(structuredData);
    
    const conditions = [];
    if (options?.pageType) {
      conditions.push(eq(structuredData.pageType, options.pageType));
    }
    if (options?.pagePath) {
      conditions.push(eq(structuredData.pagePath, options.pagePath));
    }
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as typeof query;
    }
    
    return query.orderBy(desc(structuredData.createdAt));
  }

  async getStructuredDataById(id: string): Promise<StructuredData | undefined> {
    const [data] = await db.select().from(structuredData).where(eq(structuredData.id, id));
    return data;
  }

  async createStructuredData(data: InsertStructuredData): Promise<StructuredData> {
    const [newData] = await db.insert(structuredData).values(data).returning();
    return newData;
  }

  async updateStructuredData(id: string, data: Partial<InsertStructuredData>): Promise<StructuredData | undefined> {
    const [updated] = await db.update(structuredData)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(structuredData.id, id))
      .returning();
    return updated;
  }

  async deleteStructuredData(id: string): Promise<boolean> {
    await db.delete(structuredData).where(eq(structuredData.id, id));
    return true;
  }

  // Content Schedules
  async getContentSchedules(): Promise<ContentSchedule[]> {
    return db.select().from(contentSchedules).orderBy(desc(contentSchedules.createdAt));
  }

  async getContentScheduleById(id: string): Promise<ContentSchedule | undefined> {
    const [schedule] = await db.select().from(contentSchedules).where(eq(contentSchedules.id, id));
    return schedule;
  }

  async getDueSchedules(): Promise<ContentSchedule[]> {
    const now = new Date();
    return db.select().from(contentSchedules)
      .where(and(
        eq(contentSchedules.isActive, true),
        lte(contentSchedules.nextRunAt, now)
      ));
  }

  async createContentSchedule(schedule: InsertContentSchedule): Promise<ContentSchedule> {
    const [newSchedule] = await db.insert(contentSchedules).values(schedule).returning();
    return newSchedule;
  }

  async updateContentSchedule(id: string, schedule: Partial<InsertContentSchedule>): Promise<ContentSchedule | undefined> {
    const [updated] = await db.update(contentSchedules)
      .set({ ...schedule, updatedAt: new Date() })
      .where(eq(contentSchedules.id, id))
      .returning();
    return updated;
  }

  async deleteContentSchedule(id: string): Promise<boolean> {
    await db.delete(contentSchedules).where(eq(contentSchedules.id, id));
    return true;
  }

  async updateScheduleNextRun(id: string, nextRunAt: Date, lastRunAt?: Date): Promise<void> {
    const updateData: Record<string, Date> = { nextRunAt, updatedAt: new Date() };
    if (lastRunAt) {
      updateData.lastRunAt = lastRunAt;
    }
    await db.update(contentSchedules)
      .set(updateData)
      .where(eq(contentSchedules.id, id));
  }

  // Schedule Runs
  async createScheduleRun(run: InsertScheduleRun): Promise<ScheduleRun> {
    const [newRun] = await db.insert(scheduleRuns).values(run).returning();
    return newRun;
  }

  async updateScheduleRun(id: string, data: Partial<InsertScheduleRun>): Promise<ScheduleRun | undefined> {
    const [updated] = await db.update(scheduleRuns)
      .set(data)
      .where(eq(scheduleRuns.id, id))
      .returning();
    return updated;
  }

  async getScheduleRuns(scheduleId?: string, limit: number = 50): Promise<ScheduleRun[]> {
    let query = db.select().from(scheduleRuns);
    
    if (scheduleId) {
      query = query.where(eq(scheduleRuns.scheduleId, scheduleId)) as typeof query;
    }
    
    return query.orderBy(desc(scheduleRuns.startedAt)).limit(limit);
  }

  // Article Versions
  async getArticleVersions(articleId: string): Promise<ArticleVersion[]> {
    return db.select().from(articleVersions)
      .where(eq(articleVersions.articleId, articleId))
      .orderBy(desc(articleVersions.versionNumber));
  }

  async createArticleVersion(version: InsertArticleVersion): Promise<ArticleVersion> {
    const [newVersion] = await db.insert(articleVersions).values(version).returning();
    return newVersion;
  }

  async getLatestVersionNumber(articleId: string): Promise<number> {
    const versions = await db.select({ versionNumber: articleVersions.versionNumber })
      .from(articleVersions)
      .where(eq(articleVersions.articleId, articleId))
      .orderBy(desc(articleVersions.versionNumber))
      .limit(1);
    return versions.length > 0 ? versions[0].versionNumber : 0;
  }

  async getArticleVersionById(id: string): Promise<ArticleVersion | undefined> {
    const [version] = await db.select().from(articleVersions).where(eq(articleVersions.id, id));
    return version;
  }

  // Redirects
  async getRedirects(options?: { isActive?: boolean; limit?: number }): Promise<Redirect[]> {
    let query = db.select().from(redirects);
    
    if (options?.isActive !== undefined) {
      query = query.where(eq(redirects.isActive, options.isActive)) as typeof query;
    }
    
    return query.orderBy(desc(redirects.createdAt)).limit(options?.limit || 100);
  }

  async getRedirectByFromPath(fromPath: string): Promise<Redirect | undefined> {
    const normalizedPath = fromPath.startsWith('/') ? fromPath : `/${fromPath}`;
    const [redirect] = await db.select().from(redirects)
      .where(and(
        eq(redirects.fromPath, normalizedPath),
        eq(redirects.isActive, true)
      ));
    return redirect;
  }

  async createRedirect(redirect: InsertRedirect): Promise<Redirect> {
    const normalizedRedirect = {
      ...redirect,
      fromPath: redirect.fromPath.startsWith('/') ? redirect.fromPath : `/${redirect.fromPath}`,
      toPath: redirect.toPath.startsWith('/') ? redirect.toPath : `/${redirect.toPath}`,
    };
    const [newRedirect] = await db.insert(redirects).values(normalizedRedirect).returning();
    return newRedirect;
  }

  async updateRedirect(id: string, data: Partial<InsertRedirect>): Promise<Redirect | undefined> {
    const updateData: any = { ...data, updatedAt: new Date() };
    if (data.fromPath) {
      updateData.fromPath = data.fromPath.startsWith('/') ? data.fromPath : `/${data.fromPath}`;
    }
    if (data.toPath) {
      updateData.toPath = data.toPath.startsWith('/') ? data.toPath : `/${data.toPath}`;
    }
    const [updated] = await db.update(redirects)
      .set(updateData)
      .where(eq(redirects.id, id))
      .returning();
    return updated;
  }

  async deleteRedirect(id: string): Promise<boolean> {
    const result = await db.delete(redirects).where(eq(redirects.id, id));
    return true;
  }

  async incrementRedirectHitCount(id: string): Promise<void> {
    await db.update(redirects)
      .set({ 
        hitCount: sql`${redirects.hitCount} + 1`,
        lastHitAt: new Date()
      })
      .where(eq(redirects.id, id));
  }

  async createAutoRedirect(fromPath: string, toPath: string, articleId?: string, categoryId?: string): Promise<Redirect> {
    const normalizedFrom = fromPath.startsWith('/') ? fromPath : `/${fromPath}`;
    const normalizedTo = toPath.startsWith('/') ? toPath : `/${toPath}`;
    
    // Check if redirect already exists
    const existing = await db.select().from(redirects)
      .where(eq(redirects.fromPath, normalizedFrom));
    
    if (existing.length > 0) {
      // Update existing redirect to point to new destination
      const [updated] = await db.update(redirects)
        .set({ 
          toPath: normalizedTo, 
          updatedAt: new Date(),
          articleId: articleId || existing[0].articleId,
          categoryId: categoryId || existing[0].categoryId
        })
        .where(eq(redirects.id, existing[0].id))
        .returning();
      return updated;
    }
    
    // Create new redirect
    const [newRedirect] = await db.insert(redirects).values({
      fromPath: normalizedFrom,
      toPath: normalizedTo,
      statusCode: 301,
      isActive: true,
      articleId,
      categoryId,
      createdBy: 'auto'
    }).returning();
    return newRedirect;
  }

  // AI Audit Logs
  async createAiAuditLog(log: InsertAiAuditLog): Promise<AiAuditLog> {
    const [created] = await db.insert(aiAuditLogs).values(log).returning();
    return created;
  }

  async getAiAuditLogs(options?: { articleId?: string; limit?: number }): Promise<AiAuditLog[]> {
    let query = db.select().from(aiAuditLogs);
    
    if (options?.articleId) {
      query = query.where(eq(aiAuditLogs.articleId, options.articleId)) as typeof query;
    }
    
    return query.orderBy(desc(aiAuditLogs.createdAt)).limit(options?.limit || 50);
  }

  async markAuditLogApplied(id: string): Promise<void> {
    await db.update(aiAuditLogs)
      .set({ wasApplied: true })
      .where(eq(aiAuditLogs.id, id));
  }

  // Newsletter
  async getNewsletterSubscribers(options?: { status?: string; limit?: number; offset?: number }): Promise<NewsletterSubscriber[]> {
    let query = db.select().from(newsletterSubscribers);
    
    if (options?.status) {
      query = query.where(eq(newsletterSubscribers.status, options.status)) as typeof query;
    }
    
    query = query.orderBy(desc(newsletterSubscribers.createdAt)) as typeof query;
    
    if (options?.limit) {
      query = query.limit(options.limit) as typeof query;
    }
    if (options?.offset) {
      query = query.offset(options.offset) as typeof query;
    }
    
    return query;
  }

  async getNewsletterSubscriberByEmail(email: string): Promise<NewsletterSubscriber | undefined> {
    const [subscriber] = await db.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.email, email.toLowerCase()));
    return subscriber;
  }

  async createNewsletterSubscriber(subscriber: InsertNewsletterSubscriber): Promise<NewsletterSubscriber> {
    const [created] = await db.insert(newsletterSubscribers).values({
      ...subscriber,
      email: subscriber.email.toLowerCase(),
    }).returning();
    return created;
  }

  async updateNewsletterSubscriber(id: string, subscriber: Partial<InsertNewsletterSubscriber>): Promise<NewsletterSubscriber | undefined> {
    const [updated] = await db.update(newsletterSubscribers)
      .set({ ...subscriber, updatedAt: new Date() })
      .where(eq(newsletterSubscribers.id, id))
      .returning();
    return updated;
  }

  async deleteNewsletterSubscriber(id: string): Promise<boolean> {
    await db.delete(newsletterSubscribers).where(eq(newsletterSubscribers.id, id));
    return true;
  }

  async getNewsletterStats(): Promise<{ total: number; active: number; unsubscribed: number }> {
    const all = await db.select({ count: count() }).from(newsletterSubscribers);
    const active = await db.select({ count: count() }).from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.status, 'active'));
    const unsubscribed = await db.select({ count: count() }).from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.status, 'unsubscribed'));
    
    return {
      total: all[0]?.count || 0,
      active: active[0]?.count || 0,
      unsubscribed: unsubscribed[0]?.count || 0,
    };
  }

  // Article Templates
  async getArticleTemplates(): Promise<ArticleTemplate[]> {
    return db.select().from(articleTemplates).orderBy(desc(articleTemplates.usageCount));
  }

  async getArticleTemplateById(id: string): Promise<ArticleTemplate | undefined> {
    const [template] = await db.select().from(articleTemplates).where(eq(articleTemplates.id, id));
    return template;
  }

  async createArticleTemplate(template: InsertArticleTemplate): Promise<ArticleTemplate> {
    const [created] = await db.insert(articleTemplates).values(template).returning();
    return created;
  }

  async updateArticleTemplate(id: string, template: Partial<InsertArticleTemplate>): Promise<ArticleTemplate | undefined> {
    const [updated] = await db.update(articleTemplates)
      .set({ ...template, updatedAt: new Date() })
      .where(eq(articleTemplates.id, id))
      .returning();
    return updated;
  }

  async deleteArticleTemplate(id: string): Promise<boolean> {
    await db.delete(articleTemplates).where(eq(articleTemplates.id, id));
    return true;
  }

  async incrementTemplateUsage(id: string): Promise<void> {
    await db.update(articleTemplates)
      .set({ usageCount: sql`${articleTemplates.usageCount} + 1` })
      .where(eq(articleTemplates.id, id));
  }

  // Sites
  async getSites(): Promise<Site[]> {
    return db.select().from(sites).orderBy(desc(sites.createdAt));
  }

  async getSiteById(id: string): Promise<Site | undefined> {
    const [site] = await db.select().from(sites).where(eq(sites.id, id));
    return site;
  }

  async getSiteByName(name: string): Promise<Site | undefined> {
    const [site] = await db.select().from(sites).where(eq(sites.name, name));
    return site;
  }

  async createSite(site: InsertSite): Promise<Site> {
    const [created] = await db.insert(sites).values(site).returning();
    return created;
  }

  async updateSite(id: string, site: Partial<InsertSite>): Promise<Site | undefined> {
    const [updated] = await db.update(sites)
      .set({ ...site, updatedAt: new Date() })
      .where(eq(sites.id, id))
      .returning();
    return updated;
  }

  async deleteSite(id: string): Promise<boolean> {
    await db.delete(sites).where(eq(sites.id, id));
    return true;
  }

  // API Keys
  async getApiKeys(): Promise<ApiKey[]> {
    return db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
  }

  async getApiKeyById(id: string): Promise<ApiKey | undefined> {
    const [key] = await db.select().from(apiKeys).where(eq(apiKeys.id, id));
    return key;
  }

  async getApiKeyByHash(keyHash: string): Promise<ApiKey | undefined> {
    const [key] = await db.select().from(apiKeys).where(eq(apiKeys.keyHash, keyHash));
    return key;
  }

  async createApiKey(key: InsertApiKey): Promise<ApiKey> {
    const [created] = await db.insert(apiKeys).values(key).returning();
    return created;
  }

  async updateApiKey(id: string, key: Partial<InsertApiKey>): Promise<ApiKey | undefined> {
    const [updated] = await db.update(apiKeys)
      .set(key)
      .where(eq(apiKeys.id, id))
      .returning();
    return updated;
  }

  async updateApiKeyLastUsed(id: string): Promise<void> {
    await db.update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, id));
  }

  async deleteApiKey(id: string): Promise<boolean> {
    await db.delete(apiKeys).where(eq(apiKeys.id, id));
    return true;
  }

  // Webhooks
  async getWebhooks(): Promise<Webhook[]> {
    return db.select().from(webhooks).orderBy(desc(webhooks.createdAt));
  }

  async getWebhookById(id: string): Promise<Webhook | undefined> {
    const [webhook] = await db.select().from(webhooks).where(eq(webhooks.id, id));
    return webhook;
  }

  async getActiveWebhooksForEvent(event: string): Promise<Webhook[]> {
    return db.select().from(webhooks)
      .where(and(
        eq(webhooks.isActive, true),
        sql`${event} = ANY(${webhooks.events})`
      ));
  }

  async createWebhook(webhook: InsertWebhook): Promise<Webhook> {
    const [created] = await db.insert(webhooks).values(webhook).returning();
    return created;
  }

  async updateWebhook(id: string, webhook: Partial<InsertWebhook>): Promise<Webhook | undefined> {
    const [updated] = await db.update(webhooks)
      .set(webhook)
      .where(eq(webhooks.id, id))
      .returning();
    return updated;
  }

  async updateWebhookStatus(id: string, success: boolean): Promise<void> {
    if (success) {
      await db.update(webhooks)
        .set({ lastTriggeredAt: new Date(), failureCount: 0 })
        .where(eq(webhooks.id, id));
    } else {
      await db.update(webhooks)
        .set({ lastTriggeredAt: new Date(), failureCount: sql`${webhooks.failureCount} + 1` })
        .where(eq(webhooks.id, id));
    }
  }

  async deleteWebhook(id: string): Promise<boolean> {
    await db.delete(webhookDeliveries).where(eq(webhookDeliveries.webhookId, id));
    await db.delete(webhooks).where(eq(webhooks.id, id));
    return true;
  }

  // Webhook Deliveries
  async createWebhookDelivery(delivery: Omit<WebhookDelivery, 'id' | 'createdAt'>): Promise<WebhookDelivery> {
    const [created] = await db.insert(webhookDeliveries).values(delivery).returning();
    return created;
  }

  async getWebhookDeliveries(webhookId: string, limit: number = 50): Promise<WebhookDelivery[]> {
    return db.select().from(webhookDeliveries)
      .where(eq(webhookDeliveries.webhookId, webhookId))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(limit);
  }

  // Product Reviews
  async getProductReviews(options?: { status?: string; limit?: number }): Promise<ProductReview[]> {
    if (options?.status && options?.limit) {
      return db.select().from(productReviews)
        .where(eq(productReviews.status, options.status))
        .orderBy(desc(productReviews.createdAt))
        .limit(options.limit);
    }
    if (options?.status) {
      return db.select().from(productReviews)
        .where(eq(productReviews.status, options.status))
        .orderBy(desc(productReviews.createdAt));
    }
    if (options?.limit) {
      return db.select().from(productReviews)
        .orderBy(desc(productReviews.createdAt))
        .limit(options.limit);
    }
    return db.select().from(productReviews).orderBy(desc(productReviews.createdAt));
  }

  async getProductReviewById(id: string): Promise<ProductReview | undefined> {
    const [review] = await db.select().from(productReviews).where(eq(productReviews.id, id));
    return review;
  }

  async createProductReview(review: InsertProductReview): Promise<ProductReview> {
    const [created] = await db.insert(productReviews).values(review).returning();
    return created;
  }

  async updateProductReview(id: string, review: Partial<InsertProductReview>): Promise<ProductReview | undefined> {
    const [updated] = await db.update(productReviews)
      .set(review)
      .where(eq(productReviews.id, id))
      .returning();
    return updated;
  }

  async approveProductReview(id: string, rewardCode: string): Promise<ProductReview | undefined> {
    const [approved] = await db.update(productReviews)
      .set({
        status: 'approved',
        rewardCode: rewardCode,
        approvedAt: new Date(),
      })
      .where(eq(productReviews.id, id))
      .returning();
    return approved;
  }

  async rejectProductReview(id: string, reason: string): Promise<ProductReview | undefined> {
    const [rejected] = await db.update(productReviews)
      .set({
        status: 'rejected',
        rejectionReason: reason,
      })
      .where(eq(productReviews.id, id))
      .returning();
    return rejected;
  }

  async deleteProductReview(id: string): Promise<boolean> {
    await db.delete(reviewHelpfulVotes).where(eq(reviewHelpfulVotes.reviewId, id));
    await db.delete(productReviews).where(eq(productReviews.id, id));
    return true;
  }

  async voteReviewHelpful(reviewId: string, visitorId: string, isHelpful: boolean): Promise<void> {
    // Check if already voted
    const [existingVote] = await db.select().from(reviewHelpfulVotes)
      .where(and(
        eq(reviewHelpfulVotes.reviewId, reviewId),
        eq(reviewHelpfulVotes.visitorId, visitorId)
      ));

    if (existingVote) {
      // Update existing vote
      if (existingVote.isHelpful !== isHelpful) {
        await db.update(reviewHelpfulVotes)
          .set({ isHelpful })
          .where(eq(reviewHelpfulVotes.id, existingVote.id));
        
        // Update counts
        if (isHelpful) {
          await db.update(productReviews)
            .set({
              helpfulCount: sql`${productReviews.helpfulCount} + 1`,
              notHelpfulCount: sql`${productReviews.notHelpfulCount} - 1`
            })
            .where(eq(productReviews.id, reviewId));
        } else {
          await db.update(productReviews)
            .set({
              helpfulCount: sql`${productReviews.helpfulCount} - 1`,
              notHelpfulCount: sql`${productReviews.notHelpfulCount} + 1`
            })
            .where(eq(productReviews.id, reviewId));
        }
      }
    } else {
      // Create new vote
      await db.insert(reviewHelpfulVotes).values({
        reviewId,
        visitorId,
        isHelpful
      });
      
      // Update counts
      if (isHelpful) {
        await db.update(productReviews)
          .set({ helpfulCount: sql`${productReviews.helpfulCount} + 1` })
          .where(eq(productReviews.id, reviewId));
      } else {
        await db.update(productReviews)
          .set({ notHelpfulCount: sql`${productReviews.notHelpfulCount} + 1` })
          .where(eq(productReviews.id, reviewId));
      }
    }
  }

  async getReviewStats(): Promise<{
    totalReviews: number;
    approvedReviews: number;
    pendingReviews: number;
    averageRating: number;
    attributeAverages: {
      solbrunGlod: number;
      hudkvalitet: number;
      har: number;
      negler: number;
      generellEffekt: number;
    };
  }> {
    const allReviews = await db.select().from(productReviews);
    const approvedReviews = allReviews.filter(r => r.status === 'approved');
    const pendingReviews = allReviews.filter(r => r.status === 'pending');

    const avgRating = approvedReviews.length > 0
      ? approvedReviews.reduce((sum, r) => sum + r.rating, 0) / approvedReviews.length
      : 0;

    const getAvg = (field: keyof ProductReview) => {
      const values = approvedReviews.filter(r => r[field] !== null).map(r => r[field] as number);
      return values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    };

    return {
      totalReviews: allReviews.length,
      approvedReviews: approvedReviews.length,
      pendingReviews: pendingReviews.length,
      averageRating: Math.round(avgRating * 10) / 10,
      attributeAverages: {
        solbrunGlod: Math.round(getAvg('solbrunGlod') * 10) / 10,
        hudkvalitet: Math.round(getAvg('hudkvalitet') * 10) / 10,
        har: Math.round(getAvg('har') * 10) / 10,
        negler: Math.round(getAvg('negler') * 10) / 10,
        generellEffekt: Math.round(getAvg('generellEffekt') * 10) / 10,
      }
    };
  }

  // Video Reviews
  async getVideoReviews(options?: { status?: string; limit?: number }): Promise<VideoReview[]> {
    if (options?.status && options?.limit) {
      return db.select().from(videoReviews)
        .where(eq(videoReviews.status, options.status))
        .orderBy(desc(videoReviews.createdAt))
        .limit(options.limit);
    }
    if (options?.status) {
      return db.select().from(videoReviews)
        .where(eq(videoReviews.status, options.status))
        .orderBy(desc(videoReviews.createdAt));
    }
    if (options?.limit) {
      return db.select().from(videoReviews)
        .orderBy(desc(videoReviews.createdAt))
        .limit(options.limit);
    }
    return db.select().from(videoReviews).orderBy(desc(videoReviews.createdAt));
  }

  async getVideoReviewById(id: string): Promise<VideoReview | undefined> {
    const [review] = await db.select().from(videoReviews).where(eq(videoReviews.id, id));
    return review;
  }

  async createVideoReview(review: InsertVideoReview): Promise<VideoReview> {
    const [created] = await db.insert(videoReviews).values(review).returning();
    return created;
  }

  async updateVideoReview(id: string, review: Partial<InsertVideoReview>): Promise<VideoReview | undefined> {
    const [updated] = await db.update(videoReviews)
      .set(review)
      .where(eq(videoReviews.id, id))
      .returning();
    return updated;
  }

  async approveVideoReview(id: string, giftCardCode: string): Promise<VideoReview | undefined> {
    const [approved] = await db.update(videoReviews)
      .set({
        status: 'approved',
        giftCardCode: giftCardCode,
        approvedAt: new Date(),
      })
      .where(eq(videoReviews.id, id))
      .returning();
    return approved;
  }

  async rejectVideoReview(id: string, reason: string): Promise<VideoReview | undefined> {
    const [rejected] = await db.update(videoReviews)
      .set({
        status: 'rejected',
        rejectionReason: reason,
      })
      .where(eq(videoReviews.id, id))
      .returning();
    return rejected;
  }

  async deleteVideoReview(id: string): Promise<boolean> {
    await db.delete(videoReviews).where(eq(videoReviews.id, id));
    return true;
  }

  async markProductReviewRewardSent(id: string): Promise<ProductReview | undefined> {
    const [updated] = await db.update(productReviews)
      .set({
        rewardSent: true,
        rewardSentAt: new Date(),
      })
      .where(eq(productReviews.id, id))
      .returning();
    return updated;
  }

  async markVideoReviewGiftSent(id: string): Promise<VideoReview | undefined> {
    const [updated] = await db.update(videoReviews)
      .set({
        giftCardSent: true,
        giftCardSentAt: new Date(),
      })
      .where(eq(videoReviews.id, id))
      .returning();
    return updated;
  }

  async getContentProposals(options?: { status?: string; limit?: number }): Promise<ContentProposal[]> {
    const conditions = [];
    if (options?.status) {
      conditions.push(eq(contentProposals.status, options.status));
    }
    const query = db.select().from(contentProposals);
    if (conditions.length > 0) {
      return query.where(and(...conditions)).orderBy(desc(contentProposals.createdAt)).limit(options?.limit || 100);
    }
    return query.orderBy(desc(contentProposals.createdAt)).limit(options?.limit || 100);
  }

  async getContentProposalById(id: string): Promise<ContentProposal | undefined> {
    const [proposal] = await db.select().from(contentProposals).where(eq(contentProposals.id, id));
    return proposal;
  }

  async createContentProposal(proposal: InsertContentProposal): Promise<ContentProposal> {
    const [created] = await db.insert(contentProposals).values(proposal).returning();
    return created;
  }

  async updateContentProposal(id: string, data: Partial<InsertContentProposal>): Promise<ContentProposal | undefined> {
    const [updated] = await db.update(contentProposals)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(contentProposals.id, id))
      .returning();
    return updated;
  }

  async deleteContentProposal(id: string): Promise<boolean> {
    await db.delete(contentProposals).where(eq(contentProposals.id, id));
    return true;
  }

  async getContentProposalsByDateRange(start: Date, end: Date): Promise<ContentProposal[]> {
    return db.select().from(contentProposals)
      .where(and(
        gte(contentProposals.scheduledDate, start),
        lte(contentProposals.scheduledDate, end)
      ))
      .orderBy(contentProposals.scheduledDate);
  }

  async getPipelineSettings(): Promise<PipelineSettings | undefined> {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    return settings;
  }

  async upsertPipelineSettings(settings: Partial<PipelineSettings>): Promise<PipelineSettings> {
    const existing = await this.getPipelineSettings();
    if (existing) {
      const [updated] = await db.update(pipelineSettings)
        .set({ ...settings, updatedAt: new Date() })
        .where(eq(pipelineSettings.id, existing.id))
        .returning();
      return updated;
    }
    const [created] = await db.insert(pipelineSettings)
      .values({ ...settings } as any)
      .returning();
    return created;
  }
}

export const storage = new DatabaseStorage();
