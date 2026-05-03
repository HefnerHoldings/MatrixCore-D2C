// Task #617 — Ende-til-ende-test for fraktlapp-flyten mot ekte ordre.
//
// `shipping.test.ts` dekker stub-modusen og util-funksjonene i
// shipping-modulen, men ingen test booter Express, oppretter en faktisk
// ordre + retur, kaller `POST /api/customer-portal/returns` og
// `POST /api/admin/orders/:id/shipping-label`, og verifiserer at
// `shipments` / `withdrawal_requests` får riktige felter
// (`tracking_number`, `shipping_label_url`, `carrier_state`).
//
// Denne testen booter samme prod-stack (`registerOrderRoutes`,
// `registerCustomerPortalRoutes`, `registerWithdrawalsAdminRoutes`)
// som `server/routes.ts`, men mot den faktiske databasen i
// `DATABASE_URL`. Suiten skipper rent hvis ingen DB er satt — samme
// mønster som `server/routes/storefront-v1.real-db.integration.test.ts`.
//
// Carrier-secrets (POSTNORD_API_KEY, BRING_API_KEY/UID) slettes før
// shipping-modulen lastes — det gir oss deterministiske stub-svar uten
// å treffe ekte fraktselskaper.
//
// Dekker fire stier:
//   1. POST /api/customer-portal/returns → tracking lagres på
//      withdrawal-raden (tracking_number, shipping_label_url,
//      carrier_state).
//   2. POST /api/admin/orders/:id/shipping-label → shipments-rad
//      opprettes; andre kall returnerer eksisterende uten å lage ny
//      (idempotens).
//   3. POST /api/admin/withdrawals/:id/retry-label etter `label_failed`
//      → ny tracking utstedes og raden går til `label_issued_stub`.
//   4. Vekt-fallback når produktet mangler `weightGrams` →
//      shipments.weight_grams = SHIPPING_DEFAULT_WEIGHT_GRAMS (eller 500).

