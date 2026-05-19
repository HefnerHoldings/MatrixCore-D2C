// Felles HTTP-transport for alle moduler. Holder seg bevisst minimal:
// fetch + JSON + auth-headers. Ingen Zod (drar ned bundle-størrelsen) —
// modulene tolker svaret som unknown og caster.

import type { MatrixCoreConfig } from "./config";

export interface Transport {
  config: MatrixCoreConfig;
  get<T = unknown>(path: string, init?: RequestInit): Promise<T>;
  post<T = unknown>(path: string, body: unknown, init?: RequestInit): Promise<T>;
  beacon(path: string, body: unknown): boolean;
}

export class TransportError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, body: unknown, message?: string) {
    super(message ?? `MatrixCORE HTTP ${status}`);
    this.name = "MatrixCoreTransportError";
    this.status = status;
    this.body = body;
  }
}

function buildHeaders(config: MatrixCoreConfig, extra?: HeadersInit): Headers {
  const h = new Headers(extra);
  if (!h.has("Accept")) h.set("Accept", "application/json");
  if (config.tenantId) h.set("X-MatrixCORE-Tenant", config.tenantId);
  if (config.frontId) h.set("X-MatrixCORE-Front", config.frontId);
  if (config.frontId && !h.has("X-Front-Slug")) h.set("X-Front-Slug", config.frontId);
  if (!h.has("X-MatrixCORE-Sdk")) h.set("X-MatrixCORE-Sdk", `dropin/${config.version}`);
  return h;
}

export function createTransport(config: MatrixCoreConfig): Transport {
  const base = config.apiBase.replace(/\/$/, "");
  function url(path: string): string {
    return path.startsWith("http") ? path : base + (path.startsWith("/") ? path : "/" + path);
  }
  async function request<T>(path: string, init: RequestInit): Promise<T> {
    const res = await fetch(url(path), {
      credentials: "include",
      ...init,
      headers: buildHeaders(config, init.headers),
    });
    if (res.status === 204) return undefined as T;
    const ct = res.headers.get("content-type") ?? "";
    const data = ct.includes("application/json") ? await res.json().catch(() => null) : await res.text();
    if (!res.ok) throw new TransportError(res.status, data);
    return data as T;
  }
  return {
    config,
    get: (path, init) => request(path, { method: "GET", ...(init ?? {}) }),
    post: (path, body, init) =>
      request(path, {
        method: "POST",
        body: JSON.stringify(body ?? {}),
        ...(init ?? {}),
        headers: { "Content-Type": "application/json", ...(init?.headers as Record<string, string> | undefined) },
      }),
    beacon(path, body) {
      try {
        if (typeof navigator === "undefined" || !navigator.sendBeacon) return false;
        const blob = new Blob([JSON.stringify(body ?? {})], { type: "application/json" });
        return navigator.sendBeacon(url(path), blob);
      } catch {
        return false;
      }
    },
  };
}
