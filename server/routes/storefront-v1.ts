// Task #487 — Storefront-kontrakt v1: serverside-implementasjon.
//
// Alle ruter under /api/storefront/v1/* lever her. Hver rute:
//   1. Antar at `frontMiddleware` allerede har resolvet `req.front`.
//   2. (Hvis gated) går gjennom `requireFrontFeature(...)`-middlewaren
//      som returnerer 404 m/`feature_disabled` hvis fronten har skrudd
//      av funksjonen.
//   3. Validerer input mot Zod-skjema fra `shared/contracts/storefront-v1.ts`.
//   4. Bygger respons som matcher tilsvarende Zod-skjema.
//
// Implementasjonen er bevisst tynn: den slår opp eksisterende storage-
// funksjoner og remapper til kontrakt-formatet. Alt vi gjør her er
// "skall" rundt eksisterende admin-data.
//
// Når kontrakten endrer seg, lager vi v2 ved siden av — denne filen
// representerer en STABIL grenseflate vi ikke skal bryte.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import crypto from "crypto";
// Vi importerer singleton-instansen, ikke `* as storage` — sistnevnte
// gir kun namespace-eksportene (klassen), ikke selve metodene som er
// klasse-felter på `DatabaseStorage`-instansen.
import { storage } from "../storage";
import { recordConsent } from "../services/consent-log";
import { logger } from "../logger";
import { requireFrontFeature } from "../middleware/storefront-feature";
import {
  STOREFRONT_API_BASE,
  product as productSchema,
  productListResponse,
  category as categorySchema,
  categoryListResponse,
  articleSummary,
  article as articleSchema,
  articleListResponse,
  theme as themeSchema,
  frontCapabilities,
  checkoutDraftRequest,
  checkoutDraftResponse,
  checkoutSubmitRequest,
  checkoutSubmitResponse,
  orderConfirmationResponse,
  reviewListResponse,
  reviewSubmitRequest,
  landingPage as landingPageSchema,
  consentRequest,
  trackingEventRequest,
  cookieBannerConfig,
  portalAuthRequest as portalAuthRequestSchema,
  portalAuthVerify as portalAuthVerifySchema,
  portalCustomer as portalCustomerSchema,
  type ErrorResponse,
} from "@shared/contracts/storefront-v1";
import { listFrontFeatures } from "../services/front-features";
import { STOREFRONT_FEATURE_CATALOG } from "@shared/schema";

const base = STOREFRONT_API_BASE;

function ok<T>(res: Response, schema: z.ZodType<T>, data: T): void {
  // Vi parser ikke i prod (perf), men gjør .safeParse i dev for å fange
  // kontrakt-brudd tidlig.
  if (process.env.NODE_ENV !== "production") {
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      logger.warn("StorefrontV1", "Respons matcher ikke kontrakt", {
        issues: parsed.error.issues.slice(0, 3),
      });
    }
  }
  res.json(data);
}

function badRequest(res: Response, message: string, details?: unknown): void {
  const body: ErrorResponse = { error: "bad_request", message, details };
  res.status(400).json(body);
}

function notFound(res: Response, what = "resource_not_found"): void {
  const body: ErrorResponse = { error: what };
  res.status(404).json(body);
}

function frontIdOf(req: Request): string | null {
  return req.front?.front?.id ?? null;
}

function frontSlugOf(req: Request): string {
  return req.front?.front?.slug ?? "default";
}

// ---------------------------------------------------------------------
// Mappings — admin-modeller → kontrakt-modeller
// ---------------------------------------------------------------------

interface AnyArticle {
  id: string;
  slug: string;
  title: string;
  excerpt?: string | null;
  metaDescription?: string | null;
  content?: string | null;
  publishedAt?: Date | string | null;
  featuredImage?: string | null;
  featuredImageAlt?: string | null;
  category?: { slug: string; name: string } | null;
}

function mapArticleSummary(a: AnyArticle) {
  return {
    id: a.id,
    slug: a.slug,
    title: a.title,
    excerpt: a.excerpt ?? a.metaDescription ?? null,
    publishedAt: a.publishedAt ? new Date(a.publishedAt).toISOString() : null,
    featuredImageUrl: a.featuredImage ?? null,
    featuredImageAlt: a.featuredImageAlt ?? null,
  };
}

