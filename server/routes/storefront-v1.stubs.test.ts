// Task #610 — Tester for V1-rutene som tidligere returnerte
// stub-svar (`/products`, `/products/:slug`, `/landing/:slug`,
// `/reviews`). Vi verifiserer både den tomme og en populerte
// dataset-stien for hver, samt at responsen matcher kontrakten i
// `shared/contracts/storefront-v1`.
//
// Vi monterer kun `registerStorefrontV1Routes` mot en minimal Express-
// app og stubber `storage.getStorefront*`-metodene direkte. Det gir
// en rask, deterministisk dekning uten å boote DB-stack og uten å
// duplisere forwarding-test-harnessen i `storefront-v1.integration.test.ts`.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { registerStorefrontV1Routes } from "./storefront-v1";
import { storage } from "../storage";
import { db } from "../db";
import {
  STOREFRONT_API_BASE,
  productListResponse,
  product as productSchema,
  reviewListResponse,
  landingPage as landingPageSchema,
} from "@shared/contracts/storefront-v1";

const TEST_FRONT = {
  id: "front-test-uuid-0001",
  slug: "test-front",
  name: "Test Front",
  isDefault: true,
  isActive: true,
};

// --- Storage-stubs ---------------------------------------------------

interface SavedStorage {
  getStorefrontProducts?: typeof storage.getStorefrontProducts;
  getStorefrontProductBySlug?: typeof storage.getStorefrontProductBySlug;
  getStorefrontLandingPageBySlug?: typeof storage.getStorefrontLandingPageBySlug;
  getStorefrontReviews?: typeof storage.getStorefrontReviews;
}
const saved: SavedStorage = {};

function setStorage<K extends keyof SavedStorage>(name: K, fn: SavedStorage[K]): void {
  (storage as unknown as Record<string, unknown>)[name] = fn as unknown;
}

function snapshotStorage(): void {
  saved.getStorefrontProducts = storage.getStorefrontProducts;
  saved.getStorefrontProductBySlug = storage.getStorefrontProductBySlug;
  saved.getStorefrontLandingPageBySlug = storage.getStorefrontLandingPageBySlug;
  saved.getStorefrontReviews = storage.getStorefrontReviews;
}

function restoreStorage(): void {
  if (saved.getStorefrontProducts) storage.getStorefrontProducts = saved.getStorefrontProducts;
  if (saved.getStorefrontProductBySlug) storage.getStorefrontProductBySlug = saved.getStorefrontProductBySlug;
  if (saved.getStorefrontLandingPageBySlug) storage.getStorefrontLandingPageBySlug = saved.getStorefrontLandingPageBySlug;
  if (saved.getStorefrontReviews) storage.getStorefrontReviews = saved.getStorefrontReviews;
}

// --- DB-stub ---------------------------------------------------------
//
// `requireFrontFeature("reviews")`-middleware kaller indirekte
// `loadFrontFlags(frontId)` som leser `front_features`-tabellen.
// Vi stubber kun `db.select` til en chainable som leverer [] for ALLE
// tabeller — siden `reviews` har `defaultEnabled: true` faller gaten
// tilbake på defaulten og slipper request gjennom. De andre rutene
// vi tester kaller ikke db direkte fordi storage-metodene er stubbet.
//
// Drizzle's chainable type er bredt og varierer per metode. Vi
// modellerer minste fellesnevner her: et objekt som er `PromiseLike`
// av en rad-liste OG som har et fast sett "chain"-metoder som hver
// returnerer samme type. Det dekker alle kallene `loadFrontFlags`
// gjør og lar oss unngå `any`.

type Row = Record<string, unknown>;
type EmptyRows = Row[];

interface SelectChain extends PromiseLike<EmptyRows> {
  where: (..._args: unknown[]) => SelectChain;
  orderBy: (..._args: unknown[]) => SelectChain;
  limit: (..._args: unknown[]) => SelectChain;
  offset: (..._args: unknown[]) => SelectChain;
  innerJoin: (..._args: unknown[]) => SelectChain;
  leftJoin: (..._args: unknown[]) => SelectChain;
  groupBy: (..._args: unknown[]) => SelectChain;
  having: (..._args: unknown[]) => SelectChain;
  for: (..._args: unknown[]) => SelectChain;
  catch: <U>(reject?: (reason: unknown) => U | PromiseLike<U>) => Promise<EmptyRows | U>;
  finally: (cb?: () => void) => Promise<EmptyRows>;
  execute: () => Promise<EmptyRows>;
}

