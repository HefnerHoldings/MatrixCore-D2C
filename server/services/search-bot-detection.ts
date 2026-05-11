// Task #2016 (SS-6) — Bot-deteksjon for søk via SharedCache sliding-
// window. Logikk:
//   1) Per visitorHash holder vi et 5-min vindu med Set<queryNorm>.
//   2) Når vindu-størrelsen > 50 unike spørringer, persisteres en
//      rad i `search_bot_flags` (UPSERT på visitorHash+frontId).
//   3) `isVisitorFlagged()` slår opp i samme cache (eller DB-fallback)
//      og kan brukes av tracking-routen til å markere events med
//      `bot_flagged = TRUE`.
//
// Vi bruker SharedCache slik at flagging er konsistent på tvers av
// noder (botten ville ellers kunne hoppe mellom noder for å unngå
// terskelen). Lokal in-memory-Map holder vinduet (TTL 5 min).
import { SharedCache } from "../cache/shared-cache";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { ensureSearchAbExperimentsTable } from "./search-ab-experiments";

const TAG = "SearchBotDetection";

const WINDOW_MS = 5 * 60_000;
export const BOT_QUERY_THRESHOLD = 50;

interface WindowState {
  windowStart: number;
  queries: Set<string>;
  flagged: boolean;
}

// Per-prosess vindu (ikke delt — det er bevisst, hvert vindu er kort).
const windows = new Map<string, WindowState>();

// SharedCache holder bare flagg-status (true når bot er kjent), men
// gir cross-process-konsistens via Postgres NOTIFY.
const flagCache = new SharedCache<boolean>({
  name: "search-bot-flags",
  channel: "search_bot_flags",
  ttlMs: 30 * 60_000, // 30 min — botten må stille seg igjen for å bli un-flagged
});

function cacheKey(visitorHash: string, frontId: string | null): string {
  return `${frontId ?? "_"}|${visitorHash}`;
}

export function _resetBotDetectionForTests(): void {
  windows.clear();
}

/**
 * Registrer en søke-spørring fra en visitor. Returnerer `true` hvis
 * visitor er (nylig blitt) flagget som bot.
 */
export async function recordSearchAndCheckBot(
  visitorHash: string,
  frontId: string | null,
  queryNorm: string,
): Promise<boolean> {
  if (!visitorHash) return false;
  const key = cacheKey(visitorHash, frontId);
  const cached = flagCache.get(key);
  if (cached === true) return true;

  const now = Date.now();
  let state = windows.get(key);
  if (!state || now - state.windowStart > WINDOW_MS) {
    state = { windowStart: now, queries: new Set(), flagged: false };
    windows.set(key, state);
  }
  state.queries.add(queryNorm);
  if (!state.flagged && state.queries.size > BOT_QUERY_THRESHOLD) {
    state.flagged = true;
    flagCache.set(key, true);
    // Persistér til DB — UPSERT-sql (vi har unique-index på
    // (visitor_hash, COALESCE(front_id,''))).
    try {
      await ensureSearchAbExperimentsTable();
      await db.execute(sql`
        INSERT INTO search_bot_flags
          (front_id, visitor_hash, unique_query_count, window_started_at, reason, first_flagged_at, last_seen_at)
        VALUES
          (${frontId}, ${visitorHash}, ${state.queries.size}, ${new Date(state.windowStart)}, 'query_burst', NOW(), NOW())
        ON CONFLICT (visitor_hash, COALESCE(front_id,'')) DO UPDATE SET
          unique_query_count = GREATEST(search_bot_flags.unique_query_count, EXCLUDED.unique_query_count),
          last_seen_at = NOW()
      `);
      // Kringkast via SharedCache så andre noder umiddelbart vet det.
      flagCache.invalidate(key);
      flagCache.set(key, true);
      logger.info(TAG, "visitor flagged as bot", {
        visitorHash: visitorHash.slice(0, 8) + "...",
        frontId,
        uniqueQueries: state.queries.size,
      });
    } catch (err) {
      logger.warn(TAG, "persist bot flag failed", { err: String(err) });
    }
    return true;
  }
  return state.flagged;
}

/**
 * Sjekk om en visitor allerede er flagget — uten å registrere ny
 * query. Brukes f.eks. ved hver `search`-request slik at vi kan
 * slippe re-rank/AB-tildeling for kjente bots (de skal aldri telle
 * mot eksperiment-statistikken).
 */
export async function isVisitorFlaggedAsBot(
  visitorHash: string,
  frontId: string | null,
): Promise<boolean> {
  if (!visitorHash) return false;
  const key = cacheKey(visitorHash, frontId);
  const cached = flagCache.get(key);
  if (cached === true) return true;
  // DB-fallback (cold cache) — én rask lookup.
  try {
    const r = await db.execute<{ flagged: boolean }>(sql`
      SELECT TRUE AS flagged FROM search_bot_flags
        WHERE visitor_hash = ${visitorHash}
          AND COALESCE(front_id,'') = COALESCE(${frontId},'')
        LIMIT 1
    `);
    const found = r.rows.length > 0;
    if (found) flagCache.set(key, true);
    return found;
  } catch {
    return false;
  }
}
