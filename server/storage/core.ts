import { db } from "../db";
import { eq, ne, desc, and, gte, lte, sql, count, ilike, or, inArray, isNull } from "drizzle-orm";
import {
  type User, type InsertUser, users,
  type Category, type InsertCategory, categories,
  type Article, type InsertArticle, type ArticleSummary, articles,
  type KeywordSuggestion, type InsertKeywordSuggestion, keywordSuggestions,
  type Session, type InsertSession, sessions,
  type PageView, type InsertPageView, pageViews,
  type Conversion, type InsertConversion, conversions,
  type PageSeo, type InsertPageSeo, pageSeo,
  type KeywordRanking, type InsertKeywordRanking, keywordRankings,
  type AiRecommendation, type InsertAiRecommendation, aiRecommendations,
  type ArticleSeoAnalysis, type InsertArticleSeoAnalysis, articleSeoAnalysis,
} from "@shared/schema";

export async function getUser(id: string): Promise<User | undefined> {
  const [user] = await db.select().from(users).where(eq(users.id, id));
  return user;
}

export async function getUserByUsername(username: string): Promise<User | undefined> {
  const [user] = await db.select().from(users).where(eq(users.username, username));
  return user;
}

export async function createUser(insertUser: InsertUser): Promise<User> {
  const [user] = await db.insert(users).values(insertUser).returning();
  return user;
}

export async function getCategories(): Promise<Category[]> {
  return db.select().from(categories).orderBy(categories.sortOrder, categories.name);
}

export async function getCategoryBySlug(slug: string): Promise<Category | undefined> {
  const [category] = await db.select().from(categories).where(eq(categories.slug, slug));
  return category;
}

export async function getCategoryById(id: string): Promise<Category | undefined> {
  const [category] = await db.select().from(categories).where(eq(categories.id, id));
  return category;
}

export async function getChildCategories(parentId: string): Promise<Category[]> {
  return db.select().from(categories)
    .where(eq(categories.parentId, parentId))
    .orderBy(categories.sortOrder, categories.name);
}

export async function getTopLevelCategories(): Promise<Category[]> {
  return db.select().from(categories)
    .where(sql`${categories.parentId} IS NULL`)
    .orderBy(categories.sortOrder, categories.name);
}

export async function createCategory(category: InsertCategory): Promise<Category> {
  const [newCategory] = await db.insert(categories).values(category).returning();
  return newCategory;
}

export async function updateCategory(id: string, category: Partial<InsertCategory>): Promise<Category | undefined> {
  const [updated] = await db.update(categories).set(category).where(eq(categories.id, id)).returning();
  return updated;
}

export async function deleteCategory(id: string): Promise<boolean> {
  const result = await db.delete(categories).where(eq(categories.id, id));
  return true;
}

