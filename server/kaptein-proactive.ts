import { db } from "./db";
import { sql } from "drizzle-orm";
import { storage } from "./storage";
import { logger } from "./logger";

interface DailySummary {
  date: string;
  revenue: number;
  orders: number;
  visitors: number;
  conversions: number;
  conversionRate: number;
  avgOrderValue: number;
  topSource: string;
  articlesPublished: number;
  trackingSuccessRate: number;
}

export async function generateDailySummary(): Promise<DailySummary> {
  const now = new Date();
  const summary: DailySummary = {
    date: now.toISOString().split("T")[0],
    revenue: 0,
    orders: 0,
    visitors: 0,
    conversions: 0,
    conversionRate: 0,
    avgOrderValue: 0,
    topSource: "direct",
    articlesPublished: 0,
    trackingSuccessRate: 0,
  };

  try {
    const [orderStats] = (await db.execute(sql`
      SELECT COUNT(*)::int as total,
        COALESCE(SUM(CASE WHEN status='completed' THEN total::numeric ELSE 0 END),0)::numeric as revenue,
        COALESCE(AVG(CASE WHEN status='completed' THEN total::numeric END),0)::numeric as aov
      FROM orders WHERE created_at > NOW() - INTERVAL '1 day'
    `)).rows as any[];
    summary.orders = orderStats?.total || 0;
    summary.revenue = Math.round(Number(orderStats?.revenue || 0));
    summary.avgOrderValue = Math.round(Number(orderStats?.aov || 0));
  } catch (e) { logger.warn("kaptein-proactive", "Daily summary: orders query failed"); }

  try {
    const [visitors] = (await db.execute(sql`
      SELECT COUNT(DISTINCT visitor_id)::int as unique_visitors
      FROM page_views WHERE viewed_at > NOW() - INTERVAL '1 day'
    `)).rows as any[];
    summary.visitors = visitors?.unique_visitors || 0;
  } catch (e) { logger.warn("kaptein-proactive", "Daily summary: visitors query failed"); }

  try {
    const [convs] = (await db.execute(sql`
      SELECT COUNT(*)::int as conversions FROM conversions WHERE converted_at > NOW() - INTERVAL '1 day'
    `)).rows as any[];
    summary.conversions = convs?.conversions || 0;
    summary.conversionRate = summary.visitors > 0
      ? Math.round((summary.conversions / summary.visitors) * 10000) / 100
      : 0;
  } catch (e) { logger.warn("kaptein-proactive", "Daily summary: conversions query failed"); }

  try {
    const sources = (await db.execute(sql`
      SELECT COALESCE(utm_source, 'direct') as source, COUNT(*)::int as count
      FROM sessions WHERE created_at > NOW() - INTERVAL '1 day'
      GROUP BY utm_source ORDER BY count DESC LIMIT 1
    `)).rows as any[];
    if (sources.length > 0) summary.topSource = sources[0].source;
  } catch (e) { logger.warn("kaptein-proactive", "Daily summary: sources query failed"); }

  try {
    const [articles] = (await db.execute(sql`
      SELECT COUNT(*)::int as count FROM articles
      WHERE status = 'published' AND published_at > NOW() - INTERVAL '1 day'
    `)).rows as any[];
    summary.articlesPublished = articles?.count || 0;
  } catch (e) { logger.warn("kaptein-proactive", "Daily summary: articles query failed"); }

  try {
    const [tracking] = (await db.execute(sql`
      SELECT COUNT(*)::int as total, COUNT(*) FILTER (WHERE success = true)::int as succeeded
      FROM fb_event_log WHERE created_at > NOW() - INTERVAL '1 day'
    `)).rows as any[];
    const total = tracking?.total || 0;
    const succeeded = tracking?.succeeded || 0;
    summary.trackingSuccessRate = total > 0 ? Math.round((succeeded / total) * 1000) / 10 : 100;
  } catch (e) { logger.warn("kaptein-proactive", "Daily summary: tracking query failed"); }

  await storage.createAiContextSnapshot("daily_summary", summary as unknown as Record<string, unknown>);
  logger.info("kaptein-proactive", "Daily summary generated");

  return summary;
}

