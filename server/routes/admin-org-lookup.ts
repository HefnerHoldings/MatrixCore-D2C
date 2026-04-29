import type { Express } from "express";
import { z } from "zod";
import dns from "node:dns/promises";
import net from "node:net";
import { requireAdmin, requireSection, requireEditPermission } from "../auth";
import { asyncHandler } from "./shared";
import { logger } from "../logger";

const FETCH_TIMEOUT_MS = 8000;
const MAX_HTML_BYTES = 1_500_000;
const MAX_REDIRECTS = 4;

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return -1;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isPrivateIPv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n < 0) return true;
  // 0.0.0.0/8, 10/8, 100.64/10 (CGNAT), 127/8, 169.254/16, 172.16/12,
  // 192.0.0/24, 192.0.2/24, 192.88.99/24, 192.168/16, 198.18/15,
  // 198.51.100/24, 203.0.113/24, 224/4 (multicast), 240/4 (reserved/broadcast).
  const ranges: Array<[number, number]> = [
    [0x00000000, 8],
    [0x0a000000, 8],
    [0x64400000, 10],
    [0x7f000000, 8],
    [0xa9fe0000, 16],
    [0xac100000, 12],
    [0xc0000000, 24],
    [0xc0000200, 24],
    [0xc0586300, 24],
    [0xc0a80000, 16],
    [0xc6120000, 15],
    [0xc6336400, 24],
    [0xcb007100, 24],
    [0xe0000000, 4],
    [0xf0000000, 4],
  ];
  for (const [base, bits] of ranges) {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if ((n & mask) === (base & mask)) return true;
  }
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase().split("%")[0];
  if (lower === "::" || lower === "::1") return true;
  // IPv4-mapped IPv6 (::ffff:a.b.c.d) — re-check the embedded IPv4.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isPrivateIPv4(mapped[1]);
  // fc00::/7 (unique local), fe80::/10 (link-local), fec0::/10 (deprecated site-local), ff00::/8 (multicast).
  if (/^f[cd][0-9a-f]{2}:/.test(lower)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(lower)) return true;
  if (/^fec[0-9a-f]:/.test(lower)) return true;
  if (/^ff[0-9a-f]{2}:/.test(lower)) return true;
  // 64:ff9b::/96 (NAT64), 100::/64 (discard).
  if (/^64:ff9b:/.test(lower)) return true;
  if (/^100:0+:0+:0+:/.test(lower)) return true;
  return false;
}

