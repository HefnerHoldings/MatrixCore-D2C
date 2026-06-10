// Task #994 — Integrasjonstest for at admin-sendt refusjons-epost
// (PATCH /api/admin/withdrawals/:id med action=mark_refunded) faktisk
// plukker opp ordrens visnings-valuta (orders.display_currency /
// orders.display_locale) og rendrer beløpet som «€X,XX (kr Y)» i
// HTML-en som sendes via Resend.
//
// Dekker ende-til-ende-kjeden i `server/routes/withdrawals-admin.ts`:
//   1. Route-handleren leser `order.displayCurrency` / `displayLocale`.
//   2. `buildSingleAmountVar` produserer EUR-streng + NOK-parens.
//   3. `sendOrderEmail` (dispatcher) sender HTML-en med
//      `{{refundAmountFormatted}}` interpolert.
// En unit-test (`server/email-receipts-currency.test.ts`) verifiserer
// kun mal-rendringen — denne fanger regresjoner hvis order-spørringen
// endres eller hvis dispatcher-en slutter å videreformidle ekstra-vars.
//
// Strategi:
//   - Stubber globalThis.fetch så connector-oppslaget og selve Resend-
//     kallet ikke treffer nett. Vi fanger HTML-en fra body-en til
//     Resend-kallet i en in-memory liste.
//   - Stubber currency-rates-fetcheren via `_setRatesFetcherForTests`
//     med en NOK→EUR-rate så `buildSingleAmountVar` returnerer en
//     EUR-streng deterministisk uten å treffe DB.
//   - Stubber `storage.createCommunicationLog` til en no-op så vi ikke
//     forsøper å skrive logg-rad mot communication_logs-tabellen.
//   - Sletter midlertidig admin-overstyrt refund_receipt-mal (hvis den
//     finnes i test-DB-en) så `getDefaultTemplate("refund_receipt")`
//     brukes — den er kjent å rendre {{refundAmountFormatted}}.
//   - Krever DATABASE_URL — hopper over ellers (samme mønster som
//     andre integrasjon-tester i suiten).

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import {
  customers,
  orders,
  withdrawalRequests,
  emailOutbox,
  emailTemplates,
  type EmailTemplate,
} from "@shared/schema";
import type { CurrencyRate } from "@shared/schema";
import { storage } from "../storage";
import {
  _setRatesFetcherForTests,
  _resetRatesCacheForTests,
  invalidateRatesCache,
} from "../services/currency/rates-cache";
import { registerWithdrawalsAdminRoutes } from "./withdrawals-admin";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over withdrawal refund-currency-test (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) { nodeTest(name, { skip: SKIP_REASON }, fn as never); return; }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t994-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// ---------- fetch-mock for Resend + connector --------------------------------
interface SentEmail { subject: string; html: string; to: string }
const sentEmails: SentEmail[] = [];
let originalFetch: typeof fetch | undefined;
const originalEnv: Record<string, string | undefined> = {};

