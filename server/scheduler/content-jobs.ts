import { storage } from "../storage";
import { generateArticle, generateArticleCTA, generateFullArticleFromOutline, generateArticleOutline, generatePerformanceInsights, generateArticleRefresh, enhanceWithInternalLinks, enhanceWithExternalLinks, WRITING_STYLES, IMAGE_STYLES, getWritingStyle } from "../anthropic";
import type { TokenUsage } from "../anthropic";
import { generateArticleFeaturedImage, processArticleImages } from "../image-pipeline";
import type { ContentSchedule, PipelineSettings } from "@shared/schema";
import { db } from "../db";
import { eq, and, lte, isNull, sql, gte, inArray, lt, count } from "drizzle-orm";
import { contentPlanItems, contentPlans, articles, contentCosts, magicLinks, pipelineSettings, users, categories, aiFeedbackRules, pageViews } from "@shared/schema";
import { sendReviewEmail } from "../email";
import crypto from "crypto";

function selectNextWritingStyle(currentIndex: number): { style: typeof WRITING_STYLES[number]; nextIndex: number } {
  const nextIndex = (currentIndex + 1) % WRITING_STYLES.length;
  return { style: WRITING_STYLES[nextIndex], nextIndex };
}

function selectNextImageStyle(currentIndex: number): { style: string; nextIndex: number } {
  const nextIndex = (currentIndex + 1) % IMAGE_STYLES.length;
  return { style: IMAGE_STYLES[nextIndex], nextIndex };
}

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
      console.log(`[Scheduler] Recovered ${stuckItems.length} stuck item(s) as failed: ${stuckItems.map(i => i.searchPhrase).join(", ")}`);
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

