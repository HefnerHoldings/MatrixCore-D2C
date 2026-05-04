// Task #543 — Integrasjonstest for storefront-v1 forwarding-handlerne.
//
// `storefront-v1.test.ts` dekker kun feature-gaten med en mocket app. Her
// booter vi `registerStorefrontV1Routes` sammen med de EKTE legacy-rutene
// (`registerOrderRoutes`, `registerCustomerPortalRoutes`,
// `registerReviewRoutes` — samme funksjoner som `server/routes.ts`
// kaller i prod) og verifiserer at:
//
//   1. Hver forwarding-handler oversetter request-body korrekt (f.eks.
//      v1 `{ channel: "sms", identifier }` → legacy `{ phone }`) og at
//      den oversatte body-en matcher legacy-handlerens schema-validering.
//   2. V1-responsen matcher kontrakt-skjemaet i `shared/contracts/storefront-v1`
//      når den ekte legacy-handleren produserer et svar.
//   3. `deprecationWarning`-middleware setter Deprecation/Sunset/Link på
//      legacy-rutene.
//   4. /consent skriver direkte til consent_log (ikke forwarding) med
//      riktig form.
//
// Vi mocker ikke handlerne, kun lagstilgangen: `db.*` blir en chainable
// stub som returnerer konfigurérbare rader per tabell, og enkelte
// `storage.*`-metoder overskrives på singleton'en. På den måten kjøres
// hele prod-stacken (rate-limit, fraud-engine, schema-validering,
// session-håndtering) — vi fanger bare DB-tilgangen.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { registerStorefrontV1Routes } from "./storefront-v1";
import { registerOrderRoutes } from "./orders";
import { registerCustomerPortalRoutes } from "./customer-portal";
import { registerReviewRoutes } from "./reviews";
import { deprecationWarning } from "../middleware/deprecation";
import { storage } from "../storage";
import { db, pool } from "../db";
import { customers, subscriptions } from "@shared/schema";
import {
  checkoutSubmitResponse,
  portalCustomer,
  STOREFRONT_API_BASE,
} from "@shared/contracts/storefront-v1";
import { FORWARDED_THROUGH_LEGACY_HEADER } from "./storefront-v1";

// Lower-cased header name slik Node.js' http-headers (alle små) nås.
const FORWARDED_HEADER_LC = FORWARDED_THROUGH_LEGACY_HEADER.toLowerCase();

// ---------------------------------------------------------------------------
// Test-fixtures
// ---------------------------------------------------------------------------

const TEST_FRONT = {
  id: "front-test-uuid-0001",
  slug: "test-front",
  name: "Test Front",
  isDefault: false,
  isActive: true,
};

const TEST_CUSTOMER = {
  id: "cust-uuid-1",
  firstName: "Kari",
  lastName: "Nordmann",
  phone: "+4799887766",
  email: "kari@example.com",
  isBlocked: false,
};

interface LegacyCapture {
  url: string;
  method: string;
  body: unknown;
  headers: http.IncomingHttpHeaders;
}

// Globale "spies" som test-handlerne kan inspisere.
let captured: Record<string, LegacyCapture> = {};

function resetCaptures(): void {
  captured = {};
}

// Spy-middleware kjøres FØR den ekte legacy-handleren. Vi fanger body-en
// (som er det forwarding-handleren har oversatt til) og kaller next() så
// prod-handleren kjører som normalt. Dette gir oss både translation- og
// kontrakt-bekreftelse uten å kortslutte den ekte stacken.
function spyMiddleware(name: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    captured[name] = {
      url: req.originalUrl,
      method: req.method,
      body: req.body,
      headers: req.headers,
    };
    next();
  };
}

// ---------------------------------------------------------------------------
// `db`-stub — chainable, returnerer konfigurerbare rader per tabell.
// ---------------------------------------------------------------------------
//
// Drizzle-kall som `db.select().from(t).where(..).limit(..)` er thenable
// på hvert ledd. Vi lager en chain hvor alle ledd peker tilbake til seg
// selv og leverer `result` ved await. `dbResults` lar tester sette
// rader for spesifikke tabeller; alt annet defaulter til [].

let dbResults: Map<unknown, unknown[]> = new Map();
let dbInsertCalls: Array<{ table: unknown; values: unknown }> = [];
let dbUpdateCalls: Array<{ table: unknown }> = [];
let dbInsertReturns: Map<unknown, unknown[]> = new Map();

interface SavedDb {
  select?: typeof db.select;
  insert?: typeof db.insert;
  update?: typeof db.update;
  delete?: typeof db.delete;
  transaction?: typeof db.transaction;
}
const savedDb: SavedDb = {};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyChain = any;

function makeSelectChain(table: unknown): AnyChain {
  const result = dbResults.get(table) ?? [];
  const chain: AnyChain = {};
  const selfReturning = ["where", "orderBy", "limit", "offset", "innerJoin", "leftJoin", "groupBy", "having", "for"];
  for (const k of selfReturning) {
    chain[k] = () => makeSelectChain(table);
  }
  chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  chain.catch = (reject: (e: unknown) => unknown) => Promise.resolve(result).catch(reject);
  chain.finally = (cb: () => void) => Promise.resolve(result).finally(cb);
  chain.execute = () => Promise.resolve(result);
  return chain;
}

