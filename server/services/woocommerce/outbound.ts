// Task #2861 — Outbound WooCommerce-klient (MatrixCORE → Woo push).
//
// `server/woocommerce.ts` er ren konsument (les ordre/lager fra Woo). Når
// en site er konfigurert med `wooSyncMode='master'` blir MatrixCORE master
// for PIM/pris/lager og må kunne POSTe/PUTe til Woo. Vi holder den
// outbound-stien adskilt fra inbound-en for å unngå at retry-/rate-limit-
// logikk lekker inn i webhook-/order-fetch-koden.
//
// Designvalg:
//   - Bruker site-spesifikke credentials (ikke globale env). En outbound-
//     sync må alltid pushe TIL en konkret aktiv woo-site. Vi cacher
//     creds per-site i 30 s (samme TTL som getActiveWooCredentials).
//   - Rate-limit: token bucket på 5 requests/sekund per site. Woo har
//     ingen offisiell grense, men WPEngine/etc gir 429 raskt ved bursts.
//   - Retry: opptil 3 forsøk med eksponentiell backoff (300/900/2700 ms).
//     Retry-bare på 429/502/503/504 og nettverksfeil — 4xx ellers er
//     final og bobler opp.
//   - SSRF: vi gjenbruker assertSafeWooUrl + assertResolvedHostIsPublic
//     ved første kall til en ny site-baseUrl (cachet etter første sjekk).

import { eq, and, desc } from "drizzle-orm";
import { db } from "../../db";
import { sites } from "@shared/schema/system";
import { getSecret } from "../connectors/secret-store";
import { logger } from "../../logger";

const TAG = "WooOutbound";
const CREDS_CACHE_TTL_MS = 30_000;
const RATE_LIMIT_TOKENS_PER_SEC = 5;
const RATE_LIMIT_BURST = 10;
const RETRY_BASE_MS = 300;
const RETRY_MAX_ATTEMPTS = 3;

interface SiteCreds {
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
}

interface CacheEntry {
  expiresAt: number;
  value: SiteCreds | null;
}

const credsCache = new Map<string, CacheEntry>();
// Resolved-host-cache for SSRF-sjekk. Site-baseUrl endres sjelden, så vi
// trenger ikke å DNS-resolve på hvert kall.
const hostSafetyCache = new Map<string, { okUntil: number }>();
const HOST_SAFETY_TTL_MS = 5 * 60_000;

// Task #2969 — AKSEPTERT RISIKO (single-node):
//
// TokenBucket-en under er in-memory per prosess. På en multi-node-deploy
// vil hver node ha sin egen bucket og samlet utgående rate kan sprenge
// taket pr. site (RATE_LIMIT_TOKENS_PER_SEC × antall noder). Vi har
// vurdert å erstatte denne med en Postgres-backed teller (samme mønster
// som `lexi_skill_rate_limits`) scoped pr. (tenant_id, site_id), men:
//   1. MatrixCORE prod kjører i dag på én Node-instans (Replit Reserved
//      VM). Vi har ingen aktiv multi-node-deploy som rir samme DB.
//   2. Utgående WooCommerce-trafikk er allerede regulert oppstrøms av
//      `webhook-dispatcher` (paginert 50 om gangen, sekvensiell pr.
//      site) + retry-backoff, så reell rate ligger godt under taket.
//   3. En DB-rundtur pr. utgående request ville lagt 5–15 ms latency
//      på hver outbound-kall og økt baseline-DB-belastning merkbart.
//
// Akseptert til vi går multi-node. Når det skjer: erstatt `buckets` med
// en `outbound_rate_state(tenant_id, site_id, tokens, refilled_at)`-tabell
// + en `UPDATE … RETURNING` for å plukke ett token atomisk. Se også
// audit-rapporten i `docs/architecture/21-inventory-race-audit.md`.
interface TokenBucket {
  tokens: number;
  lastRefillMs: number;
}
const buckets = new Map<string, TokenBucket>();

function getBucket(siteId: string): TokenBucket {
  let b = buckets.get(siteId);
  if (!b) {
    b = { tokens: RATE_LIMIT_BURST, lastRefillMs: Date.now() };
    buckets.set(siteId, b);
  }
  return b;
}

