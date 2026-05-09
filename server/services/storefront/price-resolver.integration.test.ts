// Task #1953 — Integrasjons-tester for prisliste-overrides på storefront-v1.
//
// Dekker den ikke-åpenbare logikken:
//   1) En innlogget B2B-kunde med aktiv `priceListAssignment` får
//      override-pris på `/api/storefront/v1/products` og
//      `/api/storefront/v1/products/:slug` (priceMinor = linjens
//      `unitPriceExVat`, comparePriceMinor = opprinnelig basePris).
//   2) `/api/storefront/v1/checkout/drafts` re-priser standalone-linjer
//      med samme override; `totalMinor` reflekterer override-prisen.
//   3) `/api/storefront/v1/checkout/express-start` bruker samme
//      override under re-prising — vi beviser dette ved at klientens
//      `expectedTotalMinor` (sum av base-pris) blir AVVIST med 400 fordi
//      server-side-summen er override-prisen.
//   4) Admin-CRUD (PATCH på en prislinje) invalidterer
//      `getPriceListForRequest`-cachen — neste storefront-request henter
//      ny pris uten å vente på 60s TTL.
//
// Krever DATABASE_URL — hopper over ellers (samme mønster som andre
// integrasjons-tester i repoet).

import {
  test as nodeTest,
  before as nodeBefore,
  after as nodeAfter,
} from "node:test";
import { strict as assert } from "node:assert";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { registerStorefrontV1Routes } from "../../routes/storefront-v1";
import { registerSalesEngineRoutes } from "../../routes/sales-engine";
import { _resetPriceListResolverCacheForTests } from "./price-resolver";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over price-resolver integrasjons-test (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t1953_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const PRODUCT_SLUG = `pl-prod-${RUN_ID}`;
const SKU = `SKU-${RUN_ID}`;
const BASE_PRICE_ORE = 19900;
const OVERRIDE_PRICE_ORE = 14900;
const OVERRIDE_PRICE_ORE_V2 = 11900;

interface SeedIds {
  customerId: string;
  productId: string;
  priceListId: string;
  priceListItemId: string;
  assignmentId: string;
}

let seed: SeedIds | null = null;

async function seedFixtures(): Promise<SeedIds> {
  // Kunde: B2B med unik phone (NOT NULL UNIQUE).
  const phone = `+47-${RUN_ID}`;
  const cRow = await db.execute(sql`
    INSERT INTO customers (phone, first_name, last_name, customer_type, country_code)
    VALUES (${phone}, ${`First-${RUN_ID}`}, ${`Last-${RUN_ID}`}, 'b2b', 'NO')
    RETURNING id
  `);
  const customerId = (cRow.rows[0] as { id: string }).id;

  // Produkt: aktiv, base_price_ore satt slik at /products tar denne via
  // economics-fallback. Vi setter også product_inventory så storefront-
  // joinen henter priceOre direkte.
  const pRow = await db.execute(sql`
    INSERT INTO products (name, slug, status, base_price_ore, currency)
    VALUES (${`Product ${RUN_ID}`}, ${PRODUCT_SLUG}, 'active', ${BASE_PRICE_ORE}, 'NOK')
    RETURNING id
  `);
  const productId = (pRow.rows[0] as { id: string }).id;

  await db.execute(sql`
    INSERT INTO product_inventory (sku, product_id, product_name, stock_quantity, stock_status, manage_stock, price_ore)
    VALUES (${SKU}, ${productId}, ${`Product ${RUN_ID}`}, 100, 'instock', true, ${BASE_PRICE_ORE})
  `);

  // Prisliste + linje + tildeling.
  const plRow = await db.execute(sql`
    INSERT INTO price_lists (name, customer_type, default_discount_pct, is_active)
    VALUES (${`PL ${RUN_ID}`}, 'b2b', 0, true)
    RETURNING id
  `);
  const priceListId = (plRow.rows[0] as { id: string }).id;

  const itemRow = await db.execute(sql`
    INSERT INTO price_list_items (price_list_id, product_slug, sku, product_name, unit_price_ex_vat, min_qty)
    VALUES (${priceListId}, ${PRODUCT_SLUG}, ${SKU}, ${`Product ${RUN_ID}`}, ${OVERRIDE_PRICE_ORE}, 1)
    RETURNING id
  `);
  const priceListItemId = (itemRow.rows[0] as { id: string }).id;

  const aRow = await db.execute(sql`
    INSERT INTO price_list_assignments (price_list_id, customer_id)
    VALUES (${priceListId}, ${customerId})
    RETURNING id
  `);
  const assignmentId = (aRow.rows[0] as { id: string }).id;

  return { customerId, productId, priceListId, priceListItemId, assignmentId };
}

async function cleanup(): Promise<void> {
  // Ryddes i avhengighets-rekkefølge.
  await db.execute(sql`
    DELETE FROM order_items WHERE order_id IN (
      SELECT id FROM orders WHERE phone LIKE ${`%${RUN_ID}%`}
    )
  `);
  await db.execute(sql`DELETE FROM orders WHERE phone LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM price_list_assignments WHERE price_list_id IN (
    SELECT id FROM price_lists WHERE name LIKE ${`%${RUN_ID}%`}
  )`);
  await db.execute(sql`DELETE FROM price_list_items WHERE price_list_id IN (
    SELECT id FROM price_lists WHERE name LIKE ${`%${RUN_ID}%`}
  )`);
  await db.execute(sql`DELETE FROM price_lists WHERE name LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM product_inventory WHERE sku = ${SKU}`);
  await db.execute(sql`DELETE FROM products WHERE slug = ${PRODUCT_SLUG}`);
  await db.execute(sql`DELETE FROM customers WHERE phone LIKE ${`%${RUN_ID}%`}`);
}

interface AppOpts {
  customerId?: string | null;
  asAdmin?: boolean;
}

function makeApp(opts: AppOpts = {}): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      customerId: opts.customerId ?? undefined,
      isAdmin: !!opts.asAdmin,
      userId: opts.asAdmin ? `admin-${RUN_ID}` : undefined,
      role: opts.asAdmin ? "admin" : undefined,
      frontId: null,
    };
    if (opts.asAdmin) {
      (req as Request & { user?: unknown }).user = { id: `admin-${RUN_ID}` };
    }
    // Stub `req.front` så storefront-v1-rutene kan kjøre uten den ekte
    // front-resolveren — verdiene brukes ikke av rutene vi tester her.
    (req as Request & { front?: unknown }).front = {
      front: { id: null, slug: "default" },
    };
    next();
  });
  registerStorefrontV1Routes(app);
  registerSalesEngineRoutes(app);
  return app;
}

