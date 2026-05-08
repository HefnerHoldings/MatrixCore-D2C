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
import { and, eq, inArray } from "drizzle-orm";

import { db } from "../db";
import {
  orders,
  orderItems,
  consentLog,
  productReviews,
  customers,
  customerAddresses,
  quizRecommendationOffers,
  quizAnswers,
  quizStarts,
  discountCodes,
  frontConversionConfig,
  frontFeatureFlags,
  frontFeatureFlagEvents,
  products as productsTable,
  productInventory,
  productImages,
} from "@shared/schema";
import { registerStorefrontV1Routes } from "./storefront-v1";
import { registerOrderRoutes } from "./orders";
import { registerReviewRoutes } from "./reviews";
import { registerQuizFunnelReportRoutes } from "./quiz-funnel-report";
import {
  STOREFRONT_API_BASE,
  checkoutSubmitResponse,
  product as productSchema,
} from "@shared/contracts/storefront-v1";
import {
  setFrontFeature,
  invalidateFrontFeatureCache,
} from "../services/front-features";
import { ensureConversionConfigTable } from "../services/conversion-config-ensure";
import { ensureQuizRecommendationOffersTable } from "../services/quiz-recommendation-offers-ensure";
import { ensureQuizStartsTable } from "../services/quiz-starts-ensure";
import { ensureQuizAnswersTable } from "../services/quiz-answers-ensure";
import {
  issueQuizOffer,
  processQuizOfferReminders,
  _resetResendCacheForTests,
} from "../services/quiz-funnel";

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

// ---------------------------------------------------------------------------
// Task #1128 — POST /orders/:id/add-line ende-til-ende mot ekte Postgres.
// ---------------------------------------------------------------------------
//
// Dekker samme-ordre-add-flyten som ble lagt til i Task #767:
//   1. Happy path: en ny order_items-rad skrives, orders.order_value
//      re-aggregeres, og responsen er en gyldig OrderConfirmationResponse
//      med den nye linja inkludert og oppdatert totalMinor.
//   2. order_locked: ordren ligger i en status som ikke er kunde-
//      redigerbar (cancelled/shipped) → 409 + error="order_locked", og
//      ingen nye order_items-rader skrives.
//   3. product_not_found: productId finnes ikke i katalogen → 404 +
//      error="product_not_found", og ingen nye order_items-rader skrives.

