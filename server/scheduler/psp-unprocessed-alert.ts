// Task #3153 — Proaktivt varsel når PSP-webhook-events ikke er prosessert
// etter 15 minutter.
//
// psp_webhook_events logger alle innkommende PSP-webhooks FØR forretnings-
// logikken kjøres (Task #3143). Hvis forretningslogikken feiler, forblir
// processedAt = NULL stille — ingen automatisk replay, ingen alarm.
//
// Denne watcheren kjøres som del av runQuickTasks (hvert 5. min). Den teller
// rader med processedAt IS NULL og createdAt < now() - 15 min. Hvis count > 0
// dispatches et drift-varsel med lenke til admin-UI for replay.
//
// Dedup via dedupKey (6t cooldown) for å unngå spam — samme batch av events
// gir maks ett varsel per 6t.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";

const TAG = "Scheduler/PspUnprocessedAlert";

export const STUCK_MINUTES = 15;
export const COOLDOWN_HOURS = 6;

export interface PspUnprocessedAlertResult {
  stuckCount: number;
  dispatched: boolean;
  skippedDedup: boolean;
}

export async function processPspUnprocessedAlert(): Promise<PspUnprocessedAlertResult> {
  const result: PspUnprocessedAlertResult = {
    stuckCount: 0,
    dispatched: false,
    skippedDedup: false,
  };

  try {
    const res = await db.execute<{ cnt: string | number }>(sql`
      SELECT COUNT(*)::int AS cnt
      FROM psp_webhook_events
      WHERE processed_at IS NULL
        AND created_at < NOW() - INTERVAL '${sql.raw(String(STUCK_MINUTES))} minutes'
    `);
    const cnt = Number((res.rows[0] as { cnt: string | number } | undefined)?.cnt ?? 0);
    result.stuckCount = cnt;

    if (cnt === 0) return result;

    const { dispatch } = await import("../services/notifications/dispatch");
    const r = await dispatch({
      category: "drift",
      kind: "psp_unprocessed_events",
      severity: cnt >= 10 ? "critical" : "warning",
      title: `${cnt} PSP-webhook-event${cnt === 1 ? "" : "s"} har stått uprosessert i over ${STUCK_MINUTES} min`,
      body:
        `${cnt} rad${cnt === 1 ? "" : "er"} i psp_webhook_events har processedAt = NULL og er eldre enn ` +
        `${STUCK_MINUTES} minutter. Forretningslogikken kan ha feilet etter logging. ` +
        `Gå til PSP-hendelser-fanen og kjør replay for de aktuelle radene.`,
      dedupKey: "psp_unprocessed_events",
      cooldownHours: COOLDOWN_HOURS,
      sourceUrl: "/admin/koblinger/psp-hendelser?processed=false",
      metadata: { stuckCount: cnt, stuckMinutes: STUCK_MINUTES },
    });

    result.skippedDedup = r.skippedDedup;
    result.dispatched = !r.skippedDedup && (r.inboxWritten || r.adminBellWritten);

    if (result.dispatched) {
      logger.warn(TAG, `Drift-varsel dispatched: ${cnt} uprosesserte PSP-hendelser`);
    } else if (result.skippedDedup) {
      logger.info(TAG, `Drift-varsel dedupet (cooldown ${COOLDOWN_HOURS}t): ${cnt} uprosesserte PSP-hendelser`);
    }
  } catch (err) {
    logger.error(TAG, "Watcher feilet", { error: String(err) });
  }

  return result;
}
