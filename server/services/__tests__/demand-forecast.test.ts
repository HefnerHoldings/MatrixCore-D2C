// Task #1979 — Integrasjons-test for daglig prognose-jobb mot ekte
// ordrehistorikk.
//
// Vi seeder en SKU med 60 dagers ordrer (én engangs-ordre per dag) +
// et aktivt abonnement som peker på samme produkt, og verifiserer at:
//   1. `buildDemandForecast(sku, null)` produserer P50/P90 > 0 med
//      synlig abo-bidrag og at modellen bruker Holt-Winters når
//      historikken har ≥14 nonzero-dager.
//   2. `persistDemandForecast` gjør idempotent UPSERT — to kall
//      etter hverandre ender med ÉN rad i `demand_forecasts` per
//      (sku, warehouse_id, horizon_days).
//   3. Per-warehouse-forecast skalerer ned ift. lager-andelen i
//      `stock_per_warehouse` og lagres som egen rad ved siden av
//      den globale (warehouse_id IS NULL).
//   4. Naive-fallbacken trigger når SKU har <14 nonzero-dager:
//      `forecastP50` blir flat og lik mean(siste 14 dager) +
//      abo-bidrag.
//   5. `runDailyDemandForecastJob` kjører end-to-end mot test-
//      seeden og persisterer minst én rad for vår test-SKU.
//
// Test hopper over hvis `DATABASE_URL` ikke er satt — samme mønster
// som `inventory-race.integration.test.ts`.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { ensureInventoryExtTables } from "../inventory-ext-ensure";
import {
  buildDemandForecast,
  persistDemandForecast,
  runDailyDemandForecastJob,
} from "../demand-forecast";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? undefined : "DATABASE_URL ikke satt — hopper over";

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const HAPPY_SKU = `DF-HAPPY-${RUN_ID}`;
const NAIVE_SKU = `DF-NAIVE-${RUN_ID}`;
const WAREHOUSE_CODE = `df-wh-${RUN_ID}`;
const WAREHOUSE_CODE_B = `df-wh-b-${RUN_ID}`;

let productId = "";
let planId = "";
let warehouseId = "";
let warehouseIdB = "";
const orderIds: string[] = [];

async function seedOrderWithItem(opts: {
  sku: string;
  createdAt: Date;
  quantity: number;
  unitPriceOre: number;
  isRenewal?: boolean;
  status?: string;
}): Promise<string> {
  const { sku, createdAt, quantity, unitPriceOre } = opts;
  const status = opts.status ?? "completed";
  const isRenewal = opts.isRenewal ?? false;
  const orderRow = await db.execute(sql`
    INSERT INTO orders
      (tenant_id, first_name, last_name, email, phone, status, kind,
       order_value, currency, is_renewal, created_at)
    VALUES
      ('matrixcore', 'DF', 'Test', ${`df-${RUN_ID}@test.local`}, '+4790000000',
       ${status}, 'online', ${quantity * unitPriceOre}, 'NOK', ${isRenewal},
       ${createdAt})
    RETURNING id
  `);
  // Drizzle/Neon returns rows on either `rows` or as iterable; normalise.
  const rowsAny = (orderRow as unknown as { rows?: Array<{ id: string }> }).rows
    ?? (orderRow as unknown as Array<{ id: string }>);
  const orderId = String(rowsAny[0].id);
  await db.execute(sql`
    INSERT INTO order_items
      (order_id, product_name, sku, quantity, unit_price)
    VALUES
      (${orderId}, ${`Demand-test ${sku}`}, ${sku}, ${quantity}, ${unitPriceOre})
  `);
  orderIds.push(orderId);
  return orderId;
}

