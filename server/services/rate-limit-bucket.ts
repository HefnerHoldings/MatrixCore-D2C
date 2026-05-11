// Generisk in-memory token bucket per nøkkel. Trekker ut det samme
// mønsteret som `server/middleware/mcp-auth.ts` har brukt for MCP-
// klienter slik at andre rate-limiterte ikke-checkout-flyt-er
// (f.eks. Task #2011 sin search_performed-tracking) bruker IDENTISK
// implementasjon i stedet for hver sin lokale bucket.
//
// Designet er bevisst minimal: én process-lokal Map + sliding window.
// For multi-instance bør tellerne flyttes til Postgres/Redis (samme
// mønster som checkout-pipeline sin `checkout_attempts`-baserte
// telling). Inntil vi har det behovet er per-prosess godt nok.

const WINDOW_MS = 60_000;

interface Bucket { hits: number[] }

export interface RateLimitNamespace {
  tick(key: string, max: number): { allowed: boolean; retryAfterSec: number };
  reset(): void;
}

const namespaces = new Map<string, Map<string, Bucket>>();

function getNamespace(name: string): Map<string, Bucket> {
  let m = namespaces.get(name);
  if (!m) {
    m = new Map<string, Bucket>();
    namespaces.set(name, m);
  }
  return m;
}

/**
 * `tick(key, max)` — registrerer ett forsøk og returnerer
 * `{ allowed: boolean, retryAfterSec }` etter sliding-window-regelen
 * (max forsøk per 60s per key).
 */
export function createRateLimitNamespace(name: string): RateLimitNamespace {
  const buckets = getNamespace(name);
  const tick = (key: string, max: number): { allowed: boolean; retryAfterSec: number } => {
    const now = Date.now();
    let b = buckets.get(key);
    if (!b) { b = { hits: [] }; buckets.set(key, b); }
    while (b.hits.length > 0 && b.hits[0] <= now - WINDOW_MS) b.hits.shift();
    if (b.hits.length >= max) {
      const oldest = b.hits[0] ?? now;
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000)) };
    }
    b.hits.push(now);
    return { allowed: true, retryAfterSec: 0 };
  };
  return {
    tick,
    reset: () => buckets.clear(),
  };
}

// Bakgrunns-rens: fjerner tomme/utdaterte buckets på tvers av alle
// namespaces så Map-en ikke vokser ubegrenset. Samme intervall som
// mcp-auth brukte før refaktoreringen.
setInterval(() => {
  const now = Date.now();
  namespaces.forEach((buckets) => {
    buckets.forEach((b, k) => {
      while (b.hits.length > 0 && b.hits[0] <= now - WINDOW_MS) b.hits.shift();
      if (b.hits.length === 0) buckets.delete(k);
    });
  });
}, 30_000).unref?.();
