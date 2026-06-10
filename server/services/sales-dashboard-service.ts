import { db } from "../db";
import { pageViews, sessions, orders, productEconomics } from "@shared/schema";
import { eq, gte, and, sql, desc, count, lte } from "drizzle-orm";
import { z } from "zod";
import { invalidateStorefrontProductsCache } from "../storage/storefront";

export const productEconomicsSchema = z.object({
  productName: z.string().min(1).max(200),
  productSlug: z.string().min(1).max(200),
  introPrice: z.number().int().min(0),
  monthlyPrice: z.number().int().min(0),
  shippingCostIntro: z.number().int().min(0).default(0),
  shippingCostRecurring: z.number().int().min(0).default(0),
  cogsPerUnit: z.number().int().min(0).default(0),
  platformFeePercent: z.number().min(0).max(100).default(0),
  expectedRetentionMonths: z.number().int().min(1).default(1),
  // Task #1706 — Eksplisitt abonnement-rabatt i prosent. Null/undefined
  // = fall tilbake på compare-pris-avledningen i deriveSubscriptionVm.
  subscriptionDiscountPercent: z.number().int().min(0).max(100).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

// Task #2372 — Shim mot ProfitEngine. `computeEconomics` beholdes intakt
// (returnerer ltv6m/ltv12m/breakEvenCpa fra product_economics som før), men
// nye kallsteder kan bruke `computeEconomicsViaProfitEngine` for å få
// kanal/syklus-differensierte kostnader. Engine-en faller tilbake på
// product_economics-feltene under panseret om ingen cost-components finnes.
export async function computeEconomicsViaProfitEngine(
  row: typeof productEconomics.$inferSelect,
  opts: { productId?: string; cycleIndex?: number } = {},
): Promise<ReturnType<typeof computeEconomics> & { profitStackTotal?: number; profitStackFellBack?: boolean }> {
  const base = computeEconomics(row);
  if (!opts.productId) return base;
  try {
    const { resolveCostStack } = await import("./profit-engine");
    const stack = await resolveCostStack(opts.productId, {
      channel: "subscription",
      fulfillmentMethod: "all",
      cycleIndex: opts.cycleIndex ?? 1,
    });
    return {
      ...base,
      profitStackTotal: stack.totalCostOre,
      profitStackFellBack: stack.fellBackToProductEconomics,
    };
  } catch {
    return base;
  }
}

export function computeEconomics(row: typeof productEconomics.$inferSelect) {
  const introRevenue = row.introPrice + row.shippingCostIntro;
  const monthlyRevenue = row.monthlyPrice + row.shippingCostRecurring;
  const platformFee = row.platformFeePercent / 100;

  const introMargin = introRevenue * (1 - platformFee) - row.cogsPerUnit;

  const calcLtv = (months: number) => {
    const recurringMonths = Math.max(0, Math.min(months, row.expectedRetentionMonths) - 1);
    const totalRevenue = introRevenue + (monthlyRevenue * recurringMonths);
    const totalCogs = row.cogsPerUnit * (1 + recurringMonths);
    const totalPlatformFees = totalRevenue * platformFee;
    return Math.round(totalRevenue - totalCogs - totalPlatformFees);
  };

  const ltv6m = calcLtv(6);
  const ltv12m = calcLtv(12);

  const fullLtvMonths = row.expectedRetentionMonths;
  const fullLtv = calcLtv(fullLtvMonths);
  const breakEvenCpa = Math.max(0, fullLtv);
  const targetCpa = Math.round(breakEvenCpa * 0.8);

  return {
    ...row,
    ltv6m,
    ltv12m,
    breakEvenCpa,
    targetCpa,
    introMargin: Math.round(introMargin),
  };
}

export async function seedProductEconomics() {
  try {
    const [existing] = await db.select().from(productEconomics).where(eq(productEconomics.productSlug, "royal-tan"));
    if (!existing) {
      await db.insert(productEconomics).values({
        productName: "Ditt Produkt",
        productSlug: "royal-tan",
        introPrice: 179,
        monthlyPrice: 299,
        shippingCostIntro: 49,
        shippingCostRecurring: 0,
        cogsPerUnit: 45,
        platformFeePercent: 3.5,
        expectedRetentionMonths: 5,
        notes: "Standard Ditt Produkt abonnement. Intro-tilbud 179kr + 49kr frakt, deretter 299kr/mnd fri frakt.",
      });
      // Task #1901 — productEconomics inngår i storefront-list-joinen,
      // så bump cachen etter at seed-raden er på plass. Idempotent
      // seed → kun første kall faktisk muterer.
      invalidateStorefrontProductsCache();
      console.log("[Seed] Ditt Produkt product economics seeded");
    }
  } catch (error) {
    console.error("[Seed] Product economics seed error:", error);
  }
}

export async function getSalesDashboard(query: { from?: string; to?: string; compareFrom?: string; compareTo?: string; days?: string }, clampInt: (val: string | undefined, def: number, min: number, max: number) => number) {
  let startDate: Date;
  let endDate: Date;
  let prevStartDate: Date;
  let prevEndDate: Date;

  if (query.from && query.to) {
    startDate = new Date(query.from);
    endDate = new Date(query.to);
    endDate.setHours(23, 59, 59, 999);
  } else {
    const days = clampInt(query.days, 30, 1, 365);
    endDate = new Date();
    startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
  }

  if (query.compareFrom && query.compareTo) {
    prevStartDate = new Date(query.compareFrom);
    prevEndDate = new Date(query.compareTo);
    prevEndDate.setHours(23, 59, 59, 999);
  } else {
    const periodMs = endDate.getTime() - startDate.getTime();
    prevEndDate = new Date(startDate.getTime() - 1);
    prevStartDate = new Date(prevEndDate.getTime() - periodMs);
  }

  const periodDays = Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)));

  const computeKpis = async (from: Date, to: Date) => {
    const [orderRows] = await Promise.all([
      db
        .select({
          id: orders.id,
          orderValue: orders.orderValue,
          status: orders.status,
          sessionId: orders.sessionId,
          visitorId: orders.visitorId,
          utmSource: orders.utmSource,
          utmMedium: orders.utmMedium,
          utmCampaign: orders.utmCampaign,
          utmContent: orders.utmContent,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .where(and(gte(orders.createdAt, from), lte(orders.createdAt, to))),
    ]);

    const allOrders = orderRows;
    const activeOrders = allOrders.filter(o => o.status !== "cancelled" && o.status !== "failed");
    const cancelledOrders = allOrders.filter(o => o.status === "cancelled");

    const grossRevenue = activeOrders.reduce((s, o) => s + (Number(o.orderValue) || 0), 0);
    const shippingRevenue = activeOrders.length * 49;
    const productRevenue = grossRevenue - shippingRevenue;
    const avgOrderValue = activeOrders.length > 0 ? Math.round(grossRevenue / activeOrders.length) : 0;
    const daysInPeriod = Math.max(1, Math.ceil((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24)));
    const ordersPerDay = Math.round((activeOrders.length / daysInPeriod) * 10) / 10;

    return {
      totalSales: activeOrders.length,
      cancelledOrders: cancelledOrders.length,
      netSales: activeOrders.length - cancelledOrders.length,
      grossRevenue,
      shippingRevenue,
      productRevenue,
      avgOrderValue,
      ordersPerDay,
      _allOrders: allOrders,
    };
  };

  const [currentKpis, prevKpis] = await Promise.all([
    computeKpis(startDate, endDate),
    computeKpis(prevStartDate, prevEndDate),
  ]);

  const pctChange = (curr: number, prev: number) => prev === 0 ? (curr > 0 ? 100 : 0) : Math.round(((curr - prev) / prev) * 10000) / 100;

  const comparison = {
    totalSales: pctChange(currentKpis.totalSales, prevKpis.totalSales),
    grossRevenue: pctChange(currentKpis.grossRevenue, prevKpis.grossRevenue),
    productRevenue: pctChange(currentKpis.productRevenue, prevKpis.productRevenue),
    shippingRevenue: pctChange(currentKpis.shippingRevenue, prevKpis.shippingRevenue),
    avgOrderValue: pctChange(currentKpis.avgOrderValue, prevKpis.avgOrderValue),
    ordersPerDay: pctChange(currentKpis.ordersPerDay, prevKpis.ordersPerDay),
  };

  const sessionRows = await db
    .select({
      id: sessions.id,
      visitorId: sessions.visitorId,
      utmSource: sessions.utmSource,
      utmMedium: sessions.utmMedium,
      utmCampaign: sessions.utmCampaign,
      utmContent: sessions.utmContent,
      firstSeen: sessions.firstSeen,
      lastSeen: sessions.lastSeen,
      landingPage: sessions.landingPage,
    })
    .from(sessions)
    .where(and(gte(sessions.firstSeen, startDate), lte(sessions.firstSeen, endDate)));

  const pvRows = await db
    .select({
      sessionId: pageViews.sessionId,
      url: pageViews.url,
    })
    .from(pageViews)
    .where(and(gte(pageViews.createdAt, startDate), lte(pageViews.createdAt, endDate)));

  const pvCountBySession = new Map<string, number>();
  for (const pv of pvRows) {
    if (pv.sessionId) {
      pvCountBySession.set(pv.sessionId, (pvCountBySession.get(pv.sessionId) || 0) + 1);
    }
  }

  const sourceForSession = new Map<string, string>();
  const sessionsBySource = new Map<string, typeof sessionRows>();
  for (const s of sessionRows) {
    const src = s.utmSource || "direct";
    sourceForSession.set(s.id, src);
    if (!sessionsBySource.has(src)) sessionsBySource.set(src, []);
    sessionsBySource.get(src)!.push(s);
  }

  const ordersBySource = new Map<string, typeof currentKpis._allOrders>();
  for (const o of currentKpis._allOrders) {
    let src = o.utmSource || "direct";
    if (o.sessionId && sourceForSession.has(o.sessionId)) {
      src = sourceForSession.get(o.sessionId)!;
    }
    if (!ordersBySource.has(src)) ordersBySource.set(src, []);
    ordersBySource.get(src)!.push(o);
  }

  const allSources = new Set([...sessionsBySource.keys(), ...ordersBySource.keys()]);

  const channelQualityRaw: Array<{
    source: string;
    totalSessions: number;
    orders: number;
    cancelledOrders: number;
    revenue: number;
    conversionRate: number;
    cancellationRate: number;
    avgPagesPerSession: number;
    avgSessionDuration: number;
    bounceRate: number;
    qualityScore: number;
  }> = [];

  for (const source of allSources) {
    const srcSessions = sessionsBySource.get(source) || [];
    const srcOrders = ordersBySource.get(source) || [];

    const totalSessions = srcSessions.length;
    const activeOrders = srcOrders.filter(o => o.status !== "cancelled" && o.status !== "failed");
    const cancelled = srcOrders.filter(o => o.status === "cancelled");
    const revenue = activeOrders.reduce((s, o) => s + (Number(o.orderValue) || 0), 0);

    let totalPages = 0;
    let totalDuration = 0;
    let bouncedCount = 0;
    for (const s of srcSessions) {
      const pc = pvCountBySession.get(s.id) || 0;
      totalPages += pc;
      if (pc <= 1) bouncedCount++;
      const dur = (new Date(s.lastSeen).getTime() - new Date(s.firstSeen).getTime()) / 1000;
      totalDuration += Math.max(0, dur);
    }

    const avgPages = totalSessions > 0 ? Math.round((totalPages / totalSessions) * 10) / 10 : 0;
    const avgDuration = totalSessions > 0 ? Math.round(totalDuration / totalSessions) : 0;
    const bounceRate = totalSessions > 0 ? Math.round((bouncedCount / totalSessions) * 10000) / 100 : 0;
    const convRate = totalSessions > 0 ? Math.round((activeOrders.length / totalSessions) * 10000) / 100 : 0;
    const cancelRate = activeOrders.length > 0 ? Math.round((cancelled.length / (activeOrders.length + cancelled.length)) * 10000) / 100 : 0;

    channelQualityRaw.push({
      source,
      totalSessions,
      orders: activeOrders.length,
      cancelledOrders: cancelled.length,
      revenue,
      conversionRate: convRate,
      cancellationRate: cancelRate,
      avgPagesPerSession: avgPages,
      avgSessionDuration: avgDuration,
      bounceRate,
      qualityScore: 0,
    });
  }

  const maxConv = Math.max(...channelQualityRaw.map(c => c.conversionRate), 0.01);
  const maxPages = Math.max(...channelQualityRaw.map(c => c.avgPagesPerSession), 0.01);
  const maxDuration = Math.max(...channelQualityRaw.map(c => c.avgSessionDuration), 0.01);

  for (const ch of channelQualityRaw) {
    const convNorm = (ch.conversionRate / maxConv) * 100;
    const cancelNorm = Math.max(0, 100 - ch.cancellationRate);
    const pagesNorm = (ch.avgPagesPerSession / maxPages) * 100;
    const durNorm = (ch.avgSessionDuration / maxDuration) * 100;

    ch.qualityScore = Math.round(convNorm * 0.4 + cancelNorm * 0.2 + pagesNorm * 0.2 + durNorm * 0.2);
  }

  const channelQuality = channelQualityRaw.sort((a, b) => b.qualityScore - a.qualityScore);

  const campaignMap = new Map<string, { orders: number; cancelled: number; revenue: number; sessions: number }>();
  for (const s of sessionRows) {
    if (s.utmCampaign) {
      if (!campaignMap.has(s.utmCampaign)) campaignMap.set(s.utmCampaign, { orders: 0, cancelled: 0, revenue: 0, sessions: 0 });
      campaignMap.get(s.utmCampaign)!.sessions++;
    }
  }
  for (const o of currentKpis._allOrders) {
    const camp = o.utmCampaign;
    if (camp) {
      if (!campaignMap.has(camp)) campaignMap.set(camp, { orders: 0, cancelled: 0, revenue: 0, sessions: 0 });
      const entry = campaignMap.get(camp)!;
      if (o.status === "cancelled") {
        entry.cancelled++;
      } else if (o.status !== "failed") {
        entry.orders++;
        entry.revenue += Number(o.orderValue) || 0;
      }
    }
  }

  const salesByCampaign = Array.from(campaignMap.entries()).map(([campaign, data]) => ({
    campaign,
    orders: data.orders,
    cancelledOrders: data.cancelled,
    revenue: data.revenue,
    conversionRate: data.sessions > 0 ? Math.round((data.orders / data.sessions) * 10000) / 100 : 0,
    cancellationRate: (data.orders + data.cancelled) > 0 ? Math.round((data.cancelled / (data.orders + data.cancelled)) * 10000) / 100 : 0,
  })).sort((a, b) => b.revenue - a.revenue);

  const mediumMap = new Map<string, { orders: number; revenue: number }>();
  const contentMap = new Map<string, { orders: number; revenue: number }>();
  for (const o of currentKpis._allOrders) {
    if (o.status === "cancelled" || o.status === "failed") continue;
    const med = o.utmMedium || "none";
    const cont = o.utmContent || "none";
    if (!mediumMap.has(med)) mediumMap.set(med, { orders: 0, revenue: 0 });
    mediumMap.get(med)!.orders++;
    mediumMap.get(med)!.revenue += Number(o.orderValue) || 0;
    if (!contentMap.has(cont)) contentMap.set(cont, { orders: 0, revenue: 0 });
    contentMap.get(cont)!.orders++;
    contentMap.get(cont)!.revenue += Number(o.orderValue) || 0;
  }
  const salesByMedium = Array.from(mediumMap.entries()).map(([medium, d]) => ({ medium, ...d })).sort((a, b) => b.revenue - a.revenue);
  const salesByContent = Array.from(contentMap.entries()).map(([content, d]) => ({ content, ...d })).sort((a, b) => b.revenue - a.revenue);

  const purchaseSessionIds = new Set(
    currentKpis._allOrders
      .filter(o => o.status !== "cancelled" && o.status !== "failed" && o.sessionId)
      .map(o => o.sessionId!)
  );

  let avgPagesBeforePurchase = 0;
  const pageCountDist: Record<string, number> = {};
  const pageCounts: number[] = [];
  for (const sid of purchaseSessionIds) {
    const pc = pvCountBySession.get(sid) || 0;
    pageCounts.push(pc);
    const bucket = pc >= 10 ? "10+" : String(pc);
    pageCountDist[bucket] = (pageCountDist[bucket] || 0) + 1;
  }
  if (pageCounts.length > 0) {
    avgPagesBeforePurchase = Math.round((pageCounts.reduce((s, v) => s + v, 0) / pageCounts.length) * 10) / 10;
  }

  const conversionTimes: number[] = [];
  for (const o of currentKpis._allOrders) {
    if (o.status === "cancelled" || o.status === "failed") continue;
    if (!o.sessionId) continue;
    const sess = sessionRows.find(s => s.id === o.sessionId);
    if (sess) {
      const seconds = Math.round((new Date(o.createdAt).getTime() - new Date(sess.firstSeen).getTime()) / 1000);
      if (seconds >= 0 && seconds < 86400) conversionTimes.push(seconds);
    }
  }
  const avgTimeToConvert = conversionTimes.length > 0 ? Math.round(conversionTimes.reduce((s, v) => s + v, 0) / conversionTimes.length) : 0;
  const timeDistribution: Record<string, number> = {};
  for (const t of conversionTimes) {
    const bucket = t < 60 ? "<1min" : t < 300 ? "1-5min" : t < 900 ? "5-15min" : t < 1800 ? "15-30min" : t < 3600 ? "30-60min" : "60min+";
    timeDistribution[bucket] = (timeDistribution[bucket] || 0) + 1;
  }

  const lastPageBeforeCheckout = new Map<string, number>();
  const purchasePvs = await db
    .select({ sessionId: pageViews.sessionId, url: pageViews.url, createdAt: pageViews.createdAt })
    .from(pageViews)
    .where(and(
      gte(pageViews.createdAt, startDate),
      lte(pageViews.createdAt, endDate),
      sql`${pageViews.sessionId} IS NOT NULL`
    ))
    .orderBy(pageViews.createdAt);

  const pvsBySessionOrdered = new Map<string, string[]>();
  for (const pv of purchasePvs) {
    if (!pv.sessionId || !purchaseSessionIds.has(pv.sessionId)) continue;
    if (!pvsBySessionOrdered.has(pv.sessionId)) pvsBySessionOrdered.set(pv.sessionId, []);
    pvsBySessionOrdered.get(pv.sessionId)!.push(pv.url);
  }
  for (const [, pages] of pvsBySessionOrdered) {
    const checkoutIdx = pages.lastIndexOf("/bestill");
    if (checkoutIdx > 0) {
      const prevPage = pages[checkoutIdx - 1];
      if (prevPage && prevPage !== "/bestill") {
        lastPageBeforeCheckout.set(prevPage, (lastPageBeforeCheckout.get(prevPage) || 0) + 1);
      }
    }
  }
  const persuasionPages = Array.from(lastPageBeforeCheckout.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([page, count]) => ({ page, count }));

  const dailyMap = new Map<string, { date: string; orders: number; revenue: number }>();
  for (const o of currentKpis._allOrders) {
    if (o.status === "cancelled" || o.status === "failed") continue;
    const d = new Date(o.createdAt).toISOString().split("T")[0];
    if (!dailyMap.has(d)) dailyMap.set(d, { date: d, orders: 0, revenue: 0 });
    const entry = dailyMap.get(d)!;
    entry.orders++;
    entry.revenue += Number(o.orderValue) || 0;
  }
  const dailySales = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  const prevDailyMap = new Map<string, { date: string; orders: number; revenue: number }>();
  for (const o of prevKpis._allOrders) {
    if (o.status === "cancelled" || o.status === "failed") continue;
    const d = new Date(o.createdAt).toISOString().split("T")[0];
    if (!prevDailyMap.has(d)) prevDailyMap.set(d, { date: d, orders: 0, revenue: 0 });
    const entry = prevDailyMap.get(d)!;
    entry.orders++;
    entry.revenue += Number(o.orderValue) || 0;
  }
  const prevDailySales = Array.from(prevDailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  const { _allOrders: _c, ...currentClean } = currentKpis;
  const { _allOrders: _p, ...prevClean } = prevKpis;

  return {
    period: { from: startDate.toISOString(), to: endDate.toISOString(), days: periodDays },
    current: currentClean,
    previous: prevClean,
    comparison,
    channelQuality,
    salesByCampaign,
    salesByMedium,
    salesByContent,
    userPatterns: {
      avgPagesBeforePurchase,
      pageCountDistribution: Object.entries(pageCountDist).map(([pages, count]) => ({ pages, count })),
      avgTimeToConvert,
      timeDistribution: Object.entries(timeDistribution).map(([bucket, count]) => ({ bucket, count })),
      persuasionPages,
    },
    dailySales,
    prevDailySales,
  };
}
