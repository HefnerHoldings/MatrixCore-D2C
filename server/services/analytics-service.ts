import { db } from "../db";
import { pageViews, sessions, conversions, orders, ga4DailyCache } from "@shared/schema";
import { gte, lte, and, sql, desc, count, inArray, eq } from "drizzle-orm";
import { getGA4Status, getSelectedPropertyId } from "../google-analytics";

export { getSourceAttribution, getRetention, getCustomerIntelligence, getDemographics, getOrderJourney } from "./analytics-advanced-service";

// Status-verdier som teller som "ekte" ordre. Brukes både av gjenkjøps-
// aggregatet og av konverteringsraten — vi vil verken telle annullerte,
// refunderte eller mislykkede betalinger som en konvertering.
const VALID_ORDER_STATUSES = [
  "completed",
  "processing",
  "pending",
  "woo_created",
  "shipped",
  "delivered",
  "fulfilled",
] as const;

// ---------------------------------------------------------------------------
// Pulse-toppen: Konverteringsrate (Task #608)
// ---------------------------------------------------------------------------

export interface ConversionRateSnapshot {
  windowDays: number;
  ga4Connected: boolean;
  ga4PropertyId: string | null;
  sessions: number;
  completedOrders: number;
  conversionRate: number | null;
  // True hvis GA4 er koblet men cachen er tom for valgte vindu — typisk
  // før første sync har fullført. Lar UI skille "ikke koblet" fra
  // "venter på data".
  awaitingFirstSync: boolean;
  // Forrige sammenlignbare periode (samme antall dager, umiddelbart før
  // valgte vindu). null når GA4 ikke er koblet eller når forrige
  // periode ikke har sesjoner — da kan vi ikke beregne en trend.
  previous: {
    sessions: number;
    completedOrders: number;
    conversionRate: number | null;
  } | null;
  // Relativ %-endring i konverteringsrate vs forrige periode, avrundet
  // til hele prosent for å matche yoy-badgen i Salgs-pulsen.
  // null når sammenligning ikke er mulig (mangler GA4, ingen sesjoner i
  // forrige periode, eller forrige rate var 0).
  deltaPct: number | null;
}

/**
 * Henter konverteringsrate-snapshot for siste N dager. Bruker GA4
 * sessions-cachen som teller, og COUNT(*) av "completed" ordre som
 * nevner. Returnerer eksplisitt {ga4Connected:false} når GA4 ikke er
 * koblet — det er klientens ansvar å vise CTA-en.
 */
export async function getConversionRateSnapshot(days: number = 30): Promise<ConversionRateSnapshot> {
  const status = await getGA4Status();
  const ga4Connected = status.connected && !!status.propertyId;

  if (!ga4Connected) {
    return {
      windowDays: days,
      ga4Connected: false,
      ga4PropertyId: null,
      sessions: 0,
      completedOrders: 0,
      conversionRate: null,
      awaitingFirstSync: false,
      previous: null,
      deltaPct: null,
    };
  }

  const propertyId = await getSelectedPropertyId();
  const startDate = new Date();
  startDate.setHours(0, 0, 0, 0);
  startDate.setDate(startDate.getDate() - (days - 1));
  const endDate = new Date();

  // Forrige sammenlignbare vindu: samme lengde, umiddelbart før det
  // nåværende. Bruker [priorStart, priorEnd] der priorEnd er siste
  // millisekund før currentStart slik at vinduene ikke overlapper.
  const priorStartDate = new Date(startDate);
  priorStartDate.setDate(priorStartDate.getDate() - days);
  const priorEndDate = new Date(startDate.getTime() - 1);

  const [sessionsRow, ordersRow, priorSessionsRow, priorOrdersRow] = await Promise.all([
    db
      .select({ total: sql<number>`COALESCE(SUM(${ga4DailyCache.sessions}), 0)` })
      .from(ga4DailyCache)
      .where(and(
        eq(ga4DailyCache.propertyId, propertyId!),
        gte(ga4DailyCache.date, startDate),
      )),
    db
      .select({ count: count() })
      .from(orders)
      .where(and(
        gte(orders.createdAt, startDate),
        lte(orders.createdAt, endDate),
        eq(orders.status, "completed"),
      )),
    db
      .select({ total: sql<number>`COALESCE(SUM(${ga4DailyCache.sessions}), 0)` })
      .from(ga4DailyCache)
      .where(and(
        eq(ga4DailyCache.propertyId, propertyId!),
        gte(ga4DailyCache.date, priorStartDate),
        lte(ga4DailyCache.date, priorEndDate),
      )),
    db
      .select({ count: count() })
      .from(orders)
      .where(and(
        gte(orders.createdAt, priorStartDate),
        lte(orders.createdAt, priorEndDate),
        eq(orders.status, "completed"),
      )),
  ]);

  const sessionTotal = Number(sessionsRow[0]?.total ?? 0);
  const completedOrders = Number(ordersRow[0]?.count ?? 0);
  const conversionRate = sessionTotal > 0 ? completedOrders / sessionTotal : null;
  const awaitingFirstSync = sessionTotal === 0;

  const priorSessionTotal = Number(priorSessionsRow[0]?.total ?? 0);
  const priorCompletedOrders = Number(priorOrdersRow[0]?.count ?? 0);
  const priorConversionRate = priorSessionTotal > 0 ? priorCompletedOrders / priorSessionTotal : null;

  // previous nullstilles når forrige vindu ikke har sesjoner — da har vi
  // ikke et meningsfylt sammenligningsgrunnlag og UI skal vise "naken"
  // verdi i stedet for falsk trend.
  const previous = priorSessionTotal > 0
    ? {
        sessions: priorSessionTotal,
        completedOrders: priorCompletedOrders,
        conversionRate: priorConversionRate,
      }
    : null;
  const deltaPct = computeDeltaPct(conversionRate, priorConversionRate);

  return {
    windowDays: days,
    ga4Connected: true,
    ga4PropertyId: propertyId,
    sessions: sessionTotal,
    completedOrders,
    conversionRate,
    awaitingFirstSync,
    previous,
    deltaPct,
  };
}

