// Task #2011 (SS-1) — Søke-tjeneste for storefront-fronten.
//
// Bytter ut klient-side substring-matching (gamle Sok.tsx) med ekte
// Postgres FTS:
//   1) Eksakt/stem-match via `plainto_tsquery('norwegian', q)` mot
//      `products.search_vector` (vektet A=name/B=description/C=search_terms).
//      Resultatene rankes med `ts_rank_cd` slik at A-treff alltid kommer
//      foran B/C-treff.
//   2) Fuzzy/typo-fall-back via `word_similarity()`-trigram på `name`
//      når FTS gir 0 treff (mens query er ≥ 2 tegn). Dette dekker
//      `solbtille` → `solbriller`, `vitemin` → `vitamin`. Terskel 0.2
//      er bevisst lav; eksperimenter viser at 0.3 sluker reelle typos.
//   3) Suggest: blander topp produktnavn (FTS prefix) + topp populære
//      `query_norm` fra `search_analytics_events`. Returnerer maks 5
//      forslag (krav i task-spec).
//
// `frontId`-param er forberedt for multi-front-isolering. Produkt-
// katalogen er DELT på tvers av fronter i nåværende skjema (ingen
// `front_id` på products), så filtreringen er pr. nå no-op for
// produkt-treffene; vi tar imot parameteren for kontrakt-stabilitet.
// Suggest-spørringer fra `search_analytics_events` ER front-scopet.
//
// `categorySlug`-filteret joiner mot `product_category_assignments`
// → `product_categories` (én SQL — ikke N+1).
import { randomUUID } from "node:crypto";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { ensureStorefrontSearchInfra } from "./storefront-search-ensure";
import { ensureSearchAnalyticsEventsTable } from "./search-analytics-events-ensure";
import { logger } from "../logger";
import { createRateLimitNamespace } from "./rate-limit-bucket";
import {
  getSearchContentSnapshot,
  buildSynonymExpansion,
  findRedirectInSnapshot,
  type RedirectMatch,
} from "./search-synonyms-redirects";
import { resolveAbAssignment, type AbAssignment } from "./search-ab-experiments";
import { getSearchRankingBaseline } from "./search-ranking-baseline";
import {
  buildPersonalizationContext,
  applyPersonalizationRerank,
} from "./search-personalization";
import { isVisitorFlaggedAsBot } from "./search-bot-detection";
import { applyMerchandisingRules } from "./search/merchandising";
import { searchProductsViaTypesense } from "./search/typesense-search";
import { isTypesenseEnabled } from "./search/typesense-client";

const TAG = "StorefrontSearch";

// ---------------------------------------------------------------------
// Kontrakt — matcher SS-1-spec ({ products, tookMs, hadTypoCorrection,
// totalCount }) slik at SS-2-klienten kan bygge UI direkte mot.
// ---------------------------------------------------------------------

export interface SearchProductHit {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  priceMinor: number | null;
  rank: number;
  matchKind: "fts" | "trigram";
}

export interface SearchResult {
  query: string;
  /** Task #2014 (SS-4) — server-tildelt UUID som binder søke-økten. */
  queryId: string;
  products: SearchProductHit[];
  totalCount: number;
  tookMs: number;
  hadTypoCorrection: boolean;
  /** Hvis satt: caller bør 302-redirecte i stedet for å vise produkter. */
  redirect?: { url: string; matchedBy: "exact" | "prefix" } | null;
  /** True hvis FTS-queryen ble ekspandert via synonym-grupper. */
  hadSynonymExpansion?: boolean;
  /** "Mente du …?"-forslag når søke-motoren korrigerte queryen (Task #2444). */
  correctedQuery?: string | null;
  /** Task #2016 (SS-6) — personaliserings- og AB-meta. */
  personalization?: SearchPersonalizationMeta;
}

export interface SearchSuggestion {
  kind: "product" | "query";
  text: string;
  slug: string | null;
}

const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;
const SUGGEST_MAX = 5;
const TRGM_THRESHOLD = 0.2;

// ---------------------------------------------------------------------
// Normalisering — lowercase + diakritikk-stripping (NFD + fjern
// combining marks). Bevarer norske bokstaver æøå (de er enkelt-
// codepoints og påvirkes ikke av NFD).
// ---------------------------------------------------------------------
function stripDiacritics(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Normaliser query: trim → lowercase → strip diakritikk. Returnerer
 * `null` for tomme/for-korte/for-lange strenger så caller kan
 * kortslutte til 0 treff uten å treffe DB.
 */
export function prepareSearchQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length < 2) return null;
  if (trimmed.length > 256) return null;
  return stripDiacritics(trimmed.toLowerCase());
}

