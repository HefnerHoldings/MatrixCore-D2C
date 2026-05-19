// Task #2444 (G.MVP-1) — Typesense-søk-adapter.
//
// Wrapper rundt `typesenseRequest` som mapper en storefront-query til
// Typesense-`/collections/.../documents/search`-kallet og normaliserer
// svaret til samme `SearchProductHit`-form som Postgres-FTS-grenen.
//
// Når Typesense er konfigurert (env `TYPESENSE_HOST` + `TYPESENSE_API_KEY`)
// brukes denne grenen først. Ellers faller `storefront-search-service`
// tilbake til Postgres-FTS som før.
//
// Typesense har ingen innebygd "did you mean"-respons. Vi utleder
// `correctedQuery` ved å sammenligne queryen med første treffs
// `highlight.matched_tokens`: når et token ble erstattet (typo-tolerant
// match) returnerer vi det korrigerte tokenet som forslag.

import { logger } from "../../logger";
import { isTypesenseEnabled, tenantIndexName, typesenseRequest } from "./typesense-client";

const TAG = "TypesenseSearch";

export interface TypesenseSearchHit {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  image_url: string | null;
  price_ore: number | null;
  rank: number;
}

export interface TypesenseSearchResult {
  hits: TypesenseSearchHit[];
  totalCount: number;
  hadTypoCorrection: boolean;
  correctedQuery: string | null;
}

interface TypesenseHitDoc {
  id?: string;
  slug?: string;
  name?: string;
  description?: string | null;
  image_url?: string | null;
  price_ore?: number | null;
}

interface TypesenseRawHit {
  document?: TypesenseHitDoc;
  highlights?: Array<{
    field?: string;
    matched_tokens?: unknown[];
    snippet?: string;
  }>;
  text_match?: number;
  text_match_info?: {
    num_typos?: number;
    typo_prefix_score?: number;
  };
}

interface TypesenseSearchResponse {
  hits?: TypesenseRawHit[];
  found?: number;
  request_params?: { q?: string };
}

export interface TypesenseSearchOpts {
  tenantId: string | null;
  query: string;
  limit: number;
  offset: number;
  /** Task #2459 — filter Typesense-treff til ett kategori-slug. */
  categorySlug?: string | null;
}

/**
 * Utfør et Typesense-søk mot tenant-products-collection. Returnerer
 * `null` når Typesense ikke er konfigurert eller kallet feilet — caller
 * skal da falle tilbake til Postgres-FTS-grenen.
 */
export async function searchProductsViaTypesense(
  opts: TypesenseSearchOpts,
): Promise<TypesenseSearchResult | null> {
  if (!isTypesenseEnabled()) return null;
  const indexName = tenantIndexName(opts.tenantId, "products");
  // num_typos: 1 for korte queries, 2 ellers (matcher G-spec).
  const numTypos = opts.query.length < 4 ? 1 : 2;
  const page = Math.max(1, Math.floor(opts.offset / opts.limit) + 1);
  const params = new URLSearchParams({
    q: opts.query,
    query_by: "name,description,tags",
    query_by_weights: "5,2,3",
    num_typos: String(numTypos),
    per_page: String(opts.limit),
    page: String(page),
    highlight_full_fields: "name",
    prioritize_token_position: "true",
    sort_by: "_text_match:desc,popularity_score:desc",
  });
  // Task #2459 — propager kategori-filter til Typesense slik at
  // kategori-filtrerte søk også får typo-toleranse og "Mente du …?".
  const categorySlug = typeof opts.categorySlug === "string" && opts.categorySlug.trim()
    ? opts.categorySlug.trim().toLowerCase()
    : null;
  if (categorySlug) {
    // Escape backticks i slug for å unngå filter-injection.
    const safeSlug = categorySlug.replace(/`/g, "");
    params.set("filter_by", `category_slugs:=\`${safeSlug}\``);
  }
  const path = `/collections/${encodeURIComponent(indexName)}/documents/search?${params.toString()}`;
  const res = await typesenseRequest<TypesenseSearchResponse>("GET", path);
  if (!res.ok || !res.data) {
    if (res.error && res.error !== "typesense_not_configured") {
      logger.warn(TAG, "search feilet", { error: res.error, status: res.status });
    }
    return null;
  }
  const data = res.data;
  const rawHits = Array.isArray(data.hits) ? data.hits : [];
  const hits: TypesenseSearchHit[] = [];
  let hadTypoCorrection = false;
  let correctedQuery: string | null = null;
  for (const h of rawHits) {
    const doc = h.document ?? {};
    if (!doc.id || !doc.slug || !doc.name) continue;
    const numTyposMade = h.text_match_info?.num_typos ?? 0;
    if (numTyposMade > 0) hadTypoCorrection = true;
    hits.push({
      id: String(doc.id),
      slug: String(doc.slug),
      name: String(doc.name),
      description: doc.description ?? null,
      image_url: doc.image_url ?? null,
      price_ore: typeof doc.price_ore === "number" ? doc.price_ore : null,
      rank: typeof h.text_match === "number" ? h.text_match : 0,
    });
  }
  // Utled korrigert spørring fra første treffs name-highlight: hvis
  // matched_tokens skiller seg fra original, vis dem som forslag.
  if (hadTypoCorrection && rawHits.length > 0) {
    const firstHl = rawHits[0]?.highlights?.find((x) => x.field === "name");
    const tokens = Array.isArray(firstHl?.matched_tokens) ? firstHl!.matched_tokens : [];
    const matched = tokens
      .filter((t): t is string => typeof t === "string")
      .map((t) => t.toLowerCase());
    if (matched.length > 0) {
      const queryLc = opts.query.toLowerCase();
      const corrected = matched.filter((t) => !queryLc.includes(t));
      if (corrected.length > 0) {
        correctedQuery = corrected.slice(0, 3).join(" ");
      }
    }
  }
  return {
    hits,
    totalCount: typeof data.found === "number" ? data.found : hits.length,
    hadTypoCorrection,
    correctedQuery,
  };
}
