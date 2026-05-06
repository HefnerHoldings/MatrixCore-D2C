// Integrasjonstester for MCP-eksperimentet: tenant-isolasjon (allowlist
// per klient), scope-håndheving, per-klient rate-limit og happy-path
// for søk/kurv. Verktøyene kalles direkte via `__test_only`-eksporten.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { sql, eq, and, inArray } from "drizzle-orm";

import { db } from "../db";
import { products, productInventory } from "@shared/schema";
import { orders } from "@shared/schema/orders";
import { payments } from "@shared/schema/payments";
import { mcpClients, frontProducts } from "@shared/schema/mcp";
import type { McpClient } from "@shared/schema/mcp";
import { __test_only as mcp } from "./mcp";
import { paymentEventBus } from "../services/payments/payment-event-bus";
import {
  __test_only_resetMcpRateBuckets,
  __test_only_tickRate,
} from "../middleware/mcp-auth";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TAG = `mcp-test-${process.pid}-${Date.now()}`;
const SLUG_A = `${TAG}-front-a`;
const SLUG_B = `${TAG}-front-b`;
const SKU_A = `${TAG}-SKU-A`;
const SKU_B = `${TAG}-SKU-B`;

let productAId = "";
let productBId = "";
let clientAFull: McpClient;
let clientBFull: McpClient;
let clientAReadOnly: McpClient;