interface ProductRow extends Record<string, unknown> {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  image_url: string | null;
  price_ore: number | null;
  rank: number;
}

interface SearchOpts {
  query: string;
  limit?: number;
  offset?: number;
  /** Filtrerer treff til produkter koblet til denne fronten via `front_products`. */
  frontId?: string | null;
  /** Tenant for Typesense-collection-oppslag (Task #2444). */
  tenantId?: string | null;
  /** Filtrer treff til ett kategori-slug. */
  categorySlug?: string | null;
  // Task #2016 (SS-6) — personalisering + AB-test.
  visitorHash?: string | null;
  customerId?: string | null;
}

// Task #2016 (SS-6) — utvidet kontrakt: viser om resultatet ble re-rangert
// og hvilken AB-variant kunden eventuelt traff.
export interface SearchPersonalizationMeta {
  personalized: boolean;
  abVariant: string | null;
  abExperimentId: string | null;
  // Task #2173 — kilde-id (eller "rolled_out") når personaliseringen
  // brukte en rolled-out baseline fra et auto-stoppet eksperiment.
  rankingBaseline?: string;
}

/**
 * Hovedsøk: FTS først, trigram fall-back ved 0 FTS-treff.
 */
export async function searchStorefrontProducts(opts: SearchOpts): Promise<SearchResult> {
  const start = Date.now();
  const query = prepareSearchQuery(opts.query);
  const limit = Math.max(1, Math.min(MAX_LIMIT, opts.limit ?? DEFAULT_LIMIT));
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  const categorySlug = typeof opts.categorySlug === "string" && opts.categorySlug.trim()
    ? opts.categorySlug.trim().toLowerCase()
    : null;
  const frontId = typeof opts.frontId === "string" && opts.frontId.trim()
    ? opts.frontId.trim()
    : null;

  // Task #2014 (SS-4) — generér queryId tidlig så også tomme/for-korte
  // søk får en stabil id (klienten kan logge "search_abandoned" uten
  // resultat-rendering).
  const queryId = randomUUID();

  if (!query) {
    return {
      query: typeof opts.query === "string" ? opts.query : "",
      queryId,
      products: [],
      totalCount: 0,
      tookMs: Date.now() - start,
      hadTypoCorrection: false,
      redirect: null,
      hadSynonymExpansion: false,
    };
  }

  await ensureStorefrontSearchInfra();

  // Steg 0 — Sjekk redirect først. Hvis admin har konfigurert at
  // "tan oil" skal sende kunden rett til en sol-kategori, kortslutter
  // vi resultatlisten her. Synonym-snapshotet hentes uansett (samme
  // cache) og brukes til ekspansjon hvis det ikke matcher en redirect.
  let redirectMatch: RedirectMatch | null = null;
  let synonymExpansion: string | null = null;
  try {
    const snapshot = await getSearchContentSnapshot(frontId);
    redirectMatch = findRedirectInSnapshot(query, snapshot, frontId);
    if (redirectMatch) {
      return {
        query,
        queryId,
        products: [],
        totalCount: 0,
        tookMs: Date.now() - start,
        hadTypoCorrection: false,
        redirect: { url: redirectMatch.url, matchedBy: redirectMatch.matchedBy },
        hadSynonymExpansion: false,
      };
    }
    synonymExpansion = buildSynonymExpansion(query, snapshot);
  } catch (err) {
    logger.warn(TAG, "synonym/redirect snapshot feilet — fortsetter uten", { err: String(err) });
  }

  // Task #2444 (G.MVP-1) — Typesense-grenen. Når Typesense er
  // konfigurert, prøv den først. Fall tilbake til Postgres-FTS ved
  // tom respons eller feil, slik at storefront aldri 500-er. Vi
  // kjører kun Typesense-grenen når category-filteret er av — kategori-
  // matching skjer fortsatt mot Postgres for å gjenbruke FTS-grenens
  // join-logikk og slippe duplisert filter-kode i denne MVP-en.
  if (isTypesenseEnabled() && !categorySlug) {
    try {
      const ts = await searchProductsViaTypesense({
        tenantId: opts.tenantId ?? null,
        query: synonymExpansion ?? query,
        limit,
        offset,
      });
      if (ts && ts.hits.length > 0) {
        let products: SearchProductHit[] = ts.hits.map((h) => ({
          id: h.id,
          slug: h.slug,
          name: h.name,
          description: h.description,
          imageUrl: h.image_url,
          priceMinor: h.price_ore,
          rank: h.rank,
          matchKind: ts.hadTypoCorrection ? "trigram" : "fts",
        }));
        const personalization = await maybeRerankAndAssign(products, opts, frontId);
        products = personalization.products;
        const merch = await applyMerchandisingRules(products, { frontId, queryNorm: query });
        products = merch.products;
        return {
          query,
          queryId,
          products,
          totalCount: ts.totalCount,
          tookMs: Date.now() - start,
          hadTypoCorrection: ts.hadTypoCorrection,
          redirect: null,
          hadSynonymExpansion: synonymExpansion !== null,
          correctedQuery: ts.correctedQuery,
          personalization: personalization.meta,
        };
      }
    } catch (err) {
      logger.warn(TAG, "Typesense-grenen feilet — faller tilbake til FTS", { err: String(err) });
    }
  }

  // Felles JOIN-fragmenter — gjenbrukes på tvers av FTS, trigram og
  // COUNT-spørringene slik at filtrene er identiske i alle 4 spørringer.
  const categoryJoin = categorySlug
    ? sql`
        INNER JOIN product_category_assignments pca ON pca.product_id = p.id
        INNER JOIN product_categories pc ON pc.id = pca.category_id AND pc.slug = ${categorySlug}
      `
    : sql``;
  const frontJoin = frontId
    ? sql`INNER JOIN front_products fp ON fp.product_id = p.id AND fp.front_id = ${frontId}`
    : sql``;

  // Steg 1 — FTS via plainto_tsquery (parser splitter på whitespace
  // og strippper operatorer; trygt mot SQL-injeksjon i query-streng).
  // `LATERAL` for primær-bilde + nyeste pris-rad slik at vi unngår
  // N+1 og fortsatt får deterministisk én rad per produkt.
  // Hvis vi har synonym-ekspansjon: bygg tsquery med `to_tsquery` (lar
  // oss bruke OR mellom synonymer). Ellers `plainto_tsquery` som før
  // (parser splitter trygt på whitespace, strippper operatorer).
  const tsqExpr = synonymExpansion
    ? sql`to_tsquery('norwegian', ${synonymExpansion})`
    : sql`plainto_tsquery('norwegian', ${query})`;

  let rows: ProductRow[];
  try {
    const ftsResult = await db.execute<ProductRow>(sql`
      SELECT
        p.id,
        p.slug,
        p.name,
        p.description,
        img.url AS image_url,
        inv.price_ore AS price_ore,
        ts_rank_cd(p.search_vector, q.tsq) AS rank
      FROM products p
      CROSS JOIN (SELECT ${tsqExpr} AS tsq) q
      ${categoryJoin}
      ${frontJoin}
      LEFT JOIN LATERAL (
        SELECT url FROM product_images
        WHERE product_id = p.id
        ORDER BY is_primary DESC, sort_order ASC
        LIMIT 1
      ) img ON TRUE
      LEFT JOIN LATERAL (
        SELECT price_ore FROM product_inventory
        WHERE product_id = p.id AND price_ore IS NOT NULL
        ORDER BY updated_at DESC
        LIMIT 1
      ) inv ON TRUE
      WHERE p.status = 'active'
        AND p.search_vector @@ q.tsq
      ORDER BY rank DESC, p.updated_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `);
    rows = ftsResult.rows as ProductRow[];
  } catch (err) {
    logger.warn(TAG, "FTS-spørring feilet", { err: String(err) });
    rows = [];
  }

  if (rows.length > 0) {
    // Egen COUNT — uavhengig av paginering — slik at klienten kan vise
    // "X treff" og bygge sider selv om vi bare returnerer `limit` rader.
    let totalCount = rows.length;
    try {
      const countResult = await db.execute<{ c: number } & Record<string, unknown>>(sql`
        SELECT COUNT(*)::int AS c
        FROM products p
        CROSS JOIN (SELECT ${tsqExpr} AS tsq) q
        ${categoryJoin}
        ${frontJoin}
        WHERE p.status = 'active' AND p.search_vector @@ q.tsq
      `);
      totalCount = Number(countResult.rows[0]?.c ?? rows.length);
    } catch (err) {
      logger.warn(TAG, "FTS-count feilet, faller tilbake til page size", { err: String(err) });
    }
    let products = rows.map((r) => mapRow(r, "fts"));
    const personalization = await maybeRerankAndAssign(products, opts, frontId);
    products = personalization.products;
    const merch = await applyMerchandisingRules(products, { frontId, queryNorm: query });
    products = merch.products;
    return {
      query,
      queryId,
      products,
      totalCount,
      tookMs: Date.now() - start,
      hadTypoCorrection: false,
      redirect: null,
      hadSynonymExpansion: synonymExpansion !== null,
      personalization: personalization.meta,
    };
  }

  // Steg 2 — Trigram fall-back. word_similarity() returnerer 0..1; vi
  // setter 0.2 som minste-likhet og ranker desc.
  let trigramRows: ProductRow[];
  try {
    const trgmResult = await db.execute<ProductRow>(sql`
      SELECT
        p.id,
        p.slug,
        p.name,
        p.description,
        img.url AS image_url,
        inv.price_ore AS price_ore,
        word_similarity(${query}, p.name) AS rank
      FROM products p
      ${categoryJoin}
      ${frontJoin}
      LEFT JOIN LATERAL (
        SELECT url FROM product_images
        WHERE product_id = p.id
        ORDER BY is_primary DESC, sort_order ASC
        LIMIT 1
      ) img ON TRUE
      LEFT JOIN LATERAL (
        SELECT price_ore FROM product_inventory
        WHERE product_id = p.id AND price_ore IS NOT NULL
        ORDER BY updated_at DESC
        LIMIT 1
      ) inv ON TRUE
      WHERE p.status = 'active'
        AND word_similarity(${query}, p.name) >= ${TRGM_THRESHOLD}
      ORDER BY rank DESC, p.updated_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `);
    trigramRows = trgmResult.rows as ProductRow[];
  } catch (err) {
    logger.warn(TAG, "Trigram-spørring feilet", { err: String(err) });
    trigramRows = [];
  }

  let trigramTotal = trigramRows.length;
  if (trigramRows.length > 0) {
    try {
      const countResult = await db.execute<{ c: number } & Record<string, unknown>>(sql`
        SELECT COUNT(*)::int AS c
        FROM products p
        ${categoryJoin}
        ${frontJoin}
        WHERE p.status = 'active'
          AND word_similarity(${query}, p.name) >= ${TRGM_THRESHOLD}
      `);
      trigramTotal = Number(countResult.rows[0]?.c ?? trigramRows.length);
    } catch (err) {
      logger.warn(TAG, "Trigram-count feilet, faller tilbake til page size", { err: String(err) });
    }
  }

  let trigramProducts = trigramRows.map((r) => mapRow(r, "trigram"));
  const trigramPers = await maybeRerankAndAssign(trigramProducts, opts, frontId);
  trigramProducts = trigramPers.products;
  const trigramMerch = await applyMerchandisingRules(trigramProducts, { frontId, queryNorm: query });
  trigramProducts = trigramMerch.products;
  return {
    query,
    queryId,
    products: trigramProducts,
    totalCount: trigramTotal,
    tookMs: Date.now() - start,
    hadTypoCorrection: trigramRows.length > 0,
    redirect: null,
    hadSynonymExpansion: synonymExpansion !== null,
    personalization: trigramPers.meta,
  };
}

