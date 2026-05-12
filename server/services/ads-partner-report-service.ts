import { db } from "../db";
import {
  sessions, pageViews, conversions, orders, funnelEvents, touchpoints,
  impressionEvents, adCampaigns, adCreativeVariants, adCreatives,
} from "@shared/schema";
import { and, gte, sql, count, inArray, eq, desc } from "drizzle-orm";

const EXCLUDED_ORDER_STATUSES = [
  "cancelled", "refunded", "fraud_held", "failed", "woo_failed", "woo_failed_permanent",
];

// Drizzle's sql-template binder serialiserer JS-arrays som én skalær-param,
// så `= ANY(${arr})` gir `malformed array literal` fra pg-driveren. Vi
// bygger derfor en eksplisitt IN-liste via `sql.join` (samme mønster som
// `server/services/search-personalization.ts`).
function sqlInList(values: readonly string[]) {
  return sql.join(values.map((v) => sql`${v}`), sql`, `);
}

export interface ReportFilters {
  partnerId?: string;
  campaignIds?: string[];
  adSetId?: string;
  variantId?: string;
  landingPageUrl?: string;
  startDate: Date;
  endDate: Date;
}

function buildSessionConditions(filters: ReportFilters) {
  const conditions: any[] = [
    gte(sessions.firstSeen, filters.startDate),
    sql`${sessions.firstSeen} <= ${filters.endDate}`,
  ];
  if (filters.campaignIds?.length) {
    const campaignIdList = sqlInList(filters.campaignIds);
    conditions.push(sql`(${sessions.utmCampaign} IN (
      SELECT name FROM ad_campaigns WHERE id IN (${campaignIdList})
    ) OR ${sessions.utmContent} IN (
      SELECT utm_content FROM ad_creative_variants WHERE campaign_id IN (${campaignIdList})
    ))`);
  }
  if (filters.adSetId) {
    conditions.push(sql`${sessions.utmContent} IN (
      SELECT utm_content FROM ad_creative_variants WHERE creative_id = ${filters.adSetId}
    )`);
  }
  if (filters.variantId) {
    conditions.push(sql`${sessions.utmContent} IN (
      SELECT utm_content FROM ad_creative_variants WHERE id = ${filters.variantId}
    )`);
  }
  if (filters.landingPageUrl) {
    conditions.push(eq(sessions.landingPage, filters.landingPageUrl));
  }
  return conditions;
}

function sessionIdSubquery(filters: ReportFilters) {
  const conds = buildSessionConditions(filters);
  return sql`${sessions.id} IN (SELECT id FROM sessions WHERE ${and(...conds)})`;
}

