// Task #626 — End-to-end-test for HVA SOM SKJER NÅR FRAKTSELSKAPET
// AVVISER FRAKTLAPPEN.
//
// Den eksisterende `shipping.integration.test.ts` (Task #617) dekker
// glade stier og setter `carrier_state='label_failed'` ved å skrive raden
// direkte. Vi har ingen test som beviser at en EKTE rejection fra
// PostNord/Bring (timeout, validation error, auth error) faktisk lander
// i `carrier_state='label_failed'` på `withdrawal_requests` (eller at
// admin-shipping-label-pathen ikke setter en falsk shipments-rad ved
// feil). Hvis den persisteringen regresserer er retry-endepunktet
// stille meningsløst.
//
// Vi simulerer ekte adapter-feil ved å monkey-patche
// `postnordAdapter.createLabel` til å kaste en `ShippingError`. Det
// matcher hva adapteren ville kastet ved 401/422/timeout fra PostNord
// (se `mapPostNordError` i postnord-adapter.ts). Suiten skipper rent
// hvis DATABASE_URL ikke er satt, samme mønster som søsterfilen.
//
// Dekker tre stier:
//   1. POST /api/customer-portal/returns mot adapter-feil →
//      withdrawal-raden persisteres med carrier_state='label_failed',
//      tracking_number IS NULL, og labelError returneres til frontend.
//   2. POST /api/admin/orders/:id/shipping-label mot adapter-feil →
//      ingen shipments-rad opprettes (så retry forblir meningsfull),
//      svaret er 502 med carrier-error-koden UI-en leser. Andre kall
//      (etter at adapteren er frisk igjen) oppretter shipments-raden.
//   3. POST /api/admin/withdrawals/:id/retry-label mot adapter-feil →
//      raden forblir på carrier_state='label_failed' med tracking
//      fortsatt NULL, error-detaljen returneres til admin. Et nytt
//      retry-kall (etter at adapteren er frisk igjen) gjenoppretter
//      tracking og setter carrier_state='label_issued_stub'.

delete process.env.POSTNORD_API_KEY;
delete process.env.BRING_API_KEY;
delete process.env.BRING_API_UID;

import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../../db";
import {
  orders,
  orderItems,
  customers,
  shipments,
  withdrawalRequests,
  customerDocuments,
  emailOutbox,
} from "@shared/schema";
import { products } from "@shared/schema/intelligence";
import { registerOrderRoutes } from "../../routes/orders";
import { registerCustomerPortalRoutes } from "../../routes/customer-portal";
import { registerWithdrawalsAdminRoutes } from "../../routes/withdrawals-admin";
import { postnordAdapter } from "./postnord-adapter";
import { ShippingError } from "./types";
import type { LabelRequest, LabelResponse } from "./types";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// ---------------------------------------------------------------------------
// Test-konstanter — unike verdier per kjøring så vi ikke kolliderer med
// tidligere rester eller andre suiter.
// ---------------------------------------------------------------------------

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
let seq = 0;
function nextSeq(): number { return ++seq; }
const SUITE_SEED = randomBytes(4).readUInt32BE(0);
function nextPhone(): string {
  const s = nextSeq();
  const h = createHash("sha256").update(`${SUITE_SEED}:${s}`).digest();
  const r = h.readUInt32BE(0) % 60_000_000;
  return `+47${String(40_000_000 + r).padStart(8, "0")}`;
}
function nextEmail(prefix: string): string {
  return `${prefix}-${RUN_ID}-${nextSeq()}@example.test`;
}
function nextSlug(prefix: string): string {
  return `${prefix}-${RUN_ID}-${nextSeq()}`;
}

// ---------------------------------------------------------------------------
// App-fabrikk — speiler søsterfilen.
// ---------------------------------------------------------------------------

interface AppOpts {
  customerId?: string | null;
  isAdmin?: boolean;
}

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
    const sessionState: Record<string, unknown> = {};
    if (opts.customerId) sessionState.customerId = opts.customerId;
    if (opts.isAdmin) {
      sessionState.isAdmin = true;
      sessionState.role = "superadmin";
    }
    r.session = Object.assign(sessionState, {
      regenerate(cb: (err?: unknown) => void) { cb(); },
      save(cb: (err?: unknown) => void) { cb(); },
    });
    r.sessionID = `sess-${nextSeq()}`;
    next();
  });
  registerOrderRoutes(app);
  registerCustomerPortalRoutes(app);
  registerWithdrawalsAdminRoutes(app);
  return app;
}