function makeEmptyChain(): SelectChain {
  const settled: Promise<EmptyRows> = Promise.resolve<EmptyRows>([]);
  const chain: SelectChain = {
    where: () => makeEmptyChain(),
    orderBy: () => makeEmptyChain(),
    limit: () => makeEmptyChain(),
    offset: () => makeEmptyChain(),
    innerJoin: () => makeEmptyChain(),
    leftJoin: () => makeEmptyChain(),
    groupBy: () => makeEmptyChain(),
    having: () => makeEmptyChain(),
    for: () => makeEmptyChain(),
    then: <T1 = EmptyRows, T2 = never>(
      onfulfilled?: ((value: EmptyRows) => T1 | PromiseLike<T1>) | null,
      onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
    ): Promise<T1 | T2> => settled.then(onfulfilled, onrejected),
    catch: <U>(reject?: (reason: unknown) => U | PromiseLike<U>) =>
      settled.catch(reject ?? ((e) => { throw e; })),
    finally: (cb?: () => void) => settled.finally(cb),
    execute: () => settled,
  };
  return chain;
}

interface SelectBuilder {
  from: (_t: unknown) => SelectChain;
}
type SelectFn = (cols?: unknown) => SelectBuilder;

let savedDbSelect: typeof db.select | undefined;

function stubDb(): void {
  savedDbSelect = db.select;
  const stub: SelectFn = (_cols?: unknown) => ({
    from: (_t: unknown): SelectChain => makeEmptyChain(),
  });
  // Drizzle's `db.select` har en intern overload-type som ikke kan
  // uttrykkes uten å gjenskape hele db-typen. Vi setter via et minimalt
  // strukturelt cast (samme som den eksisterende
  // storefront-v1.integration.test.ts gjør) — ikke `any`.
  (db as unknown as { select: SelectFn }).select = stub;
}

function restoreDb(): void {
  if (savedDbSelect) db.select = savedDbSelect;
}

// --- App-fabrikk -----------------------------------------------------

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.set("trust proxy", true);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { front?: unknown }).front = { front: TEST_FRONT, source: "test" };
    next();
  });
  registerStorefrontV1Routes(app);
  return app;
}

interface JsonResponse { status: number; body: unknown; rawBody: string }

async function get(app: express.Express, path: string): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request(
        { host: "127.0.0.1", port, path, method: "GET", headers: { "X-Forwarded-For": "10.9.9.9" } },
        (res) => {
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
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
      req.end();
    });
  });
}

// --- Tester ----------------------------------------------------------

