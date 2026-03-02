import { storage } from "../storage";
import { db } from "../db";
import { eq, and, gte, sql, count } from "drizzle-orm";
import { articles, keywordRankings } from "@shared/schema";

let rankTrackingLastRun: Date | null = null;
let autoTuningLastRun: Date | null = null;

export async function processRankTracking(): Promise<void> {
  try {
    const lastRankCheck = rankTrackingLastRun;
    const now = new Date();
    const oneDayMs = 24 * 60 * 60 * 1000;

    if (lastRankCheck && (now.getTime() - lastRankCheck.getTime()) < oneDayMs) {
      return;
    }

    const { checkKeywordRankings, isDataForSEOConfigured } = await import("../dataforseo");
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

export async function processAutoTuning(): Promise<void> {
  try {
    const now = new Date();
    if (autoTuningLastRun && (now.getTime() - autoTuningLastRun.getTime()) < 7 * 24 * 60 * 60 * 1000) {
      return;
    }

    const { runAutoTuning } = await import("../auto-tuning");
    const result = await runAutoTuning();
    autoTuningLastRun = now;
    console.log(`[Scheduler] Auto-tuning: ${result.adjustments} adjustments (phase: ${result.phase})`);
  } catch (error) {
    console.error("[Scheduler] Auto-tuning error:", error);
  }
}
