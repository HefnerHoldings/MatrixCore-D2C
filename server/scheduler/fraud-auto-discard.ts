// Task #1758-fix — auto-discard av gamle pending tracking-events.
//
// Konfig hentes fra system_settings (per-front + global) via
// `getAutoDiscard()`. Hvis enabled=true: alle queued-rader eldre enn
// `afterDays` flyttes til status=discarded og audit-spores i
// discarded_tracking_log med reason='auto_discard_age'.
//
// Kjøres fra `runHourlyTasks` — hvert tikk er trygt fordi hver rad
// kun forkastes én gang (status-overgangen er idempotent).
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { getAutoDiscard } from "../services/fraud-config";
import { fronts } from "@shared/schema/fronts";

export async function processFraudAutoDiscard(): Promise<{ discarded: number; perFront: Record<string, number> }> {
  const perFront: Record<string, number> = {};
  let total = 0;
  try {
    // Sjekk per-front + global. Vi prosesserer per-front først (mer
    // spesifikt vinner) — global brukes for fronter uten egen konfig.
    const allFronts = await db.select({ id: fronts.id }).from(fronts).limit(200).catch(() => []);
    const globalCfg = await getAutoDiscard(null);

    for (const f of allFronts) {
      const cfg = await getAutoDiscard(f.id);
      if (!cfg.enabled) continue;
      const days = Math.max(1, Math.min(365, Math.floor(cfg.afterDays)));
      const result = await runDiscardForScope(days, f.id);
      if (result > 0) { perFront[f.id] = result; total += result; }
    }
    if (globalCfg.enabled) {
      // Global pass: fronter som ikke har egen per-front-konfig.
      const days = Math.max(1, Math.min(365, Math.floor(globalCfg.afterDays)));
      const result = await runDiscardForScope(days, null);
      if (result > 0) { perFront["__global__"] = result; total += result; }
    }
    if (total > 0) {
      logger.info("FraudAutoDiscard", `Auto-discarded ${total} stale pending events`, perFront);
    }
  } catch (err) {
    logger.error("FraudAutoDiscard", "tick failed", { error: err instanceof Error ? err.message : String(err) });
  }
  return { discarded: total, perFront };
}

async function runDiscardForScope(days: number, frontId: string | null): Promise<number> {
  // Identifiser kandidater først, så audit-logg + status-overgang
  // i én transaksjon for hver batch.
  const frontFilter = frontId ? sql`AND o.front_id = ${frontId}` : sql`AND (o.front_id IS NULL OR NOT EXISTS (SELECT 1 FROM system_settings s WHERE s.key = 'fraud_auto_discard__' || o.front_id))`;
  const candidates = await db.execute(sql`
    SELECT q.id, q.order_id AS "orderId", q.event_kind AS "eventKind", q.payload
      FROM pending_tracking_queue q
      JOIN orders o ON o.id = q.order_id
     WHERE q.status = 'queued'
       AND q.created_at < NOW() - (${days}::int || ' days')::interval
       ${frontFilter}
     LIMIT 500
  `);
  if (candidates.rows.length === 0) return 0;
  let count = 0;
  for (const raw of candidates.rows) {
    const r = raw as { id: string; orderId: string; eventKind: string; payload: Record<string, unknown> };
    try {
      await db.transaction(async (tx) => {
        await tx.execute(sql`
          INSERT INTO discarded_tracking_log (order_id, event_kind, payload, reason, rejected_by)
          VALUES (${r.orderId}, ${r.eventKind}, ${JSON.stringify(r.payload)}::jsonb, 'auto_discard_age', 'system')
        `);
        await tx.execute(sql`
          UPDATE pending_tracking_queue
             SET status = 'discarded', last_error = 'auto_discard_age'
           WHERE id = ${r.id} AND status = 'queued'
        `);
      });
      count++;
    } catch (err) {
      logger.warn("FraudAutoDiscard", "row failed", { id: r.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return count;
}
