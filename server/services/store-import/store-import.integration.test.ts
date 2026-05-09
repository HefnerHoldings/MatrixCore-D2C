// Task #1091 — Integrasjonstest for re-import via store-import-orkestratoren.
//
// Verifiserer at upsertProductBySource / upsertCustomerBySource /
// upsertOrderBySource oppfører seg idempotent når den samme Woo-payload-en
// strømmes inn to ganger:
//   - Antall rader vokser ikke (per-front (source_platform, source_id)-
//     dedup virker).
//   - Mutable felt (her: name/email/orderValue) blir oppdatert i runde 2.
//   - En jobb med scope.products=false rører IKKE eksisterende produkter.
//
// Vi mocker `globalThis.fetch` slik at Woo-importeren får servert de samme 5
// produktene to ganger uten faktisk nettverkstrafikk. Importeren kjøres
// gjennom `processPendingImportJobs()` (samme inngang som drift-jobben), så
// vi dekker hele kjeden fra worker-claim → streamWooResource → upsert.
//
// Krever DATABASE_URL (test-DB). Hopper over hvis ikke tilgjengelig.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { storeImportJobs, type StoreImportScope } from "@shared/schema";
import {
  processPendingImportJobs,
  type WooImportCredentials,
} from "./index";
import {
  credentialsRefForJob,
  persistCredentials,
  purgeCredentials,
} from "./types";
import { ensureStoreImportColumns } from "./ensure-columns";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// Unik front-id pr. test-fil. Holder ryddingen vår skarp.
const FRONT_ID = "11111091-1091-4aaa-aaaa-aaaaaaaa1091";
const BASE_URL = "https://1091-test-woo.example.com";
const CREDS: WooImportCredentials = {
  baseUrl: BASE_URL,
  consumerKey: "ck_1091_test",
  consumerSecret: "cs_1091_test",
};

// ---------------------------------------------------------------------------
// fetch-mock — én sentral state slik at vi kan re-konfigurere mellom
// importrunder uten å re-installere globalt.
// ---------------------------------------------------------------------------

interface MockState {
  products: Array<Record<string, unknown>>;
  customers: Array<Record<string, unknown>>;
  orders: Array<Record<string, unknown>>;
  categories: Array<Record<string, unknown>>;
  callLog: string[];
}

const mock: MockState = {
  products: [],
  customers: [],
  orders: [],
  categories: [],
  callLog: [],
};

function jsonRes(rows: unknown[], total = rows.length): Response {
  return new Response(JSON.stringify(rows), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "x-wp-total": String(total),
    },
  });
}

let originalFetch: typeof fetch;

function installFetchMock(): void {
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as { url?: string })?.url ?? String(input);
    if (!url.startsWith(BASE_URL)) {
      // La andre fetch-kall gå videre til original (f.eks. driver-pings).
      return originalFetch(input as RequestInfo | URL);
    }
    mock.callLog.push(url);
    const path = url.slice(BASE_URL.length);
    const pageMatch = path.match(/[?&]page=(\d+)/);
    const page = pageMatch ? Number(pageMatch[1]) : 1;
    const pickPage = (rows: unknown[]): unknown[] => (page === 1 ? rows : []);
    if (path.startsWith("/wp-json/wc/v3/products/categories")) {
      return jsonRes(pickPage(mock.categories), mock.categories.length);
    }
    if (path.startsWith("/wp-json/wc/v3/products")) {
      return jsonRes(pickPage(mock.products), mock.products.length);
    }
    if (path.startsWith("/wp-json/wc/v3/customers")) {
      return jsonRes(pickPage(mock.customers), mock.customers.length);
    }
    if (path.startsWith("/wp-json/wc/v3/orders")) {
      return jsonRes(pickPage(mock.orders), mock.orders.length);
    }
    throw new Error(`Uventet Woo-path i test: ${path}`);
  }) as typeof fetch;
}

function restoreFetch(): void {
  if (originalFetch) globalThis.fetch = originalFetch;
}

// ---------------------------------------------------------------------------
// Test-data.
// ---------------------------------------------------------------------------

function makeProduct(id: number, name: string, price: string): Record<string, unknown> {
  return {
    id,
    name,
    slug: `1091-prod-${id}`,
    status: "publish",
    description: `Beskrivelse for ${name}`,
    weight: "0.5",
    dimensions: { length: "10", width: "5", height: "2" },
    price,
  };
}

