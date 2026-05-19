import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { trackedKeywords, articles, keywordRankings } from "@shared/schema";
import {
  SYSTEM_SETTING_KEYS,
  keywordRevenueBaselineOverrideSchema,
  type KeywordRevenueBaselineOverride,
} from "@shared/schema/fronts";
import { eq, desc, inArray } from "drizzle-orm";
import { z } from "zod";
import { getSystemSetting, setSystemSetting } from "../storage/fronts";
import { getConversionRateSnapshot } from "../services/analytics-service";
import { storage } from "../storage";

export function registerSeoToolsRoutes(app: Express) {
  // Task #333 — ærlig status. Generisk POST /api/seo/analyze har ingen
  // pipeline; den ekte SEO-analysen kjøres av POST /api/article-seo/analyze
  // (per artikkel) som finnes i media-seo.ts. Returner 501 i stedet for
  // å vise `{success:true}` uten at noe faktisk ble analysert.
  app.post("/api/seo/analyze", requireAdmin, async (_req: Request, res: Response) => {
    res.status(501).json({
      error: "Ikke implementert",
      code: "not_implemented",
      message:
        "Generisk SEO-analyse er ikke implementert. Bruk POST /api/article-seo/analyze med articleId for per-artikkel-analyse.",
      alternative: "/api/article-seo/analyze",
    });
  });

  app.get("/api/admin/keywords/tracked", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const keywords = await db.select().from(trackedKeywords)
        .where(eq(trackedKeywords.isActive, true))
        .orderBy(desc(trackedKeywords.lastCheckedAt));

      const articleIds = [...new Set(keywords.filter(k => k.articleId).map(k => k.articleId!))];
      let articleMap: Record<string, string> = {};
      if (articleIds.length > 0) {
        const articleRows = await db.select({ id: articles.id, title: articles.title })
          .from(articles)
          .where(inArray(articles.id, articleIds));
        for (const a of articleRows) {
          articleMap[a.id] = a.title;
        }
      }

      const enriched = keywords.map(kw => ({
        ...kw,
        articleTitle: kw.articleId ? articleMap[kw.articleId] || null : null,
        latestSerp: kw.serpSnapshot || null,
      }));
      res.json(enriched);
    } catch (error: any) {
      console.error("[SEO Tools] Get tracked keywords error:", error);
      res.status(500).json({ error: "Kunne ikke hente sporede søkeord" });
    }
  });

  app.get("/api/admin/keywords/autocomplete", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const publishedArticles = await db.select({
        id: articles.id,
        title: articles.title,
        searchPhrase: articles.searchPhrase,
        keywords: articles.keywords,
      }).from(articles).where(eq(articles.status, "published"));

      const suggestions: { keyword: string; articleId: string; articleTitle: string }[] = [];
      for (const article of publishedArticles) {
        if (article.searchPhrase) {
          suggestions.push({
            keyword: article.searchPhrase.trim().toLowerCase(),
            articleId: article.id,
            articleTitle: article.title,
          });
        }
        if (article.keywords) {
          for (const kw of article.keywords.split(",")) {
            const trimmed = kw.trim().toLowerCase();
            if (trimmed && trimmed.length > 2) {
              suggestions.push({
                keyword: trimmed,
                articleId: article.id,
                articleTitle: article.title,
              });
            }
          }
        }
      }
      res.json(suggestions);
    } catch (error: any) {
      console.error("[SEO Tools] Autocomplete error:", error);
      res.status(500).json({ error: "Kunne ikke hente forslag" });
    }
  });

  // Task #2198 — Inntekts-baseline for Keyword Tracker.
  // Returnerer reell siste-90-dagers konvertering og snittordre (AOV) fra
  // analytics + ordre-stats, slik at "Inntekt/mnd"-kolonnen kan slutte å
  // basere seg på hardkodede konstanter (2,5 % / 690 kr). Admin kan
  // overstyre per felt via PUT — overstyringen lagres i system_settings.
  const REVENUE_BASELINE_WINDOW_DAYS = 90;
  const FALLBACK_CONVERSION_RATE = 0.025;
  const FALLBACK_AOV_NOK = 690;

  app.get("/api/admin/keywords/revenue-baseline", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const [conversionSnapshot, orderStats, override] = await Promise.all([
        getConversionRateSnapshot(REVENUE_BASELINE_WINDOW_DAYS).catch(() => null),
        storage.getOrderStats(REVENUE_BASELINE_WINDOW_DAYS).catch(() => null),
        getSystemSetting<KeywordRevenueBaselineOverride>(SYSTEM_SETTING_KEYS.KEYWORD_REVENUE_BASELINE_OVERRIDE),
      ]);

      const analyticsConversionRate =
        conversionSnapshot && typeof conversionSnapshot.conversionRate === "number"
          ? conversionSnapshot.conversionRate
          : null;
      const analyticsAovNok =
        orderStats && orderStats.completedOrders > 0 && orderStats.averageOrderValue > 0
          ? Math.round(orderStats.averageOrderValue)
          : null;

      const overrideConversion =
        override && typeof override.conversionRate === "number" ? override.conversionRate : null;
      const overrideAov =
        override && typeof override.aovNok === "number" ? Math.round(override.aovNok) : null;

      const conversionRate =
        overrideConversion ?? analyticsConversionRate ?? FALLBACK_CONVERSION_RATE;
      const aovNok = overrideAov ?? analyticsAovNok ?? FALLBACK_AOV_NOK;

      const conversionSource: "override" | "analytics" | "fallback" =
        overrideConversion !== null ? "override" : analyticsConversionRate !== null ? "analytics" : "fallback";
      const aovSource: "override" | "analytics" | "fallback" =
        overrideAov !== null ? "override" : analyticsAovNok !== null ? "analytics" : "fallback";

      res.json({
        conversionRate,
        aovNok,
        windowDays: REVENUE_BASELINE_WINDOW_DAYS,
        conversionSource,
        aovSource,
        analytics: {
          conversionRate: analyticsConversionRate,
          aovNok: analyticsAovNok,
          sessions: conversionSnapshot?.sessions ?? null,
          completedOrders: orderStats?.completedOrders ?? null,
          ga4Connected: conversionSnapshot?.ga4Connected ?? false,
          awaitingFirstSync: conversionSnapshot?.awaitingFirstSync ?? false,
        },
        override: override ?? null,
        fallback: {
          conversionRate: FALLBACK_CONVERSION_RATE,
          aovNok: FALLBACK_AOV_NOK,
        },
      });
    } catch (error: any) {
      console.error("[SEO Tools] Revenue baseline error:", error);
      res.status(500).json({ error: "Kunne ikke hente inntekts-baseline" });
    }
  });

  app.put("/api/admin/keywords/revenue-baseline", requireAdmin, async (req: Request, res: Response) => {
    try {
      const bodySchema = z.object({
        conversionRate: z.number().min(0).max(1).nullable().optional(),
        aovNok: z.number().int().nonnegative().nullable().optional(),
      });
      const parsed = bodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig data", details: parsed.error.flatten() });
      }
      const { conversionRate, aovNok } = parsed.data;
      const both = (conversionRate === null || conversionRate === undefined) && (aovNok === null || aovNok === undefined);
      const username = (req as any).user?.username ?? (req as any).user?.email ?? "admin";

      if (both) {
        // Klart override — slett raden via tom payload.
        await setSystemSetting(SYSTEM_SETTING_KEYS.KEYWORD_REVENUE_BASELINE_OVERRIDE, {});
        return res.json({ override: null });
      }

      const next: KeywordRevenueBaselineOverride = keywordRevenueBaselineOverrideSchema.parse({
        conversionRate: conversionRate ?? null,
        aovNok: aovNok ?? null,
        updatedAt: new Date().toISOString(),
        updatedBy: username,
      });
      await setSystemSetting(SYSTEM_SETTING_KEYS.KEYWORD_REVENUE_BASELINE_OVERRIDE, next);
      res.json({ override: next });
    } catch (error: any) {
      console.error("[SEO Tools] Save revenue baseline override error:", error);
      res.status(500).json({ error: "Kunne ikke lagre overstyring" });
    }
  });

  app.post("/api/admin/keywords/tracked", requireAdmin, async (req: Request, res: Response) => {
    try {
      const schema = z.object({
        keyword: z.string().min(1).max(200),
        articleId: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig data" });
      }

      const normalized = parsed.data.keyword.toLowerCase().trim();
      const existing = await db.select().from(trackedKeywords)
        .where(eq(trackedKeywords.keyword, normalized))
        .limit(1);

      if (existing.length > 0) {
        if (!existing[0].isActive) {
          const [reactivated] = await db.update(trackedKeywords)
            .set({ isActive: true, source: "manual", articleId: parsed.data.articleId || existing[0].articleId })
            .where(eq(trackedKeywords.id, existing[0].id))
            .returning();
          return res.json(reactivated);
        }
        return res.status(409).json({ error: "Søkeordet spores allerede" });
      }

      const [created] = await db.insert(trackedKeywords).values({
        keyword: normalized,
        source: "manual",
        articleId: parsed.data.articleId || null,
        country: "NOR",
      }).returning();
      res.json(created);
    } catch (error: any) {
      console.error("[SEO Tools] Add tracked keyword error:", error);
      res.status(500).json({ error: "Kunne ikke legge til søkeord" });
    }
  });

  app.delete("/api/admin/keywords/tracked/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      await db.update(trackedKeywords)
        .set({ isActive: false })
        .where(eq(trackedKeywords.id, req.params.id));
      res.json({ success: true });
    } catch (error: any) {
      console.error("[SEO Tools] Delete tracked keyword error:", error);
      res.status(500).json({ error: "Kunne ikke fjerne søkeord" });
    }
  });

  app.post("/api/admin/keywords/sync", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const result = await syncTrackedKeywords();
      res.json(result);
    } catch (error: any) {
      console.error("[SEO Tools] Sync keywords error:", error);
      res.status(500).json({ error: error.message || "Synkronisering feilet" });
    }
  });

  app.get("/api/admin/core-web-vitals", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const apiKey = process.env.CRUX_API_KEY || process.env.GOOGLE_API_KEY;
      if (!apiKey) {
        return res.json({
          available: false,
          message: "CrUX API-nøkkel ikke konfigurert (CRUX_API_KEY)",
          metrics: null,
        });
      }

      const response = await fetch(
        `https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: "https://betakaroten.plus",
          }),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        return res.json({
          available: false,
          message: `CrUX API feil (${response.status}): ${errorText}`,
          metrics: null,
        });
      }

      const data = await response.json();
      const metrics = data.record?.metrics || {};

      interface CrUXMetricData {
        percentiles?: { p75?: number };
        histogram?: { density?: number }[];
      }

      const extractMetric = (metric: CrUXMetricData | undefined) => {
        if (!metric) return null;
        const p75 = metric.percentiles?.p75 ?? null;
        const histogram = metric.histogram || [];
        const good = histogram[0]?.density || 0;
        const needsImprovement = histogram[1]?.density || 0;
        const poor = histogram[2]?.density || 0;
        return { p75, good, needsImprovement, poor };
      };

      res.json({
        available: true,
        metrics: {
          lcp: extractMetric(metrics.largest_contentful_paint),
          inp: extractMetric(metrics.interaction_to_next_paint),
          cls: extractMetric(metrics.cumulative_layout_shift),
          fcp: extractMetric(metrics.first_contentful_paint),
          ttfb: extractMetric(metrics.experimental_time_to_first_byte),
        },
        collectionPeriod: data.record?.collectionPeriod,
      });
    } catch (error: any) {
      console.error("[SEO Tools] CWV error:", error);
      res.status(500).json({ error: "Kunne ikke hente Core Web Vitals" });
    }
  });

  app.get("/api/admin/internal-links/stats", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const publishedArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        articleInternalLinks: articles.articleInternalLinks,
        content: articles.content,
      }).from(articles).where(eq(articles.status, "published"));

      const stats = publishedArticles.map(article => {
        let outgoingLinks = 0;
        if (article.articleInternalLinks && Array.isArray(article.articleInternalLinks)) {
          outgoingLinks = (article.articleInternalLinks as unknown[]).length;
        } else if (article.content) {
          const linkMatches = article.content.match(/<a[^>]+href="\/[^"]*"/g);
          outgoingLinks = linkMatches ? linkMatches.length : 0;
        }

        return {
          id: article.id,
          title: article.title,
          slug: article.slug,
          outgoingLinks,
          incomingLinks: 0,
        };
      });

      for (const article of publishedArticles) {
        if (!article.content) continue;
        const hrefMatches = article.content.match(/href=["']\/([^"'#?]+)/g) || [];
        const linkedSlugs = new Set(
          hrefMatches.map(m => {
            let path = m.replace(/^href=["']\//, '').replace(/["']$/, '').replace(/\/$/, '');
            if (path.startsWith('blogg/')) {
              path = path.slice(6);
            }
            return path;
          })
        );
        for (const other of stats) {
          if (other.id === article.id) continue;
          if (linkedSlugs.has(other.slug)) {
            other.incomingLinks++;
          }
        }
      }

      const orphanPages = stats.filter(s => s.incomingLinks === 0);
      const noOutgoingLinks = stats.filter(s => s.outgoingLinks === 0).sort((a, b) => a.title.localeCompare(b.title));
      const fewestIncoming = stats.filter(s => s.incomingLinks > 0).sort((a, b) => a.incomingLinks - b.incomingLinks).slice(0, 10);
      const lowOutgoingLinks = stats.filter(s => s.outgoingLinks > 0 && s.outgoingLinks < 3).sort((a, b) => a.outgoingLinks - b.outgoingLinks);

      res.json({
        articles: stats.sort((a, b) => a.incomingLinks - b.incomingLinks),
        orphanPages,
        noOutgoingLinks,
        fewestIncoming,
        lowOutgoingLinks,
        totalArticles: stats.length,
        averageOutgoing: stats.length > 0 ? Math.round(stats.reduce((s, a) => s + a.outgoingLinks, 0) / stats.length * 10) / 10 : 0,
        averageIncoming: stats.length > 0 ? Math.round(stats.reduce((s, a) => s + a.incomingLinks, 0) / stats.length * 10) / 10 : 0,
      });
    } catch (error: any) {
      console.error("[SEO Tools] Internal links stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente intern lenke-statistikk" });
    }
  });

  app.post("/api/admin/internal-links/suggest/:articleId", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { getInternalLinkSuggestions } = await import("../internal-linker");
      const article = await db.select().from(articles).where(eq(articles.id, req.params.articleId)).limit(1);
      if (article.length === 0) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }
      const a = article[0];
      const suggestions = await getInternalLinkSuggestions(a.id, a.content, a.categoryId, a.keywords);
      res.json(suggestions);
    } catch (error: any) {
      console.error("[SEO Tools] Link suggestions error:", error);
      res.status(500).json({ error: "Kunne ikke generere lenkeforslag" });
    }
  });
}

export async function autoTrackArticleKeywords(articleId: string, searchPhrase: string | null, keywords: string | null): Promise<number> {
  let added = 0;
  const keywordsToTrack: string[] = [];

  if (searchPhrase) {
    keywordsToTrack.push(searchPhrase.trim().toLowerCase());
  }
  if (keywords) {
    for (const kw of keywords.split(",")) {
      const trimmed = kw.trim().toLowerCase();
      if (trimmed && trimmed.length > 2 && !keywordsToTrack.includes(trimmed)) {
        keywordsToTrack.push(trimmed);
      }
    }
  }

  for (const kw of keywordsToTrack) {
    try {
      const existing = await db.select().from(trackedKeywords)
        .where(eq(trackedKeywords.keyword, kw))
        .limit(1);
      if (existing.length === 0) {
        await db.insert(trackedKeywords).values({
          keyword: kw,
          source: "article",
          articleId,
          country: "NOR",
        });
        added++;
      } else if (!existing[0].isActive) {
        await db.update(trackedKeywords)
          .set({ isActive: true, articleId })
          .where(eq(trackedKeywords.id, existing[0].id));
        added++;
      } else if (!existing[0].articleId) {
        await db.update(trackedKeywords)
          .set({ articleId })
          .where(eq(trackedKeywords.id, existing[0].id));
      }
    } catch (err) {
      console.error(`[SEO Tools] Auto-track keyword "${kw}" failed:`, err);
    }
  }

  if (added > 0) {
    console.log(`[SEO Tools] Auto-tracked ${added} keywords for article ${articleId}`);
  }
  return added;
}

export async function syncTrackedKeywords(): Promise<{
  collected: number;
  updated: number;
  errors: string[];
}> {
  const result = { collected: 0, updated: 0, errors: [] as string[] };

  try {
    const publishedArticles = await db.select({
      id: articles.id,
      searchPhrase: articles.searchPhrase,
      keywords: articles.keywords,
    }).from(articles).where(eq(articles.status, "published"));

    for (const article of publishedArticles) {
      const keywordsToTrack: string[] = [];
      if (article.searchPhrase) keywordsToTrack.push(article.searchPhrase.trim().toLowerCase());
      if (article.keywords) {
        for (const kw of article.keywords.split(",")) {
          const trimmed = kw.trim().toLowerCase();
          if (trimmed && trimmed.length > 2) keywordsToTrack.push(trimmed);
        }
      }

      for (const kw of keywordsToTrack) {
        const existing = await db.select().from(trackedKeywords)
          .where(eq(trackedKeywords.keyword, kw))
          .limit(1);
        if (existing.length === 0) {
          await db.insert(trackedKeywords).values({
            keyword: kw,
            source: "article",
            articleId: article.id,
            country: "NOR",
          });
          result.collected++;
        } else if (!existing[0].isActive) {
          await db.update(trackedKeywords)
            .set({ isActive: true, articleId: article.id })
            .where(eq(trackedKeywords.id, existing[0].id));
          result.updated++;
        }
      }
    }

    try {
      const { fetchSearchPerformance } = await import("../google-search-console");
      const now = new Date();
      const endDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
      const startDate = new Date(endDate.getTime() - 28 * 24 * 60 * 60 * 1000);
      const formatDate = (d: Date) => d.toISOString().split("T")[0];

      const { gscApiFetch, getSiteUrl } = await import("../google-search-console");
      const encodedSiteUrl = encodeURIComponent(getSiteUrl());
      const gscData = await gscApiFetch(
        `/sites/${encodedSiteUrl}/searchAnalytics/query`,
        {
          method: "POST",
          body: JSON.stringify({
            startDate: formatDate(startDate),
            endDate: formatDate(endDate),
            dimensions: ["query", "page"],
            dimensionFilterGroups: [{
              groupType: "and",
              filters: [{
                dimension: "country",
                operator: "equals",
                expression: "nor",
              }],
            }],
            rowLimit: 2000,
            aggregationType: "auto",
          }),
        },
      );

      const allArticles = await db.select({
        id: articles.id,
        slug: articles.slug,
      }).from(articles).where(eq(articles.status, "published"));
      const slugToArticleId: Record<string, string> = {};
      for (const a of allArticles) {
        slugToArticleId[`/${a.slug}`] = a.id;
      }

      if (gscData.rows) {
        for (const row of gscData.rows) {
          const keyword = row.keys[0]?.toLowerCase();
          const pageUrl = row.keys[1] || "";
          if (!keyword) continue;

          let matchedArticleId: string | null = null;
          try {
            const pagePath = new URL(pageUrl).pathname;
            matchedArticleId = slugToArticleId[pagePath] || null;
          } catch {
            // ignore URL parse errors
          }

          const existing = await db.select().from(trackedKeywords)
            .where(eq(trackedKeywords.keyword, keyword))
            .limit(1);

          if (existing.length > 0) {
            const kw = existing[0];
            const todayStr = new Date().toISOString().split("T")[0];
            const cutoff = new Date();
            cutoff.setDate(cutoff.getDate() - 90);
            const cutoffStr = cutoff.toISOString().split("T")[0];
            const history = (Array.isArray(kw.positionHistory) ? kw.positionHistory as { date: string; position: number }[] : [])
              .filter((h) => h.date >= cutoffStr);
            if (!history.some(h => h.date === todayStr)) {
              history.push({
                date: todayStr,
                position: Math.round(row.position),
              });
            }

            await db.update(trackedKeywords)
              .set({
                previousPosition: kw.position,
                position: Math.round(row.position),
                clicks: row.clicks,
                impressions: row.impressions,
                ctr: Math.round(row.ctr * 10000) / 100,
                lastCheckedAt: new Date(),
                positionHistory: history,
                articleId: matchedArticleId || kw.articleId,
              })
              .where(eq(trackedKeywords.id, kw.id));
            result.updated++;
          } else if (row.impressions >= 5) {
            await db.insert(trackedKeywords).values({
              keyword,
              source: "gsc",
              country: "NOR",
              articleId: matchedArticleId,
              position: Math.round(row.position),
              clicks: row.clicks,
              impressions: row.impressions,
              ctr: Math.round(row.ctr * 10000) / 100,
              positionHistory: [{ date: new Date().toISOString().split("T")[0], position: Math.round(row.position) }],
            });
            result.collected++;
          }
        }
      }
    } catch (gscError: any) {
      result.errors.push(`GSC-synk: ${gscError.message}`);
    }

    try {
      const { checkKeywordRankings, isDataForSEOConfigured } = await import("../dataforseo");
      if (isDataForSEOConfigured()) {
        const activeKeywords = await db.select().from(trackedKeywords)
          .where(eq(trackedKeywords.isActive, true));

        const kwStrings = activeKeywords.map(k => k.keyword);
        if (kwStrings.length > 0) {
          const BATCH_SIZE = 10;
          for (let i = 0; i < kwStrings.length; i += BATCH_SIZE) {
            const batch = kwStrings.slice(i, i + BATCH_SIZE);
            const rankings = await checkKeywordRankings(batch);
            for (const ranking of rankings) {
              const tracked = activeKeywords.find(k => k.keyword === ranking.keyword);
              if (!tracked) continue;

              const todayStr = new Date().toISOString().split("T")[0];
              const cutoff = new Date();
              cutoff.setDate(cutoff.getDate() - 90);
              const cutoffStr = cutoff.toISOString().split("T")[0];
              const history = (Array.isArray(tracked.positionHistory) ? tracked.positionHistory as { date: string; position: number }[] : [])
                .filter((h) => h.date >= cutoffStr);
              if (ranking.position !== null && !history.some(h => h.date === todayStr)) {
                history.push({
                  date: todayStr,
                  position: ranking.position,
                });
              }

              await db.update(trackedKeywords)
                .set({
                  previousPosition: tracked.position,
                  position: ranking.position ?? tracked.position,
                  lastCheckedAt: new Date(),
                  positionHistory: history,
                  serpSnapshot: ranking.serpSnapshot.length > 0 ? ranking.serpSnapshot : tracked.serpSnapshot,
                  source: tracked.source === "manual" ? "dataforseo" : tracked.source,
                })
                .where(eq(trackedKeywords.id, tracked.id));

              await db.insert(keywordRankings).values({
                keyword: ranking.keyword,
                position: ranking.position,
                previousPosition: tracked.position,
                url: ranking.url,
                searchVolume: ranking.searchVolume,
                articleId: tracked.articleId,
                serpSnapshot: ranking.serpSnapshot.length > 0 ? ranking.serpSnapshot : null,
              });
              result.updated++;
            }
            if (i + BATCH_SIZE < kwStrings.length) {
              await new Promise(resolve => setTimeout(resolve, 1000));
            }
          }
        }
      }
    } catch (dfsError: any) {
      result.errors.push(`DataForSEO-synk: ${dfsError.message}`);
    }
  } catch (error: any) {
    result.errors.push(error.message);
  }

  return result;
}
