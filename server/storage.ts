import { db } from "./db";
import { eq, desc, and, gte, lte, sql, count } from "drizzle-orm";
import { 
  type User, type InsertUser, users,
  type Category, type InsertCategory, categories,
  type Article, type InsertArticle, articles,
  type KeywordSuggestion, type InsertKeywordSuggestion, keywordSuggestions,
  type Session, type InsertSession, sessions,
  type PageView, type InsertPageView, pageViews,
  type Conversion, type InsertConversion, conversions,
  type PageSeo, type InsertPageSeo, pageSeo,
  type Order, type InsertOrder, orders
} from "@shared/schema";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  
  getCategories(): Promise<Category[]>;
  getCategoryBySlug(slug: string): Promise<Category | undefined>;
  createCategory(category: InsertCategory): Promise<Category>;
  updateCategory(id: string, category: Partial<InsertCategory>): Promise<Category | undefined>;
  deleteCategory(id: string): Promise<boolean>;
  
  getArticles(options?: { status?: string; categoryId?: string; limit?: number }): Promise<Article[]>;
  getArticleBySlug(slug: string, publishedOnly?: boolean): Promise<Article | undefined>;
  getArticleById(id: string): Promise<Article | undefined>;
  getArticlesByCategory(categorySlug: string): Promise<Article[]>;
  createArticle(article: InsertArticle): Promise<Article>;
  updateArticle(id: string, article: Partial<InsertArticle>): Promise<Article | undefined>;
  deleteArticle(id: string): Promise<boolean>;
  incrementArticleViews(id: string): Promise<number>;
  getScheduledArticles(): Promise<Article[]>;
  publishScheduledArticles(): Promise<number>;
  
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
    return db.select().from(categories).orderBy(categories.name);
  }

  async getCategoryBySlug(slug: string): Promise<Category | undefined> {
    const [category] = await db.select().from(categories).where(eq(categories.slug, slug));
    return category;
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
}

export const storage = new DatabaseStorage();
