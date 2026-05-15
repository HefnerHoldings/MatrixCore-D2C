// Task #2387 — Email outbox queue worker. Plukker opp `queued` og
// retry-bare `failed`-rader fra email_outbox og prøver å sende på nytt
// med eksponentiell backoff. Når `attempt_count >= MAX_OUTBOX_ATTEMPTS`
// markeres raden som `dead_letter` og slutter å bli forsøkt.

import { and, asc, eq, isNull, or, lte, lt, inArray } from "drizzle-orm";
import { db } from "../db";
import { emailOutbox } from "@shared/schema";
import { logger } from "../logger";
import {
  sendPlatformInvoiceEmail,
  PLATFORM_INVOICE_EMAIL_KIND,
  MAX_OUTBOX_ATTEMPTS,
} from "../services/email/platform-invoice-email";

const TAG = "EmailOutboxWorker";

export interface EmailOutboxRunStats {
  picked: number;
  sent: number;
  failed: number;
  deadLetter: number;
}

/**
 * Plukk inntil `limit` rader som er klare for retry og prosesser dem.
 * Returnerer en oppsummering for logging/monitoring.
 */
export async function processEmailOutbox(limit = 25): Promise<EmailOutboxRunStats> {
  const now = new Date();
  // Plukk rader som er enten 'queued' eller 'failed' (med scheduled_for
  // i fortiden), og hvor attempt_count < MAX. Vi prosesserer ikke
  // 'sending' (en annen worker kjører) eller 'sent'/'dead_letter'.
  // VIKTIG: filtrer på `kind` allerede i SQL-en. Andre kinds (f.eks.
  // ordre-bekreftelse via sendOrderEmail / dispatcher.markOutboxFailed)
  // håndteres av egne flyter — hvis vi tok dem med her ville `.limit(25)`
  // kunne fylles opp av rader vi `continue`-r over, og platform-faktura-
  // rader ville sulte i kø. Eldste-først så vi prosesserer rettferdig.
  const candidates = await db
    .select()
    .from(emailOutbox)
    .where(and(
      eq(emailOutbox.kind, PLATFORM_INVOICE_EMAIL_KIND),
      inArray(emailOutbox.status, ["queued", "failed"]),
      lt(emailOutbox.attemptCount, MAX_OUTBOX_ATTEMPTS),
      or(
        isNull(emailOutbox.scheduledFor),
        lte(emailOutbox.scheduledFor, now),
      ),
    ))
    .orderBy(asc(emailOutbox.scheduledFor), asc(emailOutbox.createdAt))
    .limit(limit);

  const stats: EmailOutboxRunStats = { picked: candidates.length, sent: 0, failed: 0, deadLetter: 0 };
  if (candidates.length === 0) return stats;

  for (const row of candidates) {
    // Defensiv: hvis SQL-filteret skulle slippe gjennom andre kinds
    // (skjema-endring i framtiden), hopper vi over uten å brenne et slot.
    if (row.kind !== PLATFORM_INVOICE_EMAIL_KIND) continue;
    const meta = (row.metadata ?? {}) as { invoiceId?: string; recipientRole?: string };
    if (!meta.invoiceId) {
      // Ufullstendig rad — markér som dead_letter så vi ikke retrier evig.
      await db.update(emailOutbox).set({
        status: "dead_letter",
        lastError: "missing_invoice_id_in_metadata",
        updatedAt: new Date(),
      }).where(eq(emailOutbox.id, row.id));
      stats.deadLetter += 1;
      continue;
    }
    try {
      const result = await sendPlatformInvoiceEmail({
        invoiceId: meta.invoiceId,
        recipient: {
          email: row.toEmail,
          name: row.toName,
          role: (meta.recipientRole === "internal" ? "internal" : "customer"),
        },
        forceResend: true,
      });
      if (result.ok) stats.sent += 1;
      else {
        // Etter send markerte sendPlatformInvoiceEmail raden som
        // failed eller dead_letter (avhengig av attempt-tellingen).
        const [after] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, row.id)).limit(1);
        if (after?.status === "dead_letter") stats.deadLetter += 1;
        else stats.failed += 1;
      }
    } catch (err) {
      stats.failed += 1;
      logger.warn(TAG, "outbox row processing crashed", { id: row.id, err: String(err) });
      const attempt = (row.attemptCount ?? 0) + 1;
      const isDead = attempt >= MAX_OUTBOX_ATTEMPTS;
      await db.update(emailOutbox).set({
        status: isDead ? "dead_letter" : "failed",
        attemptCount: attempt,
        lastError: String(err).slice(0, 1000),
        scheduledFor: isDead ? row.scheduledFor : new Date(Date.now() + 5 * 60 * 1000 * Math.pow(2, attempt - 1)),
        updatedAt: new Date(),
      }).where(eq(emailOutbox.id, row.id));
      if (isDead) stats.deadLetter += 1;
    }
  }

  if (stats.sent > 0 || stats.failed > 0 || stats.deadLetter > 0) {
    logger.info(TAG, "outbox tick", stats as unknown as Record<string, unknown>);
  }
  return stats;
}

// Hjelper for testing — drypp en kunstig "due now" på en rad.
export async function _markScheduledForNowForTest(id: string): Promise<void> {
  await db.update(emailOutbox).set({ scheduledFor: new Date(0) }).where(eq(emailOutbox.id, id));
}
