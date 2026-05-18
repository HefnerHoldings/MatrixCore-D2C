// Fiken API v2-klient — auth, retry/backoff, multipart-helper.
// Task #2243. Brukes av `fiken.ts` for å gjøre faktiske HTTP-kall.
//
// Auth-modell:
//   Fiken bruker personlige API-tokens som sendes som
//   `Authorization: Bearer <apiToken>`. Token genereres av en Fiken-bruker
//   under "Min profil → API-tilganger". I motsetning til Tripletex er det
//   ingen session-token-utveksling — tokenet brukes direkte.
//
// Sandbox:
//   Fiken har én publisert API-host (`https://api.fiken.no`) og bruker
//   et eget *demo-selskap* (companySlug `fiken-demo-firma-as`) for sandbox-
//   testing. Vi støtter `apiBase`-override slik at admin kan peke mot et
//   eget mock-endepunkt i utviklingsmiljø.
//
// Retry-policy:
//   - 5xx og 429 (Too Many Requests) retries med eksponentiell backoff
//     (200 ms → 600 ms → 1.8 s, max 3 forsøk). Honorer `Retry-After`
//     når den finnes.
//   - 401 = permanent (Bearer-token er ugyldig — vi har ingen session å
//     refreshe).
//   - 4xx ellers = permanent feil, kastes uten retry.

import { logger } from "../../../logger";

const TAG = "FikenClient";
const DEFAULT_API_BASE = "https://api.fiken.no/api/v2";

export interface FikenAuth {
  apiToken: string;
  companySlug: string;
  apiBase?: string;
}

export class FikenApiError extends Error {
  readonly status: number;
  readonly path: string;
  readonly body: unknown;
  readonly transient: boolean;

  constructor(message: string, opts: { status: number; path: string; body?: unknown; transient: boolean }) {
    super(message);
    this.name = "FikenApiError";
    this.status = opts.status;
    this.path = opts.path;
    this.body = opts.body;
    this.transient = opts.transient;
  }
}

interface FetchOptions {
  method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
  /** Path UNDER /companies/{slug}, f.eks. "/generalJournalEntries".
   *  Bruk `absolutePath: true` for endepunkt som ikke er selskap-scopet (f.eks. "/user"). */
  path: string;
  absolutePath?: boolean;
  query?: Record<string, string | number | boolean | undefined | null>;
  json?: unknown;
  multipart?: {
    fieldName: string;
    filename: string;
    contentType: string;
    body: Buffer;
    extraFields?: Record<string, string>;
  };
  /** Custom max-attempts override. Default: 3. */
  maxAttempts?: number;
}

interface FetchResult<T> {
  ok: true;
  status: number;
  data: T;
  /** Location-header for POST som returnerer 201 + Location (Fiken-mønster). */
  location: string | null;
}

const SLEEP = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function apiBaseOf(auth: FikenAuth): string {
  return auth.apiBase ?? DEFAULT_API_BASE;
}

function buildUrl(auth: FikenAuth, opts: FetchOptions): string {
  const base = apiBaseOf(auth);
  const prefix = opts.absolutePath ? "" : `/companies/${encodeURIComponent(auth.companySlug)}`;
  const qs = opts.query
    ? "?" + Object.entries(opts.query)
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join("&")
    : "";
  return `${base}${prefix}${opts.path}${qs}`;
}