function mapArticleFull(a: AnyArticle) {
  return {
    ...mapArticleSummary(a),
    contentHtml: a.content ?? "",
    category: a.category ?? null,
  };
}

interface AnyCategory {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  parentId?: string | null;
  template?: string | null;
  ogImage?: string | null;
}

function mapCategory(c: AnyCategory) {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    description: c.description ?? null,
    parentId: c.parentId ?? null,
    template: c.template ?? null,
    ogImage: c.ogImage ?? null,
  };
}

// ---------------------------------------------------------------------
// Internal forwarding — Task #527 (+ Task #566)
// ---------------------------------------------------------------------
//
// `callLegacy` re-dispatcher en innkommende request gjennom samme
// express-app, men mot et legacy-endepunkt og med en ny body. Vi fanger
// responsen i et fake `Response`-objekt, returnerer den og lar v1-handler
// transformere/relay-e til den ekte responsen.
//
// Dette lar oss gjenbruke 100 % av legacy-logikken (rate-limit, fraud,
// session-håndtering) uten å duplisere store handler-funksjoner. Alle
// app-level middleware (body-parser, frontMiddleware, session) er
// idempotent, så et "andre pass" er trygt.
//
// Task #566 — Deprecation-warning forwarding:
//   Legacy-stien har `deprecationWarning`-middleware mountet (se
//   `server/middleware/deprecation.ts` og `server/routes.ts`) som setter
//   `Deprecation: true`, `Sunset: <dato>` og `Link: <…>; rel="successor-version"`
//   på legacy-responsen. Når vi forwarder gjennom callLegacy, fanger
//   det fake `res`-objektet disse headerne, men de ble før hverken
//   relayet til v1-svaret eller stripet. Det er feil i begge retninger:
//
//     - Hvis vi relayet dem ville en SDK-klient som kaller v1 få en
//       `Sunset`-header som peker på samme v1-rute den allerede bruker
//       (v1 IS the successor) — meningsløst og forvirrende.
//     - Hvis vi tier helt om at forwarding skjedde, har SDK-en ingen
//       måte å oppdage at den fortsatt eksekverer legacy-kode på under
//       migreringen. Det gjør det vanskelig å produksjonssette gradvis.
//
//   Løsningen er todelt:
//     (i)  Vi STRIPER `Deprecation`/`Sunset`/`Link` fra den fangede
//          legacy-responsen i `callLegacy` så de aldri ved et uhell
//          kan lekke videre om en handler senere kopierer headers.
//     (ii) Vi setter `X-Storefront-Forwarded-Through-Legacy: true` på
//          v1-responsen i hver forwarding-handler via
//          `markForwardedThroughLegacy(res)`. Det er et stabilt,
//          strukturert signal SDK-en kan logge en advarsel på i
//          migreringsvinduet, uten å forveksle det med legacy-stiens
//          deprecation-headere.

interface LegacyResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

// Headere som settes av `deprecationWarning`-middleware på legacy-stien.
// Disse skal aldri følge med tilbake til v1-kalleren (v1 IS the successor),
// så `callLegacy` fjerner dem fra den fangede responsen.
const LEGACY_DEPRECATION_HEADERS = ["deprecation", "sunset", "link"] as const;

// Header v1 setter på sin egen respons når den har round-tripet
// gjennom legacy. SDK-en kan se etter denne i migreringsvinduet for å
// logge "vi kjører fortsatt deprecated kode bak v1-fasaden".
export const FORWARDED_THROUGH_LEGACY_HEADER = "X-Storefront-Forwarded-Through-Legacy";

function markForwardedThroughLegacy(res: Response): void {
  res.setHeader(FORWARDED_THROUGH_LEGACY_HEADER, "true");
}

