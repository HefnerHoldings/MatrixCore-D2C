// Task #1560 — Sentralisert fetch-wrapper for kunde-portalen (Min side).
//
// Samme mønster som `artifacts/portal/src/lib/queryClient.ts` (Task #953):
// alle kall mot `/api/customer-portal/*` (og andre Min side-ruter som
// `/api/account/*`) MÅ gå gjennom `portalFetch` slik at
// `credentials: "include"` og tenant-headeren `x-front-slug` settes
// konsekvent. Cross-subdomene-cookien dropper ellers, og en ny seksjon
// som glemmer flagget bryter SMS/e-post-login uten at noen merker det
// før produksjon.
//
// Lint-guard: `scripts/check-min-side-no-naked-fetch.mjs` hindrer at
// nakne `fetch("/api/customer-portal/...")`-kall sniker seg inn i
// Min side-filer utenom denne wrapperen.

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

function tenantHeaders(): Record<string, string> {
  const slug = env.VITE_FRONT_SLUG;
  return slug ? { "x-front-slug": slug } : {};
}

export async function portalFetch(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    ...tenantHeaders(),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };
  return fetch(input, {
    ...init,
    headers,
    credentials: "include",
  });
}
