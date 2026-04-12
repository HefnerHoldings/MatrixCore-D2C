import { db } from "../db";
import { pageViews, sessions, conversions, funnelEvents, dashboardSettings } from "@shared/schema";
import { eq, gte, and, sql, desc, count, inArray } from "drizzle-orm";
import { storage } from "../storage";

export async function getSourceAttribution(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const sourceSessionData = await db
    .select({
      source: sql<string>`COALESCE(NULLIF(${sessions.utmSource}, ''), 
        CASE WHEN ${sessions.referrer} IS NOT NULL AND ${sessions.referrer} != '' THEN 'referral' ELSE 'direct' END)`,
      medium: sql<string>`COALESCE(NULLIF(${sessions.utmMedium}, ''), 'none')`,
      sessionCount: count(),
      uniqueVisitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
    })
    .from(sessions)
    .where(gte(sessions.firstSeen, startDate))
    .groupBy(
      sql`COALESCE(NULLIF(${sessions.utmSource}, ''), 
        CASE WHEN ${sessions.referrer} IS NOT NULL AND ${sessions.referrer} != '' THEN 'referral' ELSE 'direct' END)`,
      sql`COALESCE(NULLIF(${sessions.utmMedium}, ''), 'none')`
    )
    .orderBy(desc(count()));

  const ordersBySource = await db
    .select({
      source: sql<string>`COALESCE(NULLIF(o.utm_source, ''), 
        CASE WHEN o.referrer IS NOT NULL AND o.referrer != '' THEN 'referral' ELSE 'direct' END)`,
      orderCount: count(),
      totalRevenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
      avgOrderValue: sql<number>`COALESCE(AVG(o.order_value), 0)`,
    })
    .from(sql`orders o`)
    .where(sql`o.created_at >= ${startDate}`)
    .groupBy(sql`COALESCE(NULLIF(o.utm_source, ''), 
        CASE WHEN o.referrer IS NOT NULL AND o.referrer != '' THEN 'referral' ELSE 'direct' END)`);

  const settingsRow = await db.select().from(dashboardSettings).where(eq(dashboardSettings.key, "conversion_events")).limit(1);
  const conversionSteps: string[] = settingsRow.length > 0 ? (settingsRow[0].value as string[]) : ["checkout_start", "checkout_complete"];

  const funnelBySource = await db
    .select({
      source: sql<string>`COALESCE(NULLIF(${funnelEvents.utmSource}, ''), 'direct')`,
      step: funnelEvents.step,
      stepCount: count(),
    })
    .from(funnelEvents)
    .where(and(
      gte(funnelEvents.createdAt, startDate),
      inArray(funnelEvents.step, conversionSteps)
    ))
    .groupBy(sql`COALESCE(NULLIF(${funnelEvents.utmSource}, ''), 'direct')`, funnelEvents.step);

  const conversionsBySource = await db
    .select({
      source: sql<string>`COALESCE(NULLIF(${conversions.utmSource}, ''), 'direct')`,
      convCount: count(),
      revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
    })
    .from(conversions)
    .where(gte(conversions.createdAt, startDate))
    .groupBy(sql`COALESCE(NULLIF(${conversions.utmSource}, ''), 'direct')`);

  const funnelBreakdownMap = new Map<string, Record<string, number>>();
  for (const row of funnelBySource) {
    const src = String(row.source);
    if (!funnelBreakdownMap.has(src)) funnelBreakdownMap.set(src, {});
    funnelBreakdownMap.get(src)![String(row.step)] = Number(row.stepCount);
  }

  const orderMap = new Map(ordersBySource.map(o => [String(o.source), {
    orders: Number(o.orderCount),
    revenue: Number(o.totalRevenue),
    avgOrderValue: Math.round(Number(o.avgOrderValue)),
  }]));

  const convMap = new Map(conversionsBySource.map(c => [String(c.source), {
    conversions: Number(c.convCount),
    convRevenue: Number(c.revenue),
  }]));

  const deviceBreakdown = await db
    .select({
      device: sql<string>`COALESCE(NULLIF(${sessions.device}, ''), 'unknown')`,
      sessionCount: count(),
    })
    .from(sessions)
    .where(gte(sessions.firstSeen, startDate))
    .groupBy(sql`COALESCE(NULLIF(${sessions.device}, ''), 'unknown')`)
    .orderBy(desc(count()));

  const browserBreakdown = await db
    .select({
      browser: sql<string>`COALESCE(NULLIF(${sessions.browser}, ''), 'unknown')`,
      sessionCount: count(),
    })
    .from(sessions)
    .where(gte(sessions.firstSeen, startDate))
    .groupBy(sql`COALESCE(NULLIF(${sessions.browser}, ''), 'unknown')`)
    .orderBy(desc(count()));

  const result = sourceSessionData.map(s => {
    const src = String(s.source);
    const ord = orderMap.get(src) || { orders: 0, revenue: 0, avgOrderValue: 0 };
    const conv = convMap.get(src) || { conversions: 0, convRevenue: 0 };
    const sessCount = Number(s.sessionCount);
    const funnelTotal = funnelBreakdownMap.get(src) || {};
    const funnelConvCount = Object.values(funnelTotal).reduce((a, b) => a + b, 0);
    const totalConv = conv.conversions + funnelConvCount;
    return {
      source: src,
      medium: String(s.medium),
      sessions: sessCount,
      uniqueVisitors: Number(s.uniqueVisitors),
      conversions: totalConv,
      conversionRate: sessCount > 0 ? Math.round((totalConv / sessCount) * 10000) / 100 : 0,
      orders: ord.orders,
      revenue: ord.revenue,
      avgOrderValue: ord.avgOrderValue,
      conversionBreakdown: {
        ...funnelTotal,
        ...(conv.conversions > 0 ? { purchase: conv.conversions } : {}),
      },
    };
  });

  return {
    sources: result,
    deviceBreakdown: deviceBreakdown.map(d => ({ device: String(d.device), sessions: Number(d.sessionCount) })),
    browserBreakdown: browserBreakdown.map(b => ({ browser: String(b.browser), sessions: Number(b.sessionCount) })),
  };
}

