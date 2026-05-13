// Task #2213 — Hourly snapshot av AI-cache-tellerne så vi kan vise
// historisk treff-rate som sparkline i `AiCacheHitRateCard`.
//
// Tellerne (`hitsL1`, `hitsL2`, `misses`) i
// `server/routes/admin-articles-suggestions.ts` er kumulative siden
// siste reset. Vi snapshotter dem som-er pluss `resetAt`; endepunktet
// computer per-time-deltas ved utlesning og oppdager reset (ny
// `resetAt` ⇒ baseline = 0). Snapshots eldre enn 7 dager slettes for å
// holde tabellen liten.

import { lt, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  aiSuggestionCacheSnapshots,
  AI_SUGGESTION_CACHE_SNAPSHOTS_DDL,
} from "@shared/schema/ai-suggestion-cache";
import { getSuggestionCacheStats } from "../routes/admin-articles-suggestions";

const TAG = "AiSuggestionCacheSnapshot";
const RETENTION_DAYS = 7;

let tableReady: Promise<void> | null = null;
export function ensureSnapshotTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db
      .execute(AI_SUGGESTION_CACHE_SNAPSHOTS_DDL)
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

export interface AiSuggestionCacheSnapshotResult {
  inserted: boolean;
  pruned: number;
}

export async function processAiSuggestionCacheSnapshot(): Promise<AiSuggestionCacheSnapshotResult> {
  try {
    await ensureSnapshotTable();
    const stats = getSuggestionCacheStats();
    await db.insert(aiSuggestionCacheSnapshots).values({
      hitsL1: stats.hitsL1,
      hitsL2: stats.hitsL2,
      misses: stats.misses,
      resetAt: new Date(stats.resetAt),
    });

    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const prunedRows = await db
      .delete(aiSuggestionCacheSnapshots)
      .where(lt(aiSuggestionCacheSnapshots.snapshotAt, cutoff))
      .returning({ id: aiSuggestionCacheSnapshots.id });

    logger.info(TAG, `Snapshot lagret (pruned ${prunedRows.length} eldre rader)`);
    return { inserted: true, pruned: prunedRows.length };
  } catch (err) {
    logger.error(TAG, "Snapshot feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { inserted: false, pruned: 0 };
  }
}

export interface AiSuggestionCacheHistoryPoint {
  t: string;
  hitsL1: number;
  hitsL2: number;
  misses: number;
  hitRate: number;
}

export async function readAiSuggestionCacheHistory(
  rangeHours: number,
): Promise<AiSuggestionCacheHistoryPoint[]> {
  await ensureSnapshotTable();
  const since = new Date(Date.now() - rangeHours * 60 * 60 * 1000);
  const rows = (
    await db.execute(sql`
      SELECT snapshot_at, hits_l1, hits_l2, misses, reset_at
      FROM ai_suggestion_cache_snapshots
      WHERE snapshot_at >= ${since}
      ORDER BY snapshot_at ASC
    `)
  ).rows as Array<{
    snapshot_at: Date | string;
    hits_l1: number;
    hits_l2: number;
    misses: number;
    reset_at: Date | string;
  }>;

  const points: AiSuggestionCacheHistoryPoint[] = [];
  let prev: { hitsL1: number; hitsL2: number; misses: number; resetAt: string } | null = null;

  for (const r of rows) {
    const hitsL1 = Number(r.hits_l1);
    const hitsL2 = Number(r.hits_l2);
    const misses = Number(r.misses);
    const resetAt = new Date(r.reset_at).toISOString();
    const t = new Date(r.snapshot_at).toISOString();

    let dL1 = hitsL1;
    let dL2 = hitsL2;
    let dM = misses;
    if (prev && prev.resetAt === resetAt) {
      dL1 = Math.max(0, hitsL1 - prev.hitsL1);
      dL2 = Math.max(0, hitsL2 - prev.hitsL2);
      dM = Math.max(0, misses - prev.misses);
    }
    const total = dL1 + dL2 + dM;
    const hitRate = total > 0 ? (dL1 + dL2) / total : 0;
    points.push({ t, hitsL1: dL1, hitsL2: dL2, misses: dM, hitRate });

    prev = { hitsL1, hitsL2, misses, resetAt };
  }

  // Hopp over første punkt (har ingen baseline ⇒ verdiene speiler kumulativ
  // tilstand, ikke et reelt time-intervall).
  return points.slice(1);
}
