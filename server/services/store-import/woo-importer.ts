// Task #741 — WooCommerce-importer.
//
// Bruker REST API v3 (kunde-, ordre-, produkt- og kategori-endepunktene).
// Auth via Basic-header med consumer key/secret. Vi følger IKKE redirects
// (SSRF-beskyttelse) og bruker timeouts.

import { assertSafeImportUrl, assertResolvedHostIsPublic } from "./url-guard";
import type { WooImportCredentials } from "./types";

const TIMEOUT_MS = 15_000;
const PAGE_SIZE = 100;

export interface WooConnectionInfo {
  ok: boolean;
  storeName?: string;
  wcVersion?: string;
  message?: string;
}

function authHeader(c: WooImportCredentials): string {
  return "Basic " + Buffer.from(`${c.consumerKey}:${c.consumerSecret}`).toString("base64");
}

export function normalizeWooBase(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`;
}

async function wooFetch(
  c: WooImportCredentials,
  pathAndQuery: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<{ res: Response; body: unknown }> {
  const url = `${c.baseUrl}/wp-json/wc/v3${pathAndQuery}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: authHeader(c),
        Accept: "application/json",
        ...(init?.headers ?? {}),
      },
      signal: ctrl.signal,
      redirect: "manual",
    });
    let body: unknown = null;
    try { body = await res.json(); } catch { /* tom body */ }
    return { res, body };
  } finally {
    clearTimeout(t);
  }
}

export async function validateWooConnection(
  raw: WooImportCredentials,
): Promise<WooConnectionInfo> {
  let normalized: WooImportCredentials;
  try {
    const parsed = assertSafeImportUrl(raw.baseUrl);
    await assertResolvedHostIsPublic(parsed.hostname);
    normalized = { ...raw, baseUrl: normalizeWooBase(raw.baseUrl) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Ugyldig URL" };
  }
  if (!raw.consumerKey.startsWith("ck_")) {
    return { ok: false, message: "Consumer key skal starte med 'ck_'" };
  }
  if (!raw.consumerSecret.startsWith("cs_")) {
    return { ok: false, message: "Consumer secret skal starte med 'cs_'" };
  }
  try {
    const { res, body } = await wooFetch(normalized, "/system_status");
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, message: "URL gir omdirigering — bruk endelig URL direkte" };
    }
    if (!res.ok) {
      const msg = (body as { message?: string } | null)?.message ?? `HTTP ${res.status}`;
      return { ok: false, message: msg };
    }
    const b = body as { settings?: { title?: string }; environment?: { version?: string } } | null;
    return { ok: true, storeName: b?.settings?.title, wcVersion: b?.environment?.version };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchWooStoreCurrency(c: WooImportCredentials): Promise<string | null> {
  const normalized: WooImportCredentials = { ...c, baseUrl: normalizeWooBase(c.baseUrl) };
  try {
    const { res, body } = await wooFetch(normalized, "/system_status");
    if (!res.ok) return null;
    const code = (body as { settings?: { currency?: string } } | null)?.settings?.currency;
    return typeof code === "string" && code.length > 0 ? code.toUpperCase() : null;
  } catch {
    return null;
  }
}

/**
 * `wc/v3` returnerer total i `X-WP-Total`-headeren når man bruker
 * pagination. Vi sender `per_page=1&page=1` for å bare hente headeren billig.
 */
async function countResource(
  c: WooImportCredentials,
  resource: "products" | "customers" | "orders" | "products/categories",
): Promise<number> {
  const { res } = await wooFetch(c, `/${resource}?per_page=1&page=1`);
  if (!res.ok) return 0;
  const total = res.headers.get("x-wp-total");
  return total ? Number(total) || 0 : 0;
}

export async function previewWooStore(c: WooImportCredentials): Promise<{
  products: number;
  customers: number;
  orders: number;
  categories: number;
}> {
  const normalized: WooImportCredentials = { ...c, baseUrl: normalizeWooBase(c.baseUrl) };
  const [products, customers, orders, categories] = await Promise.all([
    countResource(normalized, "products").catch(() => 0),
    countResource(normalized, "customers").catch(() => 0),
    countResource(normalized, "orders").catch(() => 0),
    countResource(normalized, "products/categories").catch(() => 0),
  ]);
  return { products, customers, orders, categories };
}

/**
 * Itererer alle sider av en gitt resource og leverer rader til `consumer`.
 * `consumer` returnerer { ok, error? } pr rad slik at vi kan telle feil
 * uten å avbryte hele importen.
 */
export async function streamWooResource<T = Record<string, unknown>>(
  c: WooImportCredentials,
  resource: string,
  onPage: (rows: T[], page: number) => Promise<void>,
): Promise<void> {
  const normalized: WooImportCredentials = { ...c, baseUrl: normalizeWooBase(c.baseUrl) };
  let page = 1;
  while (true) {
    const { res, body } = await wooFetch(
      normalized,
      `/${resource}?per_page=${PAGE_SIZE}&page=${page}&orderby=id&order=asc`,
    );
    if (!res.ok) {
      throw new Error(`Woo /${resource} svarte ${res.status}`);
    }
    const rows = Array.isArray(body) ? (body as T[]) : [];
    if (rows.length === 0) break;
    await onPage(rows, page);
    if (rows.length < PAGE_SIZE) break;
    page += 1;
    if (page > 1000) break; // hard sikkerhetsventil — 100k rader pr resource
  }
}
