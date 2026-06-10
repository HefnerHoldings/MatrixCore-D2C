// Task #1560 — Sentralisert fetch-wrapper for kunde-portalen (Min side).
//
// Samme mønster som `artifacts/portal/src/lib/queryClient.ts` (Task #953):
// alle Min side-kall mot `/api/customer-portal/*` (og andre konto-ruter
// som `/api/account/*`) MÅ gå gjennom denne wrapperen slik at
// `credentials: "include"` og tenant-headeren `x-front-slug` settes
// konsekvent. Ditt Produkt kjører på et eget subdomene fra admin, så uten
// `credentials: "include"` mister vi sesjon-cookien og uten
// `x-front-slug` vet ikke `frontMiddleware` hvilken front kallet
// tilhører.
//
// Wrapperen prepender `VITE_MATRIXCORE_BASE_URL` slik at relative
// `/api/...`-paths treffer admin uansett hvor storefront-en er
// deployet. Returverdien er typet som `T | null` der `null` betyr
// "ikke logget inn" (HTTP 401) — kallene kan dermed reagere på det
// uten å trenge try/catch rundt 401-tilfellet.
//
// Lint-guard: `scripts/check-min-side-no-naked-fetch.mjs` hindrer at
// nakne `fetch("/api/customer-portal/...")`-kall sniker seg inn i
// MinSide.tsx utenom denne wrapperen.

import { FRONT_SLUG } from "./sdk";

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const ADMIN_BASE = env.VITE_MATRIXCORE_BASE_URL ?? "";

function tenantHeaders(): Record<string, string> {
  return FRONT_SLUG ? { "x-front-slug": FRONT_SLUG } : {};
}

function mergeHeaders(init: RequestInit): Record<string, string> {
  const base: Record<string, string> = { ...tenantHeaders() };
  // Sett Content-Type automatisk når vi sender body, slik at kallere
  // ikke trenger å huske det. Eksplisitt header fra `init` vinner.
  if (init.body && !(init.headers as Record<string, string> | undefined)?.["Content-Type"]) {
    base["Content-Type"] = "application/json";
  }
  return { ...base, ...((init.headers as Record<string, string> | undefined) ?? {}) };
}

export async function portalFetchRaw(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const url = path.startsWith("http") ? path : `${ADMIN_BASE}${path}`;
  return fetch(url, {
    ...init,
    headers: mergeHeaders(init),
    credentials: "include",
  });
}

export async function portalFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T | null> {
  const res = await portalFetchRaw(path, init);
  if (res.status === 401) return null; // ikke logget inn
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(body || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}