function installFetchMock(): void {
  originalEnv.REPLIT_CONNECTORS_HOSTNAME = process.env.REPLIT_CONNECTORS_HOSTNAME;
  originalEnv.REPL_IDENTITY = process.env.REPL_IDENTITY;
  // Task #994 — nullstill BLOCK_OUTBOUND_COMMS i testen. Når flagget er
  // `true` (default i dev) hopper logAndSend over Resend-kallet og
  // skriver bare `blocked_dev`-rad i communication_logs — vi rekker
  // aldri å fange e-posten i fetch-mocken og `sentEmails` blir tom.
  originalEnv.BLOCK_OUTBOUND_COMMS = process.env.BLOCK_OUTBOUND_COMMS;
  delete process.env.BLOCK_OUTBOUND_COMMS;
  process.env.REPLIT_CONNECTORS_HOSTNAME = "connectors.test.invalid";
  process.env.REPL_IDENTITY = "test-token";
  originalFetch = globalThis.fetch;
  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL ? input.toString() : input.url;
    if (url.includes("connectors.test.invalid")) {
      return new Response(JSON.stringify({
        items: [{ settings: { api_key: "re_test_994", from_email: "Ditt Produkt <test@example.com>" } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("api.resend.com") || url.includes("resend.com/emails")) {
      const raw = init?.body;
      const bodyStr = typeof raw === "string" ? raw : "{}";
      const body = JSON.parse(bodyStr) as { subject?: string; html?: string; to?: string | string[] };
      const to = Array.isArray(body.to) ? body.to[0] ?? "" : body.to ?? "";
      sentEmails.push({ subject: body.subject ?? "", html: body.html ?? "", to });
      return new Response(JSON.stringify({ id: "msg_t994_" + sentEmails.length }), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }
    if (originalFetch) return originalFetch(input, init);
    throw new Error("unexpected fetch in test: " + url);
  };
  globalThis.fetch = mockFetch;
}

function restoreFetchMock(): void {
  if (originalFetch) globalThis.fetch = originalFetch;
  for (const k of ["REPLIT_CONNECTORS_HOSTNAME", "REPL_IDENTITY", "BLOCK_OUTBOUND_COMMS"] as const) {
    if (originalEnv[k] === undefined) delete process.env[k];
    else process.env[k] = originalEnv[k];
  }
  sentEmails.length = 0;
}

// ---------- communication-log stub ------------------------------------------
let originalCreateCommLog: typeof storage.createCommunicationLog | undefined;
function stubCommLog(): void {
  originalCreateCommLog = storage.createCommunicationLog;
  storage.createCommunicationLog = (async (data: Parameters<typeof storage.createCommunicationLog>[0]) => ({
    id: "test-log-id",
    channel: data.channel,
    type: data.type,
    direction: data.direction ?? "outbound",
    recipientAddress: data.recipientAddress,
    recipientName: data.recipientName ?? null,
    senderAddress: data.senderAddress ?? null,
    subject: data.subject ?? null,
    htmlContent: data.htmlContent ?? null,
    textContent: data.textContent ?? null,
    status: data.status ?? "sent",
    errorMessage: data.errorMessage ?? null,
    relatedEntityType: data.relatedEntityType ?? null,
    relatedEntityId: data.relatedEntityId ?? null,
    metadata: data.metadata ?? null,
    createdAt: new Date(),
  } as unknown)) as typeof storage.createCommunicationLog;
}
function restoreCommLog(): void {
  if (originalCreateCommLog) storage.createCommunicationLog = originalCreateCommLog;
}

// ---------- admin-template snapshot/restore ---------------------------------
// Hvis test-DB-en har en admin-overstyrt refund_receipt- eller
// withdrawal_approved-mal, midlertidig fjern den så defaulten brukes
// (defaulten rendrer {{refundAmountFormatted}} — ikke nødvendigvis sant
// for vilkårlige admin-edits).
const SNAPSHOT_TEMPLATE_TYPES = ["refund_receipt", "withdrawal_approved"] as const;
const savedAdminTemplates: EmailTemplate[] = [];
async function snapshotAdminTemplate(): Promise<void> {
  for (const t of SNAPSHOT_TEMPLATE_TYPES) {
    const [row] = await db.select().from(emailTemplates).where(eq(emailTemplates.type, t)).limit(1);
    if (row) {
      savedAdminTemplates.push(row);
      await db.delete(emailTemplates).where(eq(emailTemplates.type, t));
    }
  }
}
async function restoreAdminTemplate(): Promise<void> {
  for (const row of savedAdminTemplates) {
    await db.insert(emailTemplates).values(row).onConflictDoNothing();
  }
  savedAdminTemplates.length = 0;
}

// ---------- app-fabrikk + http-helper ---------------------------------------
function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-994",
      role: "superadmin",
      frontId: null,
      regenerate: (cb: (err?: unknown) => void) => cb(),
      save: (cb: (err?: unknown) => void) => cb(),
    };
    (req as Request & { user?: unknown }).user = { id: "test-admin-994" };
    next();
  });
  registerWithdrawalsAdminRoutes(app);
  return app;
}

interface JsonResponse { status: number; body: Record<string, unknown> }

async function call(app: express.Express, method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<JsonResponse> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
        let buf = "";
        res.on("data", (c) => { buf += c.toString("utf8"); });
        res.on("end", () => {
          server.close();
          try { resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : {} }); }
          catch { resolve({ status: res.statusCode ?? 0, body: { raw: buf } }); }
        });
      });
      if (data) req.write(data);
      req.end();
    });
  });
}