export async function getArticles(options?: { status?: string; categoryId?: string; limit?: number; includeDeleted?: boolean }): Promise<Article[]> {
  let query = db.select().from(articles);
  
  const conditions = [];
  if (!options?.includeDeleted) {
    conditions.push(sql`${articles.deletedAt} IS NULL`);
  }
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

const articleSummaryColumns = {
  id: articles.id,
  title: articles.title,
  slug: articles.slug,
  status: articles.status,
  excerpt: articles.excerpt,
  publishedAt: articles.publishedAt,
  views: articles.views,
  categoryId: articles.categoryId,
  featuredImageUrl: articles.featuredImageUrl,
  featuredImageAlt: articles.featuredImageAlt,
  authorId: articles.authorId,
  createdAt: articles.createdAt,
  updatedAt: articles.updatedAt,
  keywords: articles.keywords,
  metaTitle: articles.metaTitle,
  metaDescription: articles.metaDescription,
  imageStatus: articles.imageStatus,
  deletedAt: articles.deletedAt,
  scheduledAt: articles.scheduledAt,
  unpublishAt: articles.unpublishAt,
  seoScore: articles.seoScore,
  readabilityScore: articles.readabilityScore,
  aiQualityScore: articles.aiQualityScore,
  sourceArticleId: articles.sourceArticleId,
};

export async function getArticlesSummary(options?: { status?: string; categoryId?: string; limit?: number; includeDeleted?: boolean }): Promise<ArticleSummary[]> {
  let query = db.select(articleSummaryColumns).from(articles);
  
  const conditions = [];
  if (!options?.includeDeleted) {
    conditions.push(sql`${articles.deletedAt} IS NULL`);
  }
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

export async function getArticlesByCategorySummary(categorySlug: string): Promise<ArticleSummary[]> {
  const category = await getCategoryBySlug(categorySlug);
  if (!category) return [];
  
  return db.select(articleSummaryColumns)
    .from(articles)
    .where(and(
      eq(articles.categoryId, category.id),
      eq(articles.status, "published"),
      isNull(articles.deletedAt)
    ))
    .orderBy(desc(articles.publishedAt));
}

export async function getDeletedArticlesSummary(): Promise<ArticleSummary[]> {
  return db.select(articleSummaryColumns).from(articles)
    .where(sql`${articles.deletedAt} IS NOT NULL`)
    .orderBy(desc(articles.deletedAt));
}

export async function getDeletedArticles(): Promise<Article[]> {
  return db.select().from(articles)
    .where(sql`${articles.deletedAt} IS NOT NULL`)
    .orderBy(desc(articles.deletedAt));
}

export async function getArticleBySlug(slug: string, publishedOnly: boolean = true): Promise<Article | undefined> {
  if (publishedOnly) {
    const [article] = await db.select().from(articles)
      .where(and(eq(articles.slug, slug), eq(articles.status, "published"), isNull(articles.deletedAt)));
    return article;
  }
  const [article] = await db.select().from(articles).where(and(eq(articles.slug, slug), isNull(articles.deletedAt)));
  return article;
}

export async function getArticleById(id: string): Promise<Article | undefined> {
  const [article] = await db.select().from(articles).where(eq(articles.id, id));
  return article;
}

export async function getArticlesByCategory(categorySlug: string): Promise<Article[]> {
  const category = await getCategoryBySlug(categorySlug);
  if (!category) return [];
  
  return db.select()
    .from(articles)
    .where(and(
      eq(articles.categoryId, category.id),
      eq(articles.status, "published"),
      isNull(articles.deletedAt)
    ))
    .orderBy(desc(articles.publishedAt));
}

export async function createArticle(article: InsertArticle): Promise<Article> {
  const [newArticle] = await db.insert(articles).values({
    ...article,
    updatedAt: new Date(),
  }).returning();
  return newArticle;
}

export async function updateArticle(id: string, article: Partial<InsertArticle>): Promise<Article | undefined> {
  const [updated] = await db.update(articles).set({
    ...article,
    updatedAt: new Date(),
  }).where(eq(articles.id, id)).returning();
  return updated;
}

export async function deleteArticle(id: string): Promise<boolean> {
  const [updated] = await db.update(articles)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(articles.id, id))
    .returning({ id: articles.id });
  return !!updated;
}

export async function restoreArticle(id: string): Promise<Article | undefined> {
  const [restored] = await db.update(articles)
    .set({ deletedAt: null, updatedAt: new Date() })
    .where(eq(articles.id, id))
    .returning();
  return restored;
}

export async function permanentlyDeleteArticle(id: string): Promise<boolean> {
  const result = await db.delete(articles).where(eq(articles.id, id)).returning({ id: articles.id });
  return result.length > 0;
}

export async function incrementArticleViews(id: string): Promise<number> {
  const [updated] = await db.update(articles)
    .set({ views: sql`${articles.views} + 1` })
    .where(eq(articles.id, id))
    .returning({ views: articles.views });
  return updated?.views || 0;
}

export async function getScheduledArticles(): Promise<Article[]> {
  const now = new Date();
  return db.select()
    .from(articles)
    .where(and(
      eq(articles.status, "scheduled"),
      lte(articles.scheduledAt, now)
    ));
}

export async function publishScheduledArticles(): Promise<number> {
  const now = new Date();
  const result = await db.update(articles)
    .set({ status: "published", publishedAt: now, updatedAt: now })
    .where(and(eq(articles.status, "scheduled"), lte(articles.scheduledAt, now)))
    .returning({ id: articles.id, slug: articles.slug });

  if (result.length > 0) {
    const slugs = result.map(r => r.slug).filter(Boolean);
    if (slugs.length > 0) {
      import("../indexnow").then(m =>
        m.notifyContentChange(slugs, 'publish')
      ).catch(e => console.error('[IndexNow] publishScheduledArticles notify error:', e));
    }
  }

  return result.length;
}

export async function getArticlesToUnpublish(): Promise<Article[]> {
  const now = new Date();
  return db.select()
    .from(articles)
    .where(and(
      eq(articles.status, "published"),
      lte(articles.unpublishAt, now)
    ));
}

export async function unpublishScheduledArticles(): Promise<number> {
  const now = new Date();
  const result = await db.update(articles)
    .set({ status: "archived", unpublishAt: null, updatedAt: now })
    .where(and(eq(articles.status, "published"), lte(articles.unpublishAt, now)))
    .returning({ id: articles.id, slug: articles.slug });

  if (result.length > 0) {
    const slugs = result.map(r => r.slug).filter(Boolean);
    if (slugs.length > 0) {
      import("../indexnow").then(m =>
        m.notifyContentChange(slugs, 'unpublish')
      ).catch(e => console.error('[IndexNow] unpublishScheduledArticles notify error:', e));
    }
  }

  return result.length;
}

export async function updateArticleWithVersionCheck(
  id: string, 
  article: Partial<InsertArticle>, 
  expectedVersion: number
): Promise<{ success: boolean; article?: Article; conflict?: boolean }> {
  const current = await getArticleById(id);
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
    const latest = await getArticleById(id);
    return { success: false, conflict: true, article: latest };
  }
  
  return { success: true, article: updated };
}