export async function checkForAnomalies(): Promise<void> {
  try {
    const [stats30d] = (await db.execute(sql`
      SELECT
        AVG(daily_orders)::numeric as avg_orders,
        STDDEV(daily_orders)::numeric as stddev_orders,
        AVG(daily_revenue)::numeric as avg_revenue,
        STDDEV(daily_revenue)::numeric as stddev_revenue
      FROM (
        SELECT DATE(created_at) as day,
          COUNT(*)::numeric as daily_orders,
          COALESCE(SUM(total::numeric),0) as daily_revenue
        FROM orders
        WHERE created_at > NOW() - INTERVAL '30 days'
        GROUP BY DATE(created_at)
      ) daily
    `)).rows as any[];

    if (!stats30d) return;

    const avgOrders = Number(stats30d.avg_orders || 0);
    const stddevOrders = Number(stats30d.stddev_orders || 0);
    const avgRevenue = Number(stats30d.avg_revenue || 0);
    const stddevRevenue = Number(stats30d.stddev_revenue || 0);

    const [today] = (await db.execute(sql`
      SELECT COUNT(*)::int as orders,
        COALESCE(SUM(total::numeric),0)::numeric as revenue
      FROM orders WHERE created_at > NOW() - INTERVAL '1 day'
    `)).rows as any[];

    const todayOrders = today?.orders || 0;
    const todayRevenue = Number(today?.revenue || 0);

    if (stddevOrders > 0 && Math.abs(todayOrders - avgOrders) > 2 * stddevOrders) {
      const direction = todayOrders > avgOrders ? "høyere" : "lavere";
      await storage.createAiReminder({
        title: `Anomali: Ordrer er ${direction} enn normalt`,
        description: `I dag: ${todayOrders} ordrer vs. gjennomsnitt ${Math.round(avgOrders)}. Avvik: >2 standardavvik.`,
        dueAt: new Date(),
        status: "pending",
        actionType: "investigate_anomaly",
        actionPayload: { type: "orders", today: todayOrders, avg: avgOrders },
        createdBy: "ai",
      });
      logger.info("kaptein-proactive", "Anomaly detected: orders", { todayOrders, avgOrders, stddevOrders });
    }

    if (stddevRevenue > 0 && Math.abs(todayRevenue - avgRevenue) > 2 * stddevRevenue) {
      const direction = todayRevenue > avgRevenue ? "høyere" : "lavere";
      await storage.createAiReminder({
        title: `Anomali: Omsetning er ${direction} enn normalt`,
        description: `I dag: ${Math.round(todayRevenue)} kr vs. gjennomsnitt ${Math.round(avgRevenue)} kr.`,
        dueAt: new Date(),
        status: "pending",
        actionType: "investigate_anomaly",
        actionPayload: { type: "revenue", today: todayRevenue, avg: avgRevenue },
        createdBy: "ai",
      });
    }

    const [trackingHealth] = (await db.execute(sql`
      SELECT COUNT(*)::int as total, COUNT(*) FILTER (WHERE success = true)::int as succeeded
      FROM fb_event_log WHERE created_at > NOW() - INTERVAL '6 hours'
    `)).rows as any[];
    const total = trackingHealth?.total || 0;
    const succeeded = trackingHealth?.succeeded || 0;
    const successRate = total > 0 ? (succeeded / total) * 100 : 100;

    if (total > 10 && successRate < 90) {
      await storage.createAiReminder({
        title: "Sporings-feil: Suksessrate under 90%",
        description: `FB CAPI suksessrate siste 6h: ${Math.round(successRate)}% (${succeeded}/${total} events)`,
        dueAt: new Date(),
        status: "pending",
        actionType: "investigate_anomaly",
        actionPayload: { type: "tracking", successRate, total, succeeded },
        createdBy: "ai",
      });
    }

  } catch (e: any) {
    logger.warn("kaptein-proactive", "Anomaly check failed", { error: e.message });
  }
}

export async function createFollowUpReminder(
  type: "experiment_created" | "campaign_launched" | "sync_failed",
  details: Record<string, unknown>
): Promise<void> {
  const reminderMap: Record<string, { title: string; days: number; actionType: string }> = {
    experiment_created: {
      title: `Sjekk resultater: ${details.name || "Eksperiment"}`,
      days: 7,
      actionType: "check_experiment",
    },
    campaign_launched: {
      title: `Evaluer ROAS: ${details.name || "Kampanje"}`,
      days: 3,
      actionType: "check_campaign_roas",
    },
    sync_failed: {
      title: "Verifiser WooCommerce-synk",
      days: 0,
      actionType: "sync_woocommerce",
    },
  };

  const config = reminderMap[type];
  if (!config) return;

  const dueAt = new Date();
  dueAt.setDate(dueAt.getDate() + config.days);

  await storage.createAiReminder({
    title: config.title,
    description: JSON.stringify(details),
    dueAt,
    status: "pending",
    actionType: config.actionType,
    actionPayload: details as any,
    createdBy: "ai",
  });

  logger.info("kaptein-proactive", "Follow-up reminder created", { type, title: config.title });
}