// ---------- seed-helper -----------------------------------------------------
interface Seed { customerId: string; orderId: string; withdrawalId: string }
const createdOrderIds: string[] = [];
const createdCustomerIds: string[] = [];

async function seedEurOrder(opts: { displayCurrency: string | null; displayLocale: string | null }): Promise<Seed> {
  const phone = `+4799${String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0")}`;
  const email = `t994-${RUN_ID}-${createdCustomerIds.length}@example.test`;
  const [cust] = await db.insert(customers).values({
    phone, email, firstName: "Ola", lastName: "Eurokunde",
  }).returning();
  const [order] = await db.insert(orders).values({
    customerId: cust.id,
    firstName: "Ola", lastName: "Eurokunde",
    email, phone,
    address: "Eurogata 1", zipCode: "0150", city: "Oslo",
    orderValue: 39900,
    currency: "NOK",
    displayCurrency: opts.displayCurrency,
    displayLocale: opts.displayLocale,
    status: "processing",
  }).returning();
  const [wd] = await db.insert(withdrawalRequests).values({
    orderId: order.id,
    customerId: cust.id,
    status: "approved",
    reason: "Task #994 integrasjons-test",
  }).returning();
  createdOrderIds.push(order.id);
  createdCustomerIds.push(cust.id);
  return { customerId: cust.id, orderId: order.id, withdrawalId: wd.id };
}

async function cleanupSeeds(): Promise<void> {
  if (createdOrderIds.length > 0) {
    try { await db.delete(emailOutbox).where(inArray(emailOutbox.relatedOrderId, createdOrderIds)); } catch { /* ignore */ }
    try { await db.delete(withdrawalRequests).where(inArray(withdrawalRequests.orderId, createdOrderIds)); } catch { /* ignore */ }
    try { await db.delete(orders).where(inArray(orders.id, createdOrderIds)); } catch { /* ignore */ }
    createdOrderIds.length = 0;
  }
  if (createdCustomerIds.length > 0) {
    try { await db.delete(customers).where(inArray(customers.id, createdCustomerIds)); } catch { /* ignore */ }
    createdCustomerIds.length = 0;
  }
}

// ---------- lifecycle -------------------------------------------------------
before(async () => {
  installFetchMock();
  stubCommLog();
  await snapshotAdminTemplate();
  // Deterministisk NOK→EUR-kurs for buildSingleAmountVar uten DB-treff.
  _setRatesFetcherForTests(async () => ([
    {
      id: "test-rate",
      baseCurrency: "NOK",
      quoteCurrency: "EUR",
      rate: "0.084",
      effectiveDate: new Date().toISOString().slice(0, 10),
      source: "test",
      fetchedAt: new Date(),
      createdAt: new Date(),
    } as CurrencyRate,
  ]));
  invalidateRatesCache();
});

after(async () => {
  await cleanupSeeds();
  await restoreAdminTemplate();
  restoreCommLog();
  restoreFetchMock();
  _setRatesFetcherForTests(null);
  _resetRatesCacheForTests();
});

// ---------- tester ----------------------------------------------------------
test("PATCH /api/admin/withdrawals/:id mark_refunded med EUR-ordre rendrer € + (kr …) i e-posten", async () => {
  sentEmails.length = 0;
  const seed = await seedEurOrder({ displayCurrency: "EUR", displayLocale: "nb-NO" });

  const app = makeApp();
  const res = await call(app, "PATCH", `/api/admin/withdrawals/${seed.withdrawalId}`, {
    action: "mark_refunded",
    refundAmount: 39900, // 399 kr i øre
    refundReference: "REF-994-EUR",
  });
  assert.equal(res.status, 200, `forventet 200, fikk ${res.status}: ${JSON.stringify(res.body)}`);

  // Dispatcher kalte Resend nøyaktig én gang for refund_receipt.
  assert.equal(sentEmails.length, 1, `forventet 1 sendt e-post, fikk ${sentEmails.length}`);
  const { html } = sentEmails[0];

  // Kjernen i Task #994: HTML-en skal vise EUR-symbolet og NOK i parens
  // — dvs. at order.displayCurrency=EUR ble plukket opp og videreformidlet
  // av sendOrderEmail som extra-var.
  assert.match(html, /€/, `HTML skal vise EUR-symbol, fikk: ${html.slice(0, 500)}`);
  assert.match(html, /\(.*kr.*\)/, `HTML skal vise NOK i parens, fikk: ${html.slice(0, 500)}`);
  // Sanity: ingen uinterpolerte placeholders i den rendrede HTML-en.
  assert.doesNotMatch(html, /\{\{refundAmountFormatted\}\}/, "alle pris-vars skal være interpolert");
});

