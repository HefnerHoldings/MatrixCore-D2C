// Task #2967 — Lager-signal-adapter. Plukker SKU-er der beholdning er
// under reorder-punkt og lager innkjøps-task. Best-effort: hopper over
// hvis inventory-tabellene ikke finnes / annen schema.

import { db } from "../../../db";
import { sql } from "drizzle-orm";
import { tasks } from "@shared/schema";
import { logger } from "../../../logger";

const TAG = "pm-agent/signals/low-stock";

export interface SignalRunResult { scanned: number; created: number; errors: number }

export async function runLowStockSignal(): Promise<SignalRunResult> {
  const result: SignalRunResult = { scanned: 0, created: 0, errors: 0 };
  try {
    // Forsøker et generisk join på products + inventory_levels — finn
    // varer som har solgt > N siste 30d og har < lead-time-dekning.
    // Schema kan variere mellom tenants; vi probe-r forsiktig.
    const rows = (
      await db.execute(sql`
        SELECT p.id AS product_id, p.tenant_id, p.name AS product_name, p.sku,
               COALESCE(SUM(il.available_qty), 0)::int AS stock_qty
        FROM products p
        LEFT JOIN inventory_levels il ON il.product_id = p.id
        WHERE p.archived_at IS NULL
        GROUP BY p.id, p.tenant_id, p.name, p.sku
        HAVING COALESCE(SUM(il.available_qty), 0) <= COALESCE(MAX(p.reorder_point), 0)
           AND COALESCE(MAX(p.reorder_point), 0) > 0
        LIMIT 100
      `)
    ).rows as Array<{ product_id: string; tenant_id: string; product_name: string; sku: string | null; stock_qty: number }>;
    result.scanned = rows.length;

    for (const row of rows) {
      try {
        const existing = (
          await db.execute(sql`
            SELECT id FROM tasks
            WHERE tenant_id = ${row.tenant_id}
              AND source_kind = 'low_stock'
              AND source_ref = ${row.product_id}
              AND status NOT IN ('done','archived','cancelled')
            LIMIT 1
          `)
        ).rows;
        if (existing.length) continue;
        await db.insert(tasks).values({
          tenantId: row.tenant_id,
          ownerUserId: "system:pm-agent",
          title: `Lav-lager: ${row.product_name} (SKU ${row.sku ?? "—"})`,
          description: `Beholdning ${row.stock_qty} ≤ reorder-punkt. Opprett innkjøps-ordre.`,
          status: "todo",
          kind: "ops",
          sourceKind: "low_stock",
          sourceRef: row.product_id,
          sourceMeta: { sku: row.sku, stockQty: row.stock_qty },
          priorityImportant: true,
          labels: ["lager", "innkjøp"],
        });
        result.created++;
      } catch (e) {
        result.errors++;
        logger.warn(TAG, `Klarte ikke ingeste SKU ${row.sku}: ${String(e)}`);
      }
    }
  } catch (e) {
    logger.info(TAG, `Skipper low-stock-signal: ${String(e).slice(0, 200)}`);
  }
  return result;
}