export async function processAutoPipeline(forceRun = false): Promise<void> {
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
      const generationHour = settings.generationHour ?? 5;
      if (Math.abs(currentHour - generationHour) > 1 && Math.abs(currentHour - generationHour) < 23) return;
      if (lastRunStr === todayStr) return;
    }

    const isFirstOfMonth = now.getDate() === 1 || (now.getDate() === 2 && !lastRunStr);

    console.log(`[Scheduler] Auto-pipeline: kjører for ${todayStr}, kl ${currentHour}:00${isFirstOfMonth ? " (MÅNEDLIG PLANLEGGING)" : ""}`);

    let publishDays: string[];
    try { publishDays = settings.publishDays ? JSON.parse(settings.publishDays) : []; } catch { publishDays = []; }
    if (publishDays.length === 0) {
      console.log("[Scheduler] Auto-pipeline: ingen publiseringsdager valgt, hopper over");
      return;
    }

    const daysBeforePublish = settings.daysBeforePublish ?? 3;
    const lookAheadDays = isFirstOfMonth
      ? getDaysInCurrentMonth(now)
      : daysBeforePublish + 7;
    const upcomingDates = getUpcomingPublishDates(publishDays, lookAheadDays);
    if (upcomingDates.length === 0) {
      console.log("[Scheduler] Auto-pipeline: ingen kommende publiseringsdatoer funnet");
      return;
    }

    if (isFirstOfMonth) {
      console.log(`[Scheduler] Månedlig planlegging: genererer plan for hele måneden (${upcomingDates.length} publiseringsdatoer)`);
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
        const { discoverOpportunityKeywords } = await import("../keyword-research");
        const weekSinceLastResearch = !settings.lastResearchRunAt ||
          (now.getTime() - new Date(settings.lastResearchRunAt).getTime()) > 6 * 24 * 60 * 60 * 1000;

        if (weekSinceLastResearch || forceRun) {
          console.log("[Scheduler] Running keyword research...");
          const opportunities = await discoverOpportunityKeywords(focusKeywords);
          researchKeywords = opportunities.map(o => o.keyword);
          if (opportunities.length > 0) {
            const { saveDiscoveredKeywords } = await import("../keyword-research");
            await saveDiscoveredKeywords(opportunities);
            await db.update(pipelineSettings).set({ lastResearchRunAt: now }).where(eq(pipelineSettings.id, settings.id));
            console.log(`[Scheduler] Research: fant og lagret ${opportunities.length} muligheter`);
          } else {
            console.log("[Scheduler] Research: ingen nye muligheter funnet");
          }
        } else {
          const { getRecentResearchKeywords } = await import("../keyword-research");
          researchKeywords = await getRecentResearchKeywords(researchFreq * 2);
        }
      } catch (err) {
        console.error("[Scheduler] Keyword research failed, continuing with pillar only:", err);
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
        const { assignTemplateAndIntent, detectCurrentPhase } = await import("../cold-start-strategy");
        const phase = await detectCurrentPhase();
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
      const { evaluatePhaseTransition, transitionPhase } = await import("../cold-start-strategy");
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
      } catch (emailErr) {
        console.error("[Scheduler] Failed to send plan notification email:", emailErr);
      }
    }

  } catch (error) {
    console.error("[Scheduler] Auto-pipeline error:", error);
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
      }));

    const targetAudience = settings?.defaultAudience || undefined;
    const tone = settings?.defaultTone || undefined;
    const articleLength = (settings?.defaultLength as "short" | "medium" | "long") || "medium";

    let styleIndex = settings?.lastUsedStyleIndex ?? 0;
    let imageStyleIndex = settings?.lastUsedImageStyleIndex ?? 0;

    for (const item of dueItems) {
      try {
        const updateResult = await db.update(contentPlanItems)
          .set({ status: "generating" })
          .where(and(eq(contentPlanItems.id, item.id), eq(contentPlanItems.status, "approved")))
          .returning({ id: contentPlanItems.id });

        if (updateResult.length === 0) {
          console.log(`[Scheduler] Skipping item ${item.id} — already claimed by another process`);
          continue;
        }

        const keyword = item.searchPhrase;
        const keywordLower = keyword.toLowerCase();
        const keywordWords = new Set(keywordLower.split(/\s+/).filter(w => w.length > 2));

        if (existingSearchPhrases.has(keywordLower)) {
          console.log(`[Scheduler] Cannibalization: skipping "${keyword}" — exact match with existing article`);
          await db.update(contentPlanItems)
            .set({ status: "planned", notes: (item.notes || "") + "\n[Kannibaliseringssjekk] Eksakt duplikat av eksisterende artikkel — tilbakestilt" })
            .where(eq(contentPlanItems.id, item.id));
          continue;
        }

        let cannibalizationRisk = false;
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
          if (overlapRatio >= 0.7) {
            console.log(`[Scheduler] Cannibalization: "${keyword}" has ${Math.round(overlapRatio * 100)}% keyword overlap with "${existing.title}" — flagging`);
            cannibalizationRisk = true;
            break;
          }
        }

        if (cannibalizationRisk) {
          await db.update(contentPlanItems)
            .set({
              status: "planned",
              notes: (item.notes || "") + "\n[Kannibaliseringssjekk] BLOKKERT: Høy overlapping med eksisterende innhold — vurder differensiering før ny generering",
            })
            .where(eq(contentPlanItems.id, item.id));
          console.log(`[Scheduler] Cannibalization block: skipping generation for "${keyword}"`);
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

        const effectiveTone = `${writingStyle.tone} ${writingStyle.openingStyle}`;

        console.log(`[Scheduler] Article style: "${writingStyle.name}", images: "${imageStyle}"`);

        let plannedLinksText = "";
        if (item.plannedInternalLinks) {
          try {
            const linkArr = JSON.parse(item.plannedInternalLinks);
            if (Array.isArray(linkArr) && linkArr.length > 0) {
              const linkLines = linkArr.map((l: any) => `- ${l.title || l.slug || l} (${l.slug || ""})`).join("\n");
              plannedLinksText = `\nPLANLAGTE INTERNE LENKER (prioriter disse i artikkelen):\n${linkLines}`;
            }
          } catch {}
        }

        const combinedEditorialNotes = [
          item.contentBrief ? `INNHOLDSBRIEF: ${item.contentBrief}` : "",
          item.llmFocus ? `FOKUS-INSTRUKSJON: ${item.llmFocus}` : "",
          plannedLinksText,
          item.notes || "",
        ].filter(Boolean).join("\n\n") || undefined;

        const outline = await generateArticleOutline(
          keyword,
          title,
          existingTitles,
          targetAudience,
          effectiveTone,
          combinedEditorialNotes,
        );

        let effectiveLength = articleLength;
        if (item.articleTemplate) {
          try {
            const { getTemplateConfig } = await import("../cold-start-strategy");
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

        if (fullArticle.usage) {
          await recordContentCost(article.id, "ai_generation", fullArticle.usage, "Innholdsplan auto-generering (outline + artikkel)");
        }

        try {
          const cta = await generateArticleCTA(fullArticle.title, fullArticle.excerpt, currentContent, item.articleTemplate || undefined);
          await storage.updateArticle(article.id, {
            ctaHeadline: cta.headline,
            ctaSubheadline: cta.subheadline,
            ctaCallToAction: cta.callToAction,
          });
        } catch (ctaErr) {
          console.error("[Scheduler] CTA generation failed:", ctaErr);
        }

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
            console.warn(`[Scheduler] Featured image returned null for article ${article.id}`);
          }
        } catch (imgErr) {
          console.error("[Scheduler] Featured image generation failed:", imgErr);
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
            console.log(`[Scheduler] Article ${article.id} enriched with contextual images`);
          }
          const remainingWidgets = (currentContent.match(/data-widget="contextual-image"/g) || []).length;
          if (remainingWidgets > 0) contextualImagesOk = false;
        } catch (ctxImgErr) {
          console.error("[Scheduler] Contextual image processing failed:", ctxImgErr);
          contextualImagesOk = false;
        }

        const imageStatus = featuredImageOk && contextualImagesOk ? "complete"
          : featuredImageOk || contextualImagesOk ? "partial"
          : "failed";
        await storage.updateArticle(article.id, { imageStatus });
        console.log(`[Scheduler] Article ${article.id} imageStatus: ${imageStatus}`);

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
            console.log(`[Scheduler] Internal links: ${existingInternalLinks} found, adding ${linksToAdd.length} more`);
            const enhanced = await enhanceWithInternalLinks(currentContent, linksToAdd);
            if (enhanced.content && enhanced.content.length > currentContent.length * 0.8) {
              currentContent = enhanced.content;
              await storage.updateArticle(article.id, { content: currentContent });
              await recordContentCost(article.id, "ai_internal_links", enhanced.usage, "Intern-linking post-processing");
              const afterCount = (currentContent.match(/<a[^>]*href=["']\/[^"']*["'][^>]*>/gi) || []).length;
              console.log(`[Scheduler] Internal links after enhancement: ${afterCount}`);
            }
          } else {
            console.log(`[Scheduler] Internal links: ${existingInternalLinks} already present — OK`);
          }
        } catch (ilErr) {
          console.error("[Scheduler] Internal link enhancement failed:", ilErr);
        }

        try {
          const externalLinkCount = (currentContent.match(/<a[^>]*href=["']https?:\/\/[^"']*["'][^>]*>/gi) || []).length;
          if (externalLinkCount < 2) {
            console.log(`[Scheduler] External links: ${externalLinkCount} found, enhancing...`);
            const enhanced = await enhanceWithExternalLinks(currentContent, keyword);
            if (enhanced.content && enhanced.content.length > currentContent.length * 0.8) {
              currentContent = enhanced.content;
              await storage.updateArticle(article.id, { content: currentContent });
              await recordContentCost(article.id, "ai_external_links", enhanced.usage, "Ekstern-linking post-processing");
              const afterCount = (currentContent.match(/<a[^>]*href=["']https?:\/\/[^"']*["'][^>]*>/gi) || []).length;
              console.log(`[Scheduler] External links after enhancement: ${afterCount}`);
            }
          } else {
            console.log(`[Scheduler] External links: ${externalLinkCount} already present — OK`);
          }
        } catch (elErr) {
          console.error("[Scheduler] External link enhancement failed:", elErr);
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

            console.log(`[Scheduler] SEO score: ${scores.seoScore}, LLM score: ${scores.llmScore}, LIX: ${scores.readabilityScore}`);

            if (scores.seoScore < 50 || scores.llmScore < 40) {
              console.log(`[Scheduler] Low scores detected (SEO: ${scores.seoScore}, LLM: ${scores.llmScore}), attempting improvement...`);
              try {
                const weaknesses = [
                  ...(scores.seoDetails || []).filter((d: any) => d.status === 'bad').map((d: any) => `${d.name}: ${d.suggestion || "Trenger forbedring"}`),
                  ...(scores.llmDetails || []).filter((d: any) => d.status === 'bad').map((d: any) => `${d.name}: ${d.suggestion || "Trenger forbedring"}`),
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
                console.log(`[Scheduler] Post-improvement scores — SEO: ${reScores.seoScore}, LLM: ${reScores.llmScore}`);
              } catch (improveErr) {
                console.error("[Scheduler] Article improvement failed:", improveErr);
              }
            }
          }
        } catch (scoreErr) {
          console.error("[Scheduler] SEO scoring failed:", scoreErr);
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
          }).catch(err => console.error("[Scheduler] Review email failed:", err));
        }

        console.log(`[Scheduler] Auto-generated article "${article.title}" for content plan item (style: ${writingStyle.id})`);
      } catch (err: any) {
        const isDuplicateSlug =
          err?.code === "23505" ||
          (typeof err?.message === "string" && err.message.includes("duplicate key")) ||
          (typeof err?.detail === "string" && err.detail.includes("slug"));

        if (isDuplicateSlug) {
          const slugMatch =
            (err?.detail && String(err.detail).match(/Key \(slug\)=\(([^)]+)\)/)) ||
            (err?.message && String(err.message).match(/Key \(slug\)=\(([^)]+)\)/));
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
              console.warn(`[Scheduler] Duplicate slug "${conflictingSlug}" for item ${item.id} — linked to existing article ${existingArticle.id} ("${existingArticle.title}") and marked generated`);
              continue;
            }
          }

          const errMsg = `Duplikat slug-konflikt: ${String(err?.detail || err?.message || err).slice(0, 300)}`;
          console.error(`[Scheduler] Duplicate slug error for item ${item.id} but could not resolve conflict:`, err);
          await db.update(contentPlanItems).set({ status: "failed", lastError: errMsg }).where(eq(contentPlanItems.id, item.id));
        } else {
          const errMsg = String(err?.message || err).slice(0, 500);
          console.error(`[Scheduler] Failed to auto-generate for item ${item.id}:`, err);
          await db.update(contentPlanItems).set({ status: "failed", lastError: errMsg }).where(eq(contentPlanItems.id, item.id));
        }
      }
    }
  } catch (error) {
    console.error("[Scheduler] Content plan auto-generation error:", error);
  }
}