// Stub-modus: sletter carrier-secrets FØR vi importerer shipping-modulen
// så `isConfigured()` returnerer false og adapterne bruker
// deterministiske stubber.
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

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// ---------------------------------------------------------------------------
// Test-konstanter — unike verdier per kjøring så vi ikke krasjer med
// tidligere rester eller andre suiter.
// ---------------------------------------------------------------------------

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
let seq = 0;
function nextSeq(): number { return ++seq; }
// Et tilfeldig 32-bit suite-frø — settes én gang per prosess sammen med
// RUN_ID. Brukes i nextPhone() slik at telefonnumrene er deterministiske
// for én gitt (RUN_ID, seq), men praktisk talt aldri kolliderer mellom
// kjøringer.
const SUITE_SEED = randomBytes(4).readUInt32BE(0);
function nextPhone(): string {
  // Customers.phone er UNIQUE. Tidligere brukte vi `40_000_000 + (seq % 999_999)`,
  // som ga nøyaktig samme numre (+4740000001, +4740000002, …) hver
  // kjøring — så en rest-rad fra en tidligere (krasjet) kjøring traff
  // customers_phone_unique. Vi henter nå et per-call-nummer fra
  // sha256(SUITE_SEED || seq) i 60M-rommet 40_000_000–99_999_999. Det
  // gir deterministisk-i-kjøring og kollisjonsfritt-mellom-kjøringer
  // uten defensive cleanup-knep.
  const seq = nextSeq();
  const h = createHash("sha256").update(`${SUITE_SEED}:${seq}`).digest();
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
// App-fabrikk: Express med ekte prod-ruter + minimal session/auth-stub.
// ---------------------------------------------------------------------------

interface AppOpts {
  customerId?: string | null; // setter req.session.customerId for portal-ruter
  isAdmin?: boolean;          // setter req.session.isAdmin for admin-ruter
}

function makeApp(opts: AppOpts = {}): express.Express {
  const app = express();
  app.use(express.json());
  app.set("trust proxy", true);

  // Stub session — admin-/portal-rutene ser etter `customerId` / `isAdmin`.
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

// ---------------------------------------------------------------------------
// HTTP-helper.
// ---------------------------------------------------------------------------

interface JsonResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: unknown;
  rawBody: string;
}

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.20.${Math.floor(ipCounter / 256) % 256}.${ipCounter % 256}`;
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
      const headers: Record<string, string> = {
        "X-Forwarded-For": nextIp(),
      };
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
// Seed-helpere.
// ---------------------------------------------------------------------------

interface SeedResult {
  customerId: string;
  orderId: string;
  orderItemIds: string[];
  productIds: string[];
}

interface SeedOpts {
  /** Sett false for å lage et produkt UTEN weightGrams (test for fallback). */
  withProductWeight?: boolean;
}

async function seedOrder(opts: SeedOpts = {}): Promise<SeedResult> {
  const phone = nextPhone();
  const email = nextEmail("ship-int");

  const [cust] = await db.insert(customers).values({
    phone,
    email,
    firstName: "Ola",
    lastName: "Returkunde",
  }).returning();

  // To produkter: ett med kjent vekt (300g), ett valgfritt uten vekt.
  const [productWithWeight] = await db.insert(products).values({
    name: "Frakttest Produkt A",
    slug: nextSlug("ship-prod-a"),
    status: "active",
    weightGrams: 300,
  }).returning();

  const productIds: string[] = [productWithWeight.id];
  let productNoWeightId: string | null = null;
  if (opts.withProductWeight === false) {
    const [productNoWeight] = await db.insert(products).values({
      name: "Frakttest Produkt B (uten vekt)",
      slug: nextSlug("ship-prod-b"),
      status: "active",
      weightGrams: null,
    }).returning();
    productNoWeightId = productNoWeight.id;
    productIds.push(productNoWeight.id);
  }

  const [order] = await db.insert(orders).values({
    customerId: cust.id,
    firstName: "Ola",
    lastName: "Returkunde",
    email,
    phone,
    address: "Testveien 12",
    zipCode: "0150",
    city: "Oslo",
    orderValue: 49900,
    status: "processing",
  }).returning();

  const itemRows = await db.insert(orderItems).values([
    {
      orderId: order.id,
      productId: productWithWeight.id,
      productName: productWithWeight.name,
      productSlug: productWithWeight.slug,
      quantity: 2,
      unitPrice: 19900,
    },
    ...(productNoWeightId
      ? [{
          orderId: order.id,
          productId: productNoWeightId,
          productName: "Frakttest Produkt B (uten vekt)",
          productSlug: null as string | null,
          quantity: 1,
          unitPrice: 10100,
        }]
      : []),
  ]).returning();

  return {
    customerId: cust.id,
    orderId: order.id,
    orderItemIds: itemRows.map((r) => r.id),
    productIds,
  };
}

// ---------------------------------------------------------------------------
// Tester.
// ---------------------------------------------------------------------------

describe("Task #617 — fraktlapp-flyten ende-til-ende mot ekte ordre", { skip: SKIP }, () => {
  // Spor opprettede rader for opprydding etter HVER test.
  const createdOrderIds: string[] = [];
  const createdCustomerIds: string[] = [];
  const createdProductIds: string[] = [];

  function trackSeed(s: SeedResult): void {
    createdOrderIds.push(s.orderId);
    createdCustomerIds.push(s.customerId);
    createdProductIds.push(...s.productIds);
  }

  beforeEach(() => {
    // Sørg for at adapterne fortsatt er i stub-modus (env kan ha endret seg
    // mellom test-filer i samme prosess).
    delete process.env.POSTNORD_API_KEY;
    delete process.env.BRING_API_KEY;
    delete process.env.BRING_API_UID;
    // Bruk en lavere fallback-vekt enn default 500 så test (d) kan bekrefte
    // at fallback-stien faktisk slo inn (skiller den fra ren produkt-vekt).
    process.env.SHIPPING_DEFAULT_WEIGHT_GRAMS = "777";
  });

  afterEach(async () => {
    // FK-rekkefølge: dependent → parent. order_items har ON DELETE CASCADE
    // på orderId, så de fjernes automatisk når orders-raden slettes.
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
    delete process.env.SHIPPING_DEFAULT_WEIGHT_GRAMS;
  });

  // -------------------------------------------------------------------------
  // 1) Retur-bestilling — tracking lagres på withdrawal-raden.
  // -------------------------------------------------------------------------
  it("POST /api/customer-portal/returns lagrer tracking + shippingLabelUrl + carrierState på withdrawal-raden", async () => {
    const seed = await seedOrder();
    trackSeed(seed);

    const app = makeApp({ customerId: seed.customerId });
    const res = await request(app, "POST", "/api/customer-portal/returns", {
      orderId: seed.orderId,
      lineSelections: [
        { orderItemId: seed.orderItemIds[0], quantity: 1 },
      ],
      reason: "Ombestemte meg",
    });
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);

    const body = res.body as {
      id: string;
      trackingNumber: string | null;
      trackingUrl: string | null;
      proposedRefundAmount: number;
      labelError: string | null;
    };
    assert.ok(body.id, "Forventet id i returnerings-respons");
    assert.equal(body.labelError, null, "Stub-modus skulle ikke gitt labelError");
    assert.ok(body.trackingNumber && body.trackingNumber.length > 0, "Stub-tracking skulle vært satt");
    // Stub for retur via PostNord (default carrier) → "POST"-prefiks.
    assert.match(body.trackingNumber!, /^POST/);
    assert.equal(body.proposedRefundAmount, 19900, "1 stk × 19900 = 19900 i øre");

    // Verifiser at raden faktisk fikk feltene satt i DB-en.
    const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, body.id));
    assert.ok(row, "Forventet å finne withdrawal-raden");
    assert.equal(row.orderId, seed.orderId);
    assert.equal(row.customerId, seed.customerId);
    assert.equal(row.trackingNumber, body.trackingNumber);
    assert.ok(row.shippingLabelUrl && row.shippingLabelUrl.startsWith("data:application/pdf"),
      "shippingLabelUrl skulle vært stub-PDF data-URL");
    assert.equal(row.carrierState, "label_issued_stub",
      "Stub-mode skal markeres med 'label_issued_stub' i carrier_state");
    assert.equal(row.carrier, "postnord");
    assert.equal(row.status, "pending");
    assert.equal(row.proposedRefundAmount, 19900);
    assert.ok(row.shippingLabelId && row.shippingLabelId.length > 0);
    assert.ok(row.carrierUpdatedAt instanceof Date);
  });

  // -------------------------------------------------------------------------
  // 2) Utgående lapp + idempotens.
  // -------------------------------------------------------------------------
  it("POST /api/admin/orders/:id/shipping-label oppretter shipments-rad og er idempotent", async () => {
    const seed = await seedOrder();
    trackSeed(seed);

    const app = makeApp({ isAdmin: true });
    const res1 = await request(app, "POST", `/api/admin/orders/${seed.orderId}/shipping-label`, {});
    assert.equal(res1.status, 200, `Forventet 200, fikk ${res1.status}: ${res1.rawBody}`);

    const body1 = res1.body as {
      shipment: { id: string; trackingNumber: string; carrier: string; weightGrams: number; orderId: string; labelUrl: string | null };
      trackingUrl: string;
      labelUrl: string;
      isStub: boolean;
      created: boolean;
      parcel: { weightGrams: number; itemsAggregated: number; itemsMissingWeight: number };
    };
    assert.equal(body1.created, true, "Første kall skulle markeres created=true");
    assert.equal(body1.isStub, true, "Uten carrier-secrets forventer vi stub-modus");
    assert.match(body1.shipment.trackingNumber, /^POST/);
    assert.equal(body1.shipment.orderId, seed.orderId);
    assert.equal(body1.shipment.carrier, "postnord");
    // Vi bestilte 2 stk × 300g = 600g. Ingen fallback-bidrag.
    assert.equal(body1.parcel.itemsMissingWeight, 0);
    assert.equal(body1.parcel.itemsAggregated, 2);
    assert.equal(body1.parcel.weightGrams, 600);
    assert.equal(body1.shipment.weightGrams, 600);
    assert.ok(body1.shipment.labelUrl && body1.shipment.labelUrl.startsWith("data:application/pdf"));
    assert.ok(body1.trackingUrl.includes(body1.shipment.trackingNumber));

    // Andre kall — idempotent. Samme tracking, samme shipments.id, created=false.
    const res2 = await request(app, "POST", `/api/admin/orders/${seed.orderId}/shipping-label`, {});
    assert.equal(res2.status, 200, `Forventet 200, fikk ${res2.status}: ${res2.rawBody}`);
    const body2 = res2.body as {
      shipment: { id: string; trackingNumber: string };
      created?: boolean;
      isStub?: boolean;
    };
    assert.equal(body2.created, false, "Andre kall skulle markeres created=false");
    assert.equal(body2.shipment.id, body1.shipment.id, "Samme shipments-rad skal returneres");
    assert.equal(body2.shipment.trackingNumber, body1.shipment.trackingNumber);

    // Bekreft at det faktisk bare finnes ÉN shipments-rad for ordren.
    const rows = await db.select().from(shipments).where(eq(shipments.orderId, seed.orderId));
    assert.equal(rows.length, 1, "Forventet eksakt én shipments-rad etter to idempotente kall");
    const ship = rows[0]!;
    assert.equal(ship.trackingNumber, body1.shipment.trackingNumber);
    assert.equal(ship.carrier, "postnord");
    assert.equal(ship.status, "shipped");
    assert.equal(ship.weightGrams, 600);
    assert.ok(ship.labelUrl && ship.labelUrl.startsWith("data:application/pdf"));
    assert.ok(ship.providerRef && ship.providerRef.startsWith("stub-postnord"),
      "providerRef skal være stub-id fra PostNord-adapteren");
  });

  // -------------------------------------------------------------------------
  // 3) Retry-endepunkt etter `label_failed`.
  // -------------------------------------------------------------------------
  it("POST /api/admin/withdrawals/:id/retry-label utsteder ny lapp etter label_failed", async () => {
    const seed = await seedOrder();
    trackSeed(seed);

    // Pre-eksisterende withdrawal i `label_failed` — det er staten retry
    // er designet for å håndtere (initial label-bestilling feilet).
    const [pending] = await db.insert(withdrawalRequests).values({
      orderId: seed.orderId,
      customerId: seed.customerId,
      status: "pending",
      reason: "Label-feil retry-test",
      lineSelections: [{ orderItemId: seed.orderItemIds[0], quantity: 1 }],
      proposedRefundAmount: 19900,
      carrier: "postnord",
      carrierState: "label_failed",
      carrierUpdatedAt: new Date(),
    }).returning();
    assert.ok(pending && pending.id);
    assert.equal(pending.trackingNumber, null);

    const app = makeApp({ isAdmin: true });
    const res = await request(app, "POST", `/api/admin/withdrawals/${pending.id}/retry-label`, {});
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);

    const body = res.body as {
      withdrawal: {
        id: string; trackingNumber: string | null; shippingLabelUrl: string | null;
        carrierState: string | null; carrier: string | null;
      };
      retried: boolean;
      isStub: boolean;
    };
    assert.equal(body.retried, true, "Forventet retried=true når carrier_state var label_failed");
    assert.equal(body.isStub, true, "Stub-modus uten carrier-secrets");
    assert.ok(body.withdrawal.trackingNumber && body.withdrawal.trackingNumber.length > 0,
      "Etter retry skal tracking være satt");
    assert.match(body.withdrawal.trackingNumber!, /^POST/);
    assert.ok(body.withdrawal.shippingLabelUrl && body.withdrawal.shippingLabelUrl.startsWith("data:application/pdf"));
    assert.equal(body.withdrawal.carrierState, "label_issued_stub");
    assert.equal(body.withdrawal.carrier, "postnord");

    // Bekreft at DB-raden ble persistert med samme verdier.
    const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, pending.id));
    assert.ok(row);
    assert.equal(row.trackingNumber, body.withdrawal.trackingNumber);
    assert.equal(row.shippingLabelUrl, body.withdrawal.shippingLabelUrl);
    assert.equal(row.carrierState, "label_issued_stub");

    // Idempotens på retry: andre kall skal IKKE gjøre noe ekstra siden
    // tracking allerede er satt og carrier_state ikke lenger er
    // 'label_failed'.
    const res2 = await request(app, "POST", `/api/admin/withdrawals/${pending.id}/retry-label`, {});
    assert.equal(res2.status, 200, `Forventet 200, fikk ${res2.status}: ${res2.rawBody}`);
    const body2 = res2.body as { retried: boolean; reason?: string };
    assert.equal(body2.retried, false, "Andre retry skal være no-op");
    assert.equal(body2.reason, "already_issued");
  });

  // -------------------------------------------------------------------------
  // 4) Vekt-fallback når produktet mangler weightGrams.
  // -------------------------------------------------------------------------
  it("Bygger fraktlapp med fallback-vekt når et produkt mangler weightGrams", async () => {
    // Seeder med ett produkt med vekt (300g × 2 = 600g) og ett uten vekt
    // (qty 1 × fallback). Forventet total = 600 + 777 = 1377g. Det er
    // fallback-stien som testes — ren produkt-vekt ville gitt 600g.
    const seed = await seedOrder({ withProductWeight: false });
    trackSeed(seed);

    const app = makeApp({ isAdmin: true });
    const res = await request(app, "POST", `/api/admin/orders/${seed.orderId}/shipping-label`, {});
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);

    const body = res.body as {
      shipment: { weightGrams: number; trackingNumber: string };
      parcel: { weightGrams: number; itemsAggregated: number; itemsMissingWeight: number };
      isStub: boolean;
    };
    // Fallback skal ha bidratt — itemsMissingWeight teller stk uten vekt.
    assert.equal(body.parcel.itemsMissingWeight, 1, "Ett varelinje-stk skulle mangle vekt");
    assert.equal(body.parcel.itemsAggregated, 2, "Vektede linje-stk: 2 fra produkt A");
    // 2 × 300g (produkt A) + 1 × 777g (fallback) = 1377g
    assert.equal(body.parcel.weightGrams, 1377,
      `Forventet 1377g (600 produktvekt + 777 fallback), fikk ${body.parcel.weightGrams}`);
    assert.equal(body.shipment.weightGrams, 1377);

    // Verifiser at shipments-raden faktisk fikk lagret riktig vekt.
    const [row] = await db.select().from(shipments).where(eq(shipments.orderId, seed.orderId));
    assert.ok(row);
    assert.equal(row.weightGrams, 1377);
    assert.equal(row.trackingNumber, body.shipment.trackingNumber);
  });
});