export async function getOverviewKPIs(filters: ReportFilters) {
  const sessConds = buildSessionConditions(filters);
  const sessIdSq = sessionIdSubquery(filters);

  const pvConds = [
    gte(pageViews.createdAt, filters.startDate),
    sql`${pageViews.createdAt} <= ${filters.endDate}`,
    sessIdSq,
  ];

  const orderConds = [
    gte(orders.createdAt, filters.startDate),
    sql`${orders.createdAt} <= ${filters.endDate}`,
    sql`${orders.status} NOT IN (${sql.join(EXCLUDED_ORDER_STATUSES.map(s => sql`${s}`), sql`, `)})`,
  ];
  if (filters.campaignIds?.length) {
    const campaignIdList = sqlInList(filters.campaignIds);
    orderConds.push(sql`(${orders.utmContent} IN (
      SELECT utm_content FROM ad_creative_variants WHERE campaign_id IN (${campaignIdList})
    ) OR ${orders.utmCampaign} IN (
      SELECT name FROM ad_campaigns WHERE id IN (${campaignIdList})
    ))`);
  }
  if (filters.variantId) {
    orderConds.push(sql`${orders.utmContent} IN (
      SELECT utm_content FROM ad_creative_variants WHERE id = ${filters.variantId}
    )`);
  }

  const convConds = [
    gte(conversions.createdAt, filters.startDate),
    sql`${conversions.createdAt} <= ${filters.endDate}`,
  ];
  if (filters.campaignIds?.length) {
    const campaignIdList = sqlInList(filters.campaignIds);
    convConds.push(sql`(${conversions.utmCampaign} IN (
      SELECT name FROM ad_campaigns WHERE id IN (${campaignIdList})
    ) OR ${conversions.sessionId} IN (
      SELECT id FROM sessions WHERE ${and(...sessConds)}
    ))`);
  }
  if (filters.variantId) {
    convConds.push(sql`${conversions.sessionId} IN (
      SELECT id FROM sessions WHERE ${and(...sessConds)}
    )`);
  }

  const [sessionData, pvData, convData, revenueData, avgDuration, sessionPageCounts] = await Promise.all([
    db.select({
      total: count(),
      unique: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
    }).from(sessions).where(and(...sessConds)),

    db.select({ count: count() }).from(pageViews).where(and(...pvConds)),

    db.select({ count: count() }).from(conversions).where(and(...convConds)),

    db.select({
      total: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      totalSpend: sql<number>`0`,
    }).from(orders).where(and(...orderConds)),

    db.select({
      avg: sql<number>`COALESCE(AVG(NULLIF(${pageViews.duration}, 0)), 0)`,
    }).from(pageViews).where(and(...pvConds)),

    db.select({
      sessionId: pageViews.sessionId,
      pageCount: count(),
    }).from(pageViews).where(and(...pvConds)).groupBy(pageViews.sessionId),
  ]);

  const totalSessions = Number(sessionData[0]?.total ?? 0);
  const uniqueVisitors = Number(sessionData[0]?.unique ?? 0);
  const totalPvs = Number(pvData[0]?.count ?? 0);
  const totalConvs = Number(convData[0]?.count ?? 0);
  const totalRevenue = Number(revenueData[0]?.total ?? 0);
  const avgTime = Math.round(Number(avgDuration[0]?.avg ?? 0));

  const pagesPerSession = totalSessions > 0
    ? Math.round((totalPvs / totalSessions) * 10) / 10
    : 0;

  const bounceSessions = sessionPageCounts.filter(s => Number(s.pageCount) === 1).length;
  const bounceRate = totalSessions > 0
    ? Math.round((bounceSessions / totalSessions) * 10000) / 100
    : 0;

  const conversionRate = uniqueVisitors > 0
    ? Math.round((totalConvs / uniqueVisitors) * 10000) / 100
    : 0;

  let totalCost = 0;
  if (filters.campaignIds?.length) {
    const costData = await db.select({
      cost: sql<number>`COALESCE(SUM(total_spend), 0)`,
    }).from(adCampaigns).where(inArray(adCampaigns.id, filters.campaignIds));
    totalCost = Number(costData[0]?.cost ?? 0);
  }

  const roas = totalCost > 0 ? Math.round((totalRevenue / totalCost) * 100) / 100 : null;

  return {
    visitors: totalSessions,
    uniqueVisitors,
    pageViews: totalPvs,
    conversions: totalConvs,
    conversionRate,
    revenue: totalRevenue,
    cost: totalCost,
    roas,
    pagesPerSession,
    avgTimeOnPage: avgTime,
    bounceRate,
  };
}

