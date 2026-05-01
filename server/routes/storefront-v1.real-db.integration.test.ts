// Task #567 — Ende-til-ende-test for storefront-kontrakt v1 mot ekte
// Postgres.
//
// `storefront-v1.integration.test.ts` stubber `db.insert` og enkelte
// `storage.*`-metoder slik at suiten kan kjøre uten DB. Det gir oss
// god kontrakt- og translation-coverage, men ingen bekreftelse på at
// SQL-stien faktisk fungerer — en kolonne-rename på `orders` eller
// `consent_log` ville sluppet rett gjennom.
//
// Denne testen booter samme prod-stack (`registerOrderRoutes`,
// `registerReviewRoutes`, `registerStorefrontV1Routes`) som
// `server/routes.ts`, men lar dem skrive direkte til den faktiske
// databasen i `DATABASE_URL`. Suiten skipper rent hvis ingen DB er
// satt — samme mønster som `server/routes/fronts.integration.test.ts`.
//
// Dekker tre rad-skapende stier:
//   1. POST /api/storefront/v1/checkout/submit  →  rad i `orders`
//      (forwardes til den ekte /api/order/create-handleren).
//   2. POST /api/storefront/v1/consent          →  rad i `consent_log`
//      (skriver direkte i v1-handleren).
//   3. POST /api/storefront/v1/reviews          →  rad i `product_reviews`
//      (forwardes til den ekte /api/reviews-handleren).
//
// Hver test rydder opp etter seg slik at suiten kan kjøre repeatedly.
// Vi bruker unike telefon-/e-post-/IP-verdier per kjøring (timestamp +
// counter) for å unngå at de in-memory-rate-limiterne i `orders.ts`
// (recentOrders + fraudBlocked) rammer påfølgende tester.

import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import {
  orders,
  orderItems,
  consentLog,
  productReviews,
  customers,
  customerAddresses,
} from "@shared/schema";
import { registerStorefrontV1Routes } from "./storefront-v1";
import { registerOrderRoutes } from "./orders";
import { registerReviewRoutes } from "./reviews";
import {
  STOREFRONT_API_BASE,
  checkoutSubmitResponse,
} from "@shared/contracts/storefront-v1";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// ---------------------------------------------------------------------------
// Test-konstanter
// ---------------------------------------------------------------------------
//
// Vi bruker en fake front-id i `req.front` slik at /reviews-feature-gaten
// (som krever en resolved front) slipper gjennom. `isFrontFeatureEnabled`
// faller tilbake til catalog-default når frontId ikke har en rad i
// `front_feature_flags` — `reviews` defaulter til `true`. /consent skriver
// `frontId` direkte til `consent_log`-raden uten FK, så en ikke-eksisterende
// id er trygt.
const TEST_FRONT_ID = "front-real-db-test-0001";
const TEST_FRONT_SLUG = "real-db-test";

