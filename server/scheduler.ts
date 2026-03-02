import { storage } from "./storage";
import { generateArticle, generateArticleCTA, generateFullArticleFromOutline, generateArticleOutline, generatePerformanceInsights, generateArticleRefresh } from "./anthropic";
import type { TokenUsage } from "./anthropic";
import { processAbandonedCarts } from "./abandoned-cart-scheduler";
import { sendReviewEmail } from "./email";
import { generateArticleFeaturedImage } from "./image-pipeline";
import type { ContentSchedule, PipelineSettings } from "@shared/schema";
import { db } from "./db";
import { eq, and, lte, isNull, sql, gte, inArray, lt, count } from "drizzle-orm";
import { contentPlanItems, contentPlans, articles, contentCosts, magicLinks, pipelineSettings, users, categories, aiFeedbackRules, pageViews, adPlatformConnections, adSpend, adLevelPerformance, adSearchTerms, adOptimizationReports, keywordRankings } from "@shared/schema";
import crypto from "crypto";

const SONNET_INPUT_PRICE_PER_MTK = 3.0;
const SONNET_OUTPUT_PRICE_PER_MTK = 15.0;
const USD_TO_NOK = 11.0;

function estimateCostNok(usage: TokenUsage): number {
  const inputCostUsd = (usage.inputTokens / 1_000_000) * SONNET_INPUT_PRICE_PER_MTK;
  const outputCostUsd = (usage.outputTokens / 1_000_000) * SONNET_OUTPUT_PRICE_PER_MTK;
  return Math.floor((inputCostUsd + outputCostUsd) * USD_TO_NOK);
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
      status: "draft",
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

    let scoredPillarKeywords: Map<string, { score: number; estimatedValue: number }> = new Map();
    let scoredResearchKeywords: Map<string, { score: number; estimatedValue: number }> = new Map();
    try {
      const { scoreKeywordsByRevenuePotential } = await import("./keyword-research");
      const allCandidates = [...focusKeywords, ...researchKeywords];
      if (allCandidates.length > 0) {
        const scored = await scoreKeywordsByRevenuePotential(allCandidates);
        for (const s of scored) {
          const lower = s.keyword.toLowerCase();
          if (focusKeywords.map(k => k.toLowerCase()).includes(lower)) {
            scoredPillarKeywords.set(s.keyword, { score: s.revenueOpportunityScore, estimatedValue: s.estimatedValue });
          }
          if (researchKeywords.map(k => k.toLowerCase()).includes(lower)) {
            scoredResearchKeywords.set(s.keyword, { score: s.revenueOpportunityScore, estimatedValue: s.estimatedValue });
          }
        }

        const sortedPillar = focusKeywords
          .map(k => ({ keyword: k, score: scoredPillarKeywords.get(k)?.score ?? 50 }))
          .sort((a, b) => b.score - a.score);
        focusKeywords.length = 0;
        focusKeywords.push(...sortedPillar.map(s => s.keyword));

        if (researchKeywords.length > 0) {
          const sortedResearch = researchKeywords
            .map(k => ({ keyword: k, score: scoredResearchKeywords.get(k)?.score ?? 50 }))
            .sort((a, b) => b.score - a.score);
          researchKeywords = sortedResearch.map(s => s.keyword);
        }

        console.log(`[Scheduler] Revenue-scored ${allCandidates.length} keywords for prioritization`);
      }
    } catch (err) {
      console.error("[Scheduler] Revenue scoring failed, using default order:", err);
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
      const kwScore = scoredPillarKeywords.get(keyword) || scoredResearchKeywords.get(keyword);

      let assignedTemplate: string | null = null;
      let assignedIntent: string | null = null;
      try {
        const { assignTemplateAndIntent, detectCurrentPhase } = await import("./cold-start-strategy");
        const phase = await detectCurrentPhase();
        const kwSuggestion = scoredResearchKeywords.get(keyword) || scoredPillarKeywords.get(keyword);
        const result = assignTemplateAndIntent(keyword, undefined, phase);
        assignedTemplate = result.template;
        assignedIntent = result.intent;
      } catch (err) {
        console.error("[Scheduler] Cold start template assignment failed:", err);
      }

      await db.insert(contentPlanItems).values({
        planId: plan.id,
        searchPhrase: keyword,
        categoryId,
        publishDate: pubDate,
        dayOfWeek: dayNames[pubDate.getDay()],
        status: "planned",
        track,
        estimatedValue: kwScore?.estimatedValue ?? null,
        searchIntent: assignedIntent,
        articleTemplate: assignedTemplate,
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

    try {
      const { evaluatePhaseTransition, transitionPhase } = await import("./cold-start-strategy");
      const transition = await evaluatePhaseTransition();
      console.log(`[Scheduler] Content phase: ${transition.currentPhase} — ${transition.reason}`);
      if (transition.shouldTransition && transition.nextPhase) {
        await transitionPhase(transition.nextPhase);
        console.log(`[Scheduler] Phase transitioned: ${transition.currentPhase} → ${transition.nextPhase}`);
      }
    } catch (phaseErr) {
      console.error("[Scheduler] Phase evaluation failed:", phaseErr);
    }

    if ((pillarCreated + researchCreated) > 0 && settings.reviewerEmail) {
      try {
        const { sendContentPlanReadyEmail } = await import("./email");
        const monthNames = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
        const targetMonth = uncoveredDates[0].getMonth();
        const targetYear = uncoveredDates[0].getFullYear();
        const domain = process.env.SITE_DOMAIN || "betakaroten.pro";
        await sendContentPlanReadyEmail({
          adminEmail: settings.reviewerEmail,
          monthName: monthNames[targetMonth],
          year: targetYear,
          itemCount: pillarCreated + researchCreated,
          pillarCount: pillarCreated,
          researchCount: researchCreated,
          adminUrl: `https://${domain}/admin`,
        });
      } catch (emailErr) {
        console.error("[Scheduler] Failed to send plan notification email:", emailErr);
      }
    }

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

        let effectiveLength = articleLength;
        if (item.articleTemplate) {
          try {
            const { getTemplateConfig } = await import("./cold-start-strategy");
            const tmplConfig = getTemplateConfig(item.articleTemplate as any);
            effectiveLength = tmplConfig.lengthSetting;
          } catch {}
        }

        const fullArticle = await generateFullArticleFromOutline(
          keyword,
          title,
          outline,
          effectiveLength,
          targetAudience,
          tone,
          item.notes || undefined,
          undefined,
          item.articleTemplate || undefined,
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

          const baseUrl = process.env.SITE_URL || "https://betakaroten.pro";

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

async function processRankTracking(): Promise<void> {
  try {
    const lastRankCheck = rankTrackingLastRun;
    const now = new Date();
    const oneDayMs = 24 * 60 * 60 * 1000;

    if (lastRankCheck && (now.getTime() - lastRankCheck.getTime()) < oneDayMs) {
      return;
    }

    const { checkKeywordRankings, isDataForSEOConfigured } = await import("./dataforseo");
    if (!isDataForSEOConfigured()) {
      return;
    }

    const publishedArticles = await db
      .select({
        id: articles.id,
        slug: articles.slug,
        keywords: articles.keywords,
        searchPhrase: articles.searchPhrase,
      })
      .from(articles)
      .where(eq(articles.status, "published"));

    const keywordToArticle = new Map<string, string>();
    const keywordSet = new Set<string>();
    for (const a of publishedArticles) {
      if (a.searchPhrase) {
        const kw = a.searchPhrase.trim().toLowerCase();
        keywordSet.add(kw);
        keywordToArticle.set(kw, a.id);
      }
      if (a.keywords) {
        for (const kw of a.keywords.split(",")) {
          const trimmed = kw.trim().toLowerCase();
          if (trimmed.length > 0) {
            keywordSet.add(trimmed);
            if (!keywordToArticle.has(trimmed)) keywordToArticle.set(trimmed, a.id);
          }
        }
      }
    }

    const allKeywords = Array.from(keywordSet).slice(0, 100);
    if (allKeywords.length === 0) {
      console.log("[Scheduler] Rank tracking: no keywords to check");
      return;
    }

    console.log(`[Scheduler] Daily rank tracking: checking ${allKeywords.length} keywords`);

    const existingRankings = await storage.getKeywordRankings();
    const previousPositions = new Map<string, number | null>();
    for (const r of existingRankings) {
      if (!previousPositions.has(r.keyword.toLowerCase())) {
        previousPositions.set(r.keyword.toLowerCase(), r.position);
      }
    }

    const BATCH_SIZE = 20;
    let savedCount = 0;
    for (let i = 0; i < allKeywords.length; i += BATCH_SIZE) {
      const batch = allKeywords.slice(i, i + BATCH_SIZE);
      const results = await checkKeywordRankings(batch);

      for (const result of results) {
        const prevPos = previousPositions.get(result.keyword.toLowerCase()) ?? null;
        const articleId = keywordToArticle.get(result.keyword.toLowerCase()) || null;
        await storage.createKeywordRanking({
          keyword: result.keyword,
          position: result.position,
          previousPosition: prevPos,
          url: result.url,
          searchVolume: result.searchVolume,
          articleId,
        });
        savedCount++;
      }

      if (i + BATCH_SIZE < allKeywords.length) {
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }

    const { systemEvents: sysEventsTable } = await import("@shared/schema");
    const improved = savedCount > 0 ? await db.select({ cnt: count() }).from(keywordRankings)
      .where(and(
        gte(keywordRankings.checkedAt, new Date(now.getTime() - 60000)),
        sql`${keywordRankings.position} < ${keywordRankings.previousPosition}`
      )) : [{ cnt: 0 }];

    await db.insert(sysEventsTable).values({
      type: "rank_check",
      title: `Søkeordsjekk fullført: ${savedCount} søkeord`,
      detail: `${Number(improved[0]?.cnt || 0)} forbedret`,
      severity: "info",
    });

    rankTrackingLastRun = now;
    console.log(`[Scheduler] Daily rank tracking: saved ${savedCount} ranking results`);
  } catch (error) {
    console.error("[Scheduler] Rank tracking error:", error);
  }
}

let rankTrackingLastRun: Date | null = null;

async function processAutoTuning(): Promise<void> {
  try {
    const now = new Date();
    if (autoTuningLastRun && (now.getTime() - autoTuningLastRun.getTime()) < 7 * 24 * 60 * 60 * 1000) {
      return;
    }

    const { runAutoTuning } = await import("./auto-tuning");
    const result = await runAutoTuning();
    autoTuningLastRun = now;
    console.log(`[Scheduler] Auto-tuning: ${result.adjustments} adjustments (phase: ${result.phase})`);
  } catch (error) {
    console.error("[Scheduler] Auto-tuning error:", error);
  }
}

let autoTuningLastRun: Date | null = null;

export { processRankTracking, processAutoTuning };

let lastAdSyncHour: number | null = null;
const AD_SYNC_HOURS = [7, 12, 19];

async function processAdSync(force: boolean = false): Promise<{ synced: string[]; errors: string[] }> {
  const synced: string[] = [];
  const errors: string[] = [];

  try {
    const now = new Date();
    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));

    if (!force) {
      if (!AD_SYNC_HOURS.includes(norwayHour)) return { synced, errors };
      if (lastAdSyncHour === norwayHour) return { synced, errors };
    }

    const connections = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.status, "connected"));
    if (connections.length === 0) return { synced, errors };

    console.log(`[AdSync] Starting ad data sync for ${connections.length} platform(s)...`);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    for (const conn of connections) {
      try {
        if (conn.platform === "google") {
          const { syncGoogleAdsData } = await import("./google-ads");
          await syncGoogleAdsData(yesterday, today);
          synced.push("google");
        } else if (conn.platform === "meta") {
          const { syncMetaAdsData } = await import("./meta-ads");
          await syncMetaAdsData(conn.accountId || "", conn.accessToken || "", yesterday, today);
          synced.push("meta");
        }

        await db.update(adPlatformConnections)
          .set({
            lastSyncAt: now,
            lastSuccessfulSync: now,
            consecutiveErrors: 0,
            syncError: null,
            updatedAt: now,
          })
          .where(eq(adPlatformConnections.id, conn.id));

        console.log(`[AdSync] ${conn.platform} sync complete`);
      } catch (err: any) {
        const errorMsg = err?.message || "Unknown error";
        errors.push(`${conn.platform}: ${errorMsg}`);
        console.error(`[AdSync] ${conn.platform} sync error:`, errorMsg);

        const newErrors = (conn.consecutiveErrors || 0) + 1;
        await db.update(adPlatformConnections)
          .set({
            lastSyncAt: now,
            consecutiveErrors: newErrors,
            syncError: errorMsg,
            updatedAt: now,
          })
          .where(eq(adPlatformConnections.id, conn.id));

        if (newErrors >= 3) {
          try {
            const { sendAdSyncErrorEmail } = await import("./email");
            await sendAdSyncErrorEmail(conn.platform, errorMsg, newErrors);
          } catch {}
        }
      }
    }

    if (!force) lastAdSyncHour = norwayHour;
    console.log(`[AdSync] Done. Synced: ${synced.join(", ") || "none"}. Errors: ${errors.join(", ") || "none"}`);
  } catch (error) {
    console.error("[AdSync] Fatal error:", error);
  }

  return { synced, errors };
}

export { processAdSync };

let lastDropoutAnalysisRun: string | null = null;
let lastAudienceSyncRun: string | null = null;
let lastHypothesisLoopRun: string | null = null;
let lastModelRetrainingRun: string | null = null;

async function processDropoutAnalysis(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const today = now.toISOString().split("T")[0];

  if (hour !== 1 || lastDropoutAnalysisRun === today) return;

  try {
    console.log("[Scheduler] Running dropout analysis...");
    const { batchAnalyzeDropouts, recomputeHypothesisPerformance } = await import("./dropout-analyzer");
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const analyzed = await batchAnalyzeDropouts(since);
    await recomputeHypothesisPerformance();
    lastDropoutAnalysisRun = today;
    console.log(`[Scheduler] Dropout analysis complete: ${analyzed} profiles created`);
  } catch (error) {
    console.error("[Scheduler] Dropout analysis error:", error);
  }
}

async function processAutomatedAudienceSync(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const today = now.toISOString().split("T")[0];

  if (hour !== 2 || lastAudienceSyncRun === today) return;

  try {
    console.log("[Scheduler] Running audience sync...");
    const { audienceSegments, audienceSyncRuns } = await import("@shared/schema");
    const { eq, and, sql: sqlTag } = await import("drizzle-orm");
    const { db: database } = await import("./db");

    const activeSegments = await database.select().from(audienceSegments)
      .where(eq(audienceSegments.isActive, true));

    for (const segment of activeSegments) {
      try {
        const audienceName = `${segment.name} - ${today}`;
        const [run] = await database.insert(audienceSyncRuns).values({
          segmentId: segment.id,
          platform: "both",
          status: "running",
          audienceName,
        }).returning();

        const customerRows = await database.execute(
          sqlTag`SELECT email, phone, "firstName", "lastName", "zipCode", city FROM orders WHERE email IS NOT NULL OR phone IS NOT NULL GROUP BY email, phone, "firstName", "lastName", "zipCode", city`
        );
        const customers = (customerRows.rows || []) as Array<{email?: string; phone?: string; firstName?: string; lastName?: string; zipCode?: string; city?: string}>;
        const userDataList = customers.map((c: any) => ({
          email: c.email || "", phone: c.phone || "",
          firstName: c.firstName || "", lastName: c.lastName || "",
          zipCode: c.zipCode || "", city: c.city || "", country: "NO",
        })).filter((u: any) => u.email || u.phone);

        let exported = 0;
        const errors: string[] = [];
        let googleJobResourceName: string | null = null;

        try {
          const { createCustomAudience, uploadCustomAudienceUsers } = await import("./meta-ads");
          let metaAudienceId = segment.remoteMetaAudienceId;
          if (!metaAudienceId) {
            const audience = await createCustomAudience(audienceName, segment.description || "");
            metaAudienceId = audience.id;
            await database.update(audienceSegments).set({ remoteMetaAudienceId: metaAudienceId }).where(eq(audienceSegments.id, segment.id));
          }
          if (metaAudienceId) {
            const result = await uploadCustomAudienceUsers(metaAudienceId, userDataList);
            exported += result.numReceived || 0;
          }
        } catch (err: any) {
          errors.push(`Meta: ${err.message}`);
        }

        try {
          const { createCustomerMatchAudience, uploadCustomerMatchList, hashUserDataForCustomerMatch } = await import("./google-ads");
          let googleResourceName = segment.remoteGoogleAudienceId;
          if (!googleResourceName) {
            const audience = await createCustomerMatchAudience(audienceName);
            googleResourceName = audience.userListResourceName;
            await database.update(audienceSegments).set({ remoteGoogleAudienceId: googleResourceName }).where(eq(audienceSegments.id, segment.id));
          }
          if (googleResourceName) {
            const hashedUsers = userDataList.map((u: any) => hashUserDataForCustomerMatch({
              email: u.email, phone: u.phone,
              firstName: u.firstName, lastName: u.lastName,
              zipCode: u.zipCode, countryCode: u.country,
            }));
            const uploadResult = await uploadCustomerMatchList(googleResourceName, hashedUsers);
            googleJobResourceName = uploadResult.jobResourceName;
            exported += userDataList.length;
          }
        } catch (err: any) {
          errors.push(`Google: ${err.message}`);
        }

        const syncStatus = errors.length > 0 ? (exported > 0 ? "partial" : "failed") : (googleJobResourceName ? "running" : "completed");
        await database.update(audienceSyncRuns).set({
          status: syncStatus,
          matchedUsers: customers.length,
          exportedUsers: exported,
          errorMessage: errors.length > 0 ? errors.join("; ") : null,
          remoteJobResourceName: googleJobResourceName,
          completedAt: syncStatus === "running" ? null : new Date(),
        }).where(eq(audienceSyncRuns.id, run.id));

        await database.update(audienceSegments).set({
          lastSyncAt: new Date(),
          estimatedSize: customers.length,
          updatedAt: new Date(),
        }).where(eq(audienceSegments.id, segment.id));

        console.log(`[Scheduler] Synced segment: ${segment.name} (${exported} users, ${errors.length} errors)`);
      } catch (err) {
        console.error(`[Scheduler] Sync error for ${segment.name}:`, err);
      }
    }
    lastAudienceSyncRun = today;
  } catch (error) {
    console.error("[Scheduler] Audience sync error:", error);
  }
}

async function processCustomerMatchJobPolling(): Promise<void> {
  try {
    const { audienceSyncRuns } = await import("@shared/schema");
    const { eq, and, isNotNull } = await import("drizzle-orm");
    const { db: database } = await import("./db");

    const pendingRuns = await database.select().from(audienceSyncRuns)
      .where(and(
        eq(audienceSyncRuns.status, "running"),
        isNotNull(audienceSyncRuns.remoteJobResourceName)
      ));

    if (pendingRuns.length === 0) return;

    const { checkCustomerMatchJobStatus } = await import("./google-ads");

    for (const run of pendingRuns) {
      try {
        const jobStatus = await checkCustomerMatchJobStatus(run.remoteJobResourceName!);
        if (jobStatus.status === "SUCCESS") {
          await database.update(audienceSyncRuns).set({
            status: "completed",
            completedAt: new Date(),
          }).where(eq(audienceSyncRuns.id, run.id));
          console.log(`[Scheduler] Customer Match job completed: ${run.remoteJobResourceName}`);
        } else if (jobStatus.status === "FAILED") {
          await database.update(audienceSyncRuns).set({
            status: "failed",
            errorMessage: `Google job failed: ${jobStatus.failureReason || "unknown"}`,
            completedAt: new Date(),
          }).where(eq(audienceSyncRuns.id, run.id));
          console.error(`[Scheduler] Customer Match job failed: ${run.remoteJobResourceName} — ${jobStatus.failureReason}`);
        }
      } catch (err: any) {
        console.error(`[Scheduler] Job poll error for ${run.remoteJobResourceName}:`, err.message);
      }
    }
  } catch (error) {
    console.error("[Scheduler] Customer Match job polling error:", error);
  }
}

async function processHypothesisLoopClosing(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const today = now.toISOString().split("T")[0];

  if (hour !== 3 || lastHypothesisLoopRun === today) return;

  try {
    console.log("[Scheduler] Running hypothesis loop closing...");
    const { closeHypothesisLoop } = await import("./dropout-analyzer");
    const { db: database } = await import("./db");
    const { orders, dropoutProfiles } = await import("@shared/schema");
    const { sql } = await import("drizzle-orm");

    const recentConversions = await database.execute(sql`
      SELECT o.id as order_id, o.visitor_id
      FROM orders o
      WHERE o.status IN ('completed', 'processing')
        AND o.created_at >= NOW() - INTERVAL '24 hours'
        AND o.visitor_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM dropout_profiles dp
          WHERE dp.visitor_id = o.visitor_id AND dp.converted = false
        )
    `);

    const rows = (recentConversions.rows || recentConversions) as any[];
    for (const row of rows) {
      try {
        await closeHypothesisLoop(row.visitor_id, row.order_id);
      } catch {}
    }

    lastHypothesisLoopRun = today;
    console.log(`[Scheduler] Hypothesis loop: closed ${rows.length} conversion(s)`);
  } catch (error) {
    console.error("[Scheduler] Hypothesis loop error:", error);
  }
}

async function processModelRetraining(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const day = now.getUTCDay();
  const today = now.toISOString().split("T")[0];

  if (day !== 0 || hour !== 4 || lastModelRetrainingRun === today) return;

  try {
    console.log("[Scheduler] Running weekly model retraining...");
    const { trainConversionModel, discoverVisitorClusters } = await import("./prediction-engine");

    const modelResult = await trainConversionModel();
    const clusters = await discoverVisitorClusters();

    lastModelRetrainingRun = today;
    console.log(`[Scheduler] Model v${modelResult.version} trained (${(modelResult.accuracy * 100).toFixed(1)}% acc), ${clusters.length} clusters discovered`);
  } catch (error) {
    console.error("[Scheduler] Model retraining error:", error);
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
    await processAdSync();
    await processDropoutAnalysis();
    await processAutomatedAudienceSync();
    await processCustomerMatchJobPolling();
    await processHypothesisLoopClosing();
    await processModelRetraining();
  } catch (error) {
    console.error("[Scheduler] Quick tasks error:", error);
  }
}

let lastContentRefreshRun: string | null = null;

async function processContentRefresh(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    if (dayOfWeek !== 1) return;

    const todayStr = now.toISOString().split("T")[0];
    if (lastContentRefreshRun === todayStr) return;

    console.log("[Scheduler] Running content refresh check...");

    const { scoreArticle } = await import("./seo-scorer");

    const publishedArticles = await db
      .select()
      .from(articles)
      .where(eq(articles.status, "published"));

    if (publishedArticles.length === 0) {
      lastContentRefreshRun = todayStr;
      return;
    }

    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const fifteenDaysAgo = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000);

    const slugs = publishedArticles.map(a => `/blogg/${a.slug}`);

    const [currentViewsBatch, previousViewsBatch] = await Promise.all([
      slugs.length > 0
        ? db.select({ url: pageViews.url, viewCount: sql<number>`COUNT(*)` })
            .from(pageViews)
            .where(and(inArray(pageViews.url, slugs), gte(pageViews.createdAt, fifteenDaysAgo)))
            .groupBy(pageViews.url)
        : [],
      slugs.length > 0
        ? db.select({ url: pageViews.url, viewCount: sql<number>`COUNT(*)` })
            .from(pageViews)
            .where(and(inArray(pageViews.url, slugs), gte(pageViews.createdAt, thirtyDaysAgo), lt(pageViews.createdAt, fifteenDaysAgo)))
            .groupBy(pageViews.url)
        : [],
    ]);

    const currentMap = new Map(currentViewsBatch.map(v => [v.url, Number(v.viewCount)]));
    const previousMap = new Map(previousViewsBatch.map(v => [v.url, Number(v.viewCount)]));

    const candidates: {
      article: typeof publishedArticles[0];
      improvementScore: number;
      issues: string[];
    }[] = [];

    for (const article of publishedArticles) {
      const articleUrl = `/blogg/${article.slug}`;
      const currentViews = currentMap.get(articleUrl) || 0;
      const previousViews = previousMap.get(articleUrl) || 0;
      const trafficDecline = previousViews > 0
        ? ((currentViews - previousViews) / previousViews) * 100
        : 0;

      const issues: string[] = [];
      if ((article.seoScore || 0) < 60) issues.push("Lav SEO-score");
      if ((article.readabilityScore || 0) > 45) issues.push("For vanskelig lesbarhet (LIX)");
      if ((article.readabilityScore || 0) < 25 && (article.readabilityScore || 0) > 0) issues.push("For enkelt språk (LIX)");
      if ((article.llmScore || 0) < 50) issues.push("Lav LLM/GEO-score");
      if (trafficDecline < -20) issues.push(`Trafikknedgang ${Math.round(trafficDecline)}%`);

      const improvementScore = (
        Math.max(0, 100 - (article.seoScore || 0)) * 0.3 +
        Math.max(0, 100 - (article.llmScore || 0)) * 0.3 +
        Math.abs(Math.min(0, trafficDecline)) * 0.4
      );

      if (improvementScore > 60 && issues.length > 0) {
        candidates.push({ article, improvementScore, issues });
      }
    }

    candidates.sort((a, b) => b.improvementScore - a.improvementScore);
    const topCandidates = candidates.slice(0, 2);

    if (topCandidates.length === 0) {
      console.log("[Scheduler] Content refresh: no candidates with score > 60");
      lastContentRefreshRun = todayStr;
      return;
    }

    console.log(`[Scheduler] Content refresh: processing ${topCandidates.length} candidate(s)`);

    const [settings] = await db.select().from(pipelineSettings).limit(1);

    for (const candidate of topCandidates) {
      try {
        const article = candidate.article;

        const scores = scoreArticle({
          content: article.content,
          title: article.title,
          metaTitle: article.metaTitle,
          metaDescription: article.metaDescription,
          keywords: article.keywords,
          featuredImageUrl: article.featuredImageUrl,
          featuredImageAlt: article.featuredImageAlt,
          faqSchema: article.faqSchema,
          shortAnswer: article.shortAnswer,
          definitions: article.definitions,
          howToSteps: article.howToSteps,
          citations: article.citations,
        });

        const seoWeaknesses = Object.entries(scores.seoDetails || {})
          .filter(([, v]: [string, any]) => v.score < v.max * 0.6)
          .map(([k, v]: [string, any]) => `${k}: ${v.score}/${v.max} - ${v.suggestion || "Trenger forbedring"}`);

        const llmWeaknesses = Object.entries(scores.llmDetails || {})
          .filter(([, v]: [string, any]) => v.score < v.max * 0.6)
          .map(([k, v]: [string, any]) => `${k}: ${v.score}/${v.max} - ${v.suggestion || "Trenger forbedring"}`);

        const allWeaknesses = [...seoWeaknesses, ...llmWeaknesses, ...candidate.issues];

        const refreshResult = await generateArticleRefresh({
          existingTitle: article.title,
          existingContent: article.content,
          existingExcerpt: article.excerpt || "",
          existingMetaTitle: article.metaTitle || "",
          existingMetaDescription: article.metaDescription || "",
          keywords: article.keywords || "",
          weaknesses: allWeaknesses,
          improvementSuggestions: candidate.issues,
        });

        await db.update(articles).set({
          title: refreshResult.title,
          content: refreshResult.content,
          excerpt: refreshResult.excerpt,
          metaTitle: refreshResult.metaTitle,
          metaDescription: refreshResult.metaDescription,
          shortAnswer: refreshResult.shortAnswer,
          status: "draft",
          reviewStatus: "pending_review",
          refreshedAt: now,
          refreshCount: sql`COALESCE(${articles.refreshCount}, 0) + 1`,
          updatedAt: now,
        }).where(eq(articles.id, article.id));

        if (refreshResult.usage) {
          await recordContentCost(article.id, "ai_refresh", refreshResult.usage, "Automatisk artikkelfornyelse");
        }

        const reviewEmail = settings?.reviewerEmail || null;
        if (reviewEmail) {
          const [adminUser] = await db.select().from(users).where(eq(users.role, "admin")).limit(1);
          if (adminUser) {
            const token = crypto.randomBytes(32).toString("hex");
            const hashedToken = crypto.createHash("sha256").update(token).digest("hex");
            const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

            await db.insert(magicLinks).values({
              token: hashedToken,
              userId: adminUser.id,
              articleId: article.id,
              expiresAt,
            });

            await db.update(articles).set({
              reviewToken: token,
              reviewTokenExpires: expiresAt,
            }).where(eq(articles.id, article.id));

            const baseUrl = process.env.SITE_URL || "https://betakaroten.pro";

            const refreshedContent = refreshResult.content || "";
            const sectionCount = (refreshedContent.match(/<h2[\s>]|<h3[\s>]|<figure[\s>]/gi) || []).length + 1;

            sendReviewEmail({
              adminEmail: reviewEmail,
              articleTitle: `[Oppdatert] ${refreshResult.title}`,
              articleExcerpt: refreshResult.excerpt || "",
              publishDate: "Venter på godkjenning",
              magicLinkUrl: `${baseUrl}/api/auth/magic/${token}`,
              sectionCount,
            }).catch(err => console.error("[Scheduler] Refresh review email failed:", err));
          }
        }

        console.log(`[Scheduler] Content refresh: updated article "${article.title}" (score: ${Math.round(candidate.improvementScore)})`);
      } catch (err) {
        console.error(`[Scheduler] Content refresh failed for article ${candidate.article.id}:`, err);
      }
    }

    lastContentRefreshRun = todayStr;
    console.log(`[Scheduler] Content refresh: completed ${topCandidates.length} refresh(es)`);
  } catch (error) {
    console.error("[Scheduler] Content refresh error:", error);
  }
}

