// Task #2471 — Påminnelses-jobb for ubesvarte CSAT-invitasjoner på
// helpdesk-saker. Plukker rader i `helpdesk_ticket_csat` der
// `answered_at IS NULL`, `reminded_at IS NULL`, og `sent_at` ligger
// mellom 3 og 13 dager tilbake i tid (innenfor original 14-dagers
// token-TTL). Sender én påminnelses-e-post via
// `dispatchCsatForTicket(..., { isReminder: true })` og lar selve
// dispatch-funksjonen sette `reminded_at` ved bekreftet sending —
// idempotensen følger derfor av samme `IS NULL`-filteret som plukker
// kandidatene.
//
// Kjøres fra `runDailyTasks` i `server/scheduler/index.ts`.

import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { helpdeskTicketCsat } from "@shared/schema";
import { dispatchCsatForTicket } from "../services/helpdesk/ticket-store";

const TAG = "HelpdeskCsatReminder";
const REMIND_AFTER_DAYS = 3;
const STOP_AFTER_DAYS = 13; // én dag før token-TTL utløper (14 d)
const BATCH = 200;

export interface CsatReminderResult {
  scanned: number;
  sent: number;
  duplicate: number;
  skipped: number;
  failed: number;
}

export async function processHelpdeskCsatReminders(now: Date = new Date()): Promise<CsatReminderResult> {
  const newest = new Date(now.getTime() - REMIND_AFTER_DAYS * 86_400_000);
  const oldest = new Date(now.getTime() - STOP_AFTER_DAYS * 86_400_000);

  let candidates: Array<typeof helpdeskTicketCsat.$inferSelect> = [];
  try {
    candidates = await db.select().from(helpdeskTicketCsat).where(and(
      isNull(helpdeskTicketCsat.answeredAt),
      isNull(helpdeskTicketCsat.remindedAt),
      lte(helpdeskTicketCsat.sentAt, newest),
      gte(helpdeskTicketCsat.sentAt, oldest),
    )).limit(BATCH);
  } catch (err) {
    logger.warn(TAG, "kandidat-spørring feilet", { err: String(err) });
    return { scanned: 0, sent: 0, duplicate: 0, skipped: 0, failed: 0 };
  }

  if (candidates.length === 0) {
    return { scanned: 0, sent: 0, duplicate: 0, skipped: 0, failed: 0 };
  }

  let sent = 0;
  let duplicate = 0;
  let skipped = 0;
  let failed = 0;
  for (const row of candidates) {
    try {
      const result = await dispatchCsatForTicket(row.tenantId, row.ticketId, { isReminder: true });
      if (result.status === "sent") sent++;
      else if (result.status === "duplicate") duplicate++;
      else if (result.status === "skipped") skipped++;
      else failed++;
    } catch (err) {
      failed++;
      logger.warn(TAG, "påminnelse-dispatch kastet", {
        err: String(err),
        ticketId: row.ticketId,
      });
    }
  }

  if (sent + duplicate + skipped + failed > 0) {
    logger.info(
      TAG,
      `Reminder: scanned=${candidates.length} sent=${sent} duplicate=${duplicate} skipped=${skipped} failed=${failed}`,
    );
  }
  return { scanned: candidates.length, sent, duplicate, skipped, failed };
}

// Test-seam: la integrasjonstester kalle dispatchen direkte uten cron.
export const __test = { TAG, REMIND_AFTER_DAYS, STOP_AFTER_DAYS };
