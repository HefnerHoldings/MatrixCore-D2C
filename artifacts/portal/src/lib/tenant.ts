// Tenant-resolver — kjører ved oppstart og bestemmer hvilken partner-front
// portalen viser data for. Resultatet cachelagres i modul-skopet for resten
// av appens levetid (vi laster aldri midt i en sesjon — bytte krever full
// reload uansett, fordi sesjons-cookien er knyttet til API-domenet).
//
// Resolusjons-rekkefølge (første treff vinner):
//   1. `?tenant=<slug>` eller `?front=<slug>` query-parameter
//      Brukes for testing, deling av lenker og dev. Strippes IKKE fra
//      URL-en — slik at brukeren kan kopiere lenken og lande riktig sted.
//   2. `/t/<slug>/...` sti-prefiks
//      Når én subdomene-deploy serverer flere partnere (sjelden, men
//      støttet). Wouter-routeren får automatisk `base="/t/<slug>"` slik at
//      navigasjon innenfor portalen fortsetter å virke.
//   3. Subdomene
//      Det vanlige produksjonsmønsteret: hver partner har sin egen
//      subdomene (f.eks. `vita-pura.partner.matrixcore.no`). Eneste
//      konfigurasjonen som kreves er DNS + admin-side `front`-rad med
//      matchende slug.
//   4. Ingen tenant — server-API-et faller tilbake til default-front
//      (system_settings.default_front_id) basert på Host-header.

const QUERY_KEYS = ["tenant", "front"] as const;
const PATH_PREFIX = "/t/";

// Fnubre subdomener som ALDRI er en tenant-slug — disse er typisk
// proxy/CDN-host-navn som skal falle tilbake til server-resolveren.
const RESERVED_SUBDOMAINS = new Set([
  "www",
  "admin",
  "api",
  "portal",
  "partner",
  "localhost",
]);

export interface TenantResolution {
  /** Slug for fronten denne portal-instansen skal vise data for, eller null
   *  hvis vi vil la server-siden bestemme via Host-header. */
  slug: string | null;
  /** Kilden vi løste slug-en fra — nyttig for debugging og tester. */
  source: "query" | "path" | "subdomain" | "default";
  /** Sti-prefiks som wouter må sette `base` til. Tomt unntatt for `path`. */
  basePath: string;
}

function readQuerySlug(search: string): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  for (const key of QUERY_KEYS) {
    const v = params.get(key);
    if (v && /^[a-z0-9-]+$/i.test(v)) return v.toLowerCase();
  }
  return null;
}

function readPathSlug(pathname: string): string | null {
  if (!pathname.startsWith(PATH_PREFIX)) return null;
  const rest = pathname.slice(PATH_PREFIX.length);
  const slug = rest.split("/")[0] ?? "";
  return /^[a-z0-9-]+$/i.test(slug) ? slug.toLowerCase() : null;
}

function readSubdomainSlug(hostname: string): string | null {
  if (!hostname) return null;
  // Hopp helt over IP-adresser (1.2.3.4, ::1) — de har ingen subdomene.
  if (/^[\d.]+$/.test(hostname) || hostname.includes(":")) return null;
  const parts = hostname.split(".");
  if (parts.length < 3) return null;
  const candidate = parts[0]?.toLowerCase() ?? "";
  if (!candidate || RESERVED_SUBDOMAINS.has(candidate)) return null;
  if (!/^[a-z0-9-]+$/.test(candidate)) return null;
  return candidate;
}

let cached: TenantResolution | null = null;

export function resolveTenant(): TenantResolution {
  if (cached) return cached;
  if (typeof window === "undefined") {
    cached = { slug: null, source: "default", basePath: "" };
    return cached;
  }
  const { search, pathname, hostname } = window.location;

  const fromQuery = readQuerySlug(search);
  if (fromQuery) {
    cached = { slug: fromQuery, source: "query", basePath: "" };
    return cached;
  }

  const fromPath = readPathSlug(pathname);
  if (fromPath) {
    cached = {
      slug: fromPath,
      source: "path",
      basePath: `${PATH_PREFIX}${fromPath}`,
    };
    return cached;
  }

  const fromSubdomain = readSubdomainSlug(hostname);
  if (fromSubdomain) {
    cached = { slug: fromSubdomain, source: "subdomain", basePath: "" };
    return cached;
  }

  cached = { slug: null, source: "default", basePath: "" };
  return cached;
}

/** Test-bare hook — nullstiller cachen mellom tester. */
export function _resetTenantCacheForTests(): void {
  cached = null;
  installed = false;
}

// Global fetch-interceptor: legger `x-front-slug` på ALLE same-origin
// /api/*-kall fra portal-bundlen. Dette betyr at også `fetch()`-kall
// utenfor `apiRequest`/`getQueryFn` (f.eks. direkte i sections) automatisk
// får riktig tenant-header — uten å måtte refaktorere alle call-sites.
// Idempotent: kalles én gang fra `main.tsx` ved oppstart.
let installed = false;
export function installTenantFetchInterceptor(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const tenant = resolveTenant();
  if (!tenant.slug) return;
  const slug = tenant.slug;
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    let url: string;
    if (typeof input === "string") url = input;
    else if (input instanceof URL) url = input.href;
    else url = input.url;
    const isApi =
      url.startsWith("/api/") ||
      url.startsWith(`${window.location.origin}/api/`);
    if (!isApi) return original(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has("x-front-slug")) headers.set("x-front-slug", slug);
    return original(input, { ...init, headers });
  };
}