export async function getKeywordSuggestions(options?: { used?: boolean }): Promise<KeywordSuggestion[]> {
  if (options?.used !== undefined) {
    return db.select()
      .from(keywordSuggestions)
      .where(eq(keywordSuggestions.used, options.used))
      .orderBy(desc(keywordSuggestions.createdAt));
  }
  return db.select().from(keywordSuggestions).orderBy(desc(keywordSuggestions.createdAt));
}

export async function createKeywordSuggestion(keyword: InsertKeywordSuggestion): Promise<KeywordSuggestion> {
  const [newKeyword] = await db.insert(keywordSuggestions).values(keyword).returning();
  return newKeyword;
}

export async function markKeywordAsUsed(id: string): Promise<void> {
  await db.update(keywordSuggestions)
    .set({ used: true })
    .where(eq(keywordSuggestions.id, id));
}

export async function deleteKeywordSuggestion(id: string): Promise<boolean> {
  await db.delete(keywordSuggestions).where(eq(keywordSuggestions.id, id));
  return true;
}

export async function getArticleStats(): Promise<{ totalArticles: number; publishedArticles: number; draftArticles: number; scheduledArticles: number; totalViews: number }> {
  const [stats] = await db.select({
    totalArticles: count(),
    publishedArticles: sql<number>`count(*) filter (where ${articles.status} = 'published')`.as('published'),
    draftArticles: sql<number>`count(*) filter (where ${articles.status} = 'draft')`.as('draft'),
    scheduledArticles: sql<number>`count(*) filter (where ${articles.status} = 'scheduled')`.as('scheduled'),
    totalViews: sql<number>`coalesce(sum(${articles.views}), 0)`.as('views'),
  }).from(articles);

  return {
    totalArticles: stats?.totalArticles || 0,
    publishedArticles: stats?.publishedArticles || 0,
    draftArticles: stats?.draftArticles || 0,
    scheduledArticles: stats?.scheduledArticles || 0,
    totalViews: Number(stats?.totalViews || 0),
  };
}

export async function createSession(session: InsertSession): Promise<Session> {
  const [newSession] = await db.insert(sessions).values(session).returning();
  return newSession;
}

export async function getSession(id: string): Promise<Session | undefined> {
  const [session] = await db.select().from(sessions).where(eq(sessions.id, id));
  return session;
}

export async function getSessionByVisitorId(visitorId: string): Promise<Session | undefined> {
  const [session] = await db.select()
    .from(sessions)
    .where(eq(sessions.visitorId, visitorId))
    .orderBy(desc(sessions.lastSeen))
    .limit(1);
  return session;
}

export async function updateSessionLastSeen(id: string): Promise<void> {
  await db.update(sessions)
    .set({ lastSeen: new Date() })
    .where(eq(sessions.id, id));
}

export async function updateSessionAttribution(id: string, attrs: { utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null; utmContent?: string | null; utmTerm?: string | null; utmId?: string | null }): Promise<void> {
  const updates: Record<string, unknown> = {};
  if (attrs.utmSource) updates.utmSource = attrs.utmSource;
  if (attrs.utmMedium) updates.utmMedium = attrs.utmMedium;
  if (attrs.utmCampaign) updates.utmCampaign = attrs.utmCampaign;
  if (attrs.utmContent) updates.utmContent = attrs.utmContent;
  if (attrs.utmTerm) updates.utmTerm = attrs.utmTerm;
  if (attrs.utmId) updates.utmId = attrs.utmId;
  if (Object.keys(updates).length > 0) {
    await db.update(sessions).set(updates).where(eq(sessions.id, id));
  }
}