// Task #2016 (SS-6) — kjør personalisering + AB-tildeling samlet for
// både FTS- og trigram-grenen. Bots er ekskludert fra både re-rank og
// AB-tildeling slik at eksperiment-statistikken forblir ren.
async function maybeRerankAndAssign(
  products: SearchProductHit[],
  opts: SearchOpts,
  frontId: string | null,
): Promise<{ products: SearchProductHit[]; meta: SearchPersonalizationMeta }> {
  const meta: SearchPersonalizationMeta = {
    personalized: false,
    abVariant: null,
    abExperimentId: null,
  };
  if (products.length === 0) return { products, meta };
  const visitorHash = opts.visitorHash ?? null;
  const customerId = opts.customerId ?? null;

  // Kjente bots: returnér produkter uendret, ingen re-rank, ingen AB-tag.
  if (visitorHash) {
    try {
      const bot = await isVisitorFlaggedAsBot(visitorHash, frontId);
      if (bot) return { products, meta };
    } catch { /* degradér til normal flow */ }
  }

  let assignment: AbAssignment | null = null;
  if (visitorHash) {
    try {
      assignment = await resolveAbAssignment(frontId, visitorHash);
    } catch { assignment = null; }
  }
  if (assignment) {
    meta.abVariant = assignment.tag;
    meta.abExperimentId = assignment.experimentId;
  }
  // Personaliserings-vekt: AB-variant kan skru personalisering opp/ned.
  // `control` skal alltid være weights.personalized = 0 (ingen re-rank).
  // Task #2173 — visitors uten AB-tildeling bruker rolled-out baseline
  // (hvis et tidligere eksperiment ble auto-stoppet med rollout). Faller
  // tilbake til 0 (ingen re-rank) når ingen baseline er satt.
  let personalizedWeight: number;
  if (assignment) {
    personalizedWeight = assignment.variantKey === "control"
      ? 0
      : (assignment.weights.personalized ?? 1);
  } else {
    const baseline = await getSearchRankingBaseline(frontId);
    personalizedWeight = baseline?.personalized ?? 0;
    if (baseline && personalizedWeight > 0) {
      meta.rankingBaseline = baseline.sourceExperimentId ?? "rolled_out";
    }
  }
  if (personalizedWeight <= 0) return { products, meta };

  if (!visitorHash && !customerId) return { products, meta };
  try {
    const ctx = await buildPersonalizationContext({ customerId, visitorHash, frontId });
    const reranked = await applyPersonalizationRerank(products, ctx, {
      weightMultiplier: personalizedWeight,
    });
    if (reranked !== products) meta.personalized = true;
    return { products: reranked, meta };
  } catch {
    return { products, meta };
  }
}

