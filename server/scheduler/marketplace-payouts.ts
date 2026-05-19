// Task #2492 / #2873 — Marketplace payout-scheduler.
//
// Kjøres typisk én gang i døgnet av cron-systemet. For hver støttet
// `payout_schedule` (daily / weekly / monthly) aggregeres forrige
// periode for vendors med matchende schedule, og pending payouts
// trigges mot Stripe Connect. Idempotent på (vendor, period_start,
// period_end) — re-kjøring oppretter ikke duplikat-payouts.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { vendors, vendorPayouts, marketplaceApps, marketplaceAppPayouts } from "@shared/schema";
import { aggregateVendorPayouts, triggerVendorPayout } from "../services/marketplace/payouts";
import { aggregateAppPayouts, triggerAppPayout } from "../services/app-marketplace/payouts";
import { ensureMarketplaceTables } from "../services/marketplace/ensure-tables";
import { ensureAppMarketplaceTables } from "../services/app-marketplace/ensure-tables";
import { logger } from "../logger";
import { eq, and } from "drizzle-orm";

export type PayoutSchedule = "daily" | "weekly" | "monthly";

/**
 * Beregner forrige periode-vindu for en gitt schedule.
 * - daily:   [i går 00:00 UTC, i dag 00:00 UTC)
 * - weekly:  [forrige mandag 00:00 UTC, denne mandag 00:00 UTC)
 * - monthly: [første dag forrige måned, første dag denne måned)
 */
export function priorPeriodFor(schedule: PayoutSchedule, now = new Date()): { start: Date; end: Date } {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (schedule === "daily") {
    const yesterday = new Date(today);
    yesterday.setUTCDate(today.getUTCDate() - 1);
    return { start: yesterday, end: today };
  }
  if (schedule === "monthly") {
    const thisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    return { start: lastMonth, end: thisMonth };
  }
  // weekly (default)
  const dow = today.getUTCDay() || 7;
  const thisMonday = new Date(today);
  thisMonday.setUTCDate(today.getUTCDate() - (dow - 1));
  const lastMonday = new Date(thisMonday);
  lastMonday.setUTCDate(thisMonday.getUTCDate() - 7);
  return { start: lastMonday, end: thisMonday };
}

/** Skal denne schedulen kjøres i dag? Brukes når én cron trigger alle. */
export function shouldRunToday(schedule: PayoutSchedule, now = new Date()): boolean {
  if (schedule === "daily") return true;
  if (schedule === "weekly") {
    // Mandag = ISO 1.
    const dow = now.getUTCDay() || 7;
    return dow === 1;
  }
  if (schedule === "monthly") return now.getUTCDate() === 1;
  return false;
}

async function runVendorPayoutsForSchedule(schedule: PayoutSchedule): Promise<void> {
  const { start, end } = priorPeriodFor(schedule);
  const tenantsRow = await db.execute<{ tenant_id: string }>(sql`
    SELECT DISTINCT tenant_id FROM vendors
    WHERE status = 'active' AND payout_schedule = ${schedule}
  `);
  const tenantIds = tenantsRow.rows.map((r) => r.tenant_id);
  if (tenantIds.length === 0) {
    logger.info("marketplace/payouts", `ingen aktive vendors med ${schedule}-schedule`);
    return;
  }
  for (const tenantId of tenantIds) {
    try {
      const agg = await aggregateVendorPayouts({
        tenantId, periodStart: start, periodEnd: end,
        triggeredBy: `scheduler-${schedule}`,
        schedule,
      });
      const pending = await db.select().from(vendorPayouts).where(and(
        eq(vendorPayouts.tenantId, tenantId),
        eq(vendorPayouts.status, "pending"),
      ));
      for (const p of pending) {
        const v = await db.select().from(vendors).where(eq(vendors.id, p.vendorId)).limit(1);
        if (!v[0] || v[0].status !== "active" || v[0].payoutSchedule !== schedule) continue;
        await triggerVendorPayout(p.id, tenantId, `scheduler-${schedule}`).catch((err) => {
          logger.warn("marketplace/payouts", `trigger failed payout=${p.id}: ${(err as Error).message}`);
        });
      }
      logger.info("marketplace/payouts", `tenant=${tenantId} schedule=${schedule} aggregated=${agg.payouts.length} pending=${pending.length}`);
    } catch (err) {
      logger.warn("marketplace/payouts", `tenant=${tenantId} schedule=${schedule} error: ${(err as Error).message}`);
    }
  }
}

async function runAppPayoutsForSchedule(schedule: PayoutSchedule): Promise<void> {
  const { start, end } = priorPeriodFor(schedule);
  // App-utbetalinger aggregeres på (tenant, app) — vi henter unike
  // (tenant_id, app_id)-par der app har matching schedule.
  const rows = await db.execute<{ tenant_id: string; app_id: string }>(sql`
    SELECT DISTINCT i.tenant_id, i.app_id
    FROM marketplace_app_installations i
    JOIN marketplace_apps a ON a.id = i.app_id
    WHERE a.payout_schedule = ${schedule}
      AND a.status = 'approved'
  `);
  const byTenant = new Map<string, Set<string>>();
  for (const r of rows.rows) {
    const set = byTenant.get(r.tenant_id) ?? new Set();
    set.add(r.app_id);
    byTenant.set(r.tenant_id, set);
  }
  for (const [tenantId] of byTenant) {
    try {
      const agg = await aggregateAppPayouts({
        tenantId, periodStart: start, periodEnd: end,
        triggeredBy: `scheduler-${schedule}`,
        schedule,
      });
      const pending = await db.select().from(marketplaceAppPayouts).where(and(
        eq(marketplaceAppPayouts.tenantId, tenantId),
        eq(marketplaceAppPayouts.status, "pending"),
      ));
      for (const p of pending) {
        const a = await db.select().from(marketplaceApps).where(eq(marketplaceApps.id, p.appId)).limit(1);
        if (!a[0] || a[0].payoutSchedule !== schedule) continue;
        await triggerAppPayout(p.id, tenantId, `scheduler-${schedule}`).catch((err) => {
          logger.warn("app-marketplace/payouts", `trigger failed payout=${p.id}: ${(err as Error).message}`);
        });
      }
      logger.info("app-marketplace/payouts", `tenant=${tenantId} schedule=${schedule} aggregated=${agg.payouts.length} pending=${pending.length}`);
    } catch (err) {
      logger.warn("app-marketplace/payouts", `tenant=${tenantId} schedule=${schedule} error: ${(err as Error).message}`);
    }
  }
}

/** Bakoverkompatibel signatur — kjør weekly-runden (eldre cron-entries). */
export async function runWeeklyMarketplacePayouts(): Promise<void> {
  await ensureMarketplaceTables().catch(() => undefined);
  await runVendorPayoutsForSchedule("weekly");
}

/** Felles dags-runner: kjører alle schedules som matcher dagens dato. */
export async function runMarketplacePayoutsDaily(now = new Date()): Promise<void> {
  await ensureMarketplaceTables().catch(() => undefined);
  await ensureAppMarketplaceTables().catch(() => undefined);
  const schedules: PayoutSchedule[] = ["daily", "weekly", "monthly"];
  for (const s of schedules) {
    if (!shouldRunToday(s, now)) continue;
    await runVendorPayoutsForSchedule(s);
    await runAppPayoutsForSchedule(s);
  }
}
