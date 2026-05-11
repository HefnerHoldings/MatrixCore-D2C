// Task #2016 (SS-6) — "Trending nå"-widget.
//
// Topp 5 søke-spørringer siste 24 timer, gruppert på `query_norm`,
// med 5-minutters cache via SharedCache (cross-process).
//
// Bots filtreres bort (rader med `bot_flagged = TRUE`). Spørringen er
// front-scopet — hver front får sine egne trending queries.
import { SharedCache } from "../cache/shared-cache";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { ensureSearchAnalyticsEventsTable } from "./search-analytics-events-ensure";

const TAG = "SearchTrending";
const TRENDING_LIMIT = 5;
const CACHE_TTL_MS = 5 * 60_000;

export interface TrendingQuery {
  queryNorm: string;
  queryText: string;
  searches: number;
}

const cache = new SharedCache<TrendingQuery[]>({
  name: "search-trending",
  channel: "search_trending",
  ttlMs: CACHE_TTL_MS,
});

export function invalidateTrendingCache(): void {
  cache.invalidate();
}

export async function getTrendingSearchQueries(opts: {
  frontId: string | null;
  limit?: number;
}): Promise<TrendingQuery[]> {
  const limit = Math.max(1, Math.min(20, opts.limit ?? TRENDING_LIMIT));
  const key = `${opts.frontId ?? "_"}:${limit}`;
  const cached = cache.get(key);
  if (cached) return cached;
  await ensureSearchAnalyticsEventsTable();
  try {
    const r = await db.execute<{ query_norm: string; query_text: string; searches: number }>(sql`
      SELECT query_norm,
             (ARRAY_AGG(query_text ORDER BY created_at DESC))[1] AS query_text,
             COUNT(*)::int AS searches
        FROM search_analytics_events
        WHERE event_name = 'search_performed'
          AND created_at >= NOW() - INTERVAL '24 hours'
          AND COALESCE(bot_flagged, FALSE) = FALSE
          AND query_norm IS NOT NULL
          AND length(query_norm) >= 2
          ${opts.frontId ? sql`AND front_id = ${opts.frontId}` : sql``}
        GROUP BY query_norm
        ORDER BY searches DESC
        LIMIT ${limit}
    `);
    const out: TrendingQuery[] = r.rows.map((row) => ({
      queryNorm: String(row.query_norm),
      queryText: String(row.query_text ?? row.query_norm),
      searches: Number(row.searches ?? 0),
    }));
    cache.set(key, out);
    return out;
  } catch (err) {
    logger.warn(TAG, "trending query failed", { err: String(err) });
    return [];
  }
}
