// Task #621 — DDL bootstrap for produktbilder. Idempotent CREATE TABLE
// IF NOT EXISTS. Mønster lik `try-on-ensure.ts`.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "ProductImages";

let ensurePromise: Promise<void> | null = null;

export async function ensureProductImagesTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS product_images (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          product_id VARCHAR NOT NULL REFERENCES products(id) ON DELETE CASCADE,
          url TEXT NOT NULL,
          alt TEXT,
          is_primary BOOLEAN DEFAULT FALSE NOT NULL,
          sort_order INTEGER DEFAULT 0 NOT NULL,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS product_images_product_idx ON product_images (product_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS product_images_primary_idx ON product_images (product_id, is_primary)`);
      logger.info(TAG, "product_images ensured");
    } catch (err) {
      logger.error(TAG, "ensureProductImagesTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
