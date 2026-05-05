// Task #623 — Idempotent migrasjon for `campaign_landing_blocks` og
// SEO-kolonner på `subscription_campaigns`. Vi følger samme mønster
// som `quiz-starts-ensure.ts` så bruken kan kalle `await ensureCampaignLandingBlocksTable()`
// uten å måtte vente på en full Drizzle-migrasjon. Promisen
// memoiseres slik at flere parallelle kall i samme prosess deler én
// faktisk DB-runde.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "CampaignLandingBlocks";

let ensurePromise: Promise<void> | null = null;

export async function ensureCampaignLandingBlocksTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS campaign_landing_blocks (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id VARCHAR NOT NULL,
          position INTEGER NOT NULL DEFAULT 0,
          kind TEXT NOT NULL,
          props JSONB NOT NULL DEFAULT '{}'::jsonb,
          styling JSONB,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      // FK separat så vi ikke faller på allerede-eksisterende constraint.
      await db.execute(sql`
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'campaign_landing_blocks_campaign_fk'
          ) THEN
            ALTER TABLE campaign_landing_blocks
              ADD CONSTRAINT campaign_landing_blocks_campaign_fk
              FOREIGN KEY (campaign_id) REFERENCES subscription_campaigns(id) ON DELETE CASCADE;
          END IF;
        END $$
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS campaign_landing_blocks_campaign_pos_idx
          ON campaign_landing_blocks (campaign_id, position)
      `);
      // Task #1119 — Per-segment overstyring (returning/subscriber).
      // Idempotent ALTER så eksisterende installasjoner får kolonnen.
      await db.execute(sql`
        ALTER TABLE campaign_landing_blocks
          ADD COLUMN IF NOT EXISTS props_by_segment JSONB
      `);
      // SEO-kolonner på `subscription_campaigns`. Idempotente slik at
      // ensure kan kjøre på hvert oppstart uten å rive eksisterende data.
      await db.execute(sql`ALTER TABLE subscription_campaigns ADD COLUMN IF NOT EXISTS meta_title TEXT`);
      await db.execute(sql`ALTER TABLE subscription_campaigns ADD COLUMN IF NOT EXISTS meta_description TEXT`);
      await db.execute(sql`ALTER TABLE subscription_campaigns ADD COLUMN IF NOT EXISTS og_image TEXT`);
      logger.info(TAG, "campaign_landing_blocks + SEO-kolonner sikret");
    } catch (err) {
      logger.error(TAG, "ensure feilet", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