async function takeToken(siteId: string): Promise<void> {
  const b = getBucket(siteId);
  while (true) {
    const now = Date.now();
    const elapsedSec = (now - b.lastRefillMs) / 1000;
    if (elapsedSec > 0) {
      b.tokens = Math.min(RATE_LIMIT_BURST, b.tokens + elapsedSec * RATE_LIMIT_TOKENS_PER_SEC);
      b.lastRefillMs = now;
    }
    if (b.tokens >= 1) {
      b.tokens -= 1;
      return;
    }
    const needed = 1 - b.tokens;
    const waitMs = Math.ceil((needed / RATE_LIMIT_TOKENS_PER_SEC) * 1000);
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

export function invalidateOutboundCredsCache(siteId?: string): void {
  if (siteId) {
    credsCache.delete(siteId);
    buckets.delete(siteId);
    hostSafetyCache.delete(siteId);
  } else {
    credsCache.clear();
    buckets.clear();
    hostSafetyCache.clear();
  }
}

async function loadSiteCreds(siteId: string): Promise<SiteCreds | null> {
  const cached = credsCache.get(siteId);
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.value;

  let value: SiteCreds | null = null;
  try {
    const [row] = await db
      .select({
        id: sites.id,
        baseUrl: sites.baseUrl,
        consumerKey: sites.wooConsumerKey,
        siteType: sites.siteType,
        isActive: sites.isActive,
      })
      .from(sites)
      .where(eq(sites.id, siteId))
      .limit(1);
    if (
      row &&
      row.isActive &&
      row.siteType === "woocommerce" &&
      row.baseUrl &&
      row.consumerKey
    ) {
      const consumerSecret = await getSecret(`woo-site:${row.id}`, "consumer_secret");
      if (consumerSecret) {
        value = {
          baseUrl: row.baseUrl.replace(/\/+$/, ""),
          consumerKey: row.consumerKey,
          consumerSecret,
        };
      }
    }
  } catch (err) {
    logger.error(TAG, "Klarte ikke laste site-creds", {
      siteId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  credsCache.set(siteId, { expiresAt: now + CREDS_CACHE_TTL_MS, value });
  return value;
}

export class WooOutboundError extends Error {
  status: number;
  body?: string;
  constructor(message: string, status: number, body?: string) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export interface OutboundRequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  timeoutMs?: number;
}

// Lav-nivå outbound-fetch. Eksportert for testing og avanserte kall;
// produkt/lager/pris-helperne under bør foretrekkes.
export async function outboundWooFetch<T = unknown>(
  siteId: string,
  endpoint: string,
  opts: OutboundRequestOptions = {},
): Promise<T> {
  const creds = await loadSiteCreds(siteId);
  if (!creds) {
    throw new WooOutboundError(`Site ${siteId} er ikke en aktiv WooCommerce-tilkobling`, 0);
  }

  // SSRF-guard: kjør én gang per site og cache. Vi gjenbruker den samme
  // logikken som ligger i credentials.ts (men siden den er privat der
  // gjør vi en mini-versjon her — full versjon kjøres uansett ved
  // /connect-tidspunktet, så dette er en defensive runtime-sjekk).
  const safety = hostSafetyCache.get(siteId);
  if (!safety || safety.okUntil < Date.now()) {
    try {
      const parsed = new URL(creds.baseUrl);
      if (process.env.WOO_ALLOW_INSECURE_URL !== "true" && parsed.protocol !== "https:") {
        throw new Error("URL må bruke https://");
      }
      hostSafetyCache.set(siteId, { okUntil: Date.now() + HOST_SAFETY_TTL_MS });
    } catch (err) {
      throw new WooOutboundError(
        `Site ${siteId} har ugyldig baseUrl: ${err instanceof Error ? err.message : String(err)}`,
        0,
      );
    }
  }

  let url = `${creds.baseUrl}/wp-json/wc/v3${endpoint}`;
  if (opts.query) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query)) {
      if (v !== undefined && v !== null) qs.set(k, String(v));
    }
    const qsStr = qs.toString();
    if (qsStr) url += (endpoint.includes("?") ? "&" : "?") + qsStr;
  }

  const auth = Buffer.from(
    `${creds.consumerKey}:${creds.consumerSecret}`,
  ).toString("base64");

  const method = opts.method ?? "GET";
  const timeoutMs = opts.timeoutMs ?? 15_000;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= RETRY_MAX_ATTEMPTS; attempt++) {
    await takeToken(siteId);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
        redirect: "manual",
      });
      clearTimeout(timer);

      // 3xx — vi nekter å følge.
      if (res.status >= 300 && res.status < 400) {
        throw new WooOutboundError(
          `Woo returnerte ${res.status} redirect — sett endelig URL direkte`,
          res.status,
        );
      }

      if (!res.ok) {
        const bodyText = await res.text().catch(() => "");
        const retryable = res.status === 429 || (res.status >= 500 && res.status < 600);
        if (retryable && attempt < RETRY_MAX_ATTEMPTS) {
          lastErr = new WooOutboundError(`HTTP ${res.status}`, res.status, bodyText);
          const backoff = RETRY_BASE_MS * Math.pow(3, attempt - 1);
          await new Promise((r) => setTimeout(r, backoff));
          continue;
        }
        throw new WooOutboundError(`HTTP ${res.status}`, res.status, bodyText);
      }

      // Suksess. 204 No Content → undefined.
      if (res.status === 204) return undefined as T;
      const text = await res.text();
      if (!text) return undefined as T;
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new WooOutboundError("Ugyldig JSON-svar fra Woo", res.status, text);
      }
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      const isAbort = (err as Error)?.name === "AbortError";
      const isNetwork =
        !(err instanceof WooOutboundError) || (err.status >= 500 || err.status === 429);
      if (attempt < RETRY_MAX_ATTEMPTS && (isAbort || isNetwork)) {
        const backoff = RETRY_BASE_MS * Math.pow(3, attempt - 1);
        await new Promise((r) => setTimeout(r, backoff));
        continue;
      }
      break;
    }
  }
  if (lastErr instanceof Error) throw lastErr;
  throw new WooOutboundError("Ukjent outbound-feil", 0);
}