export { processContentRefresh };

let lastPerformanceMemoryRun: string | null = null;

async function processPerformanceMemory(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    if (dayOfWeek !== 0) return;

    const todayStr = now.toISOString().split("T")[0];
    if (lastPerformanceMemoryRun === todayStr) return;

    console.log("[Scheduler] Running Layer 3 Performance Memory generation...");

    const insights = await generatePerformanceInsights();

    if (insights.length === 0) {
      console.log("[Scheduler] Performance Memory: no data to generate insights from");
      lastPerformanceMemoryRun = todayStr;
      return;
    }

    await db.update(aiFeedbackRules)
      .set({ isActive: false })
      .where(and(eq(aiFeedbackRules.ruleType, "performance"), eq(aiFeedbackRules.isActive, true)));

    for (const insight of insights) {
      await db.insert(aiFeedbackRules).values({
        rule: insight.rule,
        ruleType: "performance",
        sourceType: "performance_analysis",
        category: insight.category,
        weight: insight.weight,
        isActive: true,
        timesApplied: 0,
      });
    }

    lastPerformanceMemoryRun = todayStr;
    console.log(`[Scheduler] Performance Memory: generated ${insights.length} new rules`);
  } catch (error) {
    console.error("[Scheduler] Performance Memory error:", error);
  }
}