describe("demand-forecast — daglig prognose-jobb (Task #1979)", { skip: SKIP }, () => {
  before(async () => {
    await ensureInventoryExtTables();

    // ----- Produkt + inventory + plan + abonnement (for HAPPY_SKU). -----
    const prodRow = await db.execute(sql`
      INSERT INTO products (name, slug, status, currency)
      VALUES (${`DF Happy ${RUN_ID}`}, ${`df-happy-${RUN_ID}`}, 'active', 'NOK')
      RETURNING id
    `);
    productId = String(((prodRow as unknown as { rows?: Array<{ id: string }> }).rows
      ?? (prodRow as unknown as Array<{ id: string }>))[0].id);

    await db.execute(sql`
      INSERT INTO product_inventory
        (sku, product_id, product_name, stock_quantity, manage_stock, stock_status)
      VALUES
        (${HAPPY_SKU}, ${productId}, ${`DF Happy ${RUN_ID}`}, 100, true, 'instock')
      ON CONFLICT (sku) DO UPDATE SET product_id = EXCLUDED.product_id
    `);
    await db.execute(sql`
      INSERT INTO product_inventory
        (sku, product_name, stock_quantity, manage_stock, stock_status)
      VALUES
        (${NAIVE_SKU}, ${`DF Naive ${RUN_ID}`}, 50, true, 'instock')
      ON CONFLICT (sku) DO UPDATE SET product_name = EXCLUDED.product_name
    `);

    // Subscription plan + 10 aktive abonnement → 10/30 ≈ 0.333 enheter/dag.
    const planRow = await db.execute(sql`
      INSERT INTO subscription_plans
        (name, slug, product_id, product_name, base_price_ore,
         cycle_frequency_unit, cycle_frequency_value, quantity_per_delivery, status)
      VALUES (${`DF Plan ${RUN_ID}`}, ${`df-plan-${RUN_ID}`}, ${productId},
              ${`DF Happy ${RUN_ID}`}, 29900, 'month', 1, 1, 'active')
      RETURNING id
    `);
    planId = String(((planRow as unknown as { rows?: Array<{ id: string }> }).rows
      ?? (planRow as unknown as Array<{ id: string }>))[0].id);
    await db.execute(sql`
      INSERT INTO subscriptions (status, engine, plan_id, loyalty_streak_days_active)
      SELECT 'active', 'internal', ${planId}, 0
      FROM generate_series(1, 10)
    `);

    // ----- To warehouses + 80/20 stock-split for HAPPY_SKU. Lar oss
    // verifisere at per-warehouse-forecast skaleres proporsjonalt
    // (ikke bare at det blir en egen rad).
    const whRow = await db.execute(sql`
      INSERT INTO warehouses (code, name, type, is_default, is_active)
      VALUES (${WAREHOUSE_CODE}, ${`DF WH A ${RUN_ID}`}, 'internal', false, true)
      RETURNING id
    `);
    warehouseId = String(((whRow as unknown as { rows?: Array<{ id: string }> }).rows
      ?? (whRow as unknown as Array<{ id: string }>))[0].id);
    const whRowB = await db.execute(sql`
      INSERT INTO warehouses (code, name, type, is_default, is_active)
      VALUES (${WAREHOUSE_CODE_B}, ${`DF WH B ${RUN_ID}`}, 'internal', false, true)
      RETURNING id
    `);
    warehouseIdB = String(((whRowB as unknown as { rows?: Array<{ id: string }> }).rows
      ?? (whRowB as unknown as Array<{ id: string }>))[0].id);
    // 80 % på A, 20 % på B.
    await db.execute(sql`
      INSERT INTO stock_per_warehouse (warehouse_id, sku, quantity)
      VALUES (${warehouseId}, ${HAPPY_SKU}, 80),
             (${warehouseIdB}, ${HAPPY_SKU}, 20)
    `);

    // ----- 60 dagers engangs-ordrer for HAPPY_SKU (2 stk/dag). -----
    const today = new Date();
    for (let i = 1; i <= 60; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      d.setHours(12, 0, 0, 0);
      await seedOrderWithItem({
        sku: HAPPY_SKU,
        createdAt: d,
        quantity: 2,
        unitPriceOre: 29900,
        isRenewal: false,
      });
    }
    // En renewal-ordre samme periode — skal IKKE telles i historikken.
    await seedOrderWithItem({
      sku: HAPPY_SKU,
      createdAt: new Date(today.getTime() - 5 * 86400_000),
      quantity: 5,
      unitPriceOre: 29900,
      isRenewal: true,
    });

    // ----- 3 nonzero-dager for NAIVE_SKU (under terskelen på 14). -----
    for (let i = 1; i <= 3; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      d.setHours(12, 0, 0, 0);
      await seedOrderWithItem({
        sku: NAIVE_SKU,
        createdAt: d,
        quantity: 1,
        unitPriceOre: 19900,
        isRenewal: false,
      });
    }
  });

  after(async () => {
    // Rydder i revers FK-rekkefølge.
    await db.execute(sql`
      DELETE FROM demand_forecasts WHERE sku IN (${HAPPY_SKU}, ${NAIVE_SKU})
    `);
    await db.execute(sql`
      DELETE FROM stock_per_warehouse WHERE sku IN (${HAPPY_SKU}, ${NAIVE_SKU})
    `);
    if (warehouseId) {
      await db.execute(sql`DELETE FROM warehouses WHERE id = ${warehouseId}`);
    }
    if (warehouseIdB) {
      await db.execute(sql`DELETE FROM warehouses WHERE id = ${warehouseIdB}`);
    }
    for (const oid of orderIds) {
      await db.execute(sql`DELETE FROM order_items WHERE order_id = ${oid}`);
      await db.execute(sql`DELETE FROM orders WHERE id = ${oid}`);
    }
    if (planId) {
      await db.execute(sql`DELETE FROM subscriptions WHERE plan_id = ${planId}`);
      await db.execute(sql`DELETE FROM subscription_plans WHERE id = ${planId}`);
    }
    await db.execute(sql`
      DELETE FROM product_inventory WHERE sku IN (${HAPPY_SKU}, ${NAIVE_SKU})
    `);
    if (productId) {
      await db.execute(sql`DELETE FROM products WHERE id = ${productId}`);
    }
  });

  it("happy path: bygger Holt-Winters-forecast med abo-bidrag og persisterer globalt", async () => {
    const result = await buildDemandForecast(HAPPY_SKU, null, 90);

    assert.equal(result.sku, HAPPY_SKU);
    assert.equal(result.warehouseId, null);
    assert.equal(result.horizonDays, 90);
    assert.equal(result.modelVersion, "holt-winters-v1");
    assert.equal(result.forecastP50.length, 90);
    assert.equal(result.forecastP90.length, 90);
    assert.equal(result.historyUnits.length, 90);

    // Renewal-ordren (5 stk på dag -5) skal IKKE være med i historikken;
    // alle dager med engangs-salg har quantity=2.
    const maxHistory = Math.max(...result.historyUnits);
    assert.ok(maxHistory <= 2 + 0.001, `renewal lekket inn i historikken: max=${maxHistory}`);

    // Abo-bidrag: 10 aktive × 1 stk / 30 dager ≈ 0.333 stk/dag.
    assert.ok(
      result.avgDailySubscriptionUnits >= 0.3 && result.avgDailySubscriptionUnits <= 0.4,
      `forventet ~0.33 stk/dag fra abo, fikk ${result.avgDailySubscriptionUnits}`,
    );

    // P50 bør være > 0 og P90 ≥ P50 hver dag.
    for (let i = 0; i < result.forecastP50.length; i++) {
      assert.ok(result.forecastP50[i] >= 0);
      assert.ok(
        result.forecastP90[i] >= result.forecastP50[i] - 0.0001,
        `P90 < P50 på dag ${i}: ${result.forecastP90[i]} < ${result.forecastP50[i]}`,
      );
    }
    // Aggregater er konsistente.
    assert.ok(result.total30P50 > 0);
    assert.ok(result.total30P90 >= result.total30P50);
    assert.ok(result.total90P50 >= result.total30P50);

    // Persistér + verifiser rad globalt (warehouse_id IS NULL).
    await persistDemandForecast(result);
    const rows = await db.execute(sql`
      SELECT total_30_p50, total_30_p90, model_version
      FROM demand_forecasts
      WHERE sku = ${HAPPY_SKU} AND warehouse_id IS NULL AND horizon_days = 90
    `);
    const arr = (rows as unknown as { rows?: Array<{ total_30_p50: number; total_30_p90: number; model_version: string }> }).rows
      ?? (rows as unknown as Array<{ total_30_p50: number; total_30_p90: number; model_version: string }>);
    assert.equal(arr.length, 1);
    assert.equal(arr[0].model_version, "holt-winters-v1");
    assert.equal(Number(arr[0].total_30_p50), result.total30P50);
  });

  it("UPSERT er idempotent — kjører to ganger gir én rad og oppdaterte verdier", async () => {
    const first = await buildDemandForecast(HAPPY_SKU, null, 90);
    await persistDemandForecast(first);
    const second = await buildDemandForecast(HAPPY_SKU, null, 90);
    // Pål bumpet generatedAt før vi persisterer en gang til.
    second.generatedAt = new Date(first.generatedAt.getTime() + 60_000);
    await persistDemandForecast(second);

    const rows = await db.execute(sql`
      SELECT generated_at FROM demand_forecasts
      WHERE sku = ${HAPPY_SKU} AND warehouse_id IS NULL AND horizon_days = 90
    `);
    const arr = (rows as unknown as { rows?: Array<{ generated_at: string | Date }> }).rows
      ?? (rows as unknown as Array<{ generated_at: string | Date }>);
    assert.equal(arr.length, 1, "UPSERT skal ha én rad per (sku, warehouse, horizon)");
    const persistedAt = new Date(arr[0].generated_at).getTime();
    assert.equal(persistedAt, second.generatedAt.getTime(), "siste UPDATE skal vinne");
  });

  it("per-warehouse-forecast skaleres proporsjonalt med lager-andel og lagres som egen rad", async () => {
    // Stock-split er 80/20 mellom A og B → forecast på A skal være ~80 %
    // av globalen, B ~20 %, og A+B ≈ global (innenfor avrundingsslakk).
    const global = await buildDemandForecast(HAPPY_SKU, null, 90);
    const whA = await buildDemandForecast(HAPPY_SKU, warehouseId, 90);
    const whB = await buildDemandForecast(HAPPY_SKU, warehouseIdB, 90);

    assert.equal(whA.warehouseId, warehouseId);
    assert.equal(whB.warehouseId, warehouseIdB);

    // Tillat 5 % slakk + 1 enhet for naive-banen / runde-feil. Med 60 dagers
    // historikk er global.total_30_p50 vesentlig > 0 så ratio er meningsfull.
    assert.ok(global.total30P50 > 0, "global totalP50 må være > 0 for å sammenligne");
    const ratioA = whA.total30P50 / global.total30P50;
    const ratioB = whB.total30P50 / global.total30P50;
    assert.ok(
      Math.abs(ratioA - 0.8) < 0.05,
      `WH A skal ha ~80 % av global forecast, fikk ratio=${ratioA.toFixed(3)}`,
    );
    assert.ok(
      Math.abs(ratioB - 0.2) < 0.05,
      `WH B skal ha ~20 % av global forecast, fikk ratio=${ratioB.toFixed(3)}`,
    );
    // A + B skal omtrent matche global (innenfor 2 enheter for runde-feil).
    assert.ok(
      Math.abs((whA.total30P50 + whB.total30P50) - global.total30P50) <= 2,
      `A+B (${whA.total30P50}+${whB.total30P50}) skal ≈ global (${global.total30P50})`,
    );

    await persistDemandForecast(whA);
    await persistDemandForecast(whB);
    const rows = await db.execute(sql`
      SELECT warehouse_id FROM demand_forecasts
      WHERE sku = ${HAPPY_SKU} AND horizon_days = 90
      ORDER BY warehouse_id NULLS FIRST
    `);
    const arr = (rows as unknown as { rows?: Array<{ warehouse_id: string | null }> }).rows
      ?? (rows as unknown as Array<{ warehouse_id: string | null }>);
    assert.equal(arr.length, 3, "én global + to per-warehouse rader");
    assert.equal(arr[0].warehouse_id, null);
    const whIds = new Set(arr.slice(1).map((r) => r.warehouse_id));
    assert.ok(whIds.has(warehouseId) && whIds.has(warehouseIdB));
  });

  it("naive fallback trigger ved <14 nonzero-dager", async () => {
    const result = await buildDemandForecast(NAIVE_SKU, null, 30);
    assert.equal(result.forecastP50.length, 30);

    // Naive-banen gir flat P50 (mean of last 14 days). Med 3 nonzero-
    // dager á 1 stk og 11 nuller: mean = 3/14 ≈ 0.214. Alle dager
    // skal være ~likt (ingen sesong-mønster), og NAIVE_SKU har ingen
    // abo-bidrag.
    const expected = 3 / 14;
    for (const v of result.forecastP50) {
      assert.ok(
        Math.abs(v - expected) < 0.05,
        `naive P50 skal være flat ~${expected.toFixed(3)}, fikk ${v}`,
      );
    }
    // P90 skal ligge over P50 (naive-banen: mean*1.5 + 1).
    assert.ok(result.forecastP90[0] > result.forecastP50[0]);
    assert.equal(result.avgDailySubscriptionUnits, 0);

    await persistDemandForecast(result);
    const rows = await db.execute(sql`
      SELECT total_30_p50 FROM demand_forecasts
      WHERE sku = ${NAIVE_SKU} AND warehouse_id IS NULL AND horizon_days = 30
    `);
    const arr = (rows as unknown as { rows?: Array<{ total_30_p50: number }> }).rows
      ?? (rows as unknown as Array<{ total_30_p50: number }>);
    assert.equal(arr.length, 1);
  });

  it("runDailyDemandForecastJob skriver minst én rad for test-SKU-en", async () => {
    // Slett tidligere persisterte rader så jobben må skrive på nytt.
    await db.execute(sql`DELETE FROM demand_forecasts WHERE sku = ${HAPPY_SKU}`);

    const summary = await runDailyDemandForecastJob({ topN: 100, horizonDays: 30 });
    assert.ok(summary.skusForecasted > 0, "jobben skal forecaste minst én SKU");
    assert.ok(summary.warehousesProcessed >= 1, "jobben skal ha besøkt minst ett lager");

    // Den globale raden for HAPPY_SKU skal være persistert (HAPPY_SKU har
    // 60 dager med salg og er garantert i topp-N på den globale loopen).
    const rows = await db.execute(sql`
      SELECT 1 FROM demand_forecasts
      WHERE sku = ${HAPPY_SKU} AND warehouse_id IS NULL AND horizon_days = 30
    `);
    const arr = (rows as unknown as { rows?: unknown[] }).rows
      ?? (rows as unknown as unknown[]);
    assert.equal(arr.length, 1, "global rad for HAPPY_SKU skal være skrevet av jobben");
  });
});