async function ensureMcpTables(): Promise<void> {
  // mcp.ts setter opp tabellene under registerMcpRoutes; vi kjører ikke
  // hele registreringen her, så dupliser DDL-en idempotent.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS mcp_clients (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      front_id varchar NOT NULL,
      display_name text NOT NULL,
      api_key_hash text NOT NULL DEFAULT '0000000000000000000000000000000000000000000000000000000000000000',
      api_key_hint text,
      scopes text[] DEFAULT ARRAY['catalog.read','cart.write','checkout.write']::text[],
      rate_limit_per_min integer DEFAULT 60,
      allowed_product_ids text[] DEFAULT ARRAY[]::text[],
      is_active boolean DEFAULT true,
      rotated_at timestamp,
      last_used_at timestamp,
      created_at timestamp NOT NULL DEFAULT NOW(),
      updated_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  await db.execute(sql`ALTER TABLE mcp_clients ADD COLUMN IF NOT EXISTS allowed_product_ids text[] DEFAULT ARRAY[]::text[];`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS front_products (
      front_id varchar NOT NULL,
      product_id varchar NOT NULL,
      created_at timestamp NOT NULL DEFAULT NOW(),
      PRIMARY KEY (front_id, product_id)
    );
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS mcp_action_log (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      client_id varchar NOT NULL,
      front_id varchar NOT NULL,
      tool text NOT NULL,
      params jsonb DEFAULT '{}'::jsonb,
      result jsonb DEFAULT '{}'::jsonb,
      status text NOT NULL DEFAULT 'ok',
      error_code text,
      duration_ms integer,
      ip_address text,
      created_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
}

async function seed(): Promise<void> {
  // Produkt A — kun for klient A.
  const [pa] = await db.insert(products).values({
    name: `Test Product A (${TAG})`,
    slug: SLUG_A,
    description: "Tenant A katalog",
    status: "active",
  }).returning();
  productAId = pa.id;
  await db.insert(productInventory).values({
    sku: SKU_A,
    productId: productAId,
    productName: pa.name,
    stockQuantity: 50,
    stockStatus: "instock",
    manageStock: true,
    priceOre: 19900,
  });

  // Produkt B — kun for klient B.
  const [pb] = await db.insert(products).values({
    name: `Test Product B (${TAG})`,
    slug: SLUG_B,
    description: "Tenant B katalog",
    status: "active",
  }).returning();
  productBId = pb.id;
  await db.insert(productInventory).values({
    sku: SKU_B,
    productId: productBId,
    productName: pb.name,
    stockQuantity: 50,
    stockStatus: "instock",
    manageStock: true,
    priceOre: 24900,
  });

  // Front-produkt-koblinger: A er på front-a, B er på front-b.
  await db.insert(frontProducts).values([
    { frontId: `${TAG}-front-a`, productId: productAId },
    { frontId: `${TAG}-front-b`, productId: productBId },
  ]);

  // Klient A med full scope og allowlist = [A].
  const [ca] = await db.insert(mcpClients).values({
    frontId: `${TAG}-front-a`,
    displayName: "Test client A (full scope)",
    apiKeyHash: "a".repeat(64),
    apiKeyHint: "mcp_…aaaa",
    scopes: ["catalog.read", "cart.write", "checkout.write"],
    rateLimitPerMin: 5,
    allowedProductIds: [productAId],
    isActive: true,
  }).returning();
  clientAFull = ca;

  // Klient B med full scope og allowlist = [B].
  const [cb] = await db.insert(mcpClients).values({
    frontId: `${TAG}-front-b`,
    displayName: "Test client B (full scope)",
    apiKeyHash: "b".repeat(64),
    apiKeyHint: "mcp_…bbbb",
    scopes: ["catalog.read", "cart.write", "checkout.write"],
    rateLimitPerMin: 60,
    allowedProductIds: [productBId],
    isActive: true,
  }).returning();
  clientBFull = cb;

  // Klient A i read-only-modus (ingen checkout) for scope-test.
  const [car] = await db.insert(mcpClients).values({
    frontId: `${TAG}-front-a`,
    displayName: "Test client A (read-only)",
    apiKeyHash: "c".repeat(64),
    apiKeyHint: "mcp_…cccc",
    scopes: ["catalog.read"],
    rateLimitPerMin: 60,
    allowedProductIds: [productAId],
    isActive: true,
  }).returning();
  clientAReadOnly = car;
}

async function cleanup(): Promise<void> {
  try {
    await db.execute(sql`DELETE FROM mcp_action_log WHERE front_id LIKE ${`${TAG}%`}`);
  } catch { /* ignore */ }
  await db.delete(frontProducts).where(inArray(frontProducts.frontId, [`${TAG}-front-a`, `${TAG}-front-b`]));
  await db.delete(mcpClients).where(inArray(mcpClients.id, [
    clientAFull?.id, clientBFull?.id, clientAReadOnly?.id,
  ].filter((x): x is string => !!x)));
  if (productAId) await db.delete(productInventory).where(eq(productInventory.productId, productAId));
  if (productBId) await db.delete(productInventory).where(eq(productInventory.productId, productBId));
  if (productAId) await db.delete(products).where(eq(products.id, productAId));
  if (productBId) await db.delete(products).where(eq(products.id, productBId));
}

describe("MCP tenant-isolasjon, scopes og rate-limit", { skip: SKIP }, () => {
  before(async () => {
    await ensureMcpTables();
    await seed();
    __test_only_resetMcpRateBuckets();
  });

  after(async () => {
    await cleanup();
    __test_only_resetMcpRateBuckets();
  });

  // -----------------------------------------------------------------
  // 1) Cross-tenant isolation
  // -----------------------------------------------------------------
  it("search_catalog returnerer kun produkter på klientens allowlist", async () => {
    const aRes = (await mcp.tool_search_catalog(clientAFull, { query: "Test Product", limit: 25 })) as {
      count: number; products: Array<{ id: string; slug: string }>;
    };
    const aSlugs = aRes.products.map((p) => p.slug);
    assert.ok(aSlugs.includes(SLUG_A), "klient A skal se sitt eget produkt");
    assert.ok(!aSlugs.includes(SLUG_B), "klient A skal IKKE se klient B sitt produkt");

    const bRes = (await mcp.tool_search_catalog(clientBFull, { query: "Test Product", limit: 25 })) as {
      count: number; products: Array<{ id: string; slug: string }>;
    };
    const bSlugs = bRes.products.map((p) => p.slug);
    assert.ok(bSlugs.includes(SLUG_B), "klient B skal se sitt eget produkt");
    assert.ok(!bSlugs.includes(SLUG_A), "klient B skal IKKE se klient A sitt produkt");
  });

  it("get_product på en annen tenants slug returnerer not_found (ikke 'forbidden') så vi ikke lekker eksistens", async () => {
    await assert.rejects(
      mcp.tool_get_product(clientAFull, { id_or_slug: SLUG_B }),
      (err: Error & { code?: string }) => err.code === "not_found",
    );
  });

  it("add_to_cart med en annen tenants SKU returnerer not_found", async () => {
    await assert.rejects(
      mcp.tool_add_to_cart(clientAFull, { sku: SKU_B, quantity: 1 }),
      (err: Error & { code?: string }) => err.code === "not_found",
    );
  });

  it("Task #761 — search_catalog filtrerer ut produkter som ikke er på klientens front, selv når allowlist tillater dem", async () => {
    // Stale allowlist: gi klient A en allowlist som også inneholder
    // produkt B. Produkt B er ikke i front_products for klient A sin
    // front, så det skal IKKE dukke opp i søk.
    const stale: McpClient = { ...clientAFull, allowedProductIds: [productAId, productBId] };
    const sr = (await mcp.tool_search_catalog(stale, { query: "Test Product", limit: 25 })) as {
      count: number; products: Array<{ id: string; slug: string }>;
    };
    const slugs = sr.products.map((p) => p.slug);
    assert.ok(slugs.includes(SLUG_A), "klient A skal fortsatt se sitt eget produkt");
    assert.ok(!slugs.includes(SLUG_B), "klient A skal IKKE se produkt B selv om allowlist tillater det — det er ikke på fronten");
  });

  it("Task #761 — get_product returnerer not_found for produkter som ikke er på klientens front, selv når allowlist tillater dem", async () => {
    const stale: McpClient = { ...clientAFull, allowedProductIds: [productAId, productBId] };
    await assert.rejects(
      mcp.tool_get_product(stale, { id_or_slug: SLUG_B }),
      (err: Error & { code?: string }) => err.code === "not_found",
    );
    await assert.rejects(
      mcp.tool_get_product(stale, { id_or_slug: productBId }),
      (err: Error & { code?: string }) => err.code === "not_found",
    );
  });

  it("Task #1081 — tom allowlist betyr 'hele frontens katalog' (ikke 'ingenting')", async () => {
    const empty: McpClient = { ...clientAFull, allowedProductIds: [] };
    // Søk skal returnere produkter på fronten (her: produkt A), uten
    // å lekke produkter fra en annen front.
    const sr = (await mcp.tool_search_catalog(empty, { query: "Test Product", limit: 25 })) as {
      count: number; products: Array<{ slug: string }>;
    };
    const slugs = sr.products.map((p) => p.slug);
    assert.ok(slugs.includes(SLUG_A), "tom allowlist skal eksponere hele frontens katalog");
    assert.ok(!slugs.includes(SLUG_B), "tom allowlist skal IKKE eksponere produkter fra en annen front");

    // get_product på et produkt på fronten skal nå funke.
    const gp = (await mcp.tool_get_product(empty, { id_or_slug: SLUG_A })) as { slug: string };
    assert.equal(gp.slug, SLUG_A);

    // Men produkter på en ANNEN front skal fortsatt 404-e (front-grensen
    // gjelder fortsatt).
    await assert.rejects(
      mcp.tool_get_product(empty, { id_or_slug: SLUG_B }),
      (err: Error & { code?: string }) => err.code === "not_found",
    );

    // add_to_cart på SKU på fronten skal funke.
    const add = (await mcp.tool_add_to_cart(empty, { sku: SKU_A, quantity: 1 })) as {
      cart_id: string; items: Array<{ sku: string }>;
    };
    assert.equal(add.items[0].sku, SKU_A);

    // …men en SKU fra en annen front skal fortsatt 404-e.
    await assert.rejects(
      mcp.tool_add_to_cart(empty, { sku: SKU_B, quantity: 1 }),
      (err: Error & { code?: string }) => err.code === "not_found",
    );
  });

  it("Task #1081 — ikke-tom allowlist virker fortsatt som en innsnevring (pilot-SKU)", async () => {
    // Legg til et ekstra produkt C på samme front som klient A, og
    // begrens klienten til kun produkt A (pilot-modus).
    const [pc] = await db.insert(products).values({
      name: `Test Product C (${TAG})`,
      slug: `${TAG}-front-a-c`,
      description: "Pilot-innsnevring",
      status: "active",
    }).returning();
    await db.insert(productInventory).values({
      sku: `${TAG}-SKU-C`,
      productId: pc.id,
      productName: pc.name,
      stockQuantity: 5,
      stockStatus: "instock",
      manageStock: true,
      priceOre: 9900,
    });
    await db.insert(frontProducts).values({ frontId: `${TAG}-front-a`, productId: pc.id });

    try {
      const narrowed: McpClient = { ...clientAFull, allowedProductIds: [productAId] };
      const sr = (await mcp.tool_search_catalog(narrowed, { query: "Test Product", limit: 25 })) as {
        count: number; products: Array<{ slug: string }>;
      };
      const slugs = sr.products.map((p) => p.slug);
      assert.ok(slugs.includes(SLUG_A), "produkt A skal være med (i allowlist)");
      assert.ok(!slugs.includes(`${TAG}-front-a-c`), "produkt C skal være utenfor pilot-allowlist");

      await assert.rejects(
        mcp.tool_get_product(narrowed, { id_or_slug: `${TAG}-front-a-c` }),
        (err: Error & { code?: string }) => err.code === "not_found",
      );
      await assert.rejects(
        mcp.tool_add_to_cart(narrowed, { sku: `${TAG}-SKU-C`, quantity: 1 }),
        (err: Error & { code?: string }) => err.code === "not_found",
      );
    } finally {
      await db.delete(frontProducts).where(and(
        eq(frontProducts.frontId, `${TAG}-front-a`),
        eq(frontProducts.productId, pc.id),
      ));
      await db.delete(productInventory).where(eq(productInventory.productId, pc.id));
      await db.delete(products).where(eq(products.id, pc.id));
    }
  });

  // -----------------------------------------------------------------
  // 2) Scope-håndheving
  // -----------------------------------------------------------------
  it("hasScope blokkerer checkout for read-only-klient og slipper gjennom for full-scope", () => {
    assert.equal(mcp.hasScope(clientAReadOnly, "checkout.write"), false);
    assert.equal(mcp.hasScope(clientAReadOnly, "cart.write"), false);
    assert.equal(mcp.hasScope(clientAReadOnly, "catalog.read"), true);

    assert.equal(mcp.hasScope(clientAFull, "checkout.write"), true);
    assert.equal(mcp.hasScope(clientAFull, "cart.write"), true);
    assert.equal(mcp.hasScope(clientAFull, "catalog.read"), true);
  });

  it("TOOL_DEFS-filtreringen viser kun verktøy klienten har scope for", () => {
    const allowedForReadOnly = mcp.TOOL_DEFS
      .filter((d) => mcp.hasScope(clientAReadOnly, d.requiredScope))
      .map((d) => d.name)
      .sort();
    assert.deepEqual(allowedForReadOnly, ["get_product", "search_catalog"]);

    const allowedForFull = mcp.TOOL_DEFS
      .filter((d) => mcp.hasScope(clientAFull, d.requiredScope))
      .map((d) => d.name)
      .sort();
    assert.deepEqual(allowedForFull, ["add_to_cart", "checkout", "checkout_status", "get_cart", "get_product", "search_catalog"]);
  });

  // -----------------------------------------------------------------
  // 3) Per-klient rate-limit
  // -----------------------------------------------------------------
  it("rate-bucket slipper gjennom under grensen og blokkerer over", () => {
    __test_only_resetMcpRateBuckets();
    const id = `rate-test-${TAG}`;
    for (let i = 0; i < 3; i++) {
      const r = __test_only_tickRate(id, 3);
      assert.equal(r.allowed, true, `kall ${i + 1} skal slippe gjennom`);
    }
    const blocked = __test_only_tickRate(id, 3);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSec >= 1, "retryAfterSec skal være >=1 sek");
    // En annen klient skal ha sin egen bucket — ikke deles.
    const other = __test_only_tickRate(`${id}-other`, 3);
    assert.equal(other.allowed, true);
  });

  // -----------------------------------------------------------------
  // 4) Full flyt (uten checkout-PSP-init)
  // -----------------------------------------------------------------
  it("full flyt: search → get → add → get_cart fungerer for klient med riktig scope+allowlist", async () => {
    const sr = (await mcp.tool_search_catalog(clientAFull, { query: "Test Product A", limit: 10 })) as {
      count: number; products: Array<{ id: string; slug: string }>;
    };
    assert.ok(sr.count >= 1);

    const gp = (await mcp.tool_get_product(clientAFull, { id_or_slug: SLUG_A })) as {
      id: string; slug: string; variants: Array<{ sku: string }>;
    };
    assert.equal(gp.slug, SLUG_A);
    assert.ok(gp.variants.some((v) => v.sku === SKU_A));

    const add = (await mcp.tool_add_to_cart(clientAFull, { sku: SKU_A, quantity: 2 })) as {
      cart_id: string; total_ore: number; items: Array<{ sku: string; quantity: number }>;
    };
    assert.ok(add.cart_id);
    assert.equal(add.items.length, 1);
    assert.equal(add.items[0].quantity, 2);
    assert.equal(add.total_ore, 19900 * 2);

    const cart = (await mcp.tool_get_cart(clientAFull, { cart_id: add.cart_id })) as {
      cart_id: string; items: Array<{ sku: string; quantity: number }>; total_ore: number;
    };
    assert.equal(cart.cart_id, add.cart_id);
    assert.equal(cart.items.length, 1);
    assert.equal(cart.items[0].sku, SKU_A);
    assert.equal(cart.items[0].quantity, 2);
    assert.equal(cart.total_ore, 19900 * 2);

    // Cart-isolasjon: klient B kan ikke laste klient A sin kurv selv
    // om B har cart_id-en. Returnerer 'forbidden'.
    await assert.rejects(
      mcp.tool_get_cart(clientBFull, { cart_id: add.cart_id }),
      (err: Error & { code?: string }) => err.code === "forbidden",
    );
  });

  // -----------------------------------------------------------------
  // 5) Task #1083 — checkout_status long-poll via payment-event-bus
  // -----------------------------------------------------------------
  describe("checkout_status long-poll (Task #1083)", () => {
    let testOrderId = "";

    before(async () => {
      paymentEventBus.__resetForTests();
      const [order] = await db.insert(orders).values({
        firstName: "Test",
        lastName: "Webhook",
        email: `wh-${TAG}@example.com`,
        phone: "+4799999999",
        frontId: clientAFull.frontId,
        status: "awaiting_payment",
      }).returning();
      testOrderId = order.id;
      await db.insert(payments).values({
        orderId: testOrderId,
        frontId: clientAFull.frontId,
        provider: "vipps",
        status: "pending",
        amount: 19900,
        currency: "NOK",
        // Bevisst null providerPaymentIntentId — sikrer at fallback PSP-
        // fetch ville no-op'et, slik at testen er stabil uavhengig av
        // PSP-konfig i test-DB. Long-poll-grenen skal aldri komme dit.
        metadata: { redirectUrl: "https://example.test/vipps-pay" },
      });
    });

    after(async () => {
      paymentEventBus.__resetForTests();
      if (testOrderId) {
        await db.delete(payments).where(eq(payments.orderId, testOrderId));
        await db.delete(orders).where(eq(orders.id, testOrderId));
      }
    });

    it("event på bussen vekker waiteren og returnerer terminal status fra DB (source=webhook_event)", async () => {
      const waiter = mcp.tool_checkout_status(
        clientAFull,
        { order_id: testOrderId, wait_ms: 2000 },
      );
      // Simuler at webhook-handleren har skrevet ferdig-status og
      // publisert på bussen.
      setTimeout(async () => {
        await db.update(payments)
          .set({ status: "succeeded", updatedAt: new Date() })
          .where(eq(payments.orderId, testOrderId));
        paymentEventBus.publish({
          orderId: testOrderId,
          status: "succeeded",
          provider: "vipps",
        });
      }, 25);
      const out = (await waiter) as {
        status: string; is_terminal: boolean; source?: string;
      };
      assert.equal(out.status, "succeeded");
      assert.equal(out.is_terminal, true);
      assert.equal(out.source, "webhook_event");
    });

    it("DB-status allerede terminal (re-tilkobling) returneres umiddelbart med source=db_cached", async () => {
      // payments-raden står fortsatt på 'succeeded' fra forrige test.
      const out = (await mcp.tool_checkout_status(
        clientAFull,
        { order_id: testOrderId, wait_ms: 5000 },
      )) as { status: string; is_terminal: boolean; source?: string };
      assert.equal(out.status, "succeeded");
      assert.equal(out.is_terminal, true);
      assert.equal(out.source, "db_cached");
    });

    it("uten wait_ms hopper vi over bussen (gjør live PSP-fetch / fallback) og returnerer ikke `source`-feltet", async () => {
      // Reset tilbake til pending og null bus-state slik at long-poll
      // ikke får en stale terminal-event.
      paymentEventBus.__resetForTests();
      await db.update(payments)
        .set({ status: "pending", updatedAt: new Date() })
        .where(eq(payments.orderId, testOrderId));
      const out = (await mcp.tool_checkout_status(
        clientAFull,
        { order_id: testOrderId },
      )) as { status: string; is_terminal: boolean; source?: string };
      // Uten providerPaymentIntentId hopper PSP-fetch over og vi
      // returnerer lagret status fra DB. `source` settes ikke (det er
      // long-poll-spesifikt).
      assert.equal(out.status, "pending");
      assert.equal(out.is_terminal, false);
      assert.equal(out.source, undefined);
    });
  });
});
