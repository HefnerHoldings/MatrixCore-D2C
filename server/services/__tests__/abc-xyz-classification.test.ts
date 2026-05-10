// Task #2002 — Integrasjons-test for ukentlig ABC/XYZ-klassifisering.
//
// Vi seedeer 4 SKUer med kjente omsetnings- og ukes-fordelinger og
// verifiserer at `runWeeklyAbcXyzClassification` skriver riktig
// `abc_class` / `xyz_class` på `product_inventory`:
//   - SKU_AX: 80 % av omsetningen + flat ukes-mengde → A, X
//   - SKU_BY: 15 % av omsetningen + middels CV       → B, Y
//   - SKU_CZ:  5 % av omsetningen + høy CV           → C, Z
//   - SKU_LOWDATA: <3 ukers data                     → Z (data-fallback)
//
// For å overdøve eventuelle bakgrunns-ordrer fra parallelle tester
// bruker vi en svært høy `unit_price` (5e7 øre = 500 000 kr/stk) — vår
// totale "test-omsetning" blir ~12.1 mrd øre, mens andre integrasjons-
// tester legger til < 10 mio øre. Det gir tilstrekkelig margin til at
// ABC-kuttene (80 / 95 %) lander stabilt på riktig SKU.
//
// Test hopper over hvis `DATABASE_URL` ikke er satt.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { ensureInventoryExtTables } from "../inventory-ext-ensure";
import { runWeeklyAbcXyzClassification } from "../demand-forecast";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? undefined : "DATABASE_URL ikke satt — hopper over";

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const SKU_AX = `ABCXYZ-AX-${RUN_ID}`;
const SKU_BY = `ABCXYZ-BY-${RUN_ID}`;
const SKU_CZ = `ABCXYZ-CZ-${RUN_ID}`;
const SKU_LOWDATA = `ABCXYZ-LOW-${RUN_ID}`;
const ALL_SKUS = [SKU_AX, SKU_BY, SKU_CZ, SKU_LOWDATA];

// Høy unit_price for å dominere over annen test-data uten å sprenge
// INT4-grensa på `orders.order_value` (max ~2.1e9): 24 stk × 5e7 = 1.2e9.
const UNIT_PRICE_ORE = 50_000_000;

const orderIds: string[] = [];

function rowsOf<T>(res: unknown): T[] {
  return (
    (res as { rows?: T[] }).rows
    ?? (res as T[])
  );
}

async function seedOrder(opts: {
  sku: string;
  weeksAgo: number;   // 1 = forrige uke, 2 = uka før, …
  quantity: number;
}): Promise<void> {
  // Plasser ordren midt i ISO-uka som er `weeksAgo` uker tilbake fra i dag,
  // ved 12:00 Oslo-tid. Vi går 7 dager × weeksAgo tilbake — det garanterer
  // distinkt ISO-uke per `weeksAgo` (samme ukedag, én uke fra hverandre).
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - opts.weeksAgo * 7);

  const orderValue = opts.quantity * UNIT_PRICE_ORE;
  const orderRow = await db.execute(sql`
    INSERT INTO orders
      (tenant_id, first_name, last_name, email, phone, status, kind,
       order_value, currency, is_renewal, created_at)
    VALUES
      ('matrixcore', 'ABC', 'XYZ', ${`abcxyz-${RUN_ID}@test.local`}, '+4790000000',
       'completed', 'online', ${orderValue}, 'NOK', false, ${d})
    RETURNING id
  `);
  const orderId = String(rowsOf<{ id: string }>(orderRow)[0].id);
  await db.execute(sql`
    INSERT INTO order_items
      (order_id, product_name, sku, quantity, unit_price)
    VALUES
      (${orderId}, ${`ABCXYZ ${opts.sku}`}, ${opts.sku}, ${opts.quantity}, ${UNIT_PRICE_ORE})
  `);
  orderIds.push(orderId);
}

