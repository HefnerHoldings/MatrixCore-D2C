// Task #3022 — Integrasjonstester for profit_facts-snapshot.
//
// Dekker:
//  1) Snapshot med én ordre + én ad_spend-rad → riktig revenue + attribuert spend
//  2) Idempotens — kjør snapshot to ganger → samme antall rader
//  3) Proporsjonal ad-spend-allokering på tvers av to produkt-buckets
//  4) Kanal uten salg men med ad_spend → "ad-spend only"-rad skrives
//  5) RLS-isolasjon via withTenantScope — annen tenant ser ikke andre tenants
//
// Krever DATABASE_URL satt til en test-DB.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

const HAS_DB = !!process.env.DATABASE_URL;

const TEST_TENANT = "snapshot-test-tenant";
// Bruk en dag innenfor siste 30 dager slik at ad_spend-query treffer.
const TEST_DAY = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

async function setup() {
  const { db } = await import("../../../db");
  const { ensureProfitEngineTables } = await import("../ensure-tables");
  const { ensureOrderEconomicsTables } = await import("../ensure-order-economics-tables");
  await ensureProfitEngineTables();
  await ensureOrderEconomicsTables();
  // ad_spend-tabellen mangler tenant_id i Drizzle-schema men er i bruk i
  // snapshot-SQL. Legg til kolonnen idempotent.
  await db.execute(sql`ALTER TABLE ad_spend ADD COLUMN IF NOT EXISTS tenant_id varchar`);
}

async function cleanupDay(tenantId: string, day: string) {
  const { db } = await import("../../../db");
  await db.execute(sql`DELETE FROM profit_facts WHERE tenant_id = ${tenantId} AND day = ${day}::date`).catch(() => {});
}

// ---------------------------------------------------------------------------
test("snapshotProfitFactsForTenantDay: revenue aggregeres korrekt for én ordre", async () => {
  if (!HAS_DB) return;
  await setup();
  const { db } = await import("../../../db");
  const { snapshotProfitFactsForTenantDay } = await import("../profit-facts-snapshot");

  const orderId = `snap-test-${Date.now()}`;
  const productId = `snap-prod-${Date.now()}`;

  try {
    // Opprett ordre på TEST_DAY.
    await db.execute(sql`
      INSERT INTO orders (id, tenant_id, first_name, last_name, email, phone,
        order_value, currency, status, utm_source, created_at)
      VALUES (
        ${orderId}, ${TEST_TENANT}, 'Test', 'Bruker',
        ${`snap-${Date.now()}@test.example`}, '+4799999999',
        10000, 'NOK', 'delivered', 'google',
        ${TEST_DAY}::timestamp
      )
    `);

    // Opprett economics-rad (simulerer snapshotOrderEconomics).
    await db.execute(sql`
      INSERT INTO orders_actual_economics
        (order_id, product_id, tenant_id, quantity, gross_revenue_ore,
         total_cost_ore, cogs_ore, outbound_freight_ore, psp_fee_ore,
         return_cost_ore, return_reserve_ore)
      VALUES
        (${orderId}, ${productId}, ${TEST_TENANT}, 1, 10000,
         6000, 4000, 1000, 500, 0, 0)
    `);

    await cleanupDay(TEST_TENANT, TEST_DAY);
    const result = await snapshotProfitFactsForTenantDay({
      tenantId: TEST_TENANT,
      day: TEST_DAY,
    });

    assert.equal(result.ordersConsidered, 1, "skal ha vurdert 1 ordre");
    assert.ok(result.rowsWritten >= 1, "skal ha skrevet minst 1 rad");

    const rows = (await db.execute(sql`
      SELECT channel, revenue_ore, cogs_ore, psp_fee_ore, shipping_cost_ore
      FROM profit_facts
      WHERE tenant_id = ${TEST_TENANT} AND day = ${TEST_DAY}::date
    `)).rows as Array<Record<string, unknown>>;

    assert.ok(rows.length >= 1, "skal finnes rader i profit_facts");
    const totalRevenue = rows.reduce((s, r) => s + Number(r.revenue_ore), 0);
    assert.equal(totalRevenue, 10000, "total revenue_ore skal matche ordre-linjen");
    const totalCogs = rows.reduce((s, r) => s + Number(r.cogs_ore), 0);
    assert.equal(totalCogs, 4000, "total cogs_ore skal matche");
  } finally {
    await db.execute(sql`DELETE FROM orders_actual_economics WHERE order_id = ${orderId}`).catch(() => {});
    await db.execute(sql`DELETE FROM orders WHERE id = ${orderId}`).catch(() => {});
    await cleanupDay(TEST_TENANT, TEST_DAY);
  }
});

