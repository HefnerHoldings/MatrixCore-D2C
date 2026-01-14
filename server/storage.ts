import { db } from "./db";
import { eq, desc, and, gte, lte, sql } from "drizzle-orm";
import { 
  type User, type InsertUser, users,
  type Category, type InsertCategory, categories,
  type Article, type InsertArticle, articles,
  type KeywordSuggestion, type InsertKeywordSuggestion, keywordSuggestions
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
  getArticleBySlug(slug: string): Promise<Article | undefined>;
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

  async getArticleBySlug(slug: string): Promise<Article | undefined> {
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
}

export const storage = new DatabaseStorage();