export async function processContentPlanItemById(itemId: string): Promise<{ success: boolean; articleId?: string; error?: string }> {
  const [item] = await db.select().from(contentPlanItems).where(eq(contentPlanItems.id, itemId)).limit(1);
  if (!item) return { success: false, error: "Planoppføring ikke funnet" };

  const allowedStatuses = ["approved", "planned", "failed"];
  if (!allowedStatuses.includes(item.status)) {
    return { success: false, error: `Kan ikke generere for status: ${item.status}` };
  }

  const updateResult = await db.update(contentPlanItems)
    .set({ status: "generating", lastError: null, generationStage: "Starter..." })
    .where(and(eq(contentPlanItems.id, itemId), inArray(contentPlanItems.status, allowedStatuses)))
    .returning({ id: contentPlanItems.id });

  if (updateResult.length === 0) {
    return { success: false, error: "Oppføringen er allerede under generering" };
  }

  const setStage = async (stage: string) => {
    await db.update(contentPlanItems).set({ generationStage: stage }).where(eq(contentPlanItems.id, itemId));
  };

  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    const targetAudience = settings?.defaultAudience || undefined;
    const tone = settings?.defaultTone || undefined;
    const articleLength = (settings?.defaultLength as "short" | "medium" | "long") || "medium";

    let styleIndex = settings?.lastUsedStyleIndex ?? 0;
    let imageStyleIndex = settings?.lastUsedImageStyleIndex ?? 0;

    const existingArticles = await storage.getArticles();
    const existingTitles = existingArticles.map(a => ({ title: a.title, slug: a.slug }));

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

    const keyword = item.searchPhrase;
    const effectiveTone = `${writingStyle.tone} ${writingStyle.openingStyle}`;

    let onDemandLinksText = "";
    if (item.plannedInternalLinks) {
      try {
        const linkArr = JSON.parse(item.plannedInternalLinks);
        if (Array.isArray(linkArr) && linkArr.length > 0) {
          const linkLines = linkArr.map((l: any) => `- ${l.title || l.slug || l} (${l.slug || ""})`).join("\n");
          onDemandLinksText = `\nPLANLAGTE INTERNE LENKER (prioriter disse i artikkelen):\n${linkLines}`;
        }
      } catch {}
    }

    const onDemandNotes = [
      item.contentBrief ? `INNHOLDSBRIEF: ${item.contentBrief}` : "",
      item.llmFocus ? `FOKUS-INSTRUKSJON: ${item.llmFocus}` : "",
      onDemandLinksText,
      item.notes || "",
    ].filter(Boolean).join("\n\n") || undefined;

    await setStage("Genererer disposisjon...");
    const outline = await generateArticleOutline(
      keyword,
      keyword,
      existingTitles,
      targetAudience,
      effectiveTone,
      onDemandNotes,
    );

    let effectiveLength = articleLength;
    if (item.articleTemplate) {
      try {
        const { getTemplateConfig } = await import("../cold-start-strategy");
        const tmplConfig = getTemplateConfig(item.articleTemplate as any);
        effectiveLength = tmplConfig.lengthSetting;
      } catch {}
    }

    await setStage("Skriver artikkel...");
    const fullArticle = await generateFullArticleFromOutline(
      keyword,
      keyword,
      outline,
      effectiveLength,
      targetAudience,
      effectiveTone,
      onDemandNotes,
      undefined,
      item.articleTemplate || undefined,
    );

    await setStage("Lagrer utkast...");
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
      await recordContentCost(article.id, "ai_generation", fullArticle.usage, "Manuell generering fra innholdsplan");
    }

    try {
      const cta = await generateArticleCTA(fullArticle.title, fullArticle.excerpt, fullArticle.content, item.articleTemplate || undefined);
      await storage.updateArticle(article.id, {
        ctaHeadline: cta.headline,
        ctaSubheadline: cta.subheadline,
        ctaCallToAction: cta.callToAction,
      });
    } catch {}

    let featuredImageOk = false;
    let contextualImagesOk = true;
    let currentContent = fullArticle.content;

    await setStage("Genererer forsidebilde...");
    try {
      const imgResult = await generateArticleFeaturedImage(article.id, fullArticle.title, fullArticle.excerpt, fullArticle.slug, fullArticle.keywords);
      featuredImageOk = !!imgResult;
    } catch {}

    await setStage("Genererer innholdsbilder...");
    try {
      const enrichedContent = await processArticleImages(article.id, currentContent, fullArticle.slug, fullArticle.title);
      if (enrichedContent !== currentContent) {
        currentContent = enrichedContent;
        await storage.updateArticle(article.id, { content: currentContent });
      }
      const remainingWidgets = (currentContent.match(/data-widget="contextual-image"/g) || []).length;
      if (remainingWidgets > 0) contextualImagesOk = false;
    } catch {
      contextualImagesOk = false;
    }

    const imageStatus = featuredImageOk && contextualImagesOk ? "complete"
      : featuredImageOk || contextualImagesOk ? "partial"
      : "failed";
    await storage.updateArticle(article.id, { imageStatus });

    await setStage("Beregner SEO-score...");
    try {
      const { scoreArticle } = await import("../seo-scorer");
      const scores = scoreArticle({
        content: currentContent,
        title: fullArticle.title,
        metaTitle: fullArticle.metaTitle,
        metaDescription: fullArticle.metaDescription,
        keywords: fullArticle.keywords,
        featuredImageUrl: null,
        featuredImageAlt: null,
        faqSchema: fullArticle.faqSchema,
        shortAnswer: fullArticle.shortAnswer,
      });
      await db.update(articles).set({
        seoScore: scores.seoScore,
        readabilityScore: scores.readabilityScore,
        llmScore: scores.llmScore,
      }).where(eq(articles.id, article.id));
    } catch {}

    await db.update(contentPlanItems).set({
      status: "generated",
      articleId: article.id,
      lastError: null,
    }).where(eq(contentPlanItems.id, itemId));

    return { success: true, articleId: article.id };
  } catch (err: any) {
    const errMsg = String(err?.message || err).slice(0, 500);
    await db.update(contentPlanItems).set({ status: "failed", lastError: errMsg }).where(eq(contentPlanItems.id, itemId));
    return { success: false, error: errMsg };
  }
}

