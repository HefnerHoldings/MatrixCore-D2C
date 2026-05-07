// Task #1596 — Smoke for at /api/admin/orders/:id returnerer
// `kursPaaOrdreDato` med riktig `isExactDate` på en seedet ordre.
//
// Dekker to scenarier:
//   - Eksakt match: kursrad finnes på ordrens dato → isExactDate=true,
//     effectiveDate === ordreDato.
//   - Fallback: kursrad finnes kun på en tidligere dato → isExactDate=false,
//     effectiveDate er den tidligere datoen.
//
// Krever DATABASE_URL — hopper over ellers.

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { and, eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { customers, orders, currencyRates } from "@shared/schema";
import { ensureI18nColumns, upsertRate } from "../storage/i18n";
import { registerIntelligenceRoutes } from "./intelligence";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over order-detail-rate integrasjons-test (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;
function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) { nodeTest(name, { skip: SKIP_REASON }, fn as never); return; }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t1596-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const BASE = "NOK";
// Unikt quote-symbol pr. test-run så vi ikke kolliderer med ekte rader.
const QUOTE = `Z${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

const createdOrderIds: string[] = [];
const createdCustomerIds: string[] = [];

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-1596",
      role: "superadmin",
      frontId: null,
      regenerate: (cb: (err?: unknown) => void) => cb(),
      save: (cb: (err?: unknown) => void) => cb(),
    };
    (req as Request & { user?: unknown }).user = { id: "test-admin-1596" };
    next();
  });
  registerIntelligenceRoutes(app);
  return app;
}

interface JsonResponse { status: number; body: Record<string, unknown> }

async function call(app: express.Express, method: "GET", path: string): Promise<JsonResponse> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request({ host: "127.0.0.1", port, path, method }, (res) => {
        let buf = "";
        res.on("data", (c) => { buf += c.toString("utf8"); });
        res.on("end", () => {
          server.close();
          try { resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : {} }); }
          catch { resolve({ status: res.statusCode ?? 0, body: { raw: buf } }); }
        });
      });
      req.end();
    });
  });
}

async function seedOrder(opts: { createdAt: Date; displayCurrency: string }): Promise<string> {
  const phone = `+4798${String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0")}`;
  const email = `${RUN_ID}-${createdCustomerIds.length}@example.test`;
  const [cust] = await db.insert(customers).values({
    phone, email, firstName: "Kari", lastName: "Kursdame",
  }).returning();
  createdCustomerIds.push(cust.id);
  const [order] = await db.insert(orders).values({
    customerId: cust.id,
    firstName: "Kari", lastName: "Kursdame",
    email, phone,
    address: "Kursveien 1", zipCode: "0150", city: "Oslo",
    orderValue: 39900,
    currency: BASE,
    displayCurrency: opts.displayCurrency,
    displayLocale: "nb-NO",
    status: "processing",
    createdAt: opts.createdAt,
  }).returning();
  createdOrderIds.push(order.id);
  return order.id;
}

before(async () => { await ensureI18nColumns(); });

after(async () => {
  if (createdOrderIds.length > 0) {
    try { await db.delete(orders).where(inArray(orders.id, createdOrderIds)); } catch { /* ignore */ }
    createdOrderIds.length = 0;
  }
  if (createdCustomerIds.length > 0) {
    try { await db.delete(customers).where(inArray(customers.id, createdCustomerIds)); } catch { /* ignore */ }
    createdCustomerIds.length = 0;
  }
  try {
    await db.delete(currencyRates).where(and(
      eq(currencyRates.baseCurrency, BASE),
      eq(currencyRates.quoteCurrency, QUOTE),
    ));
  } catch { /* ignore */ }
});

test("GET /api/admin/orders/:id — eksakt kursmatch på ordre-dato gir isExactDate=true", async () => {
  // 14:30 UTC for å være langt unna midnatt — date-stringen i route-en
  // er `createdAt.toISOString().slice(0,10)`.
  const created = new Date(Date.UTC(2026, 2, 10, 14, 30, 0));
  const orderDate = "2026-03-10";
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0900", source: "ecb", effectiveDate: orderDate });
  const orderId = await seedOrder({ createdAt: created, displayCurrency: QUOTE });

  const res = await call(makeApp(), "GET", `/api/admin/orders/${orderId}`);
  assert.equal(res.status, 200, `forventet 200, fikk ${res.status}: ${JSON.stringify(res.body)}`);

  const k = (res.body as { kursPaaOrdreDato: Record<string, unknown> | null }).kursPaaOrdreDato;
  assert.ok(k, "forventet kursPaaOrdreDato satt");
  assert.equal(k!.base, BASE);
  assert.equal(k!.quote, QUOTE);
  assert.equal(k!.orderDate, orderDate);
  assert.equal(k!.effectiveDate, orderDate);
  assert.equal(k!.isExactDate, true);
  assert.equal(k!.rate, "0.0900");
});

test("GET /api/admin/orders/:id — kun tidligere kurs gir fallback med isExactDate=false", async () => {
  // Ordre lagt inn på en lørdag (2026-03-14). Kurs finnes kun fredag.
  const created = new Date(Date.UTC(2026, 2, 14, 12, 0, 0));
  const orderDate = "2026-03-14";
  const friday = "2026-03-13";
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0880", source: "ecb", effectiveDate: friday });
  // Sørg for at det IKKE finnes en lørdag-rad (fra eventuelt forrige test
  // med samme RUN-suffix er ekstremt usannsynlig, men ryddig).
  await db.delete(currencyRates).where(and(
    eq(currencyRates.baseCurrency, BASE),
    eq(currencyRates.quoteCurrency, QUOTE),
    eq(currencyRates.effectiveDate, orderDate),
  ));
  const orderId = await seedOrder({ createdAt: created, displayCurrency: QUOTE });

  const res = await call(makeApp(), "GET", `/api/admin/orders/${orderId}`);
  assert.equal(res.status, 200, `forventet 200, fikk ${res.status}: ${JSON.stringify(res.body)}`);

  const k = (res.body as { kursPaaOrdreDato: Record<string, unknown> | null }).kursPaaOrdreDato;
  assert.ok(k, "forventet kursPaaOrdreDato satt med fallback");
  assert.equal(k!.orderDate, orderDate);
  assert.equal(k!.effectiveDate, friday, "fallback skal peke på fredag");
  assert.equal(k!.isExactDate, false);
  assert.equal(k!.rate, "0.0880");
});