/**
 * Ren helper: relativ %-endring fra forrige til nåværende verdi,
 * avrundet til nærmeste hele prosent. Bruker samme formelen som
 * yoy-badgen i Salgs-pulsen for å holde uttrykket konsistent på tvers
 * av KPI-ene i Pulse-toppen.
 *
 * Returnerer null når sammenligning ikke er mulig:
 *  - current eller previous er null/NaN
 *  - previous er 0 (kan ikke dele på 0)
 *
 * Eksporteres for å være enhetstestbar uten å mocke DB-laget.
 */
export function computeDeltaPct(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null) return null;
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

// ---------------------------------------------------------------------------
// Pulse-toppen: Gjenkjøpsandel (Task #608)
// ---------------------------------------------------------------------------

export interface RepurchaseSnapshot {
  windowDays: number;
  // Antall unike kunder med ≥1 ordre i vinduet (nevneren).
  totalCustomers: number;
  // Antall kunder med ≥2 ordre i vinduet (telleren).
  repeatCustomers: number;
  // Andel som er kjøper igjen, [0..1]. null hvis vi ikke har grunnlag
  // (totalCustomers === 0). Egen flagg sparer klienten for null-checks.
  repurchaseRate: number | null;
  // Antall ordrelinjer i vinduet som ble ignorert pga manglende
  // customer_id. Eksponeres som diagnostikk og inngår ikke i nevneren.
  ordersWithoutCustomerId: number;
  // Forrige sammenlignbare vindu (samme antall dager rett før det
  // nåværende). null når forrige periode ikke hadde kunder — da
  // kan vi ikke vise trend.
  previous: {
    totalCustomers: number;
    repeatCustomers: number;
    repurchaseRate: number | null;
  } | null;
  // Relativ %-endring i gjenkjøpsandelen vs forrige periode, avrundet
  // til hele prosent. Samme formel som yoy-badgen i Salgs-pulsen.
  deltaPct: number | null;
}

/**
 * Pure helper: tar inn en liste over ordreantall per kunde og returnerer
 * gjenkjøpssnapshot. Trekkes ut for å være enhetstestbar uten DB.
 *
 * Kontrakt:
 *  - Tomt input → totalCustomers=0, repeatCustomers=0, repurchaseRate=null
 *  - Kunder med 0 ordre er ikke gyldig input (skal aldri komme fra SQL-
 *    gruppe-spørringen, men funksjonen filtrerer dem bort defensivt).
 *  - Kunder med ≥2 ordre teller som "gjenkjøpere".
 */
export function computeRepurchaseRateFromCounts(
  orderCountsPerCustomer: ReadonlyArray<number>,
  windowDays: number = 90,
  ordersWithoutCustomerId: number = 0,
): RepurchaseSnapshot {
  const positive = orderCountsPerCustomer.filter((n) => Number.isFinite(n) && n > 0);
  const totalCustomers = positive.length;
  const repeatCustomers = positive.filter((n) => n >= 2).length;
  const repurchaseRate = totalCustomers > 0 ? repeatCustomers / totalCustomers : null;
  return {
    windowDays,
    totalCustomers,
    repeatCustomers,
    repurchaseRate,
    ordersWithoutCustomerId,
    // previous og deltaPct settes av DB-laget i `getRepurchaseSnapshot`.
    // Helperen er ren (én periode), så standardverdien er null — UI
    // tolker det som "vis ingen trend".
    previous: null,
    deltaPct: null,
  };
}

/**
 * Henter gjenkjøps-snapshot fra DB. Teller antall gyldige ordre per
 * kunde i vinduet, og bruker `computeRepurchaseRateFromCounts` for selve
 * kalkulasjonen. Ordre uten customer_id ignoreres (eksponeres som
 * diagnostikk-tall slik at vi ser når SMS-only checkout uten innlogging
 * dominerer datasettet).
 */