export async function getImpressionsAndCTR(filters: ReportFilters) {
  const impConds: any[] = [
    gte(impressionEvents.createdAt, filters.startDate),
    sql`${impressionEvents.createdAt} <= ${filters.endDate}`,
  ];
  if (filters.campaignIds?.length) {
    impConds.push(inArray(impressionEvents.campaignId, filters.campaignIds));
  }
  if (filters.adSetId) {
    impConds.push(sql`${impressionEvents.variantId} IN (
      SELECT id FROM ad_creative_variants WHERE creative_id = ${filters.adSetId}
    )`);
  }
  if (filters.variantId) {
    impConds.push(eq(impressionEvents.variantId, filters.variantId));
  }

  const [impData] = await db.select({
    totalImpressions: count(),
  }).from(impressionEvents).where(and(...impConds));

  const sessConds = buildSessionConditions(filters);
  const [clickData] = await db.select({
    totalClicks: count(),
  }).from(sessions).where(and(...sessConds));

  const impressions = Number(impData?.totalImpressions ?? 0);
  const clicks = Number(clickData?.totalClicks ?? 0);
  const ctr = impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0;

  return { impressions, clicks, ctr };
}

export async function getVariantBreakdown(filters: ReportFilters) {
  const variantConds: any[] = [];
  if (filters.campaignIds?.length) {
    variantConds.push(inArray(adCreativeVariants.campaignId, filters.campaignIds));
  }
  if (filters.adSetId) {
    variantConds.push(eq(adCreativeVariants.creativeId, filters.adSetId));
  }
  if (filters.variantId) {
    variantConds.push(eq(adCreativeVariants.id, filters.variantId));
  }

  const variants = await db.select().from(adCreativeVariants)
    .where(variantConds.length ? and(...variantConds) : undefined)
    .orderBy(adCreativeVariants.campaignId, adCreativeVariants.variantLabel);

  if (variants.length === 0) return [];

  const results = [];
  for (const variant of variants) {
    const utmContent = variant.utmContent;

    const [sessData] = await db.select({
      total: count(),
      unique: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
    }).from(sessions).where(and(
      gte(sessions.firstSeen, filters.startDate),
      sql`${sessions.firstSeen} <= ${filters.endDate}`,
      eq(sessions.utmContent, utmContent),
    ));

    const [convData] = await db.select({
      count: count(),
    }).from(conversions).where(and(
      gte(conversions.createdAt, filters.startDate),
      sql`${conversions.createdAt} <= ${filters.endDate}`,
      sql`${conversions.sessionId} IN (
        SELECT id FROM sessions WHERE utm_content = ${utmContent}
        AND first_seen >= ${filters.startDate} AND first_seen <= ${filters.endDate}
      )`,
    ));

    const [revData] = await db.select({
      revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
    }).from(orders).where(and(
      gte(orders.createdAt, filters.startDate),
      sql`${orders.createdAt} <= ${filters.endDate}`,
      eq(orders.utmContent, utmContent),
      sql`${orders.status} NOT IN (${sql.join(EXCLUDED_ORDER_STATUSES.map(s => sql`${s}`), sql`, `)})`,
    ));

    const [impData] = await db.select({
      count: count(),
    }).from(impressionEvents).where(and(
      gte(impressionEvents.createdAt, filters.startDate),
      sql`${impressionEvents.createdAt} <= ${filters.endDate}`,
      eq(impressionEvents.variantId, variant.id),
    ));

    const totalSess = Number(sessData?.total ?? 0);
    const uniqueVis = Number(sessData?.unique ?? 0);
    const convs = Number(convData?.count ?? 0);
    const revenue = Number(revData?.revenue ?? 0);
    const imps = Number(impData?.count ?? 0);

    const conversionRate = uniqueVis > 0 ? Math.round((convs / uniqueVis) * 10000) / 100 : 0;
    const ctr = imps > 0 ? Math.round((totalSess / imps) * 10000) / 100 : 0;
    const cost = Number(variant.spend ?? 0);
    const roas = cost > 0 ? Math.round((revenue / cost) * 100) / 100 : null;
    const cpa = convs > 0 && cost > 0 ? Math.round(cost / convs) : null;

    results.push({
      variantId: variant.id,
      variantLabel: variant.variantLabel,
      campaignId: variant.campaignId,
      utmContent: variant.utmContent,
      headline: variant.headline,
      primaryText: variant.primaryText,
      imageUrl: variant.imageUrl,
      status: variant.status,
      sessions: totalSess,
      uniqueVisitors: uniqueVis,
      conversions: convs,
      conversionRate,
      revenue,
      impressions: imps,
      ctr,
      cost,
      roas,
      cpa,
    });
  }

  return results.sort((a, b) => b.conversions - a.conversions);
}

