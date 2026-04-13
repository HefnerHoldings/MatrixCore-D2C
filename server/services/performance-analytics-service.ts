import { db } from "../db";
import {
  adDemographicPerformance, adPerformanceSnapshots, adCreativeVariants,
  adCampaigns, campaignReports, campaignLandingPages, clickEvents,
  adLevelPerformance, creativeDnaTags, learningLoopPlaybooks,
} from "@shared/schema";
import { eq, and, gte, lte, sql, desc, count, inArray } from "drizzle-orm";

export interface DemographicBreakdown {
  dimension: string;
  value: string;
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  revenue: number;
  ctr: number;
  cpa: number;
  roas: number;
}

export interface PerformanceMatrixCell {
  creative: string;
  creativeId: string;
  audience: string;
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  revenue: number;
  roas: number;
  cpa: number;
  ctr: number;
}

export interface FatigueAlert {
  variantId: string;
  variantLabel: string;
  headline: string;
  peakRoas: number;
  currentRoas: number;
  peakDate: string;
  daysSincePeak: number;
  roasDecline: number;
  suggestedAction: string;
}

export interface LandingPageAttribution {
  landingPageId: string;
  url: string;
  label: string | null;
  trafficSource: string;
  clicks: number;
  conversions: number;
  conversionRate: number;
  revenue: number;
}

export interface TargetingSuggestion {
  creative: string;
  creativeId: string;
  suggestion: string;
  rationale: string;
  confidence: number;
}

