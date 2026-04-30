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
import * as storage from "../storage";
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
  consentRequest,
  trackingEventRequest,
  cookieBannerConfig,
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
// Registrering
// ---------------------------------------------------------------------

export function registerStorefrontV1Routes(app: Express): void {
  // -----------------------------------------------------------------
  // (a) Visnings-data
  // -----------------------------------------------------------------

  // GET /products — Lister produkter for fronten.
  app.get(`${base}/products`, async (_req, res) => {
    try {
      // Det finnes ingen "publisert produkt-katalog" i denne admin'en
      // (produkter er en intelligence-tabell). Vi returnerer en tom
      // liste i v1; en senere admin kan registrere katalogen og fronten
      // får data uten kontrakt-endring.
      ok(res, productListResponse, { products: [], total: 0 });
    } catch (err) {
      logger.error("StorefrontV1", "GET /products feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get(`${base}/products/:slug`, async (_req, res) => {
    notFound(res, "product_not_found");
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
  app.get(`${base}/capabilities`, async (req, res) => {
    const f = req.front?.front;
    if (!f) return notFound(res, "front_not_resolved");
    try {
      const list = await listFrontFeatures(f.id);
      const features: Record<string, boolean> = {};
      for (const row of list) features[row.key] = row.isEnabled;
      ok(res, frontCapabilities, {
        frontId: f.id,
        frontSlug: f.slug,
        features,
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
      });
    }
  });

  // GET /landing/:slug — landings-side for kampanje. Stub i v1.
  app.get(`${base}/landing/:slug`, async (_req, res) => {
    notFound(res, "landing_page_not_found");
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
    // V1-skall: peker klient mot legacy /api/order/create. Det er trygt
    // å forwarde her fordi datamodellen til create-endepunktet allerede
    // matcher det vi mottar. Vi gjør det IKKE som en redirect — vi gir
    // en deterministisk feilmelding så SDK-forbruker forstår at submit
    // ikke er fullt implementert i v1.
    res.status(501).json({
      error: "not_implemented_in_v1",
      message: "Bruk /api/order/create midlertidig — submit-skallet er reservert i kontrakten, men selve order-skapelsen ligger fortsatt bak legacy-endepunktet.",
      legacyEndpoint: "/api/order/create",
      legacyPayload: parsed.data,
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
        totalMinor: Math.round(Number(order.totalAmount ?? 0) * 100),
        currency: "NOK",
        customer: {
          firstName: order.customerFirstName ?? "",
          lastName: order.customerLastName ?? "",
          email: order.customerEmail ?? "",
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
    async (_req, res) => {
      res.status(501).json({
        error: "not_implemented_in_v1",
        message: "Kontrakten er reservert; legacy /api/customer-portal/auth-request er fortsatt aktiv.",
        legacyEndpoint: "/api/customer-portal/auth-request",
      });
    },
  );

  app.post(
    `${base}/portal/auth/verify`,
    requireFrontFeature("customer_portal"),
    async (_req, res) => {
      res.status(501).json({
        error: "not_implemented_in_v1",
        legacyEndpoint: "/api/customer-portal/auth-verify",
      });
    },
  );

  app.get(
    `${base}/portal/me`,
    requireFrontFeature("customer_portal"),
    async (_req, res) => {
      res.status(501).json({
        error: "not_implemented_in_v1",
        legacyEndpoint: "/api/customer-portal/me",
      });
    },
  );

  // -----------------------------------------------------------------
  // (d) Anmeldelser — gated på reviews
  // -----------------------------------------------------------------

  app.get(
    `${base}/reviews`,
    requireFrontFeature("reviews"),
    async (_req, res) => {
      // V1-stub: returnerer tom liste. Klient kan trygt vise UI fordi
      // featuren er på, og vil bare se "ingen anmeldelser ennå".
      ok(res, reviewListResponse, {
        reviews: [],
        total: 0,
        averageRating: 0,
      });
    },
  );

  app.post(
    `${base}/reviews`,
    requireFrontFeature("reviews"),
    async (req, res) => {
      const parsed = reviewSubmitRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig anmeldelse", parsed.error.issues);
      res.status(501).json({
        error: "not_implemented_in_v1",
        legacyEndpoint: "/api/reviews",
      });
    },
  );

  // -----------------------------------------------------------------
  // (e) Samtykker — alltid på (GDPR-krav)
  // -----------------------------------------------------------------

  app.post(`${base}/consent`, async (req, res) => {
    const parsed = consentRequest.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "Ugyldig samtykke", parsed.error.issues);
    res.status(501).json({
      error: "not_implemented_in_v1",
      legacyEndpoint: "/api/consent",
    });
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
