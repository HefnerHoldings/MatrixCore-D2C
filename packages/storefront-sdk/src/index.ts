// @matrixcore/storefront-sdk — Task #487.
//
// Tynt HTTP-wrapper rundt kontrakt-laget i `shared/contracts/storefront-v1.ts`.
// Eier ingen forretningslogikk og ingen UI — bare:
//   1. baser URL
//   2. setter `X-Front-Slug` header (front-resolver i admin støtter dette
//      som fallback til Host-header)
//   3. håndterer `feature_disabled`-respons deterministisk
//   4. Zod-validerer responsen i dev-modus
//
// Dette er det eneste pakken er — én funksjon, én klient, deg fri til å
// bruke vanlig `fetch` for alt utenfor kontrakten.

import { z } from "zod";

// Task #1054 — sikker richtext-rendering. Re-eksporter Markdown-parser
// og URL-sanitizer slik at storefronts kan importere alt fra SDK-en.
export {
  parseMarkdown,
  parseInline,
  sanitizeUrl,
  type BlockNode as MarkdownBlockNode,
  type InlineNode as MarkdownInlineNode,
} from "./markdown";

// Task #2300 — CDP-klient for storefront-tracking.
export {
  createCdpClient,
  installAutoInstrumentation,
  getOrCreateAnonymousId,
  type CdpClient,
  type CdpClientOptions,
  type CdpTrackInput,
  type CdpIdentifyInput,
} from "./cdp";

// Task #2774 — Gaver og medlemskaps-overføringer på /min-side.
export {
  createMembershipGiftsClient,
  createMembershipTransfersClient,
  createMembershipPortalClient,
  type MembershipGiftView,
  type MembershipTransferView,
  type MembershipGiftStatus,
  type MembershipTransferStatus,
  type CreateGiftInput,
  type CreateTransferInput,
  type PortalFetcher,
} from "./membership-gifts";

// Task #2533 — Web Vitals-rapportør for storefronts.
export {
  installWebVitalsReporter,
  sendPerfReport,
  __resetWebVitalsReporterForTests,
  type WebVitalsReporterOptions,
} from "./web-vitals";

import {
  STOREFRONT_API_BASE,
  STOREFRONT_ROUTES,
  productListResponse,
  product,
  categoryListResponse,
  category,
  articleListResponse,
  article,
  theme,
  frontCapabilities,
  checkoutDraftRequest,
  checkoutDraftResponse,
  checkoutSubmitRequest,
  checkoutSubmitResponse,
  expressCheckoutStartRequest,
  expressCheckoutStartResponse,
  type ExpressCheckoutStartRequest,
  orderConfirmationResponse,
  orderAddLineRequest,
  type OrderAddLineRequest,
  reviewListResponse,
  reviewSubmitRequest,
  videoReviewSubmitRequest,
  videoReviewSubmitResponse,
  type VideoReviewSubmitRequest,
  videoReviewListResponse,
  referralMyCodeResponse,
  referralSharePayloadResponse,
  consentRequest,
  trackingEventRequest,
  quizAnswerSubmitRequest,
  quizAnswerSubmitResponse,
  quizStartRequest,
  quizStartResponse,
  type QuizStartRequest,
  quizPublicResponse,
  type QuizAnswerSubmitRequest,
  tryOnCreateRequest,
  tryOnCreateResponse,
  tryOnSessionView,
  type TryOnCreateRequest,
  liveShowPublic,
  liveShowEventRequest,
  liveShowEventResponse,
  liveShowLiveResponse,
  type LiveShowEventRequest,
  searchResponse,
  searchSuggestResponse,
  trendingSearchResponse,
  returnStatusResponse,
  returnLookupRequest,
  returnLookupResponse,
  returnSubmitRequest,
  returnSubmitResponse,
  returnUploadUrlRequest,
  returnUploadUrlResponse,
  type ReturnLookupRequest,
  type ReturnSubmitRequest,
  type ReturnUploadUrlRequest,
  landingPage,
  cookieBannerConfig,
  designSlotsResponse,
  bundleListResponse,
  exitIntentConfig,
  exitIntentLeadRequest,
  exitIntentLeadResponse,
  segmentHeroResponse,
  i18nStringsResponse,
  localesResponse,
  upsellQueueRequest,
  upsellQueueResponse,
  upsellAcceptResponse,
  type UpsellQueueRequest,
  type CheckoutDraftRequest,
  type CheckoutSubmitRequest,
  type ReviewSubmitRequest,
  type ConsentRequest,
  type ExitIntentLeadRequest,
  type TrackingEventRequest,
  type ErrorResponse,
} from "../../../shared/contracts/storefront-v1";

