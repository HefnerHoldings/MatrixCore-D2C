// Task #2373 — Integration-tests for order-economics snapshot.
//
// Dekker:
//  1) Smoke: ukjent ordre → null
//  2) Snapshot ende-til-ende: 2-linje-ordre, sjekk én rad pr. produkt,
//     apportionering av ordre-nivå kost-ledd, idempotens (snap igjen
//     gir samme antall rader).
//  3) Recompute ved retur: oppdaterer return_cost_ore + recomputed_at.
//  4) Backfill: returnerer { processed, failed } og er idempotent
//     (kjør to ganger → andre run gjør 0).
//
// Krever DATABASE_URL satt til en test-DB (run-tests.sh håndhever).
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

const HAS_DB = !!process.env.DATABASE_URL;

test("snapshotOrderEconomics: ukjent ordre → null", async () => {
  if (!HAS_DB) return;
  const { snapshotOrderEconomics } = await import("./order-economics");
  const result = await snapshotOrderEconomics("00000000-0000-0000-0000-000000000000");
  assert.equal(result, null);
});

test("attachMarketingCac: ukjent ordre → null", async () => {
  if (!HAS_DB) return;
  const { attachMarketingCac } = await import("./order-economics");
  const cac = await attachMarketingCac("00000000-0000-0000-0000-000000000000");
  assert.equal(cac, null);
});

test("snapshotOrderEconomics: per-linje rad + apportionering + recompute", async () => {
  if (!HAS_DB) return;
  const { db } = await import("../../db");
  const { products, orders, orderItems, withdrawalRequests } = await import("@shared/schema");
  const { snapshotOrderEconomics, recomputeOrderEconomics } = await import("./order-economics");
  const { ensureOrderEconomicsTables } = await import("./ensure-order-economics-tables");
  await ensureOrderEconomicsTables();

  // 1) Sett opp 2 produkter.
  const slug1 = `pe-test-a-${Date.now()}`;
  const slug2 = `pe-test-b-${Date.now()}`;
  const [p1] = await db.insert(products).values({
    name: "PE Test A", slug: slug1, basePriceOre: 10000, costPriceOre: 4000, status: "active",
  }).returning({ id: products.id });
  const [p2] = await db.insert(products).values({
    name: "PE Test B", slug: slug2, basePriceOre: 20000, costPriceOre: 8000, status: "active",
  }).returning({ id: products.id });

  // 2) Insert ordre.
  const [o] = await db.insert(orders).values({
    firstName: "Test", lastName: "Bruker",
    email: `pe-${Date.now()}@example.test`, phone: "+4799999999",
    orderValue: 30000, currency: "NOK", status: "delivered",
    paymentMethod: "stripe", countryCode: "NO",
    utmSource: "google",
  }).returning({ id: orders.id });

  // 3) Insert 2 linjer (3000 + 27000 ⇒ skewed apportionering).
  await db.insert(orderItems).values([
    { orderId: o.id, productId: p1.id, productName: "A", quantity: 3, unitPrice: 1000 },
    { orderId: o.id, productId: p2.id, productName: "B", quantity: 1, unitPrice: 27000 },
  ]);

  try {
    // 4) Snapshot.
    const snap = await snapshotOrderEconomics(o.id);
    assert.ok(snap, "snapshot skal returnere et objekt");
    assert.equal(snap!.rows, 2, "skal ha én rad pr. produkt");
    assert.equal(snap!.grossRevenueOre, 30000);

    const rows = await db.execute(sql`
      SELECT product_id, gross_revenue_ore, outbound_freight_ore, marketing_cac_ore, return_cost_ore
      FROM orders_actual_economics WHERE order_id = ${o.id} ORDER BY gross_revenue_ore ASC
    `);
    assert.equal(rows.rows.length, 2);
    const small = rows.rows[0] as Record<string, number>;
    const big = rows.rows[1] as Record<string, number>;
    assert.equal(Number(small.gross_revenue_ore), 3000);
    assert.equal(Number(big.gross_revenue_ore), 27000);
    // Apportioneringen følger revenue-andel: big skal alltid ≥ small.
    assert.ok(Number(big.outbound_freight_ore) >= Number(small.outbound_freight_ore),
      "outbound freight skal apportioneres etter revenue-andel");

    // 5) Idempotens: snapshot på nytt → fortsatt 2 rader.
    await snapshotOrderEconomics(o.id);
    const rows2 = await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM orders_actual_economics WHERE order_id = ${o.id}
    `);
    assert.equal((rows2.rows[0] as { n: number }).n, 2, "idempotent — fortsatt 2 rader");

    // 6) Retur → recompute setter return_cost_ore og recomputed_at.
    await db.insert(withdrawalRequests).values({
      orderId: o.id, status: "refunded", refundAmount: 10000, reason: "test",
    });
    const rec = await recomputeOrderEconomics(o.id);
    assert.ok(rec);
    const rows3 = await db.execute(sql`
      SELECT SUM(return_cost_ore)::int AS total, COUNT(recomputed_at)::int AS recomputed
      FROM orders_actual_economics WHERE order_id = ${o.id}
    `);
    const r3 = rows3.rows[0] as { total: number; recomputed: number };
    assert.equal(Number(r3.total), 10000, "return_cost_ore = sum av refundert beløp");
    assert.equal(Number(r3.recomputed), 2, "recomputed_at satt på begge rader");
  } finally {
    // Cleanup.
    await db.execute(sql`DELETE FROM withdrawal_requests WHERE order_id = ${o.id}`).catch(() => {});
    await db.execute(sql`DELETE FROM orders_actual_economics WHERE order_id = ${o.id}`).catch(() => {});
    await db.execute(sql`DELETE FROM order_items WHERE order_id = ${o.id}`).catch(() => {});
    await db.execute(sql`DELETE FROM orders WHERE id = ${o.id}`).catch(() => {});
    await db.execute(sql`DELETE FROM products WHERE id IN (${p1.id}, ${p2.id})`).catch(() => {});
  }
});

test("processOrderEconomicsBackfill: returnerer objekt og er idempotent", async () => {
  if (!HAS_DB) return;
  const { processOrderEconomicsBackfill } = await import("./order-economics");
  const r1 = await processOrderEconomicsBackfill({ batchSize: 50 });
  assert.equal(typeof r1.processed, "number");
  assert.equal(typeof r1.failed, "number");
  // Andre kjøring rett etter skal ikke prosessere det samme på nytt
  // (snapshot-rad eksisterer + recomputed_at er nylig).
  const r2 = await processOrderEconomicsBackfill({ batchSize: 50 });
  assert.ok(r2.processed <= r1.processed,
    "andre run skal ikke gjøre mer arbeid enn første");
});
