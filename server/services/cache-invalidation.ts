// Task #1883 — Sentral helper for cache-invalidering rundt mutasjoner.
//
// Hver mutasjon på products / product_images / product_inventory /
// product_economics / bundles MÅ invalidere `storefront-list-cache`
// (jf. `replit.md`-gotcha "Cache Invalidation"). Tidligere måtte hver
// route huske å kalle `invalidateStorefrontProductsCache()` selv —
// det er en gotcha i seg selv (Task #1883 Steg 6: `intelligence.ts:129`
// glemte kallet).
//
// `withCacheInvalidation(scope, fn)` pakker inn mutasjonen og kaller
// riktig invalidator etter at `fn` har resolvert (commit). Hvis `fn`
// kaster (rollback) hopper vi over invalideringen — vi vil ikke
// invalidere cachen for en mutasjon som aldri commitet. Scope-strengene
// er typed enum slik at lint-scriptet (`scripts/lint-cache-
// invalidation.mjs`) kan flagge ukjente verdier.
//
// I dev/test kaster helperen hvis scope er ukjent — det er en
// programmeringsfeil og bør fanges tidlig. I prod faller vi tilbake
// til en error-log + best-effort full invalidering så ikke en typo i
// scope-strengen tar ned admin-trafikken.

import { invalidateStorefrontProductsCache } from "../storage/storefront";
import { logger } from "../logger";

const TAG = "CacheInvalidation";

// Skopene som kan invalidere `storefront-list-cache` (joinen + bilder
// + rating). Alt admin gjør på katalog-siden ender opp her — derfor
// rommer enum-en både kildetabellen og funksjonelle skoper.
//
// Per-produkt-skop er reservert for fremtidig finkornet caching
// (`storefront-product:<slug>`). Inntil videre er det aliassert til
// full invalidering — kontrakten er stabil for kallere.
export type CacheScope =
  | "products"
  | "product-images"
  | "inventory"
  | "economics"
  | "bundles"
  | "storefront-list"
  | "inventory-low-stock"
  // Task #1944 — B2B-prislister. CRUD på price_lists / price_list_items /
  // price_list_assignments påvirker hvilken pris en gitt kunde får ved
  // checkout, manuell ordre og fornyelse. Storefront-listen leser ikke
  // prislister direkte, men resolver dem ved request-tid — dermed er
  // invalideringen først og fremst for å invalidere admin-react-query-
  // cache via samme stikk. Aliaset til `storefront-list` for nå (inntil
  // vi får en separat per-kunde-pris-cache).
  | "price-lists"
  | { kind: "storefront-product"; slug: string };

const STRING_SCOPES = new Set([
  "products",
  "product-images",
  "inventory",
  "economics",
  "bundles",
  "storefront-list",
  "inventory-low-stock",
  "price-lists",
]);

function scopeKey(scope: CacheScope): string {
  return typeof scope === "string" ? scope : scope.kind;
}

function isKnownScope(scope: CacheScope): boolean {
  if (typeof scope === "string") return STRING_SCOPES.has(scope);
  return scope.kind === "storefront-product" && typeof scope.slug === "string" && scope.slug.length > 0;
}

function applyScope(scope: CacheScope): void {
  const key = scopeKey(scope);
  switch (key) {
    case "products":
    case "product-images":
    case "inventory":
    case "economics":
    case "bundles":
    case "storefront-list":
    case "storefront-product":
    case "price-lists":
      // Alle disse påvirker storefront-listen. Per-produkt-cache er
      // ennå ikke separat — vi clearer hele listen, samme som
      // eksisterende kallere gjorde manuelt før Task #1883.
      invalidateStorefrontProductsCache();
      break;
    case "inventory-low-stock":
      // Lavt-lager-snapshotet (PulseToppen) er recomputed pr. request
      // i dag, men vi bevarer scope-en så vi kan koble på en
      // dedikert cache senere uten å endre kall-stedene.
      break;
    default:
      logger.error(TAG, `unknown scope at apply time: ${key}`);
  }
}

export async function withCacheInvalidation<T>(
  scope: CacheScope | CacheScope[],
  fn: () => Promise<T>,
): Promise<T> {
  const scopes = Array.isArray(scope) ? scope : [scope];

  for (const s of scopes) {
    if (!isKnownScope(s)) {
      const msg = `withCacheInvalidation: ukjent scope '${scopeKey(s)}'`;
      // I dev/test kaster vi for å fange typoer tidlig. I prod logger
      // vi og fortsetter — vi vil ikke ta ned admin-trafikken pga
      // en feilskrevet scope-streng.
      if (process.env.NODE_ENV !== "production") {
        throw new Error(msg);
      }
      logger.error(TAG, msg);
    }
  }

  const result = await fn();

  // Hver scope kan invalidere uavhengig — feil i én må ikke hindre
  // de andre. Logges bare; mutasjonen er allerede committed.
  for (const s of scopes) {
    try {
      applyScope(s);
    } catch (err) {
      logger.error(TAG, "applyScope failed", { scope: scopeKey(s), err: String(err) });
    }
  }

  return result;
}

// Synkron variant for kallere som ikke kjører en async mutasjon (f.eks.
// in-process side-effekter etter en commit). Sjelden brukt; foretrekk
// `withCacheInvalidation` slik at scope og mutasjon er kolokalisert.
export function invalidateScopes(scope: CacheScope | CacheScope[]): void {
  const scopes = Array.isArray(scope) ? scope : [scope];
  for (const s of scopes) {
    if (!isKnownScope(s)) {
      const msg = `invalidateScopes: ukjent scope '${scopeKey(s)}'`;
      if (process.env.NODE_ENV !== "production") throw new Error(msg);
      logger.error(TAG, msg);
      continue;
    }
    try {
      applyScope(s);
    } catch (err) {
      logger.error(TAG, "applyScope failed", { scope: scopeKey(s), err: String(err) });
    }
  }
}
