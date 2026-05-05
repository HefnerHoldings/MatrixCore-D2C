// Task #741 — Shopify-importer.
//
// Bruker Admin REST API (2024-10 default). Auth via X-Shopify-Access-Token.
// Pagination skjer via Link-headeren (rel="next") som vi parser selv.
// SSRF: vi normaliserer shop-domenet til `<shop>.myshopify.com` og verifiserer
// at host-en resolver til en offentlig IP.

import { assertSafeImportUrl, assertResolvedHostIsPublic, normalizeShopifyShop } from "./url-guard";
import type { ShopifyImportCredentials } from "./types";

const TIMEOUT_MS = 15_000;
const DEFAULT_API = "2024-10";

export interface ShopifyConnectionInfo {
  ok: boolean;
  storeName?: string;
  message?: string;
}

function shopifyHeaders(c: ShopifyImportCredentials): Record<string, string> {
  return {
    "X-Shopify-Access-Token": c.accessToken,
    Accept: "application/json",
  };
}

function shopifyBase(c: ShopifyImportCredentials): string {
  const ver = c.apiVersion || DEFAULT_API;
  return `https://${c.shopDomain}/admin/api/${ver}`;
}

async function shopifyFetch(
  url: string,
  c: ShopifyImportCredentials,
  init?: RequestInit & { timeoutMs?: number },
): Promise<{ res: Response; body: unknown; nextUrl: string | null }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { ...shopifyHeaders(c), ...(init?.headers ?? {}) },
      signal: ctrl.signal,
      redirect: "manual",
    });
    let body: unknown = null;
    try { body = await res.json(); } catch { /* tom body */ }
    // Link-header pagination: <…>; rel="next"
    const link = res.headers.get("link") || res.headers.get("Link");
    const nextUrl = link ? extractNextLink(link) : null;
    return { res, body, nextUrl };
  } finally {
    clearTimeout(t);
  }
}

function extractNextLink(linkHeader: string): string | null {
  const parts = linkHeader.split(",").map((s) => s.trim());
  for (const p of parts) {
    const m = p.match(/^<([^>]+)>;\s*rel="next"$/);
    if (m) return m[1];
  }
  return null;
}

export async function validateShopifyConnection(
  raw: ShopifyImportCredentials,
): Promise<ShopifyConnectionInfo> {
  let normalized: ShopifyImportCredentials;
  try {
    const shop = normalizeShopifyShop(raw.shopDomain);
    const parsed = assertSafeImportUrl(`https://${shop}/`);
    await assertResolvedHostIsPublic(parsed.hostname);
    normalized = { ...raw, shopDomain: shop };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Ugyldig shop" };
  }
  if (!raw.accessToken || raw.accessToken.length < 10) {
    return { ok: false, message: "Mangler eller for kort access_token." };
  }
  try {
    const { res, body } = await shopifyFetch(`${shopifyBase(normalized)}/shop.json`, normalized);
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, message: "Shopify gav omdirigering — sjekk shop-domene" };
    }
    if (!res.ok) {
      const msg = (body as { errors?: string } | null)?.errors ?? `HTTP ${res.status}`;
      return { ok: false, message: typeof msg === "string" ? msg : `HTTP ${res.status}` };
    }
    const b = body as { shop?: { name?: string } } | null;
    return { ok: true, storeName: b?.shop?.name };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchShopifyStoreCurrency(c: ShopifyImportCredentials): Promise<string | null> {
  const normalized: ShopifyImportCredentials = { ...c, shopDomain: normalizeShopifyShop(c.shopDomain) };
  try {
    const { res, body } = await shopifyFetch(`${shopifyBase(normalized)}/shop.json`, normalized);
    if (!res.ok) return null;
    const code = (body as { shop?: { currency?: string } } | null)?.shop?.currency;
    return typeof code === "string" && code.length > 0 ? code.toUpperCase() : null;
  } catch {
    return null;
  }
}

async function countResource(
  c: ShopifyImportCredentials,
  resource: "products" | "customers" | "orders",
): Promise<number> {
  const url = `${shopifyBase(c)}/${resource}/count.json${
    resource === "orders" ? "?status=any" : ""
  }`;
  const { res, body } = await shopifyFetch(url, c);
  if (!res.ok) return 0;
  const b = body as { count?: number } | null;
  return typeof b?.count === "number" ? b.count : 0;
}

async function countCollections(c: ShopifyImportCredentials): Promise<number> {
  // `custom_collections/count.json` + `smart_collections/count.json` brukes
  // som "kategori"-ekvivalent. Vi summerer begge.
  const [a, b] = await Promise.all([
    shopifyFetch(`${shopifyBase(c)}/custom_collections/count.json`, c).catch(() => ({ body: null })),
    shopifyFetch(`${shopifyBase(c)}/smart_collections/count.json`, c).catch(() => ({ body: null })),
  ]);
  const ca = (a.body as { count?: number } | null)?.count ?? 0;
  const cb = (b.body as { count?: number } | null)?.count ?? 0;
  return ca + cb;
}

export async function previewShopifyStore(c: ShopifyImportCredentials): Promise<{
  products: number;
  customers: number;
  orders: number;
  categories: number;
}> {
  const normalized: ShopifyImportCredentials = {
    ...c,
    shopDomain: normalizeShopifyShop(c.shopDomain),
  };
  const [products, customers, orders, categories] = await Promise.all([
    countResource(normalized, "products").catch(() => 0),
    countResource(normalized, "customers").catch(() => 0),
    countResource(normalized, "orders").catch(() => 0),
    countCollections(normalized).catch(() => 0),
  ]);
  return { products, customers, orders, categories };
}

/**
 * Itererer alle sider av en gitt resource via Link-header pagination.
 * `resourceQuery` er f.eks. "products.json?limit=250&status=any". `key`
 * er navnet på array-feltet i payload ("products", "customers", "orders").
 */
export async function streamShopifyResource<T = Record<string, unknown>>(
  c: ShopifyImportCredentials,
  resourceQuery: string,
  key: string,
  onPage: (rows: T[], page: number) => Promise<void>,
): Promise<void> {
  const normalized: ShopifyImportCredentials = {
    ...c,
    shopDomain: normalizeShopifyShop(c.shopDomain),
  };
  let url: string | null = `${shopifyBase(normalized)}/${resourceQuery}`;
  let page = 1;
  while (url) {
    const { res, body, nextUrl } = await shopifyFetch(url, normalized);
    if (!res.ok) {
      throw new Error(`Shopify /${resourceQuery.split("?")[0]} svarte ${res.status}`);
    }
    const rows = ((body as Record<string, unknown> | null)?.[key] ?? []) as T[];
    if (rows.length > 0) await onPage(rows, page);
    url = nextUrl;
    page += 1;
    if (page > 1000) break;
  }
}