export async function getAdSetBreakdown(filters: ReportFilters) {
  const creativeConds: any[] = [];
  if (filters.campaignIds?.length) {
    creativeConds.push(inArray(adCreatives.campaignId, filters.campaignIds));
  }
  if (filters.adSetId) {
    creativeConds.push(eq(adCreatives.id, filters.adSetId));
  }

  const creatives = await db.select().from(adCreatives)
    .where(creativeConds.length ? and(...creativeConds) : undefined);

  if (creatives.length === 0) return [];

  const adSetMap = new Map<string, {
    creativeId: string;
    name: string;
    campaignId: string;
    landingPageUrl: string | null;
    sessions: number;
    uniqueVisitors: number;
    conversions: number;
    revenue: number;
    impressions: number;
    cost: number;
  }>();

  for (const creative of creatives) {
    const variantsForCreative = await db.select().from(adCreativeVariants)
      .where(eq(adCreativeVariants.creativeId, creative.id));

    if (variantsForCreative.length === 0) continue;

    const utmContents = variantsForCreative.map(v => v.utmContent);

    const [sessData] = await db.select({
      total: count(),
      unique: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
    }).from(sessions).where(and(
      gte(sessions.firstSeen, filters.startDate),
      sql`${sessions.firstSeen} <= ${filters.endDate}`,
      inArray(sessions.utmContent, utmContents),
    ));

    const [convData] = await db.select({
      count: count(),
    }).from(conversions).where(and(
      gte(conversions.createdAt, filters.startDate),
      sql`${conversions.createdAt} <= ${filters.endDate}`,
      sql`${conversions.sessionId} IN (
        SELECT id FROM sessions WHERE utm_content IN (${sqlInList(utmContents)})
        AND first_seen >= ${filters.startDate} AND first_seen <= ${filters.endDate}
      )`,
    ));

    const [revData] = await db.select({
      revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
    }).from(orders).where(and(
      gte(orders.createdAt, filters.startDate),
      sql`${orders.createdAt} <= ${filters.endDate}`,
      inArray(orders.utmContent, utmContents),
      sql`${orders.status} NOT IN (${sql.join(EXCLUDED_ORDER_STATUSES.map(s => sql`${s}`), sql`, `)})`,
    ));

    const variantIds = variantsForCreative.map(v => v.id);
    const [impData] = await db.select({
      count: count(),
    }).from(impressionEvents).where(and(
      gte(impressionEvents.createdAt, filters.startDate),
      sql`${impressionEvents.createdAt} <= ${filters.endDate}`,
      inArray(impressionEvents.variantId, variantIds),
    ));

    const totalCost = variantsForCreative.reduce((sum, v) => sum + Number(v.spend ?? 0), 0);

    adSetMap.set(creative.id, {
      creativeId: creative.id,
      name: creative.name,
      campaignId: creative.campaignId,
      landingPageUrl: creative.landingPageUrl,
      sessions: Number(sessData?.total ?? 0),
      uniqueVisitors: Number(sessData?.unique ?? 0),
      conversions: Number(convData?.count ?? 0),
      revenue: Number(revData?.revenue ?? 0),
      impressions: Number(impData?.count ?? 0),
      cost: totalCost,
    });
  }

  return Array.from(adSetMap.values()).map(a => {
    const conversionRate = a.uniqueVisitors > 0 ? Math.round((a.conversions / a.uniqueVisitors) * 10000) / 100 : 0;
    const ctr = a.impressions > 0 ? Math.round((a.sessions / a.impressions) * 10000) / 100 : 0;
    const roas = a.cost > 0 ? Math.round((a.revenue / a.cost) * 100) / 100 : null;
    return { ...a, conversionRate, ctr, roas };
  }).sort((a, b) => b.conversions - a.conversions);
}