function makeCustomer(id: number, email: string, firstName: string): Record<string, unknown> {
  return {
    id,
    email,
    first_name: firstName,
    last_name: "Testesen",
    billing: { phone: `+47900${10000 + id}`, first_name: firstName, last_name: "Testesen" },
  };
}

function makeOrder(id: number, total: string, status: string): Record<string, unknown> {
  return {
    id,
    status,
    total,
    currency: "NOK",
    billing: {
      phone: `+47900${20000 + id}`,
      email: `kunde${id}@1091.example`,
      first_name: "Ordre",
      last_name: "Kunde",
      address_1: "Testveien 1",
      postcode: "0150",
      city: "Oslo",
    },
    line_items: [
      { name: `Produkt ${id}`, sku: `SKU-${id}`, quantity: 1, price: total },
    ],
  };
}

// ---------------------------------------------------------------------------
// DB-helpers.
// ---------------------------------------------------------------------------

function rowsOf<T>(result: unknown): T[] {
  const r = result as { rows?: T[] };
  return Array.isArray(result) ? (result as T[]) : (r.rows ?? []);
}

async function purgeFrontData(): Promise<void> {
  // Slett alt vi har tagget med vår test-front. Bruker source_front_id der den
  // finnes, og front_id på orders. order_items kaskaderer ikke automatisk —
  // slett dem først.
  await db.execute(sql`
    DELETE FROM order_items
    WHERE order_id IN (SELECT id FROM orders WHERE front_id = ${FRONT_ID})
  `);
  await db.execute(sql`DELETE FROM orders WHERE front_id = ${FRONT_ID}`);
  await db.execute(sql`DELETE FROM customers WHERE source_front_id = ${FRONT_ID}`);
  await db.execute(sql`DELETE FROM products WHERE source_front_id = ${FRONT_ID}`);
  await db.execute(sql`DELETE FROM store_import_jobs WHERE front_id = ${FRONT_ID}`);
}

async function countProducts(): Promise<number> {
  const r = await db.execute(sql`
    SELECT COUNT(*)::int AS n FROM products WHERE source_front_id = ${FRONT_ID}
  `);
  return Number(rowsOf<{ n: number }>(r)[0]?.n ?? 0);
}

async function countCustomers(): Promise<number> {
  const r = await db.execute(sql`
    SELECT COUNT(*)::int AS n FROM customers WHERE source_front_id = ${FRONT_ID}
  `);
  return Number(rowsOf<{ n: number }>(r)[0]?.n ?? 0);
}

async function countOrders(): Promise<number> {
  const r = await db.execute(sql`
    SELECT COUNT(*)::int AS n FROM orders WHERE front_id = ${FRONT_ID}
  `);
  return Number(rowsOf<{ n: number }>(r)[0]?.n ?? 0);
}

async function getProductByExternalId(externalId: string): Promise<{ name: string; description: string | null; base_price: number | null } | undefined> {
  // Task #1882 — kolonnen heter nå `base_price_ore`. Vi aliaserer tilbake
  // til `base_price` i TS-laget for å unngå å berøre alle assertions
  // nedenfor (de uttrykker semantisk det samme: pris i øre).
  const r = await db.execute(sql`
    SELECT name, description, base_price_ore AS base_price FROM products
    WHERE source_front_id = ${FRONT_ID}
      AND source_platform = 'woocommerce'
      AND source_id = ${externalId}
    LIMIT 1
  `);
  const row = rowsOf<{ name: string; description: string | null; base_price: number | string | null }>(r)[0];
  if (!row) return undefined;
  return {
    name: row.name,
    description: row.description,
    base_price: row.base_price === null || row.base_price === undefined ? null : Number(row.base_price),
  };
}

async function getCustomerByExternalId(externalId: string): Promise<{ email: string | null; first_name: string | null } | undefined> {
  const r = await db.execute(sql`
    SELECT email, first_name FROM customers
    WHERE source_front_id = ${FRONT_ID}
      AND source_platform = 'woocommerce'
      AND source_id = ${externalId}
    LIMIT 1
  `);
  return rowsOf<{ email: string | null; first_name: string | null }>(r)[0];
}

