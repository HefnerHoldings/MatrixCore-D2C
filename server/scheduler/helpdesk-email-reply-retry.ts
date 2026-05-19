// Task #2844 — Auto-retry av helpdesk e-post-svar når Resend kommer tilbake.
//
// Når agenten sender et e-post-svar fra HelpdeskInnboks lagres
// dispatch-resultatet på selve meldingen (`dispatch_meta`). Hvis
// Resend var nede (transient feil ⇒ `ok=false`) eller credentialen
// manglet (`dryRun=true` + `reason='resend_unavailable'`), måtte
// agenten tidligere manuelt klikke "Send på nytt" når Resend var
// tilbake. Denne jobben re-dispatcher slike meldinger automatisk
// med eksponentiell backoff og gir opp etter MAX_ATTEMPTS forsøk
// (markeres da `manualFollowupRequired=true` og overlates til agent).
//
// Strategi:
//   - Backoff = BASE * 2^(attempts-1), startet 5 min, capset til 2 t.
//     attempts=0 (aldri forsøkt på nytt) ⇒ 5 min vent fra `sent_at`.
//     attempts=1 ⇒ 5 min, 2 ⇒ 10 min, 3 ⇒ 20 min, 4 ⇒ 40 min,
//     5 ⇒ 80 min, 6 ⇒ 120 min (cap). MAX_ATTEMPTS = 6.
//   - Plukker agent-meldinger der `dispatch_meta` viser feil eller
//     "resend_unavailable" dry-run, og `manualFollowupRequired` ikke
//     er satt. Begrenset til BATCH-rader pr kjøring.
//   - Tråd-headers gjenoppbygges fra messages-historikken (samme
//     mønster som /api/admin/helpdesk/tickets/:id/reply).
//   - Original feil bevares i `dispatch_meta.history` ved suksess.

import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  helpdeskTicketMessages,
  helpdeskTickets,
  type HelpdeskTicket,
} from "@shared/schema";
import { sendEmailReply } from "../services/helpdesk/email-adapter";

const TAG = "HelpdeskEmailReplyRetry";

export const MAX_ATTEMPTS = 6;
const BACKOFF_BASE_MS = 5 * 60 * 1000; // 5 min
const BACKOFF_MAX_MS = 2 * 60 * 60 * 1000; // 2 t
const BATCH = 50;

export function backoffForAttempts(attempts: number): number {
  // attempts = antall retry-forsøk som ALLEREDE er gjennomført.
  // Første retry (attempts=0 ⇒ ingen tidligere retries) venter
  // BACKOFF_BASE_MS fra opprinnelig sent_at.
  const exp = Math.max(0, attempts);
  const wait = BACKOFF_BASE_MS * Math.pow(2, exp);
  return Math.min(wait, BACKOFF_MAX_MS);
}

interface DispatchMeta {
  ok?: boolean;
  dryRun?: boolean;
  externalMessageId?: string | null;
  error?: string | null;
  reason?: string | null;
  retryAttempts?: number;
  lastRetryAt?: string | null;
  history?: Array<{
    at: string;
    ok: boolean;
    dryRun: boolean;
    error: string | null;
    reason: string | null;
  }>;
  manualFollowupRequired?: boolean;
}

export interface RetryAttemptInput {
  prev: DispatchMeta;
  sentAt: Date;
  attemptedAt: Date;
  result: { ok: boolean; dryRun?: boolean; externalMessageId?: string; error?: string; reason?: string };
}

/**
 * Bygger ny dispatchMeta etter ett retry-forsøk. Pure (ingen DB / IO)
 * slik at vi kan teste at:
 *   - retryAttempts bumper monotont
 *   - opprinnelig feil snapshottes inn i history første gang (én gang)
 *   - manualFollowupRequired settes ved MAX_ATTEMPTS hvis fortsatt feilet
 *   - sentForReal/outbound_blocked teller som suksess
 */