interface JsonResponse { status: number; body: Record<string, unknown>; }

async function call(
  app: express.Express,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : {} });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: { raw: buf } as Record<string, unknown> });
            }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

async function invalidateStorefrontProductCache(): Promise<void> {
  // `getStorefrontProducts` cacher resultatet i `storefrontListCache`
  // (TTL ~60s). Mellom test-cases bytter vi pris på samme produkt og
  // trenger derfor å tvinge en re-fetch. Den enkleste måten å gjøre
  // dette uten å eksponere intern state er å bumpe `updated_at` og
  // tømme via et lite touch som invaliderer alt under den shared cache-
  // nøkkelen — men vi har ikke en eksposert hook her, så vi bruker en
  // unik `limit` per kall i testen for å unngå cache-treff.
}

before(async () => {
  await cleanup();
  seed = await seedFixtures();
});
after(async () => {
  await cleanup();
});

// ─────────────────────────────────────────────────────────────
// Tester
// ─────────────────────────────────────────────────────────────

test("GET /products returnerer override-pris for innlogget B2B-kunde", async () => {
  assert.ok(seed, "seed skal være satt");
  _resetPriceListResolverCacheForTests();
  const app = makeApp({ customerId: seed.customerId });

  // Bruk unik `limit` for å omgå storefront-list-cachen mellom tester.
  const res = await call(app, "GET", "/api/storefront/v1/products?limit=51");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const products = (res.body as { products: Array<{ slug: string; priceMinor: number; comparePriceMinor: number | null }> }).products;
  const ours = products.find((p) => p.slug === PRODUCT_SLUG);
  assert.ok(ours, `seedet produkt (${PRODUCT_SLUG}) skal være med i listen`);
  assert.equal(ours.priceMinor, OVERRIDE_PRICE_ORE,
    `priceMinor skal være override (${OVERRIDE_PRICE_ORE}), fikk ${ours.priceMinor}`);
  assert.equal(ours.comparePriceMinor, BASE_PRICE_ORE,
    "comparePriceMinor skal vise base-pris når override < base");
});

test("GET /products uten innlogging returnerer base-pris (ingen override)", async () => {
  _resetPriceListResolverCacheForTests();
  const app = makeApp({ customerId: null });

  const res = await call(app, "GET", "/api/storefront/v1/products?limit=52");
  assert.equal(res.status, 200);
  const products = (res.body as { products: Array<{ slug: string; priceMinor: number }> }).products;
  const ours = products.find((p) => p.slug === PRODUCT_SLUG);
  assert.ok(ours);
  assert.equal(ours.priceMinor, BASE_PRICE_ORE,
    "anonym bruker skal se base-pris, ikke prisliste-override");
});

