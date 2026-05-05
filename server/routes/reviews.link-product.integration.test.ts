// Task #1068 — End-to-end-test for review-product-linking-flowen.
//
// Task #1057 la til admin-endepunktene + storage-helperne for å
// manuelt knytte en anmeldelse uten `productSlug` mot et katalog-
// produkt. Disse stiene hadde ingen automatisert dekning, og en
// regresjon ville stille re-introdusert problemet de ble bygget for å
// fikse: orphan-anmeldelser som faller ut av storefront-stjernene.
//
// Suiten dekker:
//   1. Pos: en review uten productSlug surfacer i admin-listen med
//      `?missingProductLink=1`, kalle link-product med en gyldig slug
//      setter slug + productLinkReviewed=true, og deretter dukker
//      raden opp i storefront-rating-aggregatet (via
//      `getStorefrontProductBySlug`, som internt kaller
//      `getRatingAggregates`).
//   2. Null-link: link-product med productSlug=null markerer raden
//      som vurdert (productLinkReviewed=true) og fjerner den fra
//      `countReviewsMissingProductLink`-telleren — uten å påvirke
//      storefront-aggregatet.
//   3. Neg: link-product med ukjent slug returnerer 400 og lar raden
//      stå urørt.
//
// Suiten skipper rent hvis DATABASE_URL ikke er satt — samme
// mønster som de andre integrasjonstestene i mappen.

