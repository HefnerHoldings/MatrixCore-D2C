import { db } from "./db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

export async function runOreMigration() {
  const checkResult = await db.execute(sql`
    SELECT COUNT(*) as cnt FROM orders WHERE order_value > 1000
  `);
  const rows = checkResult.rows || checkResult;
  const badCount = Number((rows as any)[0]?.cnt ?? 0);
  if (badCount === 0) {
    console.log("[øre-migration] Ingen ordrer med feil verdi — hopper over");
  } else {
    console.log(`[øre-migration] Fant ${badCount} ordrer med verdi > 1000 — kjører korreksjon...`);

    const r1 = await db.execute(sql`
      UPDATE orders SET order_value = order_value / 100
      WHERE order_value > 1000
      RETURNING id, first_name, last_name, order_value
    `);
    const ordersFixed = (r1.rows || r1 || []).length;
    console.log(`[øre-migration] Rettet ${ordersFixed} ordrer`);

    const r2 = await db.execute(sql`
      UPDATE conversions SET value = value / 100
      WHERE value IS NOT NULL AND value > 1000
      RETURNING id
    `);
    const conversionsFixed = (r2.rows || r2 || []).length;
    console.log(`[øre-migration] Rettet ${conversionsFixed} konverteringer`);

    const r3 = await db.execute(sql`
      UPDATE pending_conversions SET order_value = order_value / 100
      WHERE order_value > 1000
      RETURNING id
    `);
    const pendingFixed = (r3.rows || r3 || []).length;
    console.log(`[øre-migration] Rettet ${pendingFixed} ventende konverteringer`);

    logger.info("ØreMigration", "Øre-korreksjon fullført", {
      ordersFixed, conversionsFixed, pendingFixed,
    });
  }

  await syncWooStatusToLocalStatus();

  await recalculateCustomerTotals();
}

async function syncWooStatusToLocalStatus() {
  const statusMappings = [
    { wooStatus: 'completed', localStatus: 'completed' },
    { wooStatus: 'processing', localStatus: 'processing' },
    { wooStatus: 'cancelled', localStatus: 'cancelled' },
    { wooStatus: 'refunded', localStatus: 'cancelled' },
    { wooStatus: 'failed', localStatus: 'failed' },
  ];

  let totalFixed = 0;

  for (const { wooStatus, localStatus } of statusMappings) {
    const result = await db.execute(sql`
      UPDATE orders SET status = ${localStatus}
      WHERE woo_status = ${wooStatus}
        AND status != ${localStatus}
        AND status != 'fraud_held'
      RETURNING id
    `);
    const count = (result.rows || result || []).length;
    if (count > 0) {
      console.log(`[status-sync] ${count} ordrer: wooStatus=${wooStatus} → lokal status=${localStatus}`);
      totalFixed += count;
    }
  }

  if (totalFixed === 0) {
    console.log("[status-sync] Alle ordrer har riktig lokal status — hopper over");
  } else {
    console.log(`[status-sync] Totalt ${totalFixed} ordrer fikset`);
    logger.info("StatusSync", "Synkronisert lokal status fra WooCommerce", { totalFixed });
  }
}

async function recalculateCustomerTotals() {
  const r = await db.execute(sql`
    UPDATE customers SET
      total_revenue = COALESCE(
        (SELECT SUM(o.order_value) FROM orders o
         WHERE o.phone = customers.phone
         AND o.status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')),
        0
      ),
      total_orders = COALESCE(
        (SELECT COUNT(*) FROM orders o
         WHERE o.phone = customers.phone
         AND o.status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')),
        0
      ),
      clv = COALESCE(
        (SELECT SUM(o.order_value) FROM orders o
         WHERE o.phone = customers.phone
         AND o.status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')),
        0
      )
    RETURNING id
  `);
  const count = (r.rows || r || []).length;
  console.log(`[status-sync] Rekalkulert ${count} kunder (totalRevenue/totalOrders)`);
}