export async function getBannerSizeBreakdown(filters: ReportFilters) {
  const variantConds: any[] = [];
  if (filters.campaignIds?.length) {
    variantConds.push(inArray(adCreativeVariants.campaignId, filters.campaignIds));
  }
  if (filters.adSetId) {
    variantConds.push(eq(adCreativeVariants.creativeId, filters.adSetId));
  }
  if (filters.variantId) {
    variantConds.push(eq(adCreativeVariants.id, filters.variantId));
  }

  const variants = await db.select().from(adCreativeVariants)
    .where(variantConds.length ? and(...variantConds) : undefined);

  const displayVariants = [];
  for (const variant of variants) {
    const utmMedium = variant.utmMedium || "unknown";
    if (utmMedium !== "display" && utmMedium !== "banner") continue;
    displayVariants.push(variant);
  }

  if (displayVariants.length === 0) return [];

  const sizeMap = new Map<string, {
    size: string;
    variantCount: number;
    variantIds: string[];
    utmContents: string[];
  }>();

  for (const variant of displayVariants) {
    const size = variant.utmContent || "unknown";
    if (!sizeMap.has(size)) {
      sizeMap.set(size, { size, variantCount: 0, variantIds: [], utmContents: [] });
    }
    const entry = sizeMap.get(size)!;
    entry.variantCount++;
    entry.variantIds.push(variant.id);
    entry.utmContents.push(variant.utmContent);
  }

  const results = [];
  for (const [, group] of sizeMap) {
    const [impData] = await db.select({ count: count() }).from(impressionEvents)
      .where(and(
        gte(impressionEvents.createdAt, filters.startDate),
        sql`${impressionEvents.createdAt} <= ${filters.endDate}`,
        inArray(impressionEvents.variantId, group.variantIds),
      ));

    const [sessData] = await db.select({
      total: count(),
    }).from(sessions).where(and(
      gte(sessions.firstSeen, filters.startDate),
      sql`${sessions.firstSeen} <= ${filters.endDate}`,
      inArray(sessions.utmContent, group.utmContents),
    ));

    const [convData] = await db.select({ count: count() }).from(conversions)
      .where(and(
        gte(conversions.createdAt, filters.startDate),
        sql`${conversions.createdAt} <= ${filters.endDate}`,
        sql`${conversions.sessionId} IN (
          SELECT id FROM sessions WHERE utm_content IN (${sqlInList(group.utmContents)})
          AND first_seen >= ${filters.startDate} AND first_seen <= ${filters.endDate}
        )`,
      ));

    const [revData] = await db.select({
      revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
    }).from(orders).where(and(
      gte(orders.createdAt, filters.startDate),
      sql`${orders.createdAt} <= ${filters.endDate}`,
      inArray(orders.utmContent, group.utmContents),
      sql`${orders.status} NOT IN (${sql.join(EXCLUDED_ORDER_STATUSES.map(s => sql`${s}`), sql`, `)})`,
    ));

    const impressions = Number(impData?.count ?? 0);
    const clicks = Number(sessData?.total ?? 0);
    const convs = Number(convData?.count ?? 0);
    const revenue = Number(revData?.revenue ?? 0);

    results.push({
      size: group.size,
      variantCount: group.variantCount,
      impressions,
      clicks,
      conversions: convs,
      revenue,
      ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
      conversionRate: clicks > 0 ? Math.round((convs / clicks) * 10000) / 100 : 0,
      roas: null as number | null,
    });
  }

  return results;
}

