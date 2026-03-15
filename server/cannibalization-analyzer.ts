import { db } from "./db";
import { cannibalizationReports, keywordRankings, articles, adSearchTerms, adPerformanceSnapshots, adCreativeVariants } from "@shared/schema";
import { eq, desc, gte, and, sql, ilike } from "drizzle-orm";

interface CannibalizationEntry {
  keyword: string;
  organicPosition: number | null;
  organicClicks: number;
  organicImpressions: number;
  paidClicks: number;
  paidSpend: number;
  paidCpa: number;
  articleId: string | null;
  recommendation: string;
  potentialSavings: number;
}

export async function runCannibalizationAnalysis(): Promise<{
  analyzed: number;
  cannibalized: number;
  totalPotentialSavings: number;
}> {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const organicRankings = await db
    .select({
      keyword: keywordRankings.keyword,
      position: keywordRankings.position,
      searchVolume: keywordRankings.searchVolume,
      articleId: keywordRankings.articleId,
    })
    .from(keywordRankings)
    .where(gte(keywordRankings.checkedAt, thirtyDaysAgo))
    .orderBy(desc(keywordRankings.checkedAt));

  const latestRankings = new Map<string, {
    position: number | null;
    searchVolume: number | null;
    articleId: string | null;
  }>();

  for (const r of organicRankings) {
    const key = r.keyword.toLowerCase();
    if (!latestRankings.has(key)) {
      latestRankings.set(key, {
        position: r.position,
        searchVolume: r.searchVolume,
        articleId: r.articleId,
      });
    }
  }

  let paidKeywordData = new Map<string, { clicks: number; spend: number; cpa: number }>();
  try {
    const searchTerms = await db
      .select({
        keyword: adSearchTerms.searchTerm,
        clicks: adSearchTerms.clicks,
        spend: adSearchTerms.spend,
        conversions: adSearchTerms.conversions,
      })
      .from(adSearchTerms)
      .where(gte(adSearchTerms.date, thirtyDaysAgo));

    for (const term of searchTerms) {
      const key = term.keyword.toLowerCase();
      const existing = paidKeywordData.get(key) || { clicks: 0, spend: 0, cpa: 0 };
      existing.clicks += term.clicks || 0;
      existing.spend += term.spend || 0;
      if (term.conversions && term.conversions > 0) {
        existing.cpa = Math.round(existing.spend / term.conversions);
      }
      paidKeywordData.set(key, existing);
    }
  } catch {
    console.log("[Cannibalization] No paid keyword data available");
  }

  if (paidKeywordData.size === 0) {
    try {
      const variants = await db
        .select({
          clicks: adCreativeVariants.clicks,
          spend: adCreativeVariants.spend,
          conversions: adCreativeVariants.conversions,
        })
        .from(adCreativeVariants)
        .where(sql`${adCreativeVariants.clicks} > 0`);

      const totalPaidClicks = variants.reduce((s, v) => s + (v.clicks || 0), 0);
      const totalPaidSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);

      if (totalPaidClicks > 0) {
        for (const [keyword, ranking] of latestRankings) {
          if (ranking.position !== null && ranking.position <= 5) {
            const estimatedPaidShare = Math.round(totalPaidClicks * 0.05);
            const estimatedPaidSpend = Math.round(totalPaidSpend * 0.05);
            paidKeywordData.set(keyword, {
              clicks: estimatedPaidShare,
              spend: estimatedPaidSpend,
              cpa: estimatedPaidShare > 0 ? Math.round(estimatedPaidSpend / estimatedPaidShare) : 0,
            });
          }
        }
      }
    } catch {}
  }

  const cannibalized: CannibalizationEntry[] = [];

  for (const [keyword, organic] of latestRankings) {
    const paid = paidKeywordData.get(keyword);
    if (!paid || paid.clicks === 0) continue;

    if (organic.position !== null && organic.position <= 5) {
      let recommendation: string;
      let potentialSavings: number;

      if (organic.position <= 3) {
        recommendation = `Topp ${organic.position} organisk — vurder å pause betalte annonser for dette søkeordet. Organisk trafikk dekker sannsynligvis behovet.`;
        potentialSavings = paid.spend;
      } else {
        recommendation = `Posisjon ${organic.position} organisk — reduser budsjett gradvis og overvåk organisk CTR. Potensial for delvis besparelse.`;
        potentialSavings = Math.round(paid.spend * 0.5);
      }

      cannibalized.push({
        keyword,
        organicPosition: organic.position,
        organicClicks: organic.searchVolume || 0,
        organicImpressions: (organic.searchVolume || 0) * 10,
        paidClicks: paid.clicks,
        paidSpend: paid.spend,
        paidCpa: paid.cpa,
        articleId: organic.articleId,
        recommendation,
        potentialSavings,
      });
    }
  }

  cannibalized.sort((a, b) => b.potentialSavings - a.potentialSavings);
  const topCannibalized = cannibalized.slice(0, 25);

  for (const entry of topCannibalized) {
    await db.insert(cannibalizationReports).values({
      keyword: entry.keyword,
      organicPosition: entry.organicPosition,
      organicClicks: entry.organicClicks,
      organicImpressions: entry.organicImpressions,
      paidClicks: entry.paidClicks,
      paidSpend: entry.paidSpend,
      paidCpa: entry.paidCpa,
      articleId: entry.articleId,
      recommendation: entry.recommendation,
      potentialSavings: entry.potentialSavings,
      status: "open",
    });
  }

  const totalSavings = topCannibalized.reduce((s, e) => s + e.potentialSavings, 0);

  if (topCannibalized.length > 0) {
    const { systemEvents } = await import("@shared/schema");
    await db.insert(systemEvents).values({
      type: "cannibalization_report",
      title: `Kannibaliseringsrapport: ${topCannibalized.length} søkeord`,
      detail: `Potensiell besparelse: ${totalSavings} kr/mnd. Topp: ${topCannibalized.slice(0, 3).map(e => e.keyword).join(", ")}`,
      severity: totalSavings > 1000 ? "warning" : "info",
    });
  }

  console.log(`[Cannibalization] Analyzed ${latestRankings.size} keywords, found ${topCannibalized.length} cannibalized, potential savings: ${totalSavings} kr`);

  return {
    analyzed: latestRankings.size,
    cannibalized: topCannibalized.length,
    totalPotentialSavings: totalSavings,
  };
}