// Hver kjøring får et unikt suffiks slik at rate-limit-mappene i
// `orders.ts` ikke ser to ordrer fra "samme" telefon/IP.
const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
let seq = 0;
function nextSeq(): number { return ++seq; }
function nextPhone(): string {
  // 8 sifre, strengt — orders.ts validerer mot ^\d{8}$.
  return String(99_000_000 + (nextSeq() % 999_999)).padStart(8, "0").slice(0, 8);
}
function nextEmail(prefix: string): string {
  return `${prefix}-${RUN_ID}-${nextSeq()}@example.test`;
}
let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.10.${Math.floor(ipCounter / 256) % 256}.${ipCounter % 256}`;
}

// ---------------------------------------------------------------------------
// App-fabrikk: minimal Express-pipeline med ekte prod-ruter.
// ---------------------------------------------------------------------------

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());

  // `trust proxy` så `X-Forwarded-For` blir lest som klient-IP — kritisk
  // for at /api/order/create skal kunne skille ulike test-requests i
  // den interne `recentOrders`-mappen sin.
  app.set("trust proxy", true);

  // Stub session — admin-deler av prod-stacken leser session.isAdmin osv.
  // Vi setter ingen interessant state, men passer på at .save/.regenerate
  // er definert (noen handlers kaller dem).
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const r = req as Request & {
      session?: Record<string, unknown> & {
        regenerate?: (cb: (err?: unknown) => void) => void;
        save?: (cb: (err?: unknown) => void) => void;
      };
      sessionID?: string;
    };
    r.session = Object.assign({} as Record<string, unknown>, {
      regenerate(cb: (err?: unknown) => void) { cb(); },
      save(cb: (err?: unknown) => void) { cb(); },
    });
    r.sessionID = `sess-${nextSeq()}`;
    next();
  });

  // Stub front-resolver — etterligner det `frontMiddleware` setter, slik
  // at /reviews-gaten ser en resolved front og /consent får en frontId.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { front?: unknown }).front = {
      front: {
        id: TEST_FRONT_ID,
        slug: TEST_FRONT_SLUG,
        name: "Real-DB Test",
        isDefault: false,
        isActive: true,
      },
    };
    next();
  });

  registerOrderRoutes(app);
  registerReviewRoutes(app);
  registerStorefrontV1Routes(app);
  return app;
}

// ---------------------------------------------------------------------------
// HTTP-helper — starter app på random port, sender én request, lukker.
// ---------------------------------------------------------------------------

interface JsonResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: unknown;
  rawBody: string;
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
// Tester
// ---------------------------------------------------------------------------

describe("Task #567 — storefront-v1 mot ekte Postgres", { skip: SKIP }, () => {
  // Spore hva vi har skrevet for opprydding etter hver test.
  const createdOrderIds: string[] = [];
  const createdConsentIds: string[] = [];
  const createdReviewIds: string[] = [];
  const createdCustomerIds: string[] = [];

  before(() => {
    // Sørg for at v1-handlerne kjører i "dev"-modus så kontrakt-validering
    // logges (men i praksis trenger vi bare at safeParse kjøres).
    if (!process.env.NODE_ENV) process.env.NODE_ENV = "test";
  });

  after(async () => {
    // Best-effort: frigjør tilkoblingen så Node-prosessen kan avslutte
    // i utviklingsmiljøet. `--test-force-exit` håndterer alt resterende.
  });

  afterEach(async () => {
    // Slett i FK-rekkefølge: order_items → orders, customer_addresses →
    // customers, og uavhengige consent_log/product_reviews-rader.
    if (createdReviewIds.length > 0) {
      try { await db.delete(productReviews).where(inArray(productReviews.id, createdReviewIds)); } catch { /* ignore */ }
      createdReviewIds.length = 0;
    }
    if (createdConsentIds.length > 0) {
      try { await db.delete(consentLog).where(inArray(consentLog.id, createdConsentIds)); } catch { /* ignore */ }
      createdConsentIds.length = 0;
    }
    if (createdOrderIds.length > 0) {
      try { await db.delete(orderItems).where(inArray(orderItems.orderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(orders).where(inArray(orders.id, createdOrderIds)); } catch { /* ignore */ }
      createdOrderIds.length = 0;
    }
    if (createdCustomerIds.length > 0) {
      try { await db.delete(customerAddresses).where(inArray(customerAddresses.customerId, createdCustomerIds)); } catch { /* ignore */ }
      try { await db.delete(customers).where(inArray(customers.id, createdCustomerIds)); } catch { /* ignore */ }
      createdCustomerIds.length = 0;
    }
  });

  // -------------------------------------------------------------------------
  // 1) POST /checkout/submit → rad i `orders`.
  // -------------------------------------------------------------------------
  it("POST /checkout/submit oppretter en ekte rad i orders", async () => {
    const app = makeApp();
    const phone = nextPhone();
    const email = nextEmail("checkout");
    const v1Body = {
      lines: [{ productId: "11111111-1111-1111-1111-111111111111", qty: 1, unitPriceMinor: 22800 }],
      customer: {
        firstName: "Ola",
        lastName: "DBTest",
        address: "Testveien 1",
        zipCode: "0150",
        city: "Oslo",
        email,
        phone,
      },
    };
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/checkout/submit`, v1Body);
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);

    const v1Res = res.body as Record<string, unknown>;
    const parsed = checkoutSubmitResponse.safeParse(v1Res);
    assert.ok(parsed.success, parsed.success ? "" : `Respons brøt kontrakt: ${JSON.stringify(parsed.error.issues)}`);

    const orderId = String(v1Res.orderId);
    assert.ok(orderId && orderId.length > 0, "v1 skulle returnert en orderId");
    createdOrderIds.push(orderId);

    // SELECT for å bekrefte at raden faktisk ble skrevet — det er det som
    // gjør at en kolonne-rename på `orders` ikke slipper igjennom.
    const [row] = await db.select().from(orders).where(eq(orders.id, orderId));
    assert.ok(row, "Forventet å finne ordren i orders-tabellen");
    assert.equal(row.email, email);
    assert.equal(row.phone, phone);
    assert.equal(row.firstName, "Ola");
    assert.equal(row.lastName, "DBTest");
    assert.equal(row.zipCode, "0150");
    assert.equal(row.city, "Oslo");
    // /api/order/create setter orderValue fra ORDER_TOTAL_KR (default 228 kr)
    // — vi sjekker bare at den er > 0 for å være tolerant for env-overrides.
    assert.ok((row.orderValue ?? 0) > 0, "orderValue skulle vært satt");

    // Spor opp customer'en /api/order/create upserterer slik at
    // afterEach kan rydde den.
    if (row.customerId) createdCustomerIds.push(row.customerId);

    // V1-handleren leste tilbake ordren via storage.getOrderById og
    // fylte ut totalMinor. Bekreft at det matcher det vi nettopp leste.
    assert.equal(v1Res.totalMinor, Math.round(Number(row.orderValue ?? 0) * 100));
    assert.equal(v1Res.currency, "NOK");
  });

  // -------------------------------------------------------------------------
  // 2) POST /consent → rad i `consent_log`.
  // -------------------------------------------------------------------------
  it("POST /consent oppretter en ekte rad i consent_log med riktig form", async () => {
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/consent`, {
      kind: "marketing",
      granted: true,
    });
    assert.equal(res.status, 201, `Forventet 201, fikk ${res.status}: ${res.rawBody}`);

    const body = res.body as { id: string; kind: string; granted: boolean };
    assert.equal(body.kind, "marketing");
    assert.equal(body.granted, true);
    assert.ok(body.id, "consent-respons skulle inneholdt en id");
    createdConsentIds.push(body.id);

    const [row] = await db.select().from(consentLog).where(eq(consentLog.id, body.id));
    assert.ok(row, "Forventet å finne raden i consent_log");
    assert.equal(row.frontId, TEST_FRONT_ID);
    assert.equal(row.source, "api");
    assert.deepEqual(row.purposes, { marketing: true });
    // visitorHash settes alltid (enten fra session.visitorId eller en
    // sha256-hash av sessionID + UA). Vi sjekker bare at den ikke er tom.
    assert.ok(typeof row.visitorHash === "string" && row.visitorHash.length > 0);
  });

  // -------------------------------------------------------------------------
  // 3) POST /reviews → rad i `product_reviews`.
  // -------------------------------------------------------------------------
  it("POST /reviews oppretter en ekte rad i product_reviews via legacy-handleren", async () => {
    const app = makeApp();
    const email = nextEmail("review");
    const v1Body = {
      // Vi sender ingen productId — legacy /api/reviews godtar reviewen
      // uavhengig (productId kobles via order/token-flyt).
      customerName: "Anna Anmelder",
      customerEmail: email,
      rating: 5,
      title: "Helt topp",
      body: "Beste produkt jeg har prøvd!",
    };
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/reviews`, v1Body);
    assert.equal(res.status, 201, `Forventet 201, fikk ${res.status}: ${res.rawBody}`);

    const created = res.body as { id?: string; customerEmail?: string };
    assert.ok(created.id, "Review-respons skulle inneholdt id");
    createdReviewIds.push(created.id!);

    const [row] = await db.select().from(productReviews).where(eq(productReviews.id, created.id!));
    assert.ok(row, "Forventet å finne raden i product_reviews");
    assert.equal(row.customerEmail, email);
    assert.equal(row.customerName, "Anna Anmelder");
    assert.equal(row.rating, 5);
    assert.equal(row.title, "Helt topp");
    assert.equal(row.content, "Beste produkt jeg har prøvd!");
  });
});