export async function fetchDemographicBreakdown(
  filters: { campaignId?: string; platform?: string; startDate?: Date; endDate?: Date; dimension?: string }
): Promise<DemographicBreakdown[]> {
  const conditions = [];
  if (filters.campaignId) conditions.push(eq(adDemographicPerformance.campaignId, filters.campaignId));
  if (filters.platform) conditions.push(eq(adDemographicPerformance.platform, filters.platform));
  if (filters.startDate) conditions.push(gte(adDemographicPerformance.date, filters.startDate));
  if (filters.endDate) conditions.push(lte(adDemographicPerformance.date, filters.endDate));

  const dimension = filters.dimension || "age";
  let groupCol: any;
  switch (dimension) {
    case "age": groupCol = adDemographicPerformance.ageRange; break;
    case "gender": groupCol = adDemographicPerformance.gender; break;
    case "region": groupCol = adDemographicPerformance.region; break;
    case "device": groupCol = adDemographicPerformance.device; break;
    case "placement": groupCol = adDemographicPerformance.placement; break;
    default: groupCol = adDemographicPerformance.ageRange;
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db.select({
    value: groupCol,
    impressions: sql<number>`COALESCE(SUM(${adDemographicPerformance.impressions}), 0)`,
    clicks: sql<number>`COALESCE(SUM(${adDemographicPerformance.clicks}), 0)`,
    conversions: sql<number>`COALESCE(SUM(${adDemographicPerformance.conversions}), 0)`,
    spend: sql<number>`COALESCE(SUM(${adDemographicPerformance.spend}), 0)`,
    revenue: sql<number>`COALESCE(SUM(${adDemographicPerformance.revenue}), 0)`,
  })
    .from(adDemographicPerformance)
    .where(whereClause)
    .groupBy(groupCol)
    .orderBy(sql`SUM(${adDemographicPerformance.spend}) DESC`);

  return rows.map(r => {
    const impressions = Number(r.impressions);
    const clicks = Number(r.clicks);
    const conversions = Number(r.conversions);
    const spend = Number(r.spend);
    const revenue = Number(r.revenue);
    return {
      dimension,
      value: String(r.value || "Ukjent"),
      impressions,
      clicks,
      conversions,
      spend,
      revenue,
      ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
      cpa: conversions > 0 ? Math.round(spend / conversions) : 0,
      roas: spend > 0 ? Math.round((revenue / spend) * 100) / 100 : 0,
    };
  });
}

export async function buildPerformanceMatrix(
  filters: { campaignId?: string; startDate?: Date; endDate?: Date }
): Promise<PerformanceMatrixCell[]> {
  const conditions = [];
  if (filters.campaignId) conditions.push(eq(adDemographicPerformance.campaignId, filters.campaignId));
  if (filters.startDate) conditions.push(gte(adDemographicPerformance.date, filters.startDate));
  if (filters.endDate) conditions.push(lte(adDemographicPerformance.date, filters.endDate));

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db.select({
    adId: adDemographicPerformance.adId,
    adName: adDemographicPerformance.adName,
    ageRange: adDemographicPerformance.ageRange,
    gender: adDemographicPerformance.gender,
    impressions: sql<number>`COALESCE(SUM(${adDemographicPerformance.impressions}), 0)`,
    clicks: sql<number>`COALESCE(SUM(${adDemographicPerformance.clicks}), 0)`,
    conversions: sql<number>`COALESCE(SUM(${adDemographicPerformance.conversions}), 0)`,
    spend: sql<number>`COALESCE(SUM(${adDemographicPerformance.spend}), 0)`,
    revenue: sql<number>`COALESCE(SUM(${adDemographicPerformance.revenue}), 0)`,
  })
    .from(adDemographicPerformance)
    .where(whereClause)
    .groupBy(adDemographicPerformance.adId, adDemographicPerformance.adName, adDemographicPerformance.ageRange, adDemographicPerformance.gender);

  return rows.map(r => {
    const impressions = Number(r.impressions);
    const clicks = Number(r.clicks);
    const conversions = Number(r.conversions);
    const spend = Number(r.spend);
    const revenue = Number(r.revenue);
    const audience = [r.gender, r.ageRange].filter(Boolean).join(" ") || "Alle";
    return {
      creative: r.adName || r.adId || "Ukjent",
      creativeId: r.adId || "",
      audience,
      impressions,
      clicks,
      conversions,
      spend,
      revenue,
      roas: spend > 0 ? Math.round((revenue / spend) * 100) / 100 : 0,
      cpa: conversions > 0 ? Math.round(spend / conversions) : 0,
      ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
    };
  });
}

export async function detectCreativeFatigue(days: number = 14): Promise<FatigueAlert[]> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const activeVariants = await db.select({
    id: adCreativeVariants.id,
    variantLabel: adCreativeVariants.variantLabel,
    headline: adCreativeVariants.headline,
    status: adCreativeVariants.status,
    spend: adCreativeVariants.spend,
    roas: adCreativeVariants.roas,
  }).from(adCreativeVariants)
    .where(and(
      eq(adCreativeVariants.status, "active"),
      sql`${adCreativeVariants.spend} > 200`
    ));

  const alerts: FatigueAlert[] = [];

  for (const variant of activeVariants) {
    const snapshots = await db.select()
      .from(adPerformanceSnapshots)
      .where(and(
        eq(adPerformanceSnapshots.variantId, variant.id),
        gte(adPerformanceSnapshots.date, startDate)
      ))
      .orderBy(adPerformanceSnapshots.date);

    if (snapshots.length < 3) continue;

    let peakRoas = 0;
    let peakDate = "";
    for (const s of snapshots) {
      const roas = parseFloat(s.roas || "0");
      if (roas > peakRoas) {
        peakRoas = roas;
        peakDate = s.date.toISOString().split("T")[0];
      }
    }

    const recentSnapshots = snapshots.slice(-3);
    const recentRoas = recentSnapshots.reduce((sum, s) => sum + parseFloat(s.roas || "0"), 0) / recentSnapshots.length;
    const decline = peakRoas > 0 ? ((peakRoas - recentRoas) / peakRoas) * 100 : 0;

    if (decline >= 20 && peakRoas > 0.5) {
      const peakDateObj = new Date(peakDate);
      const daysSincePeak = Math.floor((Date.now() - peakDateObj.getTime()) / (1000 * 60 * 60 * 24));

      let suggestedAction = "Pause varianten og test ny kreativ";
      if (decline >= 50) {
        suggestedAction = "Pause umiddelbart — kraftig ytelsesfall. Refresh kreativ med ny hook/vinkel.";
      } else if (decline >= 30) {
        suggestedAction = "Vurder å rotere til ny målgruppe eller oppdater kreativ tekst.";
      }

      alerts.push({
        variantId: variant.id,
        variantLabel: variant.variantLabel,
        headline: variant.headline || "Uten tittel",
        peakRoas,
        currentRoas: Math.round(recentRoas * 100) / 100,
        peakDate,
        daysSincePeak,
        roasDecline: Math.round(decline),
        suggestedAction,
      });
    }
  }

  return alerts.sort((a, b) => b.roasDecline - a.roasDecline);
}

