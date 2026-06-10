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

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import crypto from "crypto";
// Vi importerer singleton-instansen, ikke `* as storage` — sistnevnte
// gir kun namespace-eksportene (klassen), ikke selve metodene som er
// klasse-felter på `DatabaseStorage`-instansen.
import { storage } from "../storage";
import { handleStorefrontOrderCreate } from "./orders";
import { handleStorefrontReviewSubmit } from "./reviews";
import { recordConsent } from "../services/consent-log";
import { recordStorefrontV1WriteFailure } from "../services/storefront-v1-failures";
import { logger } from "../logger";
import { recordLegacyForward } from "../services/legacy-forwarding-telemetry";
import { requireFrontFeature } from "../middleware/storefront-feature";
import { resolveFrontBySlug } from "../services/front-resolver";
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
  expressCheckoutStartRequest,
  expressCheckoutStartResponse,
  orderConfirmationResponse,
  orderAddLineRequest,
  type OrderRecommendation,
  reviewListResponse,
  reviewSubmitRequest,
  videoReviewSubmitRequest,
  videoReviewListResponse,
  reorderLookupResponse,
  reorderConfirmRequest,
  reorderConfirmResponse,
  landingPage as landingPageSchema,
  consentRequest,
  trackingEventRequest,
  trackingConfigResponse,
  cookieBannerConfig,
  designSlotsResponse as designSlotsResponseSchema,
  portalAuthRequest as portalAuthRequestSchema,
  portalAuthVerify as portalAuthVerifySchema,
  portalCustomer as portalCustomerSchema,
  type ErrorResponse,
} from "@shared/contracts/storefront-v1";
import { listFrontFeatures } from "../services/front-features";
import { STOREFRONT_FEATURE_CATALOG } from "@shared/schema";
import { db } from "../db";
import { eq, inArray } from "drizzle-orm";
import { bundles as bundlesTable, bundleComponents } from "@shared/schema";
import { campaignLandingPages as campaignLandingPagesTable } from "@shared/schema";
import { getSubscriptionCampaign } from "../storage/subscription-campaigns";
import { consumePreviewToken } from "../services/landing-preview-tokens";
import { productInventory } from "@shared/schema";
import { products as productsTable } from "@shared/schema";
import { orders as ordersTable } from "@shared/schema";
import { fronts as frontsTable } from "@shared/schema";
import { orderItems as orderItemsTable } from "@shared/schema/orders";
import { subscriptions as subscriptionsTable } from "@shared/schema";
import { and, sql } from "drizzle-orm";
import { ensureInventoryExtTables } from "../services/inventory-ext-ensure";
import { readConversionConfig, readConversionConfigWithMeta } from "./conversion-config";
import { getOrCreateReferralCode } from "../services/referral-service";
import { signReferralToken, verifyReferralToken } from "../services/referral-token";
import {
  getPriceListForRequest,
  computeOverrideUnitPriceMinor,
  computeBundleOverridePriceMinor,
  resolveCustomerContext,
  tryUnifiedStorefrontPriceMinor,
  tryUnifiedStorefrontBundlePriceMinor,
  type ResolvedPriceList,
} from "../services/storefront/price-resolver";
// Task #1974 — discount-evaluator brukes som "base"-pris før prisliste-override.
import { computeBundleEffectiveBasePriceOre } from "../services/bundle-pricing";
import {
  bundleListResponse,
  exitIntentConfig,
  exitIntentLeadRequest,
  exitIntentLeadResponse,
  segmentHeroResponse,
  segmentKey as segmentKeySchema,
  quizAnswerSubmitRequest,
  quizAnswerSubmitResponse,
  quizPublicResponse,
  quizStartRequest,
  quizStartResponse,
  type ExitIntentConfig,
  type SegmentHeroVariant,
  type QuizConfig,
  type QuizDefinition,
  type QuizRecommendation,
} from "@shared/contracts/storefront-v1";
import { quizAnswers as quizAnswersTable, quizStarts as quizStartsTable } from "@shared/schema";
import { ensureQuizStartsTable } from "../services/quiz-starts-ensure";
import { ensureQuizAnswersTable } from "../services/quiz-answers-ensure";
import { ensureLiveShoppingTables } from "../services/live-shopping-ensure";
import { liveShows as liveShowsTable, liveShowProducts as liveShowProductsTable, liveShowEvents as liveShowEventsTable } from "@shared/schema";
import { liveShowPublic, liveShowEventRequest, liveShowEventResponse, liveShowLiveResponse, LIVE_SHOW_CHAT_MAX, LIVE_SHOW_EMOJI_MAX } from "@shared/contracts/storefront-v1";
import { desc, gte } from "drizzle-orm";
import { isFrontFeatureEnabled } from "../services/front-features";
import { issueQuizOffer } from "../services/quiz-funnel";
import type { QuizDiscountAward } from "@shared/contracts/storefront-v1";
import {
  referralTrackingEvents,
  REFERRAL_TRACKING_CHANNELS,
  REFERRAL_TRACKING_EVENT_NAMES,
  type ReferralTrackingChannel,
  type ReferralTrackingEventName,
  bundleComponentClicks,
} from "@shared/schema";
import { ensureReferralTrackingEventsTable } from "../services/referral-tracking-events-ensure";
import { searchAnalyticsEvents } from "@shared/schema";
import {
  ensureSearchAnalyticsEventsTable,
  normalizeSearchQuery,
} from "../services/search-analytics-events-ensure";
import {
  searchStorefrontProducts,
  suggestStorefrontSearch,
  checkSearchTrackRateLimit,
} from "../services/storefront-search-service";
import {
  searchResponse as searchResponseSchema,
  searchSuggestResponse as searchSuggestResponseSchema,
  returnStatusResponse as returnStatusResponseSchema,
  type ReturnStatusResponse,
  trendingSearchResponse as trendingSearchResponseSchema,
} from "@shared/contracts/storefront-v1";
// Task #2016 (SS-6) — bot-deteksjon, språk-deteksjon og trending-tjeneste.
import {
  recordSearchAndCheckBot,
  isVisitorFlaggedAsBot,
} from "../services/search-bot-detection";
import { detectSearchLanguage } from "../services/search-language";
import { getTrendingSearchQueries } from "../services/search-trending";
import { resolveAbAssignment } from "../services/search-ab-experiments";
import {
  storefrontProductEvents,
  STOREFRONT_PRODUCT_EVENT_NAMES,
  STOREFRONT_ARTICLE_EVENT_NAMES,
  storefrontArticleEvents,
} from "@shared/schema";
import { ensureStorefrontProductEventsTable } from "../services/storefront-product-events-ensure";
import { ensureStorefrontArticleEventsTable } from "../services/storefront-article-events-ensure";
import {
  referralSharePayloadResponse,
  referralMyCodeResponse,
  tryOnCreateRequest,
  tryOnCreateResponse,
  tryOnSessionView as tryOnSessionViewSchema,
} from "@shared/contracts/storefront-v1";
import {
  renderReferralCard,
  DEFAULT_TEMPLATE,
  type ReferralCardTemplate,
} from "../services/referral-card-renderer";
import {
  createTryOnSession,
  getTryOnSessionView,
  TryOnError,
} from "../services/try-on-service";
import { applyOrderAddLineEffects } from "../services/order-add-line-effects";

// Task #570 — Test-hook: integrasjonstester må kunne fange den oversatte
// legacy-shape-body-en som v1-handlerne sender til de uthevede handler-
// funksjonene. Tidligere skjedde forwarding via en faktisk HTTP-rute
// (`/api/order/create`) som tester kunne mounte spy-middleware på, men
// nå kalles funksjonene direkte fra v1. For å beholde test-dekninga uten
// å bake en URL-roundtrip inn i prod-koden eksponerer vi en mutable
// holder som tester kan bytte ut med en wrapper. Produksjonskode skal
// ALDRI lese eller skrive til denne — den er kun for `*.integration.test.ts`.
type ExtractedHandler = (req: Request, res: Response) => Promise<void> | void;
export const __testInternals: {
  orderHandler: ExtractedHandler;
  reviewHandler: ExtractedHandler;
} = {
  orderHandler: handleStorefrontOrderCreate,
  reviewHandler: handleStorefrontReviewSubmit,
};

const DEFAULT_EXIT_INTENT: ExitIntentConfig = {
  enabled: false,
  title: "Trenger du å tenke litt?",
  body: "Få 10 % rabatt-kode på e-post — eller la AI-assistenten svare på spørsmål.",
  kind: "discount",
  ctaLabel: "Send meg rabattkoden",
  dismissLabel: "Nei takk",
  discountCode: "TENK10",
  aiHandlerUrl: null,
};

const DEFAULT_HERO_ANONYMOUS: SegmentHeroVariant = {
  title: "Velkommen — bygg din bronse uten sol",
  body: "Naturlig brunfarge på 24 timer. Fri retur i 30 dager.",
  ctaLabel: "Se utvalget",
  ctaHref: "/kategori/self-tan",
  trust: "Trygg betaling · 4,8/5 fra 1 240 kunder",
};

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
// Internal forwarding — Task #527 (+ Task #566, oppdatert i Task #986)
// ---------------------------------------------------------------------
//
// Det finnes to forskjellige forwarding-mønstre i denne fila:
//
//   1. `callLegacy` (linje ~422) — re-dispatcher request-en gjennom hele
//      express-app-en mot en faktisk legacy-URL og fanger responsen i et
//      fake `Response`-objekt. Brukes nå KUN for portal-endepunktene
//      (`/portal/auth/request`, `/portal/auth/verify`, `/portal/me`) som
//      fortsatt round-tripper til `/api/customer-portal/*`. Disse stiene
//      er IKKE 410-mountet og får derfor fortsatt deprecationWarning-
//      headere som vi må strippe (se Task #566 nedenfor).
//
//   2. `callExtractedHandler` (linje ~404) — kaller en uthevet handler-
//      funksjon (f.eks. `handleStorefrontOrderCreate`) direkte uten URL-
//      roundtrip. Dette er det foretrukne mønsteret nå som checkout/
//      reviews/consent ikke lenger har egne legacy-URLer (Task #570:
//      `/api/order/create`, `/api/reviews`, `/api/consent` returnerer
//      410 Gone). Hele pipelinen kjøres ett sted, så ingen deprecation-
//      headere oppstår, og vi setter heller ingen `X-Storefront-
//      Forwarded-Through-Legacy`-header (det er ikke lenger sant — v1
//      ER implementasjonen, ikke en proxy).
//
// Task #566 — Deprecation-warning forwarding (gjelder kun callLegacy):
//   Legacy-stien har `deprecationWarning`-middleware mountet (se
//   `server/middleware/deprecation.ts` og `server/routes.ts`) som setter
//   `Deprecation: true`, `Sunset: <dato>` og `Link: <…>; rel="successor-version"`
//   på legacy-responsen. Når vi forwarder gjennom callLegacy, fanger
//   det fake `res`-objektet disse headerne, men vi vil hverken relaye
//   eller la dem lekke. Løsningen er todelt:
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

// Task #570 — Direkte kall til en uthevet handler-funksjon (f.eks.
// `handleStorefrontOrderCreate`). Bygger samme fake response som
// `callLegacy`, mutérer `req.body` til den oversatte legacy-shapen mens
// handleren kjører, og restorerer body-en etterpå. Vi går IKKE gjennom
// hele app-pipeline-en: handler-funksjonen lever fri-stående og v1 har
// allerede kjørt frontMiddleware/session/parse, så det er trygt.
//
// Forskjellen fra `callLegacy`:
//   - Ingen URL-mounted rute trengs (den er 410-mountet utenfor v1).
//   - Ingen deprecation-headere blir generert som vi må strippe.
//   - Ingen `markForwardedThroughLegacy` — kontroll-flowen gjennom
//     legacy-URLer er borte; v1 ER implementasjonen nå.
async function callExtractedHandler(
  handler: (req: Request, res: Response) => Promise<void> | void,
  req: Request,
  body: unknown,
): Promise<LegacyResponse> {
  const { res: fakeRes, done } = buildFakeResponse();
  const savedBody = req.body;
  req.body = body;
  try {
    await Promise.resolve(handler(req, fakeRes));
  } catch (err) {
    return { status: 500, body: { error: "internal_handler_threw", message: String(err) }, headers: {} };
  } finally {
    req.body = savedBody;
  }
  return done;
}

async function callLegacy(
  app: Express,
  req: Request,
  opts: { url: string; method?: string; body?: unknown },
): Promise<LegacyResponse> {
  // Task #585 — Fang v1-rutens metode + path FØR vi muterer `req` til
  // legacy-shape. Brukes som telemetri-nøkkel slik at admin-flaten kan
  // vise hvilke v1-endepunkter som fortsatt round-tripper gjennom
  // legacy-koden i siste 1h/24h.
  const v1Method = (req.method || "GET").toUpperCase();
  const v1Path = (req.originalUrl || req.url || "").split("?")[0] || "";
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
  // Task #585 — registrer at v1-rute X round-tripet gjennom legacy.
  recordLegacyForward(`${v1Method} ${v1Path}`);
  return captured;
}

// ---------------------------------------------------------------------
// Bilde-URL-helper (Task #621)
// ---------------------------------------------------------------------
// Produktbilder lagres ofte som relative paths (`/objects/...`) fordi
// admin laster opp via Object Storage og lagrer GCS-stien direkte.
// Kontrakten krever absolutte URLer (`z.string().url()`), så vi
// konverterer her. Absolutte URLer slippes uendret igjennom.
// Task #1622 — Avled "Spar X% ved abonnement" til produkt-kontrakten.
// Vi gjenbruker eksisterende compare-pris-modell: når compare > pris er
// differansen sparingen kunden får ved å binde seg til abonnement, og
// prosenten avrundes til nærmeste heltall. Mangler compare (eller den er
// lik/lavere enn pris) returnerer vi `null`, slik at fronten faller
// tilbake til ren "Abonnement"-tekst i stedet for å vise "Spar 0%".
// Task #1706 — Hvis butikkeier har satt en eksplisitt abonnement-rabatt
// per produkt (i `product_economics.subscription_discount_percent`),
// foretrekker vi den over compare-pris-avledningen. Dette gjør det
// mulig for fronter som bruker `comparePriceMinor` til andre formål —
// eller som ikke har compare-pris i det hele tatt — å fortsatt vise
// "Spar X%" på produktsiden. NULL eller verdi utenfor 1–100 (inkl. 0)
// = fall tilbake på compare-pris-modellen (uendret oppførsel for
// eksisterende produkter).
function deriveSubscriptionVm(
  priceMinor: number,
  comparePriceMinor: number | null,
  subscriptionDiscountPercent: number | null = null,
): { discountPercent: number | null; cadenceLabel: string | null } | null {
  if (
    subscriptionDiscountPercent != null &&
    Number.isFinite(subscriptionDiscountPercent) &&
    subscriptionDiscountPercent > 0 &&
    subscriptionDiscountPercent <= 100
  ) {
    return {
      discountPercent: Math.round(subscriptionDiscountPercent),
      cadenceLabel: "hver måned",
    };
  }
  if (
    comparePriceMinor == null ||
    comparePriceMinor <= 0 ||
    priceMinor <= 0 ||
    comparePriceMinor <= priceMinor
  ) {
    return null;
  }
  const discountPercent = Math.round(
    ((comparePriceMinor - priceMinor) / comparePriceMinor) * 100,
  );
  if (discountPercent <= 0) return null;
  return { discountPercent, cadenceLabel: "hver måned" };
}

function toAbsoluteImageUrl(value: string | null, req: Request): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim()
    || req.protocol
    || "https";
  const host = (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0]?.trim()
    || req.get("host")
    || "";
  if (!host) return null;
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${proto}://${host}${path}`;
}

// ---------------------------------------------------------------------
// Registrering
// ---------------------------------------------------------------------

// Task #767 — Hvilke ordre-statuser tillater kunden å legge til en linje
// fra Takk-siden? Vi sper bare på ordre som ennå ikke er pakket eller
// gjort opp av PSP. Så snart 3PL har plukket eller ordren er kansellert
// må vi nekte add-line for å hindre at fakturagrunnlaget endres etter
// at fysisk arbeid er gjort.
const ORDER_ADD_LINE_ALLOWED_STATUSES = new Set([
  "pending",
  "fraud_held",
  "processing",
  "on-hold",
]);

function isOrderEditableForAddLine(status: string): boolean {
  return ORDER_ADD_LINE_ALLOWED_STATUSES.has(status);
}

// Task #767 — same-order-add-anbefalinger.
//
// Kilden er top-sellere fra `getTopProductsBySales` siste 90 dager
// (samme aggregering som "Top-produkter"-rapporten i admin), filtrert
// til produkter som:
//   1. fortsatt er aktive i katalogen
//   2. har en gyldig pris i productInventory.priceOre
//   3. ikke allerede ligger på ordren
// Vi prises fra productInventory så klienten ikke kan diktere pris,
// og avgrenser til 2 forslag for å holde Takk-siden oversiktlig.
async function getOrderRecommendations(
  excludeProductIds: Set<string>,
  limit = 2,
  visitorId: string | null = null,
): Promise<OrderRecommendation[]> {
  try {
    const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const top = await storage.getTopProductsBySales(since, [
      "cancelled",
      "refunded",
      "failed",
      "fraud_held",
    ]);
    const candidates = top
      .filter((r) => r.productId && !excludeProductIds.has(r.productId))
      .slice(0, 25);
    if (candidates.length === 0) return [];

    const ids = candidates.map((r) => r.productId as string);
    const productRows = await db
      .select({
        id: productsTable.id,
        slug: productsTable.slug,
        name: productsTable.name,
        status: productsTable.status,
      })
      .from(productsTable)
      .where(and(inArray(productsTable.id, ids), eq(productsTable.status, "active")));
    const productById = new Map(productRows.map((p) => [p.id, p]));

    const invRows = await db
      .select({
        productId: productInventory.productId,
        priceOre: productInventory.priceOre,
        updatedAt: productInventory.updatedAt,
      })
      .from(productInventory)
      .where(inArray(productInventory.productId, ids));
    const priceById = new Map<string, number>();
    for (const row of invRows) {
      if (!row.productId || row.priceOre == null || row.priceOre <= 0) continue;
      const existing = priceById.get(row.productId);
      if (existing == null) priceById.set(row.productId, row.priceOre);
    }

    let deepCats = new Set<string>();
    let veryDeepCats = new Set<string>();
    if (visitorId) {
      try {
        const { getDeepReadCategories } = await import(
          "../services/scroll-engagement-service"
        );
        deepCats = (await getDeepReadCategories(visitorId, 50)) as Set<string>;
        veryDeepCats = (await getDeepReadCategories(visitorId, 90)) as Set<string>;
      } catch (err) {
        logger.warn(
          "StorefrontV1",
          "Kunne ikke hente scroll-engasjement for anbefalinger",
          { visitorId, error: String(err) },
        );
      }
    }

    const { categoryForProduct } = await import(
      "../services/vita-pura-product-categories"
    );

    type Ranked = {
      product: { id: string; slug: string; name: string };
      priceMinor: number;
      baseRank: number;
      boost: number;
      reason: string;
    };
    const ranked: Ranked[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const p = c.productId ? productById.get(c.productId) : undefined;
      if (!p) continue;
      const price = priceById.get(p.id);
      if (price == null || price <= 0) continue;
      const cat = categoryForProduct(p.slug, null);
      let boost = 0;
      let reason = i === 0
        ? "Ofte kjøpt av andre i samme periode"
        : "Topp 3 hos kunder som handlet i det siste";
      if (cat && veryDeepCats.has(cat)) {
        boost = 2;
        reason = "Du leste hele en lignende produktside — disse passer godt";
      } else if (cat && deepCats.has(cat)) {
        boost = 1;
        reason = "Basert på en produktside du leste grundig";
      }
      ranked.push({
        product: { id: p.id, slug: p.slug, name: p.name },
        priceMinor: price,
        baseRank: i,
        boost,
        reason,
      });
    }
    ranked.sort((a, b) => (b.boost - a.boost) || (a.baseRank - b.baseRank));

    const out: OrderRecommendation[] = [];
    for (const r of ranked) {
      if (out.length >= limit) break;
      out.push({
        productId: r.product.id,
        productSlug: r.product.slug,
        name: r.product.name,
        priceMinor: r.priceMinor,
        reason: r.reason,
      });
    }
    return out;
  } catch (err) {
    logger.warn("StorefrontV1", "Kunne ikke hente same-order-anbefalinger", {
      error: String(err),
    });
    return [];
  }
}

// Task #767 — bygger orderConfirmationResponse-payload fra en ordre.
// Brukes både av GET /orders/:id og POST /orders/:id/add-line slik at
// klienten alltid får tilbake samme form etter en endring.
async function buildOrderConfirmationPayload(
  order: import("@shared/schema").Order,
) {
  const items = await storage.getOrderItemsByOrderId(order.id);
  const usedProductIds = new Set<string>();
  for (const it of items) {
    if (it.productId) usedProductIds.add(it.productId);
  }
  const recommendations = await getOrderRecommendations(
    usedProductIds,
    2,
    (order as { visitorId?: string | null }).visitorId ?? null,
  );

  const referralPart = await (async () => {
    if (!order.customerId) return {};
    try {
      const { code } = await getOrCreateReferralCode(order.customerId);
      return { referralCode: code };
    } catch (err) {
      logger.warn("StorefrontV1", "Kunne ikke hente referral-kode for ordrebekreftelse", {
        orderId: order.id,
        error: String(err),
      });
      return {};
    }
  })();

  // Task #758 — slå opp om ordren hadde poeng-innløsning. Best-effort:
  // hvis loyalty-tabellen er tom eller programmet ikke er konfigurert
  // returnerer vi udefinert og kvitteringen viser ingen ekstra rabatt-linje.
  const loyaltyPart = await (async () => {
    try {
      const { getRedemptionForOrder } = await import("../services/loyalty-service");
      const redemption = await getRedemptionForOrder(order.id);
      if (!redemption) return {};
      return {
        loyaltyPointsRedeemed: redemption.pointsRedeemed,
        loyaltyDiscountMinor: redemption.discountOre,
      };
    } catch (err) {
      logger.warn("StorefrontV1", "Kunne ikke hente lojalitets-innløsning for ordrebekreftelse", {
        orderId: order.id,
        error: String(err),
      });
      return {};
    }
  })();

  // Task #284 — slå opp fronten ordren tilhører slik at takkesiden kan
  // tilpasse branding (navn, primærfarge, logo, hjem-lenke) OG facade-
  // driven ramme-innhold (hero, FAQ, kryss-salg, frakt-/betalings-logoer
  // — fra `brandingExtra.confirmationContent`). Best-effort: hvis ordren
  // mangler frontId eller fronten er slettet returnerer vi ikke feltet,
  // og takkesiden faller tilbake til lokal storefront-ramme.
  const frontPart = await (async () => {
    const frontId = (order as { frontId?: string | null }).frontId ?? null;
    if (!frontId) return {};
    try {
      const rows = await db
        .select({
          id: frontsTable.id,
          slug: frontsTable.slug,
          name: frontsTable.name,
          domain: frontsTable.domain,
          primaryColor: frontsTable.primaryColor,
          logoUrl: frontsTable.logoUrl,
          brandingExtra: frontsTable.brandingExtra,
        })
        .from(frontsTable)
        .where(eq(frontsTable.id, frontId))
        .limit(1);
      const f = rows[0];
      if (!f) return {};
      const { readFrontConfirmationContent } = await import("@shared/schema/fronts");
      const confirmationContent = readFrontConfirmationContent(f.brandingExtra);
      return {
        front: {
          id: f.id,
          slug: f.slug,
          name: f.name,
          domain: f.domain ?? null,
          primaryColor: f.primaryColor ?? null,
          logoUrl: f.logoUrl ?? null,
          confirmationContent: confirmationContent ?? null,
        },
      };
    } catch (err) {
      logger.warn("StorefrontV1", "Kunne ikke hente front for ordrebekreftelse", {
        orderId: order.id,
        frontId,
        error: String(err),
      });
      return {};
    }
  })();

  return {
    orderId: order.id,
    orderNumber: order.wooOrderId ?? order.id,
    status: order.status ?? "pending",
    // `orderValue` ligger i HELE kroner i orders-tabellen — gang opp
    // til øre for kontrakten (`totalMinor`).
    totalMinor: Math.round(Number(order.orderValue ?? 0) * 100),
    currency: "NOK",
    // Task #829 — valutaen kunden så i kassen. Lagret på orden som
    // `display_currency`; kan være null for gamle ordrer.
    displayCurrency: (order as { displayCurrency?: string | null }).displayCurrency ?? null,
    customer: {
      customerId: order.customerId ?? null,
      firstName: order.firstName ?? "",
      lastName: order.lastName ?? "",
      email: order.email ?? "",
    },
    referralToken: signReferralToken(order.id),
    ...referralPart,
    lines: items.map((it) => ({
      productSlug: it.productSlug ?? null,
      name: it.productName ?? "",
      qty: Number(it.quantity ?? 1),
      unitPriceMinor: Math.round(Number(it.unitPrice ?? 0) * 100),
    })),
    ...loyaltyPart,
    canAddLines: isOrderEditableForAddLine(order.status ?? "pending"),
    recommendations,
    ...frontPart,
  };
}

