import type { Express, Request, Response, NextFunction } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import { sql, type SQL } from "drizzle-orm";
import type { AnyColumn } from "drizzle-orm";

export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { error: "For mange innloggingsforsøk. Prøv igjen om 15 minutter." },
  standardHeaders: true,
  legacyHeaders: false,
});

export const orderLimiter = rateLimit({
  windowMs: 120 * 1000,
  max: 1,
  message: { error: "For mange forespørsler. Prøv igjen om 2 minutter." },
  standardHeaders: true,
  legacyHeaders: false,
});

export const orderLookupLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: "For mange oppslag. Prøv igjen om litt." },
  standardHeaders: true,
  legacyHeaders: false,
});

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  message: { error: "Rate limit exceeded. Please slow down." },
  standardHeaders: true,
  legacyHeaders: false,
});

export const trackingLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: { error: "For mange forespørsler. Prøv igjen om litt." },
  standardHeaders: true,
  legacyHeaders: false,
});

export const publicLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { error: "For mange forespørsler. Prøv igjen om litt." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Task #1861 — per-admin throttle for /api/admin/orders/*. Default 60 list/min
// og 600 detail/min, keyed på `req.session.userId` slik at to admin-er ikke
// stenger hverandre ute. Faller tilbake på IP for ikke-innloggede kall (vil
// uansett bli avvist av `requireAdmin`, men holder limiteren defensiv hvis
// rekkefølgen byttes om). Ekspirer per-key telleverk via standard
// express-rate-limit memory store.
function adminRateKey(req: Request, res: Response): string {
  const sid = (req as Request & { session?: { userId?: string } }).session?.userId;
  if (sid) return `admin:${sid}`;
  // ipKeyGenerator håndterer IPv6 korrekt (kollapser /64-prefix) slik at
  // IPv6-klienter ikke kan unngå limiter ved å rotere lavere bits.
  return `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;
}

// Task #1861 — terskler hentes nå fra `system_settings.admin_orders_limits`
// (med 30s-cache) i stedet for å være hardkodet, slik at drift kan justere
// uten ny deploy. `windowMs` settes til default ved konstruksjon (express-
// rate-limit krever statisk vindu); `max` evalueres pr. request via
// snapshotet i `getAdminOrdersLimitsSync()`. Operatører som vil endre
// windowMs må deploye, men det er en bevisst trade-off — skifte av
// vindu-størrelse på et levende system gir misvisende telleverk uansett.
import {
  DEFAULT_ADMIN_ORDERS_LIMITS,
  getAdminOrdersLimitsSync,
} from "../services/admin-orders-limits";

export const adminOrdersListLimiter = rateLimit({
  windowMs: DEFAULT_ADMIN_ORDERS_LIMITS.listWindowMs,
  max: () => getAdminOrdersLimitsSync().listMax,
  keyGenerator: adminRateKey,
  message: { error_code: "ORDER.RATE_LIMIT_LIST" },
  standardHeaders: true,
  legacyHeaders: false,
});

export const adminOrdersDetailLimiter = rateLimit({
  windowMs: DEFAULT_ADMIN_ORDERS_LIMITS.detailWindowMs,
  max: () => getAdminOrdersLimitsSync().detailMax,
  keyGenerator: adminRateKey,
  message: { error_code: "ORDER.RATE_LIMIT_DETAIL" },
  standardHeaders: true,
  legacyHeaders: false,
});

// Task #1861 — eksport-cooldown: standard 5 streamede CSV-eksporter per
// admin per 15 min (justerbart via system_settings). Kombinert med
// stream-handler-en sin "1 samtidig"-guard hindrer dette at en frustrert
// klikkende admin slår ut DB-en med parallelle fulltabell-scans.
export const adminOrdersExportLimiter = rateLimit({
  windowMs: DEFAULT_ADMIN_ORDERS_LIMITS.exportWindowMs,
  max: () => getAdminOrdersLimitsSync().exportMax,
  keyGenerator: adminRateKey,
  message: { error_code: "ORDER.EXPORT_COOLDOWN" },
  standardHeaders: true,
  legacyHeaders: false,
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidId(id: string): boolean {
  return UUID_REGEX.test(id) || /^[a-zA-Z0-9_-]{1,100}$/.test(id);
}

export function clampInt(value: string | undefined, defaultVal: number, min: number, max: number): number {
  const parsed = parseInt(value || String(defaultVal));
  if (isNaN(parsed)) return defaultVal;
  return Math.max(min, Math.min(max, parsed));
}

// Task #361 — admin-trafikk filtreres ut av rapporter som standard slik
// at intern browsing ikke blåser opp KPI-er. Frontend kan sende
// ?includeAdmin=true for å vise alt (toggle "Inkluder admin-trafikk").
export function parseIncludeAdmin(query: { includeAdmin?: unknown }): boolean {
  const raw = query?.includeAdmin;
  if (raw === undefined || raw === null) return false;
  const s = String(raw).toLowerCase().trim();
  return s === "true" || s === "1" || s === "yes" || s === "on";
}

// Returnerer en WHERE-fragment som ekskluderer rader knyttet til admin-
// sesjoner. `sessionIdColumn` er tabellens session_id-kolonne (kan være
// nullable). Rader uten session_id (legacy/orfaner) beholdes — vi
// ekskluderer kun det vi vet er admin-trafikk.
export function excludeAdminBySessionId(sessionIdColumn: AnyColumn): SQL {
  return sql`(${sessionIdColumn} IS NULL OR ${sessionIdColumn} NOT IN (SELECT id FROM sessions WHERE is_admin = true))`;
}

// Returnerer en WHERE-fragment som ekskluderer admin-rader direkte fra
// sessions-tabellen. Bruk denne når du allerede selecter FROM sessions.
export function excludeAdminSessions(sessionsTableAlias: string = "sessions"): SQL {
  return sql.raw(`${sessionsTableAlias}.is_admin = false`);
}

export function parseDateRange(query: { from?: string; to?: string; days?: string }, defaultDays = 30): { startDate: Date; endDate: Date; prevStartDate: Date; prevEndDate: Date } {
  let startDate: Date;
  let endDate: Date;

  if (query.from && query.to) {
    startDate = new Date(query.from);
    endDate = new Date(query.to);
    endDate.setHours(23, 59, 59, 999);
  } else {
    const days = clampInt(query.days as string | undefined, defaultDays, 1, 365);
    endDate = new Date();
    startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
  }

  const periodMs = endDate.getTime() - startDate.getTime();
  const prevEndDate = new Date(startDate.getTime() - 1);
  const prevStartDate = new Date(prevEndDate.getTime() - periodMs);

  return { startDate, endDate, prevStartDate, prevEndDate };
}

export const orderDataSchema = z.object({
  firstName: z.string().min(1, "Fornavn er påkrevd"),
  lastName: z.string().min(1, "Etternavn er påkrevd"),
  address: z.string().min(1, "Adresse er påkrevd"),
  zipCode: z.string().regex(/^\d{4}$/, "Postnummer må være 4 siffer"),
  city: z.string().min(1, "Poststed er påkrevd"),
  email: z.string().email("Ugyldig e-postadresse"),
  phone: z.string().regex(/^\d{8}$/, "Telefonnummer må være 8 siffer"),
  // Optional: when set, the order also opens an internal subscription against
  // the matching plan (engine='internal'). Falls back to one-shot order if
  // the slug doesn't match an active plan.
  planSlug: z.string().min(1).max(120).optional(),
  // Task #194: subscription-campaign attribution. The frontend forwards the
  // slug it resolved on render (or the user's landing path) so the server
  // can match the same campaign and tag the order/subscription with it.
  // Both fields are nullable because the public landing forms always send
  // the keys (with `null` when no campaign matched) — accepting `null`
  // keeps non-campaign checkouts from failing validation.
  subscriptionCampaignSlug: z.string().min(1).max(120).nullish(),
  subscriptionCampaignLandingPage: z.string().min(1).max(255).nullish(),
  redeemPoints: z.number().int().min(0).max(1_000_000).optional(),
  discountCode: z.string().min(1).max(50).nullish(),
  giftCardCode: z.string().min(1).max(64).nullish(),
  appliedAmountOre: z.number().int().min(0).max(1_000_000_000).nullish(),
  // Task #829 — valutaen kunden så i kassen (NOK/SEK/DKK/EUR/USD …).
  // Lagres som `orders.display_currency` slik at kvittering/admin kan
  // vise originalvalutaen selv om bokført `orders.currency` blir NOK.
  displayCurrency: z.string().length(3).nullish(),
  // Task #881 — locale kunden så i kassen (nb-NO/en-GB/…). Lagres som
  // `orders.display_locale` så ordre-bekreftelses-e-posten kan
  // formattere display-valutaen etter samme språk.
  displayLocale: z.string().min(2).max(10).nullish(),
  // Task #836 — kundens valgte BNPL-metode (Klarna pay_now/pay_later/
  // pay_over_time eller Vipps Senere). Forwardes hit fra storefront-v1
  // submit slik at den kan audit-loggees og senere brukes når PSP-
  // sesjonen opprettes (`payments.metadata.bnplMethod` driver
  // `kpi-bnpl-puls`-aggregatet i admin-dashboardet).
  bnplMethod: z.enum(["klarna_pay_now", "klarna_pay_later", "klarna_pay_over_time", "vipps_senere"]).nullish(),
  // Task #1977 — Bundle B-4: storefront-v1 /checkout/submit forwarder
  // de faktiske cart-linjene hit slik at vi kan persistere komponent-
  // rader pr. bundle (parent_bundle_id, bundle_instance_id,
  // bundle_component_id, variant_sku) på `order_items`. Tom/utelatt
  // ⇒ legacy single-line-fallback (Ditt Produkt default).
  // `unitPriceMinor` er ØRE og konverteres til kroner for `unitPrice`-
  // kolonnen. Felt er additive — eldre klienter forblir uberørte.
  lines: z.array(z.object({
    productId: z.string().min(1),
    sku: z.string().nullable().optional(),
    qty: z.number().int().positive(),
    unitPriceMinor: z.number().int().nonnegative().nullable().optional(),
    bundleId: z.string().nullable().optional(),
    bundleSku: z.string().nullable().optional(),
    bundleInstanceId: z.string().nullable().optional(),
    bundleComponentId: z.string().nullable().optional(),
    variantSku: z.string().nullable().optional(),
  })).optional(),
});

export const abandonedCartSchema = z.object({
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  email: z.string().email().max(255).optional(),
  phone: z.string().regex(/^\d{8}$/).optional(),
  address: z.string().max(255).optional(),
  zipCode: z.string().regex(/^\d{4}$/).optional(),
  city: z.string().max(100).optional(),
  visitorId: z.string().max(255).optional(),
  sessionId: z.string().max(255).optional(),
}).refine(data => data.email || data.phone, { message: "E-post eller telefon kreves" });

export const pageviewSchema = z.object({
  url: z.string().max(2000),
  title: z.string().max(500).optional(),
  referrer: z.string().max(2000).optional().nullable(),
  visitorId: z.string().max(200),
  sessionId: z.string().max(200).optional().nullable(),
  eventId: z.string().max(200).optional(),
  utmSource: z.string().max(200).optional().nullable(),
  utmMedium: z.string().max(200).optional().nullable(),
  utmCampaign: z.string().max(500).optional().nullable(),
  utmContent: z.string().max(500).optional().nullable(),
  utmTerm: z.string().max(500).optional().nullable(),
  utmId: z.string().max(500).optional().nullable(),
  gclid: z.string().max(200).optional().nullable(),
  fbclid: z.string().max(200).optional().nullable(),
  device: z.string().max(50).optional().nullable(),
  browser: z.string().max(50).optional().nullable(),
  language: z.string().max(50).optional().nullable(),
  languages: z.string().max(500).optional().nullable(),
  timezone: z.string().max(100).optional().nullable(),
  os: z.string().max(50).optional().nullable(),
  platform: z.string().max(100).optional().nullable(),
  screenWidth: z.number().int().optional().nullable(),
  screenHeight: z.number().int().optional().nullable(),
  screenColorDepth: z.number().int().optional().nullable(),
  viewportWidth: z.number().int().optional().nullable(),
  viewportHeight: z.number().int().optional().nullable(),
  devicePixelRatio: z.number().optional().nullable(),
  connectionType: z.string().max(50).optional().nullable(),
  connectionDownlink: z.number().optional().nullable(),
  connectionRtt: z.number().int().optional().nullable(),
  cpuCores: z.number().int().optional().nullable(),
  deviceMemory: z.number().optional().nullable(),
  touchSupport: z.boolean().optional().nullable(),
  maxTouchPoints: z.number().int().optional().nullable(),
  cookiesEnabled: z.boolean().optional().nullable(),
  doNotTrack: z.boolean().optional().nullable(),
  gpuVendor: z.string().max(200).optional().nullable(),
  gpuRenderer: z.string().max(200).optional().nullable(),
  adBlocker: z.boolean().optional().nullable(),
  visitCount: z.number().int().optional().nullable(),
  pluginCount: z.number().int().optional().nullable(),
});

export const conversionSchema = z.object({
  sessionId: z.string().max(200).optional().nullable(),
  visitorId: z.string().max(200),
  orderId: z.string().max(200).optional().nullable(),
  value: z.number().optional().nullable(),
  type: z.string().max(100).optional(),
  utmSource: z.string().max(200).optional().nullable(),
  utmMedium: z.string().max(200).optional().nullable(),
  utmCampaign: z.string().max(500).optional().nullable(),
  landingPage: z.string().max(2000).optional().nullable(),
});

export const fbTrackSchema = z.object({
  eventName: z.enum(['PageView', 'ViewContent', 'InitiateCheckout', 'AddPaymentInfo', 'Subscribe', 'Purchase', 'Lead', 'CompleteRegistration']),
  eventId: z.string().max(200).optional(),
  url: z.string().max(2000).optional(),
  email: z.string().max(200).optional(),
  phone: z.string().max(50).optional(),
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  zipCode: z.string().max(20).optional(),
  gender: z.string().max(20).optional(),
  value: z.number().optional(),
  orderId: z.string().max(200).optional(),
  subscriptionId: z.string().max(200).optional(),
  contentName: z.string().max(500).optional(),
  fbc: z.string().max(500).optional(),
  fbp: z.string().max(500).optional(),
});

export const funnelSchema = z.object({
  step: z.string().max(100),
  visitorId: z.string().max(200),
  sessionId: z.string().max(200).optional().nullable(),
  page: z.string().max(2000).optional().nullable(),
  utmSource: z.string().max(200).optional().nullable(),
  utmMedium: z.string().max(200).optional().nullable(),
  utmCampaign: z.string().max(500).optional().nullable(),
});

export const touchpointSchema = z.object({
  visitorId: z.string().max(200),
  sessionId: z.string().max(200).optional().nullable(),
  page: z.string().max(2000),
  scrollDepthMax: z.number().min(0).max(100).optional().nullable(),
  scrollDepthAvg: z.number().min(0).max(100).optional().nullable(),
  timeOnPageMs: z.number().min(0).max(3600000).optional().nullable(),
  ctaClicks: z.array(z.string().max(200)).max(50).optional(),
  ctaClickCount: z.number().min(0).max(1000).optional(),
  formInteractions: z.number().min(0).max(1000).optional(),
  exitIntent: z.boolean().optional(),
  exitIntentCount: z.number().min(0).max(100).optional(),
  bounced: z.boolean().optional(),
  screenWidth: z.number().optional().nullable(),
  screenHeight: z.number().optional().nullable(),
  deviceType: z.string().max(50).optional().nullable(),
});

export const reviewSchema = z.object({
  name: z.string().max(200),
  email: z.string().email().max(200).optional(),
  rating: z.number().min(1).max(5),
  title: z.string().max(500).optional(),
  content: z.string().max(5000),
  location: z.string().max(200).optional(),
  ageGroup: z.string().max(50).optional(),
  skinType: z.string().max(100).optional(),
  usageDuration: z.string().max(100).optional(),
  wouldRecommend: z.boolean().optional(),
  verifiedPurchase: z.boolean().optional(),
  images: z.array(z.string().url().max(2000)).max(5).optional(),
  gyllenGlod: z.number().min(1).max(5).optional(),
  hudkvalitet: z.number().min(1).max(5).optional(),
  opplevdVerdi: z.number().min(1).max(5).optional(),
  brukervennlighet: z.number().min(1).max(5).optional(),
  villeAnbefalt: z.number().min(1).max(5).optional(),
  orderId: z.string().max(200).optional(),
  reviewToken: z.string().max(200).optional(),
  // Task #622 — produkt-slug fra storefront-anmeldelses-skjemaet. Lagres
  // på `product_reviews.product_slug` slik at storefront-aggregatoren
  // kan attribute anmeldelsen til riktig produkt uten å gå via order_items.
  productSlug: z.string().max(200).optional(),
  interviewInterest: z.boolean().optional(),
  interviewPhone: z.string().max(50).optional(),
  interviewPreferredTime: z.string().max(200).optional(),
});

export const videoReviewSchema = z.object({
  firstName: z.string().max(100),
  lastName: z.string().max(100),
  email: z.string().email().max(200),
  phone: z.string().max(50),
  birthdate: z.string().max(20).optional(),
  socialMediaLink: z.string().max(500).optional(),
  videoUrl: z.string().url().max(2000),
  videoPath: z.string().max(2000).optional(),
  thumbnailUrl: z.string().url().max(2000).optional(),
  duration: z.number().optional(),
  termsAccepted: z.boolean(),
  ageConfirmed: z.boolean(),
  interviewInterest: z.boolean().optional(),
  interviewPhone: z.string().max(50).optional(),
  interviewPreferredTime: z.string().max(200).optional(),
});

export const unsubscribeSchema = z.object({
  email: z.string().email().max(200),
});

export const helpfulVoteSchema = z.object({
  visitorId: z.string().max(200),
  isHelpful: z.boolean(),
});
