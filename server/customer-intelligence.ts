import { db } from "./db";
import { customerHistory } from "@shared/schema";
import { eq, desc } from "drizzle-orm";
import type { CustomerHistory } from "@shared/schema";

const WOOCOMMERCE_URL = process.env.WOOCOMMERCE_URL || "https://royaltan.no";
const CONSUMER_KEY = process.env.WOOCOMMERCE_CONSUMER_KEY;
const CONSUMER_SECRET = process.env.WOOCOMMERCE_CONSUMER_SECRET;

interface WooOrder {
  id: number;
  status: string;
  total: string;
  date_created_gmt: string;
  billing: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
  };
}

interface WooSubscription {
  id: number;
  status: string;
  start_date_gmt: string;
  cancelled_date_gmt: string | null;
  billing: {
    phone: string;
    email: string;
    first_name: string;
    last_name: string;
  };
}

interface CustomerAggregate {
  phone: string;
  email: string;
  firstName: string;
  lastName: string;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  refundedOrders: number;
  failedOrders: number;
  totalSpent: number;
  firstOrderDate: Date | null;
  lastOrderDate: Date | null;
  subscriptionStatus: string | null;
  subscriptionCancelCount: number;
  subscriptionRestartCount: number;
  shortestSubscriptionDays: number | null;
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits || digits.length < 8) return "";
  return digits.startsWith("47") ? digits : `47${digits}`;
}

