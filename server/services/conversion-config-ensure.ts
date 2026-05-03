// DDL bootstrap for `front_conversion_config`.
// Idempotent CREATE TABLE IF NOT EXISTS, samme mønster som
// `inventory-ext-ensure.ts`. Lagrer per-front payload for exit-intent og
// segment-hero, med (frontId NULL, configKey) som global fallback.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "ConversionConfig";

let ensurePromise: Promise<void> | null = null;

export async function ensureConversionConfigTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS front_conversion_config (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          config_key TEXT NOT NULL,
          payload JSONB NOT NULL,
          updated_by VARCHAR,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS front_conversion_config_uq ON front_conversion_config (front_id, config_key)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS front_conversion_config_front_idx ON front_conversion_config (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS front_conversion_config_key_idx ON front_conversion_config (config_key)`);
      logger.info(TAG, "front_conversion_config ensured");
    } catch (err) {
      logger.error(TAG, "ensureConversionConfigTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
