// Task #1883 — Integrasjons-test for race + rollback i lager-mutasjoner.
//
// Vi tester to kontrakter end-to-end mot en ekte test-DB:
//
//  1. Konkurrerende justeringer med samme `expectedVersion` → én vinner,
//     den andre kaster `InventoryVersionMismatchError` (mappet til 409
//     `INVENTORY_VERSION_MISMATCH` i admin-routen). Dette beviser at
//     optimistic-locking-predikatet i `applyStockMovement` fungerer.
//
//  2. Crash midt i en transaksjon (vi kaster bevisst etter første
//     bevegelse) → DB rulles tilbake; verken `stock_quantity`,
//     `version` eller `inventory_event` skal ha endret seg.
//
// Vi tester `applyStockMovement` direkte i stedet for HTTP-laget for å
// holde testen rask og uten å trenge full Express-app — kontrakten ut
// mot klienter (409 + error_code) er allerede dekket av enheten i
// `inventory-version.test.ts`. Race-testen sikrer at SQL-laget faktisk
// detekterer konflikten.
//
// Test hopper over hvis `DATABASE_URL` ikke er satt — samme mønster
// som `insights-engine.integration.test.ts`.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { ensureInventoryExtTables } from "../inventory-ext-ensure";
import { InventoryVersionMismatchError } from "../inventory-service";
import { applyStockMovementForTests } from "../../routes/inventory-v2";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? undefined : "DATABASE_URL ikke satt — hopper over";

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const TEST_SKU = `RACE-${RUN_ID}`;

describe("inventory race + rollback (Task #1883)", { skip: SKIP }, () => {
  before(async () => {
    await ensureInventoryExtTables();
    // Seed en product_inventory-rad med kjent start-versjon = 0.
    // manage_stock=true er påkrevd; UPDATE-en i applyStockMovement
    // filtrerer på det. Vi bruker raw SQL så vi ikke trenger product_id-
    // FK (kolonnen er nullable i schema-et).
    await db.execute(sql`
      INSERT INTO product_inventory
        (sku, product_name, stock_quantity, manage_stock, stock_status, version)
      VALUES (${TEST_SKU}, 'Race-test', 100, true, 'instock', 0)
      ON CONFLICT (sku) DO UPDATE SET
        stock_quantity = 100, version = 0, manage_stock = true,
        stock_status = 'instock'
    `);
  });

  after(async () => {
    await db.execute(sql`DELETE FROM inventory_event WHERE sku = ${TEST_SKU}`);
    await db.execute(sql`DELETE FROM stock_adjustments WHERE sku = ${TEST_SKU}`);
    await db.execute(sql`DELETE FROM product_inventory WHERE sku = ${TEST_SKU}`);
  });

  it("to parallelle justeringer med samme expectedVersion → én vinner, én 409", async () => {
    // Reset til kjent baseline (versjon 0, qty 100).
    await db.execute(sql`
      UPDATE product_inventory
      SET stock_quantity = 100, version = 0
      WHERE sku = ${TEST_SKU}
    `);
    await db.execute(sql`DELETE FROM inventory_event WHERE sku = ${TEST_SKU}`);

    // Kjør begge i én Promise.allSettled. Den første som lander vinner
    // (UPDATE-en hennes treffer version=0); den andre finner version=1
    // og får ingen rad tilbake → InventoryVersionMismatchError.
    const movement = (delta: number) => db.transaction((tx) =>
      applyStockMovementForTests({
        warehouseId: null,
        sku: TEST_SKU,
        delta,
        reason: "manual",
        reference: null,
        notes: null,
        performedBy: "test",
        expectedVersion: 0,
      }, tx),
    );

    const results = await Promise.allSettled([movement(-5), movement(-7)]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1, "én av justeringene skal lykkes");
    assert.equal(rejected.length, 1, "én av justeringene skal kaste");
    const err = (rejected[0] as PromiseRejectedResult).reason;
    assert.ok(
      err instanceof InventoryVersionMismatchError,
      `forventet InventoryVersionMismatchError, fikk ${String(err)}`,
    );
    assert.equal(err.sku, TEST_SKU);
    assert.equal(err.expectedVersion, 0);
    assert.equal(err.currentVersion, 1);

    // Verifiser at DB er konsistent: version=1, kun én inventory_event-rad.
    const after = await db.execute<{ stock_quantity: number; version: number }>(sql`
      SELECT stock_quantity, version FROM product_inventory WHERE sku = ${TEST_SKU}
    `);
    const row = (after as unknown as { rows: Array<{ stock_quantity: number | string; version: number | string }> }).rows[0];
    assert.equal(Number(row.version), 1);
    // Stock skal være 100 minus delta-en til vinneren (enten -5 eller -7).
    const newQty = Number(row.stock_quantity);
    assert.ok(newQty === 95 || newQty === 93, `uventet stock_quantity: ${newQty}`);

    const events = await db.execute<{ count: string }>(sql`
      SELECT COUNT(*)::text AS count FROM inventory_event WHERE sku = ${TEST_SKU}
    `);
    const eventCount = Number((events as unknown as { rows: Array<{ count: string }> }).rows[0].count);
    assert.equal(eventCount, 1, "kun vinneren skal ha skrevet inventory_event");
  });

  it("crash midt i transaksjon → DB rulles tilbake (version + qty uendret, ingen audit)", async () => {
    // Reset til kjent baseline.
    await db.execute(sql`
      UPDATE product_inventory
      SET stock_quantity = 100, version = 0
      WHERE sku = ${TEST_SKU}
    `);
    await db.execute(sql`DELETE FROM inventory_event WHERE sku = ${TEST_SKU}`);
    await db.execute(sql`DELETE FROM stock_adjustments WHERE sku = ${TEST_SKU}`);

    // Kjør en tx som gjør én bevegelse og deretter kaster. Atomisitet
    // krever at hele tx rulles tilbake — INKLUSIVT inventory_event-
    // INSERT-en (siden den kjøres på samme tx-objekt).
    await assert.rejects(
      db.transaction(async (tx) => {
        await applyStockMovementForTests({
          warehouseId: null,
          sku: TEST_SKU,
          delta: -10,
          reason: "manual",
          reference: null,
          notes: null,
          performedBy: "test",
        }, tx);
        throw new Error("simulert crash");
      }),
      /simulert crash/,
    );

    const after = await db.execute<{ stock_quantity: number; version: number }>(sql`
      SELECT stock_quantity, version FROM product_inventory WHERE sku = ${TEST_SKU}
    `);
    const row = (after as unknown as { rows: Array<{ stock_quantity: number | string; version: number | string }> }).rows[0];
    assert.equal(Number(row.stock_quantity), 100, "stock_quantity skal være rullet tilbake");
    assert.equal(Number(row.version), 0, "version skal være rullet tilbake");

    const events = await db.execute<{ count: string }>(sql`
      SELECT COUNT(*)::text AS count FROM inventory_event WHERE sku = ${TEST_SKU}
    `);
    const eventCount = Number((events as unknown as { rows: Array<{ count: string }> }).rows[0].count);
    assert.equal(eventCount, 0, "inventory_event skal være rullet tilbake (ingen audit-rader)");

    const adjustments = await db.execute<{ count: string }>(sql`
      SELECT COUNT(*)::text AS count FROM stock_adjustments WHERE sku = ${TEST_SKU}
    `);
    const adjCount = Number((adjustments as unknown as { rows: Array<{ count: string }> }).rows[0].count);
    assert.equal(adjCount, 0, "stock_adjustments skal være rullet tilbake");
  });
});