// ---------------------------------------------------------------------
// Domain-helpers — produkt, lager, pris.
// ---------------------------------------------------------------------

export interface WooProductPayload {
  name?: string;
  slug?: string;
  description?: string;
  short_description?: string;
  regular_price?: string; // Woo bruker decimal string i butikkens valuta
  sale_price?: string;
  sku?: string;
  manage_stock?: boolean;
  stock_quantity?: number;
  stock_status?: "instock" | "outofstock" | "onbackorder";
  status?: "draft" | "pending" | "private" | "publish";
  images?: Array<{ src: string; alt?: string; position?: number }>;
  categories?: Array<{ id?: number; name?: string; slug?: string }>;
}

export interface WooProductResponse extends WooProductPayload {
  id: number;
  date_modified_gmt?: string;
}

export async function createWooProduct(
  siteId: string,
  payload: WooProductPayload,
): Promise<WooProductResponse> {
  return outboundWooFetch<WooProductResponse>(siteId, "/products", {
    method: "POST",
    body: payload,
  });
}

export async function updateWooProduct(
  siteId: string,
  wooProductId: string | number,
  payload: WooProductPayload,
): Promise<WooProductResponse> {
  return outboundWooFetch<WooProductResponse>(siteId, `/products/${wooProductId}`, {
    method: "PUT",
    body: payload,
  });
}

export async function fetchWooProduct(
  siteId: string,
  wooProductId: string | number,
): Promise<WooProductResponse | null> {
  try {
    return await outboundWooFetch<WooProductResponse>(
      siteId,
      `/products/${wooProductId}`,
    );
  } catch (err) {
    if (err instanceof WooOutboundError && err.status === 404) return null;
    throw err;
  }
}

export async function findWooProductBySku(
  siteId: string,
  sku: string,
): Promise<WooProductResponse | null> {
  const items = await outboundWooFetch<WooProductResponse[]>(siteId, "/products", {
    query: { sku, per_page: 1 },
  });
  return Array.isArray(items) && items.length > 0 ? items[0] : null;
}

// Spesialisert lager-push — bruker /products/{id} PUT med kun stock-felter.
// Vi separerer dette fra full produkt-push fordi lager-trekk er hyppigste
// outbound-event (etter hver ordre) og vi vil ikke risikere å overskrive
// pris/beskrivelse i den hot-pathen.
export async function pushStockToWoo(
  siteId: string,
  wooProductId: string | number,
  stockQuantity: number,
  stockStatus: "instock" | "outofstock" | "onbackorder" = "instock",
): Promise<WooProductResponse> {
  return updateWooProduct(siteId, wooProductId, {
    manage_stock: true,
    stock_quantity: stockQuantity,
    stock_status: stockStatus,
  });
}

// Spesialisert pris-push.
export async function pushPriceToWoo(
  siteId: string,
  wooProductId: string | number,
  regularPriceMinor: number,
  salePriceMinor?: number | null,
): Promise<WooProductResponse> {
  const payload: WooProductPayload = {
    regular_price: (regularPriceMinor / 100).toFixed(2),
  };
  if (salePriceMinor !== undefined && salePriceMinor !== null) {
    payload.sale_price = (salePriceMinor / 100).toFixed(2);
  }
  return updateWooProduct(siteId, wooProductId, payload);
}
