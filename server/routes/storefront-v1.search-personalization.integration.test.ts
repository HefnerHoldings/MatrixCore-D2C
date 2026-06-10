// Task #2059 — End-to-end-test for SS-6 søke-personalisering.
//
// SS-6-tjenestene har enhetstester for AB-determinisme, språk-deteksjon,
// personaliserings-clamp og bot-vindu (`search-ss6.test.ts`), men de
// rører ikke selve søke-routen. Denne integrasjonstesten setter opp et
// aktivt AB-eksperiment, et test-produkt og en kunde med RFM-segment,
// og kaller `/api/storefront/v1/search` for å verifisere at:
//
//   1) `personalization.abVariant` returneres som `<expId>::<variantKey>`
//      når visitor er med i eksperimentet (trafficSplit=100).
//   2) Samme visitor får samme variant ved gjentatte kall (deterministisk
//      tildeling — ingen sticky-state-bug i route-laget).
//   3) En visitor som er flagget i `search_bot_flags` får verken
//      `abVariant` eller `personalized=true` (bot-fall-back fungerer
//      end-to-end gjennom routen, ikke bare i tjenesten).
//   4) En kunde i RFM-segmentet "Champions" får `personalized=true`
//      (re-rank skjer faktisk fra tjenesten gjennom routen).

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { sql } from "drizzle-orm";

import { registerStorefrontV1Routes } from "./storefront-v1";
import { STOREFRONT_API_BASE, searchResponse } from "@shared/contracts/storefront-v1";
import { db } from "../db";
import { products } from "@shared/schema/intelligence";
import { customers } from "@shared/schema/orders";
import { searchAbExperiments } from "@shared/schema/admin-modules";
import { frontProducts } from "@shared/schema/mcp";
import { ensureStorefrontSearchInfra } from "../services/storefront-search-ensure";
import {
  ensureSearchAbExperimentsTable,
  _resetSearchAbCacheForTests,
} from "../services/search-ab-experiments";
import { _resetBotDetectionForTests } from "../services/search-bot-detection";

const FRONT = {
  id: "front-search-pers-test",
  slug: "royal-tan",
  name: "Ditt Produkt",
  isDefault: true,
  isActive: true,
};

const TEST_TAG = "ss6-e2e-2059";
const PRODUCT_SLUG = `${TEST_TAG}-solbriller`;
const PRODUCT_NAME = `${TEST_TAG} Solbriller Premium`;
const CUSTOMER_EMAIL = `${TEST_TAG}-champion@test.local`;
const VISITOR_NORMAL = `${TEST_TAG}-visitor-normal-32chars-aaaaa`;
const VISITOR_BOT = `${TEST_TAG}-visitor-bot-32chars-bbbbbbbbb`;
const EXP_NAME = `${TEST_TAG}-experiment`;

interface TestState {
  productId: string;
  customerId: string;
  experimentId: string;
}

function makeApp(opts: { visitorId?: string | null; customerId?: string | null }): express.Express {
  const app = express();
  app.use(express.json());
  app.set("trust proxy", true);
  // Stub front-context (samme mønster som referral-card-testen).
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { front?: unknown }).front = { front: FRONT, source: "test" };
    // Stub session m/visitorId + customerId så søke-routen plukker dem opp.
    (req as Request & { session?: unknown }).session = {
      visitorId: opts.visitorId ?? undefined,
      customerId: opts.customerId ?? undefined,
    };
    (req as Request & { sessionID?: string }).sessionID = `test-${opts.visitorId ?? "anon"}`;
    next();
  });
  registerStorefrontV1Routes(app);
  return app;
}

interface RawResponse { status: number; body: string }

function request(app: express.Express, path: string): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request(
        { host: "127.0.0.1", port, path, method: "GET", headers: { host: "shop.example.com" } },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") });
          });
          res.on("error", (err) => { server.close(); reject(err); });
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
      req.end();
    });
  });
}