export async function getPlacementBreakdown(filters: ReportFilters) {
  const variantConds: any[] = [];
  if (filters.campaignIds?.length) {
    variantConds.push(inArray(adCreativeVariants.campaignId, filters.campaignIds));
  }
  if (filters.adSetId) {
    variantConds.push(eq(adCreativeVariants.creativeId, filters.adSetId));
  }
  if (filters.variantId) {
    variantConds.push(eq(adCreativeVariants.id, filters.variantId));
  }

  const variants = await db.select().from(adCreativeVariants)
    .where(variantConds.length ? and(...variantConds) : undefined);

  if (variants.length === 0) return [];

  const placementMap = new Map<string, {
    placement: string;
    variantCount: number;
    variantIds: string[];
    utmContents: string[];
  }>();

  for (const variant of variants) {
    const placement = variant.utmMedium || "unknown";
    if (!placementMap.has(placement)) {
      placementMap.set(placement, { placement, variantCount: 0, variantIds: [], utmContents: [] });
    }
    const entry = placementMap.get(placement)!;
    entry.variantCount++;
    entry.variantIds.push(variant.id);
    entry.utmContents.push(variant.utmContent);
  }

  const results = [];
  for (const [, group] of placementMap) {
    const [impData] = await db.select({ count: count() }).from(impressionEvents)
      .where(and(
        gte(impressionEvents.createdAt, filters.startDate),
        sql`${impressionEvents.createdAt} <= ${filters.endDate}`,
        inArray(impressionEvents.variantId, group.variantIds),
      ));

    const [sessData] = await db.select({
      total: count(),
    }).from(sessions).where(and(
      gte(sessions.firstSeen, filters.startDate),
      sql`${sessions.firstSeen} <= ${filters.endDate}`,
      inArray(sessions.utmContent, group.utmContents),
    ));

    const [convData] = await db.select({ count: count() }).from(conversions)
      .where(and(
        gte(conversions.createdAt, filters.startDate),
        sql`${conversions.createdAt} <= ${filters.endDate}`,
        sql`${conversions.sessionId} IN (
          SELECT id FROM sessions WHERE utm_content IN (${sqlInList(group.utmContents)})
          AND first_seen >= ${filters.startDate} AND first_seen <= ${filters.endDate}
        )`,
      ));

    const [revData] = await db.select({
      revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
    }).from(orders).where(and(
      gte(orders.createdAt, filters.startDate),
      sql`${orders.createdAt} <= ${filters.endDate}`,
      inArray(orders.utmContent, group.utmContents),
      sql`${orders.status} NOT IN (${sql.join(EXCLUDED_ORDER_STATUSES.map(s => sql`${s}`), sql`, `)})`,
    ));

    const impressions = Number(impData?.count ?? 0);
    const clicks = Number(sessData?.total ?? 0);
    const convs = Number(convData?.count ?? 0);
    const revenue = Number(revData?.revenue ?? 0);

    results.push({
      placement: group.placement,
      variantCount: group.variantCount,
      impressions,
      clicks,
      conversions: convs,
      revenue,
      ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
      conversionRate: clicks > 0 ? Math.round((convs / clicks) * 10000) / 100 : 0,
      roas: null as number | null,
    });
  }

  return results;
}

