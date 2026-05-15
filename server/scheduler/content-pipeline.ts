import { storage } from "../storage";
import { generateArticle, generateArticleCTA, generateFullArticleFromOutline, generateArticleOutline, generateArticleComplete, generatePerformanceInsights, generateArticleRefresh, enhanceWithInternalLinks, enhanceWithExternalLinks, WRITING_STYLES, IMAGE_STYLES, getWritingStyle } from "../anthropic";
import type { TokenUsage } from "../anthropic";
import { generateArticleFeaturedImage, processArticleImages } from "../image-pipeline";
import type { ContentSchedule, PipelineSettings } from "@shared/schema";
import { db } from "../db";
import { eq, and, lte, isNull, sql, gte, inArray, lt, count, or } from "drizzle-orm";
import { contentPlanItems, contentPlans, articles, contentCosts, magicLinks, pipelineSettings, users, categories, aiFeedbackRules, pageViews } from "@shared/schema";
import { sendReviewEmail } from "../email";
import crypto from "crypto";
import { logger } from "../logger";

export const SONNET_INPUT_PRICE_PER_MTK = 3.0;
export const SONNET_OUTPUT_PRICE_PER_MTK = 15.0;
export const USD_TO_NOK = 11.0;

export function selectNextWritingStyle(currentIndex: number): { style: typeof WRITING_STYLES[number]; nextIndex: number } {
  const nextIndex = (currentIndex + 1) % WRITING_STYLES.length;
  return { style: WRITING_STYLES[nextIndex], nextIndex };
}

export function selectNextImageStyle(currentIndex: number): { style: string; nextIndex: number } {
  const nextIndex = (currentIndex + 1) % IMAGE_STYLES.length;
  return { style: IMAGE_STYLES[nextIndex], nextIndex };
}

export function estimateCostNok(usage: TokenUsage): number {
  const inputCostUsd = (usage.inputTokens / 1_000_000) * SONNET_INPUT_PRICE_PER_MTK;
  const outputCostUsd = (usage.outputTokens / 1_000_000) * SONNET_OUTPUT_PRICE_PER_MTK;
  return Math.floor((inputCostUsd + outputCostUsd) * USD_TO_NOK);
}

export async function recordContentCost(articleId: string, costType: string, usage: TokenUsage, description?: string): Promise<void> {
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
  } catch (err: unknown) {
    logger.error("Scheduler", "Failed to record content cost", { error: String(err) });
  }
}

