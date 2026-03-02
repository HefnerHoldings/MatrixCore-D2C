import { db } from "./db";
import {
  articles, categories, contentTuningLog, pipelineSettings,
  keywordRankings, pageViews, conversions, sessions, systemEvents
} from "@shared/schema";
import { eq, and, gte, desc, count, avg, sql } from "drizzle-orm";

interface TuningContext {
  phase: string;
  publishedCount: number;
  weeksActive: number;
  avgSeoScore: number;
  avgConversionRate: number;
  topCategories: { category: string; convRate: number; count: number }[];
  topWordCounts: { bucket: string; convRate: number; count: number }[];
  avgPosition: number | null;
}

const PHASE_RULES = {
  cold_start: { maxAdjustmentPercent: 0, minDataWeeks: 0, allowToneChange: false },
  learning: { maxAdjustmentPercent: 5, minDataWeeks: 2, allowToneChange: false },
  optimizing: { maxAdjustmentPercent: 10, minDataWeeks: 2, allowToneChange: true },
};

async function gatherTuningContext(): Promise<TuningContext> {
  const fourteenDaysAgo = new Date(Date.now() - 14 * 86400000);

  const published = await db.select({
    id: articles.id,
    categoryId: articles.categoryId,
    seoScore: articles.seoScore,
    content: articles.content,
    publishedAt: articles.publishedAt,
    slug: articles.slug,
    views: articles.views,
  }).from(articles)
    .where(eq(articles.status, "published"));

  const allCategories = await db.select().from(categories);
  const catMap = new Map(allCategories.map(c => [c.id, c.name]));

  const firstPublished = published.reduce((min, a) => {
    const d = a.publishedAt;
    return d && (!min || d < min) ? d : min;
  }, null as Date | null);
  const weeksActive = firstPublished
    ? Math.floor((Date.now() - firstPublished.getTime()) / (7 * 86400000))
    : 0;

  let phase: string;
  if (published.length < 10 || weeksActive < 4) phase = "cold_start";
  else if (published.length < 30 || weeksActive < 12) phase = "learning";
  else phase = "optimizing";

  const seoScores = published.filter(a => a.seoScore).map(a => a.seoScore!);
  const avgSeoScore = seoScores.length ? Math.round(seoScores.reduce((a, b) => a + b, 0) / seoScores.length) : 0;

  const recentViews = await db.select({
    url: pageViews.url,
    cnt: count(),
  }).from(pageViews)
    .where(gte(pageViews.createdAt, fourteenDaysAgo))
    .groupBy(pageViews.url);
  const viewsByUrl = new Map(recentViews.map(v => [v.url, Number(v.cnt)]));

  const recentConversions = await db.select({
    landingPage: sessions.landingPage,
    cnt: count(),
  }).from(conversions)
    .innerJoin(sessions, eq(conversions.sessionId, sessions.id))
    .where(gte(conversions.createdAt, fourteenDaysAgo))
    .groupBy(sessions.landingPage);
  const convByLanding = new Map(recentConversions.map(c => [c.landingPage, Number(c.cnt)]));

  let totalViews = 0, totalConv = 0;
  const catStats = new Map<string, { views: number; conv: number; count: number }>();
  const wordBuckets = new Map<string, { views: number; conv: number; count: number }>();

  for (const art of published) {
    const artUrl = `/artikkel/${art.slug}`;
    const views = viewsByUrl.get(artUrl) || 0;
    const conv = convByLanding.get(artUrl) || 0;
    totalViews += views;
    totalConv += conv;

    const catName = art.categoryId ? (catMap.get(art.categoryId) || "Ukategorisert") : "Ukategorisert";
    const cs = catStats.get(catName) || { views: 0, conv: 0, count: 0 };
    cs.views += views;
    cs.conv += conv;
    cs.count++;
    catStats.set(catName, cs);

    const wordCount = art.content ? art.content.split(/\s+/).length : 0;
    let bucket: string;
    if (wordCount < 800) bucket = "short";
    else if (wordCount < 1400) bucket = "medium";
    else if (wordCount < 2000) bucket = "long";
    else bucket = "deep";
    const ws = wordBuckets.get(bucket) || { views: 0, conv: 0, count: 0 };
    ws.views += views;
    ws.conv += conv;
    ws.count++;
    wordBuckets.set(bucket, ws);
  }

  const [positionResult] = await db.select({
    avgPos: avg(keywordRankings.position),
  }).from(keywordRankings)
    .where(gte(keywordRankings.checkedAt, fourteenDaysAgo));

  const topCategories = Array.from(catStats.entries()).map(([category, stats]) => ({
    category,
    convRate: stats.views > 0 ? (stats.conv / stats.views) * 100 : 0,
    count: stats.count,
  })).sort((a, b) => b.convRate - a.convRate);

  const topWordCounts = Array.from(wordBuckets.entries()).map(([bucket, stats]) => ({
    bucket,
    convRate: stats.views > 0 ? (stats.conv / stats.views) * 100 : 0,
    count: stats.count,
  })).sort((a, b) => b.convRate - a.convRate);

  return {
    phase,
    publishedCount: published.length,
    weeksActive,
    avgSeoScore,
    avgConversionRate: totalViews > 0 ? (totalConv / totalViews) * 100 : 0,
    topCategories,
    topWordCounts,
    avgPosition: positionResult?.avgPos ? parseFloat(String(positionResult.avgPos)) : null,
  };
}