describe("storefront-v1 — ekte data fra storage (Task #610)", () => {
  before(() => { snapshotStorage(); stubDb(); });
  after(() => { restoreStorage(); restoreDb(); });
  beforeEach(() => {
    // Default: tom datasets — hver test overstyrer hva den trenger.
    setStorage("getStorefrontProducts", async () => []);
    setStorage("getStorefrontProductBySlug", async () => undefined);
    setStorage("getStorefrontLandingPageBySlug", async () => undefined);
    setStorage("getStorefrontReviews", async () => ({ reviews: [], total: 0, averageRating: 0 }));
  });

  // ---- /products --------------------------------------------------

  it("GET /products returnerer tom liste når storage ikke har produkter", async () => {
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/products`);
    assert.equal(res.status, 200);
    const parsed = productListResponse.safeParse(res.body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.deepEqual(parsed.data.products, []);
    assert.equal(parsed.data.total, 0);
  });

  it("GET /products mapper storage-rader til kontrakt-shape med riktig pris og lager", async () => {
    setStorage("getStorefrontProducts", async () => [
      {
        id: "11111111-1111-1111-1111-111111111111",
        slug: "betakaroten",
        name: "Betakaroten",
        description: "Ditt Produkt-helt",
        status: "active",
        priceMinor: 24900,
        comparePriceMinor: 39900,
        inStock: true,
        // Task #622 — produkt uten godkjente anmeldelser → null.
        rating: null,
      },
      {
        id: "22222222-2222-2222-2222-222222222222",
        slug: "kollagen",
        name: "Kollagen",
        description: null,
        status: "active",
        priceMinor: 19900,
        comparePriceMinor: null,
        inStock: false,
        // Task #622 — produkt med aggregat → kontrakten godtar
        // {average,count} og fronten viser stjerner.
        rating: { average: 4.5, count: 12 },
      },
    ]);
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/products`);
    assert.equal(res.status, 200);
    const parsed = productListResponse.safeParse(res.body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.equal(parsed.data.total, 2);
    const [p1, p2] = parsed.data.products;
    assert.equal(p1.slug, "betakaroten");
    assert.equal(p1.priceMinor, 24900);
    assert.equal(p1.comparePriceMinor, 39900);
    assert.equal(p1.currency, "NOK");
    assert.equal(p1.inStock, true);
    assert.equal(p1.imageUrl, null);
    assert.equal(p1.rating, null);
    assert.equal(p2.inStock, false);
    assert.equal(p2.comparePriceMinor, null);
    assert.equal(p2.shortDescription, null);
    // Task #622 — kontrakts-shape for rating når aggregat finnes.
    assert.deepEqual(p2.rating, { average: 4.5, count: 12 });
  });

  // Task #1706 — eksplisitt subscription_discount_percent overstyrer
  // compare-pris-avledningen i `deriveSubscriptionVm`. Listen og
  // single-product-routen skal bruke samme regel.
  it("GET /products bruker eksplisitt subscriptionDiscountPercent når satt", async () => {
    setStorage("getStorefrontProducts", async () => [
      {
        id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        slug: "med-eksplisitt",
        name: "Med eksplisitt",
        description: null,
        status: "active",
        priceMinor: 24900,
        comparePriceMinor: null, // ingen compare → uten override hadde vi fått null
        subscriptionDiscountPercent: 25,
        inStock: true,
        rating: null,
      },
      {
        id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        slug: "uten-eksplisitt",
        name: "Uten eksplisitt",
        description: null,
        status: "active",
        priceMinor: 24900,
        comparePriceMinor: 39900, // ~38%
        subscriptionDiscountPercent: null,
        inStock: true,
        rating: null,
      },
    ]);
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/products`);
    assert.equal(res.status, 200);
    const parsed = productListResponse.safeParse(res.body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    const explicit = parsed.data.products.find((p) => p.slug === "med-eksplisitt");
    const derived = parsed.data.products.find((p) => p.slug === "uten-eksplisitt");
    assert.ok(explicit && derived);
    assert.equal(explicit.subscription?.discountPercent, 25);
    assert.equal(explicit.subscription?.cadenceLabel, "hver måned");
    // Compare-pris-avledning uberørt for produkt uten eksplisitt verdi.
    assert.equal(derived.subscription?.discountPercent, 38);
  });

  // ---- /products/:slug --------------------------------------------

  it("GET /products/:slug gir 404 når produktet ikke finnes", async () => {
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/products/finnes-ikke`);
    assert.equal(res.status, 404);
    assert.equal((res.body as { error: string }).error, "product_not_found");
  });

  it("GET /products/:slug returnerer enkeltprodukt etter slug", async () => {
    setStorage("getStorefrontProductBySlug", async (slug: string) => ({
      id: "33333333-3333-3333-3333-333333333333",
      slug,
      name: "Ditt Produkt",
      description: "Den ekte selvbruning",
      status: "active",
      priceMinor: 49900,
      comparePriceMinor: 59900,
      inStock: true,
      // Task #622 — single-product detalje med eksempel-aggregat.
      rating: { average: 4.8, count: 33 },
    }));
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/products/royal-tan`);
    assert.equal(res.status, 200);
    const parsed = productSchema.safeParse(res.body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.equal(parsed.data.slug, "royal-tan");
    assert.equal(parsed.data.priceMinor, 49900);
    assert.equal(parsed.data.comparePriceMinor, 59900);
    assert.equal(parsed.data.inStock, true);
    assert.equal(parsed.data.imageUrl, null);
    // Task #622 — rating videresendes fra storage til kontrakt-shape.
    assert.deepEqual(parsed.data.rating, { average: 4.8, count: 33 });
  });

  // Task #1431 — kontrakten må propagere `kind` og `posterUrl` (og
  // `frameCount` for spin360) for hvert galleri-element. En regresjon
  // her ville fått fronten til å falle tilbake til ren `<img>` for
  // video/spin360, eller miste poster-thumbnailen i thumb-stripen.
  it("GET /products/:slug returnerer kind og posterUrl for video/spin360 i galleriet", async () => {
    setStorage("getStorefrontProductBySlug", async (slug: string) => ({
      id: "44444444-4444-4444-4444-444444444444",
      slug,
      name: "Ditt Produkt",
      description: null,
      status: "active",
      priceMinor: 49900,
      comparePriceMinor: null,
      inStock: true,
      imageUrl: "https://cdn.test/hero.jpg",
      imageAlt: "Hero",
      gallery: [
        { url: "https://cdn.test/hero.jpg", alt: "Hero", kind: "image", posterUrl: null, frameCount: null },
        { url: "https://cdn.test/clip.mp4", alt: "Klipp", kind: "video", posterUrl: "https://cdn.test/clip-poster.jpg", frameCount: null },
        { url: "https://cdn.test/spin.jpg", alt: "Spin", kind: "spin360", posterUrl: "https://cdn.test/spin-poster.jpg", frameCount: 36 },
      ],
      rating: null,
    } as unknown as Awaited<ReturnType<typeof storage.getStorefrontProductBySlug>>));
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/products/royal-tan`);
    assert.equal(res.status, 200);
    const parsed = productSchema.safeParse(res.body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.equal(parsed.data.gallery.length, 3);
    const [g0, g1, g2] = parsed.data.gallery;
    assert.equal(g0.kind, "image");
    assert.equal(g0.posterUrl ?? null, null);
    assert.equal(g1.kind, "video");
    assert.equal(g1.posterUrl, "https://cdn.test/clip-poster.jpg");
    assert.equal(g2.kind, "spin360");
    assert.equal(g2.posterUrl, "https://cdn.test/spin-poster.jpg");
    assert.equal(g2.frameCount, 36);
  });

  // ---- /landing/:slug ---------------------------------------------

  it("GET /landing/:slug gir 404 når kampanjen ikke finnes", async () => {
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/landing/finnes-ikke`);
    assert.equal(res.status, 404);
    assert.equal((res.body as { error: string }).error, "landing_page_not_found");
  });

  it("GET /landing/:slug returnerer hero-blokk og SEO bygd fra kampanjen", async () => {
    setStorage("getStorefrontLandingPageBySlug", async (slug: string) => ({
      slug,
      title: "Ditt Produkt – sommerkampanje",
      blocks: [
        {
          kind: "hero",
          props: {
            title: "Ditt Produkt – sommerkampanje",
            subtitle: "Få bronsen i 7 dager",
            ctaLabel: "Bestill nå",
            priceText: "199 kr/mnd",
            cycleText: "Månedlig",
            terms: "Kan sies opp når som helst",
            campaignSlug: slug,
            additionalUrls: [{ url: "/lp/royal-tan", label: "Hovedlanding", isDefault: true }],
          },
        },
      ],
      seo: {
        metaTitle: "Ditt Produkt – sommerkampanje",
        metaDescription: "Få bronsen i 7 dager",
        ogImage: null,
      },
    }));
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/landing/royal-tan`);
    assert.equal(res.status, 200);
    const parsed = landingPageSchema.safeParse(res.body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.equal(parsed.data.slug, "royal-tan");
    assert.equal(parsed.data.blocks[0].kind, "hero");
    assert.equal((parsed.data.blocks[0].props as { title: string }).title, "Ditt Produkt – sommerkampanje");
    assert.equal(parsed.data.seo.metaDescription, "Få bronsen i 7 dager");
  });

  it("GET /landing/:slug returnerer multi-blokk landings-side og dedikert SEO (Task #623)", async () => {
    // Når storage rapporterer flere persistente blokker (hero + features
    // + faq + cta) skal routen sende dem uendret videre, og SEO-feltene
    // skal speile dedikerte meta-kolonner — ikke heroTitle/heroSubtitle.
    setStorage("getStorefrontLandingPageBySlug", async (slug: string) => ({
      slug,
      title: "Ditt Produkt – sommerkampanje",
      blocks: [
        {
          kind: "hero",
          props: { title: "Ditt Produkt – Sommer", ctaLabel: "Bestill", ctaHref: "/bestill" },
        },
        {
          kind: "features",
          props: {
            heading: "Derfor Ditt Produkt",
            items: [
              { title: "Naturlig", body: "COSMOS-sertifisert" },
              { title: "Rask effekt", body: "Synlig på 7 dager" },
            ],
          },
        },
        {
          kind: "faq",
          props: {
            heading: "Vanlige spørsmål",
            items: [{ question: "Hvor lenge varer effekten?", answer: "5-7 dager." }],
          },
        },
        {
          kind: "cta",
          props: { heading: "Klar?", ctaLabel: "Bestill nå", ctaHref: "/bestill" },
        },
      ],
      seo: {
        metaTitle: "Ditt Produkt sommerkampanje – COSMOS-sertifisert selvbruning",
        metaDescription: "Få bronsen på 7 dager. Bestill abonnement og spar 30%.",
        ogImage: "https://cdn.example.com/og/royal-tan-sommer.jpg",
      },
    }));
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/landing/royal-tan-sommer`);
    assert.equal(res.status, 200);
    const parsed = landingPageSchema.safeParse(res.body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.equal(parsed.data.blocks.length, 4);
    assert.deepEqual(parsed.data.blocks.map((b) => b.kind), ["hero", "features", "faq", "cta"]);
    assert.equal(
      (parsed.data.blocks[1].props as { heading: string }).heading,
      "Derfor Ditt Produkt",
    );
    assert.equal(parsed.data.seo.metaTitle, "Ditt Produkt sommerkampanje – COSMOS-sertifisert selvbruning");
    assert.equal(parsed.data.seo.ogImage, "https://cdn.example.com/og/royal-tan-sommer.jpg");
  });

  // ---- /reviews ---------------------------------------------------
  //
  // Ruten er gated på `reviews`-featuren — TEST_FRONT er default-front
  // og storefrontFeatureKeyEnabled returnerer true når det ikke finnes
  // overrides. Hvis den feature-gaten ikke slipper gjennom her, vil
  // testen fanges av førstebracket og vi får en tydelig feilmelding.

  it("GET /reviews returnerer tom liste og snitt 0 når storage er tom", async () => {
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/reviews`);
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);
    const parsed = reviewListResponse.safeParse(res.body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.deepEqual(parsed.data.reviews, []);
    assert.equal(parsed.data.total, 0);
    assert.equal(parsed.data.averageRating, 0);
  });

  it("GET /reviews mapper storage-rader til kontrakt-shape og inkluderer snitt", async () => {
    setStorage("getStorefrontReviews", async () => ({
      reviews: [
        {
          id: "rev-1",
          customerName: "Kari N.",
          rating: 5,
          title: "Kjempegod",
          body: "Fungerer perfekt for meg.",
          isVerifiedBuyer: true,
          publishedAt: "2026-04-15T10:00:00.000Z",
        },
        {
          id: "rev-2",
          customerName: "Per H.",
          rating: 4,
          title: null,
          body: "Bra, men kunne vært bedre.",
          isVerifiedBuyer: false,
          publishedAt: "2026-03-12T08:30:00.000Z",
        },
      ],
      total: 2,
      averageRating: 4.5,
    }));
    const app = makeApp();
    const res = await get(app, `${STOREFRONT_API_BASE}/reviews`);
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${res.rawBody}`);
    const parsed = reviewListResponse.safeParse(res.body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.equal(parsed.data.total, 2);
    assert.equal(parsed.data.averageRating, 4.5);
    assert.equal(parsed.data.reviews[0].id, "rev-1");
    assert.equal(parsed.data.reviews[1].title, null);
    assert.equal(parsed.data.reviews[1].isVerifiedBuyer, false);
  });
});