// Resolverer en intern /objects/...-path til en ekstern public URL
// basert på STOREFRONT_PUBLIC_URL (eller request-host som fallback).
// Eksportert så cross-origin-integrasjonstester kan verifisere at
// storefront serverer absolutte URL-er som peker tilbake til admin-
// origin uavhengig av hvilken host request-en kom inn på.
export function resolveObjectPublicUrl(
  req: Pick<Request, "protocol" | "get">,
  objectPath: string,
): string {
  if (objectPath.startsWith("http://") || objectPath.startsWith("https://")) return objectPath;
  const path = objectPath.startsWith("/") ? objectPath : `/${objectPath}`;
  const base = process.env.STOREFRONT_PUBLIC_URL
    || `${req.protocol}://${req.get("host") ?? ""}`;
  try {
    return new URL(path, base).toString();
  } catch {
    return path;
  }
}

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
  // (helperen håndterer fall-back).
  // Task #621: imageUrl/imageAlt populeres fra `product_images` (primær
  // eller første sortOrder). Relative paths (`/objects/...`) konverteres
  // til absolutt URL slik at zod `.url()`-validatoren godtar dem også
  // når storefronten ligger på et eget domene.
  //
  // Task #622: rating populeres nå per produkt fra godkjente anmeldelser
  // (slug-basert aggregat i én ekstra spørring per request — ikke N+1).
  // Når et produkt ikke har anmeldelser er feltet null så fronten kan
  // skille "ingen data" fra "0/5 stjerner".
  app.get(`${base}/products`, async (req, res) => {
    try {
      const limitRaw = Number(req.query.limit ?? 100);
      const limit = Math.max(1, Math.min(200, Number.isFinite(limitRaw) ? limitRaw : 100));
      const rows = await storage.getStorefrontProducts({ limit });
      // Task #1949 — innloggede B2B-kunder med en aktiv prisliste-tildeling
      // skal se sin prisliste-pris i listen. Vi henter override-listen ÉN
      // gang per request og overstyrer `priceMinor`/`comparePriceMinor`
      // pr. produkt der det finnes en match (eller en list-default-rabatt).
      // Cache-Control flippes til `private` så delte caches ikke serverer
      // én kundes prisliste til en annen.
      const priceList = await getPriceListForRequest(req);
      // Task #2410 — Konsulter unified-resolveren først (bak
      // UNIFIED_PRICING_ENABLED). Returnerer null for anonyme besøkende
      // og når flagget er av, så legacy-pathen tar over uendret.
      const ctx = await resolveCustomerContext(req);
      const productsOut = await Promise.all(rows.map(async (p) => {
        const unified = await tryUnifiedStorefrontPriceMinor(
          ctx,
          { productId: p.id, productSlug: p.slug },
          p.priceMinor,
          1,
        );
        const legacy = priceList
          ? computeOverrideUnitPriceMinor(priceList, { productSlug: p.slug }, p.priceMinor, 1)
          : null;
        const override = unified ?? legacy;
        const effectivePrice = override ?? p.priceMinor;
        const effectiveCompare = override !== null && override < p.priceMinor
          ? p.priceMinor
          : p.comparePriceMinor;
        // Task #1952 — markér eksplisitt at prisen kommer fra kundens
        // tildelte prisliste slik at fronten kan rendre et "Din
        // avtalepris"-badge i stedet for et generisk salgsmerke.
        const priceSource = (priceList && override !== null && override < p.priceMinor)
          ? { kind: "price_list" as const, priceListName: priceList.priceList.name }
          : null;
        return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        shortDescription: p.description,
        longDescription: null,
        priceMinor: effectivePrice,
        comparePriceMinor: effectiveCompare,
        currency: "NOK",
        imageUrl: toAbsoluteImageUrl(p.imageUrl ?? null, req),
        imageAlt: p.imageAlt ?? null,
        // Task #899 — eksponér hele billed-galleriet i sortert rekkefølge
        // (primær-bildet først). URL-er normaliseres til absolutt form
        // av samme grunn som `imageUrl`. Tomt array når produktet ikke
        // har noen rader i `product_images`. Filterer bort eventuelle
        // bilder som ikke kan oppløses til absolutt URL slik at
        // kontrakt-validatoren (`z.string().url()`) ikke kaster.
        gallery: (p.gallery ?? [])
          .map((img) => ({
            url: toAbsoluteImageUrl(img.url, req),
            alt: img.alt ?? null,
            // Task #930 — propager media-type og poster-URL til kontrakten.
            kind: img.kind,
            posterUrl: img.posterUrl ? toAbsoluteImageUrl(img.posterUrl, req) : null,
            // Task #1651 — propager admin-overstyrt antall frames for spin360.
            frameCount: img.frameCount ?? null,
          }))
          .filter((img): img is { url: string; alt: string | null; kind: typeof img.kind; posterUrl: string | null; frameCount: number | null } => img.url !== null),
        inStock: p.inStock,
        rating: p.rating ?? null,
        // Task #1622 — Eksponer abonnement-rabatten på produktsiden.
        // Vi avleder prosenten fra `comparePriceMinor` (eksisterende
        // "spar X kroner"-modell): når compare > pris, regner vi
        // sparingen som (compare-pris)/compare. Mangler compare,
        // returnerer vi `null` slik at fronten faller tilbake til ren
        // "Abonnement"-tekst.
        // Task #1706 — eksplisitt abonnement-rabatt fra `product_economics`
        // overstyrer compare-pris-avledningen når den er satt.
        subscription: deriveSubscriptionVm(
          p.priceMinor,
          p.comparePriceMinor,
          p.subscriptionDiscountPercent ?? null,
        ),
        priceSource,
        };
      }));
      // Task #1949 — `private` cache når en kunde har en personlig pris-
      // override; ellers beholder vi den delbare CDN-cachen.
      if (priceList) {
        res.set("Cache-Control", "private, max-age=30");
      } else {
        res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=60");
      }
      ok(res, productListResponse, { products: productsOut, total: productsOut.length });
    } catch (err) {
      logger.error("StorefrontV1", "GET /products feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // GET /products/:slug — enkeltprodukt. Task #610: erstattet 404-stub
  // med ekte oppslag mot products-tabellen via samme join som listen.
  // Task #621: bilder via `product_images` (se kommentar over).
  app.get(`${base}/products/:slug`, async (req, res) => {
    try {
      const product = await storage.getStorefrontProductBySlug(req.params.slug);
      if (!product) return notFound(res, "product_not_found");
      // Task #1949 — samme prisliste-override som /products-listen.
      const priceListSingle = await getPriceListForRequest(req);
      // Task #2410 — Unified-resolveren konsulteres først (bak flagget).
      const ctxSingle = await resolveCustomerContext(req);
      const unifiedSingle = await tryUnifiedStorefrontPriceMinor(
        ctxSingle,
        { productId: product.id, productSlug: product.slug },
        product.priceMinor,
        1,
      );
      const legacySingle = priceListSingle
        ? computeOverrideUnitPriceMinor(priceListSingle, { productSlug: product.slug }, product.priceMinor, 1)
        : null;
      const overrideSingle = unifiedSingle ?? legacySingle;
      const effectivePriceSingle = overrideSingle ?? product.priceMinor;
      const effectiveCompareSingle = overrideSingle !== null && overrideSingle < product.priceMinor
        ? product.priceMinor
        : product.comparePriceMinor;
      // Task #1952 — samme priceSource-markering som i listen.
      const priceSourceSingle = (priceListSingle && overrideSingle !== null && overrideSingle < product.priceMinor)
        ? { kind: "price_list" as const, priceListName: priceListSingle.priceList.name }
        : null;
      const data = {
        id: product.id,
        slug: product.slug,
        name: product.name,
        shortDescription: product.description,
        longDescription: null,
        priceMinor: effectivePriceSingle,
        comparePriceMinor: effectiveCompareSingle,
        currency: "NOK",
        imageUrl: toAbsoluteImageUrl(product.imageUrl ?? null, req),
        imageAlt: product.imageAlt ?? null,
        // Task #899 — produktdetalj eksponerer hele galleriet (samme
        // sortering som admin-vyen). Storefronten bruker det til å
        // rendre thumbnails/karusell og bytte hovedbilde ved klikk.
        gallery: (product.gallery ?? [])
          .map((img) => ({
            url: toAbsoluteImageUrl(img.url, req),
            alt: img.alt ?? null,
            // Task #930 — propager media-type og poster-URL til kontrakten.
            kind: img.kind,
            posterUrl: img.posterUrl ? toAbsoluteImageUrl(img.posterUrl, req) : null,
            // Task #1651 — propager admin-overstyrt antall frames for spin360.
            frameCount: img.frameCount ?? null,
          }))
          .filter((img): img is { url: string; alt: string | null; kind: typeof img.kind; posterUrl: string | null; frameCount: number | null } => img.url !== null),
        inStock: product.inStock,
        // Task #622 — per-produkt stjerne-aggregat (godkjente anmeldelser).
        rating: product.rating ?? null,
        // Task #1622 — Verdiproposisjon for abonnement-valget; samme
        // avledning som listen så enkeltprodukt og kort er konsistente.
        // Task #1706 — se kommentar i listen-routen over.
        subscription: deriveSubscriptionVm(
          product.priceMinor,
          product.comparePriceMinor,
          product.subscriptionDiscountPercent ?? null,
        ),
        priceSource: priceSourceSingle,
      };
      // Task #1949 — `private` cache når kunden har en personlig pris-override.
      if (priceListSingle) {
        res.set("Cache-Control", "private, max-age=30");
      } else {
        res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=60");
      }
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
      // Task #2442 — Membership-gating på Article Hub.
      // Hvis artikkelen krever et tier (`requiredMembershipTierId`), sjekker
      // vi at innlogget kunde har et aktivt medlemskap som inkluderer det
      // tieret. Smooth-paywall: returner `paywallVisiblePct` % av body
      // for ikke-medlemmer slik at de ser intro før låsen.
      const tenantId = req.front?.front.tenantId ?? null;
      const requiredTierId = (article as { requiredMembershipTierId?: string | null }).requiredMembershipTierId ?? null;
      let mapped = mapArticleFull(article as AnyArticle);
      if (requiredTierId) {
        // FAIL-CLOSED: hvis artikkelen krever et tier, og vi enten ikke kan
        // resolve tenant-konteksten eller kunden ikke har tilgang, returnerer
        // vi paywall-variant. Aldri full body uten å ha bekreftet entitlement.
        const customerId = (req.session as { customerId?: string } | undefined)?.customerId ?? null;
        let hasAccess = false;
        if (tenantId && customerId) {
          const { resolveEntitlements, hasTierAccess } = await import("../services/membership/entitlements");
          const ent = await resolveEntitlements(tenantId, customerId);
          // Bruker delt tier-rank-helper (sortOrder-basert) — eier av et høyere
          // tier får tilgang til lavere-tier innhold. Blokkerer paused/canceled.
          hasAccess = await hasTierAccess(ent, requiredTierId);
        }
        if (!hasAccess) {
          const visiblePct = Math.max(0, Math.min(100, (article as { paywallVisiblePct?: number }).paywallVisiblePct ?? 0));
          const fullHtml = mapped.contentHtml ?? "";
          const cut = visiblePct <= 0 ? "" : fullHtml.slice(0, Math.floor(fullHtml.length * (visiblePct / 100)));
          mapped = {
            ...mapped,
            contentHtml: cut,
            // Konsumenter kan velge å vise paywall-CTA basert på dette feltet.
            paywall: {
              required: true,
              tierId: requiredTierId,
              visiblePct,
              authenticated: Boolean(customerId),
            },
          } as typeof mapped;
        }
      }
      ok(res, articleSchema, mapped);
    } catch (err) {
      logger.error("StorefrontV1", "GET /articles/:slug feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // GET /theme — frontens branding (logo, farge, fonter).
  //
  // Task #710 — Plukker også ut `portalBg`/`portalCard`/`portalCardDeep`
  // fra `brandingExtra` (alle hex). Portal-bundlen setter dem som CSS-
  // variabler hvis de finnes; ellers brukes default-mørk shell.
  // Vi validerer hex-formatet her så portal-koden aldri trenger å
  // forsvare seg mot rotete data.
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  const pickHex = (v: unknown): string | null =>
    typeof v === "string" && HEX_RE.test(v) ? v : null;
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
      portalBg:        pickHex(branding.portalBg),
      portalCard:      pickHex(branding.portalCard),
      portalCardDeep:  pickHex(branding.portalCardDeep),
      // Task #1032 — Tekst-/muted-/border-farger plukkes ut på samme
      // måte. Portal-bundlen setter dem som CSS-vars; null => default.
      portalText:      pickHex(branding.portalText),
      portalTextMuted: pickHex(branding.portalTextMuted),
      portalBorder:    pickHex(branding.portalBorder),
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
      // Task #574 — under-tekst-overstyring per feature, parallelt med
      // disabledMessages. Mal-fronten viser butikkens egen forklaring
      // under hovedteksten i FeatureOffBanner når den er satt.
      const disabledDescriptions: Record<string, string> = {};
      for (const row of list) {
        features[row.key] = row.isEnabled;
        if (row.disabledMessage && row.disabledMessage.trim().length > 0) {
          disabledMessages[row.key] = row.disabledMessage;
        }
        if (row.disabledDescription && row.disabledDescription.trim().length > 0) {
          disabledDescriptions[row.key] = row.disabledDescription;
        }
      }
      // Task #2301 — sidetype-capabilities. Mappes til { key: bool }.
      const pageCapabilities: Record<string, boolean> = {};
      try {
        const { listFrontCapabilities } = await import("../services/front-capabilities");
        const caps = await listFrontCapabilities(f.id);
        for (const c of caps) pageCapabilities[c.key] = c.isEnabled;
      } catch (err) {
        logger.warn("StorefrontV1", "listFrontCapabilities failed (defaulting empty)", { error: String(err) });
      }
      ok(res, frontCapabilities, {
        frontId: f.id,
        frontSlug: f.slug,
        features,
        disabledMessages,
        disabledDescriptions,
        pageCapabilities,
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
        disabledDescriptions: {},
        pageCapabilities: {},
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
  //
  // Task #1251 — `?preview=<token>` lar admin dele en signert utkast-
  // lenke som rendrer ulagrede blokker i den ekte storefront-rendereren.
  // Tokenet bærer et snapshot av blokkene; vi bypasser status-/gyldighets-
  // sjekken slik at også inaktive eller ennå-ikke-aktive kampanjer kan
  // forhåndsvises før publisering. Cache-Control settes til no-store
  // for preview-responser så ingen mellomliggende cache holder på dem.
  app.get(`${base}/landing/:slug`, async (req, res) => {
    try {
      const previewToken = typeof req.query.preview === "string" ? req.query.preview.trim() : "";
      if (previewToken) {
        const tokenRow = await consumePreviewToken(previewToken);
        if (!tokenRow || tokenRow.campaignSlug !== req.params.slug) {
          return notFound(res, "landing_preview_not_found");
        }
        const campaign = await getSubscriptionCampaign(tokenRow.campaignId);
        if (!campaign) return notFound(res, "landing_page_not_found");
        const urls = await db
          .select()
          .from(campaignLandingPagesTable)
          .where(eq(campaignLandingPagesTable.campaignId, campaign.id));
        const blocks = tokenRow.snapshot.blocks.length > 0
          ? tokenRow.snapshot.blocks.map((row) => ({
              kind: row.kind,
              props: (row.props ?? {}) as Record<string, unknown>,
              ...(row.styling ? { styling: row.styling as Record<string, unknown> } : {}),
              ...(row.propsBySegment
                ? { propsBySegment: row.propsBySegment as { returning?: Record<string, unknown> | null; subscriber?: Record<string, unknown> | null } }
                : {}),
            }))
          : [
              {
                kind: "hero",
                props: {
                  title: campaign.heroTitle ?? campaign.name,
                  subtitle: campaign.heroSubtitle ?? null,
                  ctaLabel: campaign.ctaLabel ?? null,
                  priceText: campaign.displayPriceText ?? null,
                  cycleText: campaign.displayCycleText ?? null,
                  terms: campaign.termsText ?? null,
                  campaignSlug: campaign.slug,
                  additionalUrls: urls.map((u) => ({ url: u.url, label: u.label, isDefault: u.isDefault })),
                },
              },
            ];
        res.set("Cache-Control", "no-store");
        return ok(res, landingPageSchema, {
          slug: campaign.slug,
          title: campaign.heroTitle ?? campaign.name,
          blocks,
          seo: {
            metaTitle: campaign.metaTitle ?? campaign.heroTitle ?? campaign.name,
            metaDescription: campaign.metaDescription ?? campaign.heroSubtitle ?? campaign.description ?? null,
            ogImage: campaign.ogImage ?? null,
          },
        });
      }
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
  //
  // Task #2779 — leser nå fra `cookie_banner_config` slik at scriptTags
  // pr. kategori som admin har satt i CMP-editoren faktisk når
  // storefronten. Faller tilbake til hardkodede default-kategorier hvis
  // ingen config er lagret ennå. Vi filtrerer scriptTags til kun https://
  // (samme regel som admin-validatoren) for å hindre mixed-content / XSS.
  app.get(
    `${base}/cookie-banner`,
    requireFrontFeature("cookie_banner"),
    async (req, res) => {
      const frontId = frontIdOf(req);
      const { cookieBannerConfig: cookieBannerConfigTable } = await import("@shared/schema");
      const { and, desc, eq, isNull } = await import("drizzle-orm");

      let row: typeof cookieBannerConfigTable.$inferSelect | undefined;
      if (frontId) {
        [row] = await db.select().from(cookieBannerConfigTable)
          .where(and(eq(cookieBannerConfigTable.frontId, frontId), eq(cookieBannerConfigTable.isActive, true)))
          .orderBy(desc(cookieBannerConfigTable.updatedAt)).limit(1);
      }
      if (!row) {
        [row] = await db.select().from(cookieBannerConfigTable)
          .where(and(isNull(cookieBannerConfigTable.frontId), eq(cookieBannerConfigTable.isActive, true)))
          .orderBy(desc(cookieBannerConfigTable.updatedAt)).limit(1);
      }

      const isHttpsUrl = (s: unknown): s is string => {
        if (typeof s !== "string") return false;
        try { return new URL(s).protocol === "https:"; } catch { return false; }
      };

      const placementToPosition = (p: string | null | undefined): "bottom" | "top" | "modal" => {
        if (p === "modal") return "modal";
        // `corner` finnes ikke i kontrakten — mapper til bottom som er
        // nærmest visuelt.
        return "bottom";
      };

      const data = row
        ? {
            enabled: row.isActive,
            position: placementToPosition(row.placement as string | null),
            acceptAllLabel: row.acceptAllLabel,
            rejectAllLabel: row.rejectAllLabel,
            customizeLabel: row.preferencesLabel,
            categories: (Array.isArray(row.purposes) ? row.purposes : []).map((p: any) => ({
              key: String(p.key),
              label: String(p.name ?? p.key),
              description: String(p.description ?? ""),
              required: Boolean(p.required),
              scriptTags: Array.isArray(p.scriptTags) ? p.scriptTags.filter(isHttpsUrl) : [],
            })),
          }
        : {
            enabled: true,
            position: "bottom" as const,
            acceptAllLabel: "Godta alle",
            rejectAllLabel: "Avvis",
            customizeLabel: "Tilpass",
            categories: [
              { key: "necessary",   label: "Nødvendige",   description: "Påkrevd for at siden skal fungere.", required: true,  scriptTags: [] },
              { key: "functional",  label: "Funksjonelle", description: "Husker dine valg og preferanser.",   required: false, scriptTags: [] },
              { key: "analytics",   label: "Statistikk",   description: "Hjelper oss forstå bruksmønstre.",    required: false, scriptTags: [] },
              { key: "marketing",   label: "Markedsføring",description: "Personalisert annonsering.",          required: false, scriptTags: [] },
            ],
          };
      ok(res, cookieBannerConfig, data);
    },
  );

  // ---------------------------------------------------------------
  // (h) Konvertering: bundles, exit-intent, segment-hero
  // ---------------------------------------------------------------

  // GET /bundles?productSku=… — aktive bundles, valgfritt filtrert til
  // de som inneholder gitt komponent-SKU (bruker på produktsiden).
  // Joiner inn produkt-id, navn og pris fra `product_inventory` så
  // BundleBlock kan vise pen tekst og rabatt-prosent uten ekstra kall.
  app.get(
    `${base}/bundles`,
    requireFrontFeature("bundles"),
    async (req: Request, res: Response) => {
      try {
        await ensureInventoryExtTables();
        const productSkuFilter = typeof req.query.productSku === "string" && req.query.productSku.trim()
          ? req.query.productSku.trim()
          : null;
        const productIdFilter = typeof req.query.productId === "string" && req.query.productId.trim()
          ? req.query.productId.trim()
          : null;

        const allBundles = await db.select().from(bundlesTable).where(eq(bundlesTable.status, "active"));
        if (allBundles.length === 0) return ok(res, bundleListResponse, { bundles: [] });

        const ids = allBundles.map((b) => b.id);
        const allComponents = await db.select().from(bundleComponents).where(inArray(bundleComponents.bundleId, ids));

        const componentSkus = Array.from(new Set(allComponents.map((c) => c.componentSku)));
        const inventoryRows = componentSkus.length
          ? await db.select().from(productInventory).where(inArray(productInventory.sku, componentSkus))
          : [];
        const invBySku = new Map(inventoryRows.map((r) => [r.sku, r]));

        // Task #939: slå opp slug for hver komponent som peker til et
        // katalog-produkt, så fronten kan rendre /produkt/:slug-lenker
        // direkte uten et ekstra listProducts-kall.
        const productIds = Array.from(
          new Set(inventoryRows.map((r) => r.productId).filter((id): id is string => !!id)),
        );
        const productRows = productIds.length
          ? await db
              .select({ id: productsTable.id, slug: productsTable.slug })
              .from(productsTable)
              .where(inArray(productsTable.id, productIds))
          : [];
        const slugByProductId = new Map(productRows.map((p) => [p.id, p.slug]));

        const componentsByBundle = new Map<string, typeof allComponents>();
        for (const c of allComponents) {
          const arr = componentsByBundle.get(c.bundleId) ?? [];
          arr.push(c);
          componentsByBundle.set(c.bundleId, arr);
        }

        // Task #1951 — innloggede B2B-kunder med en aktiv prisliste-tildeling
        // skal også se sin prisliste-pris på bundles. Vi slår opp linjen via
        // `bundleSku` (bundles har ikke en produkt-slug), og faller tilbake
        // til prislistens default-rabatt på `bundles.priceOre` slik som for
        // standalone-produkter (jf. Task #1949). Cache-Control flippes til
        // `private` når en kunde har en aktiv prisliste, så delte caches
        // ikke serverer én kundes pris til en annen.
        const bundlePriceList = await getPriceListForRequest(req);
        // Task #2423 — unified bundle-pris (aggregert over komponentene).
        const bundleCtx = await resolveCustomerContext(req);
        // Task #1974 — Bygg unit-price-map for discount-evaluering.
        const unitPriceOreBySku = new Map<string, number | null | undefined>();
        for (const inv of inventoryRows) unitPriceOreBySku.set(inv.sku, inv.priceOre);
        let mapped = await Promise.all(allBundles.map(async (b) => {
          const comps = componentsByBundle.get(b.id) ?? [];
          // Task #1974 — Hvis bundlen har en discount-modell, regn ut effektiv
          // base-pris fra komponentene. Faller tilbake til legacy `priceOre`
          // når ingen modell er satt.
          const discountBase = computeBundleEffectiveBasePriceOre(
            { discountKind: b.discountKind, discountValue: b.discountValue },
            comps,
            unitPriceOreBySku,
          );
          const baseBundlePrice = discountBase ?? b.priceOre ?? null;
          const componentsForPricing = comps.map((c) => {
            const inv = invBySku.get(c.componentSku);
            const productId = inv?.productId ?? null;
            return {
              sku: c.componentSku,
              productSlug: productId ? slugByProductId.get(productId) ?? null : null,
              quantity: c.quantity,
            };
          });
          // Task #2423 — unified-aggregat først (per komponent), legacy
          // prisliste-override etterpå, til slutt discount/base.
          const unifiedBundle = baseBundlePrice !== null
            ? await tryUnifiedStorefrontBundlePriceMinor(
                bundleCtx,
                componentsForPricing.map((c) => {
                  const inv = invBySku.get(c.sku ?? "");
                  return {
                    productId: inv?.productId ?? null,
                    productSlug: c.productSlug,
                    sku: c.sku,
                    quantity: c.quantity,
                  };
                }),
              )
            : null;
          const bundleOverride =
            bundlePriceList && baseBundlePrice !== null
              ? computeBundleOverridePriceMinor(
                  bundlePriceList,
                  { bundleSku: b.bundleSku, components: componentsForPricing },
                  baseBundlePrice,
                )
              : null;
          const effectiveBundlePrice = unifiedBundle ?? bundleOverride ?? baseBundlePrice;
          return {
            id: b.id,
            bundleSku: b.bundleSku,
            name: b.name,
            description: b.description ?? null,
            bundlePriceMinor: effectiveBundlePrice,
            currency: "NOK",
            // Task #1974 — Additive felter mot kontrakten. Klienter som
            // ikke kjenner dem ignorerer dem trygt; B-4 dynamic-render
            // bruker dem til å vise rik bundle-preview.
            kind: b.kind ?? "static",
            productId: b.productId ?? null,
            imageUrl: b.imageUrl ?? null,
            pickInstructions: b.pickInstructions ?? null,
            validFrom: b.validFrom ? b.validFrom.toISOString() : null,
            validTo: b.validTo ? b.validTo.toISOString() : null,
            components: comps.map((c) => {
              const inv = invBySku.get(c.componentSku);
              const productId = inv?.productId ?? null;
              return {
                componentSku: c.componentSku,
                quantity: c.quantity,
                productId,
                productSlug: productId ? slugByProductId.get(productId) ?? null : null,
                name: inv?.productName ?? null,
                unitPriceMinor: inv?.priceOre ?? null,
                // Task #1974 — dynamic-bundle-felter.
                isOptional: c.isOptional ?? false,
                minQuantity: c.minQuantity ?? 1,
                maxQuantity: c.maxQuantity ?? 1,
              };
            }),
          };
        }));

        // Filtrer på produkt-id (foretrukket — fronten kjenner ikke SKU)
        // ved å først løse opp alle SKU-er som hører til det produktet
        // gjennom productInventory.product_id, så matche mot bundle-
        // komponentene. Faller tilbake til SKU-filter for kompatibilitet.
        if (productIdFilter) {
          const skuRows = await db
            .select({ sku: productInventory.sku })
            .from(productInventory)
            .where(eq(productInventory.productId, productIdFilter));
          const skus = new Set(skuRows.map((r) => r.sku));
          if (skus.size === 0) {
            mapped = [];
          } else {
            mapped = mapped.filter((b) => b.components.some((c) => skus.has(c.componentSku)));
          }
        } else if (productSkuFilter) {
          mapped = mapped.filter((b) => b.components.some((c) => c.componentSku === productSkuFilter));
        }

        // Task #1951 — `private` cache når en kunde har en personlig pris-
        // override; ellers beholder vi den delbare CDN-cachen.
        if (bundlePriceList) {
          res.set("Cache-Control", "private, max-age=30");
        } else {
          res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
        }
        ok(res, bundleListResponse, { bundles: mapped });
      } catch (err) {
        logger.error("StorefrontV1", "GET /bundles feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // GET /exit-intent — overlay-konfig (admin-konfigurerbar). Hvis fronten
  // ikke har egen rad, bruker vi global default → og hvis ingen finnes,
  // returnerer vi `enabled:false` så fronten skjuler overlayet.
  app.get(
    `${base}/exit-intent`,
    requireFrontFeature("exit_intent"),
    async (req: Request, res: Response) => {
      try {
        const stored = await readConversionConfig(frontIdOf(req), "exit_intent");
        const parsed = stored ? exitIntentConfig.safeParse(stored) : null;
        const data = parsed && parsed.success ? parsed.data : DEFAULT_EXIT_INTENT;
        res.set("Cache-Control", "private, max-age=30");
        ok(res, exitIntentConfig, data);
      } catch (err) {
        logger.error("StorefrontV1", "GET /exit-intent feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // GET /segment-hero — server-side segment-klassifisering + hero-varianter.
  // Vi leser `mc_segment`-cookien fra request (forwarded via SDK
  // `credentials:'include'`) eller `?segment=`-query (admin-preview).
  // Klienten får tilbake både den valgte segment-strengen OG alle
  // varianter slik at den kan rendre umiddelbart uten flicker.
  app.get(
    `${base}/segment-hero`,
    requireFrontFeature("segment_personalization"),
    async (req: Request, res: Response) => {
      try {
        const stored = await readConversionConfig(frontIdOf(req), "segment_hero") as
          | { enabled?: boolean; variants?: Record<string, SegmentHeroVariant | null> }
          | null;
        const variants = {
          anonymous: stored?.variants?.anonymous ?? DEFAULT_HERO_ANONYMOUS,
          returning: stored?.variants?.returning ?? null,
          subscriber: stored?.variants?.subscriber ?? null,
        };
        const enabled = stored?.enabled !== false;

        // Server-side klassifisering, prioritert:
        //   1. Aktiv kunde-sesjon med aktivt abonnement → "subscriber".
        //      Dette overstyrer cookie/query siden det er autoritativt.
        //   2. Eksplisitt admin-preview ?segment=… for redaktør-flyt.
        //   3. mc_segment-cookie fra forrige besøk (returnerende).
        //   4. Default "anonymous".
        let segment: "anonymous" | "returning" | "subscriber" = "anonymous";

        const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId;
        if (customerId) {
          try {
            const activeSub = await db
              .select({ id: subscriptionsTable.id })
              .from(subscriptionsTable)
              .where(and(
                eq(subscriptionsTable.customerId, customerId),
                inArray(subscriptionsTable.status, ["active", "trialing"]),
              ))
              .limit(1);
            if (activeSub.length > 0) segment = "subscriber";
            else segment = "returning";
          } catch (err) {
            logger.warn("StorefrontV1", "segment-hero: subscription-oppslag feilet", { error: String(err) });
          }
        }

        if (segment === "anonymous") {
          const cookieHeader = req.headers.cookie ?? "";
          const cookieSeg = /(?:^|;\s*)mc_segment=([^;]+)/.exec(cookieHeader)?.[1] ?? null;
          const querySeg = typeof req.query.segment === "string" ? req.query.segment : null;
          const candidate = querySeg || (cookieSeg ? decodeURIComponent(cookieSeg) : null);
          const validated = candidate ? segmentKeySchema.safeParse(candidate) : null;
          if (validated && validated.success) segment = validated.data;
        }

        res.set("Cache-Control", "private, max-age=30");
        ok(res, segmentHeroResponse, { segment, enabled, variants });
      } catch (err) {
        logger.error("StorefrontV1", "GET /segment-hero feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // -----------------------------------------------------------------
  // (b) Checkout / ordre — proxy til eksisterende endepunkter
  // -----------------------------------------------------------------

  app.post(`${base}/checkout/drafts`, requireFrontFeature("checkout"), async (req, res) => {
    const parsed = checkoutDraftRequest.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "Ugyldig checkout-draft", parsed.error.issues);
    const draftId = `draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Autoritativ re-prising av bundle-linjer:
    //   1. Grupper lines på `bundleInstanceId` (én per "Legg alle"-trykk).
    //      Linjer uten instans-id behandles som vanlige produkt-linjer.
    //   2. For hver gruppe slår vi opp bundle + bundleComponents i DB,
    //      og krever at innsendte (componentSku, qty) matcher konfigurert
    //      sammensetning eksakt. Mismatch ⇒ 400.
    //   3. Hver gyldig bundle-instans legger `bundles.priceOre` til
    //      summen — så to instanser av samme bundle prises to ganger.
    //   4. Manglende eller inaktive bundleId ⇒ 400 (vi nekter å re-bruke
    //      klientens unitPriceMinor for noe som hevder å være et bundle).
    const lines = parsed.data.lines;

    type BundleGroup = { bundleId: string; lines: typeof lines };
    const bundleGroups = new Map<string, BundleGroup>();
    const standaloneLines: typeof lines = [];
    for (const l of lines) {
      if (l.bundleInstanceId && l.bundleId) {
        const g = bundleGroups.get(l.bundleInstanceId);
        if (g) {
          if (g.bundleId !== l.bundleId) {
            return badRequest(res, "Bundle-instans inneholder linjer fra ulike bundles", { bundleInstanceId: l.bundleInstanceId });
          }
          g.lines.push(l);
        } else {
          bundleGroups.set(l.bundleInstanceId, { bundleId: l.bundleId, lines: [l] });
        }
      } else if (l.bundleId || l.bundleInstanceId) {
        return badRequest(res, "Bundle-linje mangler bundleId eller bundleInstanceId", {
          productId: l.productId,
        });
      } else {
        standaloneLines.push(l);
      }
    }

    // Task #1949 + #1951 — autoritativ prisliste-override for innloggede
    // B2B-kunder. Vi henter listen ÉN gang her og gjenbruker den både
    // for bundle- og standalone-linjene under.
    const draftPriceList = await getPriceListForRequest(req);

    let bundlePriceTotal = 0;
    if (bundleGroups.size > 0) {
      const uniqueBundleIds = Array.from(new Set(Array.from(bundleGroups.values()).map((g) => g.bundleId)));
      // Task #1974 — laster også discount-kolonner så vi kan evaluere
      // bundle-prisen via `computeBundleEffectiveBasePriceOre` før prisliste-
      // overrideren kjøres.
      let bundleRows: { id: string; bundleSku: string; priceOre: number | null; status: string; discountKind: string | null; discountValue: number | null }[] = [];
      let componentRows: { bundleId: string; componentSku: string; quantity: number }[] = [];
      try {
        bundleRows = await db
          .select({
            id: bundlesTable.id,
            bundleSku: bundlesTable.bundleSku,
            priceOre: bundlesTable.priceOre,
            status: bundlesTable.status,
            discountKind: bundlesTable.discountKind,
            discountValue: bundlesTable.discountValue,
          })
          .from(bundlesTable)
          .where(inArray(bundlesTable.id, uniqueBundleIds));
        componentRows = await db
          .select({ bundleId: bundleComponents.bundleId, componentSku: bundleComponents.componentSku, quantity: bundleComponents.quantity })
          .from(bundleComponents)
          .where(inArray(bundleComponents.bundleId, uniqueBundleIds));
      } catch (err) {
        logger.error("StorefrontV1", "checkout/drafts: bundle DB-oppslag feilet", { error: String(err) });
        return res.status(500).json({ error: "internal_error" });
      }
      const bundleById = new Map(bundleRows.map((r) => [r.id, r]));
      const componentsByBundle = new Map<string, { componentSku: string; quantity: number }[]>();
      for (const c of componentRows) {
        const arr = componentsByBundle.get(c.bundleId) ?? [];
        arr.push({ componentSku: c.componentSku, quantity: c.quantity });
        componentsByBundle.set(c.bundleId, arr);
      }

      // Task #1951 — bygger en sku→slug-tabell for komponentene, slik at
      // `computeBundleOverridePriceMinor` kan slå opp komponent-spesifikke
      // prislinjer (foretrukket via slug). Hopper over når kunden ikke har
      // en aktiv prisliste — da gir komponent-sum-fallbacken aldri treff.
      // Task #1974 — Vi må alltid laste komponent-priser (uavhengig av
      // pricelist) når noen av bundles har en discount-modell, slik at
      // discount-evaluatoren kan regne base-pris fra komponentene.
      // Task #2423 — Vi må alltid laste komponent-slug/productId så
      // unified-aggregat kan slå opp pris per komponent.
      const componentSlugBySku = new Map<string, string | null>();
      const componentProductIdBySku = new Map<string, string | null>();
      const componentPriceOreBySku = new Map<string, number | null | undefined>();
      const anyDiscountBundle = bundleRows.some((b) => (b as { discountKind: string | null }).discountKind);
      const draftBundleCtx = await resolveCustomerContext(req);
      const needsInvLoad = !!draftPriceList || anyDiscountBundle || !!draftBundleCtx;
      if (needsInvLoad) {
        const allComponentSkus = Array.from(new Set(componentRows.map((c) => c.componentSku)));
        if (allComponentSkus.length > 0) {
          try {
            const invRows = await db
              .select({
                sku: productInventory.sku,
                productId: productInventory.productId,
                priceOre: productInventory.priceOre,
              })
              .from(productInventory)
              .where(inArray(productInventory.sku, allComponentSkus));
            const componentProductIds = Array.from(
              new Set(invRows.map((r) => r.productId).filter((id): id is string => !!id)),
            );
            const slugRows = componentProductIds.length
              ? await db
                  .select({ id: productsTable.id, slug: productsTable.slug })
                  .from(productsTable)
                  .where(inArray(productsTable.id, componentProductIds))
              : [];
            const slugByPid = new Map(slugRows.map((r) => [r.id, r.slug]));
            for (const r of invRows) {
              componentSlugBySku.set(r.sku, r.productId ? slugByPid.get(r.productId) ?? null : null);
              componentProductIdBySku.set(r.sku, r.productId ?? null);
              componentPriceOreBySku.set(r.sku, r.priceOre);
            }
          } catch (err) {
            logger.warn("StorefrontV1", "checkout/drafts: komponent-slug-oppslag feilet", { error: String(err) });
          }
        }
      }

      for (const [instanceId, group] of bundleGroups) {
        const b = bundleById.get(group.bundleId);
        if (!b || b.status !== "active" || typeof b.priceOre !== "number") {
          return badRequest(res, "Ukjent eller inaktivt bundle", { bundleId: group.bundleId, bundleInstanceId: instanceId });
        }
        const expected = componentsByBundle.get(group.bundleId) ?? [];
        if (expected.length === 0) {
          return badRequest(res, "Bundle har ingen komponenter konfigurert", { bundleId: group.bundleId });
        }
        // Bygg multimap "expected SKU → qty" og "submitted SKU → qty";
        // krev nøyaktig samme nøkler og tall.
        const expectedMap = new Map<string, number>();
        for (const c of expected) expectedMap.set(c.componentSku, (expectedMap.get(c.componentSku) ?? 0) + c.quantity);
        const submittedMap = new Map<string, number>();
        for (const l of group.lines) submittedMap.set(l.productId, (submittedMap.get(l.productId) ?? 0) + l.qty);
        if (expectedMap.size !== submittedMap.size) {
          return badRequest(res, "Bundle-komponenter matcher ikke konfigurasjonen", { bundleId: group.bundleId, bundleInstanceId: instanceId });
        }
        for (const [sku, qty] of expectedMap) {
          if (submittedMap.get(sku) !== qty) {
            return badRequest(res, "Bundle-komponenter matcher ikke konfigurasjonen", {
              bundleId: group.bundleId,
              bundleInstanceId: instanceId,
              componentSku: sku,
              expectedQty: qty,
              submittedQty: submittedMap.get(sku) ?? 0,
            });
          }
        }
        // Task #1951 — re-pris bundle-instansen mot kundens prisliste når
        // den er aktiv. Tre regler i `computeBundleOverridePriceMinor`:
        // (1) bundle-spesifikk linje via bundleSku, (2) sum av prisliste-
        // priser over komponentene (slug→sku), (3) default-rabatt på
        // `bundles.priceOre`. Ingen override ⇒ standard-pris, som før.
        const componentsForPricing = expected.map((c) => ({
          sku: c.componentSku,
          productSlug: componentSlugBySku.get(c.componentSku) ?? null,
          quantity: c.quantity,
        }));
        // Task #1974 — Discount-modell evalueres FØR prisliste-overrideren
        // så base-prisen som sendes inn reflekterer evt. fixed_total /
        // percent_off_components / fixed_off_components / bxgy.
        const discountBase = computeBundleEffectiveBasePriceOre(
          { discountKind: (b as { discountKind: import("@shared/schema").BundleDiscountKind | null }).discountKind, discountValue: (b as { discountValue: number | null }).discountValue },
          expected,
          componentPriceOreBySku,
        );
        const effectiveBase = discountBase ?? b.priceOre;
        // Task #2423 — unified-aggregat (per komponent) først; deretter
        // legacy prisliste-override; til slutt discount/base.
        const unifiedBundle = await tryUnifiedStorefrontBundlePriceMinor(
          draftBundleCtx,
          expected.map((c) => ({
            productId: componentProductIdBySku.get(c.componentSku) ?? null,
            productSlug: componentSlugBySku.get(c.componentSku) ?? null,
            sku: c.componentSku,
            quantity: c.quantity,
          })),
        );
        const bundleOverride = draftPriceList
          ? computeBundleOverridePriceMinor(
              draftPriceList,
              { bundleSku: b.bundleSku, components: componentsForPricing },
              effectiveBase,
            )
          : null;
        bundlePriceTotal += unifiedBundle ?? bundleOverride ?? effectiveBase;
      }
    }

    let standaloneTotal = 0;
    if (draftPriceList && standaloneLines.length > 0) {
      const slugIds = Array.from(new Set(standaloneLines.map((l) => l.productId)));
      let slugRows: { id: string; slug: string }[] = [];
      try {
        slugRows = await db
          .select({ id: productsTable.id, slug: productsTable.slug })
          .from(productsTable)
          .where(inArray(productsTable.id, slugIds));
      } catch (err) {
        logger.warn("StorefrontV1", "checkout/drafts: slug-oppslag for prisliste feilet", { error: String(err) });
      }
      const slugById = new Map(slugRows.map((r) => [r.id, r.slug]));
      // Task #2410 — Unified-resolver hentes per linje (bak flagget). Vi
      // bruker den fellesnevneren ctx fra request.
      const draftCtx = await resolveCustomerContext(req);
      for (const l of standaloneLines) {
        const slug = slugById.get(l.productId) ?? null;
        const base = l.unitPriceMinor ?? 0;
        const unified = await tryUnifiedStorefrontPriceMinor(
          draftCtx,
          { productId: l.productId, productSlug: slug },
          base,
          l.qty,
        );
        const legacy = computeOverrideUnitPriceMinor(draftPriceList, { productSlug: slug }, base, l.qty);
        const unit = unified ?? legacy ?? base;
        standaloneTotal += unit * l.qty;
      }
    } else {
      // Task #2410 — Selv uten en legacy draftPriceList kan unified-flyten
      // gi en pris (kontrakt eller unified-list assignment uten gammel
      // legacy-tildeling). Forsøk per linje.
      const draftCtxNoLegacy = await resolveCustomerContext(req);
      let slugRows: { id: string; slug: string }[] = [];
      try {
        const ids = Array.from(new Set(standaloneLines.map((l) => l.productId)));
        if (ids.length > 0) {
          slugRows = await db
            .select({ id: productsTable.id, slug: productsTable.slug })
            .from(productsTable)
            .where(inArray(productsTable.id, ids));
        }
      } catch (err) {
        logger.warn("StorefrontV1", "checkout/drafts: slug-oppslag for unified-fallback feilet", { error: String(err) });
      }
      const slugById2 = new Map(slugRows.map((r) => [r.id, r.slug]));
      for (const l of standaloneLines) {
        const base = l.unitPriceMinor ?? 0;
        const slug = slugById2.get(l.productId) ?? null;
        const unified = await tryUnifiedStorefrontPriceMinor(
          draftCtxNoLegacy,
          { productId: l.productId, productSlug: slug },
          base,
          l.qty,
        );
        standaloneTotal += (unified ?? base) * l.qty;
      }
    }
    const totalMinor = bundlePriceTotal + standaloneTotal;

    ok(res, checkoutDraftResponse, {
      draftId,
      totalMinor,
      currency: "NOK",
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    });
  });

  app.post(`${base}/checkout/submit`, requireFrontFeature("checkout"), async (req, res) => {
    const parsed = checkoutSubmitRequest.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "Ugyldig checkout-submit", parsed.error.issues);
    // Task #570 — Vi kaller `handleStorefrontOrderCreate` (eks-`/api/order/create`-
    // handler-en, eksportert fra orders.ts) DIREKTE med en oversatt body.
    // Tidligere gikk vi gjennom callLegacy + URL-mountet legacy-rute, men siden
    // Ditt Produkt kun bruker SDK + v1 har vi droppet legacy-URL-en helt og 410-
    // mountet den. Logikken i `handleStorefrontOrderCreate` er identisk; vi
    // bygger samme legacy-shape body og ser på `{ localOrderId, fraudHeld,
    // status, ... }` for å fylle ut kontrakt-feltene (orderNumber, totalMinor,
    // currency) i v1-svaret.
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
      // Rabattkode forwardes rå; legacy /api/order/create slår opp,
      // re-validerer og innløser usesCount inne i ordre-transaksjonen.
      discountCode: v.discountCode ?? null,
      // Task #836 — videresend kundens BNPL-valg til legacy ordre-
      // opprettelse slik at det persistéres på ordren (audit i
      // `checkout_attempts.metadata.bnplMethod` + senere oppslag fra
      // `psp-session` som setter `payments.metadata.bnplMethod`).
      // Server-siden revaliderer mot `front_bnpl_config`/`bnpl_methods`-
      // feature; ukjente verdier ignoreres trygt.
      bnplMethod: v.bnplMethod ?? null,
      // gavekort forwardes til legacy som lookup-er,
      // re-validerer scope/saldo og kaller redeemGiftCardInTx atomisk
      // i samme ordre-tx. Klientens `appliedAmountOre` brukes som hint;
      // serveren capper alltid mot saldo og ordretotal.
      giftCardCode: v.giftCardCode ?? null,
      appliedAmountOre: v.appliedAmountOre ?? null,
      // Task #829 + #828 — visnings-valuta + locale fra storefronten.
      // Legacy /api/order/create plukker disse opp via createOrder-
      // pipelinen og lagrer dem på `orders.display_currency` /
      // `display_locale` så kvitteringer/admin kan vise dem.
      displayCurrency: v.displayCurrency ?? null,
      displayLocale: v.displayLocale ?? null,
      // Task #758 — innloggede kunder kan innløse lojalitets-poeng på
      // engangskjøp. Klienten har allerede sett en live-preview mot
      // /api/customer-portal/loyalty/preview-redemption; legacy
      // /api/order/create re-validerer saldo, max-prosent og at
      // ordren ikke er en abo-fornyelse atomisk i samme tx.
      redeemPoints: v.redeemPoints ?? undefined,
      // 2-stegs faktura-verifisering: forwarder kundens SMS-kode-token
      // til legacy-handleren som re-validerer mot
      // `invoice_verification`-featuren på fronten og konsumerer
      // token-en (binding mot telefon, 5-min TTL).
      verificationToken: v.verificationToken ?? null,
    };

    let legacy: { status: number; body: unknown };
    try {
      legacy = await callExtractedHandler(__testInternals.orderHandler, req, legacyBody);
    } catch (err) {
      logger.error("StorefrontV1", "checkout/submit kastet", { error: String(err) });
      void recordStorefrontV1WriteFailure({
        route: "POST /api/storefront/v1/checkout/submit",
        frontSlug: frontSlugOf(req),
        httpStatus: 500,
        err,
      });
      return res.status(500).json({ error: "checkout_failed" });
    }

    if (legacy.status >= 400 || !legacy.body || typeof legacy.body !== "object") {
      const body = (legacy.body && typeof legacy.body === "object")
        ? legacy.body as Record<string, unknown>
        : { error: "checkout_failed" };
      const finalStatus = legacy.status >= 400 ? legacy.status : 500;
      // Task #590 — registrer skrivefeil i admin-flaten når
      // legacy-ordrehandleren returnerer 5xx (eller mangler body).
      if (finalStatus >= 500) {
        void recordStorefrontV1WriteFailure({
          route: "POST /api/storefront/v1/checkout/submit",
          frontSlug: frontSlugOf(req),
          httpStatus: finalStatus,
          err: legacy.body,
          reason: "checkout_persist_failed",
        });
      }
      return res.status(finalStatus).json(body);
    }

    const lb = legacy.body as {
      success?: boolean;
      localOrderId?: string;
      fraudHeld?: boolean;
      status?: string;
      subscriptionId?: string | null;
      // Task #758 — legacy returnerer faktisk innløst poeng-rabatt så
      // kvitterings-kontrakten kan vise verdien uten ekstra DB-kall.
      loyaltyPointsRedeemed?: number;
      loyaltyDiscountKr?: number;
    };
    if (!lb.localOrderId) {
      logger.error("StorefrontV1", "checkout/submit: legacy returnerte ingen localOrderId", { body: lb });
      void recordStorefrontV1WriteFailure({
        route: "POST /api/storefront/v1/checkout/submit",
        frontSlug: frontSlugOf(req),
        httpStatus: 500,
        reason: "missing_local_order_id",
      });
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

    // Task #820 — autoritativ live-shopping conversion: hvis ordren ble
    // initiert fra et live-show, slår vi opp showet på (frontId, slug)
    // og skriver én `buy_completed`-event med verifisert orderId og
    // totalMinor. Best-effort — feil her skal aldri blokkere kjøpet.
    if (v.liveShowSlug && lb.localOrderId) {
      try {
        const reqFrontId = frontIdOf(req);
        if (reqFrontId) {
          await ensureLiveShoppingTables();
          const [show] = await db.select({ id: liveShowsTable.id, status: liveShowsTable.status })
            .from(liveShowsTable)
            .where(and(eq(liveShowsTable.frontId, reqFrontId), eq(liveShowsTable.slug, v.liveShowSlug)));
          if (show && show.status !== "draft" && show.status !== "archived") {
            const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId ?? null;
            await db.insert(liveShowEventsTable).values({
              showId: show.id,
              frontId: reqFrontId,
              kind: "buy_completed",
              productSlug: null,
              visitorId: null,
              customerId,
              orderId: lb.localOrderId,
              amountMinor: totalMinor || null,
              metadata: null,
            });
          }
        }
      } catch (err) {
        logger.warn("StorefrontV1", "live-shopping buy_completed-event feilet", { error: String(err) });
      }
    }

    // Task #829 — slå opp `display_currency` på den nylig opprettede
    // ordren slik at klienten kan vise samme valuta som ble vist i
    // kassen. Falles tilbake til klient-hint hvis oppslaget feiler.
    let displayCurrencyForRes: string | null = null;
    try {
      const order = await storage.getOrderById(lb.localOrderId);
      const dc = (order as { displayCurrency?: string | null } | undefined)?.displayCurrency;
      if (typeof dc === "string" && dc.length === 3) displayCurrencyForRes = dc;
    } catch { /* best-effort */ }
    if (!displayCurrencyForRes && typeof v.displayCurrency === "string" && v.displayCurrency.length === 3) {
      displayCurrencyForRes = v.displayCurrency.toUpperCase();
    }

    ok(res, checkoutSubmitResponse, {
      orderId: lb.localOrderId,
      orderNumber,
      status: v1Status,
      totalMinor,
      currency: "NOK",
      displayCurrency: displayCurrencyForRes,
      receiptUrl: null,
      // Task #758 — pass-through fra legacy. Konvertér kr→øre for
      // kontrakten. Default 0 når ingen poeng ble brukt.
      loyaltyDiscountMinor: Math.round((lb.loyaltyDiscountKr ?? 0) * 100),
      loyaltyPointsRedeemed: lb.loyaltyPointsRedeemed ?? 0,
    });
  });

  app.get(`${base}/orders/:orderId`, async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.orderId);
      if (!order) return notFound(res, "order_not_found");
      const data = await buildOrderConfirmationPayload(order);
      ok(res, orderConfirmationResponse, data);
    } catch (err) {
      logger.error("StorefrontV1", "GET /orders/:id feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #766 — Express-kasse start. Bygger en placeholder-ordre med
  // stub-kunde direkte i DB (vi kan ikke kjøre legacy /order/create fordi
  // Vipps-arket fyller inn ekte kundedata først ved completion via
  // webhook). Server kaller deretter Vipps eCom v2-adapteren via samme
  // resolver som /api/checkout/psp-session, og returnerer redirect-URL-en
  // som klienten skal navigere til. SuccessUrl bygges av Origin + path
  // klienten oppga, slik at Vipps redirecter brukeren tilbake til
  // /takk/:orderId på samme storefront-domene.
  app.post(`${base}/checkout/express-start`, requireFrontFeature("checkout"), async (req, res) => {
    const parsed = expressCheckoutStartRequest.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "Ugyldig express-start", parsed.error.issues);
    const v = parsed.data;
    const frontId = frontIdOf(req);

    // ---------------------------------------------------------------
    // (1) Re-pris linjene med EKSAKT samme logikk som /checkout/drafts.
    //     Bundle-linjer slås opp i DB og krever at innsendte
    //     komponenter matcher konfigurasjonen; standalone-linjer bruker
    //     klientens unitPriceMinor (samme tillit som drafts gir, og som
    //     submit-pipelinen senere re-snapshotter mot katalogen). Til
    //     slutt sammenlignes summen mot klientens `expectedTotalMinor`
    //     fra siste draft-svar — mismatch ⇒ 400, så Vipps-arket aldri
    //     viser et annet beløp enn det kunden så i kassen.
    // ---------------------------------------------------------------
    type BundleGroup = { bundleId: string; lines: typeof v.lines };
    const bundleGroups = new Map<string, BundleGroup>();
    const standaloneLines: typeof v.lines = [];
    for (const l of v.lines) {
      if (l.bundleInstanceId && l.bundleId) {
        const g = bundleGroups.get(l.bundleInstanceId);
        if (g) {
          if (g.bundleId !== l.bundleId) {
            return badRequest(res, "Bundle-instans inneholder linjer fra ulike bundles", { bundleInstanceId: l.bundleInstanceId });
          }
          g.lines.push(l);
        } else {
          bundleGroups.set(l.bundleInstanceId, { bundleId: l.bundleId, lines: [l] });
        }
      } else if (l.bundleId || l.bundleInstanceId) {
        return badRequest(res, "Bundle-linje mangler bundleId eller bundleInstanceId", { productId: l.productId });
      } else {
        standaloneLines.push(l);
      }
    }

    // Task #1949 + #1951 — autoritativ prisliste-override for innloggede
    // B2B-kunder. Hent listen ÉN gang og gjenbruk for både bundle- og
    // standalone-linjer slik at totalen matcher det /checkout/drafts
    // returnerte (klienten validerer mot expectedTotalMinor).
    const expressPriceList = await getPriceListForRequest(req);

    let bundlePriceTotal = 0;
    const bundleOrderItemRows: typeof orderItemsTable.$inferInsert[] = [];
    if (bundleGroups.size > 0) {
      const uniqueBundleIds = Array.from(new Set(Array.from(bundleGroups.values()).map((g) => g.bundleId)));
      // Task #1974 — bundle-rows inkluderer discount-kolonner.
      let bundleRows: { id: string; bundleSku: string; name: string | null; priceOre: number | null; status: string; discountKind: string | null; discountValue: number | null }[] = [];
      let componentRows: { bundleId: string; componentSku: string; quantity: number }[] = [];
      try {
        bundleRows = await db
          .select({
            id: bundlesTable.id,
            bundleSku: bundlesTable.bundleSku,
            name: bundlesTable.name,
            priceOre: bundlesTable.priceOre,
            status: bundlesTable.status,
            discountKind: bundlesTable.discountKind,
            discountValue: bundlesTable.discountValue,
          })
          .from(bundlesTable)
          .where(inArray(bundlesTable.id, uniqueBundleIds));
        componentRows = await db
          .select({ bundleId: bundleComponents.bundleId, componentSku: bundleComponents.componentSku, quantity: bundleComponents.quantity })
          .from(bundleComponents)
          .where(inArray(bundleComponents.bundleId, uniqueBundleIds));
      } catch (err) {
        logger.error("StorefrontV1", "express-start: bundle DB-oppslag feilet", { error: String(err) });
        return res.status(500).json({ error: "internal_error" });
      }
      const bundleById = new Map(bundleRows.map((r) => [r.id, r]));
      const componentsByBundle = new Map<string, { componentSku: string; quantity: number }[]>();
      for (const c of componentRows) {
        const arr = componentsByBundle.get(c.bundleId) ?? [];
        arr.push({ componentSku: c.componentSku, quantity: c.quantity });
        componentsByBundle.set(c.bundleId, arr);
      }

      // Task #1951 — bygg sku→slug-tabell for komponenter slik at
      // `computeBundleOverridePriceMinor` kan slå opp komponent-spesifikke
      // prislinjer (foretrukket via slug). Hopper over når kunden ikke har
      // en aktiv prisliste.
      // Task #1974 — laster også priceOre for discount-evaluator når noen
      // av de matchede bundlene har en aktiv discount-modell.
      const componentSlugBySku = new Map<string, string | null>();
      const componentProductIdBySku = new Map<string, string | null>();
      const componentPriceOreBySku = new Map<string, number | null | undefined>();
      const anyDiscountBundleExpress = bundleRows.some((b) => b.discountKind);
      // Task #2423 — alltid last komponent-mapping når kunden har ctx,
      // så unified-aggregat kan slå opp pris pr. komponent.
      const expressBundleCtx = await resolveCustomerContext(req);
      const needsInvLoadExpress = !!expressPriceList || anyDiscountBundleExpress || !!expressBundleCtx;
      if (needsInvLoadExpress) {
        const allComponentSkus = Array.from(new Set(componentRows.map((c) => c.componentSku)));
        if (allComponentSkus.length > 0) {
          try {
            const invRows = await db
              .select({
                sku: productInventory.sku,
                productId: productInventory.productId,
                priceOre: productInventory.priceOre,
              })
              .from(productInventory)
              .where(inArray(productInventory.sku, allComponentSkus));
            const componentProductIds = Array.from(
              new Set(invRows.map((r) => r.productId).filter((id): id is string => !!id)),
            );
            const slugRows = componentProductIds.length
              ? await db
                  .select({ id: productsTable.id, slug: productsTable.slug })
                  .from(productsTable)
                  .where(inArray(productsTable.id, componentProductIds))
              : [];
            const slugByPid = new Map(slugRows.map((r) => [r.id, r.slug]));
            for (const r of invRows) {
              componentSlugBySku.set(r.sku, r.productId ? slugByPid.get(r.productId) ?? null : null);
              componentProductIdBySku.set(r.sku, r.productId ?? null);
              componentPriceOreBySku.set(r.sku, r.priceOre);
            }
          } catch (err) {
            logger.warn("StorefrontV1", "express-start: komponent-slug-oppslag feilet", { error: String(err) });
          }
        }
      }

      for (const [instanceId, group] of bundleGroups) {
        const b = bundleById.get(group.bundleId);
        if (!b || b.status !== "active" || typeof b.priceOre !== "number") {
          return badRequest(res, "Ukjent eller inaktivt bundle", { bundleId: group.bundleId, bundleInstanceId: instanceId });
        }
        const expected = componentsByBundle.get(group.bundleId) ?? [];
        if (expected.length === 0) {
          return badRequest(res, "Bundle har ingen komponenter konfigurert", { bundleId: group.bundleId });
        }
        const expectedMap = new Map<string, number>();
        for (const c of expected) expectedMap.set(c.componentSku, (expectedMap.get(c.componentSku) ?? 0) + c.quantity);
        const submittedMap = new Map<string, number>();
        for (const l of group.lines) submittedMap.set(l.productId, (submittedMap.get(l.productId) ?? 0) + l.qty);
        if (expectedMap.size !== submittedMap.size) {
          return badRequest(res, "Bundle-komponenter matcher ikke konfigurasjonen", { bundleId: group.bundleId, bundleInstanceId: instanceId });
        }
        for (const [sku, qty] of expectedMap) {
          if (submittedMap.get(sku) !== qty) {
            return badRequest(res, "Bundle-komponenter matcher ikke konfigurasjonen", {
              bundleId: group.bundleId, bundleInstanceId: instanceId, componentSku: sku, expectedQty: qty, submittedQty: submittedMap.get(sku) ?? 0,
            });
          }
        }
        // Task #1951 — re-pris bundle-instansen mot kundens prisliste når
        // den er aktiv. Tre regler i `computeBundleOverridePriceMinor`:
        // (1) bundle-spesifikk linje via bundleSku, (2) sum av prisliste-
        // priser over komponentene (slug→sku), (3) default-rabatt på
        // `bundles.priceOre`. Effektiv pris brukes både for total OG
        // snapshot-linjen i `order_items`.
        const componentsForPricing = expected.map((c) => ({
          sku: c.componentSku,
          productSlug: componentSlugBySku.get(c.componentSku) ?? null,
          quantity: c.quantity,
        }));
        // Task #1974 — Discount-modell før prisliste-override (samme
        // mønster som i /checkout/drafts).
        const discountBaseExpress = computeBundleEffectiveBasePriceOre(
          { discountKind: (b as { discountKind: import("@shared/schema").BundleDiscountKind | null }).discountKind, discountValue: (b as { discountValue: number | null }).discountValue },
          expected,
          componentPriceOreBySku,
        );
        const effectiveBaseExpress = discountBaseExpress ?? b.priceOre;
        // Task #2423 — unified-aggregat (per komponent) først; deretter
        // legacy prisliste-override; til slutt discount/base.
        const unifiedBundleExpress = await tryUnifiedStorefrontBundlePriceMinor(
          expressBundleCtx,
          expected.map((c) => ({
            productId: componentProductIdBySku.get(c.componentSku) ?? null,
            productSlug: componentSlugBySku.get(c.componentSku) ?? null,
            sku: c.componentSku,
            quantity: c.quantity,
          })),
        );
        const bundleOverride = expressPriceList
          ? computeBundleOverridePriceMinor(
              expressPriceList,
              { bundleSku: b.bundleSku, components: componentsForPricing },
              effectiveBaseExpress,
            )
          : null;
        const effectiveBundlePrice = unifiedBundleExpress ?? bundleOverride ?? effectiveBaseExpress;
        bundlePriceTotal += effectiveBundlePrice;
        // Persistér én order_items-linje per bundle-komponent. unit_price
        // settes til 0 — bundle-prisen ligger på en egen "bundle-marker"
        // linje under for å bevare totalsum-konsistens med checkout-
        // pipelinen. Snapshotter productName fra hver komponent-linje.
        for (const l of group.lines) {
          bundleOrderItemRows.push({
            orderId: "" /* fylles inn etter insert */,
            productId: l.productId,
            productName: `${b.name ?? "Bundle"} — komponent`,
            productSlug: null,
            sku: null,
            quantity: l.qty,
            unitPrice: 0,
          });
        }
        bundleOrderItemRows.push({
          orderId: "",
          productId: null,
          productName: `Bundle: ${b.name ?? group.bundleId}`,
          productSlug: null,
          sku: null,
          quantity: 1,
          unitPrice: Math.round(effectiveBundlePrice / 100),
        });
      }
    }

    // Standalone-linjer: re-pris med klientens unitPriceMinor (samme
    // som draft); slå opp produktnavn for snapshot på order_items.
    const standaloneIds = Array.from(new Set(standaloneLines.map((l) => l.productId)));
    let productRows: { id: string; name: string; slug: string }[] = [];
    if (standaloneIds.length > 0) {
      try {
        productRows = await db
          .select({ id: productsTable.id, name: productsTable.name, slug: productsTable.slug })
          .from(productsTable)
          .where(inArray(productsTable.id, standaloneIds));
      } catch (err) {
        logger.error("StorefrontV1", "express-start: produkt-oppslag feilet", { error: String(err) });
        return res.status(500).json({ error: "internal_error" });
      }
    }
    const productById = new Map(productRows.map((r) => [r.id, r]));
    const standaloneOrderItemRows: typeof orderItemsTable.$inferInsert[] = [];
    let standaloneTotal = 0;
    // Task #1949 — samme prisliste-override som /checkout/drafts. Når en
    // innlogget B2B-kunde har en aktiv tildeling priser vi linjen om til
    // prislinjens `unitPriceExVat` (eller list-default-rabatten); ellers
    // beholdes klientens `unitPriceMinor`. `expressPriceList` ble hentet
    // ÉN gang lenger opp og deles med bundle-prisingen.
    // Task #2410 — Unified-resolveren konsulteres først per linje (bak flagget).
    const expressCtx = await resolveCustomerContext(req);
    for (const l of standaloneLines) {
      const baseUnit = l.unitPriceMinor ?? 0;
      const p = productById.get(l.productId);
      if (!p) return badRequest(res, "Ukjent produkt", { productId: l.productId });
      const unifiedExp = await tryUnifiedStorefrontPriceMinor(
        expressCtx,
        { productId: p.id, productSlug: p.slug },
        baseUnit,
        l.qty,
      );
      const legacyExp = expressPriceList
        ? computeOverrideUnitPriceMinor(expressPriceList, { productSlug: p.slug }, baseUnit, l.qty)
        : null;
      const unit = unifiedExp ?? legacyExp ?? baseUnit;
      if (unit <= 0) {
        return badRequest(res, "Linje mangler gyldig unitPriceMinor", { productId: l.productId });
      }
      standaloneTotal += unit * l.qty;
      standaloneOrderItemRows.push({
        orderId: "",
        productId: p.id,
        productName: p.name,
        productSlug: p.slug,
        sku: null,
        quantity: l.qty,
        unitPrice: Math.round(unit / 100),
      });
    }

    const amountMinor = bundlePriceTotal + standaloneTotal;
    if (amountMinor <= 0) {
      return badRequest(res, "Ordre-totalen må være positiv");
    }
    if (amountMinor !== v.expectedTotalMinor) {
      return badRequest(res, "Total-sum stemmer ikke med checkout-draft", {
        expectedTotalMinor: v.expectedTotalMinor, computedTotalMinor: amountMinor,
      });
    }

    const productName = standaloneOrderItemRows[0]?.productName ?? bundleOrderItemRows[0]?.productName ?? "Ordre";

    // ---------------------------------------------------------------
    // (2) Opprett ordre + order_items i én transaksjon. Stub-kunde-
    //     feltene overskrives av Vipps-webhooken med ekte data ved
    //     completion (se follow-up #1369).
    // ---------------------------------------------------------------
    const stubPhone = `+47-EXPRESS-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let orderId: string;
    try {
      orderId = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(ordersTable)
          .values({
            firstName: "Express", lastName: "(Vipps)",
            email: "express-pending@matrixcore.no", phone: stubPhone,
            orderValue: Math.round(amountMinor / 100),
            currency: "NOK",
            displayCurrency: v.displayCurrency ?? null,
            displayLocale: v.displayLocale ?? null,
            status: "pending_express",
            paymentMethod: "vipps", paymentStatus: "pending",
            frontId: frontId ?? null,
            verificationStatus: "not_required",
            trackingGateStatus: "approved",
            kind: "online",
          })
          .returning({ id: ordersTable.id });
        const newOrderId = inserted.id;
        const allRows = [...bundleOrderItemRows, ...standaloneOrderItemRows].map((r) => ({
          ...r, orderId: newOrderId,
        }));
        if (allRows.length > 0) {
          await tx.insert(orderItemsTable).values(allRows);
        }
        return newOrderId;
      });
    } catch (err) {
      logger.error("StorefrontV1", "express-start: ordre-insert feilet", { error: String(err) });
      return res.status(500).json({ error: "internal_error" });
    }

    // ---------------------------------------------------------------
    // (3) Bygg absolutte success/cancel-URL-er. Vi tillater BARE
    //     relative paths fra klienten, og host hentes fra fronts.domain
    //     (admin-konfigurert) for fronten — ikke fra request-Origin —
    //     for å hindre at en forfalsket Origin-header får PSP-en til å
    //     redirecte fullført Vipps-betaling til en angriper-host. Hvis
    //     fronten ikke har konfigurert domain faller vi tilbake til
    //     request-Origin men kun hvis hostnavnet matcher request-host
    //     (samme-opprinnelse-sjekk).
    // ---------------------------------------------------------------
    function safePath(p: string, label: string): string | { error: string } {
      if (typeof p !== "string" || !p.startsWith("/") || p.startsWith("//")) {
        return { error: `${label} må være en relativ path som starter med '/'` };
      }
      if (/^\/+(?:https?:|\\)/i.test(p) || p.includes("\\")) {
        return { error: `${label} ugyldig` };
      }
      return p.replace(":orderId", encodeURIComponent(orderId));
    }
    const sp = safePath(v.successPath, "successPath");
    const cp = safePath(v.cancelPath, "cancelPath");
    if (typeof sp !== "string") return badRequest(res, sp.error);
    if (typeof cp !== "string") return badRequest(res, cp.error);

    let trustedOrigin: string | null = null;
    if (frontId) {
      try {
        const [front] = await db
          .select({ domain: frontsTable.domain, hostAliases: frontsTable.hostAliases })
          .from(frontsTable)
          .where(eq(frontsTable.id, frontId))
          .limit(1);
        if (front?.domain) {
          trustedOrigin = `https://${front.domain}`;
        }
      } catch (err) {
        logger.warn("StorefrontV1", "express-start: front-oppslag feilet", { error: String(err) });
      }
    }
    if (!trustedOrigin) {
      // Fallback: bruk request-host (ikke Origin-header) for default-front
      // eller dev. Dette er trygt fordi host-headeren er den nettleseren
      // faktisk koblet til.
      const host = req.get("host");
      if (host) {
        trustedOrigin = `${req.protocol}://${host}`;
      } else {
        await db.update(ordersTable).set({ status: "cancelled" }).where(eq(ordersTable.id, orderId)).catch(() => {});
        return res.status(500).json({ error: "no_trusted_origin", message: "Front mangler konfigurert domain" });
      }
    }
    const successUrl = `${trustedOrigin}${sp}`;
    const cancelUrl = `${trustedOrigin}${cp}`;

    try {
      const { resolveCheckoutProvider } = await import("../checkout/checkout-provider-resolver");
      const { provider } = await resolveCheckoutProvider(frontId ?? null);
      const session = await provider.createCheckoutSession({
        orderId,
        amount: amountMinor,
        currency: "NOK",
        customer: { customerId: null, email: null, name: null, phone: null },
        successUrl,
        cancelUrl,
        description: `Express-kjøp: ${productName}`,
        metadata: { express: "true", source: "storefront-express-start" },
      });
      if (!session.redirectUrl) {
        logger.error("StorefrontV1", "express-start: PSP returnerte ingen redirectUrl", { orderId });
        return res.status(502).json({ error: "psp_no_redirect" });
      }
      ok(res, expressCheckoutStartResponse, {
        orderId,
        redirectUrl: session.redirectUrl,
        provider: v.provider,
        amountMinor,
        currency: "NOK",
      });
    } catch (err) {
      logger.error("StorefrontV1", "express-start: PSP-session feilet", { error: String(err), orderId });
      // Marker ordren som kansellert så den ikke henger som "pending_express"
      // for alltid om PSP-en feiler.
      try {
        await db.update(ordersTable).set({ status: "cancelled" }).where(eq(ordersTable.id, orderId));
      } catch { /* best-effort */ }
      return res.status(502).json({ error: "psp_unavailable" });
    }
  });

  // Task #767 — POST /orders/:orderId/add-line
  // Same-order-add: legger en vare til en EKSISTERENDE ordre i samme
  // fakturagrunnlag (ingen ny kasse, ingen nytt fraktgebyr). Vi godtar
  // bare productId-er som fortsatt er aktive i katalogen, og bare
  // mens ordren er i et "kunde-redigerbart" status-vindu (pending /
  // fraud_held). Ordre som er pakket eller sendt fra 3PL avvises 409
  // — da må kunden gjøre et nytt kjøp i stedet.
  app.post(`${base}/orders/:orderId/add-line`, async (req, res) => {
    const parsed = orderAddLineRequest.safeParse(req.body ?? {});
    if (!parsed.success) {
      return badRequest(res, "Ugyldig add-line-forespørsel", parsed.error.issues);
    }
    const { productId, qty } = parsed.data;
    try {
      const order = await storage.getOrderById(req.params.orderId);
      if (!order) return notFound(res, "order_not_found");
      if (!isOrderEditableForAddLine(order.status ?? "pending")) {
        const body: ErrorResponse = {
          error: "order_locked",
          message: "Ordren kan ikke lenger endres — vennligst gjør et nytt kjøp.",
        };
        return res.status(409).json(body);
      }

      // Slå opp produktet i katalogen — vi godtar ikke vilkårlige
      // productId-er fra klienten. Pris snapshottes server-side så
      // klienten ikke kan diktere unitPrice.
      const productRow = await db
        .select({
          id: productsTable.id,
          name: productsTable.name,
          slug: productsTable.slug,
          status: productsTable.status,
        })
        .from(productsTable)
        .where(eq(productsTable.id, productId))
        .limit(1);
      const product = productRow[0];
      if (!product || product.status !== "active") {
        return notFound(res, "product_not_found");
      }
      const inv = await db
        .select({ priceOre: productInventory.priceOre, sku: productInventory.sku })
        .from(productInventory)
        .where(eq(productInventory.productId, product.id))
        .orderBy(desc(productInventory.updatedAt))
        .limit(5);
      const priced = inv.find((r) => r.priceOre != null && r.priceOre > 0) ?? inv[0];
      const unitPriceMinor = priced?.priceOre ?? 0;
      if (unitPriceMinor <= 0) {
        return badRequest(res, "Produktet har ingen aktiv pris");
      }

      // Snapshot-pris = HELE kroner i `order_items.unit_price` (samme
      // konvensjon som checkout-pipelinen bruker). Vi runder fra øre
      // til nærmeste hele krone for å bevare totalsum-konsistens.
      const unitPriceWhole = Math.round(unitPriceMinor / 100);
      const previousTotal = Number(order.orderValue ?? 0);
      const [addedItem] = await storage.createOrderItems([{
        orderId: order.id,
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        sku: priced?.sku ?? null,
        quantity: qty,
        unitPrice: unitPriceWhole,
      }]);

      // Re-aggreger ordretotal fra alle linjer (inkludert den nye) så
      // ordrebekreftelses-totalen og fakturagrunnlaget speiler samme
      // sannhet. `orderValue` lagres som HELE kroner.
      const allItems = await storage.getOrderItemsByOrderId(order.id);
      const newTotalWhole = allItems.reduce(
        (sum, it) => sum + Number(it.unitPrice ?? 0) * Number(it.quantity ?? 1),
        0,
      );
      await db
        .update(ordersTable)
        .set({ orderValue: newTotalWhole })
        .where(eq(ordersTable.id, order.id));

      const refreshed = await storage.getOrderById(order.id);

      // Task #1129 — propagér endringen ut til audit-log, regnskaps-/
      // 3PL-konnektorer og en e-post-bekreftelse til kunden. Gjøres
      // best-effort etter at ordren er konsistent oppdatert i DB-en
      // slik at en feil i e-post eller connector-signal aldri velter
      // selve add-line-responsen.
      if (addedItem) {
        const ipAddress =
          (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim()
          ?? req.socket?.remoteAddress
          ?? null;
        await applyOrderAddLineEffects({
          order: refreshed ?? order,
          addedItem,
          previousTotal,
          newTotal: newTotalWhole,
          ipAddress,
        });
      }

      const data = await buildOrderConfirmationPayload(refreshed ?? order);
      ok(res, orderConfirmationResponse, data);
    } catch (err) {
      logger.error("StorefrontV1", "POST /orders/:id/add-line feilet", {
        orderId: req.params.orderId,
        productId,
        error: String(err),
      });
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
  // (c2) GDPR DSR — data-eksport / sletting (Task #2488)
  // -----------------------------------------------------------------
  // Kunden ber om eksport eller sletting fra /min-side. Idempotent —
  // én aktiv sak per (customer, kind) av gangen. Bekreftelses-e-post
  // sendes per-front via Resend (sendDsrAck). Tenant-id snapshottes
  // fra fronten ved opprettelse for admin-kø-scoping.
  const dsrCreateSchema = z.object({ kind: z.enum(["export", "delete"]) });

  app.post(
    `${base}/me/dsr`,
    requireFrontFeature("customer_portal"),
    async (req, res) => {
      const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId;
      if (!customerId) return res.status(401).json({ error: "not_authenticated" });
      const parsed = dsrCreateSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

      const { db: ldb } = await import("../db");
      const { dsarRequests, customers: customersTbl } = await import("@shared/schema");
      const { and, eq, inArray } = await import("drizzle-orm");

      const [cust] = await ldb.select().from(customersTbl).where(eq(customersTbl.id, customerId)).limit(1);
      if (!cust) return res.status(401).json({ error: "customer_not_found" });

      // Idempotent: bare én aktiv sak per type.
      const [existing] = await ldb.select().from(dsarRequests).where(and(
        eq(dsarRequests.customerId, customerId),
        eq(dsarRequests.kind, parsed.data.kind),
        inArray(dsarRequests.status, ["pending", "in_progress"]),
      )).limit(1);
      if (existing) return res.status(409).json({ error: "active_request_exists", id: existing.id });

      const front = req.front?.front;
      const slaDeadline = new Date(Date.now() + 30 * 86400_000);
      const [created] = await ldb.insert(dsarRequests).values({
        customerId: cust.id,
        email: cust.email,
        phone: cust.phone,
        frontId: front?.id ?? null,
        tenantId: front?.tenantId ?? null,
        kind: parsed.data.kind,
        status: "pending",
        slaDeadline,
        scheduledDeleteAt: parsed.data.kind === "delete" ? slaDeadline : null,
      }).returning();

      // Send bekreftelse + audit (fire-and-forget for ack-e-posten).
      (async () => {
        try {
          const { sendDsrAck } = await import("../services/gdpr/email");
          const ok = await sendDsrAck(created);
          if (ok) {
            await ldb.update(dsarRequests).set({ ackedAt: new Date(), updatedAt: new Date() }).where(eq(dsarRequests.id, created.id));
          }
        } catch { /* logged inside */ }
      })();

      try {
        const { logAuditSystem } = await import("../audit");
        await logAuditSystem({
          actor: `customer:${cust.id}`,
          action: `dsr.create.${parsed.data.kind}`,
          entityType: "dsar_request",
          entityId: created.id,
          details: { tenantId: front?.tenantId ?? null, frontId: front?.id ?? null },
        });
      } catch { /* non-fatal */ }

      return res.json({
        id: created.id,
        kind: created.kind,
        status: created.status,
        requestedAt: created.requestedAt,
        slaDeadline: created.slaDeadline,
      });
    },
  );

  app.get(
    `${base}/me/dsr/:id`,
    requireFrontFeature("customer_portal"),
    async (req, res) => {
      const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId;
      if (!customerId) return res.status(401).json({ error: "not_authenticated" });
      const { db: ldb } = await import("../db");
      const { dsarRequests } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const [row] = await ldb.select().from(dsarRequests).where(eq(dsarRequests.id, req.params.id)).limit(1);
      if (!row || row.customerId !== customerId) return res.status(404).json({ error: "not_found" });
      return res.json({
        id: row.id,
        kind: row.kind,
        status: row.status,
        requestedAt: row.requestedAt,
        ackedAt: row.ackedAt,
        completedAt: row.completedAt,
        slaDeadline: row.slaDeadline,
        scheduledDeleteAt: row.scheduledDeleteAt,
        exportReady: row.kind === "export" && row.status === "completed" && Boolean(row.exportObjectPath),
        exportExpiresAt: row.exportExpiresAt,
        rejectReason: row.rejectReason,
      });
    },
  );

  // Signed-link til ZIP. Gyldig 15 min. Krever at admin har bygget eksporten.
  app.get(
    `${base}/me/dsr/:id/download`,
    requireFrontFeature("customer_portal"),
    async (req, res) => {
      const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId;
      if (!customerId) return res.status(401).json({ error: "not_authenticated" });
      const { db: ldb } = await import("../db");
      const { dsarRequests } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const [row] = await ldb.select().from(dsarRequests).where(eq(dsarRequests.id, req.params.id)).limit(1);
      if (!row || row.customerId !== customerId) return res.status(404).json({ error: "not_found" });
      if (row.kind !== "export" || row.status !== "completed" || !row.exportObjectPath) {
        return res.status(400).json({ error: "export_not_ready" });
      }
      if (row.exportExpiresAt && new Date(row.exportExpiresAt) < new Date()) {
        return res.status(410).json({ error: "export_expired" });
      }
      const { signDownloadUrl } = await import("../services/gdpr/export-worker");
      const url = await signDownloadUrl(row.exportObjectPath);
      if (!url) return res.status(503).json({ error: "object_storage_unavailable" });
      return res.json({ url, expiresInSec: 900 });
    },
  );

  app.delete(
    `${base}/me/dsr/:id`,
    requireFrontFeature("customer_portal"),
    async (req, res) => {
      const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId;
      if (!customerId) return res.status(401).json({ error: "not_authenticated" });
      const { db: ldb } = await import("../db");
      const { dsarRequests } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const [row] = await ldb.select().from(dsarRequests).where(eq(dsarRequests.id, req.params.id)).limit(1);
      if (!row || row.customerId !== customerId) return res.status(404).json({ error: "not_found" });
      if (row.status === "completed") return res.status(400).json({ error: "already_completed" });
      const [updated] = await ldb.update(dsarRequests).set({
        status: "cancelled",
        processedBy: "customer",
        updatedAt: new Date(),
      }).where(eq(dsarRequests.id, row.id)).returning();
      try {
        const { logAuditSystem } = await import("../audit");
        await logAuditSystem({
          actor: `customer:${customerId}`,
          action: "dsr.cancel",
          entityType: "dsar_request",
          entityId: row.id,
          details: { tenantId: row.tenantId },
        });
      } catch { /* non-fatal */ }
      return res.json({ id: updated.id, status: updated.status });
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
        // Task #622 — videresend slug så product_reviews.product_slug
        // populeres ved innsending. Aggregatoren faller tilbake på
        // order_items.product_slug hvis denne mangler, men direkte
        // attribuering blir mer presis.
        productSlug: v.productSlug ?? undefined,
        reviewToken: v.orderToken ?? undefined,
      };
      // Task #570 — Vi kaller `handleStorefrontReviewSubmit` (eks-`/api/reviews`-
      // handler-en) direkte. Legacy-URL-en finnes ikke lenger som rute (den er
      // 410-mountet i `server/routes.ts`); v1 bruker funksjonen som er
      // eksportert fra reviews.ts uten å gå gjennom callLegacy.
      let legacy: { status: number; body: unknown };
      try {
        legacy = await callExtractedHandler(__testInternals.reviewHandler, req, legacyBody);
      } catch (err) {
        logger.error("StorefrontV1", "POST /reviews kastet", { error: String(err) });
        void recordStorefrontV1WriteFailure({
          route: "POST /api/storefront/v1/reviews",
          frontSlug: frontSlugOf(req),
          httpStatus: 500,
          err,
        });
        res.status(500).json({ error: "internal_error" });
        return;
      }
      // Task #590 — registrer skrivefeil i admin-flaten når den
      // forwardede legacy-handleren returnerer en server-feil.
      if (legacy.status >= 500) {
        void recordStorefrontV1WriteFailure({
          route: "POST /api/storefront/v1/reviews",
          frontSlug: frontSlugOf(req),
          httpStatus: legacy.status,
          err: legacy.body,
          reason: "review_persist_failed",
        });
      }
      res.status(legacy.status).json(legacy.body ?? { ok: true });
    },
  );

  // Task #2191 — Video-anmeldelser. Klienten ber om signert PUT-URL,
  // laster opp video + thumbnail direkte til objekt-storage, og POSTer
  // deretter URL-ene + kontaktdata. Vi gjenbruker den eksisterende
  // `/api/reviews/upload`-flyten via storage-service-en og persisterer
  // i `video_reviews` med status="pending" for admin-moderering.
  const VIDEO_REVIEW_ALLOWED_TYPES = [
    "video/mp4",
    "video/quicktime",
    "image/jpeg",
    "image/png",
    "image/webp",
  ];
  const VIDEO_REVIEW_MAX_BYTES = 60 * 1024 * 1024; // 50 MB video + headroom for thumbnail.
  const VIDEO_REVIEW_MAX_VIDEO_BYTES = 50 * 1024 * 1024; // Hard cap for serverside-validert video.
  const VIDEO_REVIEW_MAX_DURATION_SEC = 60;
  const VIDEO_REVIEW_VALID_FORMAT_TOKENS = ["mp4", "mov", "quicktime", "m4v", "isom", "mp42"];

  // Sjekker første bytes av nedlastet video for å verifisere at det
  // faktisk er en MP4/MOV-container (ISO base media format har "ftyp"
  // ved offset 4). Dette stopper trivielle uploads av f.eks. .exe/.zip
  // som hevder Content-Type: video/mp4.
  function hasIsoBaseMediaMagic(head: Buffer): boolean {
    if (head.length < 12) return false;
    return head.slice(4, 8).toString("ascii") === "ftyp";
  }

  app.post(
    `${base}/reviews/video/upload-url`,
    requireFrontFeature("reviews"),
    async (req, res) => {
      try {
        const name = typeof req.body?.name === "string" ? req.body.name : "";
        const contentType = typeof req.body?.contentType === "string" ? req.body.contentType : "";
        const size = Number(req.body?.size ?? 0);
        if (!name || !contentType) {
          return res.status(400).json({ error: "Filnavn og type er påkrevd" });
        }
        if (!VIDEO_REVIEW_ALLOWED_TYPES.includes(contentType)) {
          return res.status(400).json({ error: "Kun MP4 og MOV er tillatt" });
        }
        if (Number.isFinite(size) && size > VIDEO_REVIEW_MAX_BYTES) {
          return res.status(400).json({ error: "Filen er for stor (maks 50 MB)" });
        }
        const { ObjectStorageService, uploadRequiredHeadersFor } = await import(
          "../replit_integrations/object_storage/objectStorage"
        );
        const svc = new ObjectStorageService();
        // Task #2230 — Tag video-anmeldelser slik at orphan-cleanup kan
        // rapportere "video_review" som kilde for forlatte uploads.
        const uploadUrl = await svc.getObjectEntityUploadURL("video_review");
        const objectPath = svc.normalizeObjectEntityPath(uploadUrl);
        // Task #2866 — Storage-cost emittes POST-upload via canonical
        // ACL-finalize, ikke her. Forhindrer over-attribusjon av
        // forlatte uploads.
        // Vi returnerer KUN objectPath — server resolverer kanonisk
        // public-URL ved persist (slik at klient ikke trenger å vite
        // hvilken origin som serverer /objects).
        res.json({ uploadUrl, objectPath, requiredHeaders: uploadRequiredHeadersFor("video_review") });
      } catch (err) {
        logger.error("StorefrontV1", "POST /reviews/video/upload-url feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Resultat fra validateAndProcessVideo. `ok=false` betyr at vi har slettet
  // det opplastede objektet og at klienten skal få 400 med oppgitt grunn.
  type VideoProcessResult =
    | { ok: true; durationSec: number | null; thumbnailObjectPath: string | null }
    | { ok: false; status: 400; error: string };

  // Laster ned video-objektet, verifiserer at det faktisk er en
  // MP4/MOV-fil (magic bytes + ffprobe + duration), og produserer en
  // thumbnail i én pass slik at vi ikke laster ned to ganger. Sletter
  // objektet fra storage hvis validering feiler.
  async function validateAndProcessVideo(videoPath: string): Promise<VideoProcessResult> {
    const fs = await import("node:fs/promises");
    const fssync = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const { randomUUID } = await import("node:crypto");
    const { ObjectStorageService } = await import(
      "../replit_integrations/object_storage/objectStorage"
    );
    const svc = new ObjectStorageService();

    // Hent fil-referanse + metadata først så vi kan avvise altfor store
    // objekter uten å laste ned hele blob-en.
    const file = await svc.getObjectEntityFile(videoPath);
    let fileSize = 0;
    try {
      const [meta] = await file.getMetadata();
      const sizeRaw = (meta as { size?: string | number } | null)?.size;
      fileSize = typeof sizeRaw === "string" ? Number(sizeRaw) : Number(sizeRaw ?? 0);
    } catch {
      fileSize = 0;
    }
    const deleteObject = async () => {
      try { await file.delete({ ignoreNotFound: true }); } catch (err) {
        logger.warn("StorefrontV1", "Klarte ikke slette ugyldig video-objekt", { error: String(err), videoPath });
      }
    };
    if (Number.isFinite(fileSize) && fileSize > VIDEO_REVIEW_MAX_VIDEO_BYTES) {
      await deleteObject();
      return { ok: false, status: 400, error: "Filen er for stor (maks 50 MB)" };
    }

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "vrev-"));
    const localVideo = path.join(tmpDir, `in-${randomUUID()}.mp4`);
    const localThumb = path.join(tmpDir, `out-${randomUUID()}.jpg`);
    const cleanupTmp = async () => {
      try { await fs.rm(tmpDir, { recursive: true, force: true }); } catch { /* ignorer */ }
    };

    try {
      // Last ned til lokal disk, men avbryt hvis vi overskrider 50 MB
      // (i tilfelle metadata.size manglet eller var feil).
      let downloaded = 0;
      let aborted = false;
      await new Promise<void>((resolve, reject) => {
        const ws = fssync.createWriteStream(localVideo);
        const rs = file.createReadStream();
        rs.on("data", (chunk: Buffer) => {
          downloaded += chunk.length;
          if (downloaded > VIDEO_REVIEW_MAX_VIDEO_BYTES) {
            aborted = true;
            rs.destroy();
            ws.destroy();
            reject(new Error("video_too_large"));
          }
        });
        rs.pipe(ws).on("finish", () => resolve()).on("error", reject);
        ws.on("error", reject);
      }).catch(async (err) => {
        if (aborted) {
          await deleteObject();
          throw new Error("video_too_large");
        }
        throw err;
      });

      // Magic-byte sjekk: ISO base media (mp4/mov) starter med "ftyp"
      // ved offset 4. Avviser kjapt zip/exe/png/etc.
      const fd = await fs.open(localVideo, "r");
      const head = Buffer.alloc(32);
      try {
        await fd.read(head, 0, 32, 0);
      } finally {
        await fd.close();
      }
      if (!hasIsoBaseMediaMagic(head)) {
        await deleteObject();
        return { ok: false, status: 400, error: "Filen er ikke en gyldig MP4/MOV-video" };
      }

      // fluent-ffmpeg har ikke @types-pakke installert. Vi importerer
      // dynamisk og kaster til en minimal lokal type som dekker presist
      // det subsettet av API-et vi bruker (ffprobe + runner-kjede).
      interface FfprobeStream { codec_type?: string }
      interface FfprobeData {
        format?: { duration?: number; format_name?: string };
        streams?: FfprobeStream[];
      }
      interface FfmpegRunner {
        seekInput(seconds: number): FfmpegRunner;
        frames(count: number): FfmpegRunner;
        size(spec: string): FfmpegRunner;
        output(path: string): FfmpegRunner;
        on(event: "end", cb: () => void): FfmpegRunner;
        on(event: "error", cb: (err: Error) => void): FfmpegRunner;
        run(): void;
      }
      interface FfmpegFactory {
        (input: string): FfmpegRunner;
        ffprobe(file: string, cb: (err: Error | null, data: FfprobeData) => void): void;
      }
      const ffmpegMod = (await import("fluent-ffmpeg")) as unknown as
        { default: FfmpegFactory } | FfmpegFactory;
      const ffmpeg: FfmpegFactory =
        "default" in ffmpegMod ? ffmpegMod.default : (ffmpegMod as FfmpegFactory);

      // Probe format + streams. ffprobe er sannhetskilde — hvis det
      // ikke kan tolke fila, er det ingen video.
      const probe = await new Promise<FfprobeData | null>((resolve) => {
        ffmpeg.ffprobe(localVideo, (err: Error | null, data: FfprobeData) => {
          if (err) return resolve(null);
          resolve(data);
        });
      });
      if (!probe) {
        await deleteObject();
        return { ok: false, status: 400, error: "Filen kunne ikke tolkes som video" };
      }
      const formatName = (probe.format?.format_name ?? "").toLowerCase();
      const formatOk = VIDEO_REVIEW_VALID_FORMAT_TOKENS.some((tok) => formatName.includes(tok));
      const hasVideoStream = (probe.streams ?? []).some((s) => s.codec_type === "video");
      if (!formatOk || !hasVideoStream) {
        await deleteObject();
        return { ok: false, status: 400, error: "Filen er ikke en gyldig MP4/MOV-video" };
      }
      const rawDuration = probe.format?.duration;
      if (typeof rawDuration !== "number" || !isFinite(rawDuration) || rawDuration <= 0) {
        // Hvis ffprobe ikke kan bestemme varighet kan vi heller ikke
        // håndheve 60-sek-grensen — avvis for å lukke loophole-en.
        await deleteObject();
        return { ok: false, status: 400, error: "Filen kunne ikke tolkes som video" };
      }
      const durationSec = Math.round(rawDuration);
      if (durationSec > VIDEO_REVIEW_MAX_DURATION_SEC) {
        await deleteObject();
        return { ok: false, status: 400, error: "Videoen er for lang (maks 60 sek)" };
      }

      // Best-effort thumbnail. Ved feil her returnerer vi fortsatt
      // ok=true, slik at en gyldig video aldri blokkeres pga. thumbnail-feil.
      let thumbnailObjectPath: string | null = null;
      try {
        const seek = durationSec ? Math.min(1, durationSec * 0.1) : 1;
        await new Promise<void>((resolve, reject) => {
          ffmpeg(localVideo)
            .seekInput(seek)
            .frames(1)
            .size("720x?")
            .output(localThumb)
            .on("end", () => resolve())
            .on("error", reject)
            .run();
        });
        const sharp = (await import("sharp")).default;
        const optimized = await sharp(localThumb).jpeg({ quality: 80 }).toBuffer();
        // Task #2230 — Server-generert thumbnail for video-anmeldelse
        // tagges som "video_review" og må sende `x-goog-meta-source` ved
        // PUT siden URL-en er signert med en bundet extension header.
        const { uploadRequiredHeadersFor: thumbHeaders } = await import(
          "../replit_integrations/object_storage/objectStorage"
        );
        const uploadUrl = await svc.getObjectEntityUploadURL("video_review");
        const putRes = await fetch(uploadUrl, {
          method: "PUT",
          body: optimized,
          headers: { "Content-Type": "image/jpeg", ...thumbHeaders("video_review") },
        });
        if (!putRes.ok) throw new Error(`thumbnail upload failed: ${putRes.status}`);
        thumbnailObjectPath = svc.normalizeObjectEntityPath(uploadUrl);
      } catch (err) {
        logger.warn("StorefrontV1", "Kunne ikke generere video-thumbnail", { error: String(err), videoPath });
      }

      return { ok: true, durationSec, thumbnailObjectPath };
    } catch (err) {
      if (err instanceof Error && err.message === "video_too_large") {
        return { ok: false, status: 400, error: "Filen er for stor (maks 50 MB)" };
      }
      throw err;
    } finally {
      await cleanupTmp();
    }
  }


  app.post(
    `${base}/reviews/video`,
    requireFrontFeature("reviews"),
    async (req, res) => {
      const parsed = videoReviewSubmitRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig videoanmeldelse", parsed.error.issues);
      const v = parsed.data;
      if (!v.videoPath.startsWith("/objects/")) {
        return badRequest(res, "Ugyldig videoPath", []);
      }
      try {
        // Task #2221 — hvis klienten har lastet opp en egen thumbnail
        // via /reviews/video/upload-url (som aksepterer image-MIME),
        // må vi verifisere at det faktisk er et gyldig bilde
        // (magic bytes JPEG/PNG/WebP + maks 5 MB + Sharp kan dekode).
        // Ugyldige objekter slettes fra storage og vi returnerer 400.
        let clientThumbnailPath: string | null = null;
        if (v.thumbnailPath) {
          if (!v.thumbnailPath.startsWith("/objects/")) {
            return badRequest(res, "Ugyldig thumbnailPath", []);
          }
          const { validatePersistedImage } = await import(
            "../services/image-upload-validator"
          );
          const imgResult = await validatePersistedImage(v.thumbnailPath);
          if (!imgResult.ok) {
            return res.status(400).json({ error: "invalid_thumbnail", message: imgResult.message });
          }
          clientThumbnailPath = v.thumbnailPath;
        }

        // Server-side validering: verifiser at objektet faktisk er en
        // MP4/MOV-video (magic bytes + ffprobe), at størrelsen er ≤ 50 MB
        // og varighet ≤ 60 sek. Ugyldige objekter slettes og vi 400-er.
        const processed = await validateAndProcessVideo(v.videoPath);
        if (!processed.ok) {
          return res.status(processed.status).json({ error: processed.error });
        }
        const { thumbnailObjectPath, durationSec } = processed;
        // Klient-supplert thumbnail (validert over) overstyrer den
        // ffmpeg-genererte fallback-en. Server-thumbnailen brukes når
        // klienten ikke sendte noen.
        const effectiveThumbnailPath = clientThumbnailPath ?? thumbnailObjectPath;
        // Task #2866 — Post-upload confirmed: klienten har fullført PUT
        // og refererer her til reelle objekter. Emitter storage-cost
        // basert på faktisk filstørrelse fra GCS. Idempotent via refId.
        try {
          const { recordObjectStorageCostByPathBestEffort } = await import(
            "../services/observability/tenant-cost-emitter"
          );
          const vrTenantId = (req.front?.front as { tenantId?: string | null } | undefined)?.tenantId ?? null;
          const vrFrontId = (req.front?.front as { id?: string } | undefined)?.id ?? null;
          const vrOrgId = (req.front?.front as { organizationId?: string | null } | undefined)?.organizationId ?? null;
          void recordObjectStorageCostByPathBestEffort({
            tenantId: vrTenantId, frontId: vrFrontId, organizationId: vrOrgId,
            objectPath: v.videoPath, subCategory: "video_review",
          });
          if (effectiveThumbnailPath) {
            void recordObjectStorageCostByPathBestEffort({
              tenantId: vrTenantId, frontId: vrFrontId, organizationId: vrOrgId,
              objectPath: effectiveThumbnailPath, subCategory: "video_review_thumb",
            });
          }
        } catch { /* best-effort */ }
        const videoUrl = resolveObjectPublicUrl(req, v.videoPath);
        const thumbnailUrl = effectiveThumbnailPath ? resolveObjectPublicUrl(req, effectiveThumbnailPath) : undefined;
        const created = await storage.createVideoReview({
          firstName: v.firstName,
          lastName: v.lastName,
          email: v.email,
          phone: v.phone,
          videoUrl,
          videoPath: v.videoPath,
          thumbnailUrl,
          duration: durationSec ?? undefined,
          socialMediaLink: v.socialMediaLink,
          termsAccepted: true,
          ageConfirmed: true,
          status: "pending",
        } as Parameters<typeof storage.createVideoReview>[0]);
        res.status(201).json({ ok: true, id: created.id });
      } catch (err) {
        logger.error("StorefrontV1", "POST /reviews/video feilet", { error: String(err) });
        void recordStorefrontV1WriteFailure({
          route: "POST /api/storefront/v1/reviews/video",
          frontSlug: frontSlugOf(req),
          httpStatus: 500,
          err,
          reason: "video_review_persist_failed",
        });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Task #2204 — GET /reviews/videos
  // Returnerer godkjente video-anmeldelser for visning på storefronten.
  // Gated på `reviews`-featuren (samme gate som tekst-anmeldelser).
  app.get(
    `${base}/reviews/videos`,
    requireFrontFeature("reviews"),
    async (req, res) => {
      try {
        const limitRaw = Number(req.query.limit ?? 12);
        const limit = Math.max(1, Math.min(50, Number.isFinite(limitRaw) ? limitRaw : 12));
        const data = await storage.getStorefrontVideoReviews({ limit });
        res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
        res.set("Vary", "X-Front-Slug");
        ok(res, videoReviewListResponse, data);
      } catch (err) {
        logger.error("StorefrontV1", "GET /reviews/videos feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // -----------------------------------------------------------------
  // (e2) Exit-intent lead-capture — gated på exit_intent
  // -----------------------------------------------------------------
  //
  // Tar imot e-post fra exit-intent-overlayet, validerer den, lager en
  // marketing-samtykke-rad i `consent_log` (slik at admin har audit-spor
  // på at brukeren faktisk samtykket til markedsførings-kontakt) og
  // returnerer den admin-konfigurerte rabattkoden tilbake til klienten.
  // Klienten kan da vise koden umiddelbart; e-post-utsending kan kobles
  // på senere via samme endpoint uten kontrakts-endring.
  app.post(
    `${base}/exit-intent/lead`,
    requireFrontFeature("exit_intent"),
    async (req: Request, res: Response) => {
      const parsed = exitIntentLeadRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig lead", parsed.error.issues);
      const { email, code } = parsed.data;

      // Hent admin-konfigurert kode hvis fronten ikke sendte med (gjør
      // klienten authoritative-by-default men sikrer at server alltid
      // svarer med en kode hvis admin har konfigurert én).
      let resolvedCode: string | null = code ?? null;
      try {
        const stored = await readConversionConfig(frontIdOf(req), "exit_intent");
        const exit = stored ? exitIntentConfig.safeParse(stored) : null;
        if (!resolvedCode && exit?.success && exit.data.discountCode) {
          resolvedCode = exit.data.discountCode;
        }
      } catch (err) {
        logger.warn("StorefrontV1", "exit-intent/lead: kunne ikke lese konfig", { error: String(err) });
      }

      const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId
        ?? crypto
          .createHash("sha256")
          .update(`${req.sessionID ?? ""}|${email}`)
          .digest("hex")
          .slice(0, 32);
      const ip = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim()
        ?? req.ip
        ?? null;

      let consentId: string | null = null;
      try {
        const result = await recordConsent({
          customerId: null,
          visitorHash,
          frontId: req.front?.front?.id ?? null,
          purposes: { marketing: true },
          source: "api",
          ip,
          userAgent: (req.headers["user-agent"] as string | undefined) ?? null,
        });
        consentId = result.id;
      } catch (err) {
        logger.error("StorefrontV1", "exit-intent/lead: recordConsent feilet", {
          error: String(err),
        });
        // Vi feiler hardt slik at klienten kan retry-e — det er bedre å
        // miste en lead enn å stille tape audit-sporet.
        return res.status(500).json({ error: "lead_persist_failed" });
      }

      logger.info("StorefrontV1", "exit-intent/lead: registrert", {
        frontId: req.front?.front?.id ?? null,
        emailDomain: email.split("@")[1] ?? null,
        hasCode: Boolean(resolvedCode),
      });

      return ok(res, exitIntentLeadResponse, {
        ok: true as const,
        code: resolvedCode,
        consentId,
      });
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
      // Task #2887 — for kind="cookies" sender CMP-banneret med hele
      // per-kategori-state + admin-bumpet bannerVersion. Vi fletter da
      // ALLE kategoriene inn i purposes (slik at å avvise marketing
      // overstyrer en tidligere accept) i stedet for bare "cookies".
      // For andre kinds beholder vi den klassiske { [kind]: granted }-
      // semantikken.
      const purposes: Record<string, boolean> = v.kind === "cookies" && v.categories
        ? { ...v.categories }
        : { [v.kind]: v.granted };
      const result = await recordConsent({
        customerId: v.customerId ?? null,
        visitorHash,
        frontId: req.front?.front?.id ?? null,
        purposes,
        source: v.kind === "cookies" && v.categories ? "banner" : "api",
        bannerVersion: v.bannerVersion ?? null,
        ip,
        userAgent: (req.headers["user-agent"] as string | undefined) ?? null,
      });
      res.status(201).json({ id: result.id, kind: v.kind, granted: v.granted });
    } catch (err) {
      logger.error("StorefrontV1", "consent: insert feilet", { error: String(err) });
      void recordStorefrontV1WriteFailure({
        route: "POST /api/storefront/v1/consent",
        frontSlug: frontSlugOf(req),
        httpStatus: 500,
        err,
        reason: "consent_persist_failed",
      });
      res.status(500).json({ error: "consent_persist_failed" });
    }
  });

  // -----------------------------------------------------------------
  // (h) Søk — Task #2011 (SS-1)
  // -----------------------------------------------------------------
  // Server-side full-text-søk: erstatter klient-substring-matching i
  // gamle Sok.tsx. Bruker Postgres FTS (tsvector/GIN) med trigram
  // fall-back ved 0 treff. Ingen feature-gate — søk er en grunnleggende
  // del av enhver storefront og bør være tilgjengelig på alle fronter.
  app.get(`${base}/search`, async (req, res) => {
    try {
      const q = typeof req.query.q === "string" ? req.query.q : "";
      const limitRaw = Number(req.query.limit ?? 20);
      const limit = Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 20;
      const offsetRaw = Number(req.query.offset ?? 0);
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0;
      const categorySlug = typeof req.query.category === "string" && req.query.category.trim()
        ? req.query.category.trim()
        : null;
      // Task #2016 (SS-6) — visitor-hash til personalisering + AB-tildeling.
      const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId
        ?? crypto
          .createHash("sha256")
          .update(`${req.sessionID ?? ""}|${req.headers["user-agent"] ?? ""}`)
          .digest("hex")
          .slice(0, 32);
      const customerId = (req.session as { customerId?: string } | undefined)?.customerId ?? null;
      const result = await searchStorefrontProducts({
        query: q,
        limit,
        offset,
        frontId: frontIdOf(req),
        // Task #2444 — tenant-scope for Typesense-collection-oppslag.
        tenantId: req.front?.front.tenantId ?? null,
        categorySlug,
        visitorHash,
        customerId,
      });
      // Generer en stabil ID for spørringen slik at klienten kan ekko
      // den i `search_impression`/`search_click` — uten dette kan ikke
      // SS-4 koble klikk tilbake til riktig spørring når en bruker
      // re-søker samme tekst i flere sesjoner.
      const queryId = crypto.randomUUID();
      // Søkeresultater er per-bruker-spesifikke (ingen prisliste-
      // override foreløpig, men autocomplete har lavt cache-utbytte).
      // Cache-Control droppes til no-store for at hver respons skal
      // få sin egen queryId — caching hadde ellers gitt samme ID til
      // alle brukere som søkte samme tekst innenfor 10 s.
      res.set("Cache-Control", "no-store");
      ok(res, searchResponseSchema, { ...result, queryId });
    } catch (err) {
      logger.error("StorefrontV1", "GET /search feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #2016 (SS-6) — Trending nå-widget. Topp 5 søkespørringer siste
  // 24 timer (cache 5 min via SharedCache). Bots filtreres bort.
  app.get(`${base}/search/trending`, async (req, res) => {
    try {
      const limitRaw = Number(req.query.limit ?? 5);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(20, Math.floor(limitRaw))) : 5;
      const queries = await getTrendingSearchQueries({ frontId: frontIdOf(req), limit });
      res.set("Cache-Control", "public, max-age=60");
      ok(res, trendingSearchResponseSchema, {
        queries: queries.map((q) => ({ query: q.queryText, searches: q.searches })),
      });
    } catch (err) {
      logger.error("StorefrontV1", "GET /search/trending feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #2303 — anbefalinger pr produkt: bought-together / similar / personalized.
  app.get(`${base}/products/:idOrSlug/recommendations`, async (req, res) => {
    try {
      const idOrSlug = req.params.idOrSlug;
      const typeRaw = typeof req.query.type === "string" ? req.query.type : "bought-together";
      const limit = Math.max(1, Math.min(20, Number(req.query.limit ?? 5)));
      const customerId = (req.session as { customerId?: string } | undefined)?.customerId ?? null;
      const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId ?? null;

      // Task #2499 — A/B-tildeling for rec-ranking. Variant-vekter
      // multipliseres inn i score pr kilde i `getPersonalizedRecommendations`
      // og applyes manuelt her for bought-together / similar slik at
      // varianten faktisk endrer rangering, ikke bare tag-en på event-en.
      const abAssignment = visitorHash
        ? await resolveAbAssignment(frontIdOf(req), visitorHash).catch(() => null)
        : null;
      const recWeights = {
        boughtTogether: abAssignment?.weights?.personalized ?? 1,
        similar: abAssignment?.weights?.trigram ?? 1,
        trending: abAssignment?.weights?.fts ?? 1,
      };

      // Resolve product id (slug eller uuid)
      const r0 = await db.execute<{ id: string; slug: string; name: string } & Record<string, unknown>>(
        sql`SELECT id, slug, name FROM products WHERE id = ${idOrSlug} OR slug = ${idOrSlug} LIMIT 1`,
      );
      const productRow = r0.rows[0];
      if (!productRow) return notFound(res, "product_not_found");
      const productId = String(productRow.id);

      const { getBoughtTogether } = await import("../services/recommendations/co-purchase");
      const { getSimilarProducts } = await import("../services/recommendations/embeddings");
      const { getPersonalizedRecommendations } = await import("../services/recommendations/personalized");

      let candidates: { productId: string; score: number; source: string }[] = [];
      if (typeRaw === "similar") {
        const sims = await getSimilarProducts(productId, limit * 2);
        candidates = sims.map((s) => ({
          productId: s.productId,
          score: s.similarity * recWeights.similar,
          source: "similar",
        }));
      } else if (typeRaw === "personalized") {
        const recs = await getPersonalizedRecommendations({
          customerId, visitorHash, frontId: frontIdOf(req),
          excludeProductIds: [productId], limit: limit * 2,
          weights: recWeights,
        });
        candidates = recs.map((r) => ({ productId: r.productId, score: r.score, source: r.source }));
      } else {
        const bought = await getBoughtTogether(productId, limit * 2);
        candidates = bought.map((b) => ({
          productId: b.productId,
          score: b.lift * recWeights.boughtTogether,
          source: "bought_together",
        }));
        if (candidates.length === 0) {
          const recs = await getPersonalizedRecommendations({
            customerId, visitorHash, frontId: frontIdOf(req),
            excludeProductIds: [productId], limit: limit * 2,
            weights: recWeights,
          });
          candidates = recs.map((r) => ({ productId: r.productId, score: r.score, source: r.source }));
        }
      }
      // Sorter etter (vekt-justert) score så variant-rangering faktisk vises.
      candidates.sort((a, b) => b.score - a.score);

      if (candidates.length === 0) {
        res.set("Cache-Control", "public, max-age=60");
        res.json({ items: [], type: typeRaw });
        return;
      }

      const ids = candidates.map((c) => c.productId);
      const detail = await db.execute<{ id: string; slug: string; name: string; image_url: string | null; price_ore: number | null } & Record<string, unknown>>(sql`
        SELECT
          p.id, p.slug, p.name,
          (SELECT url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, sort_order ASC LIMIT 1) AS image_url,
          (SELECT price_ore FROM product_inventory WHERE product_id = p.id AND price_ore IS NOT NULL ORDER BY updated_at DESC LIMIT 1) AS price_ore
        FROM products p
        WHERE p.id = ANY(${ids}::text[]) AND p.status = 'active'
      `);
      const detailMap = new Map(detail.rows.map((r) => [String(r.id), r]));
      const items = candidates
        .map((c) => {
          const d = detailMap.get(c.productId);
          if (!d) return null;
          return {
            productId: String(d.id),
            slug: String(d.slug),
            name: String(d.name),
            imageUrl: (d.image_url as string | null) ?? null,
            priceMinor: d.price_ore != null ? Number(d.price_ore) : null,
            score: c.score,
            source: c.source,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, limit);

      res.set("Cache-Control", "public, max-age=60");
      res.json({
        type: typeRaw,
        sourceProductId: productId,
        items,
        experimentId: abAssignment?.experimentId ?? null,
        variantKey: abAssignment?.variantKey ?? null,
      });
    } catch (err) {
      logger.error("StorefrontV1", "GET /products/:id/recommendations feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #2499 — Personlige anbefalinger uten kilde-produkt (brukes på
  // min-side / sporings-siden). Krever innlogget kunde eller visitor-hash;
  // ellers svarer vi med tom liste så widget-en bare gjemmer seg.
  app.get(`${base}/recommendations/personalized`, async (req, res) => {
    try {
      const limit = Math.max(1, Math.min(20, Number(req.query.limit ?? 6)));
      const customerId = (req.session as { customerId?: string } | undefined)?.customerId ?? null;
      const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId ?? null;
      if (!customerId && !visitorHash) {
        res.set("Cache-Control", "no-store");
        res.json({ items: [], experimentId: null, variantKey: null });
        return;
      }
      const abAssignment = visitorHash
        ? await resolveAbAssignment(frontIdOf(req), visitorHash).catch(() => null)
        : null;
      const recWeights = {
        boughtTogether: abAssignment?.weights?.personalized ?? 1,
        similar: abAssignment?.weights?.trigram ?? 1,
        trending: abAssignment?.weights?.fts ?? 1,
      };
      const { getPersonalizedRecommendations } = await import("../services/recommendations/personalized");
      const recs = await getPersonalizedRecommendations({
        customerId,
        visitorHash,
        frontId: frontIdOf(req),
        limit: limit * 2,
        weights: recWeights,
      });
      if (recs.length === 0) {
        res.set("Cache-Control", "no-store");
        res.json({ items: [], experimentId: abAssignment?.experimentId ?? null, variantKey: abAssignment?.variantKey ?? null });
        return;
      }
      const ids = recs.map((r) => r.productId).slice(0, limit);
      const detail = await db.execute<{ id: string; slug: string; name: string; image_url: string | null; price_ore: number | null } & Record<string, unknown>>(sql`
        SELECT
          p.id, p.slug, p.name,
          (SELECT url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, sort_order ASC LIMIT 1) AS image_url,
          (SELECT price_ore FROM product_inventory WHERE product_id = p.id AND price_ore IS NOT NULL ORDER BY updated_at DESC LIMIT 1) AS price_ore
        FROM products p
        WHERE p.id = ANY(${ids}::text[]) AND p.status = 'active'
      `);
      const detailMap = new Map(detail.rows.map((r) => [String(r.id), r]));
      const items = ids
        .map((id) => {
          const d = detailMap.get(id);
          const r = recs.find((x) => x.productId === id);
          if (!d || !r) return null;
          return {
            productId: String(d.id),
            slug: String(d.slug),
            name: String(d.name),
            imageUrl: (d.image_url as string | null) ?? null,
            priceMinor: d.price_ore != null ? Number(d.price_ore) : null,
            score: r.score,
            source: r.source,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      res.set("Cache-Control", "no-store");
      res.json({
        items,
        experimentId: abAssignment?.experimentId ?? null,
        variantKey: abAssignment?.variantKey ?? null,
      });
    } catch (err) {
      logger.error("StorefrontV1", "GET /recommendations/personalized feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #2499 — Trending produkter (rullende 7d-vindu på purchase-events).
  // Brukes på Hjem og e-post. AB-variant-tag følger med slik at front kan
  // logge impressions med riktig variant.
  app.get(`${base}/recommendations/trending`, async (req, res) => {
    try {
      const limit = Math.max(1, Math.min(20, Number(req.query.limit ?? 8)));
      const days = Math.max(1, Math.min(30, Number(req.query.days ?? 7)));
      const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId ?? null;
      const abAssignment = visitorHash
        ? await resolveAbAssignment(frontIdOf(req), visitorHash).catch(() => null)
        : null;
      const { getTrendingProducts } = await import("../services/recommendations/personalized");
      const trendingWeight = abAssignment?.weights?.fts ?? 1;
      const baseHits = await getTrendingProducts({ frontId: frontIdOf(req), days, limit });
      const hits = baseHits
        .map((h) => ({ ...h, score: h.score * trendingWeight }))
        .sort((a, b) => b.score - a.score);
      if (hits.length === 0) {
        res.set("Cache-Control", "public, max-age=120");
        res.json({ items: [], days, experimentId: null, variantKey: null });
        return;
      }
      const ids = hits.map((h) => h.productId);
      const detail = await db.execute<{ id: string; slug: string; name: string; image_url: string | null; price_ore: number | null } & Record<string, unknown>>(sql`
        SELECT
          p.id, p.slug, p.name,
          (SELECT url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, sort_order ASC LIMIT 1) AS image_url,
          (SELECT price_ore FROM product_inventory WHERE product_id = p.id AND price_ore IS NOT NULL ORDER BY updated_at DESC LIMIT 1) AS price_ore
        FROM products p
        WHERE p.id = ANY(${ids}::text[]) AND p.status = 'active'
      `);
      const detailMap = new Map(detail.rows.map((r) => [String(r.id), r]));
      const items = hits
        .map((h) => {
          const d = detailMap.get(h.productId);
          if (!d) return null;
          return {
            productId: String(d.id),
            slug: String(d.slug),
            name: String(d.name),
            imageUrl: (d.image_url as string | null) ?? null,
            priceMinor: d.price_ore != null ? Number(d.price_ore) : null,
            score: h.score,
            source: "trending" as const,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      res.set("Cache-Control", "public, max-age=120");
      res.json({
        items,
        days,
        experimentId: abAssignment?.experimentId ?? null,
        variantKey: abAssignment?.variantKey ?? null,
      });
    } catch (err) {
      logger.error("StorefrontV1", "GET /recommendations/trending feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get(`${base}/search/suggest`, async (req, res) => {
    try {
      const prefix = typeof req.query.q === "string" ? req.query.q : "";
      const limitRaw = Number(req.query.limit ?? 5);
      const limit = Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 5;
      const result = await suggestStorefrontSearch({
        prefix,
        limit,
        frontId: frontIdOf(req),
      });
      res.set("Cache-Control", "public, max-age=10");
      ok(res, searchSuggestResponseSchema, result);
    } catch (err) {
      logger.error("StorefrontV1", "GET /search/suggest feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // -----------------------------------------------------------------
  // Retur-status (Task #2006 — RR-4). Signert HMAC-token i URL.
  // -----------------------------------------------------------------
  app.get(`${base}/returns/status/:token`, async (req, res) => {
    try {
      const { verifyReturnStatusToken } = await import("../services/return-status-token");
      const verified = verifyReturnStatusToken(req.params.token);
      if (!verified.ok) {
        return notFound(res, verified.error === "expired" ? "token_expired" : "token_invalid");
      }
      const { withdrawalRequests, orders, customers } = await import("@shared/schema");
      const [w] = await db.select().from(withdrawalRequests)
        .where(eq(withdrawalRequests.id, verified.payload.wid)).limit(1);
      if (!w) return notFound(res, "withdrawal_not_found");
      const [order] = await db.select().from(orders).where(eq(orders.id, w.orderId)).limit(1);
      if (!order) return notFound(res, "order_not_found");
      const customer = w.customerId
        ? (await db.select().from(customers).where(eq(customers.id, w.customerId)).limit(1))[0]
        : null;

      const { getReturnPolicy } = await import("../services/return-policy");
      const policy = await getReturnPolicy();
      // Pålitelig approvedAt: auto-flow har autoDecisionAt; manuelle
      // approves har en `withdrawal.approved`/`return.auto_approved` rad
      // i audit_logs. Vi bruker den eldste matchende created_at slik at
      // senere mark_refunded/mark_inspecting (som muterer updatedAt) ikke
      // forskyver fristen.
      let approvedAt: Date | null = w.autoDecisionAt ?? null;
      if (!approvedAt && w.status !== "pending") {
        try {
          const [auditApproval] = await db.execute(sql`
            SELECT created_at FROM audit_logs
             WHERE entity_type = 'withdrawal_request'
               AND entity_id = ${w.id}
               AND action IN ('withdrawal.approved', 'return.auto_approved')
             ORDER BY created_at ASC
             LIMIT 1
          `) as unknown as Array<{ created_at: Date }>;
          if (auditApproval) approvedAt = new Date(auditApproval.created_at);
        } catch { /* ignore */ }
      }
      const deadlineAt = approvedAt
        ? new Date(approvedAt.getTime() + policy.approvedExpiryDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

      let returnAddress: string | null = null;
      if (w.returnMethod === "mail_to_address") {
        const fromName = process.env.SHIPPING_FROM_NAME ?? "Returavdeling";
        const fromStreet = process.env.SHIPPING_FROM_STREET ?? "";
        const fromZip = process.env.SHIPPING_FROM_ZIP ?? "";
        const fromCity = process.env.SHIPPING_FROM_CITY ?? "";
        returnAddress = [fromName, "Returavdeling", fromStreet, `${fromZip} ${fromCity}`.trim()]
          .filter((s) => s && s.length > 0).join("\n");
      }

      const refundAmountFormatted = w.refundAmount
        ? `kr ${(Number(w.refundAmount) / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : null;

      const customerName = customer
        ? [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim() || customer.email || null
        : ([order.firstName, order.lastName].filter(Boolean).join(" ").trim() || order.email || null);

      // Tidslinje fra audit_logs (kunde-vennlige norske labels).
      type TimelineEvent = ReturnStatusResponse["events"][number];
      const events: TimelineEvent[] = [];
      events.push({
        at: (w.requestedAt ?? w.createdAt ?? new Date()).toISOString(),
        kind: "requested",
        label: "Returforespørsel mottatt",
      });
      try {
        const rows = await db.execute(sql`
          SELECT action, created_at, details
            FROM audit_logs
           WHERE entity_type = 'withdrawal_request'
             AND entity_id = ${w.id}
           ORDER BY created_at ASC
           LIMIT 50
        `) as unknown as Array<{ action: string; created_at: Date; details: unknown }>;
        for (const r of rows) {
          const at = new Date(r.created_at).toISOString();
          if (r.action === "return.auto_approved" || r.action === "withdrawal.approved") {
            events.push({ at, kind: "approved", label: "Godkjent" });
          } else if (r.action === "return_label.issued" || r.action === "return_label.resend") {
            events.push({ at, kind: "label_issued", label: "Fraktlapp utstedt" });
          } else if (r.action === "withdrawal.in_transit") {
            events.push({ at, kind: "in_transit", label: "Pakka er underveis tilbake" });
          } else if (r.action === "withdrawal.received") {
            events.push({ at, kind: "received", label: "Pakka mottatt på lager" });
          } else if (r.action === "withdrawal.inspecting") {
            events.push({ at, kind: "inspecting", label: "Pakka inspiseres" });
          } else if (r.action === "withdrawal.refunded") {
            events.push({ at, kind: "refunded", label: "Refundert" });
          } else if (r.action === "withdrawal.rejected") {
            events.push({ at, kind: "rejected", label: "Avslått" });
          } else if (r.action === "return.auto_expired") {
            events.push({ at, kind: "expired", label: "Saken utløpt" });
          }
        }
      } catch { /* ingen audit-logs er greit */ }
      events.sort((a, b) => a.at.localeCompare(b.at));

      const body: ReturnStatusResponse = {
        status: w.status as ReturnStatusResponse["status"],
        method: (w.returnMethod ?? null) as ReturnStatusResponse["method"],
        orderRef: order.wooOrderId ?? order.id.slice(0, 8),
        customerName,
        carrierName: w.carrier ?? process.env.SHIPPING_DEFAULT_CARRIER ?? null,
        trackingNumber: w.trackingNumber ?? null,
        // withdrawal_requests har ingen tracking_url-kolonne — UI kan
        // bygge lenken fra carrier+trackingNumber selv.
        trackingUrl: null,
        shippingLabelUrl: w.shippingLabelUrl ?? null,
        deadlineAt,
        approvedAt: approvedAt ? new Date(approvedAt).toISOString() : null,
        receivedAt: w.receivedAt ? new Date(w.receivedAt).toISOString() : null,
        refundedAt: w.refundedAt ? new Date(w.refundedAt).toISOString() : null,
        refundAmountFormatted,
        // adminNote brukes som rejection-årsak (rejectionReason ligger
        // bare på refunds-tabellen, ikke withdrawal_requests).
        rejectionReason: w.status === "rejected" ? (w.adminNote ?? null) : null,
        returnAddress,
        events,
      };
      res.set("Cache-Control", "private, no-store");
      ok(res, returnStatusResponseSchema, body);
    } catch (err) {
      logger.error("StorefrontV1", "GET /returns/status/:token feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // -----------------------------------------------------------------
  // Selvbetjent retur (Task #2003 RR-1 + Task #2060 bytte-variant)
  // -----------------------------------------------------------------
  // Public-flyt uten kunde-pålogging. Identitets-bekreftelse skjer ved
  // at submit re-validerer mot ordren med samme kriterier som lookup.
  // Idempotency: (orderId, idempotencyKey) UNIQUE — duplikat returnerer
  // samme withdrawal-id i stedet for å lage ny rad.

  // In-memory rate-limit-bucket: 10 lookup-forsøk per minutt per IP.
  // Holder seg lokalt i prosessen — for prod-skalering er dette én av
  // flere lag (Cloudflare/edge har egen WAF foran).
  const RETURN_LOOKUP_BUCKET = new Map<string, { count: number; resetAt: number }>();
  const RETURN_LOOKUP_LIMIT = 10;
  const RETURN_LOOKUP_WINDOW_MS = 60_000;
  function checkReturnLookupRate(ip: string): boolean {
    const now = Date.now();
    const cur = RETURN_LOOKUP_BUCKET.get(ip);
    if (!cur || cur.resetAt < now) {
      RETURN_LOOKUP_BUCKET.set(ip, { count: 1, resetAt: now + RETURN_LOOKUP_WINDOW_MS });
      return true;
    }
    if (cur.count >= RETURN_LOOKUP_LIMIT) return false;
    cur.count += 1;
    return true;
  }

  function maskEmail(s: string | null): string | null {
    if (!s) return null;
    const [user, domain] = s.split("@");
    if (!domain) return null;
    return `${user.slice(0, 1)}***@${domain}`;
  }
  function maskPhone(s: string | null): string | null {
    if (!s) return null;
    const digits = s.replace(/\D/g, "");
    if (digits.length < 4) return null;
    return `***${digits.slice(-4)}`;
  }
  function maskZip(s: string | null): string | null {
    if (!s || s.length < 2) return null;
    return `${s.slice(0, 2)}**`;
  }
  function maskName(first: string | null, last: string | null): string | null {
    const f = first?.trim();
    const l = last?.trim();
    if (!f && !l) return null;
    return `${f ? f[0] + "." : ""} ${l ? l[0] + "." : ""}`.trim();
  }
  function normalizePhone(s: string | undefined | null): string | null {
    if (!s) return null;
    const d = s.replace(/\D/g, "");
    return d.length >= 6 ? d.slice(-8) : null;
  }

  type LookupCriteria = {
    orderRef?: string;
    email?: string;
    phone?: string;
    zipCode?: string;
    name?: string;
    approxDate?: string;
  };

  async function findOrdersForLookup(criteria: LookupCriteria, frontId: string | null) {
    const conditions: ReturnType<typeof sql>[] = [];
    if (frontId) conditions.push(sql`${ordersTable.frontId} = ${frontId}`);

    if (criteria.orderRef) {
      const ref = criteria.orderRef.trim();
      conditions.push(sql`(${ordersTable.wooOrderId} = ${ref} OR ${ordersTable.id} = ${ref} OR ${ordersTable.id}::text ILIKE ${ref + "%"})`);
      const subOr: ReturnType<typeof sql>[] = [];
      if (criteria.email) subOr.push(sql`LOWER(${ordersTable.email}) = LOWER(${criteria.email})`);
      if (criteria.phone) {
        const p = normalizePhone(criteria.phone);
        if (p) subOr.push(sql`regexp_replace(${ordersTable.phone}, '\\D', '', 'g') ILIKE ${"%" + p}`);
      }
      if (criteria.zipCode) subOr.push(sql`${ordersTable.zipCode} = ${criteria.zipCode.trim()}`);
      if (subOr.length === 0) return [];
      conditions.push(sql`(${sql.join(subOr, sql` OR `)})`);
    } else if (criteria.email && criteria.approxDate) {
      conditions.push(sql`LOWER(${ordersTable.email}) = LOWER(${criteria.email})`);
      const d = new Date(criteria.approxDate);
      if (!isNaN(d.getTime())) {
        const lo = new Date(d.getTime() - 7 * 86400_000).toISOString();
        const hi = new Date(d.getTime() + 7 * 86400_000).toISOString();
        conditions.push(sql`${ordersTable.createdAt} BETWEEN ${lo}::timestamp AND ${hi}::timestamp`);
      }
    } else if (criteria.phone && criteria.approxDate) {
      const p = normalizePhone(criteria.phone);
      if (!p) return [];
      conditions.push(sql`regexp_replace(${ordersTable.phone}, '\\D', '', 'g') ILIKE ${"%" + p}`);
      const d = new Date(criteria.approxDate);
      if (!isNaN(d.getTime())) {
        const lo = new Date(d.getTime() - 7 * 86400_000).toISOString();
        const hi = new Date(d.getTime() + 7 * 86400_000).toISOString();
        conditions.push(sql`${ordersTable.createdAt} BETWEEN ${lo}::timestamp AND ${hi}::timestamp`);
      }
    } else if (criteria.name && criteria.zipCode) {
      const parts = criteria.name.trim().split(/\s+/).filter(Boolean);
      const first = parts[0] ?? "";
      const last = parts.slice(1).join(" ");
      conditions.push(sql`${ordersTable.zipCode} = ${criteria.zipCode.trim()}`);
      if (first) conditions.push(sql`LOWER(${ordersTable.firstName}) = LOWER(${first})`);
      if (last) conditions.push(sql`LOWER(${ordersTable.lastName}) = LOWER(${last})`);
    } else {
      return [];
    }

    const rows = await db
      .select()
      .from(ordersTable)
      .where(sql`${sql.join(conditions, sql` AND `)}`)
      .orderBy(sql`${ordersTable.createdAt} DESC`)
      .limit(20);
    return rows;
  }

  app.post(`${base}/returns/lookup`, async (req, res) => {
    try {
      const { returnLookupRequest } = await import("@shared/contracts/storefront-v1");
      const parsed = returnLookupRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig oppslag", parsed.error.issues);

      const ip = (req.ip || req.socket.remoteAddress || "unknown").toString();
      if (!checkReturnLookupRate(ip)) {
        return res.status(429).json({ error: "rate_limited", message: "For mange forsøk. Vent ett minutt og prøv igjen." });
      }

      const frontId = frontIdOf(req);
      const matches = await findOrdersForLookup(parsed.data, frontId);
      if (matches.length === 0) return notFound(res, "not_found");

      if (matches.length > 1) {
        return res.json({
          matchType: "multi" as const,
          candidates: matches.map((o) => ({
            orderId: o.id,
            wooOrderId: o.wooOrderId ?? null,
            orderDate: (o.createdAt ?? new Date()).toISOString(),
            totalOre: Number(o.orderValue ?? 0),
            currency: (o.currency ?? "NOK").toUpperCase().slice(0, 3),
            nameMasked: maskName(o.firstName, o.lastName),
            emailMasked: maskEmail(o.email),
            phoneMasked: maskPhone(o.phone),
            zipMasked: maskZip(o.zipCode),
          })),
        });
      }

      const order = matches[0];
      const items = await db.select().from(orderItemsTable).where(eq(orderItemsTable.orderId, order.id));

      const { withdrawalRequests } = await import("@shared/schema");
      const existing = await db.select({ id: withdrawalRequests.id }).from(withdrawalRequests)
        .where(and(
          eq(withdrawalRequests.orderId, order.id),
          inArray(withdrawalRequests.status, ["pending", "approved", "in_transit", "received", "refunded"]),
        )).limit(1);

      const { getReturnPolicy } = await import("../services/return-policy");
      const policy = await getReturnPolicy().catch(() => ({ withdrawalWindowDays: 14 } as { withdrawalWindowDays: number }));
      const orderDate = order.createdAt ?? new Date();
      const deadline = new Date(orderDate.getTime() + (policy.withdrawalWindowDays ?? 14) * 86400_000);
      const withinWindow = Date.now() <= deadline.getTime();

      return res.json({
        matchType: "single" as const,
        orderId: order.id,
        wooOrderId: order.wooOrderId ?? null,
        customerName: [order.firstName, order.lastName].filter(Boolean).join(" ").trim() || (order.email ?? "Kunde"),
        orderDate: orderDate.toISOString(),
        withdrawalDeadline: deadline.toISOString(),
        withinWithdrawalWindow: withinWindow,
        hasOpenWithdrawal: existing.length > 0,
        lines: items.map((it) => ({
          orderItemId: it.id,
          productName: it.productName ?? "Vare",
          sku: it.sku ?? null,
          unitPriceOre: Number(it.unitPrice ?? 0),
          quantity: Number(it.quantity ?? 0),
        })),
      });
    } catch (err) {
      logger.error("StorefrontV1", "POST /returns/lookup feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Misbruks-kontroller for public upload-flyten:
  //  - 5 opplastings-URL-er per IP per minutt (in-memory bucket)
  //  - MIME-allowlist: kun bilder (jpeg/png/webp)
  // Dette er et public endepunkt uten auth, så uten begrensninger ville
  // det være trivielt å hamre ut storage-URL-er og pumpe opp lager-kost.
  //
  // Task #2229: allowlist-en må matche server-side validator
  // (`image-upload-validator.ts`), som kun aksepterer JPEG/PNG/WebP.
  // Ellers kunne kunden lastet opp HEIC/GIF via signert PUT og fått
  // avvisning først ved /returns/submit. Vi avviser i upload-url i
  // stedet, slik at feilmeldingen kommer før selve opplastingen.
  const RETURN_UPLOAD_BUCKET = new Map<string, { count: number; resetAt: number }>();
  const RETURN_UPLOAD_LIMIT = 5;
  const RETURN_UPLOAD_WINDOW_MS = 60_000;
  const RETURN_UPLOAD_MIME_ALLOWLIST = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
  ]);
  function checkReturnUploadRate(ip: string): boolean {
    const now = Date.now();
    const cur = RETURN_UPLOAD_BUCKET.get(ip);
    if (!cur || cur.resetAt < now) {
      RETURN_UPLOAD_BUCKET.set(ip, { count: 1, resetAt: now + RETURN_UPLOAD_WINDOW_MS });
      return true;
    }
    if (cur.count >= RETURN_UPLOAD_LIMIT) return false;
    cur.count += 1;
    return true;
  }

  app.post(`${base}/returns/upload-url`, async (req, res) => {
    try {
      const { returnUploadUrlRequest } = await import("@shared/contracts/storefront-v1");
      const parsed = returnUploadUrlRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig forespørsel", parsed.error.issues);

      const mime = parsed.data.contentType.toLowerCase().split(";")[0].trim();
      if (!RETURN_UPLOAD_MIME_ALLOWLIST.has(mime)) {
        return res.status(400).json({
          error: "unsupported_media_type",
          message: "Bare bilde-filer (JPG, PNG, WEBP) er tillatt.",
        });
      }

      const ip = (req.ip || req.socket.remoteAddress || "unknown").toString();
      if (!checkReturnUploadRate(ip)) {
        return res.status(429).json({
          error: "rate_limited",
          message: "For mange opplastinger. Vent ett minutt og prøv igjen.",
        });
      }

      const { ObjectStorageService } = await import("../replit_integrations/object_storage/objectStorage");
      const svc = new ObjectStorageService();
      const { uploadRequiredHeadersFor } = await import(
        "../replit_integrations/object_storage/objectStorage"
      );
      const uploadUrl = await svc.getObjectEntityUploadURL("returns_storefront");
      const objectPath = svc.normalizeObjectEntityPath(uploadUrl);
      // Task #2866 — Storage-cost emittes POST-upload via canonical
      // ACL-finalize, ikke her. Forhindrer over-attribusjon av forlatte
      // uploads.
      res.json({
        uploadUrl,
        objectPath,
        requiredHeaders: uploadRequiredHeadersFor("returns_storefront"),
      });
    } catch (err) {
      logger.error("StorefrontV1", "POST /returns/upload-url feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post(`${base}/returns/submit`, async (req, res) => {
    try {
      const { returnSubmitRequest } = await import("@shared/contracts/storefront-v1");
      const parsed = returnSubmitRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig forespørsel", parsed.error.issues);
      const body = parsed.data;
      const frontId = frontIdOf(req);

      // Identitets-bekreftelse: re-resolve via samme kriterier som lookup.
      const idCriteria: Record<string, string> = {};
      if (body.email) idCriteria.email = body.email;
      if (body.phone) idCriteria.phone = body.phone;
      if (body.zipCode) idCriteria.zipCode = body.zipCode;
      if (body.name) idCriteria.name = body.name;
      const matched = await findOrdersForLookup(
        { orderRef: body.orderId, ...idCriteria } as LookupCriteria,
        frontId,
      );
      const order = matched.find((o) => o.id === body.orderId);
      if (!order) return res.status(403).json({ error: "identity_mismatch", message: "Vi kunne ikke bekrefte at du eier ordren." });

      const { withdrawalRequests, termsVersions } = await import("@shared/schema");

      // Idempotency: samme (orderId, idempotencyKey) returnerer tidligere rad.
      const idem = await db.select().from(withdrawalRequests)
        .where(and(eq(withdrawalRequests.orderId, order.id), eq(withdrawalRequests.idempotencyKey, body.idempotencyKey)))
        .limit(1);
      if (idem.length > 0) {
        const w = idem[0];
        return res.json({
          withdrawalRequestId: w.id,
          proposedRefundAmountOre: Number(w.proposedRefundAmount ?? 0),
          flaggedForReview: w.status === "pending",
        });
      }

      // Én aktiv retur per ordre.
      const existing = await db.select({ id: withdrawalRequests.id }).from(withdrawalRequests)
        .where(and(
          eq(withdrawalRequests.orderId, order.id),
          inArray(withdrawalRequests.status, ["pending", "approved", "in_transit", "received", "refunded"]),
        )).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: "withdrawal_exists", message: "Det finnes allerede en aktiv returforespørsel for denne ordren.", id: existing[0].id });
      }

      // Foreslått refusjon basert på linje-valg.
      const items = await db.select().from(orderItemsTable).where(eq(orderItemsTable.orderId, order.id));
      const itemMap = new Map(items.map((it) => [it.id, it]));
      let proposedRefund = 0;
      for (const sel of body.lines) {
        const it = itemMap.get(sel.orderItemId);
        if (!it) return badRequest(res, `Ukjent varelinje: ${sel.orderItemId}`);
        if (sel.quantity > Number(it.quantity ?? 0)) {
          return badRequest(res, `Du kan ikke returnere flere enn ${it.quantity} av ${it.productName}`);
        }
        proposedRefund += Number(it.unitPrice ?? 0) * sel.quantity;
      }

      // Reklamasjon krever bilde.
      if (body.requestType === "reklamasjon" && !body.customerPhotoPath) {
        return res.status(400).json({ error: "photo_required", message: "Reklamasjon krever bilde av varen." });
      }

      // Task #2221 — server-side validering av opplastet kundebilde.
      // Magic bytes (JPEG/PNG/WebP), maks 5 MB, og Sharp må kunne dekode.
      // Ugyldige objekter slettes fra storage og vi returnerer 400.
      if (body.customerPhotoPath) {
        const { validatePersistedImage } = await import("../services/image-upload-validator");
        const imgResult = await validatePersistedImage(body.customerPhotoPath);
        if (!imgResult.ok) {
          return res.status(400).json({ error: "invalid_photo", message: imgResult.message });
        }
        // Task #2866 — post-upload confirmed cost-emit (idempotent).
        try {
          const { recordObjectStorageCostByPathBestEffort } = await import(
            "../services/observability/tenant-cost-emitter"
          );
          const retTenantId = (req.front?.front as { tenantId?: string | null } | undefined)?.tenantId ?? null;
          void recordObjectStorageCostByPathBestEffort({
            tenantId: retTenantId,
            frontId: (req.front?.front as { id?: string } | undefined)?.id ?? null,
            organizationId: (req.front?.front as { organizationId?: string | null } | undefined)?.organizationId ?? null,
            objectPath: body.customerPhotoPath,
            subCategory: "returns_storefront",
          });
        } catch { /* best-effort */ }
      }

      const [terms] = await db.select().from(termsVersions)
        .where(eq(termsVersions.kind, "withdrawal"))
        .orderBy(sql`${termsVersions.effectiveAt} DESC`).limit(1);

      const [created] = await db.insert(withdrawalRequests).values({
        orderId: order.id,
        frontId: order.frontId ?? null,
        customerId: order.customerId ?? null,
        reason: body.reasonText ?? null,
        status: "pending",
        lineSelections: body.lines,
        customerPhotoPath: body.customerPhotoPath ?? null,
        proposedRefundAmount: proposedRefund,
        requestType: body.requestType,
        idempotencyKey: body.idempotencyKey,
        customerReasonCode: body.reasonCode,
        customerReasonText: body.reasonText ?? null,
        exchangeRequestedVariantId: body.requestType === "bytt"
          ? (body.exchangeRequestedVariantId ?? null)
          : null,
        termsVersionId: terms?.id ?? null,
      }).returning();

      // Task #2060 — opprett bytte-utkast (sales_offers draft_order) når
      // kunden valgte ny variant. Best-effort: feil her stopper ikke
      // returen, men admin må da trigge oppretting manuelt.
      if (body.requestType === "bytt" && body.exchangeRequestedVariantId) {
        try {
          const { createExchangeOrder } = await import("../services/return-exchange-service");
          await createExchangeOrder({
            withdrawalId: created.id,
            variantId: body.exchangeRequestedVariantId,
          });
        } catch (err) {
          logger.warn("StorefrontV1", "RR-5 bytte-utkast feilet — admin må trigge manuelt", {
            withdrawalRequestId: created.id, error: String(err),
          });
        }
      }

      // RR-2 auto-decision (best-effort).
      let postStatus = created.status;
      try {
        const { evaluateAndPersist } = await import("../services/return-auto-decision");
        await evaluateAndPersist(created.id, { triggeredBy: "submit" });
        const [reread] = await db.select({ status: withdrawalRequests.status })
          .from(withdrawalRequests).where(eq(withdrawalRequests.id, created.id)).limit(1);
        if (reread) postStatus = reread.status;
      } catch (err) {
        logger.warn("StorefrontV1", "RR-2 auto-decision feilet — saken forblir pending", {
          withdrawalRequestId: created.id, error: String(err),
        });
      }

      return res.json({
        withdrawalRequestId: created.id,
        proposedRefundAmountOre: proposedRefund,
        flaggedForReview: postStatus === "pending",
      });
    } catch (err) {
      logger.error("StorefrontV1", "POST /returns/submit feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // -----------------------------------------------------------------
  // (f) Tracking — gated på tracking_pixels
  // -----------------------------------------------------------------

  // Task #3033 — Bootstrap-konfig for MatrixCORE-pixelen.
  // Pixelen henter dette én gang ved side-last. Vi returnerer trackingMode
  // fra fronten, hvilke server-destinasjoner som er aktive for tenanten
  // (kun typer — ingen credentials), og klient-pixel-id-er fra
  // tracking_profiles men KUN når trackingMode === "dual"/"legacy" så
  // server-only-fronter ikke ved et uhell trigger doble events.
  // Pixelen kjører på en hvilken som helst kunde-domene; vi kan ikke
  // stole på host/subdomain-resolveren. `data-front="<slug>"`-attributtet
  // sendes som `?front=<slug>` og overstyrer frontMiddleware når slug-en
  // matcher en eksisterende front i databasen.
  const resolveTrackingFront = async (req: Request) => {
    const slug = typeof req.query.front === "string" ? req.query.front.trim() : "";
    if (slug) {
      const override = await resolveFrontBySlug(slug);
      if (override) return override;
    }
    return req.front ?? null;
  };

  app.get(`${base}/tracking/config`, async (req, res) => {
    const ctx = await resolveTrackingFront(req);
    const f = ctx?.front;
    if (!f) return notFound(res, "front_not_resolved");
    const tracking = ctx?.tracking ?? null;
    const trackingMode = ((f as { trackingMode?: string | null }).trackingMode ?? "dual") as
      "dual" | "server_only" | "legacy";

    // Hent aktive server-side event-destinasjoner. Tenant-null tilfaller
    // alle (system-default); ellers scope til fronten sin tenant.
    const tenantId = (f as { tenantId?: string | null }).tenantId ?? null;
    const destinations: Array<{ type: string; label: string; active: boolean }> = [];
    try {
      const rows = await db.execute<{ type: string; status: string }>(sql`
        SELECT type, status FROM cdp_destinations
         WHERE type IN ('meta_capi','tiktok_events','google_enhanced_conversions','klaviyo_events','ga4_measurement_protocol')
           AND (
             ${tenantId}::text IS NULL
             OR tenant_id = ${tenantId}
             OR tenant_id IS NULL
           )
      `);
      const rawRows = (rows as unknown as { rows: Array<{ type: string; status: string }> }).rows ?? [];
      const LABELS: Record<string, string> = {
        meta_capi: "Meta Conversions API",
        tiktok_events: "TikTok Events API",
        google_enhanced_conversions: "Google Enhanced Conversions",
        klaviyo_events: "Klaviyo Events",
        ga4_measurement_protocol: "GA4 Measurement Protocol",
      };
      const byType = new Map<string, boolean>();
      for (const r of rawRows) {
        if (!byType.get(r.type)) byType.set(r.type, r.status === "active");
      }
      for (const [type, label] of Object.entries(LABELS)) {
        destinations.push({ type, label, active: byType.get(type) === true });
      }
    } catch (err) {
      logger.warn("StorefrontV1", "GET /tracking/config dest-lookup feilet", { error: String(err) });
    }

    // Klient-pixel-id-er: bare når kunden eksplisitt har valgt "dual"
    // eller "legacy". Server_only ⇒ tomt for å hindre dobbel-fyring fra
    // andre script-tags som måtte ligge igjen i temaet.
    const exposeClient = trackingMode === "dual" || trackingMode === "legacy";
    const clientPixels = exposeClient ? {
      metaPixelId: tracking?.metaPixelId ?? null,
      tiktokPixelId: tracking?.tiktokPixelId ?? null,
      googleAdsId: tracking?.googleAdsId ?? null,
      googleTagId: tracking?.ga4MeasurementId ?? null,
    } : {};

    // Korte caches: pixelen henter dette ved boot, men admin må kunne
    // skru av/på en destinasjon og se effekten innen et par minutter.
    res.set("Cache-Control", "private, max-age=60");
    res.set("Access-Control-Allow-Origin", "*");
    ok(res, trackingConfigResponse, {
      frontSlug: f.slug,
      trackingMode,
      ingestEndpoint: `${base}/tracking/event`,
      anonymousIdCookie: "mc_aid",
      destinations,
      consentPurposes: ["tracking", "marketing"],
      clientPixels,
    });
  });

  // Overstyr req.front fra ?front=<slug> FØR requireFrontFeature kjører —
  // ellers vil cross-origin POSTs (pixel på kunde-domene) bli avvist fordi
  // host-baserte resolveren ikke matcher.
  const trackingFrontOverride = async (req: Request, _res: Response, next: NextFunction) => {
    const slug = typeof req.query.front === "string" ? req.query.front.trim() : "";
    if (slug) {
      const override = await resolveFrontBySlug(slug);
      if (override) req.front = override;
    }
    next();
  };

  app.post(
    `${base}/tracking/event`,
    trackingFrontOverride,
    requireFrontFeature("tracking_pixels"),
    async (req, res) => {
      // Legacy-modus = rollback til klient-pixels alene. Server-relayet
      // skal ikke ta imot events i denne modusen.
      const mode = ((req.front?.front as { trackingMode?: string | null } | undefined)
        ?.trackingMode ?? "dual") as "dual" | "server_only" | "legacy";
      if (mode === "legacy") {
        return res.status(204).end();
      }
      const parsed = trackingEventRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig event", parsed.error.issues);

      // Task #2011 (SS-1) — Rate-limit `search_performed` slik at en
      // bot ikke kan spamme `search_analytics_events` (forurenser
      // suggest-rangeringen og admin-rapporten). 30 req/min per
      // (visitorHash + IP) er rikelig for ekte brukere.
      // Task #2012 (SS-2) — også `search_impression` rate-limites: en
      // resultatside kan fyre 5-20 stk per query, og en bot som spammer
      // søk ville ellers brent gjennom 30/min på én tastetrykk-burst.
      if (
        parsed.data.eventName === "search_performed" ||
        parsed.data.eventName === "search_impression"
      ) {
        const ipForRl = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim()
          ?? req.ip
          ?? "unknown";
        const visitorForRl = (req.session as { visitorId?: string } | undefined)?.visitorId ?? "anon";
        const rlKey = `search:${visitorForRl}:${ipForRl}`;
        const rl = checkSearchTrackRateLimit(rlKey);
        if (!rl.allowed) {
          res.setHeader("Retry-After", String(rl.retryAfterSec));
          return res.status(429).json({ error: "rate_limited", message: "for mange søk" });
        }
      }
      // Task #806 — for verve-relaterte hendelser persisterer vi raden så
      // admin-rapporten kan splitte delinger og klikk per front og kanal.
      // Andre eventName-er fortsetter å bare ack-e (beacon-API-mønster):
      // tracking-pixel-relayet bruker uansett egne CAPI-paths.
      const eventName = parsed.data.eventName;
      const payloadObj = (parsed.data.payload ?? {}) as Record<string, unknown>;

      // Task #938 — persist bundle-komponent klikk så admin kan vise
      // klikk-fordeling per komponent for siste 30 dager.
      if (eventName === "product_click") {
        try {
          if (payloadObj.source === "bundle_component") {
            const bundleId = typeof payloadObj.bundleId === "string" ? payloadObj.bundleId : "";
            const componentSku = typeof payloadObj.componentSku === "string" ? payloadObj.componentSku : "";
            if (bundleId && componentSku) {
              await ensureInventoryExtTables();
              await db.insert(bundleComponentClicks).values({
                bundleId,
                bundleSku: typeof payloadObj.bundleSku === "string" ? payloadObj.bundleSku : null,
                componentSku,
                productId: typeof payloadObj.productId === "string" ? payloadObj.productId : null,
                url: parsed.data.url ?? null,
              });
            }
          }
        } catch (err) {
          logger.warn("StorefrontV1", "tracking/event bundle-component persist feilet", {
            error: String(err),
          });
        }
      }

      // Task #937 — Søke-analyse: persistér både `search_performed`
      // (impression) og `product_click` med `source = "search_result"`
      // (= klikk fra et søkeresultat) til `search_analytics_events`
      // slik at admin-rapporten kan vise topp-spørringer + CTR.
      const isSearchPerformed = eventName === "search_performed";
      const isSearchImpression = eventName === "search_impression";
      const isSearchClick =
        (eventName === "product_click" && payloadObj.source === "search_result") ||
        eventName === "search_click";
      if (isSearchPerformed || isSearchImpression || isSearchClick) {
        try {
          const queryNorm = normalizeSearchQuery(payloadObj.query);
          if (queryNorm) {
            const queryText = String(payloadObj.query).trim().slice(0, 256);
            const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId
              ?? crypto
                .createHash("sha256")
                .update(`${req.sessionID ?? ""}|${req.headers["user-agent"] ?? ""}`)
                .digest("hex")
                .slice(0, 32);
            const productSlug = typeof payloadObj.productSlug === "string" ? payloadObj.productSlug : null;
            const productId = typeof payloadObj.productId === "string" ? payloadObj.productId : null;
            const resultCountRaw = payloadObj.resultCount;
            const resultCount = typeof resultCountRaw === "number" && Number.isFinite(resultCountRaw)
              ? Math.max(0, Math.floor(resultCountRaw))
              : null;
            // Task #2012 (SS-2) — `position` (0-basert) sendes med
            // `search_impression` og `search_click` for CTR-per-posisjon
            // i SS-4. NULL for `search_performed` (oversikt uten treff).
            const positionRaw = payloadObj.position;
            const position = typeof positionRaw === "number" && Number.isFinite(positionRaw)
              ? Math.max(0, Math.floor(positionRaw))
              : null;
            const persistedEventName = isSearchPerformed
              ? "search_performed"
              : isSearchImpression
                ? "search_impression"
                : "search_click";
            // Task #2068 — `source` markerer opphavet til søket
            // (`trending`, `suggest`, `direct` …). Trending-widgeten
            // (Task #2057) sender `payload.source = "trending"` på
            // `search_performed`. For clicks/impressions arver vi
            // kilden fra siste matchende `search_performed` for samme
            // (visitor_hash, query_norm) innen 30 min, så CTR/konv.
            // pr. kilde kan beregnes uten at klienten må huske state.
            const rawSource = typeof payloadObj.source === "string" ? payloadObj.source.toLowerCase().trim() : null;
            // `product_click` bruker `source: "search_result"` til andre
            // formål — for klikk leser vi `searchSource` i stedet, og
            // faller tilbake til DB-oppslag hvis klienten ikke sendte den.
            const rawSearchSource = typeof payloadObj.searchSource === "string"
              ? payloadObj.searchSource.toLowerCase().trim()
              : null;
            let source: string | null = null;
            if (isSearchPerformed) {
              source = rawSource && rawSource.length > 0 && rawSource.length <= 32 ? rawSource : null;
            } else {
              // For impression/click: bruk eksplisitt `searchSource` hvis
              // satt, ellers slå opp siste search_performed.
              if (rawSearchSource && rawSearchSource.length > 0 && rawSearchSource.length <= 32) {
                source = rawSearchSource;
              } else {
                try {
                  const r = await db.execute<{ source: string | null }>(sql`
                    SELECT source FROM search_analytics_events
                     WHERE event_name = 'search_performed'
                       AND query_norm = ${queryNorm}
                       AND visitor_hash = ${visitorHash}
                       AND created_at >= NOW() - INTERVAL '30 minutes'
                     ORDER BY created_at DESC
                     LIMIT 1
                  `);
                  source = r.rows[0]?.source ?? null;
                } catch { source = null; }
              }
            }
            // Task #2016 (SS-6) — språk + AB-variant + bot-flagg.
            const language = detectSearchLanguage(queryNorm);
            const abVariantPayload = typeof payloadObj.abVariant === "string"
              ? payloadObj.abVariant.slice(0, 200)
              : null;
            // Bot-deteksjon: kun for `search_performed` (impressions og
            // clicks gjør oss ikke til bot — det er volum av distinkte
            // queries vi sjekker mot terskel).
            let botFlagged = false;
            if (isSearchPerformed) {
              try {
                botFlagged = await recordSearchAndCheckBot(visitorHash, frontIdOf(req), queryNorm);
              } catch { botFlagged = false; }
            } else {
              try {
                botFlagged = await isVisitorFlaggedAsBot(visitorHash, frontIdOf(req));
              } catch { botFlagged = false; }
            }
            // Task #2444 (G.MVP-1) — `queryId` (server-tildelt UUID
            // fra GET /search) bindes til alle påfølgende
            // `search_impression`/`search_click`-rader så trakt-analyse
            // kan koble klikk tilbake til riktig spørring. `fromQuery`
            // markerer at queryen ble korrigert ("Mente du …?"-banner
            // klikket) — original-tekst beholdes for funnel-analyse.
            const payloadQueryId = typeof payloadObj.queryId === "string"
              ? payloadObj.queryId.slice(0, 64)
              : null;
            const payloadFromQuery = typeof payloadObj.fromQuery === "string"
              ? payloadObj.fromQuery.trim().slice(0, 256)
              : null;
            const payloadTookMs = typeof payloadObj.tookMs === "number"
              && Number.isFinite(payloadObj.tookMs)
              ? Math.max(0, Math.floor(payloadObj.tookMs))
              : null;
            const payloadHadTypoCorrection = typeof payloadObj.hadTypoCorrection === "boolean"
              ? payloadObj.hadTypoCorrection
              : null;
            await ensureSearchAnalyticsEventsTable();
            await db.insert(searchAnalyticsEvents).values({
              frontId: frontIdOf(req),
              eventName: persistedEventName,
              queryText,
              queryNorm,
              productId,
              productSlug,
              resultCount,
              position,
              visitorHash,
              customerId: parsed.data.customerId ?? null,
              url: parsed.data.url ?? null,
              language,
              abVariant: abVariantPayload,
              botFlagged,
              source,
              queryId: payloadQueryId,
              fromQuery: payloadFromQuery,
              tookMs: payloadTookMs,
              hadTypoCorrection: payloadHadTypoCorrection,
            });
          }
        } catch (err) {
          logger.warn("StorefrontV1", "tracking/event search persist feilet", {
            error: String(err),
            eventName,
          });
        }
      }

      const isReferralEvent =
        eventName === "referral_share_clicked" || eventName === "referral_link_visited";
      if (isReferralEvent) {
        try {
          const payload = (parsed.data.payload ?? {}) as Record<string, unknown>;
          const rawCode = typeof payload.code === "string" ? payload.code.trim() : "";
          if (rawCode && REFERRAL_CODE_RE.test(rawCode)) {
            const channelRaw = typeof payload.channel === "string" ? payload.channel.toLowerCase() : "";
            const channel: ReferralTrackingChannel =
              (REFERRAL_TRACKING_CHANNELS as readonly string[]).includes(channelRaw)
                ? (channelRaw as ReferralTrackingChannel)
                : "unknown";
            const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId
              ?? crypto
                .createHash("sha256")
                .update(`${req.sessionID ?? ""}|${req.headers["user-agent"] ?? ""}`)
                .digest("hex")
                .slice(0, 32);
            await ensureReferralTrackingEventsTable();
            await db.insert(referralTrackingEvents).values({
              frontId: frontIdOf(req),
              code: rawCode.toUpperCase(),
              eventName: eventName as ReferralTrackingEventName,
              channel,
              visitorHash,
              customerId: parsed.data.customerId ?? null,
              url: parsed.data.url ?? null,
            });
          }
        } catch (err) {
          // Ikke svelg helt — men ikke avbryt heller. Beacon-klienter
          // bryr seg ikke om respons-koden, og vi vil ikke kaste en 500
          // ut til frontend som blokkerer videre navigasjon.
          logger.warn("StorefrontV1", "tracking/event referral persist feilet", {
            error: String(err),
            eventName,
          });
        }
      }

      // Task #922 — Persister produkt-funnel-events (view_item /
      // add_to_cart / begin_checkout) når payload har en `productSlug`.
      // Brukes av `getProductFunnel`-aggregatet i admin-rapporten for å
      // vise View → Cart → Purchase per produkt. Andre event-typer
      // forblir rene beacon-acks (CAPI-relayet eier sine egne paths).
      if ((STOREFRONT_PRODUCT_EVENT_NAMES as readonly string[]).includes(eventName)) {
        try {
          const payload = (parsed.data.payload ?? {}) as Record<string, unknown>;
          const rawSlug = typeof payload.productSlug === "string" ? payload.productSlug.trim() : "";
          // Task #1411 — `view_item_scroll` har en `threshold`-payload
          // (50 eller 90). Vi serialiserer den inn i event_name som
          // `view_item_scroll_50` / `view_item_scroll_90` slik at
          // aggregat-spørringen kan telle terskler uten å lese JSON.
          // Andre threshold-verdier (eller manglende threshold) regnes
          // som ugyldige og ignoreres for ikke å forsøple datasettet.
          let storedEventName: string = eventName;
          if (eventName === "view_item_scroll") {
            const threshold = typeof payload.threshold === "number" ? payload.threshold : null;
            if (threshold !== 50 && threshold !== 90) {
              return res.status(204).end();
            }
            storedEventName = `view_item_scroll_${threshold}`;
          }
          if (rawSlug) {
            const productId = typeof payload.productId === "string" && payload.productId.length > 0
              ? payload.productId
              : null;
            const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId
              ?? crypto
                .createHash("sha256")
                .update(`${req.sessionID ?? ""}|${req.headers["user-agent"] ?? ""}`)
                .digest("hex")
                .slice(0, 32);
            await ensureStorefrontProductEventsTable();
            await db.insert(storefrontProductEvents).values({
              frontId: frontIdOf(req),
              // event_name er en TEXT-kolonne; storedEventName kan være
              // én av wire-navnene eller den utvidede `view_item_scroll_50`/
              // `_90`-varianten (Task #1411). Vi caster bredt for å unngå
              // å lekke persistens-spesifikke navn inn i wire-typen.
              eventName: storedEventName,
              productSlug: rawSlug,
              productId,
              sessionId: req.sessionID ?? null,
              visitorHash,
              customerId: parsed.data.customerId ?? null,
            });
          }
        } catch (err) {
          // Aldri blokker beacon-klienter — logg og fortsett.
          logger.warn("StorefrontV1", "tracking/event product persist feilet", {
            error: String(err),
            eventName,
          });
        }
      }

      // Task #2499 — Persist `recommendation_impression` /
      // `recommendation_click` events til `recommendation_events` så vi
      // kan måle CTR og lift per AB-variant i admin-rapporten.
      if (eventName === "recommendation_impression" || eventName === "recommendation_click") {
        try {
          const blockTypeRaw = typeof payloadObj.blockType === "string" ? payloadObj.blockType : "";
          const productId = typeof payloadObj.productId === "string" ? payloadObj.productId : "";
          const allowedBlocks = ["bought_together", "similar", "personalized", "trending", "bestseller"] as const;
          if (productId && (allowedBlocks as readonly string[]).includes(blockTypeRaw)) {
            const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId ?? null;
            const { logRecommendationEvent } = await import("../services/recommendations/personalized");
            await logRecommendationEvent({
              frontId: frontIdOf(req),
              blockType: blockTypeRaw as typeof allowedBlocks[number],
              sourceProductId: typeof payloadObj.sourceProductId === "string" ? payloadObj.sourceProductId : null,
              productId,
              customerId: parsed.data.customerId ?? null,
              visitorHash,
              experimentId: typeof payloadObj.experimentId === "string" ? payloadObj.experimentId : null,
              variantKey: typeof payloadObj.variantKey === "string" ? payloadObj.variantKey : null,
              eventName: eventName === "recommendation_impression" ? "impression" : "click",
              position: typeof payloadObj.position === "number" ? payloadObj.position : null,
            });
          }
        } catch (err) {
          logger.warn("StorefrontV1", "tracking/event recommendation persist feilet", {
            error: String(err),
            eventName,
          });
        }
      }

      // Task #1514 — Persister artikkel-events (`view_article` /
      // `view_article_scroll`) når payload har en `articleSlug`. Speiler
      // produkt-events-mønsteret over for at innholds-teamet kan rangere
      // artikler etter "lese-fullføring" og bouncer-flagget.
      // Task #3019 — Publiser kunde-handlinger (page_view, product_view,
      // add_to_cart, checkout_started, checkout_step) til CDP-aktiverings-
      // bussen. Vi gjenbruker `parsed.data.eventId` når klienten har sendt
      // det slik at Meta/TikTok pixel + server-CAPI deduper på samme nøkkel.
      // Mangler det, bygges en deterministisk id (visitor + slug + tid).
      const CDP_EVENT_MAP: Record<string, string> = {
        page_view: "page_view",
        view_item: "product_view",
        product_view: "product_view",
        add_to_cart: "add_to_cart",
        begin_checkout: "checkout_started",
        checkout_started: "checkout_started",
        checkout_step: "checkout_step",
      };
      const cdpEventName = CDP_EVENT_MAP[eventName];
      if (cdpEventName) {
        try {
          const { publishCustomerEvent } = await import("../services/cdp/customer-event-bus");
          const { readConsentState } = await import("../services/cdp/consent-gate");
          const tenantId = (req.front?.front as { tenantId?: string | null } | undefined)?.tenantId ?? null;
          const visitorId = (req.session as { visitorId?: string } | undefined)?.visitorId ?? null;
          const customerId = parsed.data.customerId ?? null;
          const slugForId =
            (typeof payloadObj.sku === "string" && payloadObj.sku) ||
            (typeof payloadObj.productSlug === "string" && payloadObj.productSlug) ||
            (typeof payloadObj.productId === "string" && payloadObj.productId) ||
            (typeof payloadObj.step === "string" && payloadObj.step) ||
            "_";
          const fallbackId = `${cdpEventName}:${visitorId ?? customerId ?? "anon"}:${slugForId}:${Date.now()}`;
          const eventId = parsed.data.eventId && parsed.data.eventId.length > 0
            ? parsed.data.eventId
            : fallbackId;
          const consent = await readConsentState(customerId);
          await publishCustomerEvent({
            tenantId,
            frontId: frontIdOf(req),
            customerId,
            anonymousId: visitorId,
            eventName: cdpEventName,
            eventId,
            payload: {
              url: parsed.data.url ?? null,
              valueMinor: parsed.data.valueMinor ?? null,
              currency: parsed.data.currency ?? null,
              ...payloadObj,
            },
            consent,
          });
        } catch (err) {
          logger.warn("StorefrontV1", "tracking/event CDP publish feilet (soft)", {
            eventName, error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      if ((STOREFRONT_ARTICLE_EVENT_NAMES as readonly string[]).includes(eventName)) {
        try {
          const payload = (parsed.data.payload ?? {}) as Record<string, unknown>;
          const rawSlug = typeof payload.articleSlug === "string" ? payload.articleSlug.trim() : "";
          // Samme threshold-prefiks-trick som `view_item_scroll` — lagrer
          // `view_article_scroll_50` / `_90` så aggregatet kan telle uten
          // å lese JSON-payload.
          let storedEventName: string = eventName;
          if (eventName === "view_article_scroll") {
            const threshold = typeof payload.threshold === "number" ? payload.threshold : null;
            if (threshold !== 50 && threshold !== 90) {
              return res.status(204).end();
            }
            storedEventName = `view_article_scroll_${threshold}`;
          }
          if (rawSlug) {
            const visitorHash = (req.session as { visitorId?: string } | undefined)?.visitorId
              ?? crypto
                .createHash("sha256")
                .update(`${req.sessionID ?? ""}|${req.headers["user-agent"] ?? ""}`)
                .digest("hex")
                .slice(0, 32);
            await ensureStorefrontArticleEventsTable();
            await db.insert(storefrontArticleEvents).values({
              frontId: frontIdOf(req),
              eventName: storedEventName,
              articleSlug: rawSlug,
              sessionId: req.sessionID ?? null,
              visitorHash,
              customerId: parsed.data.customerId ?? null,
            });
          }
        } catch (err) {
          // Aldri blokker beacon-klienter — logg og fortsett.
          logger.warn("StorefrontV1", "tracking/event article persist feilet", {
            error: String(err),
            eventName,
          });
        }
      }

      res.status(204).end();
    },
  );

  // -----------------------------------------------------------------
  // (l) Quiz — gated på `quiz` (Task #772 + #781)
  //
  // GET /quiz/:slug returnerer admin-konfigurert spørsmåls-katalog
  // (front_conversion_config.payload med config_key="quiz"). Resultat-
  // mapping (svar → produkt) avsløres ikke i public response — den
  // brukes server-side i POST /quiz/answers for å regne ut anbefalingen.
  //
  // POST /quiz/answers persisterer svar-løpet som før, men returnerer i
  // tillegg første matchende `result`-regel (`recommendation`) slik at
  // klienten kan rendre `quiz-result`-sloten uten ekstra round-trip.
  // -----------------------------------------------------------------
  function findQuizDefinition(cfg: QuizConfig | null, quizSlug: string): QuizDefinition | null {
    if (!cfg || cfg.enabled === false) return null;
    return cfg.quizzes.find((q) => q.slug === quizSlug) ?? null;
  }

  function computeRecommendation(
    quiz: QuizDefinition,
    answers: ReadonlyArray<{ questionId: string; value: unknown }>,
  ): { recommendation: QuizRecommendation; matchedRule: QuizDefinition["results"][number] | null } | null {
    const answerMap = new Map<string, string>();
    for (const a of answers) {
      if (typeof a.value === "string") answerMap.set(a.questionId, a.value);
    }
    for (const rule of quiz.results) {
      const matches = rule.when.every((cond) => answerMap.get(cond.questionId) === cond.value);
      if (matches) {
        return {
          recommendation: {
            productSlug: rule.productSlug,
            headline: rule.headline ?? null,
            body: rule.body ?? null,
          },
          matchedRule: rule,
        };
      }
    }
    if (quiz.defaultProductSlug) {
      return {
        recommendation: { productSlug: quiz.defaultProductSlug, headline: null, body: null },
        matchedRule: null,
      };
    }
    return null;
  }

  app.get(
    `${base}/quiz/:slug`,
    requireFrontFeature("quiz"),
    async (req: Request, res: Response) => {
      try {
        const quizSlug = req.params.slug;
        if (!quizSlug || quizSlug.length > 160) return badRequest(res, "Ugyldig quiz-slug");
        const cfg = (await readConversionConfig(frontIdOf(req), "quiz")) as QuizConfig | null;
        const quiz = findQuizDefinition(cfg, quizSlug);
        if (!quiz) return notFound(res, "quiz_not_found");
        ok(res, quizPublicResponse, {
          slug: quiz.slug,
          title: quiz.title,
          intro: quiz.intro ?? null,
          questions: quiz.questions,
        });
      } catch (err) {
        logger.error("StorefrontV1", "GET /quiz/:slug feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // -------------------------------------------------------------------
  // Task #786 — Re-bestilling fra forhåndsutfylt nonce-lenke.
  // -------------------------------------------------------------------
  app.get(
    `${base}/reorder/:nonce`,
    async (req: Request, res: Response) => {
      try {
        const { lookupReorderInvitation } = await import("../services/reorder-service");
        const result = await lookupReorderInvitation(String(req.params.nonce ?? ""));
        if (!result.ok) {
          return res.status(result.error === "not_found" ? 404 : 410).json({ error: result.error });
        }
        const { product, shippingTo, paymentMethod, invitation, lastUnitPrice } = result.data;
        ok(res, reorderLookupResponse, {
          ok: true,
          product: {
            id: product.id,
            slug: product.slug,
            name: product.name,
            priceMinor: lastUnitPrice,
            currency: "NOK",
            imageUrl: null,
          },
          quantity: 1,
          intervalDays: invitation.intervalDays,
          shippingTo,
          paymentMethod,
          expiresAt: invitation.expiresAt.toISOString(),
        });
      } catch (err) {
        logger.error("StorefrontV1", "GET /reorder/:nonce feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post(
    `${base}/reorder/:nonce/confirm`,
    async (req: Request, res: Response) => {
      const parsed = reorderConfirmRequest.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, "Ugyldig re-bestilling", parsed.error.issues);
      try {
        const { confirmReorder } = await import("../services/reorder-service");
        const result = await confirmReorder(
          String(req.params.nonce ?? ""),
          parsed.data,
          {
            ipAddress: (req.ip ?? req.socket?.remoteAddress ?? null) as string | null,
            userAgent: (req.headers["user-agent"] as string | undefined) ?? null,
            ipCountry: (req.headers["cf-ipcountry"] as string | undefined) ?? null,
          },
        );
        if (!result.ok) {
          const status = result.error === "not_found" ? 404 : 410;
          return res.status(status).json({ error: result.error });
        }
        ok(res, reorderConfirmResponse, {
          ok: true,
          orderId: result.data.orderId,
          orderNumber: result.data.orderNumber,
        });
      } catch (err) {
        logger.error("StorefrontV1", "POST /reorder/:nonce/confirm feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // -------------------------------------------------------------------
  //
  // Lookup-ruten er IKKE gated bak `replenishment_prediction`-featuren
  // — selv om en front skrur den av etter en utsending må eksisterende
  // lenker fortsatt fungere så lenge token-en er gyldig. Generator-
  // jobben i scheduleren respekterer feature-flagget for fremtidige
  // utsendinger.
  // -------------------------------------------------------------------
  app.get(
    `${base}/replenishment/prefill/:token`,
    async (req: Request, res: Response) => {
      try {
        const { lookupPrefill } = await import("../services/replenishment-service");
        const result = await lookupPrefill(String(req.params.token ?? ""));
        if (!result.ok) {
          const status = result.error === "invalid_token" || result.error === "not_found" ? 404 : 410;
          return res.status(status).json({ error: result.error });
        }
        res.json({ ok: true, ...result.data });
      } catch (err) {
        logger.error("StorefrontV1", "GET /replenishment/prefill/:token feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post(
    `${base}/replenishment/prefill/:token/used`,
    async (req: Request, res: Response) => {
      try {
        const { consumePrefill } = await import("../services/replenishment-service");
        const result = await consumePrefill(String(req.params.token ?? ""));
        if (!result.ok) {
          const status = result.error === "invalid_token" || result.error === "not_found" ? 404 : 410;
          return res.status(status).json({ error: result.error });
        }
        res.json({ ok: true, ...result.data });
      } catch (err) {
        logger.error("StorefrontV1", "POST /replenishment/prefill/:token/used feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post(
    `${base}/quiz/start`,
    requireFrontFeature("quiz"),
    async (req: Request, res: Response) => {
      const parsed = quizStartRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig quiz-start", parsed.error.issues);
      const frontId = frontIdOf(req);
      if (!frontId) return notFound(res, "front_not_resolved");
      try {
        await ensureQuizStartsTable();
        await db.insert(quizStartsTable).values({
          frontId,
          quizSlug: parsed.data.quizSlug,
          sessionToken: parsed.data.sessionToken ?? null,
        });
        ok(res, quizStartResponse, { ok: true });
      } catch (err) {
        logger.error("StorefrontV1", "POST /quiz/start feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post(
    `${base}/quiz/answers`,
    requireFrontFeature("quiz"),
    async (req: Request, res: Response) => {
      const parsed = quizAnswerSubmitRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig quiz-innsending", parsed.error.issues);
      const frontId = frontIdOf(req);
      if (!frontId) return notFound(res, "front_not_resolved");
      try {
        await ensureQuizAnswersTable();
        const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId ?? null;
        const [row] = await db
          .insert(quizAnswersTable)
          .values({
            frontId,
            quizSlug: parsed.data.quizSlug,
            customerId,
            sessionToken: parsed.data.sessionToken ?? null,
            answers: parsed.data.answers,
          })
          .returning({ id: quizAnswersTable.id });

        let recommendation: QuizRecommendation | null = null;
        let matchedRule: QuizDefinition["results"][number] | null = null;
        try {
          const cfg = (await readConversionConfig(frontId, "quiz")) as QuizConfig | null;
          const quiz = findQuizDefinition(cfg, parsed.data.quizSlug);
          if (quiz) {
            const computed = computeRecommendation(quiz, parsed.data.answers);
            if (computed) {
              recommendation = computed.recommendation;
              matchedRule = computed.matchedRule;
            }
          }
        } catch (e) {
          logger.warn("StorefrontV1", "quiz-recommendation feilet", { error: String(e) });
        }

        // Task #824 — Quiz-konverterings-trakt. Hvis regelen som matchet
        // har discount-konfig, og funnel-featuren er på for fronten,
        // utsteder vi en one-shot-rabatt-kode + sender (eller forsøker
        // å sende) e-posten umiddelbart. Graceful: feil her må aldri
        // velte selve quiz-svar-responsen.
        let discount: QuizDiscountAward | null = null;
        if (recommendation && matchedRule?.discount) {
          try {
            const funnelOn = await isFrontFeatureEnabled(frontId, "quiz_conversion_funnel");
            if (funnelOn) {
              const result = await issueQuizOffer({
                frontId,
                answerId: row.id,
                quizSlug: parsed.data.quizSlug,
                productSlug: recommendation.productSlug,
                customerEmail: parsed.data.customerEmail ?? null,
                customerPhone: parsed.data.customerPhone ?? null,
                marketingConsent: parsed.data.marketingConsent === true,
                discount: matchedRule.discount,
                // Task #839 — bærer sessionToken inn til variant-velgeren
                // så samme bruker alltid får samme variant.
                sessionToken: parsed.data.sessionToken ?? null,
              });
              discount = {
                code: result.offer.discountCode,
                kind: result.kind,
                value: result.value,
                expiresAt: result.offer.expiresAt.toISOString(),
                emailStatus: result.emailStatus,
                variantKey: result.variantKey,
                smsStatus: result.smsStatus,
              };
            }
          } catch (e) {
            logger.warn("StorefrontV1", "issueQuizOffer feilet", { error: String(e) });
          }
        }

        ok(res, quizAnswerSubmitResponse, {
          ok: true,
          answerId: row.id,
          recommendation,
          discount,
        });
      } catch (err) {
        logger.error("StorefrontV1", "POST /quiz/answers feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // (m) Verve-bilde-kort (Task #787)

  const REFERRAL_CODE_RE = /^[A-Za-z0-9-]{1,32}$/;

  async function loadReferralTemplateForFront(
    frontId: string | null,
  ): Promise<{ overrides: Partial<ReferralCardTemplate>; version: string | null }> {
    try {
      const meta = await readConversionConfigWithMeta(frontId, "referral_card");
      if (!meta) return { overrides: {}, version: null };
      const cfg = meta.payload as Partial<ReferralCardTemplate> & { enabled?: boolean };
      if (cfg.enabled === false) return { overrides: {}, version: null };
      const overrides: Partial<ReferralCardTemplate> = {};
      if (cfg.headerColor) overrides.headerColor = cfg.headerColor;
      if (cfg.bodyColor) overrides.bodyColor = cfg.bodyColor;
      if (cfg.textColor) overrides.textColor = cfg.textColor;
      if (cfg.accentColor) overrides.accentColor = cfg.accentColor;
      if (cfg.logoUrl !== undefined) overrides.logoUrl = cfg.logoUrl;
      if ((cfg as { headerImageUrl?: string | null }).headerImageUrl !== undefined) {
        overrides.headerImageUrl = (cfg as { headerImageUrl?: string | null }).headerImageUrl ?? null;
      }
      if (cfg.brandName) overrides.brandName = cfg.brandName;
      if (cfg.rewardText) overrides.rewardText = cfg.rewardText;
      const version = meta.updatedAt ? meta.updatedAt.toISOString() : null;
      return { overrides, version };
    } catch (err) {
      logger.warn("StorefrontV1", "loadReferralTemplateForFront feilet", { error: String(err) });
      return { overrides: {}, version: null };
    }
  }

  // Bygg en kanonisk origin for en front. Bruker request-host KUN hvis
  // den matcher en av frontens registrerte hosts (domain/hostAliases) —
  // ellers faller vi tilbake til frontens primære domene. Dette stenger
  // host-header-injisering: en angriper som sender Host:evil.no får
  // ikke generert en delelink til evil.no.
  function buildCanonicalOrigin(req: Request): string {
    const reqProto = (req.headers["x-forwarded-proto"] as string | undefined) ?? req.protocol ?? "https";
    const reqHost = ((req.headers["x-forwarded-host"] as string | undefined)
      ?? req.headers.host ?? "").toString().toLowerCase();
    const front = req.front?.front;
    const allowed = new Set<string>();
    if (front?.domain) allowed.add(front.domain.toLowerCase());
    for (const a of front?.hostAliases ?? []) {
      if (typeof a === "string" && a.length > 0) allowed.add(a.toLowerCase());
    }
    const reqHostNoPort = reqHost.split(":")[0];
    if (reqHost && (allowed.size === 0 || allowed.has(reqHost) || allowed.has(reqHostNoPort))) {
      return `${reqProto}://${reqHost}`;
    }
    if (front?.domain) return `https://${front.domain}`;
    return reqHost ? `${reqProto}://${reqHost}` : "";
  }

  app.get(`${base}/referral/card/:code.png`, async (req: Request, res: Response) => {
    try {
      const code = String(req.params.code ?? "").trim();
      if (!REFERRAL_CODE_RE.test(code)) {
        return badRequest(res, "Ugyldig verve-kode");
      }
      const firstName = typeof req.query.name === "string" ? req.query.name.slice(0, 40) : null;
      const { overrides, version } = await loadReferralTemplateForFront(frontIdOf(req));
      const brandName = overrides.brandName ?? req.front?.front?.name ?? DEFAULT_TEMPLATE.brandName;
      const card = await renderReferralCard({
        code,
        firstName,
        template: { ...overrides, brandName },
        templateVersion: version,
      });

      const ifNoneMatch = req.headers["if-none-match"];
      if (typeof ifNoneMatch === "string" && ifNoneMatch === card.etag) {
        res.status(304).end();
        return;
      }

      res.set("Content-Type", card.contentType);
      res.set("ETag", card.etag);
      res.set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
      res.status(200).send(card.png);
    } catch (err) {
      logger.error("StorefrontV1", "GET /referral/card/:code.png feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get(`${base}/referral/share-payload`, async (req: Request, res: Response) => {
    try {
      const code = typeof req.query.code === "string" ? req.query.code.trim() : "";
      if (!REFERRAL_CODE_RE.test(code)) {
        return badRequest(res, "Ugyldig verve-kode");
      }
      const firstName = typeof req.query.name === "string" ? req.query.name.slice(0, 40) : null;
      const { overrides, version } = await loadReferralTemplateForFront(frontIdOf(req));
      const brandName = overrides.brandName ?? req.front?.front?.name ?? DEFAULT_TEMPLATE.brandName;
      const slug = frontSlugOf(req);
      const origin = buildCanonicalOrigin(req);
      const codeUp = code.toUpperCase();
      const path = `/?ref=${encodeURIComponent(codeUp)}&utm_source=referral&utm_medium=share&utm_campaign=${encodeURIComponent(slug)}`;
      const url = `${origin}${path}`;
      // Cache-bust på template-versjon (admin-endring av mal forny-er
      // bildet på kunde-siden uten manuell purge). For nye koder er
      // selve koden allerede unik i URL-en.
      const cacheBust = version ? `&t=${encodeURIComponent(version)}` : "";
      const imageUrl = `${origin}${base}/referral/card/${encodeURIComponent(code)}.png?v=${encodeURIComponent(codeUp)}${firstName ? `&name=${encodeURIComponent(firstName)}` : ""}${cacheBust}`;
      const greeting = firstName ? `${firstName} har en gave til deg` : `${brandName} — gave fra en venn`;
      const body = `Bruk koden ${codeUp} hos ${brandName} så får du 100 kr i kreditt. Jeg får også 100 kr når du handler.`;

      ok(res, referralSharePayloadResponse, {
        code: codeUp,
        url,
        title: greeting,
        body,
        imageUrl,
      });
    } catch (err) {
      logger.error("StorefrontV1", "GET /referral/share-payload feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // GET /referral/me — kundens ekte verve-kode fra `referrals`. To
  // kilder for eierskapsbevis:
  //   (a) ?orderId=X&token=Y — token er HMAC-signert i
  //       /orders/:orderId-responsen, så bare en klient som faktisk har
  //       sett ordrebekreftelsen kan slå opp koden. Stenger IDOR.
  //   (b) Portal-sesjon (req.session.customerId fra legacy-innlogging).
  app.get(`${base}/referral/me`, async (req: Request, res: Response) => {
    try {
      const orderId = typeof req.query.orderId === "string" ? req.query.orderId.trim() : "";
      const token = typeof req.query.token === "string" ? req.query.token.trim() : "";
      const sessionCustomerId = (req.session as { customerId?: string } | undefined)?.customerId ?? null;

      let customerId: string | null = null;
      let firstName: string | null = null;
      let source: "order" | "portal_session" = "portal_session";

      if (orderId) {
        if (!verifyReferralToken(orderId, token)) {
          return res.status(403).json({ error: "invalid_token", message: "Ugyldig eller manglende referral-token" });
        }
        const order = await storage.getOrderById(orderId);
        if (!order) return notFound(res, "order_not_found");
        customerId = order.customerId ?? null;
        firstName = order.firstName ?? null;
        source = "order";
      } else if (sessionCustomerId) {
        customerId = sessionCustomerId;
        try {
          const customer = await storage.getCustomerById(sessionCustomerId);
          firstName = customer?.firstName ?? null;
        } catch { /* best-effort */ }
        source = "portal_session";
      } else {
        return res.status(401).json({ error: "auth_required", message: "Trenger orderId+token eller portal-sesjon" });
      }

      if (!customerId) return notFound(res, "customer_not_linked");
      const { code } = await getOrCreateReferralCode(customerId);
      ok(res, referralMyCodeResponse, { code, firstName, source });
    } catch (err) {
      logger.error("StorefrontV1", "GET /referral/me feilet", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });
  // -----------------------------------------------------------------
  // (m) AR-lett "Se på meg" / try-on
  //
  // Klienten POST-er base64-bilde + ønsket nyanse + GDPR-samtykke.
  // Tjenesten rate-limiter (3/IP/time per front), kjører OpenAI
  // image-edit asynkront, og lar klienten polle GET-endepunktet.
  // Ruter er gated av "try_on"-feature-flagget. Body-limit kommer fra
  // den globale `express.json({ limit: "10mb" })` i server/index.ts.
  app.post(
    `${base}/try-on/session`,
    requireFrontFeature("try_on"),
    async (req: Request, res: Response) => {
      const parsed = tryOnCreateRequest.safeParse(req.body);
      if (!parsed.success) return badRequest(res, "Ugyldig try-on-forespørsel", parsed.error.issues);
      const frontId = frontIdOf(req);
      if (!frontId) return notFound(res, "front_not_resolved");
      const ip = req.ip ?? null;
      const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId ?? null;
      try {
        // GDPR — logg eksplisitt samtykke til at bildet brukes til
        // generering og slettes etter 24t. Vi feiler hardt hvis loggen
        // ikke kan skrives, slik at vi aldri genererer uten audit-spor.
        try {
          await recordConsent({
            customerId,
            visitorHash: null,
            frontId,
            purposes: { try_on_image: true },
            source: "api",
            ip,
            userAgent: (req.headers["user-agent"] as string | undefined) ?? null,
          });
        } catch (err) {
          logger.error("StorefrontV1", "try-on: recordConsent feilet", { error: String(err) });
          return res.status(500).json({ error: "consent_persist_failed" });
        }

        const view = await createTryOnSession({
          frontId,
          customerId,
          productId: parsed.data.productId,
          colorHex: parsed.data.colorHex,
          imageBase64: parsed.data.imageBase64,
          imageMime: parsed.data.imageMime,
          ip,
          consent: parsed.data.consent,
        });
        return ok(res, tryOnCreateResponse, view);
      } catch (err) {
        if (err instanceof TryOnError) {
          if (err.code === "rate_limited") {
            return res.status(429).json({ error: err.code, message: err.message });
          }
          if (err.code === "image_too_large" || err.code === "image_invalid" || err.code === "consent_required") {
            return res.status(400).json({ error: err.code, message: err.message });
          }
        }
        logger.error("StorefrontV1", "POST /try-on/session feilet", { error: String(err) });
        return res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // -------------------------------------------------------------------
  // Task #820 — Live-shopping: storefront-side henting + event-rapport.
  // -------------------------------------------------------------------
  app.get(
    `${base}/live/:slug`,
    requireFrontFeature("live_shopping"),
    async (req: Request, res: Response) => {
      const frontId = frontIdOf(req);
      if (!frontId) return notFound(res, "front_not_resolved");
      const slug = String(req.params.slug ?? "").trim();
      if (!slug || slug.length > 160) return badRequest(res, "Ugyldig live-slug");
      try {
        await ensureLiveShoppingTables();
        const [show] = await db.select().from(liveShowsTable)
          .where(and(eq(liveShowsTable.frontId, frontId), eq(liveShowsTable.slug, slug)));
        if (!show) return notFound(res, "live_show_not_found");
        // Skjul drafts og arkiverte sendinger fra publikum.
        if (show.status === "draft" || show.status === "archived") {
          return notFound(res, "live_show_not_found");
        }
        const products = await db.select().from(liveShowProductsTable)
          .where(eq(liveShowProductsTable.showId, show.id))
          .orderBy(liveShowProductsTable.cueAtSec, liveShowProductsTable.position);
        // Rabattkode er kun aktiv mens sendingen pågår.
        const now = Date.now();
        const inWindow = now >= show.startAt.getTime() && now <= show.endAt.getTime();
        const discountCode = inWindow ? (show.discountCode ?? null) : null;
        ok(res, liveShowPublic, {
          id: show.id,
          slug: show.slug,
          title: show.title,
          description: show.description ?? null,
          videoKind: show.videoKind as "hls" | "youtube" | "vimeo",
          videoUrl: show.videoUrl,
          posterUrl: show.posterUrl ?? null,
          startAt: show.startAt.toISOString(),
          endAt: show.endAt.toISOString(),
          status: show.status as "draft" | "scheduled" | "live" | "ended" | "archived",
          discountCode,
          // Task #2603 — Eksponer opplastet replay kun etter at sendingen er
          // `ended`. Konverter intern objektsti til ekstern public URL slik
          // at storefront kan rendre den direkte i `<video>`.
          replayVideoUrl: show.status === "ended" && show.replayVideoPath
            ? resolveObjectPublicUrl(req, show.replayVideoPath)
            : null,
          products: products.map((p) => ({
            id: p.id,
            productId: p.productId ?? null,
            productSlug: p.productSlug,
            productName: p.productName,
            priceMinor: p.priceMinor,
            imageUrl: p.imageUrl ?? null,
            cueAtSec: p.cueAtSec,
            durationSec: p.durationSec,
            pinned: p.pinned,
          })),
        });
      } catch (err) {
        logger.error("StorefrontV1", "GET /live/:slug feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post(
    `${base}/live/:slug/event`,
    requireFrontFeature("live_shopping"),
    async (req: Request, res: Response) => {
      const frontId = frontIdOf(req);
      if (!frontId) return notFound(res, "front_not_resolved");
      const slug = String(req.params.slug ?? "").trim();
      const parsed = liveShowEventRequest.safeParse(req.body ?? {});
      if (!parsed.success) return badRequest(res, "Ugyldig live-event", parsed.error.issues);
      // `buy_completed` skal aldri rapporteres fra klient — det skrives
      // server-side når en faktisk ordre er bekreftet av PSP. Dette
      // hindrer at klienter spoofer fullførte kjøp og forurenser
      // omsetningsstatistikk i etter-show-rapporten.
      if (parsed.data.kind === "buy_completed") {
        return badRequest(res, "buy_completed kan ikke rapporteres fra klienten");
      }
      // Task #826 — valider/sanitiser metadata for chat & reaction.
      let cleanMetadata: Record<string, unknown> | null = parsed.data.metadata ?? null;
      if (parsed.data.kind === "chat") {
        const rawText = typeof cleanMetadata?.text === "string" ? cleanMetadata.text : "";
        const text = rawText.replace(/[\r\n\t]+/g, " ").trim().slice(0, LIVE_SHOW_CHAT_MAX);
        if (!text) return badRequest(res, "chat-melding mangler tekst");
        cleanMetadata = { text };
      } else if (parsed.data.kind === "reaction") {
        const rawEmoji = typeof cleanMetadata?.emoji === "string" ? cleanMetadata.emoji : "";
        const emoji = rawEmoji.trim().slice(0, LIVE_SHOW_EMOJI_MAX);
        if (!emoji) return badRequest(res, "reaksjon mangler emoji");
        cleanMetadata = { emoji };
      }
      try {
        await ensureLiveShoppingTables();
        const [show] = await db.select({ id: liveShowsTable.id, status: liveShowsTable.status }).from(liveShowsTable)
          .where(and(eq(liveShowsTable.frontId, frontId), eq(liveShowsTable.slug, slug)));
        if (!show) return notFound(res, "live_show_not_found");
        if (show.status === "draft" || show.status === "archived") {
          return notFound(res, "live_show_not_found");
        }
        const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId ?? null;
        await db.insert(liveShowEventsTable).values({
          showId: show.id,
          frontId,
          kind: parsed.data.kind,
          productSlug: parsed.data.productSlug ?? null,
          visitorId: parsed.data.visitorId ?? null,
          customerId,
          orderId: null,
          amountMinor: null,
          metadata: cleanMetadata,
        });
        ok(res, liveShowEventResponse, { ok: true });
      } catch (err) {
        logger.error("StorefrontV1", "POST /live/:slug/event feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Task #826 — Sanntids-tilstand: deltakerteller (unike visitorId siste
  // 60 sek) + ferskeste reaksjoner (30 sek) og chat-meldinger (5 min).
  // Polles av storefront og admin under sending. Helt offentlig — ingen
  // PII lekkes (kun visitorId, som er en lokal anonym streng fra klient).
  app.get(
    `${base}/live/:slug/live`,
    requireFrontFeature("live_shopping"),
    async (req: Request, res: Response) => {
      const frontId = frontIdOf(req);
      if (!frontId) return notFound(res, "front_not_resolved");
      const slug = String(req.params.slug ?? "").trim();
      if (!slug || slug.length > 160) return badRequest(res, "Ugyldig live-slug");
      try {
        await ensureLiveShoppingTables();
        const [show] = await db.select({ id: liveShowsTable.id, status: liveShowsTable.status }).from(liveShowsTable)
          .where(and(eq(liveShowsTable.frontId, frontId), eq(liveShowsTable.slug, slug)));
        if (!show) return notFound(res, "live_show_not_found");
        if (show.status === "draft" || show.status === "archived") {
          return notFound(res, "live_show_not_found");
        }

        const now = Date.now();
        const since60 = new Date(now - 60_000);
        const since30 = new Date(now - 30_000);
        const since5m = new Date(now - 5 * 60_000);

        // Deltakerteller: unike visitorIds med en hvilken som helst event
        // de siste 60 sek. Inkluderer view, heartbeat, reaction, chat osv.
        const partRows = await db.execute(sql`
          SELECT COUNT(DISTINCT visitor_id)::int AS n
          FROM live_show_events
          WHERE show_id = ${show.id}
            AND visitor_id IS NOT NULL
            AND created_at >= ${since60}
        `);
        const partList = ((partRows as { rows?: unknown[] }).rows ?? partRows as unknown as unknown[]) as Array<{ n: number | string }>;
        const participants = Number(partList[0]?.n ?? 0) || 0;

        const chatRows = await db.select().from(liveShowEventsTable)
          .where(and(
            eq(liveShowEventsTable.showId, show.id),
            eq(liveShowEventsTable.kind, "chat"),
            gte(liveShowEventsTable.createdAt, since5m),
          ))
          .orderBy(desc(liveShowEventsTable.createdAt))
          .limit(50);

        const reactRows = await db.select().from(liveShowEventsTable)
          .where(and(
            eq(liveShowEventsTable.showId, show.id),
            eq(liveShowEventsTable.kind, "reaction"),
            gte(liveShowEventsTable.createdAt, since30),
          ))
          .orderBy(desc(liveShowEventsTable.createdAt))
          .limit(50);

        // Task #2345 — Vertens (admin) chat-meldinger til seerne. Vises
        // tydelig annerledes enn vanlig seer-chat. Vi henter siste 30 min
        // slik at sene innloggede seere fortsatt får kontekst, og laster
        // den evt. pinnede meldingen separat dersom den er eldre enn det.
        const since30m = new Date(now - 30 * 60_000);
        const hostRows = await db.select().from(liveShowEventsTable)
          .where(and(
            eq(liveShowEventsTable.showId, show.id),
            eq(liveShowEventsTable.kind, "host_chat"),
            gte(liveShowEventsTable.createdAt, since30m),
          ))
          .orderBy(desc(liveShowEventsTable.createdAt))
          .limit(50);

        const [showFull] = await db.select({
          pinnedHostMessageId: liveShowsTable.pinnedHostMessageId,
        }).from(liveShowsTable).where(eq(liveShowsTable.id, show.id));
        const pinnedId = showFull?.pinnedHostMessageId ?? null;
        let pinnedRow: typeof hostRows[number] | null = null;
        if (pinnedId) {
          pinnedRow = hostRows.find((r) => r.id === pinnedId) ?? null;
          if (!pinnedRow) {
            const [r] = await db.select().from(liveShowEventsTable)
              .where(and(
                eq(liveShowEventsTable.showId, show.id),
                eq(liveShowEventsTable.id, pinnedId),
              ))
              .limit(1);
            pinnedRow = r ?? null;
          }
        }
        const mapHost = (r: typeof hostRows[number]) => {
          const md = (r.metadata ?? {}) as {
            text?: unknown;
            hostName?: unknown;
            replyTo?: { messageId?: unknown; text?: unknown; visitorId?: unknown } | null;
          };
          const text = typeof md.text === "string" ? md.text : "";
          if (!text) return null;
          // Task #2362 — propager evt. snapshotted reply-referanse til
          // storefronten så den kan vise sitatet over vert-meldingen.
          let replyTo: { messageId: string; text: string; visitorId: string | null } | null = null;
          const ref = md.replyTo;
          if (ref && typeof ref === "object") {
            const mid = typeof ref.messageId === "string" ? ref.messageId : "";
            const rtxt = typeof ref.text === "string" ? ref.text : "";
            if (mid && rtxt) {
              replyTo = {
                messageId: mid,
                text: rtxt,
                visitorId: typeof ref.visitorId === "string" && ref.visitorId.length > 0 ? ref.visitorId : null,
              };
            }
          }
          return {
            id: r.id,
            text,
            hostName: typeof md.hostName === "string" && md.hostName.length > 0 ? md.hostName : null,
            pinned: r.id === pinnedId,
            createdAt: r.createdAt.toISOString(),
            replyTo,
          };
        };
        const hostMessages = hostRows
          .map(mapHost)
          .filter((x): x is NonNullable<ReturnType<typeof mapHost>> => x !== null)
          .reverse();
        const pinnedHostMessage = pinnedRow ? mapHost(pinnedRow) : null;

        // Vi eksponerer kun siste 4 tegn av visitorId i den offentlige
        // responsen — UI bruker dette som en kort "navn"-stub. Hele den
        // anonyme identifikatoren skal ikke lekke til andre besøkende
        // (data-minimering).
        const shortId = (v: string | null | undefined): string | null =>
          v && v.length > 0 ? v.slice(-4) : null;

        const messages = chatRows
          .map((r) => {
            const md = (r.metadata ?? {}) as { text?: unknown };
            const text = typeof md.text === "string" ? md.text : "";
            if (!text) return null;
            return {
              id: r.id,
              text,
              visitorId: shortId(r.visitorId),
              createdAt: r.createdAt.toISOString(),
            };
          })
          .filter((x): x is { id: string; text: string; visitorId: string | null; createdAt: string } => x !== null)
          // Eldste først så klienter kan appendere.
          .reverse();

        const reactions = reactRows
          .map((r) => {
            const md = (r.metadata ?? {}) as { emoji?: unknown };
            const emoji = typeof md.emoji === "string" ? md.emoji : "";
            if (!emoji) return null;
            return {
              id: r.id,
              emoji,
              visitorId: shortId(r.visitorId),
              createdAt: r.createdAt.toISOString(),
            };
          })
          .filter((x): x is { id: string; emoji: string; visitorId: string | null; createdAt: string } => x !== null)
          .reverse();

        // Bevisst short-cache; klient poll-er hvert 5. sek.
        res.set("Cache-Control", "private, max-age=2");
        ok(res, liveShowLiveResponse, {
          participants,
          messages,
          reactions,
          hostMessages,
          pinnedHostMessage,
          serverTime: new Date(now).toISOString(),
        });
      } catch (err) {
        logger.error("StorefrontV1", "GET /live/:slug/live feilet", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.get(
    `${base}/try-on/session/:id`,
    requireFrontFeature("try_on"),
    async (req: Request, res: Response) => {
      const frontId = frontIdOf(req);
      if (!frontId) return notFound(res, "front_not_resolved");
      try {
        const view = await getTryOnSessionView(req.params.id, frontId);
        if (!view) return notFound(res, "session_not_found");
        return ok(res, tryOnSessionViewSchema, view);
      } catch (err) {
        logger.error("StorefrontV1", "GET /try-on/session/:id feilet", { error: String(err) });
        return res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Task #780 — GET /design-slots/:surface
  // Returnerer admin-redaktør-tekst for én side (surface). Public, ingen
  // feature-gate (siden tom-skinn er lovlig fallback). Cache 60s.
  app.get(`${base}/design-slots/:surface`, async (req: Request, res: Response) => {
    try {
      const { DESIGN_SLOT_CATALOG, frontDesignSlots } = await import("@shared/schema");
      const { ensureDesignSlotsTable } = await import("../services/design-slots-ensure");
      const surface = req.params.surface;
      const known = (DESIGN_SLOT_CATALOG as Array<{ surface: string }>).find(
        (s) => s.surface === surface,
      );
      if (!known) return notFound(res, "surface_not_found");
      const frontId = req.front?.front?.id ?? null;
      if (!frontId) {
        res.set("Cache-Control", "public, max-age=30");
        return ok(res, designSlotsResponseSchema, { surface, slots: {} });
      }
      await ensureDesignSlotsTable();
      const rows = await db
        .select()
        .from(frontDesignSlots)
        .where(and(eq(frontDesignSlots.frontId, frontId), eq(frontDesignSlots.surface, surface)));
      const slots: Record<string, unknown> = {};
      for (const r of rows) slots[r.slotId] = r.content;
      res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=60");
      return ok(res, designSlotsResponseSchema, { surface, slots });
    } catch (err) {
      logger.error("StorefrontV1", "GET /design-slots/:surface feilet", { error: String(err) });
      return res.status(500).json({ error: "internal_error" });
    }
  });

  app.post(
    `${base}/gift-card/apply`,
    requireFrontFeature("gift_card_balance_system"),
    async (req: Request, res: Response) => {
      const frontId = req.front?.front?.id ?? null;
      try {
        const schema = z.object({
          code: z.string().min(1).max(64),
          orderTotalOre: z.number().int().min(0).max(1_000_000_000),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: "invalid_payload" });
        const { lookupCardForFront } = await import("../services/gift-card-balance-service");
        const result = await lookupCardForFront(parsed.data.code, frontId);
        if (!result || !result.redeemable) {
          return res.status(404).json({ error: "not_found" });
        }
        const applicableOre = Math.max(0, Math.min(parsed.data.orderTotalOre, result.balanceOre));
        return res.json({
          code: result.card.code,
          balanceOre: result.balanceOre,
          applicableOre,
          currency: result.card.currency,
          expiresAt: result.card.expiresAt ? result.card.expiresAt.toISOString() : null,
        });
      } catch (err) {
        logger.error("StorefrontV1", "POST /gift-card/apply feilet", { error: String(err) });
        return res.status(500).json({ error: "internal_error" });
      }
    },
  );
}