export async function runAutoTuning(): Promise<{ adjustments: number; phase: string }> {
  const ctx = await gatherTuningContext();
  const rules = PHASE_RULES[ctx.phase as keyof typeof PHASE_RULES] || PHASE_RULES.cold_start;

  if (ctx.phase === "cold_start") {
    console.log("[AutoTuning] Phase: cold_start — skipping adjustments");
    return { adjustments: 0, phase: ctx.phase };
  }

  const [settings] = await db.select().from(pipelineSettings).limit(1);
  if (!settings) return { adjustments: 0, phase: ctx.phase };

  let adjustmentCount = 0;

  if (ctx.topWordCounts.length > 0) {
    const bestBucket = ctx.topWordCounts[0];
    const lengthMap: Record<string, string> = {
      short: "short",
      medium: "medium",
      long: "long",
      deep: "long",
    };
    const recommendedLength = lengthMap[bestBucket.bucket] || "medium";

    if (settings.defaultLength !== recommendedLength && bestBucket.convRate > 0.5) {
      const confidence = Math.min(bestBucket.count / 10, 1);
      if (confidence > 0.6) {
        await db.update(pipelineSettings).set({ defaultLength: recommendedLength }).where(eq(pipelineSettings.id, settings.id));
        await db.insert(contentTuningLog).values({
          phase: ctx.phase,
          adjustmentType: "length",
          field: "defaultLength",
          oldValue: settings.defaultLength,
          newValue: recommendedLength,
          reason: `Bucket "${bestBucket.bucket}" har ${bestBucket.convRate.toFixed(2)}% konvertering (${bestBucket.count} artikler)`,
          confidence,
          dataPoints: bestBucket.count,
        });
        adjustmentCount++;
      }
    }
  }

  if (ctx.topCategories.length > 0 && settings.categoryDistribution) {
    try {
      const currentDist = JSON.parse(settings.categoryDistribution);
      const bestCat = ctx.topCategories[0];
      const currentShare = currentDist[bestCat.category] || 0;

      if (bestCat.convRate > 1 && currentShare < 50) {
        const increase = Math.min(rules.maxAdjustmentPercent, 10);
        const newShare = Math.min(currentShare + increase, 60);
        currentDist[bestCat.category] = newShare;

        const total = Object.values(currentDist).reduce((a: number, b: any) => a + Number(b), 0);
        if (total > 100) {
          const excess = total - 100;
          const others = Object.keys(currentDist).filter(k => k !== bestCat.category);
          if (others.length > 0) {
            const reduceEach = excess / others.length;
            for (const k of others) {
              currentDist[k] = Math.max(0, Number(currentDist[k]) - reduceEach);
            }
          }
        }

        await db.update(pipelineSettings).set({
          categoryDistribution: JSON.stringify(currentDist),
        }).where(eq(pipelineSettings.id, settings.id));

        await db.insert(contentTuningLog).values({
          phase: ctx.phase,
          adjustmentType: "category_distribution",
          field: "categoryDistribution",
          oldValue: `${bestCat.category}: ${currentShare}%`,
          newValue: `${bestCat.category}: ${newShare}%`,
          reason: `"${bestCat.category}" har ${bestCat.convRate.toFixed(2)}% konvertering`,
          confidence: Math.min(bestCat.count / 10, 1),
          dataPoints: bestCat.count,
        });
        adjustmentCount++;
      }
    } catch {}
  }

  if (rules.allowToneChange && ctx.avgConversionRate > 2) {
    const confidence = Math.min(ctx.publishedCount / 50, 1);
    if (confidence > 0.85 && settings.defaultTone === "informativ") {
      await db.update(pipelineSettings).set({ defaultTone: "overbevisende" }).where(eq(pipelineSettings.id, settings.id));
      await db.insert(contentTuningLog).values({
        phase: ctx.phase,
        adjustmentType: "tone",
        field: "defaultTone",
        oldValue: settings.defaultTone,
        newValue: "overbevisende",
        reason: `Konverteringsrate ${ctx.avgConversionRate.toFixed(2)}% med ${ctx.publishedCount} artikler → trygt å skifte tone`,
        confidence,
        dataPoints: ctx.publishedCount,
      });
      adjustmentCount++;
    }
  }

  if (adjustmentCount > 0) {
    await db.insert(systemEvents).values({
      type: "auto_tuning",
      title: `Auto-tuning fullført: ${adjustmentCount} justeringer`,
      detail: `Fase: ${ctx.phase}, ${ctx.publishedCount} publiserte artikler`,
      severity: "info",
    });
  }

  return { adjustments: adjustmentCount, phase: ctx.phase };
}
