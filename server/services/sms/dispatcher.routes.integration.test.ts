// Task #635 — Integrasjonstester som verifiserer at både admin sin
// fraktlapp-rute og kunde-portalens retur-rute enqueuer NØYAKTIG én
// sms_outbox-rad per ordre — selv når endepunktet kalles to ganger.
//
// Vi booter samme prod-stack som shipping.integration.test.ts:
// `registerOrderRoutes` + `registerCustomerPortalRoutes` mot ekte DB.
// Carrier-secrets nullstilles så shipping-adapterne kjører i stub-modus.
//
// Twilio-kallet tvinges til å feile ved å nullstille
// REPLIT_CONNECTORS_HOSTNAME/REPL_IDENTITY før dispatcher-modulen
// importeres. Det er greit for denne testen — vi sjekker bare at det
// finnes nøyaktig én rad i `sms_outbox(related_order_id, kind)`, uavhengig
// av om sluttstatusen er `sent` eller `failed`. Det er nettopp det
// idempotens-kontrakten lover: ingen duplikater, samme rad gjenbrukes.
//
// Dekker to ruter (én test per):
//   1) POST /api/admin/orders/:id/shipping-label  → kind=shipping_label_ready_sms
//   2) POST /api/customer-portal/returns          → kind=return_label_ready_sms

// VIKTIG: må stå før import av dispatcher (lazy-importert via routes).
delete process.env.REPLIT_CONNECTORS_HOSTNAME;
delete process.env.REPL_IDENTITY;
delete process.env.WEB_REPL_RENEWAL;
// Stub-modus for shipping-adaptere.
delete process.env.POSTNORD_API_KEY;
delete process.env.BRING_API_KEY;
delete process.env.BRING_API_UID;

import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { and, eq, inArray } from "drizzle-orm";

import { db } from "../../db";
import {
  orders,
  orderItems,
  customers,
  shipments,
  withdrawalRequests,
  customerDocuments,
  emailOutbox,
  smsOutbox,
} from "@shared/schema";
import { products } from "@shared/schema/intelligence";
import { registerOrderRoutes } from "../../routes/orders";
import { registerCustomerPortalRoutes } from "../../routes/customer-portal";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// ---------------------------------------------------------------------------
// Test-konstanter
// ---------------------------------------------------------------------------

const RUN_ID = `t635i_${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
let seq = 0;
const SUITE_SEED = randomBytes(4).readUInt32BE(0);
function nextSeq(): number { return ++seq; }
function nextPhone(): string {
  const s = nextSeq();
  const h = createHash("sha256").update(`${SUITE_SEED}:${s}`).digest();
  const r = h.readUInt32BE(0) % 60_000_000;
  return `+47${String(40_000_000 + r).padStart(8, "0")}`;
}
function nextEmail(prefix: string): string { return `${prefix}-${RUN_ID}-${nextSeq()}@example.test`; }
function nextSlug(prefix: string): string { return `${prefix}-${RUN_ID}-${nextSeq()}`; }

// ---------------------------------------------------------------------------
// App-fabrikk + HTTP-helper (samme mønster som shipping.integration.test.ts)
// ---------------------------------------------------------------------------

interface AppOpts { customerId?: string | null; isAdmin?: boolean; }
function makeApp(opts: AppOpts = {}): express.Express {
  const app = express();
  app.use(express.json());
  app.set("trust proxy", true);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const r = req as Request & {
      session?: Record<string, unknown> & {
        regenerate?: (cb: (err?: unknown) => void) => void;
        save?: (cb: (err?: unknown) => void) => void;
      };
      sessionID?: string;
    };
    const state: Record<string, unknown> = {};
    if (opts.customerId) state.customerId = opts.customerId;
    if (opts.isAdmin) { state.isAdmin = true; state.role = "superadmin"; }
    r.session = Object.assign(state, {
      regenerate(cb: (err?: unknown) => void) { cb(); },
      save(cb: (err?: unknown) => void) { cb(); },
    });
    r.sessionID = `sess-${nextSeq()}`;
    next();
  });
  registerOrderRoutes(app);
  registerCustomerPortalRoutes(app);
  return app;
}

interface JsonResponse {
  status: number;
  body: unknown;
  rawBody: string;
}
let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.30.${Math.floor(ipCounter / 256) % 256}.${ipCounter % 256}`;
}
async function request(app: express.Express, method: string, path: string, body?: unknown): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : undefined;
      const headers: Record<string, string> = { "X-Forwarded-For": nextIp() };
      if (data) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(data));
      }
      const req = http.request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          server.close();
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed: unknown = text;
          try { parsed = JSON.parse(text); } catch { /* keep text */ }
          resolve({ status: res.statusCode ?? 0, body: parsed, rawBody: text });
        });
        res.on("error", (err) => { server.close(); reject(err); });
      });
      req.on("error", (err) => { server.close(); reject(err); });
      if (data) req.write(data);
      req.end();
    });
  });
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