export { processPerformanceMemory };

let lastAdOptimizationRun: string | null = null;

async function processWeeklyAdOptimization(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    if (dayOfWeek !== 1) return;

    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));
    if (norwayHour < 8 || norwayHour > 10) return;

    const todayStr = now.toISOString().split("T")[0];
    if (lastAdOptimizationRun === todayStr) return;

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const allAds = await db.select().from(adLevelPerformance)
      .where(gte(adLevelPerformance.date, thirtyDaysAgo));

    if (allAds.length < 3) {
      console.log("[Scheduler] Weekly ad optimization: not enough ad data yet");
      return;
    }

    console.log("[Scheduler] Generating weekly ad optimization report...");

    const sorted = [...allAds].sort((a, b) => parseFloat(String(b.roas || "0")) - parseFloat(String(a.roas || "0")));
    const topAds = sorted.slice(0, 5);
    const bottomAds = sorted.filter(a => (a.spend || 0) > 100).slice(-5);

    const { generateAdOptimization } = await import("./anthropic");
    const report = await generateAdOptimization(topAds, bottomAds);

    await db.insert(adOptimizationReports).values({
      reportJson: report,
      periodStart: thirtyDaysAgo,
      periodEnd: now,
    });

    lastAdOptimizationRun = todayStr;

    try {
      const { sendAdSyncErrorEmail } = await import("./email");
      const { client, fromEmail } = await (await import("./email")).getResendClient?.() || { client: null, fromEmail: null };
    } catch {}

    console.log("[Scheduler] Weekly ad optimization report generated");
  } catch (error) {
    console.error("[Scheduler] Weekly ad optimization error:", error);
  }
}