/** Lavnivå-fetch mot Fiken med Bearer-auth + retry/backoff. */
export async function fikenFetch<T = unknown>(auth: FikenAuth, opts: FetchOptions): Promise<FetchResult<T>> {
  const maxAttempts = Math.max(1, Math.min(5, opts.maxAttempts ?? 3));
  const url = buildUrl(auth, opts);

  let lastErr: FikenApiError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${auth.apiToken}`,
      Accept: "application/json",
    };
    let body: BodyInit | undefined;
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.multipart) {
      const boundary = "----FikenMatrixCore" + Math.random().toString(36).slice(2);
      headers["Content-Type"] = `multipart/form-data; boundary=${boundary}`;
      body = buildMultipartBody(boundary, opts.multipart);
    }

    let res: Response;
    try {
      res = await fetch(url, { method: opts.method, headers, body });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastErr = new FikenApiError(`Nettverksfeil mot Fiken (${url}): ${msg}`, {
        status: 0, path: opts.path, body: null, transient: true,
      });
      if (attempt < maxAttempts) { await SLEEP(backoffMs(attempt)); continue; }
      throw lastErr;
    }

    if (res.ok) {
      const contentType = res.headers.get("content-type") ?? "";
      const location = res.headers.get("location");
      // Fiken returnerer ofte 201 Created med tom body og Location-header
      // som peker på den nye ressursen. Vi forsøker først JSON; hvis
      // body er tom returnerer vi {} så call-site kan lese `location`.
      let data: unknown = {};
      if (res.status !== 204) {
        if (contentType.includes("application/json")) {
          data = await res.json().catch(() => ({}));
        } else {
          const txt = await res.text();
          data = txt ? txt : {};
        }
      }
      return { ok: true, status: res.status, data: data as T, location };
    }

    const text = await res.text().catch(() => "");
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* not json */ }

    const transient = res.status >= 500 || res.status === 429;
    lastErr = new FikenApiError(
      `Fiken ${opts.method} ${opts.path} feilet: HTTP ${res.status}${typeof parsed === "string" && parsed ? " " + parsed.slice(0, 200) : ""}`,
      { status: res.status, path: opts.path, body: parsed, transient },
    );

    if (transient && attempt < maxAttempts) {
      const retryAfter = parseRetryAfter(res.headers.get("retry-after"));
      const wait = retryAfter ?? backoffMs(attempt);
      logger.warn(TAG, `Transient feil, retry ${attempt}/${maxAttempts} om ${wait} ms`, {
        path: opts.path, status: res.status,
      });
      await SLEEP(wait);
      continue;
    }
    throw lastErr;
  }

  throw lastErr ?? new FikenApiError("Fiken-kall feilet etter retries", {
    status: 0, path: opts.path, body: null, transient: true,
  });
}

/** Hent ID-en på en nyopprettet ressurs fra Location-headeren.
 *  Fiken returnerer typisk `Location: https://api.fiken.no/api/v2/companies/{slug}/contacts/{id}`. */
export function extractIdFromLocation(location: string | null): string | null {
  if (!location) return null;
  const trimmed = location.replace(/\/+$/, "");
  const id = trimmed.split("/").pop();
  return id && /^[A-Za-z0-9_-]+$/.test(id) ? id : null;
}

function backoffMs(attempt: number): number {
  return 200 * Math.pow(3, attempt - 1);
}

function parseRetryAfter(h: string | null): number | null {
  if (!h) return null;
  const n = Number(h);
  if (Number.isFinite(n)) return Math.max(0, n * 1000);
  const date = Date.parse(h);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

function buildMultipartBody(boundary: string, m: NonNullable<FetchOptions["multipart"]>): Buffer {
  const CRLF = "\r\n";
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(m.extraFields ?? {})) {
    parts.push(Buffer.from(
      `--${boundary}${CRLF}Content-Disposition: form-data; name="${k}"${CRLF}${CRLF}${v}${CRLF}`,
      "utf8",
    ));
  }
  parts.push(Buffer.from(
    `--${boundary}${CRLF}Content-Disposition: form-data; name="${m.fieldName}"; filename="${m.filename}"${CRLF}`
    + `Content-Type: ${m.contentType}${CRLF}${CRLF}`,
    "utf8",
  ));
  parts.push(m.body);
  parts.push(Buffer.from(`${CRLF}--${boundary}--${CRLF}`, "utf8"));
  return Buffer.concat(parts);
}
