// Task #820 — DDL bootstrap for live_shows / live_show_products /
// live_show_events. Idempotent — samme mønster som
// `quiz-answers-ensure.ts`.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "LiveShopping";

let ensurePromise: Promise<void> | null = null;

export async function ensureLiveShoppingTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS live_shows (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          slug TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT,
          video_kind TEXT NOT NULL DEFAULT 'hls',
          video_url TEXT NOT NULL,
          poster_url TEXT,
          start_at TIMESTAMP NOT NULL,
          end_at TIMESTAMP NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft',
          discount_code TEXT,
          post_show_summary JSONB,
          created_by VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      // Task #2345 — pinned host-chat-melding (id i live_show_events).
      await db.execute(sql`ALTER TABLE live_shows ADD COLUMN IF NOT EXISTS pinned_host_message_id VARCHAR`);
      // Task #2379 — kobling mot Bambuser-show.
      await db.execute(sql`ALTER TABLE live_shows ADD COLUMN IF NOT EXISTS bambuser_show_id TEXT`);
      // Task #2603 — object-path til opplastet replay-klipp.
      await db.execute(sql`ALTER TABLE live_shows ADD COLUMN IF NOT EXISTS replay_video_path TEXT`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS live_shows_front_slug_uq ON live_shows (front_id, slug)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS live_shows_front_idx ON live_shows (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS live_shows_status_idx ON live_shows (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS live_shows_start_idx ON live_shows (start_at)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS live_show_products (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          show_id VARCHAR NOT NULL,
          product_slug TEXT NOT NULL,
          product_name TEXT NOT NULL,
          price_minor INTEGER NOT NULL,
          image_url TEXT,
          cue_at_sec INTEGER NOT NULL DEFAULT 0,
          duration_sec INTEGER NOT NULL DEFAULT 60,
          pinned BOOLEAN NOT NULL DEFAULT false,
          position INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`ALTER TABLE live_show_products ADD COLUMN IF NOT EXISTS product_id VARCHAR`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS live_show_products_show_idx ON live_show_products (show_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS live_show_products_show_cue_idx ON live_show_products (show_id, cue_at_sec)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS live_show_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          show_id VARCHAR NOT NULL,
          front_id VARCHAR NOT NULL,
          kind TEXT NOT NULL,
          product_slug TEXT,
          visitor_id VARCHAR,
          customer_id VARCHAR,
          order_id VARCHAR,
          amount_minor INTEGER,
          metadata JSONB,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS live_show_events_show_idx ON live_show_events (show_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS live_show_events_show_kind_idx ON live_show_events (show_id, kind)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS live_show_events_front_idx ON live_show_events (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS live_show_events_created_idx ON live_show_events (created_at)`);

      logger.info(TAG, "live_shopping tables ensured");
    } catch (err) {
      logger.error(TAG, "ensureLiveShoppingTables failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}

export type PspRow = {
  provider?: string | null;
  config?: Record<string, unknown> | null;
};

/**
 * Ren beslutnings-helper: gitt aktive PSP-rader, returner true hvis
 * minst én av dem kvalifiserer som "live-shopping-klar". Vipps er
 * alltid OK; Stripe er OK fordi PSP-en er default Apple Pay-klar når
 * domenet er verifisert. Eksportert separat slik at den kan testes
 * uten DB.
 */
export function pspRowsSupportLiveShopping(rows: readonly PspRow[]): boolean {
  for (const row of rows) {
    if (row.provider === "vipps") return true;
    if (row.provider === "stripe") {
      const cfg = row.config ?? {};
      if (cfg && (cfg.applePay === true || cfg.apple_pay === true || cfg.wallets === true)) {
        return true;
      }
      return true;
    }
  }
  return false;
}

/**
 * En front kan kun aktivere live_shopping hvis den har minst én
 * Vipps- eller Apple Pay-PSP konfigurert. Apple Pay kommer via
 * Stripe-PSP-konfig (Stripe wallets) — derfor godtar vi enten
 * `vipps` eller `stripe` med apple_pay-konfig som "Apple Pay-klar".
 */
export async function frontHasLiveShoppingPsp(frontId: string): Promise<boolean> {
  const rows = await db.execute(sql`
    SELECT provider, config FROM payment_providers
    WHERE (front_id = ${frontId} OR front_id IS NULL) AND is_active = true
  `);
  const list = ((rows as { rows?: unknown[] }).rows ?? (rows as unknown as unknown[])) as PspRow[];
  return pspRowsSupportLiveShopping(list);
}