export function calculateNextRunTime(schedule: ContentSchedule): Date {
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

export function getRandomKeyword(keywords: string): string {
  const keywordList = keywords.split(',').map(k => k.trim()).filter(k => k.length > 0);
  if (keywordList.length === 0) return 'betakaroten kosttilskudd';
  return keywordList[Math.floor(Math.random() * keywordList.length)];
}

export function getRandomCategoryId(categoryIds: string): string | null {
  const ids = categoryIds.split(',').map(id => id.trim()).filter(id => id.length > 0);
  if (ids.length === 0) return null;
  return ids[Math.floor(Math.random() * ids.length)];
}

export const DAY_MAP: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

export function getUpcomingPublishDates(publishDays: string[], daysAhead: number): Date[] {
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

function getDaysInCurrentMonth(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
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

export async function recoverStuckItems(): Promise<void> {
  try {
    const stuckItems = await db
      .select({ id: contentPlanItems.id, searchPhrase: contentPlanItems.searchPhrase })
      .from(contentPlanItems)
      .where(eq(contentPlanItems.status, "generating"));
    if (stuckItems.length > 0) {
      for (const item of stuckItems) {
        await db.update(contentPlanItems).set({
          status: "failed",
          lastError: "Generering ble avbrutt (serveren ble restartet under generering)",
        }).where(eq(contentPlanItems.id, item.id));
      }
      logger.info("Scheduler", `Recovered ${stuckItems.length} stuck item(s) as failed: ${stuckItems.map(i => i.searchPhrase).join(", ")}`);
    }
  } catch (err: unknown) {
    logger.error("Scheduler", "Stuck item recovery error", { error: String(err) });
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
    logger.info("Scheduler", `Auto-pipeline: opprettet plan for ${month}/${year}`);
  }
  return plan;
}

export async function processAutoPipeline(forceRun = false): Promise<void> {
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    if (!settings) return;

    if (!forceRun && !settings.autoGenerateProposals) return;

    const focusKeywords = settings.focusKeywords
      ? settings.focusKeywords.split(",").map(k => k.trim()).filter(k => k.length > 0)
      : [];
    if (focusKeywords.length === 0) {
      logger.info("Scheduler", "Auto-pipeline: ingen fokus-nøkkelord konfigurert, hopper over");
      return;
    }

    const now = new Date();
    const currentHour = now.getHours();
    const todayStr = now.toISOString().split("T")[0];

    const lastRunStr = settings.lastProposalGeneratedAt
      ? new Date(settings.lastProposalGeneratedAt).toISOString().split("T")[0]
      : null;

    if (!forceRun) {
      const generationHour = settings.generationHour ?? 5;
      if (Math.abs(currentHour - generationHour) > 1 && Math.abs(currentHour - generationHour) < 23) return;
      if (lastRunStr === todayStr) return;
    }

    const isFirstOfMonth = now.getDate() === 1 || (now.getDate() === 2 && !lastRunStr);

    logger.info("Scheduler", `Auto-pipeline: kjører for ${todayStr}, kl ${currentHour}:00${isFirstOfMonth ? " (MÅNEDLIG PLANLEGGING)" : ""}`);

    let publishDays: string[];
    try { publishDays = settings.publishDays ? JSON.parse(settings.publishDays) : []; } catch { publishDays = []; }
    if (publishDays.length === 0) {
      logger.info("Scheduler", "Auto-pipeline: ingen publiseringsdager valgt, hopper over");
      return;
    }

    const daysBeforePublish = settings.daysBeforePublish ?? 3;
    const lookAheadDays = isFirstOfMonth
      ? getDaysInCurrentMonth(now)
      : daysBeforePublish + 7;
    const upcomingDates = getUpcomingPublishDates(publishDays, lookAheadDays);
    if (upcomingDates.length === 0) {
      logger.info("Scheduler", "Auto-pipeline: ingen kommende publiseringsdatoer funnet");
      return;
    }

    if (isFirstOfMonth) {
      logger.info("Scheduler", `Månedlig planlegging: genererer plan for hele måneden (${upcomingDates.length} publiseringsdatoer)`);
    }

    const pillarFreq = settings.pillarFrequency ?? settings.articlesPerWeek ?? 2;
    const researchFreq = settings.researchEnabled ? (settings.researchFrequency ?? 1) : 0;
    const totalPerWeek = pillarFreq + researchFreq;
    const maxItems = isFirstOfMonth
      ? upcomingDates.length
      : Math.min(upcomingDates.length, totalPerWeek * 2);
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
      logger.info("Scheduler", "Auto-pipeline: alle kommende datoer er dekket");
      await db.update(pipelineSettings).set({ lastProposalGeneratedAt: now }).where(eq(pipelineSettings.id, settings.id));
      return;
    }

    logger.info("Scheduler", `Auto-pipeline: ${uncoveredDates.length} udekket dato(er), oppretter plan-elementer`);

    let keywordIdx = settings.lastKeywordIndex ?? 0;
    let pillarCreated = 0;
    let researchCreated = 0;
    const dayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

    let researchKeywords: string[] = [];
    if (researchFreq > 0) {
      try {
        const { discoverOpportunityKeywords } = await import("../keyword-research");
        const weekSinceLastResearch = !settings.lastResearchRunAt ||
          (now.getTime() - new Date(settings.lastResearchRunAt).getTime()) > 6 * 24 * 60 * 60 * 1000;

        if (weekSinceLastResearch || forceRun) {
          logger.info("Scheduler", "Running keyword research...");
          const opportunities = await discoverOpportunityKeywords(focusKeywords);
          researchKeywords = opportunities.map(o => o.keyword);
          if (opportunities.length > 0) {
            const { saveDiscoveredKeywords } = await import("../keyword-research");
            await saveDiscoveredKeywords(opportunities);
            await db.update(pipelineSettings).set({ lastResearchRunAt: now }).where(eq(pipelineSettings.id, settings.id));
            logger.info("Scheduler", `Research: fant og lagret ${opportunities.length} muligheter`);
          } else {
            logger.info("Scheduler", "Research: ingen nye muligheter funnet");
          }
        } else {
          const { getRecentResearchKeywords } = await import("../keyword-research");
          researchKeywords = await getRecentResearchKeywords(researchFreq * 2);
        }
      } catch (err: unknown) {
        logger.error("Scheduler", "Keyword research failed, continuing with pillar only", { error: String(err) });
      }
    }

    let scoredPillarKeywords: Map<string, { score: number; estimatedValue: number }> = new Map();
    let scoredResearchKeywords: Map<string, { score: number; estimatedValue: number }> = new Map();
    try {
      const { scoreKeywordsByRevenuePotential } = await import("../keyword-research");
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

        logger.info("Scheduler", `Revenue-scored ${allCandidates.length} keywords for prioritization`);
      }
    } catch (err: unknown) {
      logger.error("Scheduler", "Revenue scoring failed, using default order", { error: String(err) });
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
        const { assignTemplateAndIntent, detectCurrentPhase } = await import("../cold-start-strategy");
        const phase = await detectCurrentPhase();
        const result = assignTemplateAndIntent(keyword, undefined, phase);
        assignedTemplate = result.template;
        assignedIntent = result.intent;
      } catch (err: unknown) {
        logger.error("Scheduler", "Cold start template assignment failed", { error: String(err) });
      }

      await db.insert(contentPlanItems).values({
        planId: plan.id,
        searchPhrase: keyword,
        categoryId,
        publishDate: pubDate,
        dayOfWeek: dayNames[pubDate.getDay()],
        status: settings.autoApproveProposals ? "approved" : "planned",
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

    logger.info("Scheduler", `Auto-pipeline: opprettet ${pillarCreated} kjerneord + ${researchCreated} research plan-elementer`);

    try {
      const { evaluatePhaseTransition, transitionPhase } = await import("../cold-start-strategy");
      const transition = await evaluatePhaseTransition();
      logger.info("Scheduler", `Content phase: ${transition.currentPhase} — ${transition.reason}`);
      if (transition.shouldTransition && transition.nextPhase) {
        await transitionPhase(transition.nextPhase);
        logger.info("Scheduler", `Phase transitioned: ${transition.currentPhase} → ${transition.nextPhase}`);
      }
    } catch (phaseErr: unknown) {
      logger.error("Scheduler", "Phase evaluation failed", { error: String(phaseErr) });
    }

    if ((pillarCreated + researchCreated) > 0 && settings.reviewerEmail) {
      try {
        const { sendContentPlanReadyEmail } = await import("../email");
        const monthNames = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
        const targetMonth = uncoveredDates[0].getMonth();
        const targetYear = uncoveredDates[0].getFullYear();
        const domain = process.env.SITE_DOMAIN || "betakaroten.plus";
        await sendContentPlanReadyEmail({
          adminEmail: settings.reviewerEmail,
          monthName: monthNames[targetMonth],
          year: targetYear,
          itemCount: pillarCreated + researchCreated,
          pillarCount: pillarCreated,
          researchCount: researchCreated,
          adminUrl: `https://${domain}/admin`,
        });
      } catch (emailErr: unknown) {
        logger.error("Scheduler", "Failed to send plan notification email", { error: String(emailErr) });
      }
    }

  } catch (error: unknown) {
    logger.error("Scheduler", "Auto-pipeline error", { error: String(error) });
  }
}

export async function processContentPlanAutoGeneration(): Promise<void> {
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    const daysBeforePublish = settings?.daysBeforePublish ?? 3;

    const windowEnd = new Date();
    windowEnd.setDate(windowEnd.getDate() + daysBeforePublish);
    windowEnd.setHours(23, 59, 59, 999);

    const now = new Date();

    logger.info("Scheduler", `Content plan auto-generation check: window to ${windowEnd.toISOString()}`);

    const dueItems = await db
      .select()
      .from(contentPlanItems)
      .where(
        and(
          eq(contentPlanItems.status, "approved"),
          isNull(contentPlanItems.articleId),
          or(
            lte(contentPlanItems.publishDate, windowEnd),
            lte(contentPlanItems.publishDate, now)
          )
        )
      )
      .orderBy(contentPlanItems.publishDate)
      .limit(3);

    logger.info("Scheduler", `Found ${dueItems.length} approved content plan item(s) due for auto-generation`);

    if (dueItems.length === 0) return;

    for (const item of dueItems) {
      const publishDate = item.publishDate ? new Date(item.publishDate) : null;
      const isPastDue = publishDate && publishDate < now;
      logger.info("Scheduler", `Due item ID=${item.id}, publishDate=${publishDate?.toISOString() ?? "null"}${isPastDue ? " (PAST DUE)" : ""}`);
    }

    const existingArticles = await storage.getArticles();
    const existingTitles = existingArticles.map(a => ({ title: a.title, slug: a.slug }));
    const existingSearchPhrases = new Set(
      existingArticles
        .filter(a => a.searchPhrase)
        .map(a => a.searchPhrase!.toLowerCase())
    );
    const existingKeywordSets = existingArticles
      .filter(a => a.keywords)
      .map(a => ({
        title: a.title,
        keywords: new Set(a.keywords!.split(",").map(k => k.trim().toLowerCase()).filter(Boolean)),
        clusterRole: a.clusterRole || "standalone",
        pillarArticleId: a.pillarArticleId,
        articleId: a.id,
      }));

    const fallbackTargetAudience = settings?.defaultAudience || undefined;
    const fallbackTone = settings?.defaultTone || undefined;
    const fallbackArticleLength = (settings?.defaultLength as "short" | "medium" | "long") || "medium";

    let styleIndex = settings?.lastUsedStyleIndex ?? 0;
    let imageStyleIndex = settings?.lastUsedImageStyleIndex ?? 0;

    for (const item of dueItems) {
      try {
        const updateResult = await db.update(contentPlanItems)
          .set({ status: "generating" })
          .where(and(eq(contentPlanItems.id, item.id), eq(contentPlanItems.status, "approved")))
          .returning({ id: contentPlanItems.id });

        if (updateResult.length === 0) {
          logger.info("Scheduler", `Skipping item ${item.id} — already claimed by another process`);
          continue;
        }

        const keyword = item.searchPhrase;
        const keywordLower = keyword.toLowerCase();
        const keywordWords = new Set(keywordLower.split(/\s+/).filter(w => w.length > 2));

        if (existingSearchPhrases.has(keywordLower)) {
          logger.info("Scheduler", `Cannibalization: skipping "${keyword}" — exact match with existing article`);
          await db.update(contentPlanItems)
            .set({ status: "planned", notes: (item.notes || "") + "\n[Kannibaliseringssjekk] Eksakt duplikat av eksisterende artikkel — tilbakestilt" })
            .where(eq(contentPlanItems.id, item.id));
          continue;
        }

        const planPillarId = (item as { pillarArticleId?: string | null }).pillarArticleId ?? null;

        let cannibalizationRisk = false;
        let cannibalizationReason = "";
        for (const existing of existingKeywordSets) {
          if (keywordWords.size === 0) break;
          const existingWords = new Set<string>();
          for (const phrase of existing.keywords) {
            for (const w of phrase.split(/\s+/)) {
              if (w.length > 2) existingWords.add(w);
            }
          }
          const overlap = [...keywordWords].filter(w => existingWords.has(w)).length;
          const overlapRatio = overlap / keywordWords.size;
          const existingPillar = existing.clusterRole === "pillar" ? existing.articleId : existing.pillarArticleId;
          const sameCluster = planPillarId && existingPillar && planPillarId === existingPillar;
          const threshold = sameCluster ? 0.55 : 0.7;
          if (overlapRatio >= threshold) {
            cannibalizationReason = sameCluster
              ? `${Math.round(overlapRatio * 100)}% overlapping innen samme cluster med "${existing.title}"`
              : `${Math.round(overlapRatio * 100)}% nøkkelord-overlapp med "${existing.title}"`;
            logger.info("Scheduler", `Cannibalization: "${keyword}" — ${cannibalizationReason} — flagging`);
            cannibalizationRisk = true;
            break;
          }
        }

        if (cannibalizationRisk) {
          await db.update(contentPlanItems)
            .set({
              status: "planned",
              notes: (item.notes || "") + `\n[Kannibaliseringssjekk] BLOKKERT: ${cannibalizationReason || "Høy overlapping med eksisterende innhold"} — vurder differensiering før ny generering`,
            })
            .where(eq(contentPlanItems.id, item.id));
          logger.info("Scheduler", `Cannibalization block: skipping generation for "${keyword}"`);
          continue;
        }

        const title = item.searchPhrase;

        const { style: writingStyle, nextIndex: nextStyleIdx } = selectNextWritingStyle(styleIndex);
        const { style: imageStyle, nextIndex: nextImageIdx } = selectNextImageStyle(imageStyleIndex);
        styleIndex = nextStyleIdx;
        imageStyleIndex = nextImageIdx;

        if (settings?.id) {
          await db.update(pipelineSettings).set({
            lastUsedStyleIndex: styleIndex,
            lastUsedImageStyleIndex: imageStyleIndex,
          }).where(eq(pipelineSettings.id, settings.id));
        }

        const itemTargetAudience = item.targetAudienceOverride || fallbackTargetAudience;
        const effectiveTone = item.toneOverride
          ? item.toneOverride
          : `${writingStyle.tone} ${writingStyle.openingStyle}`;

        logger.info("Scheduler", `Article style: "${writingStyle.name}", images: "${imageStyle}"`);

        let plannedLinksText = "";
        if (item.plannedInternalLinks) {
          try {
            const linkArr = JSON.parse(item.plannedInternalLinks);
            if (Array.isArray(linkArr) && linkArr.length > 0) {
              const linkLines = linkArr.map((l: Record<string, unknown>) => `- ${l.title || l.slug || l} (${l.slug || ""})`).join("\n");
              plannedLinksText = `\nPLANLAGTE INTERNE LENKER (prioriter disse i artikkelen):\n${linkLines}`;
            }
          } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }
        }

        const combinedEditorialNotes = [
          item.contentBrief ? `INNHOLDSBRIEF: ${item.contentBrief}` : "",
          item.llmFocus ? `FOKUS-INSTRUKSJON: ${item.llmFocus}` : "",
          plannedLinksText,
          item.notes || "",
        ].filter(Boolean).join("\n\n") || undefined;

        let effectiveLength = fallbackArticleLength;
        if (item.articleTemplate) {
          try {
            const { getTemplateConfig } = await import("../cold-start-strategy");
            const tmplConfig = getTemplateConfig(item.articleTemplate as import("../cold-start-strategy").ArticleTemplate);
            effectiveLength = tmplConfig.lengthSetting;
          } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }
        }
        if (item.articleLengthOverride) {
          effectiveLength = item.articleLengthOverride as "short" | "medium" | "long";
        }

        const fullArticle = await generateArticleComplete(
          keyword,
          title,
          existingTitles,
          effectiveLength,
          itemTargetAudience,
          effectiveTone,
          combinedEditorialNotes,
          undefined,
          item.articleTemplate || undefined,
        );

        let currentContent = fullArticle.content;

        const article = await storage.createArticle({
          title: fullArticle.title,
          slug: fullArticle.slug,
          excerpt: fullArticle.excerpt,
          content: currentContent,
          metaTitle: fullArticle.metaTitle,
          metaDescription: fullArticle.metaDescription,
          keywords: fullArticle.keywords,
          categoryId: item.categoryId || null,
          status: "draft",
          publishedAt: item.publishDate,
          reviewStatus: "pending_review",
        });

        try {
          const { createAdminNotification } = await import("../notifications");
          await createAdminNotification(
            'article_review',
            `Artikkel klar for review`,
            `«${fullArticle.title}» er generert og venter på gjennomgang.`,
            `/admin/innhold?sub=bibliotek&articleId=${article.id}`,
          );
        } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

        if (fullArticle.usage) {
          await recordContentCost(article.id, "ai_generation", fullArticle.usage, "Innholdsplan auto-generering (kombinert artikkel + CTA)");
        }

        // Task #2414 — logg human-pass-diffen mot den ferske article.id
        // slik at AI-historikken kan vise og rulle den tilbake.
        let humanPassAuditId: string | null = null;
        if (fullArticle.humanPassDiff) {
          try {
            const { logHumanPassAudit } = await import("../services/content-human-pass");
            humanPassAuditId = await logHumanPassAudit({
              articleId: article.id,
              diff: fullArticle.humanPassDiff,
              source: "initial_generation_pipeline",
            });
          } catch (e: unknown) { logger.warn("Scheduler", "Human-pass audit log failed", { error: String(e) }); }
        }

        await storage.updateArticle(article.id, {
          ctaHeadline: fullArticle.ctaHeadline,
          ctaSubheadline: fullArticle.ctaSubheadline,
          ctaCallToAction: fullArticle.ctaCallToAction,
        });

        let featuredImageOk = false;
        let contextualImagesOk = true;

        try {
          const imgResult = await generateArticleFeaturedImage(
            article.id,
            fullArticle.title,
            fullArticle.excerpt,
            fullArticle.slug,
            fullArticle.keywords
          );
          featuredImageOk = !!imgResult;
          if (!imgResult) {
            logger.warn("Scheduler", `Featured image returned null for article ${article.id}`);
          }
        } catch (imgErr: unknown) {
          logger.error("Scheduler", "Featured image generation failed", { error: String(imgErr) });
        }

        try {
          const enrichedContent = await processArticleImages(
            article.id,
            currentContent,
            fullArticle.slug,
            fullArticle.title
          );
          if (enrichedContent !== currentContent) {
            currentContent = enrichedContent;
            await storage.updateArticle(article.id, { content: currentContent });
            logger.info("Scheduler", `Article ${article.id} enriched with contextual images`);
          }
          const remainingWidgets = (currentContent.match(/data-widget="contextual-image"/g) || []).length;
          if (remainingWidgets > 0) contextualImagesOk = false;
        } catch (ctxImgErr: unknown) {
          logger.error("Scheduler", "Contextual image processing failed", { error: String(ctxImgErr) });
          contextualImagesOk = false;
        }

        const imageStatus = featuredImageOk && contextualImagesOk ? "complete"
          : featuredImageOk || contextualImagesOk ? "partial"
          : "failed";
        await storage.updateArticle(article.id, { imageStatus });
        logger.info("Scheduler", `Article ${article.id} imageStatus: ${imageStatus}`);

        // Task #2414 — etter at bilde-pipelinen er ferdig vil currentContent
        // sannsynligvis avvike fra det vi logget som polishedHtml. Synk
        // audit-raden så rollback-eksakt-match-sjekken funker.
        if (humanPassAuditId) {
          try {
            const { updateHumanPassAuditFinalContent } = await import("../services/content-human-pass");
            await updateHumanPassAuditFinalContent(humanPassAuditId, currentContent);
          } catch (e: unknown) { logger.warn("Scheduler", "Human-pass audit sync failed", { error: String(e) }); }
        }

        try {
          const { getInternalLinkSuggestions } = await import("../internal-linker");
          const linkSuggestions = await getInternalLinkSuggestions(
            article.id, currentContent, item.categoryId || null, fullArticle.keywords, 5
          );
          const existingInternalLinks = (currentContent.match(/<a[^>]*href=["']\/[^"']*["'][^>]*>/gi) || []).length;
          if (existingInternalLinks < 3 && linkSuggestions.length > 0) {
            const neededLinks = Math.max(3 - existingInternalLinks, 3);
            const linksToAdd = linkSuggestions
              .slice(0, Math.min(neededLinks, linkSuggestions.length))
              .map(l => ({ slug: l.slug, title: l.title, anchor: l.suggestedAnchor }));
            logger.info("Scheduler", `Internal links: ${existingInternalLinks} found, adding ${linksToAdd.length} more`);
            const enhanced = await enhanceWithInternalLinks(currentContent, linksToAdd);
            if (enhanced.content && enhanced.content.length > currentContent.length * 0.8) {
              currentContent = enhanced.content;
              await storage.updateArticle(article.id, { content: currentContent });
              await recordContentCost(article.id, "ai_internal_links", enhanced.usage, "Intern-linking post-processing");
              const afterCount = (currentContent.match(/<a[^>]*href=["']\/[^"']*["'][^>]*>/gi) || []).length;
              logger.info("Scheduler", `Internal links after enhancement: ${afterCount}`);
            }
          } else {
            logger.info("Scheduler", `Internal links: ${existingInternalLinks} already present — OK`);
          }
        } catch (ilErr: unknown) {
          logger.error("Scheduler", "Internal link enhancement failed", { error: String(ilErr) });
        }

        // Task #637 — kjør novelty-sjekk + smart widget-anbefaler også for
        // den auto-genererte flyten, slik at scheduler-publiserte artikler
        // får samme kvalitets-lag som wizard-flyten.
        {
          const { runNoveltyAndWidgetPostprocess } = await import("./novelty-widget-postprocess");
          const result = await runNoveltyAndWidgetPostprocess({
            articleId: article.id,
            title: fullArticle.title,
            content: currentContent,
          });
          currentContent = result.content;
        }

        try {
          const { scoreArticle } = await import("../seo-scorer");
          const updatedArticle = await storage.getArticleById(article.id);
          if (updatedArticle) {
            const scores = scoreArticle({
              content: updatedArticle.content,
              title: updatedArticle.title,
              metaTitle: updatedArticle.metaTitle,
              metaDescription: updatedArticle.metaDescription,
              keywords: updatedArticle.keywords,
              featuredImageUrl: updatedArticle.featuredImageUrl,
              featuredImageAlt: updatedArticle.featuredImageAlt,
              faqSchema: fullArticle.faqSchema,
              shortAnswer: fullArticle.shortAnswer,
              definitions: fullArticle.definitions,
              howToSteps: fullArticle.howToSteps,
              citations: fullArticle.citations,
            });

            await db.update(articles).set({
              seoScore: scores.seoScore,
              readabilityScore: scores.readabilityScore,
              llmScore: scores.llmScore,
              faqSchema: fullArticle.faqSchema,
              shortAnswer: fullArticle.shortAnswer,
              definitions: fullArticle.definitions,
              howToSteps: fullArticle.howToSteps,
              citations: fullArticle.citations,
            }).where(eq(articles.id, article.id));

            logger.info("Scheduler", `SEO score: ${scores.seoScore}, LLM score: ${scores.llmScore}, LIX: ${scores.readabilityScore}`);

            if (scores.seoScore < 50 || scores.llmScore < 40) {
              logger.info("Scheduler", `Low scores detected (SEO: ${scores.seoScore}, LLM: ${scores.llmScore}), attempting improvement...`);
              try {
                const weaknesses = [
                  ...(scores.seoDetails || []).filter((d: { status: string }) => d.status === 'bad').map((d: { name: string; suggestion?: string }) => `${d.name}: ${d.suggestion || "Trenger forbedring"}`),
                  ...(scores.llmDetails || []).filter((d: { status: string }) => d.status === 'bad').map((d: { name: string; suggestion?: string }) => `${d.name}: ${d.suggestion || "Trenger forbedring"}`),
                ];
                const { generateArticleRefresh } = await import("../anthropic");
                const improved = await generateArticleRefresh({
                  existingTitle: updatedArticle.title,
                  existingContent: updatedArticle.content,
                  existingExcerpt: updatedArticle.excerpt || "",
                  existingMetaTitle: updatedArticle.metaTitle || "",
                  existingMetaDescription: updatedArticle.metaDescription || "",
                  keywords: updatedArticle.keywords || "",
                  weaknesses,
                  improvementSuggestions: weaknesses.slice(0, 3),
                });

                await db.update(articles).set({
                  content: improved.content,
                  title: improved.title,
                  excerpt: improved.excerpt,
                  metaTitle: improved.metaTitle,
                  metaDescription: improved.metaDescription,
                  shortAnswer: improved.shortAnswer,
                }).where(eq(articles.id, article.id));

                if (improved.usage) {
                  await recordContentCost(article.id, "ai_improvement", improved.usage, "Automatisk kvalitetsforbedring");
                }

                const reScores = scoreArticle({
                  content: improved.content,
                  title: improved.title,
                  metaTitle: improved.metaTitle,
                  metaDescription: improved.metaDescription,
                  keywords: updatedArticle.keywords,
                  featuredImageUrl: updatedArticle.featuredImageUrl,
                  featuredImageAlt: updatedArticle.featuredImageAlt,
                  faqSchema: fullArticle.faqSchema,
                  shortAnswer: improved.shortAnswer,
                  definitions: fullArticle.definitions,
                  howToSteps: fullArticle.howToSteps,
                  citations: fullArticle.citations,
                });
                await db.update(articles).set({
                  seoScore: reScores.seoScore,
                  readabilityScore: reScores.readabilityScore,
                  llmScore: reScores.llmScore,
                }).where(eq(articles.id, article.id));
                logger.info("Scheduler", `Post-improvement scores — SEO: ${reScores.seoScore}, LLM: ${reScores.llmScore}`);
              } catch (improveErr: unknown) {
                logger.error("Scheduler", "Article improvement failed", { error: String(improveErr) });
              }
            }
          }
        } catch (scoreErr: unknown) {
          logger.error("Scheduler", "SEO scoring failed", { error: String(scoreErr) });
        }

        await db.update(contentPlanItems).set({
          status: "generated",
          articleId: article.id,
          notes: imageStatus === "failed"
            ? `${item.notes ? item.notes + " | " : ""}⚠️ Bildegenerering feilet — artikkel mangler bilder`
            : imageStatus === "partial"
            ? `${item.notes ? item.notes + " | " : ""}⚠️ Delvis bildegenerering — noen bilder mangler`
            : item.notes,
        }).where(eq(contentPlanItems.id, item.id));

        const reviewEmail = settings?.reviewerEmail || null;

        if (reviewEmail) {
          const [adminUser] = await db.select().from(users).where(eq(users.role, "admin")).limit(1);
          if (!adminUser) {
            logger.warn("Scheduler", "No admin user found for magic link");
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

          const baseUrl = process.env.SITE_URL || "https://betakaroten.plus";

          const finalArticle = await storage.getArticleById(article.id);
          const finalContent = finalArticle?.content || currentContent;
          const sectionCount = (finalContent.match(/<h2[\s>]|<h3[\s>]|<figure[\s>]/gi) || []).length + 1;
          const seoScore = finalArticle?.seoScore || 0;

          sendReviewEmail({
            adminEmail: reviewEmail,
            articleTitle: finalArticle?.title || article.title,
            articleExcerpt: finalArticle?.excerpt || article.excerpt || "",
            publishDate: item.publishDate ? new Date(item.publishDate).toLocaleDateString("nb-NO") : "Ikke satt",
            magicLinkUrl: `${baseUrl}/api/auth/magic/${token}`,
            sectionCount,
          }).catch(err => logger.error("Scheduler", "Review email failed", { error: String(err) }));
        }

        logger.info("Scheduler", `Auto-generated article "${article.title}" for content plan item (style: ${writingStyle.id})`);
      } catch (err: unknown) {
        const errObj = err as Record<string, unknown>;
        const isDuplicateSlug =
          errObj?.code === "23505" ||
          (typeof errObj?.message === "string" && (errObj.message as string).includes("duplicate key")) ||
          (typeof errObj?.detail === "string" && (errObj.detail as string).includes("slug"));

        if (isDuplicateSlug) {
          const slugMatch: RegExpMatchArray | null =
            (errObj?.detail ? String(errObj.detail).match(/Key \(slug\)=\(([^)]+)\)/) : null) ||
            (errObj?.message ? String(errObj.message).match(/Key \(slug\)=\(([^)]+)\)/) : null);
          const conflictingSlug = slugMatch?.[1] ?? null;

          if (conflictingSlug) {
            const [existingArticle] = await db
              .select({ id: articles.id, title: articles.title })
              .from(articles)
              .where(eq(articles.slug, conflictingSlug))
              .limit(1);

            if (existingArticle) {
              await db.update(contentPlanItems)
                .set({ status: "generated", articleId: existingArticle.id, lastError: null })
                .where(eq(contentPlanItems.id, item.id));
              logger.warn("Scheduler", `Duplicate slug "${conflictingSlug}" for item ${item.id} — linked to existing article ${existingArticle.id} ("${existingArticle.title}") and marked generated`);
              continue;
            }
          }

          const errMsg = `Duplikat slug-konflikt: ${String(errObj?.detail || errObj?.message || err).slice(0, 300)}`;
          logger.error("Scheduler", `Duplicate slug error for item ${item.id} but could not resolve conflict`, { error: String(err) });
          await db.update(contentPlanItems).set({ status: "failed", lastError: errMsg }).where(eq(contentPlanItems.id, item.id));
        } else {
          const errMsg = String(errObj?.message || err).slice(0, 500);
          logger.error("Scheduler", `Failed to auto-generate for item ${item.id}`, { error: String(err) });
          await db.update(contentPlanItems).set({ status: "failed", lastError: errMsg }).where(eq(contentPlanItems.id, item.id));
        }
      }
    }
  } catch (error: unknown) {
    logger.error("Scheduler", "Content plan auto-generation error", { error: String(error) });
  }
}
