import { storage } from "./storage";
import { generateArticle, generateArticleCTA, generateFullArticleFromOutline, generateArticleOutline } from "./anthropic";
import type { TokenUsage } from "./anthropic";
import { processAbandonedCarts } from "./abandoned-cart-scheduler";
import { sendReviewEmail } from "./email";
import type { ContentSchedule } from "@shared/schema";
import { db } from "./db";
import { eq, and, lte, isNull, sql } from "drizzle-orm";
import { contentPlanItems, contentPlans, articles, contentCosts, magicLinks, pipelineSettings, users } from "@shared/schema";
import crypto from "crypto";

const SONNET_INPUT_PRICE_PER_MTK = 3.0;
const SONNET_OUTPUT_PRICE_PER_MTK = 15.0;
const USD_TO_NOK = 11.0;

function estimateCostNok(usage: TokenUsage): number {
  const inputCostUsd = (usage.inputTokens / 1_000_000) * SONNET_INPUT_PRICE_PER_MTK;
  const outputCostUsd = (usage.outputTokens / 1_000_000) * SONNET_OUTPUT_PRICE_PER_MTK;
  return Math.round((inputCostUsd + outputCostUsd) * USD_TO_NOK * 100);
}

async function recordContentCost(articleId: string, costType: string, usage: TokenUsage, description?: string): Promise<void> {
  try {
    const totalTokens = usage.inputTokens + usage.outputTokens;
    const amountNok = estimateCostNok(usage);
    await db.insert(contentCosts).values({
      articleId,
      costType,
      amountTokens: totalTokens,
      amountNok,
      description: description || `${usage.inputTokens} inn / ${usage.outputTokens} ut tokens`,
    });
    await db.update(articles)
      .set({ contentCostTokens: sql`COALESCE(${articles.contentCostTokens}, 0) + ${totalTokens}` })
      .where(eq(articles.id, articleId));
  } catch (err) {
    console.error("[Scheduler] Failed to record content cost:", err);
  }
}

function calculateNextRunTime(schedule: ContentSchedule): Date {
  const now = new Date();
  const next = new Date(now);
  
  switch (schedule.frequency) {
    case 'daily':
      next.setDate(next.getDate() + 1);
      next.setHours(9, 0, 0, 0);
      break;
    case 'weekly':
      next.setDate(next.getDate() + 7);
      next.setHours(9, 0, 0, 0);
      break;
    case 'monthly':
      next.setMonth(next.getMonth() + 1);
      next.setDate(1);
      next.setHours(9, 0, 0, 0);
      break;
    default:
      next.setDate(next.getDate() + 1);
      next.setHours(9, 0, 0, 0);
  }
  
  return next;
}

function getRandomKeyword(keywords: string): string {
  const keywordList = keywords.split(',').map(k => k.trim()).filter(k => k.length > 0);
  if (keywordList.length === 0) return 'betakaroten kosttilskudd';
  return keywordList[Math.floor(Math.random() * keywordList.length)];
}

function getRandomCategoryId(categoryIds: string): string | null {
  const ids = categoryIds.split(',').map(id => id.trim()).filter(id => id.length > 0);
  if (ids.length === 0) return null;
  return ids[Math.floor(Math.random() * ids.length)];
}