export async function getLandingPageAttribution(
  filters: { campaignId?: string; startDate?: Date; endDate?: Date }
): Promise<LandingPageAttribution[]> {
  let clickData: { landingPageUrl: string | null; utmSource: string | null; clicks: number }[] = [];
  try {
    const conditions = [];
    if (filters.campaignId) conditions.push(eq(clickEvents.campaignId, filters.campaignId));
    if (filters.startDate) conditions.push(gte(clickEvents.createdAt, filters.startDate));
    if (filters.endDate) conditions.push(lte(clickEvents.createdAt, filters.endDate));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    clickData = await db.select({
      landingPageUrl: clickEvents.landingPageUrl,
      utmSource: clickEvents.utmSource,
      clicks: count(),
    })
      .from(clickEvents)
      .where(whereClause)
      .groupBy(clickEvents.landingPageUrl, clickEvents.utmSource)
      .orderBy(sql`COUNT(*) DESC`)
      .limit(50);
  } catch {}

  let landingPages: any[] = [];
  try {
    const lpConditions = filters.campaignId ? [eq(campaignLandingPages.campaignId, filters.campaignId)] : [];
    landingPages = await db.select().from(campaignLandingPages)
      .where(lpConditions.length > 0 ? and(...lpConditions) : undefined);
  } catch {}

  const lpMap = new Map(landingPages.map((lp: any) => [lp.url, lp]));

  let variants: any[] = [];
  try {
    const variantConditions = filters.campaignId ? [eq(adCreativeVariants.campaignId, filters.campaignId)] : [];
    variants = await db.select({
      id: adCreativeVariants.id,
      landingPageId: adCreativeVariants.landingPageId,
      utmSource: adCreativeVariants.utmSource,
      conversions: adCreativeVariants.conversions,
      revenue: adCreativeVariants.revenue,
      campaignId: adCreativeVariants.campaignId,
    }).from(adCreativeVariants)
      .where(variantConditions.length > 0 ? and(...variantConditions) : undefined);
  } catch {}

  const conversionsByLp = new Map<string, { conversions: number; revenue: number }>();
  for (const v of variants) {
    if (v.landingPageId) {
      const lp = lpMap.get(v.landingPageId) || landingPages.find((l: any) => l.id === v.landingPageId);
      if (lp) {
        const key = `${lp.url}__${v.utmSource || "direct"}`;
        const existing = conversionsByLp.get(key) || { conversions: 0, revenue: 0 };
        existing.conversions += v.conversions || 0;
        existing.revenue += v.revenue || 0;
        conversionsByLp.set(key, existing);
      }
    }
  }

  return clickData.map(row => {
    const url = row.landingPageUrl || "/";
    const source = row.utmSource || "direct";
    const lp = lpMap.get(url);
    const key = `${url}__${source}`;
    const convData = conversionsByLp.get(key) || { conversions: 0, revenue: 0 };
    const clicks = Number(row.clicks);
    return {
      landingPageId: lp?.id || "",
      url,
      label: lp?.label || null,
      trafficSource: source,
      clicks,
      conversions: convData.conversions,
      conversionRate: clicks > 0 ? Math.round((convData.conversions / clicks) * 10000) / 100 : 0,
      revenue: convData.revenue,
    };
  });
}