async function setup(): Promise<TestState> {
  await ensureStorefrontSearchInfra();
  await ensureSearchAbExperimentsTable();

  // Idempotent cleanup fra evt. forrige run.
  await db.execute(sql`DELETE FROM search_bot_flags WHERE visitor_hash IN (${VISITOR_NORMAL}, ${VISITOR_BOT})`);
  await db.execute(sql`DELETE FROM search_ab_experiments WHERE name = ${EXP_NAME}`);
  await db.execute(sql`DELETE FROM products WHERE slug = ${PRODUCT_SLUG}`);
  await db.execute(sql`DELETE FROM customers WHERE email = ${CUSTOMER_EMAIL}`);

  const [product] = await db.insert(products).values({
    name: PRODUCT_NAME,
    slug: PRODUCT_SLUG,
    description: "Premium solbriller for sterk sol og lyse strender.",
    status: "active",
    searchTerms: "solbriller sol uv premium",
  }).returning({ id: products.id });

  // Knytt produktet til fronten — søke-routen INNER JOIN-er front_products
  // når frontId er satt, ellers blir produktet filtrert vekk og
  // `maybeRerankAndAssign` får 0 produkter og returnerer tom AB-meta.
  await db.insert(frontProducts).values({ frontId: FRONT.id, productId: product.id }).onConflictDoNothing();

  const [customer] = await db.insert(customers).values({
    email: CUSTOMER_EMAIL,
    firstName: "Champion",
    lastName: "Tester",
    rfmSegment: "Champions",
  }).returning({ id: customers.id });

  // AB-eksperiment: trafficSplit=100 → alle visitors er med. To
  // varianter kreves av Zod-skjemaet, og minst én må hete `control`.
  // `personalized_high` setter weights.personalized > 0 så søke-routen
  // faktisk forsøker re-rank for den varianten.
  const [exp] = await db.insert(searchAbExperiments).values({
    frontId: FRONT.id,
    name: EXP_NAME,
    description: "Task #2059 e2e",
    variants: [
      { key: "control", label: "Kontroll", weights: { personalized: 0 } },
      { key: "personalized_high", label: "Personalisert", weights: { personalized: 1 } },
    ],
    trafficSplit: 100,
    status: "active",
  }).returning({ id: searchAbExperiments.id });

  _resetSearchAbCacheForTests();
  _resetBotDetectionForTests();

  return { productId: product.id, customerId: customer.id, experimentId: exp.id };
}

async function teardown(state: TestState): Promise<void> {
  try {
    await db.execute(sql`DELETE FROM search_bot_flags WHERE visitor_hash IN (${VISITOR_NORMAL}, ${VISITOR_BOT})`);
    await db.execute(sql`DELETE FROM search_ab_experiments WHERE id = ${state.experimentId}`);
    await db.execute(sql`DELETE FROM products WHERE id = ${state.productId}`);
    await db.execute(sql`DELETE FROM customers WHERE id = ${state.customerId}`);
  } finally {
    _resetSearchAbCacheForTests();
    _resetBotDetectionForTests();
  }
}

