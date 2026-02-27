import { storage } from "./storage";
import { generateArticle, generateArticleCTA, generateFullArticleFromOutline, generateArticleOutline } from "./anthropic";
import type { TokenUsage } from "./anthropic";
import { processAbandonedCarts } from "./abandoned-cart-scheduler";
import { sendReviewEmail } from "./email";
import { generateArticleFeaturedImage } from "./image-pipeline";
import type { ContentSchedule, PipelineSettings } from "@shared/schema";
import { db } from "./db";
import { eq, and, lte, isNull, sql, gte, inArray, lt } from "drizzle-orm";
import { contentPlanItems, contentPlans, articles, contentCosts, magicLinks, pipelineSettings, users, categories } from "@shared/schema";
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

const DAY_MAP: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

function getUpcomingPublishDates(publishDays: string[], daysAhead: number): Date[] {
  const targetDays = publishDays
    .map(d => DAY_MAP[d.toLowerCase()])
    .filter(d => d !== undefined);
  if (targetDays.length === 0) return [];

  const dates: Date[] = [];
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  for (let offset = 0; offset <= daysAhead; offset++) {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    if (targetDays.includes(date.getDay())) {
      dates.push(date);
    }
  }
  return dates;
}

function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function selectCategoryByDistribution(settings: PipelineSettings): Promise<string | null> {
  if (!settings.categoryDistribution) return null;
  try {
    const dist: Record<string, number> = JSON.parse(settings.categoryDistribution);
    const entries = Object.entries(dist).filter(([, pct]) => pct > 0);
    if (entries.length === 0) return null;

    const allCats = await db.select({ id: categories.id, slug: categories.slug }).from(categories);
    const catMap = new Map(allCats.map(c => [c.slug, c.id]));

    const total = entries.reduce((s, [, v]) => s + v, 0);
    const rand = Math.random() * total;
    let cumulative = 0;
    for (const [slug, pct] of entries) {
      cumulative += pct;
      if (rand <= cumulative) {
        return catMap.get(slug) ?? null;
      }
    }
    return catMap.get(entries[entries.length - 1][0]) ?? null;
  } catch {
    return null;
  }
}

async function recoverStuckItems(): Promise<void> {
  try {
    const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000);
    const stuckItems = await db
      .select({ id: contentPlanItems.id, searchPhrase: contentPlanItems.searchPhrase })
      .from(contentPlanItems)
      .where(
        and(
          eq(contentPlanItems.status, "generating"),
          lt(contentPlanItems.createdAt, thirtyMinAgo)
        )
      );
    if (stuckItems.length > 0) {
      for (const item of stuckItems) {
        await db.update(contentPlanItems).set({ status: "approved" }).where(eq(contentPlanItems.id, item.id));
      }
      console.log(`[Scheduler] Recovered ${stuckItems.length} stuck item(s): ${stuckItems.map(i => i.searchPhrase).join(", ")}`);
    }
  } catch (err) {
    console.error("[Scheduler] Stuck item recovery error:", err);
  }
}

async function getOrCreatePlan(month: number, year: number) {
  let [plan] = await db
    .select()
    .from(contentPlans)
    .where(and(eq(contentPlans.month, month), eq(contentPlans.year, year)))
    .limit(1);

  if (!plan) {
    [plan] = await db.insert(contentPlans).values({
      month,
      year,
      status: "approved",
      totalArticles: 0,
    }).returning();
    console.log(`[Scheduler] Auto-pipeline: opprettet plan for ${month}/${year}`);
  }
  return plan;
}