import { describe, it, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import {
  productReviews,
  products as productsTable,
} from "@shared/schema";
import { registerReviewRoutes } from "./reviews";
import {
  getStorefrontProductBySlug,
  _resetRatingAggregateCacheForTests,
} from "../storage/storefront";
import { storage } from "../storage";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const RUN_ID = `t1068-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
let counter = 0;
const nextSlug = (label: string) => `${RUN_ID}-${label}-${counter++}`;

describe("Task #1068 — review-linking-flow ende-til-ende", { skip: SKIP }, () => {
  const createdReviewIds: string[] = [];
  const createdProductIds: string[] = [];

  before(() => {
    if (!process.env.NODE_ENV) process.env.NODE_ENV = "test";
  });

  afterEach(async () => {
    if (createdReviewIds.length > 0) {
      try { await db.delete(productReviews).where(inArray(productReviews.id, createdReviewIds)); } catch { /* ignore */ }
      createdReviewIds.length = 0;
    }
    if (createdProductIds.length > 0) {
      try { await db.delete(productsTable).where(inArray(productsTable.id, createdProductIds)); } catch { /* ignore */ }
      createdProductIds.length = 0;
    }
    // Sørg for at neste test starter med fersk rating-cache, ellers kan
    // en cachet `null` for vår nye slug skjule en ekte aggregat-treff.
    _resetRatingAggregateCacheForTests();
  });

  // -------------------------------------------------------------------------
  // 1) Happy path: missingProductLink-køen → link-product → aggregat.
  // -------------------------------------------------------------------------
  it("link-product med gyldig slug surfacer raden i storefront-aggregatet", async () => {
    const slug = nextSlug("happy");
    const [product] = await db
      .insert(productsTable)
      .values({ name: `Test ${slug}`, slug, status: "active" })
      .returning();
    createdProductIds.push(product.id);

    // Seed en *godkjent* anmeldelse uten productSlug — det er den
    // typen rad Task #1057 ble laget for å rydde opp i (orphan).
    const [review] = await db
      .insert(productReviews)
      .values({
        customerEmail: `${slug}@example.test`,
        customerName: "Test Bruker",
        rating: 5,
        title: "Bra",
        content: "Veldig fornøyd",
        status: "approved",
        productSlug: null,
        productLinkReviewed: false,
      })
      .returning();
    createdReviewIds.push(review.id);

    const app = makeApp();

    // (a) Listen med ?missingProductLink=1 inneholder vår review.
    const listRes = await request(app, "GET", "/api/admin/reviews?missingProductLink=1");
    assert.equal(listRes.status, 200, `forventet 200, fikk ${listRes.status}: ${listRes.rawBody}`);
    const list = listRes.body as Array<{ id: string }>;
    assert.ok(list.some((r) => r.id === review.id), "review skal være i missingProductLink-listen");

    // (b) Telleren reflekterer minst én manglende link (vår).
    const beforeCountRes = await request(app, "GET", "/api/admin/reviews/missing-product-link/count");
    assert.equal(beforeCountRes.status, 200);
    const beforeCount = (beforeCountRes.body as { count: number }).count;
    assert.ok(beforeCount >= 1, `forventet >=1, fikk ${beforeCount}`);

    // (c) Aggregatet har ingen anmeldelser for denne nye sluggen ennå
    // (vi nullstilte cachen i afterEach forrige test, og raden mangler
    // productSlug — så den teller ikke).
    _resetRatingAggregateCacheForTests();
    const beforeAgg = await getStorefrontProductBySlug(slug);
    assert.ok(beforeAgg, "produktet skal kunne hentes som storefront-produkt");
    assert.equal(beforeAgg!.rating, null, "aggregat skal være null før link");

    // (d) Lenk produktet — bruker den ekte storage-helperen via routen.
    const linkRes = await request(app, "POST", `/api/admin/reviews/${review.id}/link-product`, {
      productSlug: slug,
    });
    assert.equal(linkRes.status, 200, `forventet 200, fikk ${linkRes.status}: ${linkRes.rawBody}`);
    const linked = linkRes.body as { id: string; productSlug: string | null; productLinkReviewed: boolean };
    assert.equal(linked.productSlug, slug);
    assert.equal(linked.productLinkReviewed, true);

    // (e) Bekreft i DB at raden faktisk fikk slug + productLinkReviewed.
    const [persisted] = await db.select().from(productReviews).where(eq(productReviews.id, review.id));
    assert.equal(persisted.productSlug, slug);
    assert.equal(persisted.productLinkReviewed, true);

    // (f) Nå skal storefront-aggregatet inkludere reviewen. Routen
    // invaliderer cachen for ny slug, men vi nullstiller for å være
    // helt sikre på at vi leser ferskt fra DB.
    _resetRatingAggregateCacheForTests();
    const afterAgg = await getStorefrontProductBySlug(slug);
    assert.ok(afterAgg, "produktet skal fortsatt kunne hentes");
    assert.ok(afterAgg!.rating, "rating skal nå være satt");
    assert.equal(afterAgg!.rating!.count, 1);
    assert.equal(afterAgg!.rating!.average, 5);

    // (g) Telleren skal ha falt med én etter at vi ryddet opp.
    const afterCount = await storage.countReviewsMissingProductLink();
    assert.ok(afterCount === beforeCount - 1, `forventet ${beforeCount - 1}, fikk ${afterCount}`);
  });

  // -------------------------------------------------------------------------
  // 2) Null-link: markerer som vurdert uten å påvirke aggregatet.
  // -------------------------------------------------------------------------
  it("link-product med productSlug=null fjerner raden fra køen uten å endre aggregatet", async () => {
    const slug = nextSlug("nulllink");
    const [product] = await db
      .insert(productsTable)
      .values({ name: `Test ${slug}`, slug, status: "active" })
      .returning();
    createdProductIds.push(product.id);

    const [review] = await db
      .insert(productReviews)
      .values({
        customerEmail: `${slug}@example.test`,
        customerName: "Null Linker",
        rating: 4,
        title: "Hmm",
        content: "Ikke katalog-relatert",
        status: "approved",
        productSlug: null,
        productLinkReviewed: false,
      })
      .returning();
    createdReviewIds.push(review.id);

    const app = makeApp();

    const beforeCount = await storage.countReviewsMissingProductLink();
    assert.ok(beforeCount >= 1);

    // Aggregat for vår nye slug skal være null både før og etter.
    _resetRatingAggregateCacheForTests();
    const beforeAgg = await getStorefrontProductBySlug(slug);
    assert.equal(beforeAgg?.rating, null);

    const linkRes = await request(app, "POST", `/api/admin/reviews/${review.id}/link-product`, {
      productSlug: null,
    });
    assert.equal(linkRes.status, 200, `forventet 200, fikk ${linkRes.status}: ${linkRes.rawBody}`);
    const linked = linkRes.body as { productSlug: string | null; productLinkReviewed: boolean };
    assert.equal(linked.productSlug, null, "slug skal forbli null");
    assert.equal(linked.productLinkReviewed, true, "raden skal være markert som vurdert");

    const [persisted] = await db.select().from(productReviews).where(eq(productReviews.id, review.id));
    assert.equal(persisted.productSlug, null);
    assert.equal(persisted.productLinkReviewed, true);

    // Telleren skal nå være lavere — raden er ute av køen.
    const afterCount = await storage.countReviewsMissingProductLink();
    assert.equal(afterCount, beforeCount - 1, `forventet ${beforeCount - 1}, fikk ${afterCount}`);

    // Aggregatet skal fortsatt være null — null-linken legger ikke
    // raden inn i noe stjerne-snitt.
    _resetRatingAggregateCacheForTests();
    const afterAgg = await getStorefrontProductBySlug(slug);
    assert.equal(afterAgg?.rating, null, "aggregat skal være urørt etter null-link");
  });

  // -------------------------------------------------------------------------
  // 3) Negativ: ukjent slug → 400, ingen mutasjon.
  // -------------------------------------------------------------------------
  it("link-product med ukjent slug returnerer 400 og lar raden stå urørt", async () => {
    const [review] = await db
      .insert(productReviews)
      .values({
        customerEmail: `${nextSlug("neg")}@example.test`,
        customerName: "Neg Test",
        rating: 3,
        title: "Test",
        content: "Test",
        status: "approved",
        productSlug: null,
        productLinkReviewed: false,
      })
      .returning();
    createdReviewIds.push(review.id);

    const app = makeApp();

    const bogusSlug = `does-not-exist-${RUN_ID}`;
    const linkRes = await request(app, "POST", `/api/admin/reviews/${review.id}/link-product`, {
      productSlug: bogusSlug,
    });
    assert.equal(linkRes.status, 400, `forventet 400, fikk ${linkRes.status}: ${linkRes.rawBody}`);
    const errBody = linkRes.body as { error: string; slug?: string };
    assert.ok(errBody.error && errBody.error.length > 0, "skal ha error-melding");

    // Raden skal være helt uendret — ingen slug, ingen reviewed-markering.
    const [persisted] = await db.select().from(productReviews).where(eq(productReviews.id, review.id));
    assert.equal(persisted.productSlug, null, "productSlug skal forbli null");
    assert.equal(persisted.productLinkReviewed, false, "productLinkReviewed skal forbli false");
  });
});

// ---------------------------------------------------------------------------
// App-fabrikk: minimal Express + admin-session så requireAdmin slipper
// gjennom uten ekte auth-pipeline (samme mønster som
// `income-forecast.integration.test.ts`).
// ---------------------------------------------------------------------------
function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-1068",
      role: "superadmin",
      frontId: null,
    };
    next();
  });
  registerReviewRoutes(app);
  return app;
}

interface JsonResponse {
  status: number;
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
      const headers: Record<string, string> = {};
      if (data) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(data));
      }
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res: import("http").IncomingMessage) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            const text = Buffer.concat(chunks).toString("utf8");
            let parsed: unknown = text;
            try { parsed = JSON.parse(text); } catch { /* keep raw text */ }
            resolve({ status: res.statusCode ?? 0, body: parsed, rawBody: text });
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