describe("SS-6 søke-personalisering end-to-end (Task #2059)", () => {
  let state: TestState;

  before(async () => { state = await setup(); });
  after(async () => { await teardown(state); });

  it("returnerer abVariant '<expId>::<variantKey>' for en visitor i eksperimentet", async () => {
    const app = makeApp({ visitorId: VISITOR_NORMAL });
    const res = await request(app, `${STOREFRONT_API_BASE}/search?q=solbriller`);
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status} body=${res.body.slice(0, 200)}`);
    const parsed = searchResponse.safeParse(JSON.parse(res.body));
    assert.ok(parsed.success, `Brøt search-response-kontrakt: ${JSON.stringify(parsed.success ? null : parsed.error.issues)}`);
    const personalization = parsed.data.personalization;
    assert.ok(personalization, "Forventet personalization-meta i responsen");
    assert.equal(personalization.abExperimentId, state.experimentId);
    assert.ok(personalization.abVariant, "Forventet abVariant-tag");
    assert.match(personalization.abVariant!, new RegExp(`^${state.experimentId}::(control|personalized_high)$`));
    // Test-produktet skal være blant treffene (validerer at FTS-stien faktisk traff).
    assert.ok(parsed.data.products.some((p) => p.slug === PRODUCT_SLUG), "Forventet test-produktet i søkeresultatene");
  });

  it("er deterministisk: samme visitorId gir samme variant ved gjentatte kall", async () => {
    const app = makeApp({ visitorId: VISITOR_NORMAL });
    const a = JSON.parse((await request(app, `${STOREFRONT_API_BASE}/search?q=solbriller`)).body);
    const b = JSON.parse((await request(app, `${STOREFRONT_API_BASE}/search?q=solbriller`)).body);
    const c = JSON.parse((await request(app, `${STOREFRONT_API_BASE}/search?q=solbriller`)).body);
    assert.equal(a.personalization.abVariant, b.personalization.abVariant);
    assert.equal(b.personalization.abVariant, c.personalization.abVariant);
    assert.equal(a.personalization.abExperimentId, state.experimentId);
  });

  it("fordeler trafikk på begge varianter for forskjellige visitors (verifiserer wiring til assignAbVariant)", async () => {
    // Sanity: hash-tildelingen treffer begge varianter når vi kaster
    // mange visitors mot routen — bekrefter at variant-pickingen ikke
    // henger fast på én verdi i selve route-laget.
    const seen = new Set<string>();
    for (let i = 0; i < 40 && seen.size < 2; i++) {
      const visitor = `${TEST_TAG}-spread-visitor-${i}-padded-xyzab`;
      const app = makeApp({ visitorId: visitor });
      const body = JSON.parse((await request(app, `${STOREFRONT_API_BASE}/search?q=solbriller`)).body);
      const tag = body.personalization?.abVariant;
      if (typeof tag === "string") seen.add(tag.split("::")[1] ?? "");
    }
    assert.ok(seen.has("control"), "Forventet at minst én visitor traff control-varianten");
    assert.ok(seen.has("personalized_high"), "Forventet at minst én visitor traff personalized_high-varianten");
  });

  it("Champions-kunde med personalized_high-variant får personalized=true (Task #2069)", async () => {
    // Reproduserer fix-en for Task #2069: før fixen blokkerte
    // `malformed array literal: "<uuid>"` re-rank-spørringen, så
    // `personalized` ble aldri satt til true selv for kunder med
    // RFM-segment "Champions" som traff `personalized_high`-varianten.
    // Vi finner en visitor som AB-tildelingen sender til
    // `personalized_high`, attacher Champions-kunden og verifiserer at
    // personalization.personalized === true i søke-responsen.
    let hit: { visitor: string; body: any } | null = null;
    for (let i = 0; i < 80; i++) {
      const visitor = `${TEST_TAG}-champ-visitor-${i}-padded-xyzab`;
      const probeApp = makeApp({ visitorId: visitor, customerId: state.customerId });
      const body = JSON.parse((await request(probeApp, `${STOREFRONT_API_BASE}/search?q=solbriller`)).body);
      const variantKey = (body?.personalization?.abVariant as string | undefined)?.split("::")[1];
      if (variantKey === "personalized_high") { hit = { visitor, body }; break; }
    }
    assert.ok(hit, "Forventet å finne minst én visitor som AB-tildeles personalized_high");
    assert.equal(hit!.body.personalization.personalized, true,
      "Champions-kunde med personalized_high-variant skal få re-rangerte resultater (personalized=true)");
  });

  it("bot-flagget visitor får verken abVariant eller re-rank", async () => {
    // Persistér bot-flagg direkte i DB så routen plukker det opp via
    // DB-fallback i `isVisitorFlaggedAsBot`.
    await db.execute(sql`
      INSERT INTO search_bot_flags (front_id, visitor_hash, unique_query_count, window_started_at, reason)
      VALUES (${FRONT.id}, ${VISITOR_BOT}, 60, NOW(), 'query_burst')
      ON CONFLICT DO NOTHING
    `);

    const app = makeApp({ visitorId: VISITOR_BOT, customerId: state.customerId });
    const res = await request(app, `${STOREFRONT_API_BASE}/search?q=solbriller`);
    assert.equal(res.status, 200);
    const body = JSON.parse(res.body);
    assert.ok(body.personalization, "Forventet personalization-meta også for bot");
    assert.equal(body.personalization.abVariant, null,
      "Bot skal ikke få AB-variant-tag (eksperiment-statistikken må holdes ren)");
    assert.equal(body.personalization.abExperimentId, null);
    assert.equal(body.personalization.personalized, false,
      "Bot skal ikke få re-rangert resultatliste");
  });
});