export async function getRepurchaseSnapshot(days: number = 90): Promise<RepurchaseSnapshot> {
  const startDate = new Date();
  startDate.setHours(0, 0, 0, 0);
  startDate.setDate(startDate.getDate() - (days - 1));

  // Forrige sammenlignbare vindu: samme antall dager, umiddelbart før
  // det nåværende. Slik at en bruker som ser "90d" får sammenligning
  // mot foregående 90d (uten overlapp).
  const priorStartDate = new Date(startDate);
  priorStartDate.setDate(priorStartDate.getDate() - days);
  const priorEndDate = new Date(startDate.getTime() - 1);

  const validStatuses = VALID_ORDER_STATUSES as readonly string[];

  const [perCustomerRows, nullRow, priorPerCustomerRows, priorNullRow] = await Promise.all([
    db
      .select({
        customerId: orders.customerId,
        orderCount: count(),
      })
      .from(orders)
      .where(and(
        gte(orders.createdAt, startDate),
        sql`${orders.customerId} IS NOT NULL`,
        inArray(orders.status, validStatuses as string[]),
      ))
      .groupBy(orders.customerId),
    db
      .select({ count: count() })
      .from(orders)
      .where(and(
        gte(orders.createdAt, startDate),
        sql`${orders.customerId} IS NULL`,
        inArray(orders.status, validStatuses as string[]),
      )),
    db
      .select({
        customerId: orders.customerId,
        orderCount: count(),
      })
      .from(orders)
      .where(and(
        gte(orders.createdAt, priorStartDate),
        lte(orders.createdAt, priorEndDate),
        sql`${orders.customerId} IS NOT NULL`,
        inArray(orders.status, validStatuses as string[]),
      ))
      .groupBy(orders.customerId),
    db
      .select({ count: count() })
      .from(orders)
      .where(and(
        gte(orders.createdAt, priorStartDate),
        lte(orders.createdAt, priorEndDate),
        sql`${orders.customerId} IS NULL`,
        inArray(orders.status, validStatuses as string[]),
      )),
  ]);

  const counts = perCustomerRows.map((r) => Number(r.orderCount));
  const ordersWithoutCustomerId = Number(nullRow[0]?.count ?? 0);
  const current = computeRepurchaseRateFromCounts(counts, days, ordersWithoutCustomerId);

  const priorCounts = priorPerCustomerRows.map((r) => Number(r.orderCount));
  const priorOrdersWithoutCustomerId = Number(priorNullRow[0]?.count ?? 0);
  const prior = computeRepurchaseRateFromCounts(priorCounts, days, priorOrdersWithoutCustomerId);

  // previous nullstilles når forrige vindu ikke har kunder — ellers
  // ville vi vist en "trend" mot et tomt grunnlag (typisk 0 % → +∞).
  const previous = prior.totalCustomers > 0
    ? {
        totalCustomers: prior.totalCustomers,
        repeatCustomers: prior.repeatCustomers,
        repurchaseRate: prior.repurchaseRate,
      }
    : null;
  const deltaPct = computeDeltaPct(current.repurchaseRate, prior.repurchaseRate);

  return { ...current, previous, deltaPct };
}

export async function getComparisonStats(startDate: Date, endDate: Date, prevStartDate: Date, prevEndDate: Date) {
  const getPeriodStats = async (periodStart: Date, periodEnd: Date) => {
    const [revenueResult, ordersResult, visitorsResult, pageViewsResult, conversionsResult] = await Promise.all([
      db
        .select({
          total: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
          completedCount: count(),
        })
        .from(orders)
        .where(and(
          gte(orders.createdAt, periodStart),
          sql`${orders.createdAt} <= ${periodEnd}`,
          sql`${orders.status} = 'completed'`
        )),
      db
        .select({ count: count() })
        .from(orders)
        .where(and(
          gte(orders.createdAt, periodStart),
          sql`${orders.createdAt} <= ${periodEnd}`
        )),
      db
        .select({
          count: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
        })
        .from(pageViews)
        .where(and(
          gte(pageViews.createdAt, periodStart),
          sql`${pageViews.createdAt} <= ${periodEnd}`
        )),
      db
        .select({ count: count() })
        .from(pageViews)
        .where(and(
          gte(pageViews.createdAt, periodStart),
          sql`${pageViews.createdAt} <= ${periodEnd}`
        )),
      db
        .select({ count: count() })
        .from(conversions)
        .where(and(
          gte(conversions.createdAt, periodStart),
          sql`${conversions.createdAt} <= ${periodEnd}`
        )),
    ]);

    const revenue = Number(revenueResult[0]?.total ?? 0);
    const completedOrders = Number(revenueResult[0]?.completedCount ?? 0);
    const ordersCount = Number(ordersResult[0]?.count ?? 0);
    const visitors = Number(visitorsResult[0]?.count ?? 0);
    const pvCount = Number(pageViewsResult[0]?.count ?? 0);
    const convsCount = Number(conversionsResult[0]?.count ?? 0);
    const conversionRate = visitors > 0 ? Math.round((convsCount / visitors) * 10000) / 100 : 0;
    const avgOrderValue = completedOrders > 0 ? Math.round(revenue / completedOrders) : 0;

    return {
      revenue,
      orders: ordersCount,
      visitors,
      pageViews: pvCount,
      conversionRate,
      avgOrderValue,
    };
  }

  const [current, previous] = await Promise.all([
    getPeriodStats(startDate, endDate),
    getPeriodStats(prevStartDate, prevEndDate),
  ]);

  return { current, previous };
}