function buildFakeResponse(): { res: Response; done: Promise<LegacyResponse> } {
  let status = 200;
  let resolved = false;
  let resolveFn!: (r: LegacyResponse) => void;
  const done = new Promise<LegacyResponse>((resolve) => { resolveFn = resolve; });
  const headers: Record<string, string> = {};
  const finish = (body: unknown): void => {
    if (resolved) return;
    resolved = true;
    resolveFn({ status, body, headers });
  };
  const fake: Record<string, unknown> = {};
  const noop = () => fake;
  Object.assign(fake, {
    get statusCode() { return status; },
    set statusCode(v: number) { status = v; },
    get headersSent() { return resolved; },
    locals: {},
    status(code: number) { status = code; return fake; },
    sendStatus(code: number) { status = code; finish(null); return fake; },
    json(body: unknown) { finish(body); return fake; },
    send(body: unknown) { finish(body); return fake; },
    end(body?: unknown) { finish(body ?? null); return fake; },
    setHeader(k: string, v: string) { headers[k.toLowerCase()] = String(v); return fake; },
    getHeader(k: string) { return headers[k.toLowerCase()]; },
    removeHeader(k: string) { delete headers[k.toLowerCase()]; return fake; },
    set(k: string | Record<string, string>, v?: string) {
      if (typeof k === "object") {
        for (const [kk, vv] of Object.entries(k)) headers[kk.toLowerCase()] = String(vv);
      } else if (v !== undefined) {
        headers[k.toLowerCase()] = String(v);
      }
      return fake;
    },
    header(k: string, v?: string) {
      if (v !== undefined) headers[k.toLowerCase()] = String(v);
      return fake;
    },
    get(k: string) { return headers[k.toLowerCase()]; },
    type: noop,
    vary: noop,
    cookie: noop,
    clearCookie: noop,
    append: noop,
    links: noop,
    location: noop,
    redirect(url: string) { status = 302; headers.location = url; finish(null); return fake; },
    on: noop,
    once: noop,
    off: noop,
    addListener: noop,
    removeListener: noop,
    emit: () => false,
    writeHead(code: number) { status = code; return fake; },
    write: () => true,
    flushHeaders: noop,
  });
  return { res: fake as unknown as Response, done };
}

async function callLegacy(
  app: Express,
  req: Request,
  opts: { url: string; method?: string; body?: unknown },
): Promise<LegacyResponse> {
  const { res: fakeRes, done } = buildFakeResponse();
  // Mutér i stedet for å konstruere en ny Request. Vi MÅ beholde
  // session, cookies, headers og connection — alt trengs av legacy-
  // handlers (særlig portal/auth som regenererer session, og
  // /api/order/create som leser x-forwarded-for).
  req.url = opts.url;
  req.originalUrl = opts.url;
  if (opts.method) req.method = opts.method.toUpperCase();
  if (opts.body !== undefined) req.body = opts.body;
  try {
    (app as unknown as (req: Request, res: Response, next?: (err?: unknown) => void) => void)(
      req,
      fakeRes,
      (err?: unknown) => {
        if (err) {
          (fakeRes as { json: (b: unknown) => unknown }).json({
            error: "internal_forward_failed",
            message: String(err),
          });
        }
      },
    );
  } catch (err) {
    return { status: 500, body: { error: "internal_forward_threw", message: String(err) }, headers: {} };
  }
  const captured = await done;
  // Task #566 — Strip legacy deprecation-headere før de returneres til
  // forwarding-handleren. v1 ER successor-versjonen; det ville være
  // misvisende å la `Sunset`/`Link` peke tilbake på samme rute klienten
  // allerede kaller. Forwarding-handleren markerer i stedet sin egen
  // respons med `X-Storefront-Forwarded-Through-Legacy`.
  for (const h of LEGACY_DEPRECATION_HEADERS) delete captured.headers[h];
  return captured;
}

// ---------------------------------------------------------------------
// Registrering
// ---------------------------------------------------------------------

