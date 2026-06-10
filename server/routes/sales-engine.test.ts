// Task #1940 — Integrasjons-tester for salgs-tilbud (sales_offers)
// backend-hardning:
//   1) POST /admin/sales/offers oppretter tilbud i status 'draft'.
//   2) POST /:id/send setter status='sent' og skriver audit-log.
//   3) POST /:id/cancel setter status='cancelled' og skriver audit-log.
//   4) POST /:id/convert oppretter ordre + kunde (på telefon-snapshot)
//      og skriver audit-log med admin-id.
//   5) POST /:id/convert er idempotent — ny request returnerer samme
//      orderId med `alreadyConverted: true` og lager ikke duplikat.
//   6) PATCH /:id rejecter ukjente felter (status, convertedOrderId,
//      token, id) med 400 og oppdaterer ikke raden.
//   7) PATCH /:id godtar `notes`/`expiresAt` og oppdaterer raden.
//   8) `processExpireSalesOffers` flipper sent/viewed med
//      `expires_at < NOW()` til 'expired'; lar accepted/draft være.
//   9) Public-token /accept oppretter ordre + audit med
//      sentinel-bruker `public:offer-token`.
//  10) `searchCustomersForSales` returnerer kunder sortert på
//      `updatedAt DESC`.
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

import { db, pool } from "../db";
import { registerSalesEngineRoutes, PUBLIC_OFFER_AUDIT_USER } from "./sales-engine";
import { processExpireSalesOffers } from "../scheduler/expire-sales-offers";
import { searchCustomersForSales } from "../storage/sales-engine";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Sales Engine-tester (krever Postgres).";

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

