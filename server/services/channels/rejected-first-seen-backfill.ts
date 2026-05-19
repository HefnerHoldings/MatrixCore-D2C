// Task #2734 — Engangs-backfill av `product_channel_assignments.rejected_first_seen_at`.
//
// Kolonnen ble innført i Task #2724 for å skille "nye siste 24t" fra
// "fortsatt avvist fra før" i det daglige sammendraget. Eksisterende rader
// som allerede stod som `rejected` da kolonnen ble lagt til har NULL.
// Dette scriptet fyller dem inn fra `last_synced_at` (eller `updated_at`
// som fallback) slik at vi får mer presis historikk for kanaler med en
// lang hale av gamle avvisninger.
//
// Idempotent: oppdaterer KUN rader hvor `channel_status='rejected'` og
// `rejected_first_seen_at IS NULL`. Logger antall oppdaterte rader.

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

const TAG = "RejectedFirstSeenBackfill";

let ensurePromise: Promise<void> | null = null;

export async function ensureRejectedFirstSeenBackfill(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      const result = await db.execute(sql`
        UPDATE product_channel_assignments
           SET rejected_first_seen_at = COALESCE(last_synced_at, updated_at)
         WHERE channel_status = 'rejected'
           AND rejected_first_seen_at IS NULL
      `);
      const updated =
        typeof (result as { rowCount?: number | null }).rowCount === "number"
          ? (result as { rowCount: number }).rowCount
          : 0;
      if (updated > 0) {
        logger.info(
          TAG,
          `Backfilt rejected_first_seen_at for ${updated} eksisterende avviste oppføringer`,
        );
      } else {
        logger.info(TAG, "Ingen rader trengte backfill av rejected_first_seen_at");
      }
    } catch (err) {
      logger.error(TAG, "ensureRejectedFirstSeenBackfill failed", {
        err: err instanceof Error ? err.message : String(err),
      });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
