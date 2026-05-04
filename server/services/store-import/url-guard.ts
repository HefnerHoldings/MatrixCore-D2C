// Task #741 — SSRF-guard for kilde-URL i import-wizarden.
//
// Importerer fra fremmede butikker fetcher server-side; vi MÅ hindre at en
// kompromittert eller naiv admin kan probe interne nettverk (cloud
// metadata-endepunkter, intern DB-host osv.). Denne guarden speiler
// `assertSafeWooUrl` + `assertResolvedHostIsPublic` fra
// woocommerce/credentials.ts og brukes både for Woo-base-URL og for
// Shopify-shop-domener (sistnevnte normaliseres til
// `https://<shop>.myshopify.com`).

import { promises as dns } from "node:dns";

export function assertSafeImportUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Ugyldig URL");
  }
  if (process.env.STORE_IMPORT_ALLOW_INSECURE_URL !== "true") {
    if (parsed.protocol !== "https:") {
      throw new Error("URL må bruke https://");
    }
  } else if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("URL må bruke http:// eller https://");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "" || host === "localhost") {
    throw new Error("URL kan ikke peke til localhost");
  }
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const o = v4.slice(1, 5).map((n) => Number(n));
    if (o.some((n) => n < 0 || n > 255)) throw new Error("Ugyldig IP-adresse");
    const [a, b] = o;
    if (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a === 0
    ) {
      throw new Error("URL kan ikke peke til intern IP-adresse");
    }
  }
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1).toLowerCase();
    if (v6 === "::1" || v6.startsWith("fe80:") || v6.startsWith("fc") || v6.startsWith("fd")) {
      throw new Error("URL kan ikke peke til intern IPv6-adresse");
    }
  }
  if (host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("URL kan ikke peke til interne domener");
  }
  return parsed;
}

function isPrivateIp(addr: string, family: number): boolean {
  if (family === 4) {
    const m = addr.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return true;
    const [a, b] = m.slice(1, 5).map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const lower = addr.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
  const mapped = lower.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) return isPrivateIp(mapped[1], 4);
  return false;
}

export async function assertResolvedHostIsPublic(host: string): Promise<void> {
  if (process.env.STORE_IMPORT_ALLOW_INSECURE_URL === "true") return;
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return;
  if (host.startsWith("[")) return;
  let addrs: { address: string; family: number }[] = [];
  try {
    addrs = await dns.lookup(host, { all: true });
  } catch {
    throw new Error("Klarte ikke å slå opp host");
  }
  if (addrs.length === 0) throw new Error("Host har ingen DNS-oppføring");
  for (const a of addrs) {
    if (isPrivateIp(a.address, a.family)) {
      throw new Error("URL peker til intern IP via DNS — blokkert");
    }
  }
}

/**
 * Normalisér Shopify-shop-input til `xxx.myshopify.com`. Aksepterer:
 *   - "xxx" → "xxx.myshopify.com"
 *   - "xxx.myshopify.com"
 *   - "https://xxx.myshopify.com"
 *   - "https://xxx.myshopify.com/" (med trailing slash)
 */
export function normalizeShopifyShop(input: string): string {
  let s = (input || "").trim().toLowerCase();
  s = s.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!s.includes(".")) s = `${s}.myshopify.com`;
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(s)) {
    throw new Error("Ugyldig Shopify-domene — forventet f.eks. min-butikk.myshopify.com");
  }
  return s;
}