async function processSchedule(schedule: ContentSchedule): Promise<void> {
  const runRecord = await storage.createScheduleRun({
    scheduleId: schedule.id,
    status: 'running',
    keyword: null,
    categoryId: null,
    imageGenerated: false,
    errorMessage: null,
  });

  try {
    const keyword = schedule.keywords ? getRandomKeyword(schedule.keywords) : 'betakaroten fordeler';
    const categoryId = schedule.categoryIds ? getRandomCategoryId(schedule.categoryIds) : null;

    await storage.updateScheduleRun(runRecord.id, { keyword, categoryId });

    const generatedArticle = await generateArticle({
      keyword,
      targetAudience: schedule.targetAudience || undefined,
      tone: schedule.tone || undefined,
      length: (schedule.articleLength as 'short' | 'medium' | 'long') || 'medium',
    });

    const article = await storage.createArticle({
      title: generatedArticle.title,
      slug: generatedArticle.slug + '-' + Date.now(),
      excerpt: generatedArticle.excerpt,
      content: generatedArticle.content,
      metaTitle: generatedArticle.metaTitle,
      metaDescription: generatedArticle.metaDescription,
      keywords: generatedArticle.keywords,
      categoryId: categoryId,
      status: schedule.publishImmediately ? 'published' : 'draft',
      publishedAt: schedule.publishImmediately ? new Date() : null,
    });

    if (generatedArticle.usage) {
      await recordContentCost(article.id, "ai_generation", generatedArticle.usage, "Automatisk artikkelgenerering (scheduler)");
    }

    try {
      const cta = await generateArticleCTA(
        generatedArticle.title,
        generatedArticle.excerpt,
        generatedArticle.content
      );
      await storage.updateArticle(article.id, {
        ctaHeadline: cta.headline,
        ctaSubheadline: cta.subheadline,
        ctaCallToAction: cta.callToAction,
      });
    } catch (ctaError) {
      console.error('Failed to generate CTA for article:', ctaError);
    }

    await storage.updateScheduleRun(runRecord.id, {
      status: 'completed',
      articleId: article.id,
    });

    console.log(`[Scheduler] Successfully created article "${article.title}" for schedule "${schedule.name}"`);

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`[Scheduler] Failed to process schedule "${schedule.name}":`, errorMessage);
    
    await storage.updateScheduleRun(runRecord.id, {
      status: 'failed',
      errorMessage,
    });
  }

  const nextRunAt = calculateNextRunTime(schedule);
  await storage.updateScheduleNextRun(schedule.id, nextRunAt, new Date());
}