export * from "../../../shared/contracts/storefront-v1";

export interface StorefrontClientOptions {
  /** Origin der admin-API-et lever, f.eks. "https://admin.matrixcore.no". */
  baseUrl: string;
  /** Slug for fronten denne klienten snakker på vegne av. */
  frontSlug: string;
  /** Ekstra headers (auth osv). */
  headers?: Record<string, string>;
  /** Override hvis du må sende egne fetch-options (timeout, signal, …). */
  fetchImpl?: typeof fetch;
  /** Sett til false for å skru av Zod-validering i prod (default: NODE_ENV !== "production"). */
  validate?: boolean;
}

/**
 * Form på `window.__MATRIXCORE__` — runtime-config injisert av
 * storefront-serveren (`server/storefront-server.ts`) i `index.html` ved
 * oppstart, slik at admin-URL kan byttes uten ny Vite-build (Task #568).
 *
 * `adminPreview` (Task #583) er et valgfritt flagg som admin-iframen
 * setter til `true` når den rendrer storefront-en innenfor admin-skall.
 * Live storefront-prosessen lar feltet være `false`/usatt slik at
 * sluttkunder aldri ser admin-spesifikke tomt-tilstands-bannere. Kompo-
 * nenter (f.eks. `CookieBanner`) leser flagget via `useAdminPreview()`
 * uten å vite hvor de kjører.
 */
export interface StorefrontRuntimeConfig {
  baseUrl: string;
  frontSlug: string;
  /** Valgfri — settes til `true` av admin-iframen som rendrer storefront-
   *  preview, og er usatt i live-fronten. Se `useAdminPreview()` i
   *  storefront-template for konsumentflyten (Task #583). */
  adminPreview?: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface Window {
    __MATRIXCORE__?: Partial<StorefrontRuntimeConfig>;
  }
}

/**
 * Leser runtime-config fra `window.__MATRIXCORE__` om vi er i en
 * nettleser og objektet er injisert. Returnerer `undefined` ellers
 * (SSR / node / objektet ikke satt). Kun `baseUrl` og `frontSlug`
 * passerer — alt annet ignoreres så injeksjonen ikke kan smugle inn
 * felter SDK-en ikke kjenner.
 */
export function readRuntimeStorefrontConfig(): Partial<StorefrontRuntimeConfig> | undefined {
  if (typeof globalThis === "undefined") return undefined;
  const w = (globalThis as { window?: Window }).window;
  if (!w) return undefined;
  const raw = w.__MATRIXCORE__;
  if (!raw || typeof raw !== "object") return undefined;
  const out: Partial<StorefrontRuntimeConfig> = {};
  if (typeof raw.baseUrl === "string" && raw.baseUrl.length > 0) {
    out.baseUrl = raw.baseUrl;
  }
  if (typeof raw.frontSlug === "string" && raw.frontSlug.length > 0) {
    out.frontSlug = raw.frontSlug;
  }
  // Strict boolean-sjekk: bare `true` slår på admin-preview-modus.
  // Andre verdier (false, undefined, "true", 1, ...) holder default
  // av — sluttkunder skal aldri havne i admin-modus ved et uhell.
  if (raw.adminPreview === true) {
    out.adminPreview = true;
  }
  return out;
}

export class FeatureDisabledError extends Error {
  readonly feature: string;
  readonly front: string;
  constructor(feature: string, front: string, message?: string) {
    super(message ?? `Funksjon "${feature}" er ikke aktivert for "${front}".`);
    this.name = "FeatureDisabledError";
    this.feature = feature;
    this.front = front;
  }
}

/**
 * Diskriminator for catch-blokker i UI: returnerer true når feilen kommer
 * fra at admin har skrudd av en funksjon for fronten (404 +
 * `feature_disabled`). UI-en kan da vise et tomt-tilstands-banner i stedet
 * for en generell feilmelding.
 *
 * Bruker name-sjekk i tillegg til `instanceof` slik at det fungerer
 * deterministisk også om SDK-en bundles flere ganger (ulike klasse-
 * identiteter på tvers av bundle-grenser).
 *
 * Valgfritt `feature`-argument lar deg snevre inn til én konkret feature,
 * f.eks. `isFeatureDisabled(err, "reviews")`.
 */