async function getOrderByExternalId(externalId: string): Promise<{ status: string; order_value: number | null } | undefined> {
  const r = await db.execute(sql`
    SELECT status, order_value FROM orders
    WHERE front_id = ${FRONT_ID}
      AND source_platform = 'woocommerce'
      AND source_id = ${externalId}
    LIMIT 1
  `);
  return rowsOf<{ status: string; order_value: number | null }>(r)[0];
}

// ---------------------------------------------------------------------------
// Job-runner — insert pending-rad, persist creds, drain workeren til vår
// jobb er ferdig. Vi looper og hopper over jobber som ikke er våre.
// ---------------------------------------------------------------------------

async function runImport(scope: StoreImportScope): Promise<void> {
  const [job] = await db
    .insert(storeImportJobs)
    .values({
      frontId: FRONT_ID,
      platform: "woocommerce",
      sourceUrl: BASE_URL,
      scope,
      previewSnapshot: {
        products: mock.products.length,
        customers: mock.customers.length,
        orders: mock.orders.length,
        categories: mock.categories.length,
      },
      createdBy: null,
    })
    .returning();
  await persistCredentials(credentialsRefForJob(job.id), {
    platform: "woocommerce",
    creds: CREDS,
  });

  // Drain workeren til vår jobb ikke lenger er pending. Andre pending jobber
  // vil bli prosessert (eller ende i feil hvis de mangler creds), men vi
  // bryr oss bare om vår.
  for (let i = 0; i < 25; i++) {
    const r = await db.execute(sql`
      SELECT status FROM store_import_jobs WHERE id = ${job.id}
    `);
    const status = rowsOf<{ status: string }>(r)[0]?.status;
    if (status && status !== "pending" && status !== "running") break;
    await processPendingImportJobs();
  }

  const finalR = await db.execute(sql`
    SELECT status, error_message FROM store_import_jobs WHERE id = ${job.id}
  `);
  const finalRow = rowsOf<{ status: string; error_message: string | null }>(finalR)[0];
  assert.equal(
    finalRow?.status,
    "succeeded",
    `forventet succeeded, fikk ${finalRow?.status} (err=${finalRow?.error_message ?? "-"})`,
  );
  // Best-effort opprydding av creds.
  try { await purgeCredentials(credentialsRefForJob(job.id)); } catch { /* ignored */ }
}

// ---------------------------------------------------------------------------
// Tester.
// ---------------------------------------------------------------------------