describe("abc-xyz-classification — runWeeklyAbcXyzClassification (Task #2002)", { skip: SKIP }, () => {
  before(async () => {
    await ensureInventoryExtTables();

    // Sørg for at SKUene finnes i product_inventory (jobben gjør UPDATE).
    for (const sku of ALL_SKUS) {
      await db.execute(sql`
        INSERT INTO product_inventory
          (sku, product_name, stock_quantity, manage_stock, stock_status,
           abc_class, xyz_class)
        VALUES (${sku}, ${`ABCXYZ ${sku}`}, 100, true, 'instock', NULL, NULL)
        ON CONFLICT (sku) DO UPDATE
          SET abc_class = NULL, xyz_class = NULL, abc_xyz_classified_at = NULL
      `);
    }

    // SKU_AX: 8 uker × 24 stk/uke → 192 stk. Flat → CV=0 → X.
    for (let w = 1; w <= 8; w++) {
      await seedOrder({ sku: SKU_AX, weeksAgo: w, quantity: 24 });
    }
    // SKU_BY: 4 uker [18, 9, 6, 3] → 36 stk. mean=9, sd≈5.61, CV≈0.624 → Y.
    const byWeekly = [18, 9, 6, 3];
    for (let i = 0; i < byWeekly.length; i++) {
      await seedOrder({ sku: SKU_BY, weeksAgo: i + 1, quantity: byWeekly[i] });
    }
    // SKU_CZ: 3 uker [10, 1, 1] → 12 stk. mean=4, sd≈4.243, CV≈1.061 → Z.
    const czWeekly = [10, 1, 1];
    for (let i = 0; i < czWeekly.length; i++) {
      await seedOrder({ sku: SKU_CZ, weeksAgo: i + 1, quantity: czWeekly[i] });
    }
    // SKU_LOWDATA: bare 2 uker × 1 stk → <3 ukers data → Z (data-fallback).
    for (let w = 1; w <= 2; w++) {
      await seedOrder({ sku: SKU_LOWDATA, weeksAgo: w, quantity: 1 });
    }
  });

  after(async () => {
    for (const oid of orderIds) {
      await db.execute(sql`DELETE FROM order_items WHERE order_id = ${oid}`);
      await db.execute(sql`DELETE FROM orders WHERE id = ${oid}`);
    }
    await db.execute(sql`
      DELETE FROM product_inventory
      WHERE sku IN (${SKU_AX}, ${SKU_BY}, ${SKU_CZ}, ${SKU_LOWDATA})
    `);
  });

  it("klassifiserer A/B/C etter Pareto-andel og X/Y/Z etter ukentlig CV", async () => {
    const summary = await runWeeklyAbcXyzClassification();
    assert.ok(summary.skusClassified >= 4, `forventet ≥4 SKUer klassifisert, fikk ${summary.skusClassified}`);

    const rows = await db.execute(sql`
      SELECT sku, abc_class, xyz_class, abc_xyz_classified_at
      FROM product_inventory
      WHERE sku IN (${SKU_AX}, ${SKU_BY}, ${SKU_CZ}, ${SKU_LOWDATA})
      ORDER BY sku
    `);
    const arr = rowsOf<{
      sku: string;
      abc_class: string | null;
      xyz_class: string | null;
      abc_xyz_classified_at: string | Date | null;
    }>(rows);
    const bySku = new Map(arr.map((r) => [r.sku, r]));

    const ax = bySku.get(SKU_AX);
    const by = bySku.get(SKU_BY);
    const cz = bySku.get(SKU_CZ);
    const low = bySku.get(SKU_LOWDATA);
    assert.ok(ax && by && cz && low, "alle 4 SKUer skal være tilstede i product_inventory");

    // ABC: 80 / 15 / 5-kuttene → A, B, C på de tre primære SKUene.
    assert.equal(ax!.abc_class, "A", `SKU_AX skal være A, fikk ${ax!.abc_class}`);
    assert.equal(by!.abc_class, "B", `SKU_BY skal være B, fikk ${by!.abc_class}`);
    assert.equal(cz!.abc_class, "C", `SKU_CZ skal være C, fikk ${cz!.abc_class}`);

    // XYZ: lav CV → X, middels → Y, høy → Z, og <3 ukers data → Z.
    assert.equal(ax!.xyz_class, "X", `SKU_AX skal være X (CV=0), fikk ${ax!.xyz_class}`);
    assert.equal(by!.xyz_class, "Y", `SKU_BY skal være Y (CV≈0.62), fikk ${by!.xyz_class}`);
    assert.equal(cz!.xyz_class, "Z", `SKU_CZ skal være Z (CV≈1.06), fikk ${cz!.xyz_class}`);
    assert.equal(
      low!.xyz_class, "Z",
      `SKU_LOWDATA skal være Z pga <3 ukers data, fikk ${low!.xyz_class}`,
    );

    // Tidsstempel skal være satt på alle klassifiserte SKUer.
    for (const r of [ax!, by!, cz!, low!]) {
      assert.ok(r.abc_xyz_classified_at, `abc_xyz_classified_at skal være satt for ${r.sku}`);
    }
  });
});