export async function getRetention(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const repurchaseData = await db
    .select({
      phone: sql<string>`o.phone`,
      orderCount: count(),
      totalRevenue: sql<number>`SUM(o.order_value)`,
      firstOrder: sql<string>`MIN(o.created_at)::text`,
      lastOrder: sql<string>`MAX(o.created_at)::text`,
      avgDaysBetween: sql<number>`CASE WHEN COUNT(*) > 1 THEN
        EXTRACT(EPOCH FROM (MAX(o.created_at) - MIN(o.created_at))) / (COUNT(*) - 1) / 86400
      ELSE NULL END`,
    })
    .from(sql`orders o`)
    .where(sql`o.created_at >= ${startDate} AND o.phone IS NOT NULL AND o.phone != ''`)
    .groupBy(sql`o.phone`);

  const totalCustomers = repurchaseData.length;
  const repeatCustomers = repurchaseData.filter(r => Number(r.orderCount) > 1).length;
  const avgOrdersPerCustomer = totalCustomers > 0 ? repurchaseData.reduce((s, r) => s + Number(r.orderCount), 0) / totalCustomers : 0;
  const avgDaysBetweenOrders = repurchaseData
    .filter(r => r.avgDaysBetween !== null)
    .reduce((s, r, _, arr) => s + Number(r.avgDaysBetween) / arr.length, 0);

  const monthlyRetention = await db
    .select({
      month: sql<string>`TO_CHAR(DATE_TRUNC('month', o.created_at), 'YYYY-MM')`,
      newCustomers: sql<number>`COUNT(DISTINCT CASE WHEN first_orders.first_month = DATE_TRUNC('month', o.created_at) THEN o.phone END)`,
      returningCustomers: sql<number>`COUNT(DISTINCT CASE WHEN first_orders.first_month < DATE_TRUNC('month', o.created_at) THEN o.phone END)`,
      totalOrders: count(),
      revenue: sql<number>`SUM(o.order_value)`,
    })
    .from(sql`orders o
      JOIN (SELECT phone, DATE_TRUNC('month', MIN(created_at)) as first_month FROM orders WHERE phone IS NOT NULL GROUP BY phone) first_orders
      ON o.phone = first_orders.phone`)
    .where(sql`o.created_at >= ${startDate}`)
    .groupBy(sql`DATE_TRUNC('month', o.created_at)`)
    .orderBy(sql`DATE_TRUNC('month', o.created_at)`);

  const seasonalData = await db
    .select({
      dayOfWeek: sql<number>`EXTRACT(DOW FROM o.created_at)`,
      hourOfDay: sql<number>`EXTRACT(HOUR FROM o.created_at)`,
      orderCount: count(),
      revenue: sql<number>`SUM(o.order_value)`,
    })
    .from(sql`orders o`)
    .where(sql`o.created_at >= ${startDate}`)
    .groupBy(sql`EXTRACT(DOW FROM o.created_at)`, sql`EXTRACT(HOUR FROM o.created_at)`)
    .orderBy(sql`EXTRACT(DOW FROM o.created_at)`, sql`EXTRACT(HOUR FROM o.created_at)`);

  return {
    summary: {
      totalCustomers,
      repeatCustomers,
      repeatRate: totalCustomers > 0 ? Math.round((repeatCustomers / totalCustomers) * 10000) / 100 : 0,
      avgOrdersPerCustomer: Math.round(avgOrdersPerCustomer * 10) / 10,
      avgDaysBetweenOrders: Math.round(avgDaysBetweenOrders),
    },
    monthlyRetention: monthlyRetention.map(m => ({
      month: m.month,
      newCustomers: Number(m.newCustomers),
      returningCustomers: Number(m.returningCustomers),
      orders: Number(m.totalOrders),
      revenue: Number(m.revenue),
    })),
    seasonal: seasonalData.map(s => ({
      dayOfWeek: Number(s.dayOfWeek),
      hour: Number(s.hourOfDay),
      orders: Number(s.orderCount),
      revenue: Number(s.revenue),
    })),
    topCustomers: repurchaseData
      .sort((a, b) => Number(b.totalRevenue) - Number(a.totalRevenue))
      .slice(0, 10)
      .map(c => ({
        phone: String(c.phone).replace(/(\d{2})\d{4}(\d{2})/, "$1****$2"),
        orders: Number(c.orderCount),
        revenue: Number(c.totalRevenue),
        firstOrder: c.firstOrder,
        lastOrder: c.lastOrder,
        avgDaysBetween: c.avgDaysBetween ? Math.round(Number(c.avgDaysBetween)) : null,
      })),
  };
}