export async function createPageView(pageView: InsertPageView): Promise<PageView> {
  const [newPageView] = await db.insert(pageViews).values(pageView).returning();
  return newPageView;
}

export async function updatePageViewDuration(url: string, visitorId: string | null, sessionId: string | null, duration: number): Promise<void> {
  const conditions = [eq(pageViews.url, url)];
  if (visitorId) conditions.push(eq(pageViews.visitorId, visitorId));
  if (sessionId) conditions.push(eq(pageViews.sessionId, sessionId));
  await db.update(pageViews)
    .set({ duration })
    .where(and(...conditions));
}

export async function getPageViews(options?: { startDate?: Date; endDate?: Date; limit?: number; excludeAdmin?: boolean }): Promise<PageView[]> {
  let query = db.select().from(pageViews);
  const conditions = [];

  if (options?.startDate) {
    conditions.push(gte(pageViews.createdAt, options.startDate));
  }
  if (options?.endDate) {
    conditions.push(lte(pageViews.createdAt, options.endDate));
  }
  // Task #361 — filtrer bort admin-trafikk via sessions.is_admin.
  if (options?.excludeAdmin) {
    conditions.push(sql`(${pageViews.sessionId} IS NULL OR ${pageViews.sessionId} NOT IN (SELECT id FROM sessions WHERE is_admin = true))`);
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

export async function createConversion(conversion: InsertConversion): Promise<Conversion> {
  const [newConversion] = await db.insert(conversions).values(conversion).returning();
  return newConversion;
}

export async function getConversions(options?: { startDate?: Date; endDate?: Date; excludeAdmin?: boolean }): Promise<Conversion[]> {
  let query = db.select().from(conversions);
  const conditions = [];

  if (options?.startDate) {
    conditions.push(gte(conversions.createdAt, options.startDate));
  }
  if (options?.endDate) {
    conditions.push(lte(conversions.createdAt, options.endDate));
  }
  // Task #361 — filtrer bort admin-konverteringer via sessions.is_admin.
  if (options?.excludeAdmin) {
    conditions.push(sql`(${conversions.sessionId} IS NULL OR ${conversions.sessionId} NOT IN (SELECT id FROM sessions WHERE is_admin = true))`);
  }

  if (conditions.length > 0) {
    query = query.where(and(...conditions)) as typeof query;
  }
  
  return query.orderBy(desc(conversions.createdAt));
}

export async function getAnalyticsOverview(days: number = 30, opts?: { excludeAdmin?: boolean }): Promise<{
  totalPageViews: number;
  uniqueVisitors: number;
  totalConversions: number;
  conversionRate: number;
  topSources: { source: string; count: number }[];
  topPages: { url: string; count: number }[];
  excludeAdmin: boolean;
  adminPageViews: number;
  adminConversions: number;
}> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  const excludeAdmin = !!opts?.excludeAdmin;

  // Task #361 — del-spørringer for admin-tellinger slik at frontend kan
  // vise "kun reell trafikk" vs "inkl. admin" for sanity-sjekk.
  const adminPvFilter = sql`${pageViews.sessionId} IN (SELECT id FROM sessions WHERE is_admin = true)`;
  const nonAdminPvFilter = sql`(${pageViews.sessionId} IS NULL OR ${pageViews.sessionId} NOT IN (SELECT id FROM sessions WHERE is_admin = true))`;
  const adminConvFilter = sql`${conversions.sessionId} IN (SELECT id FROM sessions WHERE is_admin = true)`;
  const nonAdminConvFilter = sql`(${conversions.sessionId} IS NULL OR ${conversions.sessionId} NOT IN (SELECT id FROM sessions WHERE is_admin = true))`;

  const pvWhere = excludeAdmin
    ? and(gte(pageViews.createdAt, startDate), nonAdminPvFilter)
    : gte(pageViews.createdAt, startDate);

  const [pvStats] = await db
    .select({
      total: count(),
      unique: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
    })
    .from(pageViews)
    .where(pvWhere);

  const totalPageViews = pvStats?.total ?? 0;
  const uniqueVisitors = pvStats?.unique ?? 0;

  const convWhere = excludeAdmin
    ? and(gte(conversions.createdAt, startDate), nonAdminConvFilter)
    : gte(conversions.createdAt, startDate);

  const [convStats] = await db
    .select({ total: count() })
    .from(conversions)
    .where(convWhere);

  const totalConversions = convStats?.total ?? 0;

  // Sanity-tellere: hvor mange rader skiller admin-trafikken fra resten.
  const [adminPv] = await db
    .select({ total: count() })
    .from(pageViews)
    .where(and(gte(pageViews.createdAt, startDate), adminPvFilter));
  const [adminConv] = await db
    .select({ total: count() })
    .from(conversions)
    .where(and(gte(conversions.createdAt, startDate), adminConvFilter));

  const sessionsWhere = excludeAdmin
    ? and(gte(sessions.firstSeen, startDate), eq(sessions.isAdmin, false))
    : gte(sessions.firstSeen, startDate);

  const topSourcesRaw = await db
    .select({
      source: sql<string>`COALESCE(${sessions.utmSource}, ${sessions.referrer}, 'direct')`,
      count: count(),
    })
    .from(sessions)
    .where(sessionsWhere)
    .groupBy(sql`COALESCE(${sessions.utmSource}, ${sessions.referrer}, 'direct')`)
    .orderBy(sql`count(*) DESC`)
    .limit(10);

  const topPagesRaw = await db
    .select({
      url: pageViews.url,
      count: count(),
    })
    .from(pageViews)
    .where(pvWhere)
    .groupBy(pageViews.url)
    .orderBy(sql`count(*) DESC`)
    .limit(10);

  const conversionRate = uniqueVisitors > 0
    ? Math.round(((totalConversions / uniqueVisitors) * 100) * 100) / 100
    : 0;

  return {
    totalPageViews,
    uniqueVisitors,
    totalConversions,
    conversionRate,
    topSources: topSourcesRaw.map(s => ({ source: s.source, count: Number(s.count) })),
    topPages: topPagesRaw.map(p => ({ url: p.url, count: Number(p.count) })),
    excludeAdmin,
    adminPageViews: Number(adminPv?.total ?? 0),
    adminConversions: Number(adminConv?.total ?? 0),
  };
}

export async function getPageSeo(path: string): Promise<PageSeo | undefined> {
  const [seo] = await db.select().from(pageSeo).where(eq(pageSeo.path, path));
  return seo;
}

export async function getAllPageSeo(): Promise<PageSeo[]> {
  return db.select().from(pageSeo).orderBy(pageSeo.path);
}

export async function upsertPageSeo(seo: InsertPageSeo): Promise<PageSeo> {
  const existing = await getPageSeo(seo.path);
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

export async function createKeywordRanking(ranking: InsertKeywordRanking): Promise<KeywordRanking> {
  const [newRanking] = await db.insert(keywordRankings).values(ranking).returning();
  return newRanking;
}

export async function getKeywordRankings(): Promise<KeywordRanking[]> {
  return db.select().from(keywordRankings).orderBy(desc(keywordRankings.checkedAt));
}

export async function getKeywordRankingHistory(keyword: string, days: number = 30): Promise<KeywordRanking[]> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  
  return db.select().from(keywordRankings)
    .where(and(
      eq(keywordRankings.keyword, keyword),
      gte(keywordRankings.checkedAt, startDate)
    ))
    .orderBy(desc(keywordRankings.checkedAt));
}

export async function createAiRecommendation(rec: InsertAiRecommendation): Promise<AiRecommendation> {
  const [newRec] = await db.insert(aiRecommendations).values(rec).returning();
  return newRec;
}

export async function getAiRecommendations(section?: string): Promise<AiRecommendation[]> {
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

export async function updateAiRecommendationStatus(id: string, status: string): Promise<AiRecommendation | undefined> {
  const [updated] = await db.update(aiRecommendations)
    .set({ status, appliedAt: status === "applied" ? new Date() : null })
    .where(eq(aiRecommendations.id, id))
    .returning();
  return updated;
}

export async function dismissAiRecommendation(id: string): Promise<void> {
  await db.update(aiRecommendations)
    .set({ status: "dismissed" })
    .where(eq(aiRecommendations.id, id));
}

export async function createArticleSeoAnalysis(analysis: InsertArticleSeoAnalysis): Promise<ArticleSeoAnalysis> {
  const existing = analysis.articleId ? await getArticleSeoAnalysis(analysis.articleId) : null;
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

export async function getArticleSeoAnalysis(articleId: string): Promise<ArticleSeoAnalysis | undefined> {
  const [analysis] = await db.select().from(articleSeoAnalysis)
    .where(eq(articleSeoAnalysis.articleId, articleId));
  return analysis;
}

export async function getAllArticleSeoAnalyses(): Promise<ArticleSeoAnalysis[]> {
  return db.select().from(articleSeoAnalysis).orderBy(desc(articleSeoAnalysis.analyzedAt));
}