async function processContentPlanAutoGeneration(): Promise<void> {
  try {
    const threeDaysFromNow = new Date();
    threeDaysFromNow.setDate(threeDaysFromNow.getDate() + 3);
    threeDaysFromNow.setHours(23, 59, 59, 999);

    const now = new Date();

    console.log(`[Scheduler] Content plan auto-generation check: window from epoch to ${threeDaysFromNow.toISOString()}`);

    const dueItems = await db
      .select()
      .from(contentPlanItems)
      .where(
        and(
          eq(contentPlanItems.status, "approved"),
          isNull(contentPlanItems.articleId),
          lte(contentPlanItems.publishDate, threeDaysFromNow)
        )
      )
      .limit(3);

    console.log(`[Scheduler] Found ${dueItems.length} approved content plan item(s) due for auto-generation`);

    if (dueItems.length === 0) return;

    for (const item of dueItems) {
      const publishDate = item.publishDate ? new Date(item.publishDate) : null;
      const isPastDue = publishDate && publishDate < now;
      console.log(`[Scheduler] Due item ID=${item.id}, publishDate=${publishDate?.toISOString() ?? "null"}${isPastDue ? " (PAST DUE)" : ""}`);
      if (isPastDue) {
        console.log(`[Scheduler] Catch-up: processing past-due item ID=${item.id}, publishDate=${publishDate!.toISOString()}`);
      }
    }

    const existingArticles = await storage.getArticles();
    const existingTitles = existingArticles.map(a => ({ title: a.title, slug: a.slug }));

    const [settings] = await db.select().from(pipelineSettings).limit(1);

    for (const item of dueItems) {
      try {
        await db.update(contentPlanItems).set({ status: "generating" }).where(eq(contentPlanItems.id, item.id));

        const keyword = item.searchPhrase;
        const title = item.searchPhrase;
        const targetAudience = settings?.defaultAudience || undefined;
        const tone = settings?.defaultTone || undefined;
        const articleLength = (settings?.defaultLength as "short" | "medium" | "long") || "medium";

        const outline = await generateArticleOutline(
          keyword,
          title,
          existingTitles,
          targetAudience,
          tone,
          item.notes || undefined,
        );

        const fullArticle = await generateFullArticleFromOutline(
          keyword,
          title,
          outline,
          articleLength,
          targetAudience,
          tone,
          item.notes || undefined,
        );

        const article = await storage.createArticle({
          title: fullArticle.title,
          slug: fullArticle.slug,
          excerpt: fullArticle.excerpt,
          content: fullArticle.content,
          metaTitle: fullArticle.metaTitle,
          metaDescription: fullArticle.metaDescription,
          keywords: fullArticle.keywords,
          categoryId: item.categoryId || null,
          status: "draft",
          publishedAt: item.publishDate,
          reviewStatus: "pending_review",
        });

        if (fullArticle.usage) {
          await recordContentCost(article.id, "ai_generation", fullArticle.usage, "Innholdsplan auto-generering (outline + artikkel)");
        }

        try {
          const cta = await generateArticleCTA(fullArticle.title, fullArticle.excerpt, fullArticle.content);
          await storage.updateArticle(article.id, {
            ctaHeadline: cta.headline,
            ctaSubheadline: cta.subheadline,
            ctaCallToAction: cta.callToAction,
          });
        } catch (ctaErr) {
          console.error("[Scheduler] CTA generation failed:", ctaErr);
        }

        await db.update(contentPlanItems).set({
          status: "generated",
          articleId: article.id,
        }).where(eq(contentPlanItems.id, item.id));

        const reviewEmail = settings?.reviewerEmail || null;

        if (reviewEmail) {
          const [adminUser] = await db.select().from(users).where(eq(users.role, "admin")).limit(1);
          if (!adminUser) {
            console.warn("[Scheduler] No admin user found for magic link");
            continue;
          }

          const token = crypto.randomBytes(32).toString("hex");
          const hashedToken = crypto.createHash("sha256").update(token).digest("hex");
          const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

          await db.insert(magicLinks).values({
            token: hashedToken,
            userId: adminUser.id,
            articleId: article.id,
            expiresAt,
          });

          await storage.updateArticle(article.id, {
            reviewToken: token,
            reviewTokenExpires: expiresAt,
          });

          const baseUrl = process.env.REPLIT_DEV_DOMAIN
            ? `https://${process.env.REPLIT_DEV_DOMAIN}`
            : process.env.REPL_SLUG
            ? `https://${process.env.REPL_SLUG}.replit.app`
            : "http://localhost:5000";

          const articleContent = fullArticle.content || "";
          const sectionCount = (articleContent.match(/<h2[\s>]|<h3[\s>]|<figure[\s>]/gi) || []).length + 1;

          sendReviewEmail({
            adminEmail: reviewEmail,
            articleTitle: article.title,
            articleExcerpt: article.excerpt || "",
            publishDate: item.publishDate ? new Date(item.publishDate).toLocaleDateString("nb-NO") : "Ikke satt",
            magicLinkUrl: `${baseUrl}/api/auth/magic/${token}`,
            sectionCount,
          }).catch(err => console.error("[Scheduler] Review email failed:", err));
        }

        console.log(`[Scheduler] Auto-generated article "${article.title}" for content plan item`);
      } catch (err) {
        console.error(`[Scheduler] Failed to auto-generate for item ${item.id}:`, err);
        await db.update(contentPlanItems).set({ status: "approved" }).where(eq(contentPlanItems.id, item.id));
      }
    }
  } catch (error) {
    console.error("[Scheduler] Content plan auto-generation error:", error);
  }
}

export async function runScheduler(): Promise<void> {
  try {
    const publishedCount = await storage.publishScheduledArticles();
    if (publishedCount > 0) {
      console.log(`[Scheduler] Published ${publishedCount} scheduled article(s)`);
    }

    const unpublishedCount = await storage.unpublishScheduledArticles();
    if (unpublishedCount > 0) {
      console.log(`[Scheduler] Unpublished ${unpublishedCount} article(s)`);
    }

    await processAbandonedCarts();
    await processContentPlanAutoGeneration();

    const dueSchedules = await storage.getDueSchedules();
    
    if (dueSchedules.length === 0) {
      return;
    }

    console.log(`[Scheduler] Found ${dueSchedules.length} due schedule(s)`);

    for (const schedule of dueSchedules) {
      const articlesToGenerate = schedule.maxArticlesPerRun || 1;
      
      for (let i = 0; i < articlesToGenerate; i++) {
        await processSchedule(schedule);
      }
    }
  } catch (error) {
    console.error('[Scheduler] Error running scheduler:', error);
  }
}

