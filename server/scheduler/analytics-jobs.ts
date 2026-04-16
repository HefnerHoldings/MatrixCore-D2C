import { storage } from "../storage";
import { db } from "../db";
import { eq, and, gte, sql, count } from "drizzle-orm";
import { articles, keywordRankings, trackedKeywords } from "@shared/schema";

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
          serpSnapshot: result.serpSnapshot.length > 0 ? result.serpSnapshot : null,
        });

        const existing = await db.select().from(trackedKeywords)
          .where(eq(trackedKeywords.keyword, result.keyword.toLowerCase()))
          .limit(1);
        if (existing.length > 0) {
          const kw = existing[0];
          const history = (Array.isArray(kw.positionHistory) ? kw.positionHistory as { date: string; position: number }[] : []);
          const todayStr = new Date().toISOString().split("T")[0];
          const cutoff = new Date();
          cutoff.setDate(cutoff.getDate() - 90);
          const cutoffStr = cutoff.toISOString().split("T")[0];
          const filtered = history.filter((h) => h.date >= cutoffStr);
          if (result.position !== null && !filtered.some(h => h.date === todayStr)) {
            filtered.push({ date: todayStr, position: result.position });
          }
          await db.update(trackedKeywords)
            .set({
              previousPosition: kw.position,
              position: result.position ?? kw.position,
              lastCheckedAt: new Date(),
              positionHistory: filtered,
              serpSnapshot: result.serpSnapshot.length > 0 ? result.serpSnapshot : kw.serpSnapshot,
            })
            .where(eq(trackedKeywords.id, kw.id));
        }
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

let gscSyncLastRun: Date | null = null;

async function getLastRunFromDb(table: string, column: string): Promise<Date | null> {
  try {
    const result = await db.execute(
      sql`SELECT MAX(${sql.identifier(column)}) as last_run FROM ${sql.identifier(table)}`
    );
    const rows = result.rows as Array<{ last_run: string | null }>;
    if (rows.length > 0 && rows[0].last_run) {
      return new Date(rows[0].last_run);
    }
    return null;
  } catch {
    return null;
  }
}

export async function processAiCitationCheck(): Promise<void> {
  try {
    const now = new Date();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    const lastRun = await getLastRunFromDb("ai_visibility_snapshots", "created_at");
    if (lastRun && (now.getTime() - lastRun.getTime()) < sevenDaysMs) {
      return;
    }

    if (!process.env.OPENAI_API_KEY) {
      return;
    }

    console.log("[Scheduler] Starting weekly AI visibility check...");
    const { runFullVisibilityCheck } = await import("../ai-visibility-engine");
    const result = await runFullVisibilityCheck();
    console.log(`[Scheduler] AI visibility check complete: score=${result.score}, keywords=${result.keywordsChecked}`);
  } catch (error) {
    console.error("[Scheduler] AI visibility check error:", error);
  }
}

export async function processCannibalizationAnalysis(): Promise<void> {
  try {
    const now = new Date();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

    const lastRun = await getLastRunFromDb("cannibalization_reports", "created_at");
    if (lastRun && (now.getTime() - lastRun.getTime()) < thirtyDaysMs) {
      return;
    }

    console.log("[Scheduler] Starting monthly cannibalization analysis...");
    const { runCannibalizationAnalysis } = await import("../cannibalization-analyzer");
    const result = await runCannibalizationAnalysis();
    console.log(`[Scheduler] Cannibalization: ${result.cannibalized} found, potential savings: ${result.totalPotentialSavings} kr`);
  } catch (error) {
    console.error("[Scheduler] Cannibalization analysis error:", error);
  }
}

export async function processGSCSync(): Promise<void> {
  try {
    const now = new Date();
    const oneDayMs = 24 * 60 * 60 * 1000;

    if (gscSyncLastRun && (now.getTime() - gscSyncLastRun.getTime()) < oneDayMs) {
      return;
    }

    const { isGSCConfigured, syncGSCData } = await import("../google-search-console");
    if (!isGSCConfigured()) return;

    const { adPlatformConnections } = await import("@shared/schema");
    const conn = await db.select().from(adPlatformConnections)
      .where(eq(adPlatformConnections.platform, "google_search_console"))
      .limit(1);

    if (conn.length === 0 || conn[0].status !== "connected" || !conn[0].refreshToken) {
      return;
    }

    console.log("[Scheduler] Starting daily GSC sync...");
    const result = await syncGSCData();
    if (result.errors.length === 0 || result.keywordsSaved > 0) {
      gscSyncLastRun = now;
    }
    console.log(`[Scheduler] GSC sync: ${result.keywordsSaved} keywords saved, ${result.errors.length} errors`);
  } catch (error) {
    console.error("[Scheduler] GSC sync error:", error);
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

let lastGA4SyncDate: string | null = null;

export async function processGA4Sync(): Promise<void> {
  try {
    const now = new Date();
    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));
    if (norwayHour < 6 || norwayHour > 8) return;

    const todayStr = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Oslo" });
    if (lastGA4SyncDate === todayStr) return;

    const { isGA4Configured, syncGA4DailyData, getSelectedPropertyId } = await import("../google-analytics");
    if (!isGA4Configured()) return;

    const propertyId = await getSelectedPropertyId();
    if (!propertyId) return;

    console.log("[GA4Sync] Starting daily GA4 data sync...");
    const result = await syncGA4DailyData();
    lastGA4SyncDate = todayStr;

    if (result.errors.length > 0) {
      console.error(`[GA4Sync] Completed with errors: ${result.errors.join(", ")}`);
    } else {
      console.log(`[GA4Sync] Done. Synced ${result.synced} day(s) of data.`);
    }
  } catch (error) {
    console.error("[GA4Sync] Fatal error:", error);
  }
}