export async function processScheduledPublishing(): Promise<void> {
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    if (!settings?.autoPublish) return;

    const now = new Date();

    const readyItems = await db
      .select()
      .from(contentPlanItems)
      .where(
        and(
          eq(contentPlanItems.status, "generated"),
          lte(contentPlanItems.publishDate, now)
        )
      )
      .limit(5);

    if (readyItems.length === 0) return;

    console.log(`[Scheduler] Auto-publish: ${readyItems.length} generated item(s) with past publish date`);

    for (const item of readyItems) {
      if (!item.articleId) continue;

      try {
        const article = await storage.getArticleById(item.articleId);
        if (!article) {
          console.warn(`[Scheduler] Auto-publish: article ${item.articleId} not found`);
          continue;
        }

        if (article.status === "published") {
          await db.update(contentPlanItems).set({ status: "published" }).where(eq(contentPlanItems.id, item.id));
          continue;
        }

        await storage.updateArticle(item.articleId, {
          status: "published",
          publishedAt: item.publishDate || now,
          reviewStatus: "approved",
        });

        await db.update(contentPlanItems).set({ status: "published" }).where(eq(contentPlanItems.id, item.id));

        try {
          const { notifyContentChange } = await import("../indexnow");
          await notifyContentChange([article.slug], 'publish');
        } catch (indexErr) {
          console.error(`[Scheduler] IndexNow notify failed for "${article.title}":`, indexErr);
        }

        console.log(`[Scheduler] Auto-published: "${article.title}" (article ${item.articleId})`);
      } catch (pubErr) {
        console.error(`[Scheduler] Auto-publish failed for item ${item.id}:`, pubErr);
      }
    }
  } catch (error) {
    console.error("[Scheduler] Scheduled publishing error:", error);
  }
}

