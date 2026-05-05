// DDL bootstrap for `front_design_slots` (Task #780). Idempotent.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "DesignSlots";

let ensurePromise: Promise<void> | null = null;

export async function ensureDesignSlotsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS front_design_slots (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          surface TEXT NOT NULL,
          slot_id TEXT NOT NULL,
          content JSONB NOT NULL,
          updated_by VARCHAR,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS front_design_slots_unique_idx ON front_design_slots (front_id, surface, slot_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS front_design_slots_front_idx ON front_design_slots (front_id)`);
      logger.info(TAG, "front_design_slots ensured");
    } catch (err) {
      logger.error(TAG, "ensureDesignSlotsTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