export function registerStorefrontV1Routes(app: Express): void {
  // -----------------------------------------------------------------
  // (a) Visnings-data
  // -----------------------------------------------------------------

  // GET /products — Lister produkter for fronten.
  //
  // Task #610: erstattet stubben som returnerte tom liste. Vi henter
  // aktive produkter fra `products`-tabellen via `getStorefrontProducts`,
  // som joiner inn pris (productInventory.priceOre / productEconomics)
  // og lagerstatus. Et produkt uten inventory-rad anses tilgjengelig
  // (helperen håndterer fall-back). Bilder er ikke i schemaet enda —
  // returnerer null på imageUrl/imageAlt; rating settes også null på
  // listen for å unngå dyrt aggregat per request (kontrakten tillater
  // det, og /reviews-endepunktet eksponerer det globale snittet).
  app.get(`${base}/products`, async (req, res) => {
    try {
      const limitRaw = Number(req.query.limit ?? 100);
      const limit = Math.max(1, Math.min(200, Number.isFinite(limitRaw) ? limitRaw : 100));
      const rows = await storage.getStorefrontProducts({ limit });
      const productsOut = rows.map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        shortDescription: p.description,
        longDescription: null,
        priceMinor: p.priceMinor,
        comparePriceMinor: p.comparePriceMinor,
        currency: "NOK",
        imageUrl: null,
        imageAlt: null,
        inStock: p.inStock,
        rating: null,
      }));
      res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=60");
      ok(res, productListResponse, { products: productsOut, total: productsOut.length });
    } catch (err) {
      logger.error("StorefrontV1", "GET /products feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // GET /products/:slug — enkeltprodukt. Task #610: erstattet 404-stub
  // med ekte oppslag mot products-tabellen via samme join som listen.
  app.get(`${base}/products/:slug`, async (req, res) => {
    try {
      const product = await storage.getStorefrontProductBySlug(req.params.slug);
      if (!product) return notFound(res, "product_not_found");
      const data = {
        id: product.id,
        slug: product.slug,
        name: product.name,
        shortDescription: product.description,
        longDescription: null,
        priceMinor: product.priceMinor,
        comparePriceMinor: product.comparePriceMinor,
        currency: "NOK",
        imageUrl: null,
        imageAlt: null,
        inStock: product.inStock,
        rating: null,
      };
      res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=60");
      ok(res, productSchema, data);
    } catch (err) {
      logger.error("StorefrontV1", "GET /products/:slug feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // GET /categories — alle synlige kategorier for fronten.
  app.get(`${base}/categories`, async (_req, res) => {
    try {
      const categories = await storage.getCategories();
      const data = { categories: categories.map((c) => mapCategory(c as AnyCategory)) };
      res.set("Cache-Control", "public, max-age=120, stale-while-revalidate=60");
      ok(res, categoryListResponse, data);
    } catch (err) {
      logger.error("StorefrontV1", "GET /categories feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get(`${base}/categories/:slug`, async (req, res) => {
    try {
      const cat = await storage.getCategoryBySlug(req.params.slug);
      if (!cat) return notFound(res, "category_not_found");
      ok(res, categorySchema, mapCategory(cat as AnyCategory));
    } catch (err) {
      logger.error("StorefrontV1", "GET /categories/:slug feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // GET /articles — paginert artikkelliste (publisert).
  app.get(`${base}/articles`, async (req, res) => {
    try {
      const limitRaw = Number(req.query.limit ?? 50);
      const limit = Math.max(1, Math.min(200, Number.isFinite(limitRaw) ? limitRaw : 50));
      const articles = await storage.getArticlesSummary({ status: "published", limit });
      const data = {
        articles: articles.map((a) => mapArticleSummary(a as AnyArticle)),
        total: articles.length,
      };
      res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=60");
      ok(res, articleListResponse, data);
    } catch (err) {
      logger.error("StorefrontV1", "GET /articles feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get(`${base}/articles/:slug`, async (req, res) => {
    try {
      const article = await storage.getArticleBySlug(req.params.slug, true);
      if (!article) return notFound(res, "article_not_found");
      ok(res, articleSchema, mapArticleFull(article as AnyArticle));
    } catch (err) {
      logger.error("StorefrontV1", "GET /articles/:slug feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // GET /theme — frontens branding (logo, farge, fonter).
  app.get(`${base}/theme`, async (req, res) => {
    const f = req.front?.front;
    if (!f) return notFound(res, "front_not_resolved");
    const branding = (f.brandingExtra ?? {}) as Record<string, unknown>;
    const data = {
      frontId: f.id,
      frontSlug: f.slug,
      frontName: f.name,
      primaryColor: f.primaryColor ?? null,
      logoUrl: f.logoUrl ?? null,
      faviconUrl: (branding.faviconUrl as string | undefined) ?? null,
      fonts: (branding.fonts as { heading: string; body: string } | undefined) ?? null,
      brandingExtra: branding,
    };
    res.set("Cache-Control", "public, max-age=300");
    ok(res, themeSchema, data);
  });

  // GET /capabilities — hvilke features er på for fronten.
  // Task #537: returnerer også butikk-spesifikke `disabledMessages` slik at
  // mal-fronten kan vise butikkens egen tekst i stedet for default-banner.
  app.get(`${base}/capabilities`, async (req, res) => {
    const f = req.front?.front;
    if (!f) return notFound(res, "front_not_resolved");
    try {
      const list = await listFrontFeatures(f.id);
      const features: Record<string, boolean> = {};
      const disabledMessages: Record<string, string> = {};
      for (const row of list) {
        features[row.key] = row.isEnabled;
        if (row.disabledMessage && row.disabledMessage.trim().length > 0) {
          disabledMessages[row.key] = row.disabledMessage;
        }
      }
      ok(res, frontCapabilities, {
        frontId: f.id,
        frontSlug: f.slug,
        features,
        disabledMessages,
      });
    } catch (err) {
      logger.error("StorefrontV1", "GET /capabilities feilet", { error: String(err) });
      // Fall tilbake til defaults for å ikke ta ned fronten.
      const features: Record<string, boolean> = {};
      for (const meta of STOREFRONT_FEATURE_CATALOG) features[meta.key] = meta.defaultEnabled;
      ok(res, frontCapabilities, {
        frontId: f.id,
        frontSlug: f.slug,
        features,
        disabledMessages: {},
      });
    }
  });

  // GET /landing/:slug — landings-side for kampanje.
  //
  // Task #610: erstattet 404-stub med ekte oppslag i
  // `subscription_campaigns`. Vi bygger en `hero`-blokk fra kampanjens
  // display-tekst (heroTitle, heroSubtitle, ctaLabel, displayPriceText,
  // termsText) og inkluderer tilknyttede `campaign_landing_pages`-URL-er
  // som `additionalUrls` i hero-props slik at fronten kan referere dem
  // uten å bryte blokk-strukturen.
  app.get(`${base}/landing/:slug`, async (req, res) => {
    try {
      const lp = await storage.getStorefrontLandingPageBySlug(req.params.slug);
      if (!lp) return notFound(res, "landing_page_not_found");
      res.set("Cache-Control", "public, max-age=120, stale-while-revalidate=60");
      ok(res, landingPageSchema, lp);
    } catch (err) {
      logger.error("StorefrontV1", "GET /landing/:slug feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // GET /cookie-banner — CMP-konfig for fronten. Gated på cookie_banner.
  app.get(
    `${base}/cookie-banner`,
    requireFrontFeature("cookie_banner"),
    async (_req, res) => {
      const data = {
        enabled: true,
        position: "bottom" as const,
        acceptAllLabel: "Godta alle",
        rejectAllLabel: "Avvis",
        customizeLabel: "Tilpass",
        categories: [
          { key: "necessary",   label: "Nødvendige",   description: "Påkrevd for at siden skal fungere.", required: true },
          { key: "functional",  label: "Funksjonelle", description: "Husker dine valg og preferanser.",   required: false },
          { key: "analytics",   label: "Statistikk",   description: "Hjelper oss forstå bruksmønstre.",    required: false },
          { key: "marketing",   label: "Markedsføring",description: "Personalisert annonsering.",          required: false },
        ],
      };
      ok(res, cookieBannerConfig, data);
    },
  );

  // -----------------------------------------------------------------
  // (b) Checkout / ordre — proxy til eksisterende endepunkter
  // -----------------------------------------------------------------

  app.post(`${base}/checkout/drafts`, async (req, res) => {
    const parsed = checkoutDraftRequest.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "Ugyldig checkout-draft", parsed.error.issues);
    // V1-stub: returnerer en draftId klient kan bruke til submit; selve
    // pris-beregningen holdes i admin-domenet (se /api/checkout/* legacy).
    const draftId = `draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const totalMinor = parsed.data.lines.reduce(
      (sum, l) => sum + (l.unitPriceMinor ?? 0) * l.qty, 0,
    );
    ok(res, checkoutDraftResponse, {
      draftId,
      totalMinor,
      currency: "NOK",
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    });
  });

  app.post(`${base}/checkout/submit`, async (req, res) => {
    const parsed = checkoutSubmitRequest.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "Ugyldig checkout-submit", parsed.error.issues);
    // Task #527 — kall legacy /api/order/create internt med den oversatte
    // body-en. Vi får tilbake `{ localOrderId, fraudHeld, status, ... }`
    // og slår opp ordren i etterkant for å fylle ut kontrakt-feltene
    // (orderNumber, totalMinor, currency).
    const v = parsed.data;
    const legacyBody = {
      firstName: v.customer.firstName,
      lastName: v.customer.lastName,
      address: v.customer.address,
      zipCode: v.customer.zipCode,
      city: v.customer.city,
      email: v.customer.email,
      phone: v.customer.phone,
      // Subscription-hint — campaignSlug i v1 mapper til
      // subscriptionCampaignSlug i legacy. Vi sender begge formene
      // (`planSlug`, `subscriptionCampaignSlug`) for å la
      // resolveOfferForRequest matche riktig kampanje.
      planSlug: v.campaignSlug ?? undefined,
      subscriptionCampaignSlug: v.campaignSlug ?? null,
      subscriptionCampaignLandingPage: v.utm?.landingPage ?? null,
      // UTM/tracking-felter leses av legacy-handleren direkte fra req.body.
      utmSource: v.utm?.utmSource ?? null,
      utmMedium: v.utm?.utmMedium ?? null,
      utmCampaign: v.utm?.utmCampaign ?? null,
      utmTerm: v.utm?.utmTerm ?? null,
      utmContent: v.utm?.utmContent ?? null,
      referrer: v.utm?.referrer ?? null,
      landingPage: v.utm?.landingPage ?? null,
      gclid: v.utm?.gclid ?? null,
      fbclid: v.utm?.fbclid ?? null,
    };

    const legacy = await callLegacy(app, req, {
      url: "/api/order/create",
      method: "POST",
      body: legacyBody,
    });
    // Task #566 — markér uansett utfall: forwarding fant sted, og SDK
    // kan logge migrerings-advarsel selv om legacy svarte 4xx/5xx.
    markForwardedThroughLegacy(res);

    if (legacy.status >= 400 || !legacy.body || typeof legacy.body !== "object") {
      const body = (legacy.body && typeof legacy.body === "object")
        ? legacy.body as Record<string, unknown>
        : { error: "checkout_failed" };
      return res.status(legacy.status >= 400 ? legacy.status : 500).json(body);
    }

    const lb = legacy.body as {
      success?: boolean;
      localOrderId?: string;
      fraudHeld?: boolean;
      status?: string;
      subscriptionId?: string | null;
    };
    if (!lb.localOrderId) {
      logger.error("StorefrontV1", "checkout/submit: legacy returnerte ingen localOrderId", { body: lb });
      return res.status(500).json({ error: "internal_error", message: "Order id mangler i legacy-respons" });
    }

    // Slå opp ordren for total + nummer. Hvis oppslag feiler bruker vi
    // 0/uuid som siste fallback for å ikke bryte SDK-en.
    let orderNumber = lb.localOrderId;
    let totalMinor = 0;
    try {
      const order = await storage.getOrderById(lb.localOrderId);
      if (order) {
        orderNumber = order.wooOrderId ?? order.id;
        totalMinor = Math.round(Number(order.orderValue ?? 0) * 100);
      }
    } catch (err) {
      logger.warn("StorefrontV1", "checkout/submit: ordre-oppslag feilet", { error: String(err) });
    }

    const v1Status: "pending" | "fraud_held" | "confirmed" =
      lb.fraudHeld ? "fraud_held" : "pending";

    ok(res, checkoutSubmitResponse, {
      orderId: lb.localOrderId,
      orderNumber,
      status: v1Status,
      totalMinor,
      currency: "NOK",
      receiptUrl: null,
    });
  });

  app.get(`${base}/orders/:orderId`, async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.orderId);
      if (!order) return notFound(res, "order_not_found");
      const items = await storage.getOrderItemsByOrderId(order.id);
      const data = {
        orderId: order.id,
        orderNumber: order.wooOrderId ?? order.id,
        status: order.status ?? "pending",
        // `orderValue` ligger i HELE kroner i orders-tabellen — gang
        // opp til øre for kontrakten (`totalMinor`). Pre-#527-versjonen
        // refererte `order.totalAmount` som ikke finnes på schemaet.
        totalMinor: Math.round(Number(order.orderValue ?? 0) * 100),
        currency: "NOK",
        customer: {
          firstName: order.firstName ?? "",
          lastName: order.lastName ?? "",
          email: order.email ?? "",
        },
        lines: items.map((it) => ({
          productSlug: null,
          name: it.productName ?? "",
          qty: Number(it.quantity ?? 1),
          unitPriceMinor: Math.round(Number(it.unitPrice ?? 0) * 100),
        })),
      };
      ok(res, orderConfirmationResponse, data);
    } catch (err) {
      logger.error("StorefrontV1", "GET /orders/:id feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // -----------------------------------------------------------------
  // (c) Kunde-portal — gated på customer_portal
  // -----------------------------------------------------------------

  app.post(
    `${base}/portal/auth/request`,
    requireFrontFeature("customer_portal"),
    async (req, res) => {
      const parsed = portalAuthRequestSchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig auth-request", parsed.error.issues);
      // Task #527 — videresend til legacy. Legacy aksepterer enten
      // `{ phone }` eller `{ email }`; v1 bruker { channel, identifier }.
      const legacyBody = parsed.data.channel === "sms"
        ? { phone: parsed.data.identifier }
        : { email: parsed.data.identifier };
      const legacy = await callLegacy(app, req, {
        url: "/api/customer-portal/auth/request-code",
        method: "POST",
        body: legacyBody,
      });
      markForwardedThroughLegacy(res);
      res.status(legacy.status).json(legacy.body ?? { ok: true });
    },
  );

  app.post(
    `${base}/portal/auth/verify`,
    requireFrontFeature("customer_portal"),
    async (req, res) => {
      const parsed = portalAuthVerifySchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig auth-verify", parsed.error.issues);
      const legacyBody = parsed.data.channel === "sms"
        ? { phone: parsed.data.identifier, code: parsed.data.code }
        : { email: parsed.data.identifier, code: parsed.data.code };
      const legacy = await callLegacy(app, req, {
        url: "/api/customer-portal/auth/verify-code",
        method: "POST",
        body: legacyBody,
      });
      markForwardedThroughLegacy(res);
      // Legacy setter session.customerId på den ekte req-en — det er
      // bevart fordi vi forwarder samme req-objektet videre. Vi sender
      // bare body-en gjennom for SDK-en.
      res.status(legacy.status).json(legacy.body ?? { ok: true });
    },
  );

  app.get(
    `${base}/portal/me`,
    requireFrontFeature("customer_portal"),
    async (req, res) => {
      // Vi forwarder for å gjenbruke session-sjekk + auto-logout-logikk
      // i legacy. Etterpå transformerer vi til den minimale `portalCustomer`-
      // shapen kontrakten lover.
      const legacy = await callLegacy(app, req, {
        url: "/api/customer-portal/me",
        method: "GET",
      });
      markForwardedThroughLegacy(res);
      if (legacy.status >= 400) {
        return res.status(legacy.status).json(legacy.body ?? { error: "portal_me_failed" });
      }
      const lb = (legacy.body && typeof legacy.body === "object")
        ? legacy.body as {
            customer?: {
              id?: string;
              email?: string | null;
              firstName?: string | null;
              lastName?: string | null;
              phone?: string | null;
            };
            subscriptions?: Array<{ status?: string | null }>;
          }
        : {};
      const customer = lb.customer ?? {};
      const hasActive = Array.isArray(lb.subscriptions)
        && lb.subscriptions.some((s) => (s?.status ?? "").toLowerCase() === "active");
      ok(res, portalCustomerSchema, {
        customerId: customer.id ?? "",
        email: customer.email ?? "",
        firstName: customer.firstName ?? null,
        lastName: customer.lastName ?? null,
        phone: customer.phone ?? null,
        hasActiveSubscription: hasActive,
      });
    },
  );

  // -----------------------------------------------------------------
  // (d) Anmeldelser — gated på reviews
  // -----------------------------------------------------------------

  app.get(
    `${base}/reviews`,
    requireFrontFeature("reviews"),
    async (req, res) => {
      // Task #610: erstattet stubben med ekte uthenting. Vi kaller den
      // dedikerte storefront-aggregat-helperen som plukker kun
      // approved-rader og kalkulerer snittet i samme svar (klienten
      // slipper et ekstra kall). Begrenser limit slik at fronten ikke
      // ved et uhell kan be om hele tabellen.
      try {
        const limitRaw = Number(req.query.limit ?? 50);
        const limit = Math.max(1, Math.min(200, Number.isFinite(limitRaw) ? limitRaw : 50));
        const data = await storage.getStorefrontReviews({ limit });
        res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=60");
        ok(res, reviewListResponse, data);
      } catch (err) {
        logger.error("StorefrontV1", "GET /reviews feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post(
    `${base}/reviews`,
    requireFrontFeature("reviews"),
    async (req, res) => {
      const parsed = reviewSubmitRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig anmeldelse", parsed.error.issues);
      // Task #527 — videresend til legacy /api/reviews. Oversettelsen
      // er enkel: customerName→name, customerEmail→email, body→content,
      // orderToken→reviewToken. Resten (rating, title, productId)
      // navngis likt.
      const v = parsed.data;
      const legacyBody = {
        name: v.customerName,
        email: v.customerEmail,
        rating: v.rating,
        title: v.title ?? "",
        content: v.body,
        productId: v.productId ?? null,
        reviewToken: v.orderToken ?? undefined,
      };
      const legacy = await callLegacy(app, req, {
        url: "/api/reviews",
        method: "POST",
        body: legacyBody,
      });
      markForwardedThroughLegacy(res);
      res.status(legacy.status).json(legacy.body ?? { ok: true });
    },
  );

  // -----------------------------------------------------------------
  // (e) Samtykker — alltid på (GDPR-krav)
  // -----------------------------------------------------------------

  app.post(`${base}/consent`, async (req, res) => {
    const parsed = consentRequest.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "Ugyldig samtykke", parsed.error.issues);
    // Task #527 — vi skriver direkte til consent_log i stedet for å
    // forwarde, fordi v1-kontrakten har en finkornet shape (kind +
    // granted, per-kind) mens legacy-banneret skriver et helt purposes-
    // map. Vi setter `source = "api"` så admin-rapporter kan skille
    // SDK-skrevne samtykker fra banner-klikk.
    //
    // Task #565 — bruker felles `recordConsent`-helper i stedet for
    // direkte INSERT. Helperen fletter den partial-shapen { kind: granted }
    // inn i den siste raden for samme besøkende+front, slik at en bruker
    // som klikker både i banneret og via SDK ikke produserer overlappende
    // rader admin-rapporter må deduplisere.
    const v = parsed.data;
    // Vi populerer ALLTID visitorHash — også når customerId er satt — slik
    // at samme audit-rad fanger både innlogget identitet og session-
    // fingeravtrykket. `recordConsent` matcher primært på customerId når
    // den er satt, så det å ha visitorHash i tillegg skader ikke
    // dedupliseringen.
    const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId
      ?? crypto
        .createHash("sha256")
        .update(`${req.sessionID ?? ""}|${req.headers["user-agent"] ?? ""}`)
        .digest("hex")
        .slice(0, 32);
    const ip = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim()
      ?? req.ip
      ?? null;
    try {
      const result = await recordConsent({
        customerId: v.customerId ?? null,
        visitorHash,
        frontId: req.front?.front?.id ?? null,
        purposes: { [v.kind]: v.granted },
        source: "api",
        ip,
        userAgent: (req.headers["user-agent"] as string | undefined) ?? null,
      });
      res.status(201).json({ id: result.id, kind: v.kind, granted: v.granted });
    } catch (err) {
      logger.error("StorefrontV1", "consent: insert feilet", { error: String(err) });
      res.status(500).json({ error: "consent_persist_failed" });
    }
  });

  // -----------------------------------------------------------------
  // (f) Tracking — gated på tracking_pixels
  // -----------------------------------------------------------------

  app.post(
    `${base}/tracking/event`,
    requireFrontFeature("tracking_pixels"),
    async (req, res) => {
      const parsed = trackingEventRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig event", parsed.error.issues);
      // Ack uten å logge — vi ønsker å være compatible med beacon-API
      // som krever rask 204 for ikke å blokkere navigasjon.
      res.status(204).end();
    },
  );
}