let lastContentRefreshRun: string | null = null;

export async function processContentRefresh(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    if (dayOfWeek !== 1) return;

    const todayStr = now.toISOString().split("T")[0];
    if (lastContentRefreshRun === todayStr) return;

    console.log("[Scheduler] Running content refresh check...");

    const { scoreArticle } = await import("../seo-scorer");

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

            const baseUrl = process.env.SITE_URL || "https://betakaroten.plus";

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

let lastPerformanceMemoryRun: string | null = null;

export async function processPerformanceMemory(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    if (dayOfWeek !== 0) return;

    const hour = now.getHours();
    if (hour < 7) return;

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

export async function processSchedule(schedule: ContentSchedule): Promise<void> {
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

    try {
      const enrichedContent = await processArticleImages(
        article.id,
        generatedArticle.content,
        generatedArticle.slug,
        generatedArticle.title
      );
      if (enrichedContent !== generatedArticle.content) {
        await storage.updateArticle(article.id, { content: enrichedContent });
      }
    } catch (ctxImgErr) {
      console.error("[Scheduler] Contextual image processing failed:", ctxImgErr);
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

    try {
      const enrichedContent = await processArticleImages(
        article.id,
        generatedArticle.content,
        generatedArticle.slug,
        generatedArticle.title
      );
      if (enrichedContent !== generatedArticle.content) {
        await storage.updateArticle(article.id, { content: enrichedContent });
      }
    } catch (ctxImgErr) {
      console.error("[Scheduler] Contextual image processing failed:", ctxImgErr);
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
