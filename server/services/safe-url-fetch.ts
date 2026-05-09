// Task #1884 — Felles SSRF-guarded URL-validator + fetch.
//
// Gjenbrukes av bilde-importen og kan reuses av andre admin-flyter som
// må hente data fra eksterne URLs. Logikken er hentet fra
// `admin-storefront-deploy.ts` sin `assertSafeUrl` og generaliseres her.
//
// Regler:
//   - https:// kreves (override via env-flagg som tillater http://).
//   - Ingen loopback / private IPv4 / private IPv6 / .local / .internal.
//   - Valgfri allow-list: hvis satt må hostnavnet (eller en suffix-match)
//     finnes i lista før vi tillater fetch.

export interface SafeUrlOptions {
  /**
   * Tillat http:// i tillegg til https://. Default false. Brukes for
   * lokal utvikling via `STOREFRONT_DEPLOY_ALLOW_INSECURE`-flagget.
   */
  allowInsecure?: boolean;
  /**
   * Liste over tillatte hostnavn. Tomt array = alle (kun SSRF-guard).
   * Match er enten exact eller `.cdn.example` (suffix med ledende punktum).
   */
  allowHostSuffixes?: string[];
}

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

export function assertSafeUrl(rawUrl: string, opts: SafeUrlOptions = {}): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new UnsafeUrlError("Ugyldig URL");
  }
  const allowInsecure = opts.allowInsecure ?? false;
  if (!allowInsecure) {
    if (parsed.protocol !== "https:") {
      throw new UnsafeUrlError("URL må bruke https://");
    }
  } else if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UnsafeUrlError("URL må bruke http:// eller https://");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "" || host === "localhost") {
    if (!allowInsecure) throw new UnsafeUrlError("URL kan ikke peke til localhost");
  }
  if (host.endsWith(".local") || host.endsWith(".internal")) {
    throw new UnsafeUrlError("URL kan ikke peke til intern host");
  }
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const o = v4.slice(1, 5).map((n) => Number(n));
    if (o.some((n) => n < 0 || n > 255)) throw new UnsafeUrlError("Ugyldig IP-adresse");
    const [a, b] = o;
    if (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a === 0
    ) {
      if (!allowInsecure) throw new UnsafeUrlError("URL kan ikke peke til intern IP-adresse");
    }
  }
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1).toLowerCase();
    if (v6 === "::1" || v6.startsWith("fe80:") || v6.startsWith("fc") || v6.startsWith("fd")) {
      throw new UnsafeUrlError("URL kan ikke peke til intern IPv6-adresse");
    }
  }
  // Allow-list (suffix match). Tomt = ingen ekstra restriksjon utover SSRF.
  const allow = opts.allowHostSuffixes ?? [];
  if (allow.length > 0) {
    const ok = allow.some((suffix) => {
      const s = suffix.toLowerCase();
      return host === s || host.endsWith(s.startsWith(".") ? s : `.${s}`);
    });
    if (!ok) {
      throw new UnsafeUrlError(`Hostnavnet '${host}' er ikke i allow-listen`);
    }
  }
  return parsed;
}

export interface SafeFetchResult {
  buffer: Buffer;
  contentType: string;
  bytes: number;
}

/**
 * SSRF-guarded fetch som returnerer hele body som Buffer. Begrenses av
 * `maxBytes` (kaster hvis serveren sender mer); følger inntil 3
 * redirects og asserter at HVER hop også er trygg.
 */
export async function safeFetchBuffer(
  rawUrl: string,
  opts: SafeUrlOptions & { maxBytes?: number; timeoutMs?: number } = {},
): Promise<SafeFetchResult> {
  const maxBytes = opts.maxBytes ?? 25 * 1024 * 1024; // 25 MB sikker default for bilder
  const timeoutMs = opts.timeoutMs ?? 15_000;
  let currentUrl = assertSafeUrl(rawUrl, opts).toString();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let hops = 0;
    while (true) {
      const r = await fetch(currentUrl, { redirect: "manual", signal: ctrl.signal });
      if (r.status >= 300 && r.status < 400) {
        hops += 1;
        if (hops > 3) throw new UnsafeUrlError("For mange redirects");
        const loc = r.headers.get("location");
        if (!loc) throw new UnsafeUrlError("Redirect uten location");
        currentUrl = assertSafeUrl(new URL(loc, currentUrl).toString(), opts).toString();
        continue;
      }
      if (!r.ok) {
        throw new UnsafeUrlError(`HTTP ${r.status} ved fetch`);
      }
      const contentLength = r.headers.get("content-length");
      if (contentLength && Number(contentLength) > maxBytes) {
        throw new UnsafeUrlError(`Filen er for stor (${contentLength} > ${maxBytes} bytes)`);
      }
      const ab = await r.arrayBuffer();
      const buf = Buffer.from(ab);
      if (buf.byteLength > maxBytes) {
        throw new UnsafeUrlError(`Filen er for stor (${buf.byteLength} > ${maxBytes} bytes)`);
      }
      return {
        buffer: buf,
        contentType: r.headers.get("content-type") || "application/octet-stream",
        bytes: buf.byteLength,
      };
    }
  } finally {
    clearTimeout(t);
  }
}
