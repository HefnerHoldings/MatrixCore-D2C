// Task #1965 — Schedulert auto-aktivering av rabatt-koder.
//
// Hekt på `runQuickTasks` (5-min-tick). Finner koder som er pauset
// (`isActive=false`) men hvor `startsAt <= now <= expiresAt` og flipper
// dem til aktiv. Tilsvarende: koder som er aktive men `expiresAt < now`
// pauses automatisk.
//
// Idempotent: den eneste mutasjonen er en oppdatering av `is_active`,
// så gjentatte tikks gjør ingen ekstra arbeid hvis ingen koder er i
// transient tilstand.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { discountCodes } from "@shared/schema/discounts";
import { logger } from "../logger";

export async function processDiscountAutoActivation(): Promise<void> {
  try {
    const activated = await db.execute<{ id: string; code: string }>(sql`
      UPDATE discount_codes
      SET is_active = true, updated_at = NOW()
      WHERE is_active = false
        AND (starts_at IS NULL OR starts_at <= NOW())
        AND (expires_at IS NULL OR expires_at >= NOW())
        AND COALESCE(starts_at, '-infinity'::timestamp) > '-infinity'::timestamp
      RETURNING id, code
    `);
    const deactivated = await db.execute<{ id: string; code: string }>(sql`
      UPDATE discount_codes
      SET is_active = false, updated_at = NOW()
      WHERE is_active = true
        AND expires_at IS NOT NULL
        AND expires_at < NOW()
      RETURNING id, code
    `);
    const a = (activated as { rows?: Array<{ id: string; code: string }> }).rows
      ?? (Array.isArray(activated) ? (activated as Array<{ id: string; code: string }>) : []);
    const d = (deactivated as { rows?: Array<{ id: string; code: string }> }).rows
      ?? (Array.isArray(deactivated) ? (deactivated as Array<{ id: string; code: string }>) : []);
    if (a.length > 0 || d.length > 0) {
      logger.info("DiscountAutoActivation",
        `Aktivert ${a.length}, pauset ${d.length}`,
        { activated: a.map(r => r.code), deactivated: d.map(r => r.code) },
      );
    }
  } catch (err) {
    logger.warn("DiscountAutoActivation", "Tick feilet",
      { error: err instanceof Error ? err.message : String(err) });
  }
  void discountCodes; // touch import for tree-shake-vennlig codepath
}