export async function getLandingPageComparison(filters: ReportFilters) {
  const sessConds = buildSessionConditions(filters);

  const landingPages = await db.select({
    landingPage: sessions.landingPage,
    total: count(),
    unique: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
  }).from(sessions)
    .where(and(...sessConds, sql`${sessions.landingPage} IS NOT NULL`))
    .groupBy(sessions.landingPage)
    .orderBy(desc(count()));

  if (landingPages.length === 0) return [];

  const results = [];
  for (const lp of landingPages) {
    const page = lp.landingPage!;

    const [convData] = await db.select({
      count: count(),
    }).from(conversions).where(and(
      gte(conversions.createdAt, filters.startDate),
      sql`${conversions.createdAt} <= ${filters.endDate}`,
      eq(conversions.landingPage, page),
    ));

    const [tpData] = await db.select({
      avgScrollDepth: sql<number>`COALESCE(AVG(${touchpoints.scrollDepthMax}), 0)`,
      avgTimeOnPage: sql<number>`COALESCE(AVG(${touchpoints.timeOnPageMs}), 0)`,
      bounceCount: sql<number>`COUNT(CASE WHEN ${touchpoints.bounced} = true THEN 1 END)`,
      totalCount: count(),
    }).from(touchpoints).where(and(
      gte(touchpoints.createdAt, filters.startDate),
      sql`${touchpoints.createdAt} <= ${filters.endDate}`,
      eq(touchpoints.page, page),
    ));

    const totalSess = Number(lp.total);
    const uniqueVis = Number(lp.unique);
    const convs = Number(convData?.count ?? 0);
    const tpTotal = Number(tpData?.totalCount ?? 0);
    const tpBounce = Number(tpData?.bounceCount ?? 0);

    results.push({
      landingPage: page,
      sessions: totalSess,
      uniqueVisitors: uniqueVis,
      conversions: convs,
      conversionRate: uniqueVis > 0 ? Math.round((convs / uniqueVis) * 10000) / 100 : 0,
      bounceRate: tpTotal > 0 ? Math.round((tpBounce / tpTotal) * 10000) / 100 : (totalSess > 0 ? 100 : 0),
      avgScrollDepth: Math.round(Number(tpData?.avgScrollDepth ?? 0)),
      avgTimeOnPage: Math.round(Number(tpData?.avgTimeOnPage ?? 0) / 1000),
    });
  }

  return results.sort((a, b) => b.conversionRate - a.conversionRate);
}

