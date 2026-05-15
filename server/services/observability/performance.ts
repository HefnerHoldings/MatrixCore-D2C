// Task #2489 — Performance-budsjett-helpers.
import { sql, and, eq, desc, gte } from "drizzle-orm";
import { db } from "../../db";
import {
  performanceBudgets,
  performanceViolations,
  PERFORMANCE_DEFAULTS,
  PERFORMANCE_METRICS,
  type PerformanceMetric,
} from "@shared/schema";
import { logger } from "../../logger";

const TAG = "PerfBudget";

export function isPerformanceMetric(m: string): m is PerformanceMetric {
  return (PERFORMANCE_METRICS as readonly string[]).includes(m);
}

export interface PerfReport {
  frontId: string;
  tenantId?: string | null;
  metric: PerformanceMetric;
  observedValue: number;
  pageUrl?: string | null;
  userAgent?: string | null;
}

export async function recordPerformanceReport(input: PerfReport): Promise<{
  recorded: boolean;
  violation: boolean;
  budgetValue: number;
}> {
  if (!isPerformanceMetric(input.metric)) {
    return { recorded: false, violation: false, budgetValue: 0 };
  }
  if (!Number.isFinite(input.observedValue) || input.observedValue < 0) {
    return { recorded: false, violation: false, budgetValue: 0 };
  }
  // Hent budsjett — fall tilbake til Web Vitals "good"-terskel.
  const budgetRow = await db
    .select()
    .from(performanceBudgets)
    .where(and(eq(performanceBudgets.frontId, input.frontId), eq(performanceBudgets.metric, input.metric)))
    .limit(1);
  const budgetValue = budgetRow[0]?.budgetValue ?? PERFORMANCE_DEFAULTS[input.metric];
  const isViolation = input.observedValue > budgetValue;
  if (!isViolation) {
    return { recorded: true, violation: false, budgetValue };
  }
  try {
    await db.insert(performanceViolations).values({
      tenantId: input.tenantId ?? null,
      frontId: input.frontId,
      metric: input.metric,
      observedValue: input.observedValue,
      budgetValue,
      pageUrl: input.pageUrl ?? null,
      userAgent: input.userAgent ?? null,
    });
    // Policy-basert alerting: vi varsler bare hvis brudd-andelen i
    // budsjettets vindu (windowHours) overstiger violationRate. Dette
    // matcher feltene på `performance_budgets` og hindrer støy-alerts på
    // enkelt-utliggere. Push/Slack-eskalering er sporet i follow-up
    // #2532; v1 logger på warn-nivå.
    const alertOn = budgetRow[0]?.alertEnabled ?? false;
    if (alertOn) {
      const windowHours = budgetRow[0]?.windowHours ?? 24;
      const threshold = budgetRow[0]?.violationRate ?? 0.1;
      const since = new Date(Date.now() - windowHours * 60 * 60 * 1000);
      // Vi har foreløpig ingen `performance_samples`-tabell, så vi kan
      // ikke regne ekte brudd-andel mot total-antall reports. v1 tolker
      // derfor `violationRate` som "tillatte brudd per time" og alarmerer
      // når antall brudd i vinduet overstiger violationRate * windowHours
      // (avrundet opp). Når en samples-tabell legges til (#2533), bytter
      // vi til ekte rate. Skriving stopper ALDRI hvis denne spørringen
      // feiler.
      try {
        const stats = await db.execute<{ n: string }>(sql`
          SELECT COUNT(*)::text AS n
          FROM performance_violations
          WHERE front_id = ${input.frontId} AND metric = ${input.metric}
            AND created_at >= ${since}
        `);
        const r = ((stats as { rows?: Array<{ n: string }> }).rows ?? [])[0];
        const viol = Number(r?.n ?? 0);
        const maxAllowed = Math.max(1, Math.ceil(threshold * windowHours));
        if (viol > maxAllowed) {
          logger.warn(TAG, "performance budget violation rate exceeded", {
            tenantId: input.tenantId ?? null,
            frontId: input.frontId,
            metric: input.metric,
            windowHours,
            violations: viol,
            maxAllowed,
            violationRatePerHour: threshold,
            budget: budgetValue,
          });
        }
      } catch (e) {
        // Aggregert-vindu-spørring må aldri blokkere skriveveien.
        logger.warn(TAG, "alert window query failed", { error: e instanceof Error ? e.message : String(e) });
      }
    }
  } catch (err) {
    logger.warn(TAG, "recordPerformanceReport failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return { recorded: true, violation: true, budgetValue };
}

export async function getViolationStats(
  tenantId: string,
  windowHours = 24,
): Promise<Array<{ frontId: string; metric: string; violations: number; avgObserved: number; budgetValue: number }>> {
  const since = new Date(Date.now() - windowHours * 60 * 60 * 1000);
  const r = await db.execute<{
    front_id: string;
    metric: string;
    n: string;
    avg_obs: string;
    budget: string;
  }>(sql`
    SELECT front_id,
           metric,
           COUNT(*)::text                       AS n,
           COALESCE(AVG(observed_value), 0)::text AS avg_obs,
           COALESCE(MAX(budget_value), 0)::text   AS budget
    FROM performance_violations
    WHERE tenant_id = ${tenantId} AND created_at >= ${since}
    GROUP BY front_id, metric
    ORDER BY n DESC
  `);
  const rows = ((r as { rows?: Array<{ front_id: string; metric: string; n: string; avg_obs: string; budget: string }> }).rows ?? []);
  return rows.map((row) => ({
    frontId: row.front_id,
    metric: row.metric,
    violations: Number(row.n),
    avgObserved: Number(row.avg_obs),
    budgetValue: Number(row.budget),
  }));
}

void desc; void gte;