export async function getCannibalizationSummary(): Promise<{
  totalKeywords: number;
  cannibalized: number;
  totalPotentialSavings: number;
  reports: Array<{
    id: string;
    keyword: string;
    organicPosition: number | null;
    paidSpend: number;
    potentialSavings: number;
    recommendation: string;
    status: string;
    createdAt: Date;
  }>;
}> {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const reports = await db
    .select()
    .from(cannibalizationReports)
    .where(gte(cannibalizationReports.createdAt, thirtyDaysAgo))
    .orderBy(desc(cannibalizationReports.potentialSavings))
    .limit(50);

  const totalSavings = reports
    .filter(r => r.status === "open")
    .reduce((s, r) => s + (r.potentialSavings || 0), 0);

  return {
    totalKeywords: reports.length,
    cannibalized: reports.filter(r => r.status === "open").length,
    totalPotentialSavings: totalSavings,
    reports: reports.map(r => ({
      id: r.id,
      keyword: r.keyword,
      organicPosition: r.organicPosition,
      paidSpend: r.paidSpend || 0,
      potentialSavings: r.potentialSavings || 0,
      recommendation: r.recommendation || "",
      status: r.status,
      createdAt: r.createdAt,
    })),
  };
}

export async function dismissCannibalizationReport(id: string): Promise<void> {
  await db.update(cannibalizationReports)
    .set({ status: "dismissed" })
    .where(eq(cannibalizationReports.id, id));
}