export async function generateTargetingSuggestions(campaignId?: string): Promise<TargetingSuggestion[]> {
  const demoConditions = [];
  if (campaignId) demoConditions.push(eq(adDemographicPerformance.campaignId, campaignId));

  const demoData = await db.select({
    adId: adDemographicPerformance.adId,
    adName: adDemographicPerformance.adName,
    ageRange: adDemographicPerformance.ageRange,
    gender: adDemographicPerformance.gender,
    placement: adDemographicPerformance.placement,
    totalSpend: sql<number>`SUM(${adDemographicPerformance.spend})`,
    totalRevenue: sql<number>`SUM(${adDemographicPerformance.revenue})`,
    totalImpressions: sql<number>`SUM(${adDemographicPerformance.impressions})`,
    totalClicks: sql<number>`SUM(${adDemographicPerformance.clicks})`,
    totalConversions: sql<number>`SUM(${adDemographicPerformance.conversions})`,
  })
    .from(adDemographicPerformance)
    .where(demoConditions.length > 0 ? and(...demoConditions) : undefined)
    .groupBy(
      adDemographicPerformance.adId,
      adDemographicPerformance.adName,
      adDemographicPerformance.ageRange,
      adDemographicPerformance.gender,
      adDemographicPerformance.placement,
    )
    .having(sql`SUM(${adDemographicPerformance.spend}) > 100`);

  const suggestions: TargetingSuggestion[] = [];
  const adMap = new Map<string, typeof demoData>();

  for (const row of demoData) {
    const adId = row.adId || "unknown";
    if (!adMap.has(adId)) adMap.set(adId, []);
    adMap.get(adId)!.push(row);
  }

  for (const [adId, rows] of adMap) {
    const adName = rows[0]?.adName || adId;
    const bestRow = rows.sort((a, b) => {
      const roasA = Number(a.totalSpend) > 0 ? Number(a.totalRevenue) / Number(a.totalSpend) : 0;
      const roasB = Number(b.totalSpend) > 0 ? Number(b.totalRevenue) / Number(b.totalSpend) : 0;
      return roasB - roasA;
    })[0];

    if (!bestRow) continue;
    const roas = Number(bestRow.totalSpend) > 0 ? (Number(bestRow.totalRevenue) / Number(bestRow.totalSpend)).toFixed(1) : "0";
    const ctr = Number(bestRow.totalImpressions) > 0
      ? ((Number(bestRow.totalClicks) / Number(bestRow.totalImpressions)) * 100).toFixed(1)
      : "0";

    const audienceParts = [bestRow.gender, bestRow.ageRange].filter(Boolean);
    const placementPart = bestRow.placement ? ` fra ${bestRow.placement}` : "";

    if (audienceParts.length > 0 || placementPart) {
      suggestions.push({
        creative: adName,
        creativeId: adId,
        suggestion: `Optimal målgruppe: ${audienceParts.join(" ") || "Alle"}${placementPart}`,
        rationale: `${roas}x ROAS, ${ctr}% CTR med ${Number(bestRow.totalConversions)} konverteringer`,
        confidence: Math.min(0.95, Number(bestRow.totalConversions) / 20),
      });
    }
  }

  try {
    const playbooks = await db.select().from(learningLoopPlaybooks).limit(5);
    for (const pb of playbooks) {
      const hooks = (pb.winningHooks as string[]) || [];
      if (hooks.length > 0 && pb.bestAudience) {
        suggestions.push({
          creative: `${pb.productName} — ${hooks[0]}`,
          creativeId: pb.id,
          suggestion: `Playbook anbefaler: ${pb.bestAudience}`,
          rationale: `Basert på ${pb.totalAnalysisRuns || 0} analyser, snitt ROAS ${pb.avgWinningRoas?.toFixed(1) || "–"}x`,
          confidence: Math.min(0.9, (pb.totalAnalysisRuns || 0) / 10),
        });
      }
    }
  } catch {}

  return suggestions.sort((a, b) => b.confidence - a.confidence);
}

