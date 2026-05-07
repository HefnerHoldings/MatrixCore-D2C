import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { resolveTenant } from "./tenant";

// Bygger headere som settes på _alle_ API-kall fra portalen. Når en
// tenant-slug er løst lokalt, sender vi `x-front-slug` slik at server-
// siden vet hvilken front denne portal-instansen viser data for. Header-
// en respekteres av `frontMiddleware` på alle kunde-vendte ruter
// (inkludert `/api/storefront/v1/theme` og `/api/partner/*`).
function tenantHeaders(): Record<string, string> {
  const t = resolveTenant();
  return t.slug ? { "x-front-slug": t.slug } : {};
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

// Task #953 — Sentralisert fetch-wrapper. Alle portal-kall til
// `/api/partner/*` MÅ gå gjennom denne (eller `apiRequest`/`getQueryFn`
// som bygger på den) slik at `credentials: "include"` og tenant-
// headeren settes konsekvent. Cross-subdomene-cookien dropper ellers,
// og en ny section som glemmer `credentials` bryter cross-front-login
// uten at noen merker det før produksjon.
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

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (data) headers["Content-Type"] = "application/json";
  const res = await portalFetch(url, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await portalFetch(queryKey.join("/") as string);

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