function stubDb(): void {
  savedDb.select = db.select;
  savedDb.insert = db.insert;
  savedDb.update = db.update;
  savedDb.delete = db.delete;
  savedDb.transaction = db.transaction;

  // `db.transaction(fn)` skal bare delegere til samme stub-bare `db`-objekt
  // i tester — vi har ikke en ekte PG-tilkobling. Drizzle-helperen
  // `recordConsent` (Task #565) kjører select/insert/update inne i en
  // transaksjon, så uten denne stuben treffer vi den ekte
  // node-postgres-pool-en og henger.
  (db as unknown as { transaction: unknown }).transaction = (async (
    fn: (tx: typeof db) => Promise<unknown>,
  ) => fn(db)) as unknown as typeof db.transaction;

  (db as unknown as { select: unknown }).select = ((_cols?: unknown) => ({
    from: (table: unknown) => makeSelectChain(table),
  })) as unknown as typeof db.select;

  (db as unknown as { insert: unknown }).insert = ((table: unknown) => ({
    values(vals: unknown) {
      dbInsertCalls.push({ table, values: vals });
      const rows = dbInsertReturns.get(table) ?? [{ id: `stub-row-${dbInsertCalls.length}` }];
      const builder: AnyChain = {
        returning: (_cols?: unknown) => Promise.resolve(rows),
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          Promise.resolve(rows).then(resolve, reject),
        catch: (reject: (e: unknown) => unknown) => Promise.resolve(rows).catch(reject),
        onConflictDoNothing: () => builder,
        onConflictDoUpdate: () => builder,
      };
      return builder;
    },
  })) as unknown as typeof db.insert;

  (db as unknown as { update: unknown }).update = ((table: unknown) => ({
    set: (_vals: unknown) => ({
      where: (_w: unknown) => {
        dbUpdateCalls.push({ table });
        const rows: unknown[] = [];
        const builder: AnyChain = {
          returning: (_cols?: unknown) => Promise.resolve(rows),
          then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
            Promise.resolve(undefined).then(resolve, reject),
        };
        return builder;
      },
    }),
  })) as unknown as typeof db.update;

  (db as unknown as { delete: unknown }).delete = ((_table: unknown) => ({
    where: (_w: unknown) => Promise.resolve(),
  })) as unknown as typeof db.delete;
}

function restoreDb(): void {
  if (savedDb.select) db.select = savedDb.select;
  if (savedDb.insert) db.insert = savedDb.insert;
  if (savedDb.update) db.update = savedDb.update;
  if (savedDb.delete) db.delete = savedDb.delete;
  if (savedDb.transaction) db.transaction = savedDb.transaction;
}

// ---------------------------------------------------------------------------
// `storage`-stubs — kun de metodene som de ekte handlerne treffer.
// ---------------------------------------------------------------------------

const STORAGE_DEFAULTS = {
  // Brukt av fraud-engine.runFraudCheck.
  getCustomerByPhone: async () => null,
  getFraudProfilesByIp: async () => [],
  getRecentOrdersByPhone: async () => [],
  getAddressesByHash: async () => [],
  getFraudProfilesByPhone: async () => [],
  getFraudProfilesByEmail: async () => [],
  // Brukt av /api/order/create.
  getVisitorProfileByVisitorId: async () => null,
  upsertCustomerByPhone: async () => ({ id: TEST_CUSTOMER.id }),
  upsertCustomerAddress: async () => ({}),
  createOrder: async (vals: { firstName: string; lastName: string; email: string; phone: string; status?: string }) => ({
    id: "order-local-123",
    wooOrderId: "WOO-9001",
    orderValue: "499.00",
    status: vals.status ?? "processing",
    firstName: vals.firstName,
    lastName: vals.lastName,
    email: vals.email,
    phone: vals.phone,
  }),
  createOrderItems: async () => [],
  // Brukt av /api/storefront/v1/checkout/submit etterprosessering.
  getOrderById: async (id: string) => ({
    id,
    wooOrderId: "WOO-9001",
    orderValue: "499.00",
    status: "pending",
    firstName: "Ola",
    lastName: "Nordmann",
    email: "ola@example.com",
  }),
  getOrderItemsByOrderId: async () => [
    { productName: "Betakaroten", quantity: 2, unitPrice: "249.50" },
  ],
  // Brukt av /api/reviews POST.
  getProductReviewByToken: async () => undefined,
  createProductReview: async (data: Record<string, unknown>) => ({
    id: "rev-1",
    status: "pending",
    ...data,
  }),
  updateProductReview: async (id: string, data: Record<string, unknown>) => ({ id, ...data }),
};

const savedStorage: Record<string, unknown> = {};

function stubStorage(): void {
  for (const [name, fn] of Object.entries(STORAGE_DEFAULTS)) {
    savedStorage[name] = (storage as unknown as Record<string, unknown>)[name];
    (storage as unknown as Record<string, unknown>)[name] = fn;
  }
}

