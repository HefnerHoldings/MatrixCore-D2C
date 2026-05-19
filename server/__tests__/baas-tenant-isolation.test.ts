// Task #2319 — Tenant-håndhevelse i BaaS-rutene.
//
// Verifiserer at en BaaS API-nøkkel fra tenant A aldri kan lese eller
// skrive på rader som tilhører tenant B:
//   1. GET /api/v1/orders/:id        — 404 cross-tenant.
//   2. GET /api/v1/orders            — LIST filtrert til kallers tenant.
//   3. GET /api/v1/products/:id      — 404 cross-tenant.
//   4. GET /api/v1/products          — LIST filtrert.
//   5. PATCH /api/v1/products/:id    — 404 cross-tenant (skriver ikke).
//   6. GET /api/v1/customers/:id     — 404 cross-tenant.
//   7. GET /api/v1/customers         — LIST filtrert.
//   8. GET /api/v1/inventory/:sku    — 404 cross-tenant (join via product).
//   9. GET /api/v1/inventory         — LIST filtrert.
//
// Krever DATABASE_URL — hopper ellers (samme mønster som
// booking-events-cross-front.test.ts).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { sql, inArray } from "drizzle-orm";

import { db } from "../db";
import {
  baasApiKeys,
  baasWebhookEndpoints,
  customers,
  orders,
  products,
  productInventory,
} from "@shared/schema";
import { registerOrdersV1 } from "../api-public/routes/orders";
import { registerProductsV1 } from "../api-public/routes/products";
import { registerCustomersV1 } from "../api-public/routes/customers";
import { registerInventoryV1 } from "../api-public/routes/inventory";
import { registerWebhooksV1 } from "../api-public/routes/webhooks";
import { registerDevicesV1 } from "../api-public/routes/devices";
import { generateApiKey } from "../api-public/middleware/api-key-auth";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  registerOrdersV1(app);
  registerProductsV1(app);
  registerCustomersV1(app);
  registerInventoryV1(app);
  registerWebhooksV1(app);
  registerDevicesV1(app);
  return app;
}

interface JsonResponse { status: number; body: any }