async function processAutoPipeline(forceRun = false): Promise<void> {
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    if (!settings) return;

    if (!forceRun && !settings.autoGenerateProposals) return;

    const focusKeywords = settings.focusKeywords
      ? settings.focusKeywords.split(",").map(k => k.trim()).filter(k => k.length > 0)
      : [];
    if (focusKeywords.length === 0) {
      console.log("[Scheduler] Auto-pipeline: ingen fokus-nøkkelord konfigurert, hopper over");
      return;
    }

    const now = new Date();
    const currentHour = now.getHours();
    const todayStr = now.toISOString().split("T")[0];

    const lastRunStr = settings.lastProposalGeneratedAt
      ? new Date(settings.lastProposalGeneratedAt).toISOString().split("T")[0]
      : null;

    if (!forceRun) {
      const generationHour = settings.generationHour ?? 6;
      if (Math.abs(currentHour - generationHour) > 1 && Math.abs(currentHour - generationHour) < 23) return;
      if (lastRunStr === todayStr) return;
    }

    console.log(`[Scheduler] Auto-pipeline: kjører for ${todayStr}, kl ${currentHour}:00`);

    await recoverStuckItems();

    let publishDays: string[];
    try { publishDays = settings.publishDays ? JSON.parse(settings.publishDays) : []; } catch { publishDays = []; }
    if (publishDays.length === 0) {
      console.log("[Scheduler] Auto-pipeline: ingen publiseringsdager valgt, hopper over");
      return;
    }

    const daysBeforePublish = settings.daysBeforePublish ?? 3;
    const lookAheadDays = daysBeforePublish + 7;
    const upcomingDates = getUpcomingPublishDates(publishDays, lookAheadDays);
    if (upcomingDates.length === 0) {
      console.log("[Scheduler] Auto-pipeline: ingen kommende publiseringsdatoer funnet");
      return;
    }

    const pillarFreq = settings.pillarFrequency ?? settings.articlesPerWeek ?? 2;
    const researchFreq = settings.researchEnabled ? (settings.researchFrequency ?? 1) : 0;
    const totalPerWeek = pillarFreq + researchFreq;
    const maxItems = Math.min(upcomingDates.length, totalPerWeek * 2);
    const datesToCheck = upcomingDates.slice(0, maxItems);

    const startOfRange = datesToCheck[0];
    const endOfRange = new Date(datesToCheck[datesToCheck.length - 1]);
    endOfRange.setHours(23, 59, 59, 999);

    const existingItems = await db
      .select({ publishDate: contentPlanItems.publishDate, track: contentPlanItems.track })
      .from(contentPlanItems)
      .where(
        and(
          gte(contentPlanItems.publishDate, startOfRange),
          lte(contentPlanItems.publishDate, endOfRange),
          inArray(contentPlanItems.status, ["planned", "approved", "generating", "generated", "published", "scheduled"])
        )
      );

    const coveredDates = new Set(existingItems.map(item => formatDateKey(new Date(item.publishDate))));
    const uncoveredDates = datesToCheck.filter(d => !coveredDates.has(formatDateKey(d)));

    if (uncoveredDates.length === 0) {
      console.log("[Scheduler] Auto-pipeline: alle kommende datoer er dekket");
      await db.update(pipelineSettings).set({ lastProposalGeneratedAt: now }).where(eq(pipelineSettings.id, settings.id));
      return;
    }

    console.log(`[Scheduler] Auto-pipeline: ${uncoveredDates.length} udekket dato(er), oppretter plan-elementer`);

    let keywordIdx = settings.lastKeywordIndex ?? 0;
    let pillarCreated = 0;
    let researchCreated = 0;
    const dayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

    let researchKeywords: string[] = [];
    if (researchFreq > 0) {
      try {
        const { discoverOpportunityKeywords } = await import("./keyword-research");
        const weekSinceLastResearch = !settings.lastResearchRunAt ||
          (now.getTime() - new Date(settings.lastResearchRunAt).getTime()) > 6 * 24 * 60 * 60 * 1000;

        if (weekSinceLastResearch || forceRun) {
          console.log("[Scheduler] Running keyword research...");
          const opportunities = await discoverOpportunityKeywords(focusKeywords);
          researchKeywords = opportunities.map(o => o.keyword);
          if (opportunities.length > 0) {
            const { saveDiscoveredKeywords } = await import("./keyword-research");
            await saveDiscoveredKeywords(opportunities);
            await db.update(pipelineSettings).set({ lastResearchRunAt: now }).where(eq(pipelineSettings.id, settings.id));
            console.log(`[Scheduler] Research: fant og lagret ${opportunities.length} muligheter`);
          } else {
            console.log("[Scheduler] Research: ingen nye muligheter funnet");
          }
        } else {
          const { getRecentResearchKeywords } = await import("./keyword-research");
          researchKeywords = await getRecentResearchKeywords(researchFreq * 2);
        }
      } catch (err) {
        console.error("[Scheduler] Keyword research failed, continuing with pillar only:", err);
      }
    }

    let researchIdx = 0;
    for (let i = 0; i < uncoveredDates.length; i++) {
      const pubDate = uncoveredDates[i];
      const month = pubDate.getMonth() + 1;
      const year = pubDate.getFullYear();
      const plan = await getOrCreatePlan(month, year);

      const useResearch = researchFreq > 0 &&
        researchKeywords.length > 0 &&
        researchCreated < researchFreq &&
        (pillarCreated >= pillarFreq || (i % Math.max(1, Math.ceil(totalPerWeek / researchFreq))) === 0);

      let keyword: string;
      let track: "pillar" | "research";

      if (useResearch && researchIdx < researchKeywords.length) {
        keyword = researchKeywords[researchIdx];
        researchIdx++;
        track = "research";
        researchCreated++;
      } else {
        keyword = focusKeywords[keywordIdx % focusKeywords.length];
        keywordIdx++;
        track = "pillar";
        pillarCreated++;
      }

      const categoryId = await selectCategoryByDistribution(settings);

      await db.insert(contentPlanItems).values({
        planId: plan.id,
        searchPhrase: keyword,
        categoryId,
        publishDate: pubDate,
        dayOfWeek: dayNames[pubDate.getDay()],
        status: "approved",
        track,
      });

      await db.update(contentPlans)
        .set({ totalArticles: sql`COALESCE(${contentPlans.totalArticles}, 0) + 1` })
        .where(eq(contentPlans.id, plan.id));
    }

    await db.update(pipelineSettings).set({
      lastProposalGeneratedAt: now,
      lastKeywordIndex: keywordIdx,
    }).where(eq(pipelineSettings.id, settings.id));

    console.log(`[Scheduler] Auto-pipeline: opprettet ${pillarCreated} kjerneord + ${researchCreated} research plan-elementer`);

  } catch (error) {
    console.error("[Scheduler] Auto-pipeline error:", error);
  }
}