export async function runScheduleNow(scheduleId: string): Promise<{ success: boolean; message: string; articleId?: string }> {
  const schedule = await storage.getContentScheduleById(scheduleId);
  
  if (!schedule) {
    return { success: false, message: 'Schedule not found' };
  }

  const runRecord = await storage.createScheduleRun({
    scheduleId: schedule.id,
    status: 'running',
    keyword: null,
    categoryId: null,
    imageGenerated: false,
    errorMessage: null,
  });

  try {
    const keyword = schedule.keywords ? getRandomKeyword(schedule.keywords) : 'betakaroten fordeler';
    const categoryId = schedule.categoryIds ? getRandomCategoryId(schedule.categoryIds) : null;

    await storage.updateScheduleRun(runRecord.id, { keyword, categoryId });

    const generatedArticle = await generateArticle({
      keyword,
      targetAudience: schedule.targetAudience || undefined,
      tone: schedule.tone || undefined,
      length: (schedule.articleLength as 'short' | 'medium' | 'long') || 'medium',
    });

    const article = await storage.createArticle({
      title: generatedArticle.title,
      slug: generatedArticle.slug + '-' + Date.now(),
      excerpt: generatedArticle.excerpt,
      content: generatedArticle.content,
      metaTitle: generatedArticle.metaTitle,
      metaDescription: generatedArticle.metaDescription,
      keywords: generatedArticle.keywords,
      categoryId: categoryId,
      status: schedule.publishImmediately ? 'published' : 'draft',
      publishedAt: schedule.publishImmediately ? new Date() : null,
    });

    if (generatedArticle.usage) {
      await recordContentCost(article.id, "ai_generation", generatedArticle.usage, "Manuell kjøring (Kjør nå)");
    }

    try {
      const cta = await generateArticleCTA(
        generatedArticle.title,
        generatedArticle.excerpt,
        generatedArticle.content
      );
      await storage.updateArticle(article.id, {
        ctaHeadline: cta.headline,
        ctaSubheadline: cta.subheadline,
        ctaCallToAction: cta.callToAction,
      });
    } catch (ctaError) {
      console.error('Failed to generate CTA:', ctaError);
    }

    await storage.updateScheduleRun(runRecord.id, {
      status: 'completed',
      articleId: article.id,
    });

    // Update schedule timestamps (lastRunAt) - don't change nextRunAt for manual runs
    const currentNextRun = schedule.nextRunAt ? new Date(schedule.nextRunAt) : new Date();
    await storage.updateScheduleNextRun(schedule.id, currentNextRun, new Date());

    return { 
      success: true, 
      message: `Artikkel "${article.title}" opprettet`, 
      articleId: article.id 
    };

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    await storage.updateScheduleRun(runRecord.id, {
      status: 'failed',
      errorMessage,
    });

    return { success: false, message: errorMessage };
  }
}

let schedulerInterval: NodeJS.Timeout | null = null;
let isSchedulerRunning = false;

export function startScheduler(intervalMinutes: number = 1): void {
  if (schedulerInterval) {
    console.log('[Scheduler] Already running');
    return;
  }

  console.log(`[Scheduler] Starting with ${intervalMinutes} minute interval`);
  
  runScheduler();
  
  schedulerInterval = setInterval(async () => {
    if (isSchedulerRunning) return;
    isSchedulerRunning = true;
    try {
      await runScheduler();
    } finally {
      isSchedulerRunning = false;
    }
  }, intervalMinutes * 60 * 1000);
}

export function stopScheduler(): void {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
    console.log('[Scheduler] Stopped');
  }
}