describe("Task #1128 — POST /orders/:id/add-line mot ekte Postgres", { skip: SKIP }, () => {
  const orderIdsToClean: string[] = [];
  const productIdsToClean: string[] = [];
  const inventoryIdsToClean: string[] = [];

  // Seed product+inventory før tester slik at add-line har noe å snappe.
  let seededProductId: string | null = null;
  const seededProductSlug = `addline-test-${RUN_ID}`;
  const seededSku = `ADDLINE-${RUN_ID}`;
  const SEED_PRICE_ORE = 19900; // 199 kr

  before(async () => {
    const [p] = await db.insert(productsTable).values({
      name: "Add-line E2E-produkt",
      slug: seededProductSlug,
      status: "active",
    }).returning({ id: productsTable.id });
    seededProductId = p!.id;
    productIdsToClean.push(p!.id);
    const [inv] = await db.insert(productInventory).values({
      sku: seededSku,
      productId: p!.id,
      productName: "Add-line E2E-produkt",
      stockQuantity: 100,
      priceOre: SEED_PRICE_ORE,
    }).returning({ id: productInventory.id });
    inventoryIdsToClean.push(inv!.id);
  });

  after(async () => {
    if (inventoryIdsToClean.length > 0) {
      try { await db.delete(productInventory).where(inArray(productInventory.id, inventoryIdsToClean)); } catch { /* */ }
    }
    if (productIdsToClean.length > 0) {
      try { await db.delete(productsTable).where(inArray(productsTable.id, productIdsToClean)); } catch { /* */ }
    }
  });

  afterEach(async () => {
    if (orderIdsToClean.length > 0) {
      try { await db.delete(orderItems).where(inArray(orderItems.orderId, orderIdsToClean)); } catch { /* */ }
      try { await db.delete(orders).where(inArray(orders.id, orderIdsToClean)); } catch { /* */ }
      orderIdsToClean.length = 0;
    }
  });

  // Lag en ordre direkte via INSERT — vi trenger ikke gå gjennom hele
  // checkout-stien for disse testene, og det holder rate-limit-en i
  // /api/order/create unna.
  async function seedOrder(opts: { status: string; orderValue: number }): Promise<string> {
    const [row] = await db.insert(orders).values({
      firstName: "AddLine",
      lastName: "Tester",
      email: nextEmail("addline"),
      phone: nextPhone(),
      address: "Testveien 1",
      zipCode: "0150",
      city: "Oslo",
      orderValue: opts.orderValue,
      status: opts.status,
    }).returning({ id: orders.id });
    orderIdsToClean.push(row!.id);
    // Seed én eksisterende linje slik at re-aggregering har noe å bygge på.
    await db.insert(orderItems).values({
      orderId: row!.id,
      productId: null,
      productName: "Original linje",
      productSlug: null,
      sku: null,
      quantity: 1,
      unitPrice: opts.orderValue,
    });
    return row!.id;
  }

  it("happy path: skriver order_items-rad, refresher orderValue og returnerer oppdatert payload", async () => {
    assert.ok(seededProductId, "Produkt skulle vært seedet i before()");
    const app = makeApp();
    const orderId = await seedOrder({ status: "pending", orderValue: 228 });

    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/orders/${orderId}/add-line`, {
      productId: seededProductId,
      qty: 2,
    });
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);

    const body = res.body as {
      orderId: string;
      totalMinor: number;
      currency: string;
      lines: Array<{ name: string; qty: number; unitPriceMinor: number }>;
      canAddLines: boolean;
    };
    assert.equal(body.orderId, orderId);
    assert.equal(body.currency, "NOK");
    assert.equal(body.canAddLines, true, "pending-ordre skal fortsatt kunne motta linjer");

    // Den nye linja skal være med i payloaden, med snapshot-pris og navn.
    const newLine = body.lines.find((l) => l.name === "Add-line E2E-produkt");
    assert.ok(newLine, "den nye linja skulle vært inkludert i payloaden");
    assert.equal(newLine!.qty, 2);
    // Server snapshotter pris i hele kroner og rapporterer i øre. 19900 øre
    // = 199 kr → 19900 øre tilbake (19900 / 100 → 199 → *100 → 19900).
    assert.equal(newLine!.unitPriceMinor, 19900);

    // Re-aggregert total = original (228 kr) + 2 × 199 kr = 626 kr.
    const expectedTotalKr = 228 + 2 * 199;
    assert.equal(body.totalMinor, expectedTotalKr * 100);

    // Bekreft DB-skriving direkte: én ny order_items-rad + oppdatert
    // orders.order_value.
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
    assert.equal(items.length, 2, "skulle nå ha original linje + den nye");
    const persisted = items.find((it) => it.productId === seededProductId);
    assert.ok(persisted, "den nye linja skulle vært skrevet med riktig productId");
    assert.equal(persisted!.quantity, 2);
    assert.equal(persisted!.unitPrice, 199);
    assert.equal(persisted!.sku, seededSku);

    const [orderRow] = await db.select().from(orders).where(eq(orders.id, orderId));
    assert.equal(orderRow.orderValue, expectedTotalKr, "orders.order_value skulle vært re-aggregert");
  });

  it("returnerer 409 order_locked når ordren er kansellert/sendt og skriver ingen ny linje", async () => {
    assert.ok(seededProductId);
    const app = makeApp();

    for (const lockedStatus of ["cancelled", "shipped"]) {
      const orderId = await seedOrder({ status: lockedStatus, orderValue: 228 });
      const res = await request(app, "POST", `${STOREFRONT_API_BASE}/orders/${orderId}/add-line`, {
        productId: seededProductId,
        qty: 1,
      });
      assert.equal(res.status, 409, `status=${lockedStatus}: forventet 409, fikk ${res.status}: ${res.rawBody}`);
      const body = res.body as { error: string };
      assert.equal(body.error, "order_locked");

      // Ingen nye linjer skal være skrevet — bare original-linja fra seedOrder.
      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      assert.equal(items.length, 1, `status=${lockedStatus}: ingen ny linje skulle vært skrevet`);
      const [orderRow] = await db.select().from(orders).where(eq(orders.id, orderId));
      assert.equal(orderRow.orderValue, 228, `status=${lockedStatus}: orderValue skulle stått urørt`);
    }
  });

  it("returnerer 404 product_not_found når productId ikke finnes i katalogen", async () => {
    const app = makeApp();
    const orderId = await seedOrder({ status: "pending", orderValue: 228 });

    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/orders/${orderId}/add-line`, {
      productId: "00000000-0000-0000-0000-000000000000",
      qty: 1,
    });
    assert.equal(res.status, 404, `Forventet 404, fikk ${res.status}: ${res.rawBody}`);
    const body = res.body as { error: string };
    assert.equal(body.error, "product_not_found");

    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
    assert.equal(items.length, 1, "ingen ny linje skulle vært skrevet for ukjent produkt");
    const [orderRow] = await db.select().from(orders).where(eq(orders.id, orderId));
    assert.equal(orderRow.orderValue, 228, "orderValue skulle stått urørt");
  });
});

