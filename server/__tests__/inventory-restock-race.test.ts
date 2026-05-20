// Task #2969 — Race-test for `restockLine`-stien i admin-refunds.
//
// Kjører N parallelle SQL-restock-runder mot samme SKU og verifiserer:
//   1. Sum av deltaer == endelig `stock_quantity` (ingen tap).
//   2. `inventory_event`-loggen får én rad pr. restock med monotone
//      `before_version`/`after_version` (ingen forskjøvet audit).
//
// Testen hopper hvis DATABASE_URL ikke er satt. Den booter ikke
// Express — den kjører den samme SQL-stien som `restockLine` direkte
// mot DB-en, slik at vi tester race-fiksen isolert.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";

const SKIP = !process.env.DATABASE_URL;

describe("restockLine race-safety (Task #2969)", { skip: SKIP }, () => {
  const SKU = `race-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let db: any;
  let sql: any;

  before(async () => {
    db = (await import("../db")).db;
    sql = (await import("drizzle-orm")).sql;

    // Sett opp en isolert testrad i product_inventory.
    await db.execute(sql`
      INSERT INTO product_inventory (sku, product_name, stock_quantity, stock_status, manage_stock, version)
      VALUES (${SKU}, ${`Race Test ${SKU}`}, 0, 'outofstock', true, 1)
      ON CONFLICT (sku) DO UPDATE
        SET stock_quantity = 0, version = 1, manage_stock = true
    `);
  });

  after(async () => {
    if (!db || !sql) return;
    try {
      await db.execute(sql`DELETE FROM inventory_event WHERE sku = ${SKU}`);
      await db.execute(sql`DELETE FROM product_inventory WHERE sku = ${SKU}`);
    } catch { /* best-effort cleanup */ }
  });

  it("50 parallelle restocks à 1 enhet → sum 50, ingen tap", async () => {
    const N = 50;
    const DELTA = 1;

    // Speil av `restockLine`-stien (uten Express/auth), men eksplisitt
    // pakket i db.transaction + FOR UPDATE — samme mønster som
    // admin-refunds.ts:restockLine.
    async function restockOnce(): Promise<void> {
      await db.transaction(async (tx: any) => {
        await tx.execute(sql`
          WITH before_row AS (
            SELECT stock_quantity, version
            FROM product_inventory
            WHERE sku = ${SKU} AND manage_stock = true
            FOR UPDATE
          ),
          upd AS (
            UPDATE product_inventory
            SET stock_quantity = GREATEST(0, stock_quantity + ${DELTA}),
                version = version + 1,
                updated_at = NOW()
            WHERE sku = ${SKU} AND manage_stock = true
            RETURNING stock_quantity AS new_qty, version AS new_version
          )
          INSERT INTO inventory_event
            (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
          SELECT 'race-test', ${SKU}, NULL, ${DELTA},
                 before_row.stock_quantity, upd.new_qty,
                 before_row.version, upd.new_version,
                 'rma_return', 'race', NULL
          FROM before_row, upd
        `);
      });
    }

    await Promise.all(Array.from({ length: N }, () => restockOnce()));

    const finalRes = (await db.execute(sql`
      SELECT stock_quantity::int AS qty, version::int AS v
      FROM product_inventory WHERE sku = ${SKU}
    `)) as { rows: Array<{ qty: number; v: number }> };
    const final = finalRes.rows?.[0];
    assert.ok(final, "product_inventory-raden må finnes");
    assert.equal(final.qty, N * DELTA, `forventet ${N * DELTA}, fikk ${final.qty} — race-tap`);
    assert.equal(final.v, 1 + N, `forventet version=${1 + N}, fikk ${final.v}`);

    const evRes = (await db.execute(sql`
      SELECT before_version::int AS bv, after_version::int AS av
      FROM inventory_event
      WHERE sku = ${SKU} AND reason = 'rma_return'
      ORDER BY after_version ASC
    `)) as { rows: Array<{ bv: number; av: number }> };
    const events = evRes.rows ?? [];
    assert.equal(events.length, N, `forventet ${N} audit-rader, fikk ${events.length}`);

    // Hver before_version skal være unik og monoton, og hver event-rad
    // skal ha after_version = before_version + 1 (ingen forskjøvet logg).
    const seen = new Set<number>();
    for (const ev of events) {
      assert.equal(ev.av, ev.bv + 1, `forskjøvet audit-rad: before=${ev.bv}, after=${ev.av}`);
      assert.ok(!seen.has(ev.bv), `duplisert before_version=${ev.bv} — race-tap i logg`);
      seen.add(ev.bv);
    }
  });
});