export async function generateWeeklyCampaignReport(): Promise<typeof campaignReports.$inferSelect | null> {
  const now = new Date();
  const periodEnd = new Date(now);
  const periodStart = new Date(now);
  periodStart.setDate(periodStart.getDate() - 7);

  const variants = await db.select({
    id: adCreativeVariants.id,
    variantLabel: adCreativeVariants.variantLabel,
    headline: adCreativeVariants.headline,
    status: adCreativeVariants.status,
    spend: adCreativeVariants.spend,
    revenue: adCreativeVariants.revenue,
    conversions: adCreativeVariants.conversions,
    impressions: adCreativeVariants.impressions,
    roas: adCreativeVariants.roas,
    cpa: adCreativeVariants.cpa,
    campaignId: adCreativeVariants.campaignId,
    landingPageId: adCreativeVariants.landingPageId,
    utmSource: adCreativeVariants.utmSource,
  }).from(adCreativeVariants)
    .where(eq(adCreativeVariants.status, "active"));

  if (variants.length === 0) return null;

  const snapshots = await db.select().from(adPerformanceSnapshots)
    .where(gte(adPerformanceSnapshots.date, periodStart));

  const variantSnapMap = new Map<string, typeof snapshots>();
  for (const s of snapshots) {
    if (!variantSnapMap.has(s.variantId)) variantSnapMap.set(s.variantId, []);
    variantSnapMap.get(s.variantId)!.push(s);
  }

  const variantMetrics = variants.map(v => {
    const roas = parseFloat(v.roas || "0");
    return {
      id: v.id,
      label: v.variantLabel,
      roas,
      cpa: v.cpa || 0,
      impressions: v.impressions || 0,
      headline: v.headline || "",
    };
  });

  const sorted = [...variantMetrics].sort((a, b) => b.roas - a.roas);
  const topVariants = sorted.slice(0, 5).map(v => ({
    id: v.id, label: v.label, roas: v.roas, cpa: v.cpa, impressions: v.impressions,
  }));
  const bottomVariants = sorted.filter(v => v.impressions > 500).slice(-5).map(v => ({
    id: v.id, label: v.label, roas: v.roas, cpa: v.cpa, impressions: v.impressions,
  }));

  const demoInsights = await fetchDemographicBreakdown({
    startDate: periodStart,
    endDate: periodEnd,
    dimension: "age",
  });
  const demographicInsights = demoInsights.slice(0, 10).map(d => ({
    dimension: d.dimension, value: d.value, roas: d.roas, ctr: d.ctr, impressions: d.impressions,
  }));

  const lpAttribution = await getLandingPageAttribution({ startDate: periodStart, endDate: periodEnd });
  const landingPagePerformance = lpAttribution.slice(0, 10).map(lp => ({
    url: lp.url, visits: lp.clicks, conversions: lp.conversions, convRate: lp.conversionRate,
  }));

  const fatigueAlerts = (await detectCreativeFatigue(14)).slice(0, 10).map(f => ({
    variantId: f.variantId, label: f.variantLabel, peakRoas: f.peakRoas,
    currentRoas: f.currentRoas, daysSincePeak: f.daysSincePeak,
  }));

  const targetingSuggestions = (await generateTargetingSuggestions()).slice(0, 5).map(t => ({
    creative: t.creative, suggestion: t.suggestion, rationale: t.rationale,
  }));

  const totalSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);
  const totalRevenue = variants.reduce((s, v) => s + (v.revenue || 0), 0);
  const totalConversions = variants.reduce((s, v) => s + (v.conversions || 0), 0);
  const avgRoas = totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(2) : "0";

  const recommendations: string[] = [];

  if (topVariants.length > 0) {
    recommendations.push(`Skaler variant "${topVariants[0].label}" — best ROAS (${topVariants[0].roas}x)`);
  }
  if (bottomVariants.length > 0 && bottomVariants[0].roas < 1) {
    recommendations.push(`Vurder å pause variant "${bottomVariants[0].label}" — ROAS under 1.0x`);
  }
  if (fatigueAlerts.length > 0) {
    recommendations.push(`${fatigueAlerts.length} variant(er) viser creative fatigue — refresh kreativ`);
  }
  if (demographicInsights.length > 0) {
    const bestDemo = demographicInsights.sort((a, b) => b.roas - a.roas)[0];
    recommendations.push(`Sterkest demografisk segment: ${bestDemo.value} (${bestDemo.roas}x ROAS)`);
  }
  if (targetingSuggestions.length > 0) {
    recommendations.push(targetingSuggestions[0].suggestion);
  }

  const summary = `Ukentlig rapport ${periodStart.toISOString().split("T")[0]} — ${periodEnd.toISOString().split("T")[0]}. ${variants.length} aktive varianter. Totalt forbruk: ${totalSpend} kr, inntekt: ${totalRevenue} kr, ROAS: ${avgRoas}x, ${totalConversions} konverteringer. ${fatigueAlerts.length} fatigue-varsler.`;

  let aiContent: string | null = null;
  try {
    const { generateCampaignReportAI } = await import("./performance-analytics-ai");
    aiContent = await generateCampaignReportAI({
      summary,
      topVariants,
      bottomVariants,
      demographicInsights,
      fatigueAlerts,
      targetingSuggestions,
      totalSpend,
      totalRevenue,
      totalConversions,
    });
  } catch (err) {
    console.warn("[PerformanceAnalytics] AI report generation failed:", err);
  }

  const [report] = await db.insert(campaignReports).values({
    reportType: "weekly",
    periodStart,
    periodEnd,
    summary,
    topVariants,
    bottomVariants,
    demographicInsights,
    landingPagePerformance,
    fatigueAlerts,
    recommendations,
    targetingSuggestions,
    aiGeneratedContent: aiContent,
  }).returning();

  return report;
}

