// Tripletex API-klient — auth, retry/backoff, idempotens-helpers.
// Task #2376. Brukes av `tripletex.ts` for å gjøre faktiske HTTP-kall.
//
// Auth-modell (Tripletex session-token):
//   1) POST /v2/token/session/:create?consumerToken=…&employeeToken=…
//      &expirationDate=YYYY-MM-DD  → returnerer en session-token.
//   2) Påfølgende kall sender `Authorization: Basic base64("0:<sessionToken>")`.
//   3) Session-token cacheres in-memory pr. (consumerToken+employeeToken+apiBase).
//      Refreshes ved 401 eller når expiry < 60 s unna.
//
// Retry-policy:
//   - 5xx og 429 (Too Many Requests) re-tries med eksponentiell backoff
//     (200 ms → 600 ms → 1.8 s, max 3 forsøk). Honorer `Retry-After`-header
//     når den finnes.
//   - 401 trigger ett enkelt session-refresh-forsøk og deretter retry.
//   - 4xx (utenom 401/429) er permanent feil og kastes uten retry.

import { logger } from "../../../logger";

const TAG = "TripletexClient";
const DEFAULT_API_BASE = "https://tripletex.no/v2";
const SANDBOX_API_BASE = "https://api-test.tripletex.tech/v2";

export interface TripletexAuth {
  consumerToken: string;
  employeeToken: string;
  apiBase?: string;
  testMode?: boolean;
}

export class TripletexApiError extends Error {
  readonly status: number;
  readonly path: string;
  readonly body: unknown;
  readonly transient: boolean;

  constructor(message: string, opts: { status: number; path: string; body?: unknown; transient: boolean }) {
    super(message);
    this.name = "TripletexApiError";
    this.status = opts.status;
    this.path = opts.path;
    this.body = opts.body;
    this.transient = opts.transient;
  }
}

interface CachedToken {
  sessionToken: string;
  expiresAtMs: number;
}

const sessionCache = new Map<string, CachedToken>();

function authBase(auth: TripletexAuth): string {
  if (auth.testMode) return auth.apiBase ?? SANDBOX_API_BASE;
  return auth.apiBase ?? DEFAULT_API_BASE;
}

function cacheKey(auth: TripletexAuth): string {
  return `${authBase(auth)}|${auth.consumerToken}|${auth.employeeToken}`;
}

/** Hent (cachet) session-token. Forces refresh hvis `force=true`. */
export async function getSessionToken(auth: TripletexAuth, opts: { force?: boolean } = {}): Promise<string> {
  const key = cacheKey(auth);
  const now = Date.now();
  const cached = sessionCache.get(key);
  if (!opts.force && cached && cached.expiresAtMs - 60_000 > now) {
    return cached.sessionToken;
  }

  // Tripletex session-token: gyldig fram til (max 7 dager) `expirationDate`.
  // Vi ber om 1 dag — kort nok til at en lekket token ikke gjelder lenge,
  // langt nok til å unngå constant refresh.
  const expiry = new Date(now + 24 * 3600_000).toISOString().slice(0, 10);
  const url = `${authBase(auth)}/token/session/:create`
    + `?consumerToken=${encodeURIComponent(auth.consumerToken)}`
    + `&employeeToken=${encodeURIComponent(auth.employeeToken)}`
    + `&expirationDate=${expiry}`;

  const res = await fetch(url, { method: "PUT", headers: { Accept: "application/json" } });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new TripletexApiError(
      `Tripletex session-token-kall feilet: HTTP ${res.status} ${text.slice(0, 200)}`,
      { status: res.status, path: "/token/session/:create", body: text, transient: res.status >= 500 },
    );
  }
  const json = await res.json() as { value?: { token?: string; expirationDate?: string } };
  const token = json?.value?.token;
  if (!token) {
    throw new TripletexApiError("Tripletex session-token-respons mangler value.token", {
      status: 200, path: "/token/session/:create", body: json, transient: false,
    });
  }
  // Tripletex returnerer ikke en eksakt expiry-timestamp i alle versjoner;
  // bruk den vi ba om som worst-case.
  const expiresAtMs = json.value?.expirationDate
    ? new Date(`${json.value.expirationDate}T23:59:59Z`).getTime()
    : now + 24 * 3600_000;
  sessionCache.set(key, { sessionToken: token, expiresAtMs });
  return token;
}