async function wooApiFetch(endpoint: string): Promise<any> {
  if (!CONSUMER_KEY || !CONSUMER_SECRET) {
    throw new Error("WooCommerce API credentials not configured");
  }
  const auth = Buffer.from(`${CONSUMER_KEY}:${CONSUMER_SECRET}`).toString("base64");
  const response = await fetch(`${WOOCOMMERCE_URL}/wp-json/wc/v3${endpoint}`, {
    headers: {
      "Authorization": `Basic ${auth}`,
      "Content-Type": "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`WooCommerce API error: ${response.status}`);
  }
  return response.json();
}

async function fetchAllWooOrders(since?: Date): Promise<WooOrder[]> {
  const allOrders: WooOrder[] = [];
  let page = 1;
  const perPage = 100;

  while (true) {
    let endpoint = `/orders?per_page=${perPage}&page=${page}&orderby=date&order=asc`;
    if (since) {
      endpoint += `&after=${since.toISOString()}`;
    }
    try {
      const orders: WooOrder[] = await wooApiFetch(endpoint);
      if (!orders || orders.length === 0) break;
      allOrders.push(...orders);
      if (orders.length < perPage) break;
      page++;
    } catch (err) {
      console.error(`[CustomerIntelligence] Error fetching orders page ${page}:`, err);
      break;
    }
  }
  return allOrders;
}

let _subscriptions404Warned = false;

async function fetchAllWooSubscriptions(): Promise<WooSubscription[]> {
  const allSubs: WooSubscription[] = [];
  let page = 1;
  const perPage = 100;

  while (true) {
    try {
      const subs: WooSubscription[] = await wooApiFetch(`/subscriptions?per_page=${perPage}&page=${page}`);
      if (!subs || subs.length === 0) break;
      allSubs.push(...subs);
      if (subs.length < perPage) break;
      page++;
    } catch (err: any) {
      const is404 = typeof err?.message === "string" && err.message.includes("404");
      if (is404) {
        if (!_subscriptions404Warned) {
          console.warn("[CustomerIntelligence] WooCommerce subscriptions endpoint not available (404) — subscriptions plugin may not be installed. Skipping.");
          _subscriptions404Warned = true;
        }
      } else {
        console.error(`[CustomerIntelligence] Error fetching subscriptions page ${page}:`, err);
      }
      break;
    }
  }
  return allSubs;
}

function aggregateCustomers(orders: WooOrder[], subscriptions: WooSubscription[]): Map<string, CustomerAggregate> {
  const map = new Map<string, CustomerAggregate>();

  for (const order of orders) {
    const phone = normalizePhone(order.billing?.phone || "");
    if (!phone) continue;

    let agg = map.get(phone);
    if (!agg) {
      agg = {
        phone,
        email: order.billing?.email || "",
        firstName: order.billing?.first_name || "",
        lastName: order.billing?.last_name || "",
        totalOrders: 0,
        completedOrders: 0,
        cancelledOrders: 0,
        refundedOrders: 0,
        failedOrders: 0,
        totalSpent: 0,
        firstOrderDate: null,
        lastOrderDate: null,
        subscriptionStatus: null,
        subscriptionCancelCount: 0,
        subscriptionRestartCount: 0,
        shortestSubscriptionDays: null,
      };
      map.set(phone, agg);
    }

    agg.totalOrders++;
    const orderDate = new Date(order.date_created_gmt);
    if (!agg.firstOrderDate || orderDate < agg.firstOrderDate) agg.firstOrderDate = orderDate;
    if (!agg.lastOrderDate || orderDate > agg.lastOrderDate) agg.lastOrderDate = orderDate;

    const status = order.status;
    const excludedStatuses = ["cancelled", "refunded", "failed", "fraud_held", "woo_failed", "woo_failed_permanent"];
    if (excludedStatuses.includes(status)) {
      if (status === "cancelled") agg.cancelledOrders++;
      else if (status === "refunded") agg.refundedOrders++;
      else agg.failedOrders++;
    } else {
      agg.completedOrders++;
      agg.totalSpent += Math.round(parseFloat(order.total || "0"));
    }

    if (order.billing?.email) agg.email = order.billing.email;
    if (order.billing?.first_name) agg.firstName = order.billing.first_name;
    if (order.billing?.last_name) agg.lastName = order.billing.last_name;
  }

  const subsByPhone = new Map<string, WooSubscription[]>();
  for (const sub of subscriptions) {
    const phone = normalizePhone(sub.billing?.phone || "");
    if (!phone) continue;
    const list = subsByPhone.get(phone) || [];
    list.push(sub);
    subsByPhone.set(phone, list);
  }

  for (const [phone, subs] of subsByPhone) {
    let agg = map.get(phone);
    if (!agg) {
      agg = {
        phone,
        email: subs[0].billing?.email || "",
        firstName: subs[0].billing?.first_name || "",
        lastName: subs[0].billing?.last_name || "",
        totalOrders: 0,
        completedOrders: 0,
        cancelledOrders: 0,
        refundedOrders: 0,
        failedOrders: 0,
        totalSpent: 0,
        firstOrderDate: null,
        lastOrderDate: null,
        subscriptionStatus: null,
        subscriptionCancelCount: 0,
        subscriptionRestartCount: 0,
        shortestSubscriptionDays: null,
      };
      map.set(phone, agg);
    }

    let cancelCount = 0;
    let restartCount = 0;
    let shortestDays: number | null = null;
    let latestStatus: string | null = null;
    let prevWasCancelled = false;

    const sorted = [...subs].sort((a, b) =>
      new Date(a.start_date_gmt).getTime() - new Date(b.start_date_gmt).getTime()
    );

    for (const sub of sorted) {
      latestStatus = sub.status;
      if (sub.status === "cancelled" || sub.status === "expired") {
        cancelCount++;
        if (sub.cancelled_date_gmt && sub.cancelled_date_gmt !== "0000-00-00 00:00:00") {
          const startDate = new Date(sub.start_date_gmt);
          const cancelDate = new Date(sub.cancelled_date_gmt);
          const days = Math.floor((cancelDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
          if (shortestDays === null || days < shortestDays) shortestDays = days;
        }
        prevWasCancelled = true;
      } else if (sub.status === "active" && prevWasCancelled) {
        restartCount++;
        prevWasCancelled = false;
      } else {
        prevWasCancelled = false;
      }
    }

    agg.subscriptionStatus = latestStatus;
    agg.subscriptionCancelCount = cancelCount;
    agg.subscriptionRestartCount = restartCount;
    agg.shortestSubscriptionDays = shortestDays;
  }

  return map;
}

export interface RiskAssessment {
  score: number;
  level: "low" | "medium" | "high" | "critical";
  flags: string[];
}

export function scoreCustomerRisk(agg: CustomerAggregate): RiskAssessment {
  let score = 0;
  const flags: string[] = [];

  const cancellationRate = agg.totalOrders > 0
    ? Math.round(((agg.cancelledOrders + agg.refundedOrders) / agg.totalOrders) * 100)
    : 0;

  if (cancellationRate >= 75) {
    score += 50;
    flags.push(`${cancellationRate}% kanselleringsrate`);
  } else if (cancellationRate >= 50) {
    score += 30;
    flags.push(`${cancellationRate}% kanselleringsrate`);
  }

  if (agg.cancelledOrders >= 5) {
    score += 40;
    flags.push(`${agg.cancelledOrders} kansellerte ordrer`);
  } else if (agg.cancelledOrders >= 3) {
    score += 20;
    flags.push(`${agg.cancelledOrders} kansellerte ordrer`);
  }

  if (agg.refundedOrders > 0) {
    const pts = Math.min(agg.refundedOrders * 15, 45);
    score += pts;
    flags.push(`${agg.refundedOrders} refunderte ordrer`);
  }

  if (agg.failedOrders > 0) {
    const pts = Math.min(agg.failedOrders * 10, 30);
    score += pts;
    flags.push(`${agg.failedOrders} mislykkede betalinger`);
  }

  if (agg.shortestSubscriptionDays !== null && agg.shortestSubscriptionDays <= 14) {
    score += 25;
    flags.push(`Abonnement kansellert etter ${agg.shortestSubscriptionDays} dager`);
  }

  if (agg.subscriptionRestartCount >= 2) {
    score += 35;
    flags.push(`${agg.subscriptionRestartCount} ganger startet og kansellert abonnement`);
  }

  if (agg.totalOrders >= 3 && agg.completedOrders === 0) {
    score += 20;
    flags.push("Ingen fullførte ordrer");
  }

  if (agg.totalOrders >= 5 && agg.completedOrders > 0 && agg.completedOrders / agg.totalOrders < 0.3) {
    score += 25;
    flags.push("Høyt ordrevolum, lav fullføringsrate");
  }

  if (agg.firstOrderDate && agg.lastOrderDate && agg.cancelledOrders > 0) {
    const lifetimeDays = Math.max(1, Math.floor((agg.lastOrderDate.getTime() - agg.firstOrderDate.getTime()) / (1000 * 60 * 60 * 24)));
    if (lifetimeDays < 30 && agg.cancelledOrders >= 2) {
      score += 15;
      flags.push(`Kort kundeforhold (${lifetimeDays} dager) med kanselleringer`);
    }
  }

  score = Math.min(score, 100);

  let level: RiskAssessment["level"] = "low";
  if (score >= 61) level = "critical";
  else if (score >= 41) level = "high";
  else if (score >= 21) level = "medium";

  return { score, level, flags };
}

export async function syncCustomerHistory(incremental = false): Promise<{
  total: number;
  newCustomers: number;
  updated: number;
  highRisk: number;
  criticalRisk: number;
}> {
  console.log(`[CustomerIntelligence] Starting ${incremental ? "incremental" : "full"} sync...`);

  if (incremental) {
    const since = new Date();
    since.setHours(since.getHours() - 25);
    const recentOrders = await fetchAllWooOrders(since);
    console.log(`[CustomerIntelligence] Incremental: ${recentOrders.length} recent orders`);

    const phonesAffected = new Set<string>();
    for (const order of recentOrders) {
      const phone = normalizePhone(order.billing?.phone || "");
      if (phone) phonesAffected.add(phone);
    }

    if (phonesAffected.size === 0) {
      console.log("[CustomerIntelligence] Incremental: no affected customers");
      return { total: 0, newCustomers: 0, updated: 0, highRisk: 0, criticalRisk: 0 };
    }

    const allOrders = await fetchAllWooOrders();
    let subscriptions: WooSubscription[] = [];
    try { subscriptions = await fetchAllWooSubscriptions(); } catch {}

    const affectedOrders = allOrders.filter(o => {
      const phone = normalizePhone(o.billing?.phone || "");
      return phone && phonesAffected.has(phone);
    });

    const aggregated = aggregateCustomers(affectedOrders, subscriptions);
    return processAggregated(aggregated);
  }

  const [orders, subscriptions] = await Promise.all([
    fetchAllWooOrders(),
    fetchAllWooSubscriptions().catch(() => [] as WooSubscription[]),
  ]);

  console.log(`[CustomerIntelligence] Fetched ${orders.length} orders, ${subscriptions.length} subscriptions`);

  const aggregated = aggregateCustomers(orders, subscriptions);
  return processAggregated(aggregated);
}

async function processAggregated(aggregated: Map<string, CustomerAggregate>): Promise<{
  total: number;
  newCustomers: number;
  updated: number;
  highRisk: number;
  criticalRisk: number;
}> {
  let total = 0;
  let newCustomers = 0;
  let updated = 0;
  let highRisk = 0;
  let criticalRisk = 0;

  for (const [phone, agg] of aggregated) {
    const risk = scoreCustomerRisk(agg);
    const cancellationRate = agg.totalOrders > 0
      ? Math.round(((agg.cancelledOrders + agg.refundedOrders) / agg.totalOrders) * 100)
      : 0;

    if (risk.level === "high") highRisk++;
    if (risk.level === "critical") criticalRisk++;

    const values = {
      phone,
      email: agg.email || null,
      firstName: agg.firstName || null,
      lastName: agg.lastName || null,
      totalWooOrders: agg.totalOrders,
      completedOrders: agg.completedOrders,
      cancelledOrders: agg.cancelledOrders,
      refundedOrders: agg.refundedOrders,
      failedOrders: agg.failedOrders,
      totalSpent: agg.totalSpent,
      cancellationRate,
      firstOrderDate: agg.firstOrderDate,
      lastOrderDate: agg.lastOrderDate,
      subscriptionStatus: agg.subscriptionStatus,
      subscriptionCancelCount: agg.subscriptionCancelCount,
      subscriptionRestartCount: agg.subscriptionRestartCount,
      shortestSubscriptionDays: agg.shortestSubscriptionDays,
      riskLevel: risk.level,
      riskScore: risk.score,
      riskFlags: JSON.stringify(risk.flags),
      lastSyncedAt: new Date(),
    };

    const existing = await db.select({ id: customerHistory.id }).from(customerHistory)
      .where(eq(customerHistory.phone, phone)).limit(1);

    if (existing.length > 0) {
      await db.update(customerHistory).set(values).where(eq(customerHistory.phone, phone));
      updated++;
    } else {
      await db.insert(customerHistory).values(values);
      newCustomers++;
    }
    total++;
  }

  console.log(`[CustomerIntelligence] Sync complete: ${total} kunder, ${newCustomers} nye, ${updated} oppdatert, ${highRisk} høyrisiko, ${criticalRisk} kritisk`);

  return { total, newCustomers, updated, highRisk, criticalRisk };
}

export async function getCustomerHistoryByPhone(phone: string): Promise<CustomerHistory | null> {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;

  const phoneVariants = [normalized, phone, `+${normalized}`, `+47${phone.replace(/\D/g, "")}`];

  for (const variant of phoneVariants) {
    const [found] = await db.select().from(customerHistory)
      .where(eq(customerHistory.phone, variant)).limit(1);
    if (found) return found;
  }
  return null;
}

export async function getCustomerHistoryStats(): Promise<{
  totalCustomers: number;
  lowRisk: number;
  mediumRisk: number;
  highRisk: number;
  criticalRisk: number;
  avgCancellationRate: number;
  lastSyncedAt: string | null;
}> {
  const all = await db.select().from(customerHistory);
  const low = all.filter(c => c.riskLevel === "low").length;
  const medium = all.filter(c => c.riskLevel === "medium").length;
  const high = all.filter(c => c.riskLevel === "high").length;
  const critical = all.filter(c => c.riskLevel === "critical").length;
  const avgRate = all.length > 0
    ? Math.round(all.reduce((sum, c) => sum + (c.cancellationRate || 0), 0) / all.length)
    : 0;
  const lastSync = all.length > 0
    ? all.reduce((latest, c) => {
        const t = c.lastSyncedAt ? new Date(c.lastSyncedAt).getTime() : 0;
        return t > latest ? t : latest;
      }, 0)
    : null;

  return {
    totalCustomers: all.length,
    lowRisk: low,
    mediumRisk: medium,
    highRisk: high,
    criticalRisk: critical,
    avgCancellationRate: avgRate,
    lastSyncedAt: lastSync ? new Date(lastSync).toISOString() : null,
  };
}

export async function getHighRiskCustomers(limit = 50): Promise<CustomerHistory[]> {
  const { or } = await import("drizzle-orm");
  return db.select().from(customerHistory)
    .where(
      or(
        eq(customerHistory.riskLevel, "high"),
        eq(customerHistory.riskLevel, "critical")
      )
    )
    .orderBy(desc(customerHistory.riskScore))
    .limit(limit);
}