function call(
  app: express.Express,
  method: string,
  path: string,
  token: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : undefined;
      const headers: Record<string, string> = {
        authorization: `Bearer ${token}`,
        ...(extraHeaders ?? {}),
      };
      if (data) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(data));
      }
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: buf });
            }
          });
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("BaaS — tenant isolation (Task #2319)", { skip: SKIP }, () => {
  const app = makeApp();
  const tag = `t2319-${Date.now()}`;
  const tenantA = `tenantA-${tag}`;
  const tenantB = `tenantB-${tag}`;

  // Genererte API-nøkler.
  const keyA = generateApiKey("test");
  const keyB = generateApiKey("test");

  // Fixture-IDer for tenant A.
  const orderAId = `o-a-${tag}`;
  const productAId = `p-a-${tag}`;
  const customerAId = `c-a-${tag}`;
  const skuA = `sku-a-${tag}`;
  const webhookAId = `wh-a-${tag}`;
  const deviceADeviceId = `dev-a-${tag}`;

  // Tilsvarende rader for tenant B (så LIST-asserter også verifiserer
  // at egne rader vises).
  const orderBId = `o-b-${tag}`;
  const productBId = `p-b-${tag}`;
  const customerBId = `c-b-${tag}`;
  const skuB = `sku-b-${tag}`;
  const webhookBId = `wh-b-${tag}`;

  before(async () => {
    // API-nøkler — wide scope så ingen scope-sjekk feiler oss før
    // tenant-filteret kan teste isolasjon.
    await db.insert(baasApiKeys).values([
      {
        tenantId: tenantA,
        name: `key-a-${tag}`,
        keyPrefix: keyA.prefix,
        keyHash: keyA.hash,
        scopes: ["*"],
        environment: "test",
      },
      {
        tenantId: tenantB,
        name: `key-b-${tag}`,
        keyPrefix: keyB.prefix,
        keyHash: keyB.hash,
        scopes: ["*"],
        environment: "test",
      },
    ] as never);

    // Orders.
    await db.insert(orders).values([
      {
        id: orderAId,
        tenantId: tenantA,
        firstName: "A", lastName: "A",
        email: `a-${tag}@x.test`, phone: `+47900${Date.now() % 100000}1`,
        orderValue: 10000, currency: "NOK", status: "pending",
      },
      {
        id: orderBId,
        tenantId: tenantB,
        firstName: "B", lastName: "B",
        email: `b-${tag}@x.test`, phone: `+47900${Date.now() % 100000}2`,
        orderValue: 20000, currency: "NOK", status: "pending",
      },
    ] as never);

    // Products.
    await db.insert(products).values([
      { id: productAId, tenantId: tenantA, name: "Prod A", slug: `prod-a-${tag}` },
      { id: productBId, tenantId: tenantB, name: "Prod B", slug: `prod-b-${tag}` },
    ] as never);

    // Customers.
    await db.insert(customers).values([
      {
        id: customerAId, tenantId: tenantA,
        email: `cust-a-${tag}@x.test`, phone: `+47901${Date.now() % 100000}1`,
      },
      {
        id: customerBId, tenantId: tenantB,
        email: `cust-b-${tag}@x.test`, phone: `+47901${Date.now() % 100000}2`,
      },
    ] as never);

    // Inventory — tenant-scope skjer via join på products.tenant_id.
    await db.insert(productInventory).values([
      { sku: skuA, productId: productAId, productName: "Prod A", stockQuantity: 5 },
      { sku: skuB, productId: productBId, productName: "Prod B", stockQuantity: 7 },
    ] as never);

    // Webhooks pr tenant.
    await db.insert(baasWebhookEndpoints).values([
      {
        id: webhookAId, tenantId: tenantA, url: "https://example.com/a",
        secret: `whsec_a_${tag}`, eventTypes: ["*"], enabled: true,
      },
      {
        id: webhookBId, tenantId: tenantB, url: "https://example.com/b",
        secret: `whsec_b_${tag}`, eventTypes: ["*"], enabled: true,
      },
    ] as never);

    // Device for tenant A (brukes til DELETE cross-tenant-test).
    await db.execute(sql`
      INSERT INTO mobile_devices (
        tenant_id, device_id, push_token, os, app_version, last_seen_at
      ) VALUES (
        ${tenantA}, ${deviceADeviceId}, 'tok', 'ios', '1.0.0', NOW()
      )
    `);
  });

  after(async () => {
    // Beste innsats opprydning.
    await db.execute(sql`DELETE FROM mobile_devices WHERE device_id = ${deviceADeviceId}`).catch(() => {});
    await db.delete(baasWebhookEndpoints).where(inArray(baasWebhookEndpoints.id, [webhookAId, webhookBId])).catch(() => {});
    await db.delete(productInventory).where(inArray(productInventory.sku, [skuA, skuB])).catch(() => {});
    await db.delete(products).where(inArray(products.id, [productAId, productBId])).catch(() => {});
    await db.delete(customers).where(inArray(customers.id, [customerAId, customerBId])).catch(() => {});
    await db.delete(orders).where(inArray(orders.id, [orderAId, orderBId])).catch(() => {});
    await db.execute(sql`DELETE FROM baas_api_keys WHERE key_hash IN (${keyA.hash}, ${keyB.hash})`).catch(() => {});
  });

  // -------- Orders --------
  it("GET /api/v1/orders/:id — tenant B kan ikke se tenant A's ordre", async () => {
    const r = await call(app, "GET", `/api/v1/orders/${orderAId}`, keyB.raw);
    assert.equal(r.status, 404);
    assert.equal(r.body?.code, "order_not_found");
  });

  it("GET /api/v1/orders/:id — tenant A ser egen ordre", async () => {
    const r = await call(app, "GET", `/api/v1/orders/${orderAId}`, keyA.raw);
    assert.equal(r.status, 200);
    assert.equal(r.body?.data?.id, orderAId);
    assert.equal(r.body?.data?.tenant_id, tenantA);
  });

  it("GET /api/v1/orders — LIST inneholder kun egen tenant", async () => {
    const r = await call(app, "GET", `/api/v1/orders?limit=100`, keyB.raw);
    assert.equal(r.status, 200);
    const ids = (r.body?.data ?? []).map((d: { id: string }) => d.id);
    assert.ok(!ids.includes(orderAId), "tenant B skal ikke se tenant A's ordre i LIST");
    assert.ok(ids.includes(orderBId), "tenant B skal se egen ordre i LIST");
  });

  // -------- Products --------
  it("GET /api/v1/products/:id — cross-tenant gir 404", async () => {
    const r = await call(app, "GET", `/api/v1/products/${productAId}`, keyB.raw);
    assert.equal(r.status, 404);
    assert.equal(r.body?.code, "product_not_found");
  });

  it("GET /api/v1/products — LIST filtrert", async () => {
    const r = await call(app, "GET", `/api/v1/products?limit=100`, keyB.raw);
    assert.equal(r.status, 200);
    const ids = (r.body?.data ?? []).map((d: { id: string }) => d.id);
    assert.ok(!ids.includes(productAId));
    assert.ok(ids.includes(productBId));
  });

  it("PATCH /api/v1/products/:id — cross-tenant gir 404 og endrer ikke raden", async () => {
    const r = await call(
      app, "PATCH", `/api/v1/products/${productAId}`, keyB.raw,
      { name: "HACKED" },
      { "Idempotency-Key": `idem-patch-${tag}-1` },
    );
    assert.equal(r.status, 404);
    assert.equal(r.body?.code, "product_not_found");
    // Verifiser at navnet faktisk ikke ble endret.
    const rows = await db.execute(sql`SELECT name FROM products WHERE id = ${productAId}`);
    const name = ((rows as unknown as { rows?: Array<{ name: string }> }).rows ?? [])[0]?.name;
    assert.equal(name, "Prod A");
  });

  // -------- Customers --------
  it("GET /api/v1/customers/:id — cross-tenant gir 404", async () => {
    const r = await call(app, "GET", `/api/v1/customers/${customerAId}`, keyB.raw);
    assert.equal(r.status, 404);
    assert.equal(r.body?.code, "customer_not_found");
  });

  it("GET /api/v1/customers — LIST filtrert", async () => {
    const r = await call(app, "GET", `/api/v1/customers?limit=100`, keyB.raw);
    assert.equal(r.status, 200);
    const ids = (r.body?.data ?? []).map((d: { id: string }) => d.id);
    assert.ok(!ids.includes(customerAId));
    assert.ok(ids.includes(customerBId));
  });

  // -------- Inventory --------
  it("GET /api/v1/inventory/:sku — cross-tenant gir 404 (join via product)", async () => {
    const r = await call(app, "GET", `/api/v1/inventory/${skuA}`, keyB.raw);
    assert.equal(r.status, 404);
    assert.equal(r.body?.code, "sku_not_found");
  });

  it("GET /api/v1/inventory — LIST filtrert pr tenant", async () => {
    const r = await call(app, "GET", `/api/v1/inventory?limit=100`, keyB.raw);
    assert.equal(r.status, 200);
    const skus = (r.body?.data ?? []).map((d: { sku: string }) => d.sku);
    assert.ok(!skus.includes(skuA), "tenant B skal ikke se tenant A's SKU");
    assert.ok(skus.includes(skuB), "tenant B skal se egen SKU");
  });

  it("PATCH /api/v1/inventory/:sku — cross-tenant gir 404 og endrer ikke lager", async () => {
    const r = await call(
      app, "PATCH", `/api/v1/inventory/${skuA}`, keyB.raw,
      { stockQuantity: 999 },
      { "Idempotency-Key": `idem-inv-${tag}-1` },
    );
    assert.equal(r.status, 404);
    assert.equal(r.body?.code, "sku_not_found");
    // Lager skal være urørt.
    const rows = await db.execute(sql`SELECT stock_quantity FROM product_inventory WHERE sku = ${skuA}`);
    const q = ((rows as unknown as { rows?: Array<{ stock_quantity: number }> }).rows ?? [])[0]?.stock_quantity;
    assert.equal(Number(q), 5);
  });

  // -------- POST-path: opprettelse forces alltid kallers tenant --------
  it("POST /api/v1/orders — ny ordre får alltid tenant_id fra API-key (kan ikke spoofes)", async () => {
    const r = await call(
      app, "POST", `/api/v1/orders`, keyA.raw,
      {
        // Forsøk å lure inn en annen tenantId — feltet finnes ikke i
        // input-schemaet, så det ignoreres uansett, men vi tester at
        // server-sidens tenantId fra ctx vinner.
        tenantId: tenantB,
        firstName: "X", lastName: "Y",
        email: `post-${tag}@x.test`, phone: `+47902${Date.now() % 100000}1`,
        orderValueOre: 1234,
      },
      { "Idempotency-Key": `idem-order-post-${tag}` },
    );
    assert.equal(r.status, 201);
    const newId = r.body?.data?.id;
    assert.ok(newId, "skal returnere ny id");
    try {
      assert.equal(r.body?.data?.tenant_id, tenantA);
      // Cross-tenant lookup må gi 404.
      const get = await call(app, "GET", `/api/v1/orders/${newId}`, keyB.raw);
      assert.equal(get.status, 404);
    } finally {
      await db.execute(sql`DELETE FROM orders WHERE id = ${newId}`).catch(() => {});
    }
  });

  it("POST /api/v1/products — ny produkt får alltid tenant_id fra API-key", async () => {
    const slug = `post-prod-${tag}`;
    const r = await call(
      app, "POST", `/api/v1/products`, keyA.raw,
      { tenantId: tenantB, name: "POST prod", slug },
      { "Idempotency-Key": `idem-prod-post-${tag}` },
    );
    assert.equal(r.status, 201);
    const newId = r.body?.data?.id;
    try {
      assert.equal(r.body?.data?.tenant_id, tenantA);
      const get = await call(app, "GET", `/api/v1/products/${newId}`, keyB.raw);
      assert.equal(get.status, 404);
    } finally {
      await db.execute(sql`DELETE FROM products WHERE id = ${newId}`).catch(() => {});
    }
  });

  it("POST /api/v1/customers — ny kunde får alltid tenant_id fra API-key", async () => {
    const r = await call(
      app, "POST", `/api/v1/customers`, keyA.raw,
      {
        tenantId: tenantB,
        email: `post-cust-${tag}@x.test`,
        phone: `+47903${Date.now() % 100000}1`,
      },
      { "Idempotency-Key": `idem-cust-post-${tag}` },
    );
    assert.equal(r.status, 201);
    const newId = r.body?.data?.id;
    try {
      assert.equal(r.body?.data?.tenant_id, tenantA);
      const get = await call(app, "GET", `/api/v1/customers/${newId}`, keyB.raw);
      assert.equal(get.status, 404);
    } finally {
      await db.execute(sql`DELETE FROM customers WHERE id = ${newId}`).catch(() => {});
    }
  });

  // -------- Webhooks --------
  it("GET /api/v1/webhooks — LIST filtrert pr tenant", async () => {
    const r = await call(app, "GET", `/api/v1/webhooks`, keyB.raw);
    assert.equal(r.status, 200);
    const ids = (r.body?.data ?? []).map((d: { id: string }) => d.id);
    assert.ok(!ids.includes(webhookAId));
    assert.ok(ids.includes(webhookBId));
  });

  it("DELETE /api/v1/webhooks/:id — cross-tenant gir 404 og raden består", async () => {
    const r = await call(
      app, "DELETE", `/api/v1/webhooks/${webhookAId}`, keyB.raw,
      undefined,
      { "Idempotency-Key": `idem-wh-del-${tag}` },
    );
    assert.equal(r.status, 404);
    const rows = await db.execute(sql`SELECT id FROM baas_webhook_endpoints WHERE id = ${webhookAId}`);
    const found = ((rows as unknown as { rows?: Array<{ id: string }> }).rows ?? []).length;
    assert.equal(found, 1, "tenant A's webhook skal fortsatt eksistere");
  });

  // -------- Devices --------
  it("DELETE /api/v1/devices/:id — cross-tenant kan ikke unregistrere annens device", async () => {
    const r = await call(app, "DELETE", `/api/v1/devices/${deviceADeviceId}`, keyB.raw);
    assert.equal(r.status, 404);
    // Device skal fortsatt være aktiv (unregistered_at IS NULL).
    const rows = await db.execute(sql`
      SELECT unregistered_at FROM mobile_devices
      WHERE tenant_id = ${tenantA} AND device_id = ${deviceADeviceId}
    `);
    const row = ((rows as unknown as { rows?: Array<{ unregistered_at: string | null }> }).rows ?? [])[0];
    assert.ok(row, "device-rad skal finnes");
    assert.equal(row?.unregistered_at, null, "skal ikke være unregistered");
  });
});