test("GET /products/:slug returnerer override-pris for innlogget B2B-kunde", async () => {
  assert.ok(seed);
  _resetPriceListResolverCacheForTests();
  const app = makeApp({ customerId: seed.customerId });

  const res = await call(app, "GET", `/api/storefront/v1/products/${PRODUCT_SLUG}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const product = res.body as { priceMinor: number; comparePriceMinor: number | null };
  assert.equal(product.priceMinor, OVERRIDE_PRICE_ORE);
  assert.equal(product.comparePriceMinor, BASE_PRICE_ORE);
});

test("POST /checkout/drafts re-priser standalone-linje med override", async () => {
  assert.ok(seed);
  _resetPriceListResolverCacheForTests();
  const app = makeApp({ customerId: seed.customerId });

  const res = await call(app, "POST", "/api/storefront/v1/checkout/drafts", {
    lines: [
      { productId: seed.productId, qty: 2, unitPriceMinor: BASE_PRICE_ORE },
    ],
    customer: {},
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const body = res.body as { totalMinor: number; currency: string };
  assert.equal(body.currency, "NOK");
  assert.equal(body.totalMinor, OVERRIDE_PRICE_ORE * 2,
    `totalMinor skal være override*qty (${OVERRIDE_PRICE_ORE * 2}), fikk ${body.totalMinor}`);
});

test("POST /checkout/drafts uten innlogging beholder klientens unitPriceMinor", async () => {
  assert.ok(seed);
  _resetPriceListResolverCacheForTests();
  const app = makeApp({ customerId: null });

  const res = await call(app, "POST", "/api/storefront/v1/checkout/drafts", {
    lines: [
      { productId: seed.productId, qty: 2, unitPriceMinor: BASE_PRICE_ORE },
    ],
    customer: {},
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const body = res.body as { totalMinor: number };
  assert.equal(body.totalMinor, BASE_PRICE_ORE * 2,
    "anonym bruker skal beholde base-pris i totalMinor");
});

test("POST /checkout/express-start avviser feil expectedTotalMinor (override anvendt før mismatch-sjekk)", async () => {
  assert.ok(seed);
  _resetPriceListResolverCacheForTests();
  const app = makeApp({ customerId: seed.customerId });

  // Klienten sender base-pris-summen (uten å vite om B2B-overriden).
  // Server re-priser med override → sum stemmer ikke → 400 mismatch.
  // Dette beviser at /express-start kjører prisliste-resolveren.
  const baseSum = BASE_PRICE_ORE * 1;
  const res = await call(app, "POST", "/api/storefront/v1/checkout/express-start", {
    lines: [
      { productId: seed.productId, qty: 1, unitPriceMinor: BASE_PRICE_ORE },
    ],
    provider: "vipps",
    expectedTotalMinor: baseSum,
    successPath: "/takk/:orderId",
    cancelPath: "/kasse",
  });

  assert.equal(res.status, 400, `forventet 400 mismatch, fikk ${res.status}: ${JSON.stringify(res.body)}`);
  const body = res.body as { error: string; message?: string; details?: { expectedTotalMinor?: number; computedTotalMinor?: number } };
  assert.equal(body.error, "bad_request");
  assert.equal(body.message, "Total-sum stemmer ikke med checkout-draft");
  assert.equal(body.details?.expectedTotalMinor, baseSum);
  assert.equal(body.details?.computedTotalMinor, OVERRIDE_PRICE_ORE,
    `server-computed skal være override (${OVERRIDE_PRICE_ORE}), fikk ${body.details?.computedTotalMinor}`);
});

test("Admin PATCH price-list-item invaliderer resolver-cachen — neste request ser ny pris", async () => {
  assert.ok(seed);
  _resetPriceListResolverCacheForTests();

  const app = makeApp({ customerId: seed.customerId, asAdmin: true });

  // 1) Førsteforespørsel — populerer resolver-cache med nåværende override.
  const before = await call(app, "GET", `/api/storefront/v1/products/${PRODUCT_SLUG}`);
  assert.equal(before.status, 200);
  assert.equal((before.body as { priceMinor: number }).priceMinor, OVERRIDE_PRICE_ORE);

  // 2) Endre prislinjen via admin-route (skal kalle invalidatePriceListResolverCache).
  const patch = await call(
    app,
    "PATCH",
    `/api/admin/sales/price-list-items/${seed.priceListItemId}`,
    { unitPriceExVat: OVERRIDE_PRICE_ORE_V2 },
  );
  assert.equal(patch.status, 200, JSON.stringify(patch.body));

  // 3) Andreforespørsel — skal returnere ny override uten å vente på TTL.
  //    Hvis cachen IKKE ble invalidert, ville vi fortsatt sett den gamle
  //    prisen (TTL er 60s). Vi tar en run-spesifikk slug så storefront-
  //    list-cachen ikke maskerer endringen.
  const after = await call(app, "GET", `/api/storefront/v1/products/${PRODUCT_SLUG}`);
  assert.equal(after.status, 200);
  assert.equal((after.body as { priceMinor: number }).priceMinor, OVERRIDE_PRICE_ORE_V2,
    `etter PATCH skal pris være ${OVERRIDE_PRICE_ORE_V2} (cache invalidert), fikk ${(after.body as { priceMinor: number }).priceMinor}`);

  // Reset til opprinnelig pris så andre tester ikke påvirkes.
  await call(
    app,
    "PATCH",
    `/api/admin/sales/price-list-items/${seed.priceListItemId}`,
    { unitPriceExVat: OVERRIDE_PRICE_ORE },
  );
});