export async function getAdDailyTrends(filters: ReportFilters) {
  const sessConds = buildSessionConditions(filters);

  const [sessByDate, convByDate, revByDate] = await Promise.all([
    db.select({
      date: sql<string>`DATE(${sessions.firstSeen})`,
      count: count(),
    }).from(sessions)
      .where(and(...sessConds))
      .groupBy(sql`DATE(${sessions.firstSeen})`)
      .orderBy(sql`DATE(${sessions.firstSeen})`),

    db.select({
      date: sql<string>`DATE(${conversions.createdAt})`,
      count: count(),
    }).from(conversions)
      .where(and(
        gte(conversions.createdAt, filters.startDate),
        sql`${conversions.createdAt} <= ${filters.endDate}`,
        filters.campaignIds?.length ? sql`${conversions.sessionId} IN (
          SELECT id FROM sessions WHERE ${and(...sessConds)}
        )` : sql`1=1`,
      ))
      .groupBy(sql`DATE(${conversions.createdAt})`)
      .orderBy(sql`DATE(${conversions.createdAt})`),

    db.select({
      date: sql<string>`DATE(${orders.createdAt})`,
      revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
    }).from(orders)
      .where(and(
        gte(orders.createdAt, filters.startDate),
        sql`${orders.createdAt} <= ${filters.endDate}`,
        sql`${orders.status} NOT IN (${sql.join(EXCLUDED_ORDER_STATUSES.map(s => sql`${s}`), sql`, `)})`,
        filters.campaignIds?.length ? sql`${orders.sessionId} IN (
          SELECT id FROM sessions WHERE ${and(...sessConds)}
        )` : sql`1=1`,
      ))
      .groupBy(sql`DATE(${orders.createdAt})`)
      .orderBy(sql`DATE(${orders.createdAt})`),
  ]);

  const dateMap = new Map<string, { date: string; sessions: number; conversions: number; revenue: number }>();

  for (const row of sessByDate) {
    const d = String(row.date);
    dateMap.set(d, { date: d, sessions: Number(row.count), conversions: 0, revenue: 0 });
  }
  for (const row of convByDate) {
    const d = String(row.date);
    if (!dateMap.has(d)) dateMap.set(d, { date: d, sessions: 0, conversions: 0, revenue: 0 });
    dateMap.get(d)!.conversions = Number(row.count);
  }
  for (const row of revByDate) {
    const d = String(row.date);
    if (!dateMap.has(d)) dateMap.set(d, { date: d, sessions: 0, conversions: 0, revenue: 0 });
    dateMap.get(d)!.revenue = Number(row.revenue);
  }

  return Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export async function getAdConversionFunnel(filters: ReportFilters) {
  const sessConds = buildSessionConditions(filters);

  const sessionIds = await db.select({ id: sessions.id })
    .from(sessions).where(and(...sessConds));

  if (sessionIds.length === 0) {
    return { landing: 0, productView: 0, checkoutStart: 0, purchase: 0 };
  }

  const sIds = sessionIds.map(s => s.id);
  const batchSize = 5000;
  const batches: string[][] = [];
  for (let i = 0; i < sIds.length; i += batchSize) {
    batches.push(sIds.slice(i, i + batchSize));
  }

  let landing = 0, productView = 0, checkoutStart = 0, purchase = 0;

  for (const batch of batches) {
    const funnelData = await db.select({
      step: funnelEvents.step,
      cnt: count(),
    }).from(funnelEvents)
      .where(and(
        gte(funnelEvents.createdAt, filters.startDate),
        sql`${funnelEvents.createdAt} <= ${filters.endDate}`,
        inArray(funnelEvents.sessionId, batch),
      ))
      .groupBy(funnelEvents.step);

    for (const r of funnelData) {
      const c = Number(r.cnt);
      switch (r.step) {
        case "landing": landing += c; break;
        case "product_view": productView += c; break;
        case "checkout_start": checkoutStart += c; break;
        case "checkout_complete": case "purchase": purchase += c; break;
      }
    }
  }

  return { landing, productView, checkoutStart, purchase };
}

export async function getFullReport(filters: ReportFilters) {
  const [overview, impressionsCtr, variantBreakdown, adSetBreakdown, landingPages, dailyTrends, funnel] = await Promise.all([
    getOverviewKPIs(filters),
    getImpressionsAndCTR(filters),
    getVariantBreakdown(filters),
    getAdSetBreakdown(filters),
    getLandingPageComparison(filters),
    getAdDailyTrends(filters),
    getAdConversionFunnel(filters),
  ]);

  const [bannerSizes, placements] = await Promise.all([
    getBannerSizeBreakdown(filters),
    getPlacementBreakdown(filters),
  ]);

  return {
    overview: { ...overview, ...impressionsCtr },
    variantBreakdown,
    adSetBreakdown,
    bannerSizeBreakdown: bannerSizes,
    placementBreakdown: placements,
    landingPageComparison: landingPages,
    dailyTrends,
    conversionFunnel: funnel,
  };
}

export function parseReportFilters(query: Record<string, any>, campaignIdOverrides?: string[]): ReportFilters {
  let startDate: Date;
  let endDate: Date;

  if (query.from && query.to) {
    startDate = new Date(query.from as string);
    endDate = new Date(query.to as string);
    endDate.setHours(23, 59, 59, 999);
  } else {
    const periodMap: Record<string, number> = { "7": 7, "30": 30, "90": 90 };
    const days = periodMap[query.period as string] || parseInt(query.days as string) || 30;
    endDate = new Date();
    startDate = new Date();
    startDate.setDate(startDate.getDate() - Math.min(Math.max(days, 1), 365));
  }

  const campaignIds = campaignIdOverrides
    || (query.campaignId ? [query.campaignId as string] : undefined)
    || (query.campaignIds ? (query.campaignIds as string).split(",") : undefined);

  return {
    partnerId: query.partnerId as string | undefined,
    campaignIds,
    adSetId: query.adSetId as string | undefined,
    variantId: query.variantId as string | undefined,
    landingPageUrl: query.landingPageUrl as string | undefined,
    startDate,
    endDate,
  };
}
