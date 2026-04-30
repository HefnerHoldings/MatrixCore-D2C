// Task #486 — usage-meter helpers. Lette UPSERTS i `usage_metrics` for å
// telle bruk per (front, metric, periode). Kalleren skal aldri kaste feil
// videre — måling skal være best-effort og helt ute av kritisk vei.
//
// Bruk:
//   await recordUsage(frontId, "emails", 1);
//   await recordUsage(frontId, "ai_tokens", inputTokens + outputTokens);
//
// Metric-kodene er de samme som `TENANT_USAGE_METRICS` i shared/schema.

import { db } from "../../db";
import { sql, eq, and, gte, asc, desc } from "drizzle-orm";
import {
  usageMetrics,
  TENANT_USAGE_METRICS,
  type TenantUsageMetric,
  type UsageMetric,
} from "@shared/schema";
import { logger } from "../../logger";
import { currentPeriod } from "./plans";

const TAG = "TenantMeters";

function isMetric(m: string): m is TenantUsageMetric {
  return (TENANT_USAGE_METRICS as readonly string[]).includes(m);
}

/** Inkrementer metric for current periode. Helt best-effort — feil logges
 * men aldri kaster videre. Returnerer true ved suksess. */
export async function recordUsage(
  frontId: string | null | undefined,
  metric: TenantUsageMetric,
  amount = 1,
): Promise<boolean> {
  if (!frontId) return false;
  if (amount <= 0 || !Number.isFinite(amount)) return false;
  if (!isMetric(metric)) return false;
  const period = currentPeriod();
  try {
    await db.insert(usageMetrics).values({
      frontId,
      metric,
      period,
      value: amount,
    }).onConflictDoUpdate({
      target: [usageMetrics.frontId, usageMetrics.metric, usageMetrics.period],
      set: {
        value: sql`${usageMetrics.value} + ${amount}`,
        lastUpdatedAt: new Date(),
      },
    });
    return true;
  } catch (err) {
    logger.warn(TAG, "recordUsage failed", { frontId, metric, amount, error: String(err) });
    return false;
  }
}

/** Sett metric til en eksakt verdi (brukes for storage_mb-snapshot fra
 * object-storage-aggregat). UPSERT replacing value. */
export async function setUsage(
  frontId: string,
  metric: TenantUsageMetric,
  value: number,
  period: string = currentPeriod(),
): Promise<boolean> {
  if (!isMetric(metric)) return false;
  if (value < 0 || !Number.isFinite(value)) return false;
  try {
    await db.insert(usageMetrics).values({
      frontId,
      metric,
      period,
      value,
    }).onConflictDoUpdate({
      target: [usageMetrics.frontId, usageMetrics.metric, usageMetrics.period],
      set: { value, lastUpdatedAt: new Date() },
    });
    return true;
  } catch (err) {
    logger.warn(TAG, "setUsage failed", { frontId, metric, value, error: String(err) });
    return false;
  }
}

/** Hent alle metric-rader for en front i en gitt periode. */
export async function getUsageForPeriod(frontId: string, period: string): Promise<UsageMetric[]> {
  return db.select().from(usageMetrics)
    .where(and(eq(usageMetrics.frontId, frontId), eq(usageMetrics.period, period)));
}

/** Hent én metric-verdi (returnerer 0 hvis ingen rad finnes). */
export async function getUsageValue(frontId: string, metric: TenantUsageMetric, period: string = currentPeriod()): Promise<number> {
  const [row] = await db.select().from(usageMetrics)
    .where(and(eq(usageMetrics.frontId, frontId), eq(usageMetrics.metric, metric), eq(usageMetrics.period, period)));
  return row ? Number(row.value) : 0;
}

/** Hent siste N måneders bruk per metric for en front (for graf). Returnerer
 * objekt der nøkkel = metric, verdi = ordnet liste fra eldst → nyest av
 * { period, value }. Manglende perioder fylles med 0 så grafen ikke får hull. */
export async function getUsageHistory(frontId: string, months = 12): Promise<Record<TenantUsageMetric, Array<{ period: string; value: number }>>> {
  const periods = lastNPeriods(months);
  const earliest = periods[0];
  const rows = await db.select().from(usageMetrics)
    .where(and(eq(usageMetrics.frontId, frontId), gte(usageMetrics.period, earliest)))
    .orderBy(asc(usageMetrics.period));
  const result = {} as Record<TenantUsageMetric, Array<{ period: string; value: number }>>;
  for (const m of TENANT_USAGE_METRICS) {
    result[m] = periods.map((p) => ({ period: p, value: 0 }));
  }
  for (const r of rows) {
    if (!isMetric(r.metric)) continue;
    const idx = periods.indexOf(r.period);
    if (idx >= 0) {
      result[r.metric][idx].value = Number(r.value);
    }
  }
  return result;
}

function lastNPeriods(n: number, now: Date = new Date()): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    out.push(`${y}-${m}`);
  }
  return out;
}