export function buildRetryDispatchMeta(
  input: RetryAttemptInput,
  maxAttempts: number = MAX_ATTEMPTS,
): { meta: DispatchMeta; sentForReal: boolean; exhausted: boolean } {
  const { prev, sentAt, attemptedAt, result } = input;
  const attemptsSoFar = prev.retryAttempts ?? 0;
  const newAttempts = attemptsSoFar + 1;

  const history = [...(prev.history ?? [])];
  if (history.length === 0) {
    history.push({
      at: sentAt.toISOString(),
      ok: prev.ok ?? false,
      dryRun: prev.dryRun ?? false,
      error: prev.error ?? null,
      reason: prev.reason ?? null,
    });
  }
  history.push({
    at: attemptedAt.toISOString(),
    ok: result.ok,
    dryRun: result.dryRun ?? false,
    error: result.error ?? null,
    reason: result.reason ?? null,
  });

  const sentForReal = result.ok === true && result.dryRun !== true;
  const stillResendDown = result.dryRun === true && result.reason === "resend_unavailable";
  const outboundBlocked = result.dryRun === true && result.reason === "outbound_blocked";

  const meta: DispatchMeta = {
    ok: result.ok,
    dryRun: result.dryRun ?? false,
    externalMessageId: result.externalMessageId ?? null,
    error: result.error ?? null,
    reason: result.reason ?? null,
    retryAttempts: newAttempts,
    lastRetryAt: attemptedAt.toISOString(),
    history,
  };

  let exhausted = false;
  if (!sentForReal && !outboundBlocked && newAttempts >= maxAttempts && (stillResendDown || result.ok === false)) {
    meta.manualFollowupRequired = true;
    exhausted = true;
  }
  return { meta, sentForReal, exhausted };
}

export function isRetryableDispatchMeta(meta: DispatchMeta | null | undefined): boolean {
  if (!meta) return false;
  if (meta.manualFollowupRequired === true) return false;
  if (meta.ok === false) return true;
  if (meta.dryRun === true && meta.reason === "resend_unavailable") return true;
  return false;
}

export interface HelpdeskEmailReplyRetryResult {
  scanned: number;
  attempted: number;
  succeeded: number;
  failed: number;
  exhausted: number;
  skipped: number;
}

interface Candidate {
  id: string;
  tenantId: string;
  ticketId: string;
  bodyText: string;
  bodyHtml: string | null;
  sentAt: Date;
  dispatchMeta: DispatchMeta;
}