export function isFeatureDisabled(
  error: unknown,
  feature?: string,
): error is FeatureDisabledError {
  const isMatch =
    error instanceof FeatureDisabledError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { name?: unknown }).name === "FeatureDisabledError" &&
      typeof (error as { feature?: unknown }).feature === "string");
  if (!isMatch) return false;
  if (feature && (error as FeatureDisabledError).feature !== feature) return false;
  return true;
}

export class StorefrontApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(status: number, body: ErrorResponse) {
    super(body.message ?? body.error ?? `HTTP ${status}`);
    this.name = "StorefrontApiError";
    this.status = status;
    this.code = body.error ?? "unknown_error";
    this.details = body.details;
  }
}

export type StorefrontClient = ReturnType<typeof createStorefrontClient>;

export function createStorefrontClient(opts: StorefrontClientOptions) {
  const fetcher = opts.fetchImpl ?? fetch;
  // Storefront-fronten kan kjøre på et eget domene mot matrixcore-API-et
  // (ulik origin). For at server-side segment-klassifisering skal kunne
  // lese `mc_segment`-cookien, og for at consent/lead-skriving skal være
  // tilskrevet samme session, må vi alltid sende cookies. CORS på server-
  // siden tillater credentials for storefront-v1-routes.
  const fetchInit: RequestInit = { credentials: "include" };
  const validate =
    opts.validate ??
    (typeof process !== "undefined" && process.env?.NODE_ENV !== "production");

  function url(path: string): string {
    const trimmed = opts.baseUrl.replace(/\/$/, "");
    return `${trimmed}${STOREFRONT_API_BASE}${path}`;
  }

  function buildHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Accept: "application/json",
      "X-Front-Slug": opts.frontSlug,
      ...(opts.headers ?? {}),
      ...(extra ?? {}),
    };
  }

  async function readError(res: Response): Promise<ErrorResponse> {
    try {
      return (await res.json()) as ErrorResponse;
    } catch {
      return { error: "non_json_response", message: res.statusText };
    }
  }

  async function request<S extends z.ZodTypeAny>(
    path: string,
    init: RequestInit,
    schema: S,
  ): Promise<z.output<S>> {
    const res = await fetcher(url(path), {
      ...fetchInit,
      ...init,
      headers: buildHeaders(init.headers as Record<string, string> | undefined),
    });
    if (!res.ok) {
      const body = await readError(res);
      if (res.status === 404 && body.error === "feature_disabled" && body.feature) {
        throw new FeatureDisabledError(
          body.feature,
          body.front ?? opts.frontSlug,
          body.message,
        );
      }
      throw new StorefrontApiError(res.status, body);
    }
    if (res.status === 204) return undefined as z.output<S>;
    const json = (await res.json()) as unknown;
    if (validate) {
      const parsed = schema.safeParse(json);
      if (!parsed.success) {
        throw new StorefrontApiError(res.status, {
          error: "contract_mismatch",
          message: "Respons matcher ikke storefront-kontrakt v1",
          details: parsed.error.issues.slice(0, 3),
        });
      }
      return parsed.data;
    }
    return json as z.output<S>;
  }

  function get<S extends z.ZodTypeAny>(path: string, schema: S): Promise<z.output<S>> {
    return request(path, { method: "GET" }, schema);
  }

  function post<TIn, SOut extends z.ZodTypeAny>(
    path: string,
    body: TIn,
    inSchema: z.ZodType<TIn>,
    outSchema: SOut,
    extraHeaders?: Record<string, string>,
  ): Promise<z.output<SOut>> {
    const validatedBody = inSchema.parse(body);
    return request(
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(extraHeaders ?? {}) },
        body: JSON.stringify(validatedBody),
      },
      outSchema,
    );
  }

  return {
    /** Den underliggende rute-katalogen — nyttig for debugging. */
    routes: STOREFRONT_ROUTES,

    // ---- Visnings-data ----
    listProducts: (opts?: { limit?: number; inStock?: boolean; perPage?: number }) => {
      const params = new URLSearchParams();
      const limit = opts?.limit ?? opts?.perPage;
      if (typeof limit === "number" && Number.isFinite(limit)) params.set("limit", String(limit));
      if (opts?.inStock === true) params.set("inStock", "true");
      const qs = params.toString();
      const path = qs ? `${STOREFRONT_ROUTES.productList.path}?${qs}` : STOREFRONT_ROUTES.productList.path;
      return get(path, productListResponse);
    },
    getProduct: (slug: string) =>
      get(STOREFRONT_ROUTES.productBySlug.path.replace(":slug", encodeURIComponent(slug)), product),
    listCategories: () => get(STOREFRONT_ROUTES.categoryList.path, categoryListResponse),
    getCategory: (slug: string) =>
      get(STOREFRONT_ROUTES.categoryBySlug.path.replace(":slug", encodeURIComponent(slug)), category),
    listArticles: (limit = 50) =>
      get(`${STOREFRONT_ROUTES.articleList.path}?limit=${limit}`, articleListResponse),
    getArticle: (slug: string) =>
      get(STOREFRONT_ROUTES.articleBySlug.path.replace(":slug", encodeURIComponent(slug)), article),
    getTheme: () => get(STOREFRONT_ROUTES.theme.path, theme),
    getCapabilities: () => get(STOREFRONT_ROUTES.capabilities.path, frontCapabilities),
    getCookieBanner: () => get(STOREFRONT_ROUTES.cookieBanner.path, cookieBannerConfig),

    /** Task #780 — Per-front design-slot innhold for én side. */
    getDesignSlots: (surface: string) =>
      get(
        STOREFRONT_ROUTES.designSlots.path.replace(":surface", encodeURIComponent(surface)),
        designSlotsResponse,
      ),

    // ---- Konvertering ----
    listBundles: (opts?: { productSku?: string; productId?: string }) => {
      const params: string[] = [];
      if (opts?.productSku) params.push(`productSku=${encodeURIComponent(opts.productSku)}`);
      if (opts?.productId) params.push(`productId=${encodeURIComponent(opts.productId)}`);
      const qs = params.length ? `?${params.join("&")}` : "";
      return get(`${STOREFRONT_ROUTES.bundleList.path}${qs}`, bundleListResponse);
    },
    getExitIntent: () => get(STOREFRONT_ROUTES.exitIntent.path, exitIntentConfig),

    // ---- I18n / locale-velger (Task #828) ----
    getI18nStrings: (locale?: string) => {
      const qs = locale ? `?locale=${encodeURIComponent(locale)}` : "";
      return get(`${STOREFRONT_ROUTES.i18nStrings.path}${qs}`, i18nStringsResponse);
    },
    getLocales: () => get(STOREFRONT_ROUTES.localesList.path, localesResponse),
    getSegmentHero: (segmentHint?: string) => {
      const qs = segmentHint ? `?segment=${encodeURIComponent(segmentHint)}` : "";
      return get(`${STOREFRONT_ROUTES.segmentHero.path}${qs}`, segmentHeroResponse);
    },
    submitExitIntentLead: (body: ExitIntentLeadRequest) =>
      post(
        STOREFRONT_ROUTES.exitIntentLead.path,
        body,
        exitIntentLeadRequest,
        exitIntentLeadResponse,
      ),

    // ---- Checkout / ordre ----
    createCheckoutDraft: (body: CheckoutDraftRequest, idempotencyKey?: string) =>
      post(
        STOREFRONT_ROUTES.checkoutDraft.path,
        body,
        checkoutDraftRequest,
        checkoutDraftResponse,
        idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      ),
    submitCheckout: (body: CheckoutSubmitRequest, idempotencyKey?: string) =>
      post(
        STOREFRONT_ROUTES.checkoutSubmit.path,
        body,
        checkoutSubmitRequest,
        checkoutSubmitResponse,
        idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      ),
    // Task #766 — Express-kasse (Vipps redirect). Server oppretter en
    // placeholder-ordre med stub-kunde og returnerer Vipps eCom v2
    // redirect-URL. Klienten gjør så `window.location.href = redirectUrl`.
    // Apple Pay går ikke via dette endepunktet — det åpner Web
    // PaymentRequest-arket lokalt og kaller `submitCheckout` med
    // wallet-data etter at brukeren autoriserer.
    startExpressCheckout: (body: ExpressCheckoutStartRequest, idempotencyKey?: string) =>
      post(
        STOREFRONT_ROUTES.checkoutExpressStart.path,
        body,
        expressCheckoutStartRequest,
        expressCheckoutStartResponse,
        idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      ),
    getOrderConfirmation: (orderId: string) =>
      get(
        STOREFRONT_ROUTES.orderConfirmation.path.replace(":orderId", encodeURIComponent(orderId)),
        orderConfirmationResponse,
      ),
    // Task #767 — same-order-add. Klienten POST-er med en productId
    // fra `recommendations`-listen som kom i ordrebekreftelsen, og
    // får tilbake en oppdatert OrderConfirmationResponse med ny
    // total, ny linje og friske anbefalinger.
    addOrderLine: (orderId: string, body: OrderAddLineRequest) =>
      post(
        STOREFRONT_ROUTES.orderAddLine.path.replace(":orderId", encodeURIComponent(orderId)),
        body,
        orderAddLineRequest,
        orderConfirmationResponse,
      ),

    // ---- Anmeldelser ----
    listReviews: () => get(STOREFRONT_ROUTES.reviewList.path, reviewListResponse),
    submitReview: (body: ReviewSubmitRequest) =>
      post(STOREFRONT_ROUTES.reviewSubmit.path, body, reviewSubmitRequest, z.unknown()),

    // Task #2191 — Video-anmeldelser. To-stegs flyt:
    //   1) `requestVideoReviewUploadUrl()` returnerer en signert PUT-URL +
    //      objectPath. Klienten laster videofila direkte til objekt-storage.
    //   2) `submitVideoReview()` POSTer kontaktdata + objectPath. Server
    //      genererer thumbnail og varighet via ffmpeg/Sharp, resolverer
    //      public-URL via STOREFRONT_PUBLIC_URL, og persisterer raden
    //      som status="pending". Klienten lager IKKE thumbnail.
    requestVideoReviewUploadUrl: (input: { name: string; size: number; contentType: string }) =>
      post(
        STOREFRONT_ROUTES.reviewVideoUploadUrl.path,
        input,
        z.object({
          name: z.string(),
          size: z.number(),
          contentType: z.string(),
        }),
        z.object({
          uploadUrl: z.string(),
          objectPath: z.string(),
        }),
      ),
    submitVideoReview: (body: VideoReviewSubmitRequest) =>
      post(
        STOREFRONT_ROUTES.reviewVideoSubmit.path,
        body,
        videoReviewSubmitRequest,
        videoReviewSubmitResponse,
      ),

    // Task #2204 — Hent godkjente video-anmeldelser for visning på
    // produktsiden. Klienten kan bruke `limit` for å begrense antall
    // (default 12). Server gater på `reviews`-featuren — så et
    // feature_disabled-svar betyr "skjul hele seksjonen".
    listVideoReviews: (limit?: number) =>
      get(
        limit
          ? `${STOREFRONT_ROUTES.reviewVideoList.path}?limit=${encodeURIComponent(String(limit))}`
          : STOREFRONT_ROUTES.reviewVideoList.path,
        videoReviewListResponse,
      ),

    // ---- Samtykker ----
    submitConsent: (body: ConsentRequest) =>
      post(STOREFRONT_ROUTES.consentSubmit.path, body, consentRequest, z.unknown()),

    /** Task #862 — Rapportér besøkerens cookie-valg til back-end slik at
     *  admin har audit-spor på samtykker. Dette er en tynn wrapper rundt
     *  `submitConsent` med `kind: "cookies"` — `granted` reflekterer om
     *  brukeren godtok minst én ikke-nødvendig kategori. Detaljert
     *  per-kategori-state lagres lokalt av storefront-template (se
     *  `cookie-consent.ts`); back-end loggen er én rad per valg. */
    recordCookieConsent: (input: {
      accepted: boolean;
      categories?: Record<string, boolean>;
      customerId?: string | null;
      orderId?: string | null;
      /** Task #2887 — admin-bumpet banner-versjon kunden så. Lar
       *  back-end logge nøyaktig hvilket oppsett samtykket gjelder. */
      bannerVersion?: number | null;
    }) =>
      post(
        STOREFRONT_ROUTES.consentSubmit.path,
        {
          kind: "cookies" as const,
          granted: input.accepted,
          customerId: input.customerId ?? null,
          orderId: input.orderId ?? null,
          bannerVersion: input.bannerVersion ?? null,
          categories: input.categories,
        },
        consentRequest,
        z.unknown(),
      ),

    // ---- Tracking ----
    trackEvent: (body: TrackingEventRequest) =>
      post(STOREFRONT_ROUTES.trackingEvent.path, body, trackingEventRequest, z.unknown()),

    // ---- Søk (Task #2011 / #2012) ----
    /** Server-side full-text-søk. Returnerer rangerte produkt-treff +
     *  metadata (totalCount, tookMs, hadTypoCorrection). Ingen feature-
     *  gate — søk er en grunnleggende del av enhver storefront. */
    search: (q: string, opts?: { limit?: number; offset?: number; category?: string }) => {
      const params = new URLSearchParams({ q });
      if (opts?.limit != null) params.set("limit", String(opts.limit));
      if (opts?.offset != null) params.set("offset", String(opts.offset));
      if (opts?.category) params.set("category", opts.category);
      return get(`${STOREFRONT_ROUTES.search.path}?${params.toString()}`, searchResponse);
    },
    /** Task #2057 — Trending nå-widget. Topp N søkespørringer siste 24t
     *  (server-cachet 5 min, bot-events filtrert). */
    fetchTrending: (opts?: { limit?: number }) => {
      const params = new URLSearchParams();
      if (opts?.limit != null) params.set("limit", String(opts.limit));
      const qs = params.toString();
      return get(
        `${STOREFRONT_ROUTES.searchTrending.path}${qs ? `?${qs}` : ""}`,
        trendingSearchResponse,
      );
    },
    /** Autocomplete-forslag for et prefiks (≥ 2 tegn). Returnerer
     *  maks 5 (produkt + populære spørringer). */
    searchSuggest: (q: string, opts?: { limit?: number }) => {
      const params = new URLSearchParams({ q });
      if (opts?.limit != null) params.set("limit", String(opts.limit));
      return get(
        `${STOREFRONT_ROUTES.searchSuggest.path}?${params.toString()}`,
        searchSuggestResponse,
      );
    },

    /** Task #2006 (RR-4) — Hent retur-status via signert HMAC-token. */
    getReturnStatus: (token: string) =>
      get(
        STOREFRONT_ROUTES.returnStatus.path.replace(":token", encodeURIComponent(token)),
        returnStatusResponse,
      ),

    // ---- Selvbetjent retur (Task #2003 RR-1 + Task #2060) ----
    /** Slå opp ordre for selvbetjent retur. Returnerer enten én konkret
     *  ordre med linjer (matchType="single") eller en liste maskerte
     *  kandidater når flere matcher (matchType="multi"). */
    lookupReturnOrder: (body: ReturnLookupRequest) =>
      post(
        STOREFRONT_ROUTES.returnsLookup.path,
        body,
        returnLookupRequest,
        returnLookupResponse,
      ),
    /** Send inn returforespørsel. Hvis `requestType === "bytt"` og
     *  `exchangeRequestedVariantId` er satt, oppretter server et
     *  draft_order (sales_offers) som vises i admin-salgs-listen. */
    submitReturn: (body: ReturnSubmitRequest) =>
      post(
        STOREFRONT_ROUTES.returnsSubmit.path,
        body,
        returnSubmitRequest,
        returnSubmitResponse,
      ),
    /** Be om signert PUT-URL for opplasting av kunde-foto (defekt-bevis).
     *  Klienten gjør PUT direkte mot `uploadUrl` og sender `objectPath`
     *  med i `submitReturn` som `customerPhotoPath`. */
    requestReturnUploadUrl: (body: ReturnUploadUrlRequest) =>
      post(
        STOREFRONT_ROUTES.returnsUploadUrl.path,
        body,
        returnUploadUrlRequest,
        returnUploadUrlResponse,
      ),

    // ---- Quiz (Task #772 + #781) ----
    getQuiz: (quizSlug: string) =>
      get(
        STOREFRONT_ROUTES.quizBySlug.path.replace(":slug", encodeURIComponent(quizSlug)),
        quizPublicResponse,
      ),
    submitQuizAnswers: (body: QuizAnswerSubmitRequest) =>
      post(
        STOREFRONT_ROUTES.quizAnswers.path,
        body,
        quizAnswerSubmitRequest,
        quizAnswerSubmitResponse,
      ),
    startQuiz: (body: QuizStartRequest) =>
      post(
        STOREFRONT_ROUTES.quizStart.path,
        body,
        quizStartRequest,
        quizStartResponse,
      ),

    // ---- Verve-kode (Task #787) ----
    getMyReferralCode: (orderId?: string, token?: string) => {
      const params = new URLSearchParams();
      if (orderId) params.set("orderId", orderId);
      if (token) params.set("token", token);
      const qs = params.toString() ? `?${params.toString()}` : "";
      return get(`${STOREFRONT_ROUTES.referralMyCode.path}${qs}`, referralMyCodeResponse);
    },
    getReferralSharePayload: (code: string, name?: string | null) => {
      const qs = new URLSearchParams({ code });
      if (name) qs.set("name", name);
      return get(
        `${STOREFRONT_ROUTES.referralSharePayload.path}?${qs.toString()}`,
        referralSharePayloadResponse,
      );
    },

    // ---- Try-on / "Se på meg" (Task #785) ----
    createTryOnSession: (body: TryOnCreateRequest) =>
      post(
        STOREFRONT_ROUTES.tryOnCreate.path,
        body,
        tryOnCreateRequest,
        tryOnCreateResponse,
      ),
    getTryOnSession: (id: string) =>
      get(
        STOREFRONT_ROUTES.tryOnGet.path.replace(":id", encodeURIComponent(id)),
        tryOnSessionView,
      ),

    // ---- Live-shopping (Task #820) ----
    getLiveShow: (showSlug: string) =>
      get(
        STOREFRONT_ROUTES.liveShowBySlug.path.replace(":slug", encodeURIComponent(showSlug)),
        liveShowPublic,
      ),
    sendLiveShowEvent: (showSlug: string, body: LiveShowEventRequest) =>
      post(
        STOREFRONT_ROUTES.liveShowEvent.path.replace(":slug", encodeURIComponent(showSlug)),
        body,
        liveShowEventRequest,
        liveShowEventResponse,
      ),
    getLiveShowLive: (showSlug: string) =>
      get(
        STOREFRONT_ROUTES.liveShowLive.path.replace(":slug", encodeURIComponent(showSlug)),
        liveShowLiveResponse,
      ),

    // ---- Post-checkout-upsell (Task #2301) ----
    getUpsellQueue: (sessionId: string, body: UpsellQueueRequest = { excludeProductIds: [] }) =>
      post(
        STOREFRONT_ROUTES.upsellQueue.path.replace(":sessionId", encodeURIComponent(sessionId)),
        body,
        upsellQueueRequest,
        upsellQueueResponse,
      ),
    acceptUpsellOffer: (sessionId: string, offerId: string) =>
      post(
        STOREFRONT_ROUTES.upsellAccept.path
          .replace(":sessionId", encodeURIComponent(sessionId))
          .replace(":offerId", encodeURIComponent(offerId)),
        {},
        z.object({}).passthrough(),
        upsellAcceptResponse,
      ),
    declineUpsellOffer: (sessionId: string, offerId: string) =>
      post(
        STOREFRONT_ROUTES.upsellDecline.path
          .replace(":sessionId", encodeURIComponent(sessionId))
          .replace(":offerId", encodeURIComponent(offerId)),
        {},
        z.object({}).passthrough(),
        z.object({ offerId: z.string(), status: z.string() }),
      ),
    closeUpsellWindow: (sessionId: string) =>
      post(
        STOREFRONT_ROUTES.upsellClose.path.replace(":sessionId", encodeURIComponent(sessionId)),
        {},
        z.object({}).passthrough(),
        z.object({ ok: z.boolean() }),
      ),

    // ---- Landings-side (Task #623) ----
    //
    // Multi-blokk landings-side bygd fra `subscription_campaigns` +
    // `campaign_landing_blocks`. Backend faller tilbake på en auto-
    // generert hero-blokk når det ikke finnes lagrede blokker.
    // Task #1251 — `previewToken` lar admin dele en signert utkast-
    // lenke som rendrer ulagrede blokker i samme storefront-renderer.
    getLandingPage: (slug: string, opts?: { previewToken?: string }) => {
      const path = STOREFRONT_ROUTES.landingPage.path.replace(":slug", encodeURIComponent(slug));
      const qs = opts?.previewToken
        ? `?preview=${encodeURIComponent(opts.previewToken)}`
        : "";
      return get(`${path}${qs}`, landingPage);
    },
  };
}