export { processAutoPipeline };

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

    if (schedule.generateImage) {
      try {
        const imageResult = await generateArticleFeaturedImage(
          article.id,
          generatedArticle.title,
          generatedArticle.excerpt,
          generatedArticle.slug,
          generatedArticle.keywords
        );
        if (imageResult) {
          await storage.updateScheduleRun(runRecord.id, { imageGenerated: true });
        }
      } catch (imgErr) {
        console.error("[Scheduler] Image generation failed for schedule article:", imgErr);
      }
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
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    const daysBeforePublish = settings?.daysBeforePublish ?? 3;

    const windowEnd = new Date();
    windowEnd.setDate(windowEnd.getDate() + daysBeforePublish);
    windowEnd.setHours(23, 59, 59, 999);

    const now = new Date();

    console.log(`[Scheduler] Content plan auto-generation check: window to ${windowEnd.toISOString()}`);

    const dueItems = await db
      .select()
      .from(contentPlanItems)
      .where(
        and(
          eq(contentPlanItems.status, "approved"),
          isNull(contentPlanItems.articleId),
          lte(contentPlanItems.publishDate, windowEnd)
        )
      )
      .limit(3);

    console.log(`[Scheduler] Found ${dueItems.length} approved content plan item(s) due for auto-generation`);

    if (dueItems.length === 0) return;

    for (const item of dueItems) {
      const publishDate = item.publishDate ? new Date(item.publishDate) : null;
      const isPastDue = publishDate && publishDate < now;
      console.log(`[Scheduler] Due item ID=${item.id}, publishDate=${publishDate?.toISOString() ?? "null"}${isPastDue ? " (PAST DUE)" : ""}`);
    }

    const existingArticles = await storage.getArticles();
    const existingTitles = existingArticles.map(a => ({ title: a.title, slug: a.slug }));

    const targetAudience = settings?.defaultAudience || undefined;
    const tone = settings?.defaultTone || undefined;
    const articleLength = (settings?.defaultLength as "short" | "medium" | "long") || "medium";

    for (const item of dueItems) {
      try {
        await db.update(contentPlanItems).set({ status: "generating" }).where(eq(contentPlanItems.id, item.id));

        const keyword = item.searchPhrase;
        const title = item.searchPhrase;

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

        try {
          await generateArticleFeaturedImage(
            article.id,
            fullArticle.title,
            fullArticle.excerpt,
            fullArticle.slug,
            fullArticle.keywords
          );
        } catch (imgErr) {
          console.error("[Scheduler] Featured image generation failed:", imgErr);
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

async function runQuickTasks(): Promise<void> {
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
  } catch (error) {
    console.error("[Scheduler] Quick tasks error:", error);
  }
}

export async function runScheduler(): Promise<void> {
  try {
    await runQuickTasks();
    await processAutoPipeline();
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

    if (schedule.generateImage) {
      try {
        const imageResult = await generateArticleFeaturedImage(
          article.id,
          generatedArticle.title,
          generatedArticle.excerpt,
          generatedArticle.slug,
          generatedArticle.keywords
        );
        if (imageResult) {
          await storage.updateScheduleRun(runRecord.id, { imageGenerated: true });
        }
      } catch (imgErr) {
        console.error("[Scheduler] Image generation failed:", imgErr);
      }
    }

    await storage.updateScheduleRun(runRecord.id, {
      status: 'completed',
      articleId: article.id,
    });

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

let fullSchedulerInterval: NodeJS.Timeout | null = null;
let quickTasksInterval: NodeJS.Timeout | null = null;
let isSchedulerRunning = false;
let isQuickTasksRunning = false;

export function startScheduler(intervalMinutes: number = 180): void {
  if (fullSchedulerInterval) {
    console.log('[Scheduler] Already running');
    return;
  }

  console.log(`[Scheduler] Starting — full pipeline every ${intervalMinutes}min, quick tasks every 5min`);
  
  runScheduler();

  quickTasksInterval = setInterval(async () => {
    if (isQuickTasksRunning) return;
    isQuickTasksRunning = true;
    try {
      await runQuickTasks();
    } finally {
      isQuickTasksRunning = false;
    }
  }, 5 * 60 * 1000);
  
  fullSchedulerInterval = setInterval(async () => {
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
  if (fullSchedulerInterval) {
    clearInterval(fullSchedulerInterval);
    fullSchedulerInterval = null;
  }
  if (quickTasksInterval) {
    clearInterval(quickTasksInterval);
    quickTasksInterval = null;
  }
  console.log('[Scheduler] Stopped');
}