// ---------------------------------------------------------------------------
// Task #840 — Quiz-konverterings-trakt ende-til-ende.
// ---------------------------------------------------------------------------
//
// Trakten består av flere ledd:
//   POST /quiz/answers  →  rad i `discount_codes`
//                       →  rad i `quiz_recommendation_offers`
//   POST /api/order/create m/koden  →  offer.redeemed_order_id settes
//   processQuizOfferReminders()     →  offer.reminder_sent_at settes
//   GET  /api/admin/quiz-funnel     →  riktige aggregater
//
// Vi bygger samme prod-stack som over (registerStorefrontV1Routes +
// registerOrderRoutes + registerQuizFunnelReportRoutes), skrur på
// `quiz`- og `quiz_conversion_funnel`-features for en isolert test-front,
// publiserer en quiz-konfig med en regel som har `discount`, og verifiserer
// hele kjeden mot ekte rader.

const FUNNEL_FRONT_ID = "front-quiz-funnel-e2e-0001";
const FUNNEL_FRONT_SLUG = "quiz-funnel-e2e";
const FUNNEL_QUIZ_SLUG = "skintype-e2e";
const FUNNEL_PRODUCT_SLUG = "royal-tan-quiz-e2e";

function makeFunnelApp(opts: { admin?: boolean } = {}): express.Express {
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
    const session: Record<string, unknown> = {
      regenerate(cb: (err?: unknown) => void) { cb(); },
      save(cb: (err?: unknown) => void) { cb(); },
    };
    if (opts.admin) {
      // Superadmin uten frontId → /api/admin/quiz-funnel slipper igjennom
      // resolveScopedFrontId og leser ?frontId=... fra query.
      session.isAdmin = true;
      session.role = "superadmin";
      session.frontId = null;
    }
    r.session = session as typeof r.session;
    r.sessionID = `sess-funnel-${nextSeq()}`;
    next();
  });

  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { front?: unknown }).front = {
      front: {
        id: FUNNEL_FRONT_ID,
        slug: FUNNEL_FRONT_SLUG,
        name: "Quiz Funnel E2E",
        isDefault: false,
        isActive: true,
      },
    };
    next();
  });

  registerOrderRoutes(app);
  registerStorefrontV1Routes(app);
  registerQuizFunnelReportRoutes(app);
  return app;
}