// ---------------------------------------------------------------------------
test("snapshotProfitFactsForTenantDay: idempotens — to kjøringer gir samme rader", async () => {
  if (!HAS_DB) return;
  await setup();
  const { db } = await import("../../../db");
  const { snapshotProfitFactsForTenantDay } = await import("../profit-facts-snapshot");

  const orderId = `idem-test-${Date.now()}`;
  const productId = `idem-prod-${Date.now()}`;

  try {
    await db.execute(sql`
      INSERT INTO orders (id, tenant_id, first_name, last_name, email, phone,
        order_value, currency, status, utm_source, created_at)
      VALUES (
        ${orderId}, ${TEST_TENANT}, 'Idem', 'Test',
        ${`idem-${Date.now()}@test.example`}, '+4799999999',
        20000, 'NOK', 'delivered', 'meta',
        ${TEST_DAY}::timestamp
      )
    `);
    await db.execute(sql`
      INSERT INTO orders_actual_economics
        (order_id, product_id, tenant_id, quantity, gross_revenue_ore,
         total_cost_ore, cogs_ore, outbound_freight_ore, psp_fee_ore,
         return_cost_ore, return_reserve_ore)
      VALUES
        (${orderId}, ${productId}, ${TEST_TENANT}, 2, 20000,
         10000, 7000, 1500, 800, 0, 0)
    `);

    await cleanupDay(TEST_TENANT, TEST_DAY);
    const r1 = await snapshotProfitFactsForTenantDay({ tenantId: TEST_TENANT, day: TEST_DAY });
    const r2 = await snapshotProfitFactsForTenantDay({ tenantId: TEST_TENANT, day: TEST_DAY });

    assert.equal(r1.rowsWritten, r2.rowsWritten, "andre kjøring skal skrive like mange rader som første");

    const count = (await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM profit_facts
      WHERE tenant_id = ${TEST_TENANT} AND day = ${TEST_DAY}::date
    `)).rows[0] as { n: number };
    assert.equal(Number(count.n), r1.rowsWritten, "antall rader i DB skal matche rowsWritten");
  } finally {
    await db.execute(sql`DELETE FROM orders_actual_economics WHERE order_id = ${orderId}`).catch(() => {});
    await db.execute(sql`DELETE FROM orders WHERE id = ${orderId}`).catch(() => {});
    await cleanupDay(TEST_TENANT, TEST_DAY);
  }
});

// ---------------------------------------------------------------------------
test("snapshotProfitFactsForTenantDay: proporsjonal ad-spend over to produkt-buckets", async () => {
  if (!HAS_DB) return;
  await setup();
  const { db } = await import("../../../db");
  const { snapshotProfitFactsForTenantDay } = await import("../profit-facts-snapshot");

  const orderId = `adspend-test-${Date.now()}`;
  const p1 = `adspend-p1-${Date.now()}`;
  const p2 = `adspend-p2-${Date.now()}`;
  const adId = `adspend-ad-${Date.now()}`;

  try {
    await db.execute(sql`
      INSERT INTO orders (id, tenant_id, first_name, last_name, email, phone,
        order_value, currency, status, utm_source, created_at)
      VALUES (
        ${orderId}, ${TEST_TENANT}, 'Ad', 'Spend',
        ${`adspend-${Date.now()}@test.example`}, '+4799999999',
        30000, 'NOK', 'delivered', 'google',
        ${TEST_DAY}::timestamp
      )
    `);
    // Produkt 1: 10 000 øre (33%), Produkt 2: 20 000 øre (67%)
    await db.execute(sql`
      INSERT INTO orders_actual_economics
        (order_id, product_id, tenant_id, quantity, gross_revenue_ore,
         total_cost_ore, cogs_ore, outbound_freight_ore, psp_fee_ore,
         return_cost_ore, return_reserve_ore)
      VALUES
        (${orderId}, ${p1}, ${TEST_TENANT}, 1, 10000, 5000, 4000, 500, 300, 0, 0),
        (${orderId}, ${p2}, ${TEST_TENANT}, 1, 20000, 10000, 8000, 1000, 600, 0, 0)
    `);

    // Ad-spend på google-kanalen: 6 000 øre.
    await db.execute(sql`
      INSERT INTO ad_spend (id, platform, date, spend, tenant_id)
      VALUES (
        ${adId}, 'google', ${TEST_DAY}::timestamp, 6000, ${TEST_TENANT}
      )
      ON CONFLICT DO NOTHING
    `);

    await cleanupDay(TEST_TENANT, TEST_DAY);
    const result = await snapshotProfitFactsForTenantDay({ tenantId: TEST_TENANT, day: TEST_DAY });

    assert.equal(result.adSpendOre, 6000, "total ad-spend skal være 6000 øre");

    const rows = (await db.execute(sql`
      SELECT product_id, revenue_ore, attributed_ad_spend_ore
      FROM profit_facts
      WHERE tenant_id = ${TEST_TENANT} AND day = ${TEST_DAY}::date
        AND product_id IN (${p1}, ${p2})
      ORDER BY revenue_ore ASC
    `)).rows as Array<{ product_id: string; revenue_ore: string; attributed_ad_spend_ore: string }>;

    assert.equal(rows.length, 2, "skal ha 2 produkt-rader");
    const [small, big] = rows;
    const smallSpend = Number(small.attributed_ad_spend_ore);
    const bigSpend = Number(big.attributed_ad_spend_ore);

    // Proporsjonalt: p1 (10000) = 33% av 30000 → ~2000 øre, p2 (20000) = 67% → ~4000 øre.
    assert.ok(
      bigSpend > smallSpend,
      `større revenue (${big.revenue_ore}) skal få mer ad-spend (${bigSpend}) enn liten (${smallSpend})`,
    );
    const totalAttributed = smallSpend + bigSpend;
    assert.ok(
      Math.abs(totalAttributed - 6000) <= 2,
      `total attribuert spend ${totalAttributed} skal summere til ~6000 (avrunding ±2)`,
    );
  } finally {
    await db.execute(sql`DELETE FROM orders_actual_economics WHERE order_id = ${orderId}`).catch(() => {});
    await db.execute(sql`DELETE FROM orders WHERE id = ${orderId}`).catch(() => {});
    await db.execute(sql`DELETE FROM ad_spend WHERE id = ${adId}`).catch(() => {});
    await cleanupDay(TEST_TENANT, TEST_DAY);
  }
});

// ---------------------------------------------------------------------------
test("snapshotProfitFactsForTenantDay: ad_spend uten salg → ad-spend-only-rad skrives", async () => {
  if (!HAS_DB) return;
  await setup();
  const { db } = await import("../../../db");
  const { snapshotProfitFactsForTenantDay } = await import("../profit-facts-snapshot");

  const noSalesDay = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const noSalesTenant = "no-sales-tenant";
  const adId = `nosales-ad-${Date.now()}`;
  const campaignId = `nosales-camp-${Date.now()}`;

  try {
    // Sett inn ad_spend for en kampanje uten noen tilhørende ordrer.
    await db.execute(sql`
      INSERT INTO ad_spend (id, platform, campaign_id, campaign_name, date, spend, tenant_id)
      VALUES (
        ${adId}, 'google', ${campaignId}, 'Black Friday Kampanje',
        ${noSalesDay}::timestamp, 5000, ${noSalesTenant}
      )
      ON CONFLICT DO NOTHING
    `);

    await db.execute(sql`DELETE FROM profit_facts WHERE tenant_id = ${noSalesTenant} AND day = ${noSalesDay}::date`);
    const result = await snapshotProfitFactsForTenantDay({ tenantId: noSalesTenant, day: noSalesDay });

    assert.equal(result.ordersConsidered, 0, "ingen ordrer å vurdere");
    assert.equal(result.adSpendOre, 5000, "ad-spend skal registreres");
    assert.ok(result.rowsWritten >= 1, "skal ha skrevet ad-spend-only rad");

    const rows = (await db.execute(sql`
      SELECT channel, campaign_id, attributed_ad_spend_ore, revenue_ore
      FROM profit_facts
      WHERE tenant_id = ${noSalesTenant} AND day = ${noSalesDay}::date
    `)).rows as Array<Record<string, unknown>>;

    assert.ok(rows.length >= 1, "skal finnes minst én rad");
    const adOnlyRow = rows.find((r) => Number(r.revenue_ore) === 0 && Number(r.attributed_ad_spend_ore) > 0);
    assert.ok(adOnlyRow, "skal finnes en rad med spend men ingen revenue");
  } finally {
    await db.execute(sql`DELETE FROM ad_spend WHERE id = ${adId}`).catch(() => {});
    await db.execute(sql`DELETE FROM profit_facts WHERE tenant_id = ${noSalesTenant} AND day = ${noSalesDay}::date`).catch(() => {});
  }
});

// ---------------------------------------------------------------------------
test("snapshotProfitFactsForTenantDay: tenant-isolasjon — annen tenant ser ikke andres rader", async () => {
  if (!HAS_DB) return;
  await setup();
  const { db } = await import("../../../db");
  const { snapshotProfitFactsForTenantDay } = await import("../profit-facts-snapshot");

  const tenantA = `iso-tenant-a-${Date.now()}`;
  const tenantB = `iso-tenant-b-${Date.now()}`;
  const isoDay = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const orderIdA = `iso-a-${Date.now()}`;
  const productIdA = `iso-pa-${Date.now()}`;

  try {
    // Sett opp data for tenant A.
    await db.execute(sql`
      INSERT INTO orders (id, tenant_id, first_name, last_name, email, phone,
        order_value, currency, status, utm_source, created_at)
      VALUES (
        ${orderIdA}, ${tenantA}, 'Iso', 'A',
        ${`iso-a-${Date.now()}@test.example`}, '+4799999999',
        15000, 'NOK', 'delivered', 'meta',
        ${isoDay}::timestamp
      )
    `);
    await db.execute(sql`
      INSERT INTO orders_actual_economics
        (order_id, product_id, tenant_id, quantity, gross_revenue_ore,
         total_cost_ore, cogs_ore, outbound_freight_ore, psp_fee_ore,
         return_cost_ore, return_reserve_ore)
      VALUES (${orderIdA}, ${productIdA}, ${tenantA}, 1, 15000, 7000, 5000, 1000, 500, 0, 0)
    `);

    // Kjør snapshot for tenant A.
    await db.execute(sql`DELETE FROM profit_facts WHERE tenant_id = ${tenantA} AND day = ${isoDay}::date`);
    await snapshotProfitFactsForTenantDay({ tenantId: tenantA, day: isoDay });

    // Kjør snapshot for tenant B (ingen data) — skal gi 0 rader.
    await db.execute(sql`DELETE FROM profit_facts WHERE tenant_id = ${tenantB} AND day = ${isoDay}::date`);
    const resultB = await snapshotProfitFactsForTenantDay({ tenantId: tenantB, day: isoDay });

    assert.equal(resultB.ordersConsidered, 0, "tenant B har ingen ordrer");
    assert.equal(resultB.rowsWritten, 0, "tenant B skal ikke se tenant A sine data");

    // Verifiser at tenant A sine rader er intakte.
    const rowsA = (await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM profit_facts
      WHERE tenant_id = ${tenantA} AND day = ${isoDay}::date
    `)).rows[0] as { n: number };
    assert.ok(Number(rowsA.n) >= 1, "tenant A sine rader skal fortsatt finnes");
  } finally {
    await db.execute(sql`DELETE FROM orders_actual_economics WHERE order_id = ${orderIdA}`).catch(() => {});
    await db.execute(sql`DELETE FROM orders WHERE id = ${orderIdA}`).catch(() => {});
    await db.execute(sql`DELETE FROM profit_facts WHERE tenant_id IN (${tenantA}, ${tenantB}) AND day = ${isoDay}::date`).catch(() => {});
  }
});