function isPrivateHost(host: string): boolean {
  const stripped = host.replace(/^\[|\]$/g, "");
  const lower = stripped.toLowerCase();
  if (!lower) return true;
  if (lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local") || lower.endsWith(".internal")) return true;
  const family = net.isIP(stripped);
  if (family === 4) return isPrivateIPv4(stripped);
  if (family === 6) return isPrivateIPv6(stripped);
  return false;
}

async function resolveAndGuard(host: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const stripped = host.replace(/^\[|\]$/g, "");
  if (isPrivateHost(stripped)) return { ok: false, reason: "Interne adresser er ikke tillatt" };
  if (net.isIP(stripped)) return { ok: true };
  try {
    const records = await dns.lookup(stripped, { all: true, verbatim: true });
    if (!records.length) return { ok: false, reason: "Klarte ikke slå opp domenet" };
    for (const rec of records) {
      if (rec.family === 4 && isPrivateIPv4(rec.address)) return { ok: false, reason: "Domenet peker på en intern adresse" };
      if (rec.family === 6 && isPrivateIPv6(rec.address)) return { ok: false, reason: "Domenet peker på en intern adresse" };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "Klarte ikke slå opp domenet" };
  }
}

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const brregSchema = z.object({
  orgNumber: z.string().trim().regex(/^\d{9}$/, "Org.nr må være 9 siffer (mellomrom fjernes)").or(
    z.string().trim().transform((s) => s.replace(/\s+/g, "")).pipe(z.string().regex(/^\d{9}$/, "Org.nr må være 9 siffer")),
  ),
});

type BrregFields = {
  companyName?: string;
  orgNumber?: string;
  contactAddress?: string;
  contactZipCode?: string;
  contactCity?: string;
  homepage?: string;
};

type BrregResult = {
  source: "brreg";
  orgNumber: string;
  fields: BrregFields;
  meta: {
    orgform?: string;
    naering?: string;
    antallAnsatte?: number | null;
    stiftet?: string | null;
    konkurs?: boolean;
    underAvvikling?: boolean;
  };
};

async function lookupBrreg(orgNumber: string): Promise<BrregResult | { error: string; status: number }> {
  const cleaned = orgNumber.replace(/\s+/g, "");
  const url = `https://data.brreg.no/enhetsregisteret/api/enheter/${cleaned}`;
  const r = await fetchWithTimeout(url, { headers: { Accept: "application/json" } });
  if (r.status === 404) return { error: "Org.nr finnes ikke i Brønnøysund", status: 404 };
  if (!r.ok) return { error: `Brønnøysund svarte ${r.status}`, status: 502 };
  const j = await r.json() as Record<string, unknown>;
  const adr = (j.forretningsadresse ?? j.postadresse) as Record<string, unknown> | undefined;
  const adrLines = Array.isArray(adr?.adresse) ? (adr!.adresse as string[]).filter(Boolean).join(", ") : undefined;
  const naering = (j.naeringskode1 as Record<string, unknown> | undefined);
  const orgform = (j.organisasjonsform as Record<string, unknown> | undefined);
  return {
    source: "brreg",
    orgNumber: cleaned,
    fields: {
      companyName: typeof j.navn === "string" ? j.navn : undefined,
      orgNumber: cleaned,
      contactAddress: adrLines,
      contactZipCode: typeof adr?.postnummer === "string" ? (adr!.postnummer as string) : undefined,
      contactCity: typeof adr?.poststed === "string" ? (adr!.poststed as string) : undefined,
      homepage: typeof j.hjemmeside === "string" && j.hjemmeside ? (j.hjemmeside as string) : undefined,
    },
    meta: {
      orgform: typeof orgform?.beskrivelse === "string" ? (orgform!.beskrivelse as string) : undefined,
      naering: typeof naering?.beskrivelse === "string" ? (naering!.beskrivelse as string) : undefined,
      antallAnsatte: typeof j.antallAnsatte === "number" ? (j.antallAnsatte as number) : null,
      stiftet: typeof j.stiftelsesdato === "string" ? (j.stiftelsesdato as string) : null,
      konkurs: j.konkurs === true,
      underAvvikling: j.underAvvikling === true,
    },
  };
}

const scanSchema = z.object({
  url: z.string().trim().min(3).transform((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`)).pipe(z.string().url("Ugyldig URL")),
});

type ScanFields = {
  siteName?: string;
  tagline?: string;
  seoDefaultTitle?: string;
  seoDefaultDescription?: string;
  logoUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  socialFacebook?: string;
  socialInstagram?: string;
  socialTiktok?: string;
  socialYoutube?: string;
};

type ScanResult = {
  source: "website";
  url: string;
  fields: ScanFields;
  meta: {
    finalUrl: string;
    title?: string;
    bytes: number;
    truncated: boolean;
  };
};

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function getMeta(html: string, key: "name" | "property", value: string): string | undefined {
  const re = new RegExp(`<meta[^>]+${key}=["']${value.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}["'][^>]*>`, "i");
  const m = re.exec(html);
  if (!m) return undefined;
  const cm = /content=["']([^"']*)["']/i.exec(m[0]);
  return cm ? decodeEntities(cm[1]).trim() : undefined;
}

function absoluteUrl(href: string, base: string): string {
  try {
    return new URL(href, base).toString();
  } catch {
    return href;
  }
}

function extractFromHtml(html: string, baseUrl: string): ScanFields {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, " ").trim() : undefined;

  const ogTitle = getMeta(html, "property", "og:title") ?? getMeta(html, "name", "twitter:title");
  const ogDesc = getMeta(html, "property", "og:description") ?? getMeta(html, "name", "description") ?? getMeta(html, "name", "twitter:description");
  const ogSiteName = getMeta(html, "property", "og:site_name");
  const ogImage = getMeta(html, "property", "og:image") ?? getMeta(html, "name", "twitter:image");

  let logoUrl: string | undefined;
  const linkRe = /<link\b[^>]*>/gi;
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(html)) !== null) {
    const tag = lm[0];
    const relMatch = /rel=["']([^"']+)["']/i.exec(tag);
    if (!relMatch) continue;
    const rel = relMatch[1].toLowerCase();
    if (rel.includes("icon") || rel.includes("apple-touch-icon")) {
      const hrefMatch = /href=["']([^"']+)["']/i.exec(tag);
      if (hrefMatch) {
        logoUrl = absoluteUrl(hrefMatch[1], baseUrl);
        if (rel.includes("apple-touch-icon")) break;
      }
    }
  }
  if (ogImage) logoUrl = ogImage;

  const emailMatch = /mailto:([^"'?\s>]+)/i.exec(html);
  const contactEmail = emailMatch ? decodeEntities(emailMatch[1]).trim() : undefined;
  const phoneMatch = /tel:([+0-9 ()\-]+)/i.exec(html);
  const contactPhone = phoneMatch ? decodeEntities(phoneMatch[1]).replace(/\s+/g, " ").trim() : undefined;

  const socials: Pick<ScanFields, "socialFacebook" | "socialInstagram" | "socialTiktok" | "socialYoutube"> = {};
  const hrefRe = /href=["']([^"']+)["']/gi;
  let hm: RegExpExecArray | null;
  while ((hm = hrefRe.exec(html)) !== null) {
    let href = hm[1];
    if (!href || href.startsWith("#")) continue;
    if (!/^https?:/i.test(href)) {
      try { href = new URL(href, baseUrl).toString(); } catch { continue; }
    }
    const lower = href.toLowerCase();
    if (!socials.socialFacebook && /(?:^|\/\/)(?:www\.)?facebook\.com\//.test(lower) && !/sharer|dialog|plugins/.test(lower)) socials.socialFacebook = href;
    else if (!socials.socialInstagram && /(?:^|\/\/)(?:www\.)?instagram\.com\//.test(lower)) socials.socialInstagram = href;
    else if (!socials.socialTiktok && /(?:^|\/\/)(?:www\.)?tiktok\.com\//.test(lower)) socials.socialTiktok = href;
    else if (!socials.socialYoutube && /(?:^|\/\/)(?:www\.)?youtube\.com\//.test(lower) && !/\/(watch|embed)/.test(lower)) socials.socialYoutube = href;
  }

  let siteName = ogSiteName;
  let tagline: string | undefined;
  if (!siteName && title) {
    const parts = title.split(/[|\-—–·:]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      siteName = parts[0];
      tagline = parts.slice(1).join(" – ");
    } else {
      siteName = title;
    }
  } else if (siteName && title) {
    const tail = title.replace(siteName, "").replace(/^[\s|\-—–·:]+/, "").trim();
    if (tail && tail.length < 160) tagline = tail;
  }

  return {
    siteName,
    tagline,
    seoDefaultTitle: title,
    seoDefaultDescription: ogDesc,
    logoUrl,
    contactEmail,
    contactPhone,
    ...socials,
  };
}

async function fetchHtmlWithSsrfGuard(initialUrl: string): Promise<{ ok: true; response: Response; finalUrl: string } | { ok: false; error: string; status: number }> {
  let current = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try { parsed = new URL(current); } catch { return { ok: false, error: "Ugyldig URL", status: 400 }; }
    if (!/^https?:$/.test(parsed.protocol)) return { ok: false, error: "Bare http/https er støttet", status: 400 };
    const guard = await resolveAndGuard(parsed.hostname);
    if (!guard.ok) return { ok: false, error: guard.reason, status: 400 };

    const r = await fetchWithTimeout(parsed.toString(), {
      headers: { "User-Agent": "matrixCORE-OrgLookup/1.0", Accept: "text/html,application/xhtml+xml" },
      redirect: "manual",
    });

    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get("location");
      if (!loc) return { ok: false, error: `Omdirigering uten Location-header (${r.status})`, status: 502 };
      try { current = new URL(loc, parsed).toString(); } catch { return { ok: false, error: "Ugyldig redirect-mål", status: 502 }; }
      try { await r.body?.cancel(); } catch {}
      continue;
    }
    if (!r.ok) return { ok: false, error: `Nettsiden svarte ${r.status}`, status: 502 };
    return { ok: true, response: r, finalUrl: parsed.toString() };
  }
  return { ok: false, error: `For mange omdirigeringer (>${MAX_REDIRECTS})`, status: 508 };
}

async function scanWebsite(url: string): Promise<ScanResult | { error: string; status: number }> {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return { error: "Ugyldig URL", status: 400 }; }
  if (!/^https?:$/.test(parsed.protocol)) return { error: "Bare http/https er støttet", status: 400 };

  const fetched = await fetchHtmlWithSsrfGuard(parsed.toString());
  if (!fetched.ok) return { error: fetched.error, status: fetched.status };
  const r = fetched.response;
  const finalUrl = fetched.finalUrl;
  const ct = r.headers.get("content-type") || "";
  if (!ct.toLowerCase().includes("text/html") && !ct.toLowerCase().includes("application/xhtml")) {
    return { error: `Forventet HTML, fikk ${ct || "ukjent"}`, status: 415 };
  }

  const reader = r.body?.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let html = "";
  let bytes = 0;
  let truncated = false;
  if (reader) {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_HTML_BYTES) {
        truncated = true;
        html += decoder.decode(value.slice(0, Math.max(0, MAX_HTML_BYTES - (bytes - value.byteLength))));
        try { await reader.cancel(); } catch {}
        break;
      }
      html += decoder.decode(value, { stream: true });
    }
    if (!truncated) html += decoder.decode();
  } else {
    html = await r.text();
    bytes = html.length;
  }

  const fields = extractFromHtml(html, finalUrl);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return {
    source: "website",
    url: parsed.toString(),
    fields,
    meta: {
      finalUrl,
      title: titleMatch ? decodeEntities(titleMatch[1]).trim() : undefined,
      bytes,
      truncated,
    },
  };
}

export function registerAdminOrgLookupRoutes(app: Express) {
  app.post("/api/admin/org-lookup/brreg", requireAdmin, requireSection("system"), requireEditPermission, asyncHandler(async (req, res) => {
    const parsed = brregSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig org.nr" });
    }
    try {
      const result = await lookupBrreg(parsed.data.orgNumber);
      if ("error" in result) return res.status(result.status).json({ error: result.error });
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("OrgLookup", "Brønnøysund-oppslag feilet", { error: msg });
      const isAbort = err instanceof Error && (err.name === "AbortError" || /aborted/i.test(err.message));
      res.status(isAbort ? 504 : 502).json({ error: isAbort ? "Brønnøysund svarte ikke (timeout)" : "Klarte ikke kontakte Brønnøysund" });
    }
  }));

  app.post("/api/admin/org-lookup/scan-website", requireAdmin, requireSection("system"), requireEditPermission, asyncHandler(async (req, res) => {
    const parsed = scanSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig URL" });
    }
    try {
      const result = await scanWebsite(parsed.data.url);
      if ("error" in result) return res.status(result.status).json({ error: result.error });
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("OrgLookup", "Nettside-skann feilet", { error: msg });
      const isAbort = err instanceof Error && (err.name === "AbortError" || /aborted/i.test(err.message));
      res.status(isAbort ? 504 : 502).json({ error: isAbort ? "Nettsiden svarte ikke (timeout)" : "Klarte ikke skanne nettsiden" });
    }
  }));
}