async function processMarketingAiScheduledJobs(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    const hour = now.getHours();

    if (dayOfWeek === 0 && hour >= 5 && hour <= 7) {
      console.log("[Scheduler] Running weekly AI strategy review (Sunday)");
      try {
        const { runWeeklyStrategyReview } = await import("./marketing-strategist");
        const result = await runWeeklyStrategyReview();
        console.log(`[Scheduler] AI strategy review: ${result.knowledgeEntries} entries, ${result.proposals} proposals`);
      } catch (err) {
        console.error("[Scheduler] AI strategy review failed:", err);
      }
    }

    if (dayOfWeek === 1 && hour >= 7 && hour <= 9) {
      console.log("[Scheduler] Running weekly market research (Monday)");
      try {
        const { runMarketResearch } = await import("./marketing-strategist");
        const result = await runMarketResearch();
        console.log(`[Scheduler] Market research: ${result.knowledgeEntries} entries, ${result.proposals} proposals`);
      } catch (err) {
        console.error("[Scheduler] Market research failed:", err);
      }
    }
  } catch (error) {
    console.error("[Scheduler] Marketing AI scheduled jobs error:", error);
  }
}

export async function runScheduler(): Promise<void> {
  try {
    await runQuickTasks();
    await processAutoPipeline();
    await processContentPlanAutoGeneration();
    await processRankTracking();
    await processAutoTuning();
    await processPerformanceMemory();
    await processContentRefresh();
    await processWeeklyAdOptimization();
    await processMarketingAiScheduledJobs();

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