describe("Task #840 — Quiz-konverterings-trakt ende-til-ende", { skip: SKIP }, () => {
  const offerIds: string[] = [];
  const codeIds: string[] = [];
  const orderIdsToClean: string[] = [];
  const customerIdsToClean: string[] = [];
  const answerIdsToClean: string[] = [];
  const startIdsToClean: string[] = [];
  let prevReplitConnectorsHostname: string | undefined;

  // Delt state mellom de fire underrtestene (de er bevisst ordnet slik
  // at hvert ledd bygger på det forrige — slik dekker vi hele kjeden).
  let issuedCode: string | null = null;
  let issuedOfferId: string | null = null;

  before(async () => {
    // Resend må være "ikke konfigurert" så e-post-sti ender i
    // status="skipped"/error="resend_not_configured" og ikke prøver å
    // ringe en ekte SMTP-tjeneste under testen.
    _resetResendCacheForTests();
    prevReplitConnectorsHostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
    delete process.env.REPLIT_CONNECTORS_HOSTNAME;

    await ensureConversionConfigTable();
    await ensureQuizRecommendationOffersTable();
    await ensureQuizStartsTable();
    await ensureQuizAnswersTable();

    // Skru på `quiz` (gate på POST /quiz/answers) + `quiz_conversion_funnel`
    // (gate i issueQuizOffer-grenen). Cache invalidate for å være sikker.
    invalidateFrontFeatureCache(FUNNEL_FRONT_ID);
    await setFrontFeature(FUNNEL_FRONT_ID, "quiz", true, null);
    await setFrontFeature(FUNNEL_FRONT_ID, "quiz_conversion_funnel", true, null);
    invalidateFrontFeatureCache(FUNNEL_FRONT_ID);

    // Publiser quiz-konfig med en regel som matcher svaret vi sender og
    // har `discount` satt. `scope: "all"` gjør at vi slipper å seede et
    // produkt — `findProductIdBySlug` brukes bare for "recommended_product".
    const quizConfigPayload = {
      enabled: true,
      quizzes: [
        {
          slug: FUNNEL_QUIZ_SLUG,
          title: "Hudtype-quiz",
          intro: null,
          questions: [
            {
              id: "skin",
              prompt: "Hva er din hudtype?",
              options: [
                { value: "fair", label: "Lys" },
                { value: "olive", label: "Oliven" },
              ],
            },
          ],
          results: [
            {
              when: [{ questionId: "skin", value: "fair" }],
              productSlug: FUNNEL_PRODUCT_SLUG,
              headline: "Anbefalt for lys hud",
              body: null,
              discount: { kind: "percent", value: 15, hours: 24, scope: "all" },
            },
          ],
        },
      ],
    };
    // ON CONFLICT på (front_id, config_key) — slett og insert i stedet
    // for å være tolerant for tidligere kjøringer som ikke ryddet.
    try {
      await db.delete(frontConversionConfig)
        .where(and(eq(frontConversionConfig.frontId, FUNNEL_FRONT_ID), eq(frontConversionConfig.configKey, "quiz")));
    } catch { /* ignore */ }
    await db.insert(frontConversionConfig).values({
      frontId: FUNNEL_FRONT_ID,
      configKey: "quiz",
      payload: quizConfigPayload,
      updatedBy: null,
    });
  });

  after(async () => {
    // Rydd quiz_recommendation_offers + discount_codes først (FK-fri,
    // men holder rapporten ren for senere kjøringer).
    if (offerIds.length > 0) {
      try { await db.delete(quizRecommendationOffers).where(inArray(quizRecommendationOffers.id, offerIds)); } catch { /* */ }
    }
    if (codeIds.length > 0) {
      try { await db.delete(discountCodes).where(inArray(discountCodes.id, codeIds)); } catch { /* */ }
    }
    if (answerIdsToClean.length > 0) {
      try { await db.delete(quizAnswers).where(inArray(quizAnswers.id, answerIdsToClean)); } catch { /* */ }
    }
    if (startIdsToClean.length > 0) {
      try { await db.delete(quizStarts).where(inArray(quizStarts.id, startIdsToClean)); } catch { /* */ }
    }
    if (orderIdsToClean.length > 0) {
      try { await db.delete(orderItems).where(inArray(orderItems.orderId, orderIdsToClean)); } catch { /* */ }
      try { await db.delete(orders).where(inArray(orders.id, orderIdsToClean)); } catch { /* */ }
    }
    if (customerIdsToClean.length > 0) {
      try { await db.delete(customerAddresses).where(inArray(customerAddresses.customerId, customerIdsToClean)); } catch { /* */ }
      try { await db.delete(customers).where(inArray(customers.id, customerIdsToClean)); } catch { /* */ }
    }
    try {
      await db.delete(frontConversionConfig)
        .where(and(eq(frontConversionConfig.frontId, FUNNEL_FRONT_ID), eq(frontConversionConfig.configKey, "quiz")));
    } catch { /* */ }
    try { await db.delete(frontFeatureFlagEvents).where(eq(frontFeatureFlagEvents.frontId, FUNNEL_FRONT_ID)); } catch { /* */ }
    try { await db.delete(frontFeatureFlags).where(eq(frontFeatureFlags.frontId, FUNNEL_FRONT_ID)); } catch { /* */ }
    invalidateFrontFeatureCache(FUNNEL_FRONT_ID);
    // Gjenopprett env-variabelen så ingen senere tester i samme prosess
    // får uventet "Resend ikke konfigurert"-oppførsel.
    if (prevReplitConnectorsHostname !== undefined) {
      process.env.REPLIT_CONNECTORS_HOSTNAME = prevReplitConnectorsHostname;
    }
    _resetResendCacheForTests();
  });

  // -------------------------------------------------------------------------
  // 1) POST /quiz/answers → rad i discount_codes + quiz_recommendation_offers.
  // -------------------------------------------------------------------------
  it("POST /quiz/answers utsteder discount_code + offer-rad når regelen treffer", async () => {
    const app = makeFunnelApp();
    const email = nextEmail("quiz-funnel");
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/quiz/answers`, {
      quizSlug: FUNNEL_QUIZ_SLUG,
      answers: [{ questionId: "skin", value: "fair" }],
      customerEmail: email,
      marketingConsent: true,
    });
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);

    const json = res.body as {
      ok: boolean;
      answerId: string;
      recommendation: { productSlug: string } | null;
      discount: { code: string; kind: string; value: number; emailStatus: string } | null;
    };
    assert.equal(json.ok, true);
    assert.ok(json.answerId, "answerId skulle vært satt");
    answerIdsToClean.push(json.answerId);
    assert.ok(json.recommendation, "recommendation skulle vært beregnet");
    assert.equal(json.recommendation!.productSlug, FUNNEL_PRODUCT_SLUG);
    assert.ok(json.discount, "discount skulle vært utstedt (funnel-feature på + regel m/discount)");
    assert.ok(json.discount!.code.length > 0);
    assert.equal(json.discount!.kind, "percent");
    assert.equal(json.discount!.value, 15);
    // Ingen Resend-kreds → "skipped" med error="resend_not_configured".
    assert.equal(json.discount!.emailStatus, "skipped");

    // Bekreft offer-rad ved oppslag på den utstedte koden.
    const [offer] = await db.select()
      .from(quizRecommendationOffers)
      .where(eq(quizRecommendationOffers.discountCode, json.discount!.code));
    assert.ok(offer, "offer-rad skulle vært skrevet i quiz_recommendation_offers");
    offerIds.push(offer.id);
    codeIds.push(offer.discountCodeId);
    issuedCode = json.discount!.code;
    issuedOfferId = offer.id;

    assert.equal(offer.frontId, FUNNEL_FRONT_ID);
    assert.equal(offer.quizSlug, FUNNEL_QUIZ_SLUG);
    assert.equal(offer.productSlug, FUNNEL_PRODUCT_SLUG);
    assert.equal(offer.answerId, json.answerId);
    assert.equal(offer.customerEmail, email);
    assert.equal(offer.marketingConsent, true);
    assert.equal(offer.discountKind, "percent");
    assert.equal(offer.discountValue, 15);
    assert.equal(offer.emailStatus, "skipped");
    assert.equal(offer.emailError, "resend_not_configured");
    assert.equal(offer.redeemedOrderId, null);
    assert.ok(offer.expiresAt instanceof Date && offer.expiresAt.getTime() > Date.now());

    // Bekreft tilhørende discount_codes-rad — én-skudd, aktiv, scope=all.
    const [code] = await db.select()
      .from(discountCodes)
      .where(eq(discountCodes.id, offer.discountCodeId));
    assert.ok(code, "discount_codes-rad skulle vært skrevet");
    assert.equal(code.code, json.discount!.code);
    assert.equal(code.maxUses, 1, "én-skudds-kode");
    assert.equal(code.discountType, "percentage");
    assert.equal(code.discountValue, 15);
    assert.equal(code.frontId, FUNNEL_FRONT_ID);
    assert.equal(code.isActive, true);
    assert.equal(code.scope, "all");
  });

  // -------------------------------------------------------------------------
  // 2) Ordre med koden → offer.redeemed_order_id settes.
  // -------------------------------------------------------------------------
  // Task #570 — Tidligere postet denne testen til legacy /api/order/create
  // direkte. Den ruten er fjernet (returnerer nå 410 Gone), så vi går via
  // /api/storefront/v1/checkout/submit som er den støttede entry-pointen
  // og som internt kaller `handleStorefrontOrderCreate` (samme
  // pipeline som før — discountCode redeemes, markQuizOfferRedeemed
  // settes, alt innenfor samme transaksjon).
  it("POST /checkout/submit med rabattkoden setter redeemed_order_id på offer-raden", async () => {
    assert.ok(issuedCode, "Forrige test må ha utstedt en kode");
    assert.ok(issuedOfferId);

    const app = makeFunnelApp();
    const phone = nextPhone();
    const email = nextEmail("quiz-redeem");
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/checkout/submit`, {
      lines: [{
        productId: "11111111-1111-1111-1111-111111111111",
        qty: 1,
        unitPriceMinor: 22800,
      }],
      customer: {
        firstName: "Per",
        lastName: "Quiz",
        address: "Quizveien 2",
        zipCode: "0151",
        city: "Oslo",
        email,
        phone,
      },
      discountCode: issuedCode,
    });
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);
    const json = res.body as { orderId: string };
    assert.ok(json.orderId, "orderId skulle vært returnert");
    orderIdsToClean.push(json.orderId);

    const [orderRow] = await db.select().from(orders).where(eq(orders.id, json.orderId));
    assert.ok(orderRow, "ordre-rad skulle vært skrevet");
    if (orderRow.customerId) customerIdsToClean.push(orderRow.customerId);
    assert.equal(orderRow.discountCode, issuedCode);

    // markQuizOfferRedeemed kalles synkront i create-handleren før HTTP-
    // responsen, så den skal være satt umiddelbart etter at vi mottar 200.
    const [offer] = await db.select()
      .from(quizRecommendationOffers)
      .where(eq(quizRecommendationOffers.id, issuedOfferId!));
    assert.equal(offer.redeemedOrderId, json.orderId, "redeemed_order_id skulle vært satt til ordren");
    assert.ok(offer.redeemedAt instanceof Date, "redeemed_at skulle vært satt");
  });

  // -------------------------------------------------------------------------
  // 3) processQuizOfferReminders → reminder_sent_at settes.
  // -------------------------------------------------------------------------
  it("processQuizOfferReminders setter reminder_sent_at for offer som utløper om <2t", async () => {
    // Lag et nytt tilbud direkte via service med 1t expiry slik at det
    // havner i reminder-vinduet (<2t igjen).
    const issued = await issueQuizOffer({
      frontId: FUNNEL_FRONT_ID,
      answerId: `qa-840-${RUN_ID}-${nextSeq()}`,
      quizSlug: FUNNEL_QUIZ_SLUG,
      productSlug: FUNNEL_PRODUCT_SLUG,
      customerEmail: nextEmail("quiz-reminder"),
      // marketingConsent=false → reminder markeres som skipped/no_consent,
      // men reminder_sent_at SKAL fortsatt settes for idempotens.
      marketingConsent: false,
      discount: { kind: "percent", value: 10, hours: 1, scope: "all" },
    });
    offerIds.push(issued.offer.id);
    codeIds.push(issued.offer.discountCodeId);
    assert.ok(issued.offer.expiresAt instanceof Date);
    assert.ok(issued.offer.expiresAt.getTime() > Date.now());
    assert.ok(issued.offer.expiresAt.getTime() <= Date.now() + 2 * 60 * 60 * 1000);
    assert.equal(issued.offer.reminderSentAt, null);

    const stats = await processQuizOfferReminders(new Date());
    assert.ok(stats.sent + stats.skipped + stats.failed >= 1, `forventet >=1 håndtert, fikk ${JSON.stringify(stats)}`);

    const [row] = await db.select()
      .from(quizRecommendationOffers)
      .where(eq(quizRecommendationOffers.id, issued.offer.id));
    assert.ok(row.reminderSentAt instanceof Date, "reminder_sent_at skulle vært satt");
    assert.equal(row.reminderEmailStatus, "skipped");
    assert.equal(row.reminderEmailError, "no_consent");
  });

  // -------------------------------------------------------------------------
  // 4) GET /api/admin/quiz-funnel returnerer riktige aggregater.
  // -------------------------------------------------------------------------
  it("GET /api/admin/quiz-funnel aggregerer startere, fullføringer, utstedte og innløste", async () => {
    // Sørg for at vi har minst én starter-rad så aggregat-spørringen
    // gir starters >= 1 for vår quiz.
    const [start] = await db.insert(quizStarts).values({
      frontId: FUNNEL_FRONT_ID,
      quizSlug: FUNNEL_QUIZ_SLUG,
      sessionToken: null,
    }).returning({ id: quizStarts.id });
    if (start) startIdsToClean.push(start.id);

    const app = makeFunnelApp({ admin: true });
    const res = await request(app, "GET", `/api/admin/quiz-funnel?frontId=${FUNNEL_FRONT_ID}&days=30`);
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);

    const json = res.body as {
      frontId: string | null;
      scope: string;
      totals: {
        starters: number;
        completions: number;
        issued: number;
        sent: number;
        reminded: number;
        redeemed: number;
        revenueOre: number;
        revenueKr: number;
      };
      perQuiz: Array<{
        quizSlug: string;
        starters: number;
        completions: number;
        issued: number;
        redeemed: number;
        revenueOre: number;
      }>;
      recent: Array<{ discountCode: string }>;
    };

    assert.equal(json.frontId, FUNNEL_FRONT_ID);
    assert.ok(json.totals, "totals skulle vært returnert");
    assert.ok(json.totals.starters >= 1, `starters>=1, fikk ${json.totals.starters}`);
    assert.ok(json.totals.completions >= 1, `completions>=1, fikk ${json.totals.completions}`);
    // Vi utstedte minst 2 tilbud (test 1 + test 3).
    assert.ok(json.totals.issued >= 2, `issued>=2, fikk ${json.totals.issued}`);
    assert.ok(json.totals.redeemed >= 1, `redeemed>=1, fikk ${json.totals.redeemed}`);
    assert.ok(json.totals.reminded >= 1, `reminded>=1 (test 3), fikk ${json.totals.reminded}`);
    assert.ok(json.totals.revenueOre > 0, `revenueOre>0, fikk ${json.totals.revenueOre}`);
    assert.equal(json.totals.revenueKr, json.totals.revenueOre / 100);

    const perQ = json.perQuiz.find((p) => p.quizSlug === FUNNEL_QUIZ_SLUG);
    assert.ok(perQ, "perQuiz skulle inkludert vår quiz");
    assert.ok(perQ!.issued >= 2);
    assert.ok(perQ!.redeemed >= 1);
    assert.ok(perQ!.revenueOre > 0);

    // Den innløste koden skal dukke opp i recent-listen.
    const recentForOurCode = json.recent.find((r) => r.discountCode === issuedCode);
    assert.ok(recentForOurCode, "den innløste koden skulle vært i recent-listen");
  });
});