function restoreStorage(): void {
  for (const [name, fn] of Object.entries(savedStorage)) {
    (storage as unknown as Record<string, unknown>)[name] = fn;
  }
}

// ---------------------------------------------------------------------------
// App-fabrikk — bygger en mini-prod-lik Express-pipeline med ekte ruter.
// ---------------------------------------------------------------------------

interface AppOpts {
  /** Setter session.customerId så `requireCustomerSession` slipper gjennom. */
  authenticated?: boolean;
}

function makeApp(opts: AppOpts = {}): express.Express {
  const app = express();
  app.use(express.json());

  // Trust localhost for `req.ip` så rate-limit ikke blir ugyldig.
  app.set("trust proxy", true);

  // Stub session — flere prod-handlere bruker session.regenerate / save og
  // /api/customer-portal/me krever `req.session.customerId`.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const r = req as Request & {
      session?: Record<string, unknown> & {
        regenerate?: (cb: (err?: unknown) => void) => void;
        save?: (cb: (err?: unknown) => void) => void;
      };
      sessionID?: string;
    };
    const sessionState: Record<string, unknown> = {
      visitorId: "visitor-test-1",
    };
    if (opts.authenticated) {
      sessionState.customerId = TEST_CUSTOMER.id;
      sessionState.customerPhone = TEST_CUSTOMER.phone;
    }
    r.session = Object.assign(sessionState, {
      regenerate(cb: (err?: unknown) => void) { cb(); },
      save(cb: (err?: unknown) => void) { cb(); },
    });
    r.sessionID = "sess-test-1";
    next();
  });

  // Stub front-resolver — etterligner det `frontMiddleware` setter.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { front?: unknown }).front = {
      front: TEST_FRONT,
      source: "test",
    };
    next();
  });

  // Mount deprecation-middleware på samme paths som prod gjør (se
  // server/routes.ts ~linje 269-279). Vi må mounte FØR legacy-handleren
  // slik at headerne blir satt før respons sendes.
  app.use("/api/order/create", deprecationWarning({
    successor: `${STOREFRONT_API_BASE}/checkout/submit`,
    methods: ["POST"],
  }));
  app.use("/api/reviews", deprecationWarning({
    successor: `${STOREFRONT_API_BASE}/reviews`,
    methods: ["POST"],
  }));
  app.use("/api/articles", deprecationWarning({
    successor: `${STOREFRONT_API_BASE}/articles`,
  }));

  // Spy-middleware kjøres FØR de ekte handlerne — den fanger den oversatte
  // body-en uten å kortslutte handler-stacken.
  app.use("/api/order/create", spyMiddleware("orderCreate"));
  app.use("/api/customer-portal/auth/request-code", spyMiddleware("portalRequest"));
  app.use("/api/customer-portal/auth/verify-code", spyMiddleware("portalVerify"));
  app.use("/api/customer-portal/me", spyMiddleware("portalMe"));
  app.use("/api/reviews", spyMiddleware("reviews"));

  // EKTE prod-registreringer — samme funksjoner som `server/routes.ts`
  // bruker. Det er det som skiller denne testen fra storefront-v1.test.ts:
  // forwarding-handlerne kjører mot prod-koden, ikke et stub.
  registerOrderRoutes(app);
  registerCustomerPortalRoutes(app);
  registerReviewRoutes(app);

  // Read-path-stub for /api/articles — bare for å få et 200-svar når vi
  // tester deprecation-headeren på en GET-rute. Denne ruten finnes i prod
  // i en annen modul vi ikke trenger å boote her.
  app.get("/api/articles", (_req, res) => res.json({ articles: [] }));

  // Til sist: registrer de ekte v1-rutene.
  registerStorefrontV1Routes(app);
  return app;
}

// ---------------------------------------------------------------------------
// HTTP-helper — starter app på random port, sender request, lukker server.
// ---------------------------------------------------------------------------

interface JsonResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: unknown;
  rawBody: string;
}