function mapRow(r: ProductRow, matchKind: "fts" | "trigram"): SearchProductHit {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description ?? null,
    imageUrl: r.image_url ?? null,
    priceMinor: r.price_ore ?? null,
    rank: typeof r.rank === "number" ? r.rank : Number(r.rank ?? 0),
    matchKind,
  };
}

/**
 * Suggest: blander topp produkt-prefiks-treff + topp tidligere queries
 * (front-scopet). Returnerer maks 5 (kravet i SS-1-spec).
 */
export async function suggestStorefrontSearch(opts: {
  prefix: string;
  limit?: number;
  frontId?: string | null;
}): Promise<{ suggestions: SearchSuggestion[] }> {
  const prefix = prepareSearchQuery(opts.prefix);
  const limit = Math.max(1, Math.min(SUGGEST_MAX, opts.limit ?? SUGGEST_MAX));
  if (!prefix) return { suggestions: [] };

  await ensureStorefrontSearchInfra();
  await ensureSearchAnalyticsEventsTable();

  const half = Math.max(1, Math.ceil(limit / 2));

  // Produkt-suggestions: ILIKE-prefiks-match på (lowercased) navn.
  const prodResult = await db.execute<{ slug: string; name: string } & Record<string, unknown>>(sql`
    SELECT slug, name
    FROM products
    WHERE status = 'active'
      AND lower(name) ILIKE ${`${prefix}%`}
    ORDER BY name ASC
    LIMIT ${half}
  `);

  // Query-suggestions: tidligere `search_performed` med ≥ 2 hits totalt
  // (filtrerer bort tilfeldige typos), front-scopet hvis frontId satt.
  const frontFilter = opts.frontId
    ? sql`AND front_id = ${opts.frontId}`
    : sql``;
  const queryResult = await db.execute<{ query_norm: string } & Record<string, unknown>>(sql`
    SELECT query_norm
    FROM search_analytics_events
    WHERE event_name = 'search_performed'
      AND query_norm ILIKE ${`${prefix}%`}
      ${frontFilter}
    GROUP BY query_norm
    HAVING COUNT(*) >= 2
    ORDER BY COUNT(*) DESC
    LIMIT ${half}
  `);

  const suggestions: SearchSuggestion[] = [];
  for (const r of prodResult.rows) {
    suggestions.push({ kind: "product", text: r.name, slug: r.slug });
  }
  const seen = new Set(suggestions.map((s) => s.text.toLowerCase()));
  for (const r of queryResult.rows) {
    if (seen.has(r.query_norm)) continue;
    suggestions.push({ kind: "query", text: r.query_norm, slug: null });
    if (suggestions.length >= limit) break;
  }
  return { suggestions: suggestions.slice(0, limit) };
}

// ---------------------------------------------------------------------
// Rate-limit for /tracking/event (search_performed) — bruker det
// felles `rate-limit-bucket`-utilen (samme mønster som mcp-auth) slik
// at bucket-implementasjonen lever ÉN gang i kodebasen.
// ---------------------------------------------------------------------

const SEARCH_RL_LIMIT = 30;
const searchRl = createRateLimitNamespace("storefront-search-track");

export function checkSearchTrackRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  return searchRl.tick(key, SEARCH_RL_LIMIT);
}

export function _resetSearchRateLimitForTests(): void {
  searchRl.reset();
}
