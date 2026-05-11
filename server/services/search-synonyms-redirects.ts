// Task #2013 (SS-3) — Synonymer + redirects for storefront-søk.
//
// Holder en cachet liste av synonym-grupper og redirects per front,
// invalideres via SharedCache pub/sub (samme mønster som
// storefront-list-cache). Eksponerer:
//
//   - expandQueryWithSynonyms(norm, frontId) — en ekspandert tsquery-
//     streng (`a | b | c`) klar for `to_tsquery('norwegian', …)`.
//     Returnerer `null` hvis ingen synonym-treff (caller faller tilbake
//     til `plainto_tsquery`).
//
//   - findRedirect(norm, frontId) — første matchende redirect (front-
//     spesifikk vinner over global; exact vinner over prefix).
//
//   - invalidateSearchContentCache() — kalles fra admin-CRUD etter
//     mutasjon.

import { sql, and, eq, isNull, or } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { SharedCache } from "../cache/shared-cache";
import {
  searchSynonyms,
  searchRedirects,
  type SearchSynonym,
  type SearchRedirect,
} from "@shared/schema";

const TAG = "SearchSynRed";

export interface SearchContentSnapshot {
  synonyms: SearchSynonym[];
  redirects: SearchRedirect[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;

const snapshotCache = new SharedCache<SearchContentSnapshot>({
  name: "search-synonyms-redirects",
  channel: "search-synonyms-redirects:invalidate",
  ttlMs: CACHE_TTL_MS,
});

let ensurePromise: Promise<void> | null = null;

export async function ensureSearchSynonymRedirectTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS search_synonyms (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          terms TEXT[] NOT NULL DEFAULT '{}'::text[],
          note TEXT,
          updated_by VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_synonyms_front_idx ON search_synonyms (front_id)`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS search_redirects (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          query_norm TEXT NOT NULL,
          target_url TEXT NOT NULL,
          match_mode TEXT NOT NULL DEFAULT 'exact',
          note TEXT,
          updated_by VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_redirects_front_idx ON search_redirects (front_id)`);
      // Det gamle index-navnet `search_redirects_front_query_uq` ble
      // tidligere opprettet både fra Drizzle (uten COALESCE — dvs.
      // (front_id, query_norm) der NULL != NULL) og fra denne ensure-
      // SQL-en (med COALESCE). For å garantere COALESCE-semantikk
      // (en global redirect pr. queryNorm) dropper vi det gamle
      // navnet og oppretter et nytt med entydig navn.
      await db.execute(sql`DROP INDEX IF EXISTS search_redirects_front_query_uq`);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS search_redirects_front_query_coalesce_uq
          ON search_redirects (COALESCE(front_id, ''), query_norm)
      `);
    } catch (err) {
      logger.error(TAG, "ensure tables failed", { err: String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}

function cacheKey(frontId: string | null): string {
  return frontId ? `front:${frontId}` : "global";
}

async function loadSnapshot(frontId: string | null): Promise<SearchContentSnapshot> {
  await ensureSearchSynonymRedirectTables();
  const synFilter = frontId
    ? or(isNull(searchSynonyms.frontId), eq(searchSynonyms.frontId, frontId))
    : isNull(searchSynonyms.frontId);
  const redFilter = frontId
    ? or(isNull(searchRedirects.frontId), eq(searchRedirects.frontId, frontId))
    : isNull(searchRedirects.frontId);
  const [synonyms, redirects] = await Promise.all([
    db.select().from(searchSynonyms).where(synFilter),
    db.select().from(searchRedirects).where(redFilter),
  ]);
  return { synonyms, redirects };
}

export async function getSearchContentSnapshot(frontId: string | null): Promise<SearchContentSnapshot> {
  const key = cacheKey(frontId);
  const cached = snapshotCache.get(key);
  if (cached) return cached;
  const snap = await loadSnapshot(frontId);
  snapshotCache.set(key, snap);
  return snap;
}

export function invalidateSearchContentCache(): void {
  snapshotCache.invalidate();
}

// ---------------------------------------------------------------------
// Query-ekspansjon
// ---------------------------------------------------------------------

function normalizeTerm(t: string): string {
  return t.trim().toLowerCase();
}

/**
 * Bygger en ekspandert tsquery-streng (`a | b | c`) basert på synonym-
 * gruppene som matcher noen av tokenene i `norm`. Hvis ingen grupper
 * matcher returneres `null` (caller faller tilbake til
 * `plainto_tsquery`).
 *
 * Tokens er splittet på whitespace; hver token sjekkes mot hver gruppe.
 * Alle ord i gruppen ORes inn. For å holde tsquery enkel og trygg
 * (kun alfanumeriske termer) sanitizer vi termer med kun
 * [a-z0-9æøå-]-tegn — dropper ellers termen.
 */
export function buildSynonymExpansion(
  norm: string,
  snapshot: SearchContentSnapshot,
): string | null {
  const tokens = norm.split(/\s+/).map(normalizeTerm).filter(Boolean);
  if (tokens.length === 0) return null;
  const safe = (s: string) => /^[a-z0-9æøå-]+$/.test(s);

  const groupMap = snapshot.synonyms.map((row) => {
    const terms = (row.terms ?? []).map(normalizeTerm).filter(Boolean);
    return new Set(terms);
  });

  let expanded = false;
  const orClauses: string[] = [];
  for (const tok of tokens) {
    const expansions = new Set<string>();
    if (safe(tok)) expansions.add(tok);
    for (const grp of groupMap) {
      if (grp.has(tok)) {
        for (const t of grp) {
          if (safe(t)) {
            if (!expansions.has(t)) expanded = true;
            expansions.add(t);
          }
        }
      }
    }
    if (expansions.size === 0) continue;
    const parts = Array.from(expansions);
    orClauses.push(parts.length === 1 ? parts[0] : `(${parts.join(" | ")})`);
  }
  if (!expanded) return null;
  if (orClauses.length === 0) return null;
  return orClauses.join(" & ");
}

// ---------------------------------------------------------------------
// Redirect-lookup
// ---------------------------------------------------------------------

export interface RedirectMatch {
  url: string;
  matchedBy: "exact" | "prefix";
  redirectId: string;
}

export function findRedirectInSnapshot(
  norm: string,
  snapshot: SearchContentSnapshot,
  frontId: string | null,
): RedirectMatch | null {
  const lower = norm.toLowerCase();
  // Front-spesifikk vinner over global; exact vinner over prefix.
  const sorted = [...snapshot.redirects].sort((a, b) => {
    const aFront = a.frontId === frontId ? 0 : 1;
    const bFront = b.frontId === frontId ? 0 : 1;
    if (aFront !== bFront) return aFront - bFront;
    const aMode = a.matchMode === "exact" ? 0 : 1;
    const bMode = b.matchMode === "exact" ? 0 : 1;
    if (aMode !== bMode) return aMode - bMode;
    // Lengre prefix vinner over kortere.
    return b.queryNorm.length - a.queryNorm.length;
  });
  for (const r of sorted) {
    const q = r.queryNorm.toLowerCase();
    if (r.matchMode === "exact" && lower === q) {
      return { url: r.targetUrl, matchedBy: "exact", redirectId: r.id };
    }
    if (r.matchMode === "prefix" && lower.startsWith(q)) {
      return { url: r.targetUrl, matchedBy: "prefix", redirectId: r.id };
    }
  }
  return null;
}

// Convenience helpers for callers som ikke har snapshotet ennå.
export async function expandQueryWithSynonyms(
  norm: string,
  frontId: string | null,
): Promise<string | null> {
  const snap = await getSearchContentSnapshot(frontId);
  return buildSynonymExpansion(norm, snap);
}

export async function findRedirect(
  norm: string,
  frontId: string | null,
): Promise<RedirectMatch | null> {
  const snap = await getSearchContentSnapshot(frontId);
  return findRedirectInSnapshot(norm, snap, frontId);
}

export const _testInternals = {
  buildSynonymExpansion,
  findRedirectInSnapshot,
  loadSnapshot,
  snapshotCache,
  cacheKey,
};
