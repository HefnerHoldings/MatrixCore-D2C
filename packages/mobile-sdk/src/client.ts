// Felles HTTP-klient som setter BaaS-key, idempotency-keys og default-
// headere. Alle andre moduler tar `MobileClient` som første argument.

export interface MobileClientOptions {
  /** F.eks. "https://api.royaltan.no" — der MatrixCORE-admin er deployet. */
  baseUrl: string;
  /** BaaS-API-key (rt_live_..., scope `devices:read devices:write`). */
  apiKey: string;
  /** Bundle-id / package-name som appen kjører som. */
  appBundleId: string;
  /** Klient-app-versjon (semver). */
  appVersion: string;
  /** 'ios' | 'android' | 'web'. */
  os?: "ios" | "android" | "web";
  /** Default-locale. */
  locale?: string;
  /** OAuth access-token hvis kunden er innlogget. */
  accessToken?: string | null;
  /** Custom fetch — primært for testing. */
  fetchFn?: typeof fetch;
}

export interface MobileClient {
  readonly options: MobileClientOptions;
  request<T = unknown>(path: string, init?: RequestInit & { idempotencyKey?: string }): Promise<T>;
  setAccessToken(token: string | null): void;
}

export function createMobileClient(options: MobileClientOptions): MobileClient {
  let accessToken = options.accessToken ?? null;
  const fetchFn = options.fetchFn ?? (typeof fetch !== "undefined" ? fetch : undefined);
  if (!fetchFn) throw new Error("@matrixcore/mobile-sdk: global fetch ikke tilgjengelig");

  const baseUrl = options.baseUrl.replace(/\/+$/, "");

  async function request<T>(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<T> {
    const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const headers = new Headers(init.headers ?? {});
    headers.set("Accept", "application/json");
    headers.set("Authorization", `Bearer ${options.apiKey}`);
    headers.set("X-App-Bundle-Id", options.appBundleId);
    headers.set("X-App-Version", options.appVersion);
    if (options.os) headers.set("X-App-OS", options.os);
    if (accessToken) headers.set("X-User-Token", accessToken);
    if (init.idempotencyKey) headers.set("Idempotency-Key", init.idempotencyKey);
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

    const res = await fetchFn!(url, { ...init, headers });
    const text = await res.text();
    const parsed = text ? safeJsonParse(text) : null;
    if (!res.ok) {
      const error = new Error(`mobile-sdk ${init.method ?? "GET"} ${path} → ${res.status}`);
      (error as Error & { status?: number; body?: unknown }).status = res.status;
      (error as Error & { status?: number; body?: unknown }).body = parsed ?? text;
      throw error;
    }
    return (parsed ?? {}) as T;
  }

  return {
    options,
    request,
    setAccessToken(token) { accessToken = token; },
  };
}

function safeJsonParse(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}