export async function getCampaignReports(
  filters: { reportType?: string; campaignId?: string; partnerId?: string; limit?: number }
) {
  const conditions = [];
  if (filters.reportType) conditions.push(eq(campaignReports.reportType, filters.reportType));
  if (filters.campaignId) conditions.push(eq(campaignReports.campaignId, filters.campaignId));
  if (filters.partnerId) conditions.push(eq(campaignReports.partnerId, filters.partnerId));

  return db.select().from(campaignReports)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(campaignReports.createdAt))
    .limit(filters.limit || 20);
}

export async function getPartnerDemographicData(
  utmSources: string[],
  filters: { startDate?: Date; endDate?: Date; dimension?: string }
): Promise<DemographicBreakdown[]> {
  if (utmSources.length === 0) return [];

  const conditions = [];
  if (filters.startDate) conditions.push(gte(adDemographicPerformance.date, filters.startDate));
  if (filters.endDate) conditions.push(lte(adDemographicPerformance.date, filters.endDate));

  const dimension = filters.dimension || "age";
  let groupCol: any;
  switch (dimension) {
    case "age": groupCol = adDemographicPerformance.ageRange; break;
    case "gender": groupCol = adDemographicPerformance.gender; break;
    case "region": groupCol = adDemographicPerformance.region; break;
    case "device": groupCol = adDemographicPerformance.device; break;
    case "placement": groupCol = adDemographicPerformance.placement; break;
    default: groupCol = adDemographicPerformance.ageRange;
  }

  const campaignIds = await db.select({ id: adCampaigns.id }).from(adCampaigns)
    .where(inArray(adCampaigns.utmSource, utmSources));

  if (campaignIds.length === 0) return [];

  const ids = campaignIds.map(c => c.id);
  conditions.push(inArray(adDemographicPerformance.campaignId, ids));

  const rows = await db.select({
    value: groupCol,
    impressions: sql<number>`COALESCE(SUM(${adDemographicPerformance.impressions}), 0)`,
    clicks: sql<number>`COALESCE(SUM(${adDemographicPerformance.clicks}), 0)`,
    conversions: sql<number>`COALESCE(SUM(${adDemographicPerformance.conversions}), 0)`,
    spend: sql<number>`COALESCE(SUM(${adDemographicPerformance.spend}), 0)`,
    revenue: sql<number>`COALESCE(SUM(${adDemographicPerformance.revenue}), 0)`,
  })
    .from(adDemographicPerformance)
    .where(and(...conditions))
    .groupBy(groupCol)
    .orderBy(sql`SUM(${adDemographicPerformance.spend}) DESC`);

  return rows.map(r => {
    const impressions = Number(r.impressions);
    const clicks = Number(r.clicks);
    const conversions = Number(r.conversions);
    const spend = Number(r.spend);
    const revenue = Number(r.revenue);
    return {
      dimension,
      value: String(r.value || "Ukjent"),
      impressions, clicks, conversions, spend, revenue,
      ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
      cpa: conversions > 0 ? Math.round(spend / conversions) : 0,
      roas: spend > 0 ? Math.round((revenue / spend) * 100) / 100 : 0,
    };
  });
}