export async function getCustomerIntelligence() {
  const lookalike = await db
    .select({
      device: sql<string>`COALESCE(vp.device_type, 'ukjent')`,
      os: sql<string>`COALESCE(vp.os, 'ukjent')`,
      browser: sql<string>`COALESCE(vp.browser_name, 'ukjent')`,
      country: sql<string>`COALESCE(vp.ip_country, 'ukjent')`,
      city: sql<string>`COALESCE(vp.ip_city, 'ukjent')`,
      source: sql<string>`COALESCE(s.utm_source, 'direct')`,
      avgPagesBeforePurchase: sql<number>`AVG(page_counts.page_count)`,
      avgTimeOnSite: sql<number>`AVG(EXTRACT(EPOCH FROM (o.created_at - s.first_seen)))`,
      customerCount: sql<number>`COUNT(DISTINCT o.phone)`,
    })
    .from(sql`orders o
      JOIN sessions s ON o.session_id = s.id
      LEFT JOIN visitor_profiles vp ON o.visitor_id = vp.visitor_id
      LEFT JOIN (
        SELECT visitor_id, COUNT(*) as page_count FROM page_views GROUP BY visitor_id
      ) page_counts ON o.visitor_id = page_counts.visitor_id`)
    .where(sql`o.order_value > 0`)
    .groupBy(sql`vp.device_type, vp.os, vp.browser_name, vp.ip_country, vp.ip_city, s.utm_source`)
    .orderBy(desc(sql`COUNT(DISTINCT o.phone)`));

  const rfmSegments = await db
    .select({
      segment: sql<string>`CASE
        WHEN COUNT(*) >= 3 AND MAX(o.created_at) > NOW() - INTERVAL '30 days' THEN 'Champions'
        WHEN COUNT(*) >= 2 AND MAX(o.created_at) > NOW() - INTERVAL '60 days' THEN 'Lojale'
        WHEN COUNT(*) = 1 AND MAX(o.created_at) > NOW() - INTERVAL '30 days' THEN 'Nye'
        WHEN MAX(o.created_at) > NOW() - INTERVAL '90 days' THEN 'I fare'
        ELSE 'Tapte'
      END`,
      customerCount: sql<number>`COUNT(DISTINCT o.phone)`,
      avgRevenue: sql<number>`AVG(total_rev.rev)`,
      avgOrders: sql<number>`AVG(total_rev.cnt)`,
    })
    .from(sql`orders o
      JOIN (SELECT phone, SUM(order_value) as rev, COUNT(*) as cnt FROM orders WHERE phone IS NOT NULL GROUP BY phone) total_rev
      ON o.phone = total_rev.phone`)
    .where(sql`o.phone IS NOT NULL AND o.phone != ''`)
    .groupBy(sql`CASE
        WHEN COUNT(*) >= 3 AND MAX(o.created_at) > NOW() - INTERVAL '30 days' THEN 'Champions'
        WHEN COUNT(*) >= 2 AND MAX(o.created_at) > NOW() - INTERVAL '60 days' THEN 'Lojale'
        WHEN COUNT(*) = 1 AND MAX(o.created_at) > NOW() - INTERVAL '30 days' THEN 'Nye'
        WHEN MAX(o.created_at) > NOW() - INTERVAL '90 days' THEN 'I fare'
        ELSE 'Tapte'
      END`);

  return {
    lookalike: lookalike.slice(0, 15).map(l => ({
      device: l.device,
      os: l.os,
      browser: l.browser,
      country: l.country,
      city: l.city,
      source: l.source,
      avgPages: Math.round(Number(l.avgPagesBeforePurchase) || 0),
      avgTimeOnSite: Math.round(Number(l.avgTimeOnSite) || 0),
      customers: Number(l.customerCount),
    })),
    rfmSegments: rfmSegments.map(r => ({
      segment: r.segment,
      customers: Number(r.customerCount),
      avgRevenue: Math.round(Number(r.avgRevenue) || 0),
      avgOrders: Math.round(Number(r.avgOrders) * 10) / 10,
    })),
  };
}