// Task #1454 — samme route håndterer også action=approve via samme
// `refundAmountFormatted`-bygging (linje ~203-223 i withdrawals-admin.ts).
// En regresjon der approve-grenen slutter å lese order.displayCurrency
// ville ikke fanges av mark_refunded-testene over — derfor disse to:
test("PATCH /api/admin/withdrawals/:id approve med EUR-ordre rendrer € + (kr …) i 'Godkjent'-eposten", async () => {
  sentEmails.length = 0;
  const seed = await seedEurOrder({ displayCurrency: "EUR", displayLocale: "nb-NO" });

  const app = makeApp();
  const res = await call(app, "PATCH", `/api/admin/withdrawals/${seed.withdrawalId}`, {
    action: "approve",
    refundAmount: 39900,
  });
  assert.equal(res.status, 200, `forventet 200, fikk ${res.status}: ${JSON.stringify(res.body)}`);

  assert.equal(sentEmails.length, 1, `forventet 1 sendt e-post, fikk ${sentEmails.length}`);
  const { html } = sentEmails[0];

  assert.match(html, /€/, `HTML skal vise EUR-symbol, fikk: ${html.slice(0, 500)}`);
  assert.match(html, /\(.*kr.*\)/, `HTML skal vise NOK i parens, fikk: ${html.slice(0, 500)}`);
  assert.doesNotMatch(html, /\{\{refundAmountFormatted\}\}/, "alle pris-vars skal være interpolert");
});

test("PATCH /api/admin/withdrawals/:id approve uten refundAmount sender e-post med tom refundAmountFormatted", async () => {
  sentEmails.length = 0;
  const seed = await seedEurOrder({ displayCurrency: "EUR", displayLocale: "nb-NO" });

  const app = makeApp();
  const res = await call(app, "PATCH", `/api/admin/withdrawals/${seed.withdrawalId}`, {
    action: "approve",
  });
  assert.equal(res.status, 200, `forventet 200, fikk ${res.status}: ${JSON.stringify(res.body)}`);

  assert.equal(sentEmails.length, 1);
  const { html } = sentEmails[0];
  assert.doesNotMatch(html, /\{\{refundAmountFormatted\}\}/, "tom refundAmountFormatted skal fortsatt være interpolert (tom streng)");
  assert.doesNotMatch(html, /\{\{refundAmount\}\}/, "tom refundAmount skal også være interpolert");
});

test("PATCH /api/admin/withdrawals/:id mark_refunded uten displayCurrency rendrer kun NOK", async () => {
  sentEmails.length = 0;
  const seed = await seedEurOrder({ displayCurrency: null, displayLocale: null });

  const app = makeApp();
  const res = await call(app, "PATCH", `/api/admin/withdrawals/${seed.withdrawalId}`, {
    action: "mark_refunded",
    refundAmount: 39900,
    refundReference: "REF-994-NOK",
  });
  assert.equal(res.status, 200, `forventet 200, fikk ${res.status}: ${JSON.stringify(res.body)}`);

  assert.equal(sentEmails.length, 1);
  const { html } = sentEmails[0];
  assert.match(html, /kr/, "HTML skal vise NOK-format");
  assert.doesNotMatch(html, /€/, "HTML skal ikke inneholde EUR-symbol når display=null");
  assert.doesNotMatch(html, /\{\{refundAmountFormatted\}\}/);
});