interface JsonResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: unknown;
  rawBody: string;
}

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.30.${Math.floor(ipCounter / 256) % 256}.${ipCounter % 256}`;
}

async function request(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : undefined;
      const headers: Record<string, string> = { "X-Forwarded-For": nextIp() };
      if (data) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(data));
      }
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            const text = Buffer.concat(chunks).toString("utf8");
            let parsed: unknown = text;
            try { parsed = JSON.parse(text); } catch { /* keep text */ }
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: parsed,
              rawBody: text,
            });
          });
          res.on("error", (err) => { server.close(); reject(err); });
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
      if (data) req.write(data);
      req.end();
    });
  });
}

// ---------------------------------------------------------------------------
// Adapter-stub: monkey-patch postnordAdapter.createLabel slik at vi kan
// styre om kallet kaster (og hvilken ShippingError) eller delegerer til
// den ekte stub-implementasjonen. Restoring skjer i afterEach.
// ---------------------------------------------------------------------------

type CreateLabel = (req: LabelRequest) => Promise<LabelResponse>;
const originalCreateLabel: CreateLabel = postnordAdapter.createLabel.bind(postnordAdapter);
let nextFailure: ShippingError | null = null;

function failNextWith(err: ShippingError): void {
  nextFailure = err;
}

(postnordAdapter as { createLabel: CreateLabel }).createLabel = async (req: LabelRequest) => {
  if (nextFailure) {
    const e = nextFailure;
    nextFailure = null;
    throw e;
  }
  return originalCreateLabel(req);
};

// ---------------------------------------------------------------------------
// Seed-helper.
// ---------------------------------------------------------------------------

interface SeedResult {
  customerId: string;
  orderId: string;
  orderItemIds: string[];
  productIds: string[];
}

async function seedOrder(): Promise<SeedResult> {
  const phone = nextPhone();
  const email = nextEmail("ship-fail");

  const [cust] = await db.insert(customers).values({
    phone,
    email,
    firstName: "Kari",
    lastName: "Avvistkunde",
  }).returning();

  const [product] = await db.insert(products).values({
    name: "Frakttest Avvist Produkt",
    slug: nextSlug("ship-fail-prod"),
    status: "active",
    weightGrams: 250,
  }).returning();

  const [order] = await db.insert(orders).values({
    customerId: cust.id,
    firstName: "Kari",
    lastName: "Avvistkunde",
    email,
    phone,
    address: "Avvistveien 7",
    zipCode: "0150",
    city: "Oslo",
    orderValue: 29900,
    status: "processing",
  }).returning();

  const itemRows = await db.insert(orderItems).values([{
    orderId: order.id,
    productId: product.id,
    productName: product.name,
    productSlug: product.slug,
    quantity: 1,
    unitPrice: 29900,
  }]).returning();

  return {
    customerId: cust.id,
    orderId: order.id,
    orderItemIds: itemRows.map((r) => r.id),
    productIds: [product.id],
  };
}

// ---------------------------------------------------------------------------
// Tester.
// ---------------------------------------------------------------------------

describe("Task #626 — fraktlapp-avvisning persisteres som label_failed", { skip: SKIP }, () => {
  const createdOrderIds: string[] = [];
  const createdCustomerIds: string[] = [];
  const createdProductIds: string[] = [];

  function trackSeed(s: SeedResult): void {
    createdOrderIds.push(s.orderId);
    createdCustomerIds.push(s.customerId);
    createdProductIds.push(...s.productIds);
  }

  beforeEach(() => {
    delete process.env.POSTNORD_API_KEY;
    delete process.env.BRING_API_KEY;
    delete process.env.BRING_API_UID;
    nextFailure = null;
  });

  afterEach(async () => {
    nextFailure = null;
    if (createdOrderIds.length > 0) {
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

  after(() => {
    // Restore for å ikke lekke monkey-patch til andre suiter i samme prosess.
    (postnordAdapter as { createLabel: CreateLabel }).createLabel = originalCreateLabel;
  });

  // -------------------------------------------------------------------------
  // 1) Customer-portal returns: validation_failed fra PostNord landes på
  //    withdrawal-raden, og labelError eksponeres til frontend.
  // -------------------------------------------------------------------------
  it("POST /api/customer-portal/returns persisterer carrier_state='label_failed' når adapteren kaster", async () => {
    const seed = await seedOrder();
    trackSeed(seed);

    failNextWith(new ShippingError(
      "validation_failed",
      "PostNord avviste forespørselen: invalid postal code",
      { carrier: "postnord", retryable: false, httpStatus: 422 },
    ));

    const app = makeApp({ customerId: seed.customerId });
    const res = await request(app, "POST", "/api/customer-portal/returns", {
      orderId: seed.orderId,
      lineSelections: [{ orderItemId: seed.orderItemIds[0], quantity: 1 }],
      reason: "Test av label-feil",
    });
    assert.equal(res.status, 200, `Returen skal opprettes selv om labelen feiler: ${res.rawBody}`);

    const body = res.body as {
      id: string;
      trackingNumber: string | null;
      trackingUrl: string | null;
      labelError: string | null;
    };
    assert.ok(body.id, "Forventet returnerings-id");
    assert.equal(body.trackingNumber, null, "Tracking skal være null når carrieren avviste");
    assert.equal(body.trackingUrl, null);
    assert.ok(body.labelError && body.labelError.length > 0,
      "labelError er feltet UI-en leser for å vise feilbeskjed");
    assert.match(body.labelError!, /fraktlapp/i);

    // Persistert state på raden — det er denne retry-endepunktet leser.
    const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, body.id));
    assert.ok(row);
    assert.equal(row.carrierState, "label_failed",
      "Adapter-feil skal lande som carrier_state='label_failed' på raden");
    assert.equal(row.trackingNumber, null, "tracking_number skal være NULL etter feil");
    assert.equal(row.shippingLabelUrl, null, "shipping_label_url skal være NULL etter feil");
    assert.equal(row.shippingLabelId, null);
    assert.equal(row.status, "pending", "Selve returforespørselen forblir pending");
    assert.ok(row.carrierUpdatedAt instanceof Date,
      "carrier_updated_at skal være satt så admin ser når feilen oppstod");
  });

  // -------------------------------------------------------------------------
  // 2) Admin shipping-label: adapter-feil → 502, INGEN shipments-rad opprettes
  //    (slik at en fornyet POST faktisk kan opprette raden når carrieren er
  //    frisk igjen). Andre kall etter recovery skal opprette raden.
  // -------------------------------------------------------------------------
  it("POST /api/admin/orders/:id/shipping-label oppretter ingen shipments-rad ved adapter-feil og lar nytt kall lykkes", async () => {
    const seed = await seedOrder();
    trackSeed(seed);

    failNextWith(new ShippingError(
      "auth_failed",
      "PostNord auth feilet (401)",
      { carrier: "postnord", retryable: false, httpStatus: 401 },
    ));

    const app = makeApp({ isAdmin: true });
    const res1 = await request(app, "POST", `/api/admin/orders/${seed.orderId}/shipping-label`, {});
    assert.equal(res1.status, 502, `Forventet 502 ved adapter-feil, fikk ${res1.status}: ${res1.rawBody}`);
    const body1 = res1.body as { error?: string; code?: string };
    assert.ok(body1.error, "Forventet feilbeskjed UI-en kan vise");
    assert.equal(body1.code, "auth_failed",
      "Carrier-feilkoden skal videreformidles så UI-en kan skille mellom config-/auth-/timeout-feil");

    // Ingen shipments-rad skal være opprettet — ellers ville et fremtidig
    // retry-kall blitt no-op (idempotens-grenen) og admin ville aldri fått
    // en fungerende fraktlapp.
    const failedRows = await db.select().from(shipments).where(eq(shipments.orderId, seed.orderId));
    assert.equal(failedRows.length, 0,
      "Ingen shipments-rad skal eksistere etter en mislykket label-bestilling");

    // Recovery: andre kall (uten failure-injection) skal opprette raden.
    const res2 = await request(app, "POST", `/api/admin/orders/${seed.orderId}/shipping-label`, {});
    assert.equal(res2.status, 200, `Forventet 200 ved recovery, fikk ${res2.status}: ${res2.rawBody}`);
    const body2 = res2.body as {
      shipment: { id: string; trackingNumber: string; orderId: string };
      created: boolean;
      isStub: boolean;
    };
    assert.equal(body2.created, true, "Recovery-kallet skal opprette ny shipments-rad");
    assert.equal(body2.isStub, true);
    assert.match(body2.shipment.trackingNumber, /^POST/);

    const okRows = await db.select().from(shipments).where(eq(shipments.orderId, seed.orderId));
    assert.equal(okRows.length, 1, "Eksakt én shipments-rad etter recovery");
    assert.equal(okRows[0].trackingNumber, body2.shipment.trackingNumber);
  });

  // -------------------------------------------------------------------------
  // 3) Withdrawals-admin retry-label: feilet retry holder raden i
  //    label_failed (tracking fortsatt NULL); etterfølgende retry etter
  //    recovery henter tracking og setter carrier_state='label_issued_stub'.
  // -------------------------------------------------------------------------
  it("POST /api/admin/withdrawals/:id/retry-label holder raden i label_failed når adapteren kaster, og recover senere", async () => {
    const seed = await seedOrder();
    trackSeed(seed);

    // Pre-eksisterende retur i label_failed (slik retry-endepunktet er
    // designet for å håndtere — initial bestilling feilet).
    const [pending] = await db.insert(withdrawalRequests).values({
      orderId: seed.orderId,
      customerId: seed.customerId,
      status: "pending",
      reason: "Retry-feil-test",
      lineSelections: [{ orderItemId: seed.orderItemIds[0], quantity: 1 }],
      proposedRefundAmount: 29900,
      carrier: "postnord",
      carrierState: "label_failed",
      carrierUpdatedAt: new Date(),
    }).returning();
    assert.equal(pending.trackingNumber, null);

    failNextWith(new ShippingError(
      "carrier_unavailable",
      "PostNord 503 — timeout",
      { carrier: "postnord", retryable: true, httpStatus: 503 },
    ));

    const app = makeApp({ isAdmin: true });
    const res1 = await request(app, "POST", `/api/admin/withdrawals/${pending.id}/retry-label`, {});
    assert.equal(res1.status, 502, `Forventet 502 ved adapter-feil, fikk ${res1.status}: ${res1.rawBody}`);
    const body1 = res1.body as { error?: string; detail?: string };
    assert.ok(body1.error, "Admin-svar skal inneholde feilbeskjed");
    assert.ok(body1.detail && body1.detail.length > 0,
      "Carrier-detaljen skal videreformidles til admin");

    // Raden skal fortsatt være i label_failed (ikke korrumpert til
    // label_issued el.l.) og tracking_number må fortsatt være NULL.
    const [afterFail] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, pending.id));
    assert.equal(afterFail.carrierState, "label_failed",
      "Raden skal forbli label_failed når retry-en feiler");
    assert.equal(afterFail.trackingNumber, null);
    assert.equal(afterFail.shippingLabelUrl, null);

    // Recovery: nytt retry-kall uten failure-injection skal hente tracking
    // og oppdatere carrier_state til label_issued_stub.
    const res2 = await request(app, "POST", `/api/admin/withdrawals/${pending.id}/retry-label`, {});
    assert.equal(res2.status, 200, `Forventet 200 ved recovery, fikk ${res2.status}: ${res2.rawBody}`);
    const body2 = res2.body as {
      withdrawal: { trackingNumber: string | null; carrierState: string | null; shippingLabelUrl: string | null };
      retried: boolean;
      isStub: boolean;
    };
    assert.equal(body2.retried, true, "Recovery-kallet skal markeres retried=true");
    assert.equal(body2.isStub, true);
    assert.ok(body2.withdrawal.trackingNumber && body2.withdrawal.trackingNumber.length > 0);
    assert.match(body2.withdrawal.trackingNumber!, /^POST/);
    assert.equal(body2.withdrawal.carrierState, "label_issued_stub");

    const [recovered] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, pending.id));
    assert.equal(recovered.carrierState, "label_issued_stub");
    assert.equal(recovered.trackingNumber, body2.withdrawal.trackingNumber);
    assert.ok(recovered.shippingLabelUrl && recovered.shippingLabelUrl.startsWith("data:application/pdf"));
  });
});