const RUN_ID = `t1940_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const ADMIN_ID = `admin-${RUN_ID}`;

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: ADMIN_ID,
      role: "admin",
      frontId: null,
    };
    (req as Request & { user?: unknown }).user = { id: ADMIN_ID };
    next();
  });
  registerSalesEngineRoutes(app);
  return app;
}

interface JsonResponse { status: number; body: Record<string, unknown>; }

async function call(
  app: express.Express,
  method: "GET" | "POST" | "PATCH",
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

function offerPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    customerName: `Kunde ${RUN_ID}`,
    customerEmail: `kunde-${RUN_ID}@example.test`,
    customerPhone: `+47${Math.floor(10000000 + Math.random() * 89999999)}`,
    customerCountryCode: "NO",
    kind: "quote",
    vatTreatment: "standard",
    paymentMethod: "invoice",
    paymentTerms: "net14",
    notes: `RUN_MARKER:${RUN_ID}`,
    lines: [
      { productName: "Ditt Produkt 30-pack", qty: 1, unitPriceExVat: 49900, vatRate: 25 },
    ],
    ...overrides,
  };
}

async function cleanup(): Promise<void> {
  // Slett i avhengighetsrekkefølge; bruk RUN_MARKER på alle nye rader.
  await db.execute(sql`DELETE FROM order_items WHERE order_id IN (
    SELECT id FROM orders WHERE created_by_admin = ${ADMIN_ID} OR phone LIKE ${`%${RUN_ID}%`} OR sales_offer_id IN (
      SELECT id FROM sales_offers WHERE notes LIKE ${`%${RUN_ID}%`} OR customer_name LIKE ${`%${RUN_ID}%`}
    )
  )`);
  await db.execute(sql`DELETE FROM invoices WHERE order_id IN (
    SELECT id FROM orders WHERE created_by_admin = ${ADMIN_ID} OR phone LIKE ${`%${RUN_ID}%`} OR sales_offer_id IN (
      SELECT id FROM sales_offers WHERE notes LIKE ${`%${RUN_ID}%`} OR customer_name LIKE ${`%${RUN_ID}%`}
    )
  )`);
  await db.execute(sql`DELETE FROM orders WHERE created_by_admin = ${ADMIN_ID} OR phone LIKE ${`%${RUN_ID}%`} OR sales_offer_id IN (
    SELECT id FROM sales_offers WHERE notes LIKE ${`%${RUN_ID}%`} OR customer_name LIKE ${`%${RUN_ID}%`}
  )`);
  await db.execute(sql`DELETE FROM sales_offers WHERE notes LIKE ${`%${RUN_ID}%`} OR customer_name LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM customers WHERE phone LIKE ${`%${RUN_ID}%`} OR first_name LIKE ${`%${RUN_ID}%`} OR last_name LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM audit_logs WHERE entity_type = 'sales_offer' AND (admin_user = ${ADMIN_ID} OR admin_user = ${PUBLIC_OFFER_AUDIT_USER}) AND created_at > NOW() - INTERVAL '1 hour'`);
}

before(async () => { await cleanup(); });
after(async () => {
  await cleanup();
  await pool.end().catch(() => undefined);
});

// ─────────────────────────────────────────────────────────────
// Tester
// ─────────────────────────────────────────────────────────────

test("POST /admin/sales/offers oppretter tilbud i 'draft'", async () => {
  const app = makeApp();
  const res = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const offer = (res.body as { offer: { id: string; status: string; token: string } }).offer;
  assert.equal(offer.status, "draft");
  assert.ok(offer.id);
  assert.ok(offer.token);
});

test("POST /:id/send setter sent + skriver audit-log", async () => {
  const app = makeApp();
  const c = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  const offerId = ((c.body as { offer: { id: string } }).offer).id;

  const sendRes = await call(app, "POST", `/api/admin/sales/offers/${offerId}/send`);
  assert.equal(sendRes.status, 200);
  assert.equal((sendRes.body as { offer: { status: string } }).offer.status, "sent");

  const audit = await db.execute(sql`
    SELECT action, admin_user FROM audit_logs
     WHERE entity_type = 'sales_offer' AND entity_id = ${offerId} AND action = 'offer.sent'
  `);
  assert.equal(audit.rows.length, 1, "skal ha skrevet én offer.sent-rad");
  assert.equal((audit.rows[0] as { admin_user: string }).admin_user, ADMIN_ID);
});

test("POST /:id/cancel setter cancelled + skriver audit-log", async () => {
  const app = makeApp();
  const c = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  const offerId = ((c.body as { offer: { id: string } }).offer).id;

  const cancelRes = await call(app, "POST", `/api/admin/sales/offers/${offerId}/cancel`);
  assert.equal(cancelRes.status, 200);
  assert.equal((cancelRes.body as { offer: { status: string } }).offer.status, "cancelled");

  const audit = await db.execute(sql`
    SELECT action FROM audit_logs
     WHERE entity_type = 'sales_offer' AND entity_id = ${offerId} AND action = 'offer.cancelled'
  `);
  assert.equal(audit.rows.length, 1);
});

test("POST /:id/convert lager ordre + kunde + audit-log", async () => {
  const app = makeApp();
  const phone = `+4712${Math.floor(100000 + Math.random() * 899999)}`;
  const c = await call(app, "POST", "/api/admin/sales/offers", offerPayload({ customerPhone: phone }));
  const offerId = ((c.body as { offer: { id: string } }).offer).id;
  await call(app, "POST", `/api/admin/sales/offers/${offerId}/send`);

  const conv = await call(app, "POST", `/api/admin/sales/offers/${offerId}/convert`);
  assert.equal(conv.status, 201, JSON.stringify(conv.body));
  const orderId = (conv.body as { orderId: string }).orderId;
  assert.ok(orderId);

  const order = await db.execute(sql`SELECT customer_id, sales_offer_id FROM orders WHERE id = ${orderId}`);
  assert.equal(order.rows.length, 1);
  const customerId = (order.rows[0] as { customer_id: string | null }).customer_id;
  assert.ok(customerId, "convert skal ha satt customer_id (via ensureCustomerForOffer)");

  const cust = await db.execute(sql`SELECT phone FROM customers WHERE id = ${customerId}`);
  assert.equal((cust.rows[0] as { phone: string }).phone, phone);

  const audit = await db.execute(sql`
    SELECT admin_user FROM audit_logs
     WHERE entity_type = 'sales_offer' AND entity_id = ${offerId} AND action = 'offer.converted'
  `);
  assert.equal(audit.rows.length, 1);
  assert.equal((audit.rows[0] as { admin_user: string }).admin_user, ADMIN_ID);
});

test("POST /:id/convert er idempotent ved gjentatt kall", async () => {
  const app = makeApp();
  const c = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  const offerId = ((c.body as { offer: { id: string } }).offer).id;
  await call(app, "POST", `/api/admin/sales/offers/${offerId}/send`);

  const first = await call(app, "POST", `/api/admin/sales/offers/${offerId}/convert`);
  assert.equal(first.status, 201);
  const firstOrderId = (first.body as { orderId: string }).orderId;

  const second = await call(app, "POST", `/api/admin/sales/offers/${offerId}/convert`);
  assert.equal(second.status, 200, "andre convert skal returnere 200 (alreadyConverted)");
  assert.equal((second.body as { alreadyConverted: boolean }).alreadyConverted, true);
  assert.equal((second.body as { orderId: string }).orderId, firstOrderId);

  // Verifiser at det kun finnes ÉN ordre koblet til dette tilbudet.
  const orders = await db.execute(sql`SELECT id FROM orders WHERE sales_offer_id = ${offerId}`);
  assert.equal(orders.rows.length, 1, "skal kun ha opprettet 1 ordre tross 2 convert-kall");
});

test("PATCH /:id rejecter ukjente/forbudte felter (id, token, status, convertedOrderId)", async () => {
  const app = makeApp();
  const c = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  const offerId = ((c.body as { offer: { id: string } }).offer).id;

  for (const forbidden of [
    { id: "fake-id" },
    { token: "fake-token" },
    { status: "accepted" },
    { convertedOrderId: "fake-order" },
    { convertedInvoiceId: "fake-invoice" },
  ]) {
    const res = await call(app, "PATCH", `/api/admin/sales/offers/${offerId}`, forbidden);
    assert.equal(res.status, 400, `forbudt felt ${Object.keys(forbidden)[0]} skal gi 400 (fikk ${res.status})`);
    assert.equal((res.body as { error: string }).error, "validation_failed");
  }

  // Verifiser at raden er uendret (status fortsatt 'draft', ingen convertedOrderId).
  const after = await db.execute(sql`SELECT status, converted_order_id FROM sales_offers WHERE id = ${offerId}`);
  assert.equal((after.rows[0] as { status: string }).status, "draft");
  assert.equal((after.rows[0] as { converted_order_id: string | null }).converted_order_id, null);
});

test("PATCH /:id godtar lovlige felter (notes)", async () => {
  const app = makeApp();
  const c = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  const offerId = ((c.body as { offer: { id: string } }).offer).id;

  const newNote = `Oppdatert notat ${RUN_ID}`;
  const res = await call(app, "PATCH", `/api/admin/sales/offers/${offerId}`, { notes: newNote });
  assert.equal(res.status, 200);
  const row = await db.execute(sql`SELECT notes FROM sales_offers WHERE id = ${offerId}`);
  assert.equal((row.rows[0] as { notes: string }).notes, newNote);
});

test("processExpireSalesOffers flipper sent/viewed med utgått frist til 'expired'", async () => {
  const app = makeApp();
  // Tre offers: sent (utgått), viewed (utgått), draft (utgått — skal IKKE flippes).
  const sentOffer = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  const viewedOffer = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  const draftOffer = await call(app, "POST", "/api/admin/sales/offers", offerPayload());

  const sentId = ((sentOffer.body as { offer: { id: string } }).offer).id;
  const viewedId = ((viewedOffer.body as { offer: { id: string } }).offer).id;
  const draftId = ((draftOffer.body as { offer: { id: string } }).offer).id;

  // Sett expiresAt i fortiden + status manuelt.
  await db.execute(sql`UPDATE sales_offers SET status = 'sent', expires_at = NOW() - INTERVAL '1 day' WHERE id = ${sentId}`);
  await db.execute(sql`UPDATE sales_offers SET status = 'viewed', expires_at = NOW() - INTERVAL '1 day' WHERE id = ${viewedId}`);
  await db.execute(sql`UPDATE sales_offers SET status = 'draft', expires_at = NOW() - INTERVAL '1 day' WHERE id = ${draftId}`);

  const result = await processExpireSalesOffers();
  assert.ok(result.expired >= 2, `forventet ≥2 expired, fikk ${result.expired}`);

  const rows = await db.execute(sql`SELECT id, status FROM sales_offers WHERE id IN (${sentId}, ${viewedId}, ${draftId}) ORDER BY id`);
  const byId = Object.fromEntries((rows.rows as Array<{ id: string; status: string }>).map((r) => [r.id, r.status]));
  assert.equal(byId[sentId], "expired");
  assert.equal(byId[viewedId], "expired");
  assert.equal(byId[draftId], "draft", "draft (selv om utgått) skal IKKE bli expired av cron");

  // Idempotens: ny kjøring flipper ingenting nytt.
  const second = await processExpireSalesOffers();
  assert.equal(second.expired, 0);
});

test("Public-token /accept skriver audit med sentinel-bruker", async () => {
  const app = makeApp();
  const c = await call(app, "POST", "/api/admin/sales/offers", offerPayload({
    customerPhone: `+4790${Math.floor(100000 + Math.random() * 899999)}`,
  }));
  const offer = (c.body as { offer: { id: string; token: string } }).offer;
  await call(app, "POST", `/api/admin/sales/offers/${offer.id}/send`);

  const accept = await call(app, "POST", `/api/sales/offers/by-token/${offer.token}/accept`);
  assert.equal(accept.status, 200);
  assert.ok((accept.body as { orderId: string }).orderId);

  const audit = await db.execute(sql`
    SELECT admin_user FROM audit_logs
     WHERE entity_type = 'sales_offer' AND entity_id = ${offer.id} AND action = 'offer.converted'
  `);
  assert.equal(audit.rows.length, 1);
  assert.equal((audit.rows[0] as { admin_user: string }).admin_user, PUBLIC_OFFER_AUDIT_USER);
});

test("GET /admin/sales/offers lister opprettede tilbud + filtrerer på status", async () => {
  const app = makeApp();
  // Opprett to tilbud — ett blir sendt, ett forblir draft.
  const a = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  const b = await call(app, "POST", "/api/admin/sales/offers", offerPayload());
  const aId = ((a.body as { offer: { id: string } }).offer).id;
  const bId = ((b.body as { offer: { id: string } }).offer).id;
  await call(app, "POST", `/api/admin/sales/offers/${aId}/send`);

  const all = await call(app, "GET", `/api/admin/sales/offers?q=${encodeURIComponent(RUN_ID)}`);
  assert.equal(all.status, 200);
  const offers = (all.body as { offers: Array<{ id: string; status: string; publicUrl: string | null; totalIncVatOre: number }> }).offers;
  const ids = offers.map((o) => o.id);
  assert.ok(ids.includes(aId) && ids.includes(bId), "begge tilbud skal komme tilbake i listen");
  for (const o of offers.filter((o) => o.id === aId || o.id === bId)) {
    assert.ok(typeof o.totalIncVatOre === "number", "totalIncVatOre skal være number (øre)");
    assert.ok(o.publicUrl, "publicUrl skal være satt");
  }

  // Status-filter (kommaseparert) skal kun returnere 'sent'-tilbud.
  const sentOnly = await call(app, "GET", `/api/admin/sales/offers?q=${encodeURIComponent(RUN_ID)}&status=sent`);
  assert.equal(sentOnly.status, 200);
  const sentOffers = (sentOnly.body as { offers: Array<{ id: string; status: string }> }).offers;
  for (const o of sentOffers) {
    assert.equal(o.status, "sent", "status-filter skal kun returnere matchende status");
  }
  assert.ok(sentOffers.some((o) => o.id === aId), "sent-tilbudet skal være med");
  assert.ok(!sentOffers.some((o) => o.id === bId), "draft-tilbudet skal være filtrert bort");
});

test("Konkurrerende /:id/convert (parallell) lager kun ÉN ordre (race)", async () => {
  const app = makeApp();
  const c = await call(app, "POST", "/api/admin/sales/offers", offerPayload({
    customerPhone: `+4793${Math.floor(100000 + Math.random() * 899999)}`,
  }));
  const offerId = ((c.body as { offer: { id: string } }).offer).id;
  await call(app, "POST", `/api/admin/sales/offers/${offerId}/send`);

  // Parallell — Promise.all kjører requestene samtidig. Den ene transaksjonen
  // får row-lock først (FOR UPDATE), den andre venter, og når den får
  // låsen ser den at convertedOrderId allerede er satt.
  const [r1, r2] = await Promise.all([
    call(app, "POST", `/api/admin/sales/offers/${offerId}/convert`),
    call(app, "POST", `/api/admin/sales/offers/${offerId}/convert`),
  ]);

  // Begge requestene skal lykkes (én med 201, én med 200 alreadyConverted).
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 201], `forventet [200, 201], fikk ${JSON.stringify(statuses)}`);

  const orderIds = [r1, r2].map((r) => (r.body as { orderId: string }).orderId);
  assert.equal(orderIds[0], orderIds[1], "begge svar skal peke på samme orderId");

  // Race-bevis: kun ÉN ordre i DB med dette sales_offer_id.
  const orders = await db.execute(sql`SELECT id FROM orders WHERE sales_offer_id = ${offerId}`);
  assert.equal(orders.rows.length, 1, `forventet 1 ordre, fikk ${orders.rows.length} (race-lekkasje)`);
});

test("searchCustomersForSales sorterer på updatedAt DESC", async () => {
  // Opprett 3 kunder; oppdater den ene sist for å bevise sortering.
  const phones = [1, 2, 3].map((i) => `+4798${RUN_ID.slice(-3)}${i}${Math.floor(Math.random() * 10)}`);
  const ids: string[] = [];
  for (const phone of phones) {
    const r = await db.execute(sql`
      INSERT INTO customers (phone, first_name, last_name, customer_type)
      VALUES (${phone}, ${`First-${RUN_ID}`}, ${`Last-${RUN_ID}`}, 'b2c')
      RETURNING id
    `);
    ids.push((r.rows[0] as { id: string }).id);
    await new Promise((r2) => setTimeout(r2, 15));
  }
  // Touch kunde #0 sist — den skal ende øverst i resultatet.
  await new Promise((r) => setTimeout(r, 25));
  await db.execute(sql`UPDATE customers SET updated_at = NOW() WHERE id = ${ids[0]}`);

  const results = await searchCustomersForSales({ search: `First-${RUN_ID}`, limit: 50 });
  const found = results.filter((c) => ids.includes(c.id));
  assert.ok(found.length >= 3, `forventet ≥3 treff, fikk ${found.length}`);
  assert.equal(found[0].id, ids[0], "kunde med ferskest updatedAt skal ligge øverst");
});