interface SeedResult {
  customerId: string;
  orderId: string;
  orderItemIds: string[];
  productIds: string[];
}

async function seedOrder(): Promise<SeedResult> {
  const phone = nextPhone();
  const email = nextEmail("sms-route");
  const [cust] = await db.insert(customers).values({
    phone, email, firstName: "Ola", lastName: "SMS-Test",
  }).returning();
  const [product] = await db.insert(products).values({
    name: "SMS-test produkt",
    slug: nextSlug("sms-prod"),
    status: "active",
    weightGrams: 300,
  }).returning();
  const [order] = await db.insert(orders).values({
    customerId: cust.id,
    firstName: "Ola",
    lastName: "SMS-Test",
    email, phone,
    address: "Testveien 12",
    zipCode: "0150",
    city: "Oslo",
    orderValue: 19900,
    status: "processing",
  }).returning();
  const itemRows = await db.insert(orderItems).values([{
    orderId: order.id,
    productId: product.id,
    productName: product.name,
    productSlug: product.slug,
    quantity: 1,
    unitPrice: 19900,
  }]).returning();
  return {
    customerId: cust.id,
    orderId: order.id,
    orderItemIds: itemRows.map((r) => r.id),
    productIds: [product.id],
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Task #635 — SMS-flyt enqueuer nøyaktig én rad per ordre", { skip: SKIP }, () => {
  const createdOrderIds: string[] = [];
  const createdCustomerIds: string[] = [];
  const createdProductIds: string[] = [];

  function track(s: SeedResult): void {
    createdOrderIds.push(s.orderId);
    createdCustomerIds.push(s.customerId);
    createdProductIds.push(...s.productIds);
  }

  beforeEach(() => {
    delete process.env.POSTNORD_API_KEY;
    delete process.env.BRING_API_KEY;
    delete process.env.BRING_API_UID;
    delete process.env.REPLIT_CONNECTORS_HOSTNAME;
    delete process.env.REPL_IDENTITY;
    delete process.env.WEB_REPL_RENEWAL;
  });

  afterEach(async () => {
    if (createdOrderIds.length > 0) {
      try { await db.delete(smsOutbox).where(inArray(smsOutbox.relatedOrderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(emailOutbox).where(inArray(emailOutbox.relatedOrderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(customerDocuments).where(inArray(customerDocuments.relatedOrderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(shipments).where(inArray(shipments.orderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(withdrawalRequests).where(inArray(withdrawalRequests.orderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(orders).where(inArray(orders.id, createdOrderIds)); } catch { /* ignore */ }
      createdOrderIds.length = 0;
    }
    if (createdCustomerIds.length > 0) {
      try { await db.delete(customers).where(inArray(customers.id, createdCustomerIds)); } catch { /* ignore */ }
      createdCustomerIds.length = 0;
    }
    if (createdProductIds.length > 0) {
      try { await db.delete(products).where(inArray(products.id, createdProductIds)); } catch { /* ignore */ }
      createdProductIds.length = 0;
    }
  });

  // -------------------------------------------------------------------------
  // 1) Admin shipping-label
  // -------------------------------------------------------------------------
  it("POST /api/admin/orders/:id/shipping-label enqueuer nøyaktig én sms_outbox-rad selv når den kalles to ganger", async () => {
    const seed = await seedOrder();
    track(seed);

    const app = makeApp({ isAdmin: true });
    const r1 = await request(app, "POST", `/api/admin/orders/${seed.orderId}/shipping-label`, {});
    assert.equal(r1.status, 200, `1. kall feilet: ${r1.rawBody}`);
    const body1 = r1.body as { created: boolean; shipment: { id: string } };
    assert.equal(body1.created, true);

    // Andre kall — handleren returnerer eksisterende shipment (created=false)
    // og rører ikke SMS-stien. SMS-dispatcheren skulle uansett ha returnert
    // `duplicate` på (orderId, kind) takket være sms_outbox_order_kind_uq.
    const r2 = await request(app, "POST", `/api/admin/orders/${seed.orderId}/shipping-label`, {});
    assert.equal(r2.status, 200, `2. kall feilet: ${r2.rawBody}`);
    const body2 = r2.body as { created: boolean; shipment: { id: string } };
    assert.equal(body2.created, false);
    assert.equal(body2.shipment.id, body1.shipment.id);

    // Kjernen i Task #635: nøyaktig én sms_outbox-rad for (order, shipping_label_ready_sms).
    const rows = await db.select().from(smsOutbox).where(and(
      eq(smsOutbox.relatedOrderId, seed.orderId),
      eq(smsOutbox.kind, "shipping_label_ready_sms"),
    ));
    assert.equal(rows.length, 1, `forventet 1 sms_outbox-rad, fant ${rows.length}`);
    assert.equal(rows[0]!.kind, "shipping_label_ready_sms");
    assert.equal(rows[0]!.relatedOrderId, seed.orderId);
  });

  // -------------------------------------------------------------------------
  // 2) Customer-portal returns
  // -------------------------------------------------------------------------
  it("POST /api/customer-portal/returns enqueuer nøyaktig én sms_outbox-rad selv når den kalles to ganger", async () => {
    const seed = await seedOrder();
    track(seed);

    const app = makeApp({ customerId: seed.customerId });
    const payload = {
      orderId: seed.orderId,
      lineSelections: [{ orderItemId: seed.orderItemIds[0], quantity: 1 }],
      reason: "Task #635 retur-SMS-test",
    };
    const r1 = await request(app, "POST", "/api/customer-portal/returns", payload);
    assert.equal(r1.status, 200, `1. retur-kall feilet: ${r1.rawBody}`);
    const body1 = r1.body as { id: string; trackingNumber: string | null; labelError: string | null };
    assert.ok(body1.id);
    assert.equal(body1.labelError, null);
    assert.ok(body1.trackingNumber, "stub-tracking skulle vært satt");

    // Andre kall — returnerer 409 ("aktiv retur finnes allerede"). Den
    // andre forespørselen treffer derfor ikke SMS-stien overhodet, og
    // SMS-dispatcher-en sin (orderId, kind)-låsing er backstoppen.
    const r2 = await request(app, "POST", "/api/customer-portal/returns", payload);
    assert.equal(r2.status, 409, `forventet 409 på 2. retur, fikk ${r2.status}: ${r2.rawBody}`);

    // Kjernen i Task #635: nøyaktig én sms_outbox-rad for (order, return_label_ready_sms).
    const rows = await db.select().from(smsOutbox).where(and(
      eq(smsOutbox.relatedOrderId, seed.orderId),
      eq(smsOutbox.kind, "return_label_ready_sms"),
    ));
    assert.equal(rows.length, 1, `forventet 1 sms_outbox-rad, fant ${rows.length}`);
    assert.equal(rows[0]!.relatedOrderId, seed.orderId);
    assert.equal(rows[0]!.kind, "return_label_ready_sms");
    assert.equal(rows[0]!.relatedCustomerId, seed.customerId);
  });
});
