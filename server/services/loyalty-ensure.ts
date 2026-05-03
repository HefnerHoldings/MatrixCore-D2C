import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "LoyaltyEnsure";
let ensurePromise: Promise<void> | null = null;

// Task #749 — idempotent ALTER for nye `loyalty_programs`-kolonner slik
// at deployede miljøer som ikke har kjørt `npm run db:push` ennå ikke
// krasjer på `getActiveProgram().select()`. Følger mønsteret fra
// `inventory-ext-ensure.ts`.
export async function ensureLoyaltyProgramColumns(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`ALTER TABLE loyalty_programs ADD COLUMN IF NOT EXISTS redeem_value_ore_per_point INTEGER NOT NULL DEFAULT 10`);
      await db.execute(sql`ALTER TABLE loyalty_programs ADD COLUMN IF NOT EXISTS max_redeem_pct INTEGER NOT NULL DEFAULT 50`);
      await db.execute(sql`ALTER TABLE loyalty_programs ADD COLUMN IF NOT EXISTS expiry_months INTEGER NOT NULL DEFAULT 24`);
      await db.execute(sql`ALTER TABLE loyalty_programs ADD COLUMN IF NOT EXISTS review_points INTEGER NOT NULL DEFAULT 50`);
      await db.execute(sql`ALTER TABLE loyalty_programs ADD COLUMN IF NOT EXISTS video_review_points INTEGER NOT NULL DEFAULT 200`);
      await db.execute(sql`ALTER TABLE loyalty_programs ADD COLUMN IF NOT EXISTS referral_points INTEGER NOT NULL DEFAULT 500`);
      logger.info(TAG, "loyalty_programs konfig-kolonner verifisert");
    } catch (err) {
      logger.error(TAG, "ensureLoyaltyProgramColumns failed", {
        err: err instanceof Error ? err.message : String(err),
      });
    }
  })();
  return ensurePromise;
}