// Hver request får en unik klient-IP via X-Forwarded-For (app er
// `trust proxy: true` slik at prod-rate-limiterne behandler den som
// klient-IP). Dette unngår at den in-memory recentOrders-mappen i
// `orders.ts` (1 ordre per IP per 2 min) blokkerer påfølgende tester.
let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.0.${Math.floor(ipCounter / 256)}.${ipCounter % 256}`;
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

describe("storefront-v1 integrasjon — forwarding mot ekte legacy + deprecation", () => {
  before(() => {
    stubStorage();
    stubDb();
  });

  after(() => {
    restoreStorage();
    restoreDb();
  });

  beforeEach(() => {
    resetCaptures();
    dbResults = new Map();
    dbInsertCalls = [];
    dbUpdateCalls = [];
    dbInsertReturns = new Map();
  });

  // ---- (a) /checkout/submit -------------------------------------------------

  it("POST /checkout/submit videresender til ekte /api/order/create med oversatt body og bygger kontrakt-respons", async () => {
    const app = makeApp();
    const v1Body = {
      lines: [{ productId: "11111111-1111-1111-1111-111111111111", qty: 2, unitPriceMinor: 24950 }],
      customer: {
        firstName: "Ola",
        lastName: "Nordmann",
        address: "Veien 1",
        zipCode: "0150",
        city: "Oslo",
        email: "ola@example.com",
        // Legacy `orderDataSchema` krever 8 sifre — bruker norsk format
        // uten landskode for å passere både v1 (min 4) og legacy (^\d{8}$).
        phone: "99887766",
      },
      campaignSlug: "vinter-2026",
      utm: {
        utmSource: "google",
        utmMedium: "cpc",
        utmCampaign: "vinter",
        landingPage: "/lp/vinter",
        gclid: "gclid-abc",
      },
    };
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/checkout/submit`, v1Body);
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);

    // Body-translasjon — campaignSlug skal mappes til BÅDE planSlug og
    // subscriptionCampaignSlug. Spy-middleware fanger body-en før den
    // ekte legacy-handleren leser den.
    const cap = captured.orderCreate;
    assert.ok(cap, "Forventet at /api/order/create ble truffet via callLegacy");
    assert.equal(cap.method, "POST");
    const lb = cap.body as Record<string, unknown>;
    assert.equal(lb.firstName, "Ola");
    assert.equal(lb.email, "ola@example.com");
    assert.equal(lb.phone, "99887766");
    assert.equal(lb.zipCode, "0150");
    assert.equal(lb.planSlug, "vinter-2026");
    assert.equal(lb.subscriptionCampaignSlug, "vinter-2026");
    assert.equal(lb.subscriptionCampaignLandingPage, "/lp/vinter");
    assert.equal(lb.utmSource, "google");
    assert.equal(lb.gclid, "gclid-abc");

    // Respons matcher kontrakt-skjemaet — bygd av v1-handleren basert
    // på det den EKTE /api/order/create returnerte (success/localOrderId)
    // og påfølgende oppslag mot stubbet getOrderById.
    const v1Res = res.body as Record<string, unknown>;
    const parsed = checkoutSubmitResponse.safeParse(v1Res);
    assert.ok(parsed.success, `Respons brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.equal(v1Res.orderId, "order-local-123");
    assert.equal(v1Res.orderNumber, "WOO-9001");
    assert.equal(v1Res.status, "pending");
    assert.equal(v1Res.totalMinor, 49900);
    assert.equal(v1Res.currency, "NOK");
  });

  // Task #829 — verifiserer at valutaen kunden så i kassen blir
  // skrevet til orders.display_currency. Vi sender `displayCurrency: "EUR"`
  // i v1-body, sjekker at oversatt body videresendt til legacy
  // /api/order/create inneholder samme verdi (i upper-case), og at
  // legacy storage.createOrder mottok feltet som del av insert-vals.
  // Til slutt at v1-responsen reflekterer EUR via getOrderById-stubben.
  it("POST /checkout/submit lagrer displayCurrency på ordren og returnerer den i kontrakten", async () => {
    const app = makeApp();
    const capturedCreateVals: { vals: Record<string, unknown> | null } = { vals: null };
    const savedCreateOrder = (storage as unknown as Record<string, unknown>).createOrder;
    const savedGetOrderById = (storage as unknown as Record<string, unknown>).getOrderById;
    (storage as unknown as Record<string, unknown>).createOrder = (async (vals: Record<string, unknown>) => {
      capturedCreateVals.vals = vals;
      return {
        id: "order-local-829",
        wooOrderId: "WOO-829",
        orderValue: "499.00",
        status: (vals.status as string | undefined) ?? "processing",
        firstName: vals.firstName as string,
        lastName: vals.lastName as string,
        email: vals.email as string,
        phone: vals.phone as string,
        displayCurrency: vals.displayCurrency as string | null | undefined,
      };
    });
    (storage as unknown as Record<string, unknown>).getOrderById = (async (id: string) => ({
      id,
      wooOrderId: "WOO-829",
      orderValue: "499.00",
      status: "pending",
      firstName: "Ola",
      lastName: "Nordmann",
      email: "ola@example.com",
      displayCurrency: "EUR",
    }));
    try {
      const res = await request(app, "POST", `${STOREFRONT_API_BASE}/checkout/submit`, {
        lines: [{ productId: "11111111-1111-1111-1111-111111111111", qty: 1, unitPriceMinor: 49900 }],
        customer: {
          firstName: "Ola", lastName: "Nordmann", address: "Veien 1", zipCode: "0150",
          city: "Oslo", email: "ola@example.com", phone: "99887766",
        },
        displayCurrency: "EUR",
      });
      assert.equal(res.status, 200, `Body: ${res.rawBody}`);

      // 1) Forwarding-handleren har skrevet displayCurrency inn i den
      //    oversatte legacy-body-en.
      const cap = captured.orderCreate;
      assert.ok(cap, "Forventet at /api/order/create ble truffet");
      assert.equal((cap.body as Record<string, unknown>).displayCurrency, "EUR");

      // 2) Legacy-handleren har sendt videre samme felt til
      //    storage.createOrder — beviser at orden persister med den
      //    valgte visningsvalutaen.
      assert.ok(capturedCreateVals.vals, "createOrder skulle ha blitt kalt");
      assert.equal(capturedCreateVals.vals!.displayCurrency, "EUR");

      // 3) V1-responsen eksponerer feltet som del av kontrakten.
      const body = res.body as Record<string, unknown>;
      const parsed = checkoutSubmitResponse.safeParse(body);
      assert.ok(parsed.success, `Respons brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
      assert.equal(body.displayCurrency, "EUR");
    } finally {
      (storage as unknown as Record<string, unknown>).createOrder = savedCreateOrder;
      (storage as unknown as Record<string, unknown>).getOrderById = savedGetOrderById;
    }
  });

  it("POST /checkout/submit propagerer fraud-hold når fraud-engine flagger ordren", async () => {
    const app = makeApp();
    // Lar runFraudCheck flagge ved å gi en blokkert kunde-rad.
    const savedFn = (storage as unknown as Record<string, unknown>).getCustomerByPhone;
    (storage as unknown as Record<string, unknown>).getCustomerByPhone = (async () => ({
      id: "cust-blocked", isBlocked: true, phone: "99887766", email: "f@example.com",
    }));
    try {
      const res = await request(app, "POST", `${STOREFRONT_API_BASE}/checkout/submit`, {
        lines: [{ productId: "22222222-2222-2222-2222-222222222222", qty: 1, unitPriceMinor: 10000 }],
        customer: {
          firstName: "F", lastName: "F", address: "A", zipCode: "0000",
          city: "C", email: "f@example.com", phone: "99887766",
        },
      });
      assert.equal(res.status, 200, `Body: ${res.rawBody}`);
      assert.equal((res.body as { status: string }).status, "fraud_held");
    } finally {
      (storage as unknown as Record<string, unknown>).getCustomerByPhone = savedFn;
    }
  });

  it("POST /checkout/submit returnerer 400 ved ugyldig body uten å treffe legacy", async () => {
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/checkout/submit`, {
      lines: [],
      customer: {},
    });
    assert.equal(res.status, 400);
    assert.equal((res.body as { error: string }).error, "bad_request");
    assert.equal(captured.orderCreate, undefined, "Legacy-handler skal IKKE være truffet");
  });

  // ---- (c) /portal/auth/request --------------------------------------------

  it("POST /portal/auth/request (sms) → ekte legacy får { phone } og svarer 200", async () => {
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/portal/auth/request`, {
      channel: "sms",
      identifier: "+4799887766",
    });
    assert.equal(res.status, 200, `Body: ${res.rawBody}`);
    const cap = captured.portalRequest;
    assert.ok(cap, "/api/customer-portal/auth/request-code skulle vært truffet");
    assert.deepEqual(cap.body, { phone: "+4799887766" });
    // Ekte handler returnerer { ok: true, message: ... } selv om kunden
    // ikke finnes (account-enumeration-vern).
    const body = res.body as { ok: boolean; message: string };
    assert.equal(body.ok, true);
    assert.match(body.message, /sendt en kode/);
  });

  it("POST /portal/auth/request (email) → ekte legacy får { email } og svarer 200", async () => {
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/portal/auth/request`, {
      channel: "email",
      identifier: "kunde@example.com",
    });
    assert.equal(res.status, 200, `Body: ${res.rawBody}`);
    assert.deepEqual(captured.portalRequest.body, { email: "kunde@example.com" });
    const body = res.body as { ok: boolean; message: string };
    assert.equal(body.ok, true);
    assert.match(body.message, /e-post/);
  });

  it("POST /portal/auth/request returnerer 400 ved manglende identifier", async () => {
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/portal/auth/request`, {
      channel: "sms",
    });
    assert.equal(res.status, 400);
    assert.equal(captured.portalRequest, undefined);
  });

  // ---- (c) /portal/auth/verify ---------------------------------------------

  it("POST /portal/auth/verify (sms) → ekte legacy får { phone, code } og oversettelsen valideres mot ekte schema", async () => {
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/portal/auth/verify`, {
      channel: "sms",
      identifier: "+4799887766",
      code: "123456",
    });
    // Body-translasjon må være riktig — vi får ekte handler-svar (400
    // siden ingen aktiv kode finnes), men translasjonen er bekreftet.
    assert.deepEqual(captured.portalVerify.body, { phone: "+4799887766", code: "123456" });
    assert.equal(res.status, 400, `Forventet ekte handler 400 (no active code), fikk ${res.status}: ${res.rawBody}`);
    const body = res.body as { error: string };
    assert.match(body.error, /utløpt|ugyldig/i);
  });

  it("POST /portal/auth/verify (email) → ekte legacy får { email, code }", async () => {
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/portal/auth/verify`, {
      channel: "email",
      identifier: "kunde@example.com",
      code: "654321",
    });
    assert.deepEqual(captured.portalVerify.body, { email: "kunde@example.com", code: "654321" });
    assert.equal(res.status, 400);
  });

  // ---- (c) /portal/me ------------------------------------------------------

  it("GET /portal/me transformerer ekte legacy-respons til portalCustomer-skjemaet", async () => {
    const app = makeApp({ authenticated: true });
    // /api/customer-portal/me leser kunden fra customers-tabellen og
    // henter abonnementer for hasActiveSubscription. Vi konfigurerer
    // db-stubben til å levere TEST_CUSTOMER + ett aktivt abonnement.
    dbResults.set(customers, [TEST_CUSTOMER]);
    dbResults.set(subscriptions, [{
      id: "sub-1",
      status: "active",
      planId: null,
      engine: "internal",
      phone: TEST_CUSTOMER.phone,
      customerId: TEST_CUSTOMER.id,
      recurringAmount: 499,
      nextBillingAt: null,
      nextPaymentDate: null,
      pausedUntil: null,
      cancelAtPeriodEnd: false,
      cancelledDate: null,
      cycleFrequencyUnit: "month",
      cycleFrequencyValue: 1,
      quantityPerDelivery: 1,
      currentCycleNumber: 1,
      startDate: new Date(),
      createdAt: new Date(),
    }]);

    const res = await request(app, "GET", `${STOREFRONT_API_BASE}/portal/me`);
    assert.equal(res.status, 200, `Body: ${res.rawBody}`);
    assert.equal(captured.portalMe.method, "GET");

    const v1 = res.body as Record<string, unknown>;
    const parsed = portalCustomer.safeParse(v1);
    assert.ok(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues));
    assert.equal(v1.customerId, TEST_CUSTOMER.id);
    assert.equal(v1.email, TEST_CUSTOMER.email);
    assert.equal(v1.firstName, TEST_CUSTOMER.firstName);
    assert.equal(v1.lastName, TEST_CUSTOMER.lastName);
    assert.equal(v1.phone, TEST_CUSTOMER.phone);
    assert.equal(v1.hasActiveSubscription, true);
  });

  it("GET /portal/me — hasActiveSubscription=false uten aktive subs", async () => {
    const app = makeApp({ authenticated: true });
    dbResults.set(customers, [TEST_CUSTOMER]);
    dbResults.set(subscriptions, [
      { id: "sub-c", status: "cancelled", planId: null, engine: "internal", phone: TEST_CUSTOMER.phone, customerId: TEST_CUSTOMER.id, createdAt: new Date(), startDate: new Date(), currentCycleNumber: 0, recurringAmount: 0, nextBillingAt: null, nextPaymentDate: null, pausedUntil: null, cancelAtPeriodEnd: false, cancelledDate: new Date(), cycleFrequencyUnit: "month", cycleFrequencyValue: 1, quantityPerDelivery: 1 },
      { id: "sub-p", status: "paused",    planId: null, engine: "internal", phone: TEST_CUSTOMER.phone, customerId: TEST_CUSTOMER.id, createdAt: new Date(), startDate: new Date(), currentCycleNumber: 0, recurringAmount: 0, nextBillingAt: null, nextPaymentDate: null, pausedUntil: null, cancelAtPeriodEnd: false, cancelledDate: null,        cycleFrequencyUnit: "month", cycleFrequencyValue: 1, quantityPerDelivery: 1 },
    ]);
    const res = await request(app, "GET", `${STOREFRONT_API_BASE}/portal/me`);
    assert.equal(res.status, 200, `Body: ${res.rawBody}`);
    assert.equal((res.body as { hasActiveSubscription: boolean }).hasActiveSubscription, false);
  });

  it("GET /portal/me propagerer 401 fra ekte requireCustomerSession når sesjon mangler", async () => {
    // Ingen authenticated → ekte requireCustomerSession returnerer 401.
    const app = makeApp({ authenticated: false });
    const res = await request(app, "GET", `${STOREFRONT_API_BASE}/portal/me`);
    assert.equal(res.status, 401);
    const body = res.body as { error: string };
    assert.match(body.error, /logge inn/i);
  });

  // ---- (d) /reviews --------------------------------------------------------

  it("POST /reviews oversetter customerName/customerEmail/body/orderToken → name/email/content/reviewToken og treffer ekte handler", async () => {
    const app = makeApp();
    const v1Body = {
      productId: "33333333-3333-3333-3333-333333333333",
      customerName: "Anna Anmelder",
      customerEmail: "anna@example.com",
      rating: 5,
      title: "Helt topp",
      body: "Beste produkt jeg har prøvd!",
    };
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/reviews`, v1Body);
    // Den ekte /api/reviews-handleren validerer mot reviewSchema (krever
    // name + content + rating), kaller storage.createProductReview og
    // svarer 201 med review-objektet.
    assert.equal(res.status, 201, `Body: ${res.rawBody}`);

    const lb = captured.reviews.body as Record<string, unknown>;
    assert.equal(lb.name, "Anna Anmelder");
    assert.equal(lb.email, "anna@example.com");
    assert.equal(lb.content, "Beste produkt jeg har prøvd!");
    assert.equal(lb.title, "Helt topp");
    assert.equal(lb.rating, 5);
    assert.equal(lb.productId, "33333333-3333-3333-3333-333333333333");
    // orderToken ble ikke sendt — reviewToken skal være undefined i legacy-body.
    assert.equal(lb.reviewToken, undefined);

    const body = res.body as { id: string; customerName?: string };
    assert.equal(body.id, "rev-1");
  });

  it("POST /reviews returnerer 400 ved ugyldig rating (v1-validering før forwarding)", async () => {
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/reviews`, {
      customerName: "X",
      customerEmail: "x@example.com",
      rating: 9,
      body: "Hei",
    });
    assert.equal(res.status, 400);
    assert.equal(captured.reviews, undefined, "Legacy /api/reviews skal IKKE være truffet");
  });

  // ---- (e) /consent --------------------------------------------------------

  it("POST /consent skriver til consent_log med riktig form og frontId", async () => {
    const app = makeApp();
    dbInsertReturns.set(
      // Vi vet ikke `consentLog`-referansen i denne scopen, så vi setter
      // en default for første insert og leser den ut etterpå.
      undefined as unknown,
      [{ id: "consent-row-001" }],
    );
    // Bedre: konfigurer per-tabell via insert hookes — her stoler vi på
    // at det første insert-kallet er consent_log siden /consent ikke
    // gjør andre DB-skriv.
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/consent`, {
      kind: "marketing",
      granted: true,
      customerId: "cust-uuid-9",
    });
    assert.equal(res.status, 201, `Body: ${res.rawBody}`);

    assert.equal(dbInsertCalls.length, 1, "consent_log insert skulle vært kalt 1 gang");
    const ins = dbInsertCalls[0].values as Record<string, unknown>;
    assert.equal(ins.customerId, "cust-uuid-9");
    assert.equal(ins.frontId, TEST_FRONT.id);
    assert.equal(ins.source, "api");
    assert.deepEqual(ins.purposes, { marketing: true });
    assert.equal(ins.visitorHash, "visitor-test-1");

    const body = res.body as { id: string; kind: string; granted: boolean };
    assert.equal(body.kind, "marketing");
    assert.equal(body.granted, true);

    // /consent forwarder IKKE — bekreft at ingen legacy-handler ble truffet.
    assert.equal(captured.orderCreate, undefined);
    assert.equal(captured.reviews, undefined);
  });

  it("POST /consent returnerer 400 ved ugyldig kind", async () => {
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/consent`, {
      kind: "ulovlig_kind",
      granted: true,
    });
    assert.equal(res.status, 400);
    assert.equal(dbInsertCalls.length, 0);
  });

  // ---- Deprecation-headere på legacy-respons -------------------------------

  it("POST /api/order/create setter Deprecation/Sunset/Link på respons", async () => {
    const app = makeApp();
    // Ugyldig body — den ekte handleren svarer 400, men deprecation-
    // middleware kjører UAVHENGIG av status fordi den setter headerne
    // før respons sendes.
    const res = await request(app, "POST", "/api/order/create", { firstName: "T" });
    assert.equal(res.headers["deprecation"], "true");
    assert.ok(res.headers["sunset"], "Sunset-header skulle vært satt");
    assert.ok(/^[A-Z][a-z]{2}, /.test(String(res.headers["sunset"])), "Sunset skal være IMF-fixdate");
    const link = String(res.headers["link"] ?? "");
    assert.ok(link.includes(`${STOREFRONT_API_BASE}/checkout/submit`), `Link manglet successor: ${link}`);
    assert.ok(link.includes('rel="successor-version"'), `Link manglet rel: ${link}`);
  });

  it("POST /api/reviews setter Deprecation/Sunset/Link og peker på v1-reviews", async () => {
    const app = makeApp();
    // Ugyldig body → 400, men headerne settes uansett.
    const res = await request(app, "POST", "/api/reviews", { name: "X" });
    assert.equal(res.headers["deprecation"], "true");
    assert.ok(res.headers["sunset"], "Sunset-header skulle vært satt");
    const link = String(res.headers["link"] ?? "");
    assert.ok(link.includes(`${STOREFRONT_API_BASE}/reviews`), `Link manglet successor: ${link}`);
    assert.ok(link.includes('rel="successor-version"'), `Link manglet rel: ${link}`);
  });

  it("GET /api/articles (read-path) setter Deprecation/Sunset/Link", async () => {
    const app = makeApp();
    const res = await request(app, "GET", "/api/articles");
    assert.equal(res.status, 200);
    assert.equal(res.headers["deprecation"], "true");
    const link = String(res.headers["link"] ?? "");
    assert.ok(link.includes(`${STOREFRONT_API_BASE}/articles`));
  });

  // ---- Task #566: Forwarding-signal og strip av legacy-headere -------------

  it("v1 forwarding-handlere setter X-Storefront-Forwarded-Through-Legacy: true på respons", async () => {
    const app = makeApp({ authenticated: true });
    dbResults.set(customers, [TEST_CUSTOMER]);
    dbResults.set(subscriptions, []);

    // Hver av de fem forwarding-stiene skal markere svaret. Vi sjekker
    // alle for å unngå at en regresjon i én handler glipper.
    const checkoutRes = await request(app, "POST", `${STOREFRONT_API_BASE}/checkout/submit`, {
      lines: [{ productId: "44444444-4444-4444-4444-444444444444", qty: 1, unitPriceMinor: 9900 }],
      customer: {
        firstName: "M", lastName: "M", address: "A", zipCode: "0150",
        city: "Oslo", email: "m@example.com", phone: "99887766",
      },
    });
    assert.equal(checkoutRes.headers[FORWARDED_HEADER_LC], "true",
      `checkout/submit: forventet marker, fikk ${JSON.stringify(checkoutRes.headers[FORWARDED_HEADER_LC])}`);

    const portalReqRes = await request(app, "POST", `${STOREFRONT_API_BASE}/portal/auth/request`, {
      channel: "sms", identifier: "+4799887766",
    });
    assert.equal(portalReqRes.headers[FORWARDED_HEADER_LC], "true");

    const portalVerifyRes = await request(app, "POST", `${STOREFRONT_API_BASE}/portal/auth/verify`, {
      channel: "sms", identifier: "+4799887766", code: "123456",
    });
    // Selv når legacy svarer 4xx (ingen aktiv kode) skal markeren være satt
    // — forwarding fant sted, og SDK skal kunne logge det uavhengig av utfall.
    assert.equal(portalVerifyRes.headers[FORWARDED_HEADER_LC], "true");

    const portalMeRes = await request(app, "GET", `${STOREFRONT_API_BASE}/portal/me`);
    assert.equal(portalMeRes.headers[FORWARDED_HEADER_LC], "true");

    const reviewsRes = await request(app, "POST", `${STOREFRONT_API_BASE}/reviews`, {
      productId: "55555555-5555-5555-5555-555555555555",
      customerName: "Anmelder", customerEmail: "a@example.com",
      rating: 5, body: "Bra",
    });
    assert.equal(reviewsRes.headers[FORWARDED_HEADER_LC], "true");
  });

  it("v1 forwarding lekker IKKE legacy Deprecation/Sunset/Link til klienten", async () => {
    // Selv om /api/order/create er mountet med deprecationWarning og
    // headerne fanges av buildFakeResponse, skal de ikke følge med
    // tilbake på v1-svaret. v1 ER successor — å si at v1 er deprecated
    // ville være misvisende.
    const app = makeApp();
    const res = await request(app, "POST", `${STOREFRONT_API_BASE}/checkout/submit`, {
      lines: [{ productId: "66666666-6666-6666-6666-666666666666", qty: 1, unitPriceMinor: 9900 }],
      customer: {
        firstName: "L", lastName: "L", address: "A", zipCode: "0150",
        city: "Oslo", email: "l@example.com", phone: "99887766",
      },
    });
    assert.equal(res.headers["deprecation"], undefined,
      "v1-svaret skal ikke ha lekket Deprecation-header fra legacy");
    assert.equal(res.headers["sunset"], undefined,
      "v1-svaret skal ikke ha lekket Sunset-header fra legacy");
    assert.equal(res.headers["link"], undefined,
      "v1-svaret skal ikke ha lekket Link-header fra legacy");
    // Men marker-headeren skal være på plass.
    assert.equal(res.headers[FORWARDED_HEADER_LC], "true");
  });

  it("v1 ikke-forwarding-handlere setter IKKE X-Storefront-Forwarded-Through-Legacy", async () => {
    const app = makeApp();
    // /consent skriver direkte til consent_log, og /products er en
    // ren stub — ingen av dem går gjennom callLegacy, så de skal heller
    // ikke markere svaret. Det gir SDK et entydig signal.
    const consentRes = await request(app, "POST", `${STOREFRONT_API_BASE}/consent`, {
      kind: "marketing", granted: true,
    });
    assert.equal(consentRes.headers[FORWARDED_HEADER_LC], undefined,
      "/consent forwarder ikke og skal ikke markeres");

    const productsRes = await request(app, "GET", `${STOREFRONT_API_BASE}/products`);
    assert.equal(productsRes.headers[FORWARDED_HEADER_LC], undefined,
      "/products forwarder ikke og skal ikke markeres");
  });

  it("deprecationWarning hopper over metoder som ikke er listet (POST på read-only mount)", async () => {
    const app = makeApp();
    // /api/articles deprecation-mount er konfigurert som default (kun
    // GET) — POST skal IKKE få headere. Vi mounter en POST-handler ad-hoc
    // for å bekrefte; merk at den må mountes etter at v1 er registrert,
    // men før vi sender requesten.
    app.post("/api/articles", (_req, res) => res.json({ ok: true }));
    const res = await request(app, "POST", "/api/articles", {});
    assert.equal(res.status, 200);
    assert.equal(res.headers["deprecation"], undefined,
      "POST /api/articles skal ikke ha Deprecation siden middleware kun er på GET");
  });
});