export async function getDemographics(days: number) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const deviceData = await db.select({
    device: sql<string>`CASE
      WHEN vp.device_brand IS NOT NULL AND vp.device_brand != '' THEN 'Mobil'
      WHEN vp.screen_width < 768 THEN 'Mobil'
      WHEN vp.screen_width < 1024 THEN 'Nettbrett'
      ELSE 'Desktop'
    END`,
    visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
  }).from(sql`visitor_profiles vp`)
    .where(sql`vp.created_at >= ${startDate}`)
    .groupBy(sql`CASE
      WHEN vp.device_brand IS NOT NULL AND vp.device_brand != '' THEN 'Mobil'
      WHEN vp.screen_width < 768 THEN 'Mobil'
      WHEN vp.screen_width < 1024 THEN 'Nettbrett'
      ELSE 'Desktop'
    END`);

  const osData = await db.select({
    os: sql<string>`COALESCE(NULLIF(vp.os, ''), 'Ukjent')`,
    visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
  }).from(sql`visitor_profiles vp`)
    .where(sql`vp.created_at >= ${startDate}`)
    .groupBy(sql`vp.os`)
    .orderBy(desc(sql`COUNT(DISTINCT vp.visitor_id)`));

  const browserData = await db.select({
    browser: sql<string>`COALESCE(NULLIF(vp.browser_name, ''), 'Ukjent')`,
    visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
  }).from(sql`visitor_profiles vp`)
    .where(sql`vp.created_at >= ${startDate}`)
    .groupBy(sql`vp.browser_name`)
    .orderBy(desc(sql`COUNT(DISTINCT vp.visitor_id)`));

  const geoWithCoords = await db.select({
    city: sql<string>`COALESCE(NULLIF(vp.ip_city, ''), 'Ukjent')`,
    region: sql<string>`COALESCE(NULLIF(vp.ip_region, ''), 'Ukjent')`,
    country: sql<string>`COALESCE(NULLIF(vp.ip_country, ''), 'NO')`,
    lat: sql<number>`AVG(vp.ip_lat)`,
    lon: sql<number>`AVG(vp.ip_lon)`,
    visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
    sessions: count(),
  }).from(sql`visitor_profiles vp`)
    .where(sql`vp.created_at >= ${startDate} AND vp.ip_city IS NOT NULL AND vp.ip_city != '' AND vp.ip_lat IS NOT NULL`)
    .groupBy(sql`vp.ip_city, vp.ip_region, vp.ip_country`)
    .orderBy(desc(sql`COUNT(DISTINCT vp.visitor_id)`));

  const trafficSources = await db.select({
    source: sql<string>`COALESCE(NULLIF(s.utm_source, ''), 'direct')`,
    visitors: sql<number>`COUNT(DISTINCT s.visitor_id)`,
    sessions: sql<number>`COUNT(DISTINCT s.id)`,
    orders: sql<number>`COUNT(DISTINCT CASE WHEN o.id IS NOT NULL THEN o.id END)`,
    revenue: sql<number>`COALESCE(SUM(DISTINCT o.order_value), 0)`,
  }).from(sql`sessions s LEFT JOIN orders o ON s.id = o.session_id`)
    .where(sql`s.first_seen >= ${startDate}`)
    .groupBy(sql`s.utm_source`)
    .orderBy(desc(sql`COUNT(DISTINCT s.visitor_id)`));

  const hourlyActivity = await db.select({
    hour: sql<number>`EXTRACT(HOUR FROM pv.created_at)`,
    views: count(),
  }).from(sql`page_views pv`)
    .where(sql`pv.created_at >= ${startDate}`)
    .groupBy(sql`EXTRACT(HOUR FROM pv.created_at)`)
    .orderBy(sql`EXTRACT(HOUR FROM pv.created_at)`);

  return {
    devices: deviceData.map(d => ({ name: d.device, value: Number(d.visitors) })),
    os: osData.slice(0, 6).map(o => ({ name: o.os, value: Number(o.visitors) })),
    browsers: browserData.slice(0, 6).map(b => ({ name: b.browser, value: Number(b.visitors) })),
    geoPoints: geoWithCoords.map(g => ({
      city: g.city, region: g.region, country: g.country,
      lat: Number(g.lat), lon: Number(g.lon),
      visitors: Number(g.visitors), sessions: Number(g.sessions),
    })),
    trafficSources: trafficSources.map(t => ({
      source: t.source, visitors: Number(t.visitors), sessions: Number(t.sessions),
      orders: Number(t.orders), revenue: Number(t.revenue),
    })),
    hourlyActivity: hourlyActivity.map(h => ({
      hour: Number(h.hour), views: Number(h.views),
    })),
  };
}

export async function getOrderJourney(orderId: string) {
  const order = await storage.getOrderById(orderId);
  if (!order) {
    return null;
  }

  let customerPageViews: any[] = [];
  let customerFunnelEvents: any[] = [];
  let session = null;
  let timeToConvert: number | null = null;

  if (order.visitorId) {
    customerPageViews = await db
      .select()
      .from(pageViews)
      .where(eq(pageViews.visitorId, order.visitorId))
      .orderBy(pageViews.createdAt);

    customerFunnelEvents = await db
      .select()
      .from(funnelEvents)
      .where(eq(funnelEvents.visitorId, order.visitorId))
      .orderBy(funnelEvents.createdAt);

    if (order.sessionId) {
      session = await storage.getSession(order.sessionId);
    } else {
      session = await storage.getSessionByVisitorId(order.visitorId);
    }

    if (customerPageViews.length > 0) {
      const firstPageView = customerPageViews[0];
      timeToConvert = order.createdAt.getTime() - firstPageView.createdAt.getTime();
    }
  }

  return {
    order,
    pageViews: customerPageViews,
    funnelEvents: customerFunnelEvents,
    session: session || null,
    timeToConvert,
  };
}