export async function syncGoogleDemographicData(startDate: Date, endDate: Date): Promise<number> {
  try {
    const { fetchGoogleDemographicBreakdown } = await import("../google-ads");
    const data = await fetchGoogleDemographicBreakdown(undefined, {
      startDate: startDate.toISOString().split("T")[0],
      endDate: endDate.toISOString().split("T")[0],
    });

    let synced = 0;
    for (const row of data) {
      await db.insert(adDemographicPerformance).values({
        platform: "google",
        campaignId: row.campaignId,
        campaignName: row.campaignName,
        adId: row.adId || row.campaignId,
        adName: row.adName || row.campaignName,
        date: new Date(row.date),
        ageRange: row.ageRange || "all",
        gender: row.gender || "all",
        region: row.region || "all",
        device: row.device || "all",
        placement: "all",
        impressions: row.impressions,
        clicks: row.clicks,
        conversions: row.conversions,
        spend: row.spend,
        revenue: row.revenue || 0,
        ctr: row.ctr || "0",
        cpa: row.conversions > 0 ? Math.round(row.spend / row.conversions) : 0,
        roas: row.spend > 0 ? (row.revenue / row.spend).toFixed(2) : "0",
      }).onConflictDoUpdate({
        target: [
          adDemographicPerformance.platform,
          adDemographicPerformance.adId,
          adDemographicPerformance.date,
          adDemographicPerformance.ageRange,
          adDemographicPerformance.gender,
          adDemographicPerformance.region,
          adDemographicPerformance.device,
          adDemographicPerformance.placement,
        ],
        set: {
          impressions: sql`EXCLUDED.impressions`,
          clicks: sql`EXCLUDED.clicks`,
          conversions: sql`EXCLUDED.conversions`,
          spend: sql`EXCLUDED.spend`,
          revenue: sql`EXCLUDED.revenue`,
          ctr: sql`EXCLUDED.ctr`,
          cpa: sql`EXCLUDED.cpa`,
          roas: sql`EXCLUDED.roas`,
          syncedAt: new Date(),
        },
      });
      synced++;
    }
    return synced;
  } catch (err) {
    console.error("[PerformanceAnalytics] Google demographic sync error:", err);
    return 0;
  }
}

export async function syncMetaDemographicData(accountId: string, accessToken: string, startDate: Date, endDate: Date): Promise<number> {
  try {
    const { fetchMetaDemographicBreakdown } = await import("../meta-ads");
    const data = await fetchMetaDemographicBreakdown(accountId, accessToken, {
      startDate: startDate.toISOString().split("T")[0],
      endDate: endDate.toISOString().split("T")[0],
    });

    let synced = 0;
    for (const row of data) {
      await db.insert(adDemographicPerformance).values({
        platform: "meta",
        campaignId: row.campaignId,
        campaignName: row.campaignName,
        adId: row.adId || row.campaignId,
        adName: row.adName || row.campaignName,
        date: new Date(row.date),
        ageRange: row.ageRange || "all",
        gender: row.gender || "all",
        region: row.region || "all",
        device: "all",
        placement: row.placement || "all",
        impressions: row.impressions,
        clicks: row.clicks,
        conversions: row.conversions,
        spend: row.spend,
        revenue: row.revenue || 0,
        ctr: row.ctr || "0",
        cpa: row.conversions > 0 ? Math.round(row.spend / row.conversions) : 0,
        roas: row.spend > 0 ? (row.revenue / row.spend).toFixed(2) : "0",
      }).onConflictDoUpdate({
        target: [
          adDemographicPerformance.platform,
          adDemographicPerformance.adId,
          adDemographicPerformance.date,
          adDemographicPerformance.ageRange,
          adDemographicPerformance.gender,
          adDemographicPerformance.region,
          adDemographicPerformance.device,
          adDemographicPerformance.placement,
        ],
        set: {
          impressions: sql`EXCLUDED.impressions`,
          clicks: sql`EXCLUDED.clicks`,
          conversions: sql`EXCLUDED.conversions`,
          spend: sql`EXCLUDED.spend`,
          revenue: sql`EXCLUDED.revenue`,
          ctr: sql`EXCLUDED.ctr`,
          cpa: sql`EXCLUDED.cpa`,
          roas: sql`EXCLUDED.roas`,
          syncedAt: new Date(),
        },
      });
      synced++;
    }
    return synced;
  } catch (err) {
    console.error("[PerformanceAnalytics] Meta demographic sync error:", err);
    return 0;
  }
}