describe("Store-import re-import idempotens (Task #1091)", { skip: SKIP }, () => {
  before(async () => {
    await ensureStoreImportColumns();
    installFetchMock();
    await purgeFrontData();
  });

  after(async () => {
    await purgeFrontData();
    restoreFetch();
  });

  beforeEach(() => {
    mock.products = [];
    mock.customers = [];
    mock.orders = [];
    mock.categories = [];
    mock.callLog = [];
  });

  it("re-import av 5 produkter dupliserer ikke, men oppdaterer endrede felt", async () => {
    await purgeFrontData();
    const first = [
      makeProduct(101, "Produkt A", "100.00"),
      makeProduct(102, "Produkt B", "200.00"),
      makeProduct(103, "Produkt C", "300.00"),
      makeProduct(104, "Produkt D", "400.00"),
      makeProduct(105, "Produkt E", "500.00"),
    ];
    mock.products = first;
    await runImport({ products: true, customers: false, orders: false, categories: false });
    assert.equal(await countProducts(), 5, "etter første kjøring skal vi ha 5 produkter");
    const before = await getProductByExternalId("103");
    assert.equal(before?.name, "Produkt C");
    // Task #1098 — pris fra Woo skal persisteres direkte på produktet
    // (i øre/minor units), slik at admin ser den uten å fylle inn manuelt.
    assert.equal(before?.base_price, 30000, "Woo-pris skal være lagret som øre på første import");

    // Andre kjøring: samme 5 id-er, men ett endret navn OG en ny pris.
    // Verifiserer at både fritekst-felt og pris re-importeres (Task #1098).
    const second = first.map((p) =>
      p.id === 103
        ? { ...p, name: "Produkt C (oppdatert)", price: "350.00" }
        : p,
    );
    mock.products = second;
    await runImport({ products: true, customers: false, orders: false, categories: false });
    assert.equal(await countProducts(), 5, "andre kjøring skal IKKE lage duplikater");
    const after = await getProductByExternalId("103");
    assert.equal(after?.name, "Produkt C (oppdatert)", "endret felt skal være persistert");
    assert.equal(after?.base_price, 35000, "endret pris skal være persistert på re-import");
  });

  it("re-import av kunder dedupes per source_front_id+source_platform+source_id", async () => {
    await purgeFrontData();
    const first = [
      makeCustomer(201, "anna@1091.example", "Anna"),
      makeCustomer(202, "bjorn@1091.example", "Bjørn"),
      makeCustomer(203, "carl@1091.example", "Carl"),
    ];
    mock.customers = first;
    await runImport({ products: false, customers: true, orders: false, categories: false });
    assert.equal(await countCustomers(), 3);
    assert.equal((await getCustomerByExternalId("202"))?.first_name, "Bjørn");

    // Andre kjøring: samme id-er, ett felt endret.
    const second = first.map((c) =>
      c.id === 202 ? { ...c, first_name: "Bjørn (oppdatert)" } : c,
    );
    mock.customers = second;
    await runImport({ products: false, customers: true, orders: false, categories: false });
    assert.equal(await countCustomers(), 3, "andre kjøring skal IKKE lage duplikat-kunder");
    assert.equal(
      (await getCustomerByExternalId("202"))?.first_name,
      "Bjørn (oppdatert)",
      "endret felt skal være persistert",
    );
  });

  it("re-import av ordrer dedupes på (front_id, source_platform, source_id)", async () => {
    await purgeFrontData();
    const first = [
      makeOrder(301, "1500.00", "processing"),
      makeOrder(302, "2500.00", "processing"),
    ];
    mock.orders = first;
    await runImport({ products: false, customers: false, orders: true, categories: false });
    assert.equal(await countOrders(), 2);
    const beforeOrder = await getOrderByExternalId("302");
    assert.equal(beforeOrder?.status, "processing");
    assert.equal(beforeOrder?.order_value, 250000); // øre

    // Andre kjøring: samme id-er, ny totalpris + status.
    const second = [
      makeOrder(301, "1500.00", "processing"),
      makeOrder(302, "2999.00", "completed"),
    ];
    mock.orders = second;
    await runImport({ products: false, customers: false, orders: true, categories: false });
    assert.equal(await countOrders(), 2, "andre kjøring skal IKKE lage duplikat-ordrer");
    const afterOrder = await getOrderByExternalId("302");
    assert.equal(afterOrder?.status, "completed", "ordre-status skal være oppdatert");
    assert.equal(afterOrder?.order_value, 299900, "ordre-pris skal være oppdatert");
  });

  it("scope.products=false rører IKKE eksisterende produkter", async () => {
    await purgeFrontData();
    // Forhånds-importer 3 produkter med scope.products=true.
    mock.products = [
      makeProduct(401, "Behold A", "10.00"),
      makeProduct(402, "Behold B", "20.00"),
      makeProduct(403, "Behold C", "30.00"),
    ];
    await runImport({ products: true, customers: false, orders: false, categories: false });
    assert.equal(await countProducts(), 3);

    // Kjør deretter en NY jobb med scope.products=false, men der "kilden"
    // fortsatt har produkter i preview. importeren skal aldri kalle Woo
    // /products i denne kjøringen. Vi server også kunder for å gi importen
    // noe å gjøre.
    mock.products = [
      makeProduct(401, "ENDRET A", "999.00"),
      makeProduct(402, "ENDRET B", "999.00"),
      makeProduct(403, "ENDRET C", "999.00"),
    ];
    mock.customers = [makeCustomer(499, "noop@1091.example", "Noop")];
    mock.callLog = [];
    await runImport({ products: false, customers: true, orders: false, categories: false });

    // Antall produkter uendret + navnene urørt.
    assert.equal(await countProducts(), 3, "antall produkter skal være uendret");
    assert.equal((await getProductByExternalId("401"))?.name, "Behold A");
    assert.equal((await getProductByExternalId("402"))?.name, "Behold B");
    assert.equal((await getProductByExternalId("403"))?.name, "Behold C");
    // Og importeren skal aldri ha kalt /products-endepunktet i runde 2.
    const productCalls = mock.callLog.filter((u) => u.includes("/wp-json/wc/v3/products?"));
    assert.equal(productCalls.length, 0, "scope.products=false skal IKKE kalle /products");
  });
});
