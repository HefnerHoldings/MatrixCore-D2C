// Task #2303 — Co-purchase ("kjøpt sammen") matrise.
//
// Bygger fra `order_items` × `orders` siste 180 dager. For hver ordre:
// generer alle ordnede par (a < b) av distinkte produkt-id-er og inkrementer.
// Etter byggingen beregner vi confidence + lift:
//   confidence(a → b) = support(a, b) / support(a)
//   lift = P(a, b) / (P(a) * P(b))
//
// Tabellen er rebuildt fra grunnen av i én transaksjon for å unngå
// halv-tilstand. Forventet størrelse: 10k produkter * snitt 3 par/ordre =
// håndterbart i Postgres.

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

const TAG = "CoPurchase";
let ensurePromise: Promise<void> | null = null;

export async function ensureCoPurchaseTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS co_purchase_matrix (
          product_a_id VARCHAR NOT NULL,
          product_b_id VARCHAR NOT NULL,
          support INTEGER NOT NULL DEFAULT 0,
          confidence_a_to_b REAL NOT NULL DEFAULT 0,
          confidence_b_to_a REAL NOT NULL DEFAULT 0,
          lift REAL NOT NULL DEFAULT 0,
          last_computed_at TIMESTAMP DEFAULT NOW() NOT NULL,
          PRIMARY KEY (product_a_id, product_b_id)
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS co_purchase_matrix_a_idx ON co_purchase_matrix (product_a_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS co_purchase_matrix_b_idx ON co_purchase_matrix (product_b_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS co_purchase_matrix_lift_idx ON co_purchase_matrix (lift)`);
    } catch (err) {
      logger.warn(TAG, "ensureCoPurchaseTable feilet", { err: String(err) });
    }
  })();
  return ensurePromise;
}

export interface CoPurchaseRebuildResult {
  ordersScanned: number;
  pairsWritten: number;
  durationMs: number;
}

const MIN_SUPPORT = 2;
const LOOKBACK_DAYS = 180;

export async function rebuildCoPurchaseMatrix(): Promise<CoPurchaseRebuildResult> {
  await ensureCoPurchaseTable();
  const start = Date.now();

  // Sjekk at order_items og orders eksisterer (defensivt — ellers no-op)
  let exists = false;
  try {
    const r = await db.execute<{ c: number } & Record<string, unknown>>(sql`
      SELECT COUNT(*)::int AS c
      FROM information_schema.tables
      WHERE table_name IN ('order_items', 'orders')
    `);
    exists = Number(r.rows[0]?.c ?? 0) >= 2;
  } catch { exists = false; }
  if (!exists) {
    logger.info(TAG, "order_items/orders mangler — hopper over rebuild");
    return { ordersScanned: 0, pairsWritten: 0, durationMs: Date.now() - start };
  }

  try {
    // Bygg på et midlertidig bord, swap inn på slutten for å unngå tom tabell
    await db.execute(sql`DROP TABLE IF EXISTS co_purchase_matrix_new`);
    await db.execute(sql`
      CREATE TABLE co_purchase_matrix_new (
        product_a_id VARCHAR NOT NULL,
        product_b_id VARCHAR NOT NULL,
        support INTEGER NOT NULL DEFAULT 0,
        confidence_a_to_b REAL NOT NULL DEFAULT 0,
        confidence_b_to_a REAL NOT NULL DEFAULT 0,
        lift REAL NOT NULL DEFAULT 0,
        last_computed_at TIMESTAMP DEFAULT NOW() NOT NULL,
        PRIMARY KEY (product_a_id, product_b_id)
      )
    `);

    // Bygg per-produkt support og total ordre-antall
    await db.execute(sql`DROP TABLE IF EXISTS _cop_orders`);
    await db.execute(sql`
      CREATE TEMP TABLE _cop_orders AS
      SELECT DISTINCT ol.order_id, ol.product_id
      FROM order_items ol
      JOIN orders o ON o.id = ol.order_id
      WHERE ol.product_id IS NOT NULL
        AND o.created_at > NOW() - INTERVAL '${sql.raw(String(LOOKBACK_DAYS))} days'
    `);

    const orderCountRow = await db.execute<{ c: number } & Record<string, unknown>>(sql`
      SELECT COUNT(DISTINCT order_id)::int AS c FROM _cop_orders
    `);
    const totalOrders = Number(orderCountRow.rows[0]?.c ?? 0);
    if (totalOrders === 0) {
      await db.execute(sql`DROP TABLE _cop_orders`);
      await db.execute(sql`DROP TABLE co_purchase_matrix_new`);
      return { ordersScanned: 0, pairsWritten: 0, durationMs: Date.now() - start };
    }

    // Sett inn ordnede par (a < b)
    await db.execute(sql`
      INSERT INTO co_purchase_matrix_new (product_a_id, product_b_id, support)
      SELECT a.product_id, b.product_id, COUNT(*)::int
      FROM _cop_orders a
      JOIN _cop_orders b ON a.order_id = b.order_id AND a.product_id < b.product_id
      GROUP BY a.product_id, b.product_id
      HAVING COUNT(*) >= ${MIN_SUPPORT}
    `);

    // Beregn confidence og lift
    await db.execute(sql`
      WITH per_product AS (
        SELECT product_id, COUNT(*)::int AS support
        FROM _cop_orders
        GROUP BY product_id
      )
      UPDATE co_purchase_matrix_new m SET
        confidence_a_to_b = m.support::real / NULLIF(pa.support, 0),
        confidence_b_to_a = m.support::real / NULLIF(pb.support, 0),
        lift = (m.support::real * ${totalOrders}::real)
               / NULLIF((pa.support::real * pb.support::real), 0)
      FROM per_product pa, per_product pb
      WHERE pa.product_id = m.product_a_id AND pb.product_id = m.product_b_id
    `);

    const pairsRow = await db.execute<{ c: number } & Record<string, unknown>>(sql`
      SELECT COUNT(*)::int AS c FROM co_purchase_matrix_new
    `);
    const pairsWritten = Number(pairsRow.rows[0]?.c ?? 0);

    // Atomic swap
    await db.execute(sql`BEGIN`);
    try {
      await db.execute(sql`DROP TABLE IF EXISTS co_purchase_matrix_old`);
      await db.execute(sql`ALTER TABLE co_purchase_matrix RENAME TO co_purchase_matrix_old`);
      await db.execute(sql`ALTER TABLE co_purchase_matrix_new RENAME TO co_purchase_matrix`);
      await db.execute(sql`DROP TABLE co_purchase_matrix_old`);
      await db.execute(sql`COMMIT`);
    } catch (err) {
      await db.execute(sql`ROLLBACK`);
      throw err;
    }
    // Re-create indexes på den nye tabellen
    await db.execute(sql`CREATE INDEX IF NOT EXISTS co_purchase_matrix_a_idx ON co_purchase_matrix (product_a_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS co_purchase_matrix_b_idx ON co_purchase_matrix (product_b_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS co_purchase_matrix_lift_idx ON co_purchase_matrix (lift)`);
    await db.execute(sql`DROP TABLE IF EXISTS _cop_orders`);

    return { ordersScanned: totalOrders, pairsWritten, durationMs: Date.now() - start };
  } catch (err) {
    logger.warn(TAG, "rebuildCoPurchaseMatrix feilet", { err: String(err) });
    return { ordersScanned: 0, pairsWritten: 0, durationMs: Date.now() - start };
  }
}

export interface BoughtTogetherHit {
  productId: string;
  support: number;
  confidence: number;
  lift: number;
}

export async function getBoughtTogether(productId: string, limit = 5): Promise<BoughtTogetherHit[]> {
  await ensureCoPurchaseTable();
  try {
    const r = await db.execute<Record<string, unknown>>(sql`
      SELECT product_b_id AS other_id, confidence_a_to_b AS confidence, support, lift
      FROM co_purchase_matrix WHERE product_a_id = ${productId}
      UNION ALL
      SELECT product_a_id AS other_id, confidence_b_to_a AS confidence, support, lift
      FROM co_purchase_matrix WHERE product_b_id = ${productId}
      ORDER BY lift DESC, support DESC
      LIMIT ${limit}
    `);
    return r.rows.map((row) => ({
      productId: String(row.other_id),
      support: Number(row.support ?? 0),
      confidence: Number(row.confidence ?? 0),
      lift: Number(row.lift ?? 0),
    }));
  } catch {
    return [];
  }
}