/** Brukes av tester for å nullstille session-cachen mellom kjøringer. */
export function _resetSessionCacheForTests(): void {
  sessionCache.clear();
}

interface FetchOptions {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;                          // skal starte med "/" — appendes til apiBase
  query?: Record<string, string | number | boolean | undefined | null>;
  json?: unknown;
  multipart?: { fieldName: string; filename: string; contentType: string; body: Buffer; extraFields?: Record<string, string> };
  /** Custom max-attempts override. Default: 3. */
  maxAttempts?: number;
}

interface FetchResult<T> {
  ok: true;
  status: number;
  data: T;
}

const SLEEP = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Lavnivå-fetch mot Tripletex med session-auth + retry/backoff. */
export async function tripletexFetch<T = unknown>(auth: TripletexAuth, opts: FetchOptions): Promise<FetchResult<T>> {
  const maxAttempts = Math.max(1, Math.min(5, opts.maxAttempts ?? 3));
  const base = authBase(auth);
  const qs = opts.query
    ? "?" + Object.entries(opts.query)
        .filter(([, v]) => v !== undefined && v !== null)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join("&")
    : "";
  const url = `${base}${opts.path}${qs}`;

  let lastErr: TripletexApiError | null = null;
  let refreshedThisCall = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let session: string;
    try {
      session = await getSessionToken(auth);
    } catch (err) {
      // Auth-feil i seg selv kan være transient (5xx fra token-endpoint).
      if (err instanceof TripletexApiError && err.transient && attempt < maxAttempts) {
        await SLEEP(backoffMs(attempt));
        continue;
      }
      throw err;
    }

    const headers: Record<string, string> = {
      Authorization: "Basic " + Buffer.from(`0:${session}`, "utf8").toString("base64"),
      Accept: "application/json",
    };
    let body: BodyInit | undefined;
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.multipart) {
      // Bygg multipart manuelt — fetch i Node 20 har ikke FormData med Buffer-stream
      // som Tripletex aksepterer 1:1, så vi snur det rett til en Buffer.
      const boundary = "----TripletexMatrixCore" + Math.random().toString(36).slice(2);
      headers["Content-Type"] = `multipart/form-data; boundary=${boundary}`;
      body = buildMultipartBody(boundary, opts.multipart);
    }

    let res: Response;
    try {
      res = await fetch(url, { method: opts.method, headers, body });
    } catch (err) {
      // Nettverks-/DNS-feil = transient
      const msg = err instanceof Error ? err.message : String(err);
      lastErr = new TripletexApiError(`Nettverksfeil mot Tripletex (${url}): ${msg}`, {
        status: 0, path: opts.path, body: null, transient: true,
      });
      if (attempt < maxAttempts) { await SLEEP(backoffMs(attempt)); continue; }
      throw lastErr;
    }

    if (res.ok) {
      const contentType = res.headers.get("content-type") ?? "";
      const data = contentType.includes("application/json")
        ? await res.json().catch(() => ({}))
        : (await res.text()) as unknown;
      return { ok: true, status: res.status, data: data as T };
    }

    const text = await res.text().catch(() => "");
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* not json */ }

    // 401 → ett refresh-forsøk
    if (res.status === 401 && !refreshedThisCall) {
      refreshedThisCall = true;
      try { await getSessionToken(auth, { force: true }); } catch { /* will retry below */ }
      // Ikke tell dette som et "vanlig" forsøk — backoff minimalt
      await SLEEP(50);
      continue;
    }

    const transient = res.status >= 500 || res.status === 429;
    lastErr = new TripletexApiError(
      `Tripletex ${opts.method} ${opts.path} feilet: HTTP ${res.status}${typeof parsed === "string" ? " " + parsed.slice(0, 200) : ""}`,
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

  throw lastErr ?? new TripletexApiError("Tripletex-kall feilet etter retries", {
    status: 0, path: opts.path, body: null, transient: true,
  });
}

function backoffMs(attempt: number): number {
  // 200, 600, 1800, 5400 …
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