export async function getDailyTrends(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const pvByDate = await db
    .select({
      date: sql<string>`DATE(${pageViews.createdAt})`,
      count: count(),
    })
    .from(pageViews)
    .where(gte(pageViews.createdAt, startDate))
    .groupBy(sql`DATE(${pageViews.createdAt})`)
    .orderBy(sql`DATE(${pageViews.createdAt})`);

  const sessByDate = await db
    .select({
      date: sql<string>`DATE(${sessions.firstSeen})`,
      count: count(),
    })
    .from(sessions)
    .where(gte(sessions.firstSeen, startDate))
    .groupBy(sql`DATE(${sessions.firstSeen})`)
    .orderBy(sql`DATE(${sessions.firstSeen})`);

  const convByDate = await db
    .select({
      date: sql<string>`DATE(${conversions.createdAt})`,
      count: count(),
    })
    .from(conversions)
    .where(gte(conversions.createdAt, startDate))
    .groupBy(sql`DATE(${conversions.createdAt})`)
    .orderBy(sql`DATE(${conversions.createdAt})`);

  const dateMap = new Map<string, { date: string; pageViews: number; sessions: number; conversions: number }>();

  for (const row of pvByDate) {
    const d = String(row.date);
    if (!dateMap.has(d)) dateMap.set(d, { date: d, pageViews: 0, sessions: 0, conversions: 0 });
    dateMap.get(d)!.pageViews = Number(row.count);
  }
  for (const row of sessByDate) {
    const d = String(row.date);
    if (!dateMap.has(d)) dateMap.set(d, { date: d, pageViews: 0, sessions: 0, conversions: 0 });
    dateMap.get(d)!.sessions = Number(row.count);
  }
  for (const row of convByDate) {
    const d = String(row.date);
    if (!dateMap.has(d)) dateMap.set(d, { date: d, pageViews: 0, sessions: 0, conversions: 0 });
    dateMap.get(d)!.conversions = Number(row.count);
  }

  return Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export async function getPagesByConversion(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const pagesData = await db
    .select({
      url: pageViews.url,
      views: count(),
    })
    .from(pageViews)
    .where(gte(pageViews.createdAt, startDate))
    .groupBy(pageViews.url)
    .orderBy(desc(count()));

  const conversionsByVisitor = await db
    .select({
      visitorId: conversions.visitorId,
    })
    .from(conversions)
    .where(gte(conversions.createdAt, startDate));

  const convertedVisitors = new Set(conversionsByVisitor.map(c => c.visitorId));

  const pageViewsWithVisitors = await db
    .select({
      url: pageViews.url,
      visitorId: pageViews.visitorId,
    })
    .from(pageViews)
    .where(gte(pageViews.createdAt, startDate));

  const pageConversions = new Map<string, Set<string>>();
  for (const pv of pageViewsWithVisitors) {
    if (convertedVisitors.has(pv.visitorId)) {
      if (!pageConversions.has(pv.url)) pageConversions.set(pv.url, new Set());
      pageConversions.get(pv.url)!.add(pv.visitorId);
    }
  }

  return pagesData.map(p => {
    const convCount = pageConversions.get(p.url)?.size || 0;
    const views = Number(p.views);
    return {
      url: p.url,
      views,
      conversions: convCount,
      conversionRate: views > 0 ? Math.round((convCount / views) * 10000) / 100 : 0,
    };
  }).sort((a, b) => b.conversionRate - a.conversionRate);
}

export async function getSourcesByConversion(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const sourcesData = await db
    .select({
      source: sql<string>`COALESCE(${sessions.utmSource}, 'direct')`,
      sessionCount: count(),
    })
    .from(sessions)
    .where(gte(sessions.firstSeen, startDate))
    .groupBy(sql`COALESCE(${sessions.utmSource}, 'direct')`)
    .orderBy(desc(count()));

  const conversionData = await db
    .select({
      source: sql<string>`COALESCE(${conversions.utmSource}, 'direct')`,
      conversionCount: count(),
      revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
    })
    .from(conversions)
    .where(gte(conversions.createdAt, startDate))
    .groupBy(sql`COALESCE(${conversions.utmSource}, 'direct')`);

  const convMap = new Map(conversionData.map(c => [c.source, { count: Number(c.conversionCount), revenue: Number(c.revenue) }]));

  return sourcesData.map(s => {
    const conv = convMap.get(s.source) || { count: 0, revenue: 0 };
    const sessCount = Number(s.sessionCount);
    return {
      source: s.source,
      sessions: sessCount,
      conversions: conv.count,
      conversionRate: sessCount > 0 ? Math.round((conv.count / sessCount) * 10000) / 100 : 0,
      revenue: conv.revenue,
    };
  }).sort((a, b) => b.conversionRate - a.conversionRate);
}

export async function getPurchaseJourneys(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const purchaseConversions = await db
    .select({
      sessionId: conversions.sessionId,
      visitorId: conversions.visitorId,
      value: conversions.value,
      conversionTime: conversions.createdAt,
    })
    .from(conversions)
    .where(and(
      gte(conversions.createdAt, startDate),
      sql`${conversions.value} > 0`
    ));

  const journeys: Array<{
    visitorId: string;
    sessionId: string | null;
    value: number;
    pages: string[];
    pageCount: number;
    source: string;
    landingPage: string;
    timeToConvert: number | null;
    lastPageBeforeCheckout: string | null;
  }> = [];

  const validConversions = purchaseConversions.filter(c => c.visitorId);
  const uniqueVisitorIds = Array.from(new Set(validConversions.map(c => c.visitorId!)));
  const uniqueSessionIds = Array.from(new Set(validConversions.map(c => c.sessionId).filter(Boolean))) as string[];

  const [allPageViews, allSessions] = await Promise.all([
    uniqueVisitorIds.length > 0
      ? db
          .select({ visitorId: pageViews.visitorId, url: pageViews.url, createdAt: pageViews.createdAt })
          .from(pageViews)
          .where(inArray(pageViews.visitorId, uniqueVisitorIds))
          .orderBy(pageViews.createdAt)
      : Promise.resolve([]),
    uniqueSessionIds.length > 0
      ? db
          .select({ id: sessions.id, utmSource: sessions.utmSource, referrer: sessions.referrer, landingPage: sessions.landingPage, firstSeen: sessions.firstSeen })
          .from(sessions)
          .where(inArray(sessions.id, uniqueSessionIds))
      : Promise.resolve([]),
  ]);

  const pvsByVisitor = new Map<string, Array<{ url: string; createdAt: Date | null }>>();
  for (const pv of allPageViews) {
    if (!pv.visitorId) continue;
    if (!pvsByVisitor.has(pv.visitorId)) pvsByVisitor.set(pv.visitorId, []);
    pvsByVisitor.get(pv.visitorId)!.push({ url: pv.url, createdAt: pv.createdAt });
  }

  const sessionsById = new Map(allSessions.map(s => [s.id, s]));

  for (const conv of validConversions) {
    const vid = conv.visitorId!;

    const visitorPvs = pvsByVisitor.get(vid) || [];
    const pvs = visitorPvs.filter(p => !p.createdAt || !conv.conversionTime || new Date(p.createdAt) <= new Date(conv.conversionTime));

    const session = conv.sessionId ? sessionsById.get(conv.sessionId) : undefined;
    const pages = pvs.map(p => p.url);
    const dedupedPages = pages.filter((p, i) => i === 0 || p !== pages[i - 1]);

    const checkoutIdx = dedupedPages.lastIndexOf("/bestill");
    const lastBeforeCheckout = checkoutIdx > 0 ? dedupedPages[checkoutIdx - 1] : null;

    let timeToConvert: number | null = null;
    if (session?.firstSeen && conv.conversionTime) {
      timeToConvert = Math.round((new Date(conv.conversionTime).getTime() - new Date(session.firstSeen).getTime()) / 1000);
    }

    journeys.push({
      visitorId: vid,
      sessionId: conv.sessionId,
      value: Number(conv.value) || 0,
      pages: dedupedPages,
      pageCount: dedupedPages.length,
      source: session?.utmSource || (session?.referrer ? "referral" : "direct"),
      landingPage: session?.landingPage || dedupedPages[0] || "/",
      timeToConvert,
      lastPageBeforeCheckout: lastBeforeCheckout,
    });
  }

  const allPagesBeforeCheckout = journeys
    .map(j => j.lastPageBeforeCheckout)
    .filter(Boolean) as string[];
  const persuasionPages = allPagesBeforeCheckout.reduce((acc, p) => {
    acc[p] = (acc[p] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const avgPagesBeforePurchase = journeys.length > 0
    ? Math.round((journeys.reduce((s, j) => s + j.pageCount, 0) / journeys.length) * 10) / 10
    : 0;

  const avgTimeToConvert = journeys.filter(j => j.timeToConvert !== null).length > 0
    ? Math.round(journeys.filter(j => j.timeToConvert !== null).reduce((s, j) => s + (j.timeToConvert || 0), 0) / journeys.filter(j => j.timeToConvert !== null).length)
    : null;

  return {
    journeys,
    summary: {
      totalPurchases: journeys.length,
      avgPagesBeforePurchase,
      avgTimeToConvert,
      persuasionPages: Object.entries(persuasionPages)
        .sort((a, b) => b[1] - a[1])
        .map(([page, count]) => ({ page, count })),
    },
  };
}

export async function getPagePerformance(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const pagesData = await db
    .select({
      url: pageViews.url,
      totalViews: count(),
      uniqueSessions: sql<number>`COUNT(DISTINCT ${pageViews.sessionId})`,
      uniqueVisitors: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
      avgDuration: sql<number>`COALESCE(AVG(NULLIF(${pageViews.duration}, 0)), 0)`,
    })
    .from(pageViews)
    .where(and(
      gte(pageViews.createdAt, startDate),
      sql`${pageViews.url} NOT LIKE '/admin%'`
    ))
    .groupBy(pageViews.url)
    .orderBy(desc(count()));

  const sessionPageCounts = await db
    .select({
      sessionId: pageViews.sessionId,
      pageCount: count(),
    })
    .from(pageViews)
    .where(gte(pageViews.createdAt, startDate))
    .groupBy(pageViews.sessionId);

  const bounceSessions = new Set(
    sessionPageCounts.filter(s => Number(s.pageCount) === 1).map(s => s.sessionId)
  );
  const totalSessions = sessionPageCounts.length;
  const bounceRate = totalSessions > 0
    ? Math.round((bounceSessions.size / totalSessions) * 10000) / 100
    : 0;

  const avgPagesPerSession = totalSessions > 0
    ? Math.round((sessionPageCounts.reduce((s, c) => s + Number(c.pageCount), 0) / totalSessions) * 10) / 10
    : 0;

  const exitToCheckout = await db
    .select({
      url: sql<string>`pv1.url`,
      exitCount: count(),
    })
    .from(sql`page_views pv1`)
    .where(sql`pv1.created_at >= ${startDate}
      AND EXISTS (
        SELECT 1 FROM page_views pv2
        WHERE pv2.session_id = pv1.session_id
        AND pv2.url = '/bestill'
        AND pv2.created_at > pv1.created_at
        AND NOT EXISTS (
          SELECT 1 FROM page_views pv3
          WHERE pv3.session_id = pv1.session_id
          AND pv3.created_at > pv1.created_at
          AND pv3.created_at < pv2.created_at
          AND pv3.url != pv1.url
        )
      )
      AND pv1.url != '/bestill'
      AND pv1.url NOT LIKE '/admin%'`)
    .groupBy(sql`pv1.url`)
    .orderBy(desc(count()));

  return {
    pages: pagesData.map(p => ({
      url: p.url,
      totalViews: Number(p.totalViews),
      uniqueSessions: Number(p.uniqueSessions),
      uniqueVisitors: Number(p.uniqueVisitors),
      avgDuration: Math.round(Number(p.avgDuration)),
    })),
    siteMetrics: {
      bounceRate,
      avgPagesPerSession,
      totalSessions,
    },
    exitToCheckout: exitToCheckout.map(e => ({
      page: String(e.url),
      count: Number(e.exitCount),
    })),
  };
}

export async function getCohorts(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const cohortData = await db
    .select({
      cohortWeek: sql<string>`TO_CHAR(DATE_TRUNC('week', ${sessions.firstSeen}), 'YYYY-MM-DD')`,
      source: sql<string>`COALESCE(NULLIF(${sessions.utmSource}, ''), 'direct')`,
      totalSessions: count(),
      uniqueVisitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
    })
    .from(sessions)
    .where(gte(sessions.firstSeen, startDate))
    .groupBy(sql`DATE_TRUNC('week', ${sessions.firstSeen})`, sql`COALESCE(NULLIF(${sessions.utmSource}, ''), 'direct')`)
    .orderBy(sql`DATE_TRUNC('week', ${sessions.firstSeen})`);

  const orderCohorts = await db
    .select({
      cohortWeek: sql<string>`TO_CHAR(DATE_TRUNC('week', s.first_seen), 'YYYY-MM-DD')`,
      source: sql<string>`COALESCE(NULLIF(s.utm_source, ''), 'direct')`,
      orderCount: count(),
      revenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
    })
    .from(sql`orders o JOIN sessions s ON o.session_id = s.id`)
    .where(sql`s.first_seen >= ${startDate}`)
    .groupBy(sql`DATE_TRUNC('week', s.first_seen)`, sql`COALESCE(NULLIF(s.utm_source, ''), 'direct')`)
    .orderBy(sql`DATE_TRUNC('week', s.first_seen)`);

  const orderMap = new Map<string, { orders: number; revenue: number }>();
  for (const o of orderCohorts) {
    orderMap.set(`${o.cohortWeek}_${o.source}`, { orders: Number(o.orderCount), revenue: Number(o.revenue) });
  }

  const cohorts = cohortData.map(c => {
    const key = `${c.cohortWeek}_${c.source}`;
    const ord = orderMap.get(key) || { orders: 0, revenue: 0 };
    const visitors = Number(c.uniqueVisitors);
    return {
      week: c.cohortWeek,
      source: c.source,
      sessions: Number(c.totalSessions),
      visitors,
      orders: ord.orders,
      revenue: ord.revenue,
      conversionRate: visitors > 0 ? Math.round((ord.orders / visitors) * 10000) / 100 : 0,
    };
  });

  return { cohorts };
}

export async function getGeoAnalytics(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const geoData = await db
    .select({
      country: sql<string>`COALESCE(vp.ip_country, 'Ukjent')`,
      city: sql<string>`COALESCE(vp.ip_city, 'Ukjent')`,
      region: sql<string>`COALESCE(vp.ip_region, 'Ukjent')`,
      visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
      sessions: count(),
    })
    .from(sql`visitor_profiles vp`)
    .where(sql`vp.created_at >= ${startDate}`)
    .groupBy(sql`vp.ip_country`, sql`vp.ip_city`, sql`vp.ip_region`)
    .orderBy(desc(count()));

  const orderGeo = await db
    .select({
      city: sql<string>`COALESCE(o.city, 'Ukjent')`,
      orderCount: count(),
      revenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
    })
    .from(sql`orders o`)
    .where(sql`o.created_at >= ${startDate}`)
    .groupBy(sql`o.city`)
    .orderBy(desc(count()));

  return {
    regions: geoData.map(g => ({
      country: g.country,
      city: g.city,
      region: g.region,
      visitors: Number(g.visitors),
      sessions: Number(g.sessions),
    })),
    ordersByCity: orderGeo.map(o => ({
      city: o.city,
      orders: Number(o.orderCount),
      revenue: Number(o.revenue),
    })),
  };
}

export async function getAttribution(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const firstTouch = await db
    .select({
      source: sql<string>`COALESCE(NULLIF(first_session.utm_source, ''), 'direct')`,
      orderCount: count(),
      revenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
    })
    .from(sql`orders o
      JOIN LATERAL (
        SELECT s.utm_source FROM sessions s
        WHERE s.visitor_id = o.visitor_id
        ORDER BY s.first_seen ASC LIMIT 1
      ) first_session ON TRUE`)
    .where(sql`o.created_at >= ${startDate}`)
    .groupBy(sql`COALESCE(NULLIF(first_session.utm_source, ''), 'direct')`);

  const lastTouch = await db
    .select({
      source: sql<string>`COALESCE(NULLIF(last_session.utm_source, ''), 'direct')`,
      orderCount: count(),
      revenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
    })
    .from(sql`orders o
      JOIN LATERAL (
        SELECT s.utm_source FROM sessions s
        WHERE s.visitor_id = o.visitor_id AND s.first_seen <= o.created_at
        ORDER BY s.first_seen DESC LIMIT 1
      ) last_session ON TRUE`)
    .where(sql`o.created_at >= ${startDate}`)
    .groupBy(sql`COALESCE(NULLIF(last_session.utm_source, ''), 'direct')`);

  const timeToConvertByChannel = await db
    .select({
      source: sql<string>`COALESCE(NULLIF(s.utm_source, ''), 'direct')`,
      avgTimeMs: sql<number>`AVG(EXTRACT(EPOCH FROM (o.created_at - s.first_seen)) * 1000)`,
      minTimeMs: sql<number>`MIN(EXTRACT(EPOCH FROM (o.created_at - s.first_seen)) * 1000)`,
      maxTimeMs: sql<number>`MAX(EXTRACT(EPOCH FROM (o.created_at - s.first_seen)) * 1000)`,
      orderCount: count(),
    })
    .from(sql`orders o JOIN sessions s ON o.session_id = s.id`)
    .where(sql`o.created_at >= ${startDate}`)
    .groupBy(sql`COALESCE(NULLIF(s.utm_source, ''), 'direct')`);

  const returnRateRaw = await db.execute(sql`
    SELECT COALESCE(NULLIF(s.utm_source, ''), 'direct') AS source,
           COUNT(DISTINCT s.visitor_id)::int AS total_visitors,
           COUNT(DISTINCT CASE WHEN vc.cnt > 1 THEN s.visitor_id END)::int AS returning_visitors
    FROM sessions s
    JOIN (
      SELECT s2.visitor_id AS visitor_id, COUNT(*) AS cnt
      FROM sessions s2
      WHERE s2.first_seen >= ${startDate}
      GROUP BY s2.visitor_id
    ) vc ON s.visitor_id = vc.visitor_id
    WHERE s.first_seen >= ${startDate}
    GROUP BY COALESCE(NULLIF(s.utm_source, ''), 'direct')
  `);
  const returnRateByChannel = (returnRateRaw.rows as Array<{ source: string; total_visitors: number; returning_visitors: number }>).map(r => ({
    source: r.source,
    totalVisitors: Number(r.total_visitors),
    returningVisitors: Number(r.returning_visitors),
  }));

  return {
    firstTouch: firstTouch.map(f => ({ source: f.source, orders: Number(f.orderCount), revenue: Number(f.revenue) })),
    lastTouch: lastTouch.map(l => ({ source: l.source, orders: Number(l.orderCount), revenue: Number(l.revenue) })),
    timeToConvert: timeToConvertByChannel.map(t => ({
      source: t.source,
      avgTimeMs: Number(t.avgTimeMs),
      minTimeMs: Number(t.minTimeMs),
      maxTimeMs: Number(t.maxTimeMs),
      orders: Number(t.orderCount),
    })),
    returnRate: returnRateByChannel.map(r => ({
      source: r.source,
      totalVisitors: Number(r.totalVisitors),
      returningVisitors: Number(r.returningVisitors),
      returnRate: Number(r.totalVisitors) > 0 ? Math.round((Number(r.returningVisitors) / Number(r.totalVisitors)) * 10000) / 100 : 0,
    })),
  };
}

export async function getBehavior(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const timeOnPage = await db
    .select({
      page: sql<string>`COALESCE(pv.url, '/')`,
      avgDuration: sql<number>`AVG(pv.duration)`,
      totalViews: count(),
      converterAvgDuration: sql<number>`AVG(CASE WHEN o.id IS NOT NULL THEN pv.duration END)`,
      nonConverterAvgDuration: sql<number>`AVG(CASE WHEN o.id IS NULL THEN pv.duration END)`,
    })
    .from(sql`page_views pv LEFT JOIN orders o ON pv.visitor_id = o.visitor_id`)
    .where(sql`pv.created_at >= ${startDate}`)
    .groupBy(sql`pv.url`)
    .orderBy(desc(count()));

  const scrollDepth = await db
    .select({
      page: sql<string>`COALESCE(t.page, '/')`,
      avgScrollDepth: sql<number>`COALESCE(AVG(t.scroll_depth_max), 0)`,
      totalEvents: count(),
    })
    .from(sql`touchpoints t`)
    .where(sql`t.created_at >= ${startDate} AND t.scroll_depth_max IS NOT NULL`)
    .groupBy(sql`t.page`)
    .orderBy(desc(sql`AVG(t.scroll_depth_max)`));

  const ctaClicks = await db
    .select({
      ctaId: sql<string>`'cta'`,
      page: sql<string>`COALESCE(t.page, '/')`,
      clicks: sql<number>`COALESCE(SUM(t.cta_click_count), 0)`,
    })
    .from(sql`touchpoints t`)
    .where(sql`t.created_at >= ${startDate} AND t.cta_click_count > 0`)
    .groupBy(sql`t.page`)
    .orderBy(desc(sql`SUM(t.cta_click_count)`));

  return {
    timeOnPage: timeOnPage.slice(0, 20).map(t => ({
      page: t.page,
      avgDuration: Number(t.avgDuration) || 0,
      views: Number(t.totalViews),
      converterAvg: Number(t.converterAvgDuration) || 0,
      nonConverterAvg: Number(t.nonConverterAvgDuration) || 0,
    })),
    scrollDepth: scrollDepth.slice(0, 15).map(s => ({
      page: s.page,
      avgScrollDepth: Math.round(Number(s.avgScrollDepth) || 0),
      events: Number(s.totalEvents),
    })),
    ctaClicks: ctaClicks.slice(0, 20).map(c => ({
      ctaId: c.ctaId,
      page: c.page,
      clicks: Number(c.clicks),
    })),
  };
}


export async function getDailySnapshot(days: number = 7, endDate?: Date) {
  const reference = endDate ? new Date(endDate) : new Date();
  reference.setHours(0, 0, 0, 0);
  const periodStart = new Date(reference);
  periodStart.setDate(periodStart.getDate() - (days - 1));
  const periodEnd = new Date(reference);
  periodEnd.setHours(23, 59, 59, 999);

  // Symmetrisk vindu: alltid både start og slutt-grense, både med og uten
  // eksplisitt endDate. Sikrer at YoY-sammenligning bruker identisk SQL-shape
  // for nåtid og fjorår, og hindrer at klokke-skew-rader fra fremtiden teller med.
  const whereClause = and(
    gte(orders.createdAt, periodStart),
    lte(orders.createdAt, periodEnd),
  );

  const rows = await db
    .select({
      day: sql<string>`TO_CHAR(${orders.createdAt}, 'YYYY-MM-DD')`,
      revenue: sql<number>`COALESCE(SUM(${orders.orderValue}) FILTER (WHERE ${orders.status} = 'completed'), 0)`,
      orders: count(),
      completed: sql<number>`COUNT(*) FILTER (WHERE ${orders.status} = 'completed')`,
      pending: sql<number>`COUNT(*) FILTER (WHERE ${orders.status} IN ('pending','woo_created','processing'))`,
      cancelled: sql<number>`COUNT(*) FILTER (WHERE ${orders.status} IN ('cancelled','refunded','fraud_held','failed','woo_failed','woo_failed_permanent'))`,
    })
    .from(orders)
    .where(whereClause)
    .groupBy(sql`TO_CHAR(${orders.createdAt}, 'YYYY-MM-DD')`);

  const dayNames = ["Søn", "Man", "Tir", "Ons", "Tor", "Fre", "Lør"];
  const map = new Map(rows.map((r) => [String(r.day), r] as const));

  const buckets: { day: string; label: string; revenue: number; orders: number; completed: number; pending: number; cancelled: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(reference);
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const r = map.get(key);
    buckets.push({
      day: key,
      label: dayNames[d.getDay()],
      revenue: r ? Number(r.revenue) || 0 : 0,
      orders: r ? Number(r.orders) || 0 : 0,
      completed: r ? Number(r.completed) || 0 : 0,
      pending: r ? Number(r.pending) || 0 : 0,
      cancelled: r ? Number(r.cancelled) || 0 : 0,
    });
  }

  const todayBucket = buckets[buckets.length - 1] ?? { day: "", label: "", revenue: 0, orders: 0, completed: 0, pending: 0, cancelled: 0 };
  const yesterdayBucket = buckets[buckets.length - 2] ?? { day: "", label: "", revenue: 0, orders: 0, completed: 0, pending: 0, cancelled: 0 };

  return { today: todayBucket, yesterday: yesterdayBucket, buckets, days };
}

export async function getMonthlyRevenue(months: number = 12) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
  const prevStart = new Date(start.getFullYear() - 1, start.getMonth(), 1);
  const prevEnd = new Date(now.getFullYear() - 1, now.getMonth() + 1, 0, 23, 59, 59, 999);

  const rows = await db
    .select({
      ym: sql<string>`TO_CHAR(${orders.createdAt}, 'YYYY-MM')`,
      revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      count: count(),
    })
    .from(orders)
    .where(and(
      gte(orders.createdAt, prevStart),
      sql`${orders.createdAt} <= ${prevEnd}`,
      sql`${orders.status} NOT IN ('cancelled', 'failed')`,
    ))
    .groupBy(sql`TO_CHAR(${orders.createdAt}, 'YYYY-MM')`);

  const byKey = new Map<string, { revenue: number; orders: number }>();
  for (const r of rows) {
    byKey.set(String(r.ym), { revenue: Number(r.revenue) || 0, orders: Number(r.count) || 0 });
  }

  const labels: string[] = [];
  const current: number[] = [];
  const previous: number[] = [];
  const currentOrders: number[] = [];
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des"];

  for (let i = 0; i < months; i++) {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const prevKey = `${d.getFullYear() - 1}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    labels.push(monthNames[d.getMonth()]);
    current.push(byKey.get(key)?.revenue ?? 0);
    previous.push(byKey.get(prevKey)?.revenue ?? 0);
    currentOrders.push(byKey.get(key)?.orders ?? 0);
  }

  return { labels, current, previous, currentOrders, months };
}
