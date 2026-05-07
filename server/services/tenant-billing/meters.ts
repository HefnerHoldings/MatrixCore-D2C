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
import { sql, eq, and, gte, asc, desc, inArray } from "drizzle-orm";
import {
  usageMetrics,
  tenantInvoices,
  TENANT_USAGE_METRICS,
  type TenantUsageMetric,
  type UsageMetric,
  type TenantPlanLimits,
} from "@shared/schema";
import { logger } from "../../logger";
import { currentPeriod, getEffectiveLimits } from "./plans";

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
 * { period, value, quota }. Manglende perioder fylles med 0 så grafen ikke
 * får hull.
 *
 * `quota` per periode hentes fra `tenant_invoices.planSnapshot` (Task #964)
 * — slik at "over kvote"-markering i grafen reflekterer planen som faktisk
 * gjaldt i hver måned, ikke nåværende plan etter en evt. oppgradering.
 * For måneder uten faktura-snapshot (typisk inneværende måned eller eldre
 * fakturaer fra før snapshot ble innført) faller vi tilbake til frontens
 * gjeldende plan-grenser.
 */
export interface UsageHistoryPoint {
  period: string;
  value: number;
  /** Kvote for denne metric-en i denne perioden (-1 = ubegrenset, 0 = ukjent). */
  quota: number;
  /** Plan-kode som gjaldt i denne perioden (fra plan-snapshot pr faktura,
   * Task #964). Faller tilbake til frontens nåværende plan for måneder
   * uten snapshot. `null` hvis verken snapshot eller fallback finnes. */
  planCode: string | null;
  /** Menneskelig navn på planen (samme kilde som `planCode`). */
  planName: string | null;
}

export async function getUsageHistory(
  frontId: string,
  months = 12,
): Promise<Record<TenantUsageMetric, UsageHistoryPoint[]>> {
  const periods = lastNPeriods(months);
  const earliest = periods[0];
  const [usageRows, invoiceRows, currentLimits] = await Promise.all([
    db.select().from(usageMetrics)
      .where(and(eq(usageMetrics.frontId, frontId), gte(usageMetrics.period, earliest)))
      .orderBy(asc(usageMetrics.period)),
    db.select({
      period: tenantInvoices.period,
      planSnapshot: tenantInvoices.planSnapshot,
    }).from(tenantInvoices)
      .where(and(
        eq(tenantInvoices.frontId, frontId),
        inArray(tenantInvoices.period, periods),
      )),
    getEffectiveLimits(frontId).catch(() => null),
  ]);

  // Bygg per-periode kvote-map per metric. Snapshot fra fakturaen vinner;
  // ellers fall tilbake til frontens gjeldende plan-grenser. Vi tar også
  // vare på plan-kode/-navn pr periode slik at grafen kan vise hvilken plan
  // som gjaldt i hver måned (Task #1643).
  const fallbackLimits: TenantPlanLimits | null = currentLimits?.limits ?? null;
  const fallbackPlanCode: string | null = currentLimits?.plan?.code ?? null;
  const fallbackPlanName: string | null = currentLimits?.plan?.name ?? null;
  const periodLimits = new Map<string, TenantPlanLimits | null>();
  const periodPlanCode = new Map<string, string | null>();
  const periodPlanName = new Map<string, string | null>();
  for (const inv of invoiceRows) {
    const snap = inv.planSnapshot;
    if (snap && snap.limits) {
      periodLimits.set(inv.period, snap.limits);
      periodPlanCode.set(inv.period, snap.planCode ?? null);
      periodPlanName.set(inv.period, snap.planName ?? null);
    }
  }

  function quotaFor(period: string, metric: TenantUsageMetric): number {
    const limits = periodLimits.get(period) ?? fallbackLimits;
    if (!limits) return 0;
    const q = limits[metric];
    return typeof q === "number" ? q : 0;
  }
  function planCodeFor(period: string): string | null {
    return periodPlanCode.get(period) ?? fallbackPlanCode;
  }
  function planNameFor(period: string): string | null {
    return periodPlanName.get(period) ?? fallbackPlanName;
  }

  const result = {} as Record<TenantUsageMetric, UsageHistoryPoint[]>;
  for (const m of TENANT_USAGE_METRICS) {
    result[m] = periods.map((p) => ({
      period: p,
      value: 0,
      quota: quotaFor(p, m),
      planCode: planCodeFor(p),
      planName: planNameFor(p),
    }));
  }
  for (const r of usageRows) {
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
