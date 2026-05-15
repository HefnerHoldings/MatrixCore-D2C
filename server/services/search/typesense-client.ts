// Task #2303 — Typesense-klient (pluggable, no-op-fallback).
//
// Vi vil støtte selvhostet Typesense (`TYPESENSE_HOST` + `TYPESENSE_API_KEY`)
// uten å kreve den i workspace/test. Når env-vars mangler, returnerer
// klienten `null` og indekseringen faller tilbake på Postgres-FTS som
// allerede driver storefront-søket. Dermed kan deploy aktivere
// Typesense bare ved å sette env-vars + restarte.
//
// Vi bruker `fetch` direkte i stedet for `typesense`-SDK-en for å
// unngå nytt npm-avhengighet før infrastrukturen er kjørbar.

import { logger } from "../../logger";

const TAG = "Typesense";

export interface TypesenseConfig {
  host: string;
  port: number;
  protocol: "http" | "https";
  apiKey: string;
}

let cachedConfig: TypesenseConfig | null | undefined = undefined;

export function getTypesenseConfig(): TypesenseConfig | null {
  if (cachedConfig !== undefined) return cachedConfig;
  const host = process.env.TYPESENSE_HOST;
  const apiKey = process.env.TYPESENSE_API_KEY;
  if (!host || !apiKey) {
    cachedConfig = null;
    return null;
  }
  const protocol = (process.env.TYPESENSE_PROTOCOL ?? "http").toLowerCase() === "https" ? "https" : "http";
  const port = Number(process.env.TYPESENSE_PORT ?? (protocol === "https" ? 443 : 8108));
  cachedConfig = { host, port, protocol, apiKey };
  return cachedConfig;
}

export function isTypesenseEnabled(): boolean {
  return getTypesenseConfig() !== null;
}

export function _resetTypesenseConfigCacheForTests(): void {
  cachedConfig = undefined;
}

export interface TypesenseResponse<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

export async function typesenseRequest<T = unknown>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<TypesenseResponse<T>> {
  const cfg = getTypesenseConfig();
  if (!cfg) return { ok: false, status: 0, data: null, error: "typesense_not_configured" };
  const url = `${cfg.protocol}://${cfg.host}:${cfg.port}${path}`;
  try {
    const res = await fetch(url, {
      method,
      headers: {
        "X-TYPESENSE-API-KEY": cfg.apiKey,
        "Content-Type": "application/json",
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }
    if (!res.ok) {
      return { ok: false, status: res.status, data: data as T | null, error: `http_${res.status}` };
    }
    return { ok: true, status: res.status, data: data as T };
  } catch (err) {
    logger.warn(TAG, `${method} ${path} feilet`, { err: String(err) });
    return { ok: false, status: 0, data: null, error: String(err) };
  }
}

export function tenantIndexName(tenantId: string | null, kind: "products" | "articles" | "categories"): string {
  const safe = (tenantId ?? "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${kind}_${safe}`;
}