export async function processHelpdeskEmailReplyRetries(
  now: Date = new Date(),
): Promise<HelpdeskEmailReplyRetryResult> {
  let rawRows: Array<{
    id: string;
    tenant_id: string;
    ticket_id: string;
    body_text: string;
    body_html: string | null;
    sent_at: Date;
    dispatch_meta: unknown;
  }>;
  try {
    const result = await db.execute(sql`
      SELECT id, tenant_id, ticket_id, body_text, body_html, sent_at, dispatch_meta
      FROM helpdesk_ticket_messages
      WHERE author_kind = 'agent'
        AND is_internal_note = false
        AND dispatch_meta IS NOT NULL
        AND COALESCE((dispatch_meta->>'manualFollowupRequired')::boolean, false) = false
        AND (
          (dispatch_meta->>'ok')::boolean = false
          OR (
            (dispatch_meta->>'dryRun')::boolean = true
            AND dispatch_meta->>'reason' = 'resend_unavailable'
          )
        )
      ORDER BY sent_at ASC
      LIMIT ${BATCH}
    `);
    rawRows = (result as unknown as { rows: typeof rawRows }).rows ?? [];
  } catch (err) {
    logger.warn(TAG, "spørring feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { scanned: 0, attempted: 0, succeeded: 0, failed: 0, exhausted: 0, skipped: 0 };
  }

  if (rawRows.length === 0) {
    return { scanned: 0, attempted: 0, succeeded: 0, failed: 0, exhausted: 0, skipped: 0 };
  }

  const candidates: Candidate[] = rawRows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    ticketId: r.ticket_id,
    bodyText: r.body_text,
    bodyHtml: r.body_html,
    sentAt: r.sent_at instanceof Date ? r.sent_at : new Date(r.sent_at),
    dispatchMeta: (r.dispatch_meta as DispatchMeta | null) ?? {},
  }));

  let attempted = 0;
  let succeeded = 0;
  let failed = 0;
  let exhausted = 0;
  let skipped = 0;

  for (const cand of candidates) {
    const attemptsSoFar = cand.dispatchMeta.retryAttempts ?? 0;
    if (attemptsSoFar >= MAX_ATTEMPTS) {
      skipped++;
      continue;
    }
    const lastAt = cand.dispatchMeta.lastRetryAt
      ? new Date(cand.dispatchMeta.lastRetryAt)
      : cand.sentAt;
    const waitMs = backoffForAttempts(attemptsSoFar);
    if (lastAt.getTime() + waitMs > now.getTime()) {
      skipped++;
      continue;
    }

    // Hent ticket + tråd-historikk for korrekte In-Reply-To /
    // References-headere (samme mønster som routes/helpdesk-admin.ts).
    let ticket: HelpdeskTicket | null = null;
    try {
      const tRows = await db.select().from(helpdeskTickets)
        .where(and(eq(helpdeskTickets.tenantId, cand.tenantId), eq(helpdeskTickets.id, cand.ticketId)))
        .limit(1);
      ticket = tRows[0] ?? null;
    } catch (err) {
      logger.warn(TAG, "ticket-oppslag feilet", {
        ticketId: cand.ticketId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    if (!ticket || ticket.channel !== "email" || !ticket.contactEmail) {
      skipped++;
      continue;
    }

    let inboundIds: string[] = [];
    let lastInbound: string | null = ticket.channelExternalId ?? null;
    try {
      const msgs = await db.select({
        authorKind: helpdeskTicketMessages.authorKind,
        channelMessageId: helpdeskTicketMessages.channelMessageId,
        sentAt: helpdeskTicketMessages.sentAt,
      })
        .from(helpdeskTicketMessages)
        .where(and(
          eq(helpdeskTicketMessages.ticketId, cand.ticketId),
          sql`${helpdeskTicketMessages.sentAt} < ${cand.sentAt}`,
        ))
        .orderBy(helpdeskTicketMessages.sentAt);
      inboundIds = msgs
        .filter((m) => m.channelMessageId)
        .map((m) => m.channelMessageId as string);
      const lastIn = [...msgs].reverse().find(
        (m) => m.authorKind === "customer" && m.channelMessageId,
      );
      lastInbound = lastIn?.channelMessageId ?? lastInbound;
    } catch (err) {
      logger.warn(TAG, "melding-historikk-oppslag feilet", {
        ticketId: cand.ticketId,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    attempted++;
    let result;
    try {
      result = await sendEmailReply({
        tenantId: cand.tenantId,
        ticketId: cand.ticketId,
        toEmail: ticket.contactEmail,
        toName: ticket.contactName ?? null,
        subject: ticket.subject,
        bodyText: cand.bodyText,
        bodyHtml: cand.bodyHtml,
        inReplyTo: lastInbound,
        references: inboundIds,
      });
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    const { meta: newMeta, sentForReal, exhausted: isExhausted } = buildRetryDispatchMeta({
      prev: cand.dispatchMeta,
      sentAt: cand.sentAt,
      attemptedAt: now,
      result,
    });

    const outboundBlocked = result.dryRun === true && result.reason === "outbound_blocked";
    if (sentForReal || outboundBlocked) {
      succeeded++;
    } else {
      failed++;
      if (isExhausted) {
        exhausted++;
        logger.warn(TAG, "auto-retry uttømt — overlater til manuell oppfølging", {
          ticketId: cand.ticketId,
          messageId: cand.id,
          attempts: newMeta.retryAttempts,
        });
      }
    }

    try {
      const updateSet: { dispatchMeta: DispatchMeta; channelMessageId?: string } = {
        dispatchMeta: newMeta,
      };
      if (sentForReal && result.externalMessageId) {
        updateSet.channelMessageId = result.externalMessageId;
      }
      await db.update(helpdeskTicketMessages)
        .set(updateSet)
        .where(eq(helpdeskTicketMessages.id, cand.id));
    } catch (err) {
      logger.warn(TAG, "kunne ikke oppdatere dispatch_meta", {
        messageId: cand.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (attempted > 0 || exhausted > 0) {
    logger.info(
      TAG,
      `Retry: scanned=${candidates.length} attempted=${attempted} ok=${succeeded} failed=${failed} exhausted=${exhausted} skipped=${skipped}`,
    );
  }
  return {
    scanned: candidates.length,
    attempted,
    succeeded,
    failed,
    exhausted,
    skipped,
  };
}
