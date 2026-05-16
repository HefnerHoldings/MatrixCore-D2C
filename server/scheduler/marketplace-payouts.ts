// Task #2492 — Marketplace MVP-1: ukentlig payout-runde.
//
// Aggregerer paid order-items (forrige periode) per (tenant, vendor),
// trigger Stripe Connect-transfer for hver pending payout. Idempotent:
// scheduler kan kjøres flere ganger pr uke uten å dobbel-utbetale.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { vendors, vendorPayouts } from "@shared/schema";
import { aggregateVendorPayouts, triggerVendorPayout } from "../services/marketplace/payouts";
import { ensureMarketplaceTables } from "../services/marketplace/ensure-tables";
import { logger } from "../logger";
import { eq, and } from "drizzle-orm";

function startOfPriorWeekUtc(now = new Date()): { start: Date; end: Date } {
  // Mandag forrige uke 00:00 UTC → mandag denne uken 00:00 UTC.
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = d.getUTCDay() || 7; // 1..7
  const thisMonday = new Date(d);
  thisMonday.setUTCDate(d.getUTCDate() - (dow - 1));
  const lastMonday = new Date(thisMonday);
  lastMonday.setUTCDate(thisMonday.getUTCDate() - 7);
  return { start: lastMonday, end: thisMonday };
}

export async function runWeeklyMarketplacePayouts(): Promise<void> {
  await ensureMarketplaceTables().catch(() => undefined);
  const { start, end } = startOfPriorWeekUtc();

  // Hent unike tenants som har minst én aktiv vendor på "weekly".
  const tenantsRow = await db.execute<{ tenant_id: string }>(sql`
    SELECT DISTINCT tenant_id FROM vendors
    WHERE status = 'active' AND payout_schedule = 'weekly'
  `);
  const tenantIds = tenantsRow.rows.map((r) => r.tenant_id);
  if (tenantIds.length === 0) {
    logger.info("marketplace/payouts/weekly", "ingen aktive vendors med weekly-schedule");
    return;
  }

  for (const tenantId of tenantIds) {
    try {
      const agg = await aggregateVendorPayouts({
        tenantId, periodStart: start, periodEnd: end, triggeredBy: "scheduler",
      });
      // Trigger pending-payouts for hver vendor.
      const pending = await db.select().from(vendorPayouts).where(and(
        eq(vendorPayouts.tenantId, tenantId),
        eq(vendorPayouts.status, "pending"),
      ));
      for (const p of pending) {
        // Sjekk at vendor er aktiv før vi prøver transfer.
        const v = await db.select().from(vendors).where(eq(vendors.id, p.vendorId)).limit(1);
        if (!v[0] || v[0].status !== "active") continue;
        await triggerVendorPayout(p.id, tenantId, "scheduler").catch((err) => {
          logger.warn("marketplace/payouts/weekly", `trigger failed payout=${p.id}: ${(err as Error).message}`);
        });
      }
      logger.info("marketplace/payouts/weekly", `tenant=${tenantId} aggregated=${agg.payouts.length} pending=${pending.length}`);
    } catch (err) {
      logger.warn("marketplace/payouts/weekly", `tenant=${tenantId} error: ${(err as Error).message}`);
    }
  }
}