// ---------------------------------------------------------------------------
// Task #1431 — GET /products/:slug ende-til-ende mot ekte Postgres med
// seedet video/spin360-galleri.
// ---------------------------------------------------------------------------
//
// `storefront-v1.stubs.test.ts` dekker kontrakts-mappingen ved å stubbe
// `storage.getStorefrontProductBySlug`. Det tester at ROUTEN forwarder
// `kind`/`posterUrl`/`frameCount` videre, men IKKE at SQL-stien faktisk
// leser kolonnene `media_kind`, `poster_url`, `media_frame_count` fra
// `product_images`-tabellen. En kolonne-rename eller en `select(...)` som
// glemmer disse feltene i `fetchProductImages` ville sluppet rett gjennom
// stub-testen.
//
// Denne testen booter samme prod-stack (`registerStorefrontV1Routes`),
// seeder ett produkt med tre bilde-rader (image + video + spin360),
// invaliderer storefront-list-cachen og henter `/products/:slug` —
// deretter assertes det at responsen matcher kontrakten OG at hvert
// galleri-element har riktig `kind`/`posterUrl`/`frameCount`.

describe("Task #1431 — GET /products/:slug returnerer kind/posterUrl mot ekte Postgres", { skip: SKIP }, () => {
  const productIdsToClean: string[] = [];
  const inventoryIdsToClean: string[] = [];
  const imageIdsToClean: string[] = [];

  const seededSlug = `media-test-${RUN_ID}`;
  const seededSku = `MEDIA-${RUN_ID}`;
  const PRICE_ORE = 49900;

  const HERO_URL = "https://cdn.test/media-hero.jpg";
  const VIDEO_URL = "https://cdn.test/media-clip.mp4";
  const VIDEO_POSTER = "https://cdn.test/media-clip-poster.jpg";
  const SPIN_URL = "https://cdn.test/media-spin.jpg";
  const SPIN_POSTER = "https://cdn.test/media-spin-poster.jpg";

  before(async () => {
    const [p] = await db
      .insert(productsTable)
      .values({
        name: "Media-galleri E2E-produkt",
        slug: seededSlug,
        status: "active",
      })
      .returning({ id: productsTable.id });
    const productId = p!.id;
    productIdsToClean.push(productId);

    const [inv] = await db
      .insert(productInventory)
      .values({
        sku: seededSku,
        productId,
        productName: "Media-galleri E2E-produkt",
        stockQuantity: 100,
        priceOre: PRICE_ORE,
      })
      .returning({ id: productInventory.id });
    inventoryIdsToClean.push(inv!.id);

    // Seed tre galleri-rader. Kolonne-mappingen er det vi tester:
    // `media_kind` → `kind`, `poster_url` → `posterUrl`,
    // `media_frame_count` → `frameCount`.
    const insertedImages = await db
      .insert(productImages)
      .values([
        {
          productId,
          url: HERO_URL,
          alt: "Hero",
          isPrimary: true,
          sortOrder: 0,
          mediaKind: "image",
          posterUrl: null,
          mediaFrameCount: null,
        },
        {
          productId,
          url: VIDEO_URL,
          alt: "Klipp",
          isPrimary: false,
          sortOrder: 1,
          mediaKind: "video",
          posterUrl: VIDEO_POSTER,
          mediaFrameCount: null,
        },
        {
          productId,
          url: SPIN_URL,
          alt: "Spin",
          isPrimary: false,
          sortOrder: 2,
          mediaKind: "spin360",
          posterUrl: SPIN_POSTER,
          mediaFrameCount: 36,
        },
      ])
      .returning({ id: productImages.id });
    for (const row of insertedImages) imageIdsToClean.push(row.id);

    // Cachen i `getStorefrontProductBySlug` deler ikke key med
    // `/products`-listen — slug-pathen treffer DB direkte — men vi
    // invaliderer for sikkerhets skyld så samtidige test-kjøringer
    // ikke ser stale data.
    const { invalidateStorefrontProductsCache } = await import("../storage/storefront");
    invalidateStorefrontProductsCache();
  });

  after(async () => {
    if (imageIdsToClean.length > 0) {
      try { await db.delete(productImages).where(inArray(productImages.id, imageIdsToClean)); } catch { /* */ }
    }
    if (inventoryIdsToClean.length > 0) {
      try { await db.delete(productInventory).where(inArray(productInventory.id, inventoryIdsToClean)); } catch { /* */ }
    }
    if (productIdsToClean.length > 0) {
      try { await db.delete(productsTable).where(inArray(productsTable.id, productIdsToClean)); } catch { /* */ }
    }
  });

  it("returnerer galleri med kind=image|video|spin360, riktig posterUrl og frameCount", async () => {
    const app = makeApp();
    const res = await request(app, "GET", `${STOREFRONT_API_BASE}/products/${seededSlug}`);
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);

    const parsed = productSchema.safeParse(res.body);
    assert.ok(
      parsed.success,
      parsed.success ? "" : `Respons brøt kontrakt: ${JSON.stringify(parsed.error.issues)}`,
    );
    const data = parsed.data;
    assert.equal(data.slug, seededSlug);
    assert.equal(data.gallery.length, 3, "skulle returnert alle tre galleri-elementer");

    // Sorteringen er primær først, deretter sortOrder.
    const byUrl = new Map(data.gallery.map((g) => [g.url, g]));
    const heroEntry = byUrl.get(HERO_URL);
    const videoEntry = byUrl.get(VIDEO_URL);
    const spinEntry = byUrl.get(SPIN_URL);

    assert.ok(heroEntry, "hero-bildet skulle vært med i galleriet");
    assert.equal(heroEntry!.kind, "image");
    assert.equal(heroEntry!.posterUrl ?? null, null);

    assert.ok(videoEntry, "video-elementet skulle vært med i galleriet");
    assert.equal(videoEntry!.kind, "video", "kolonnen media_kind=video skulle mappet til kind=video");
    assert.equal(
      videoEntry!.posterUrl,
      VIDEO_POSTER,
      "kolonnen poster_url skulle mappet til posterUrl",
    );

    assert.ok(spinEntry, "spin360-elementet skulle vært med i galleriet");
    assert.equal(spinEntry!.kind, "spin360");
    assert.equal(spinEntry!.posterUrl, SPIN_POSTER);
    assert.equal(
      spinEntry!.frameCount,
      36,
      "kolonnen media_frame_count skulle mappet til frameCount for spin360",
    );
  });
});
