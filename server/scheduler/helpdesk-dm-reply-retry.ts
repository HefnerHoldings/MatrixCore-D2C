// Task #2848 — Auto-retry av helpdesk DM-svar (Instagram/Facebook/TikTok)
// når Meta/TikTok-API kommer tilbake. Speil av
// `helpdesk-email-reply-retry.ts` (#2844), men:
//   - Dekker tre kanaler: instagram_dm, facebook_dm, tiktok_dm.
//   - Lavere MAX_ATTEMPTS — tokens kan være permanent ugyldige, så vi
//     gir opp raskere enn på e-post (3 forsøk ≈ 35 min totalt).
//   - Skiller permanente feil (missing_credential, 4xx auth/permission,
//     TikTok business-error-koder) fra transient feil (5xx, network).
//     Permanente feil markeres `manualFollowupRequired=true` umiddelbart
//     uten å vente på MAX_ATTEMPTS.
//   - Reuser samme dispatchMeta-shape (retryAttempts, lastRetryAt,
//     history, manualFollowupRequired) via `buildRetryDispatchMeta`
//     fra e-post-retry-modulen.

import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  helpdeskTicketMessages,
  helpdeskTickets,
  type HelpdeskTicket,
} from "@shared/schema";
import {
  buildRetryDispatchMeta,
  type DispatchMeta,
} from "./helpdesk-email-reply-retry";
import { sendSocialDmReply } from "../services/helpdesk/social-dm-adapter";

const TAG = "HelpdeskDmReplyRetry";

export const MAX_ATTEMPTS = 3;
const BACKOFF_BASE_MS = 5 * 60 * 1000; // 5 min
const BACKOFF_MAX_MS = 2 * 60 * 60 * 1000; // 2 t
const BATCH = 50;

const DM_CHANNELS = ["instagram_dm", "facebook_dm", "tiktok_dm"] as const;
type DmChannel = (typeof DM_CHANNELS)[number];

export function backoffForAttempts(attempts: number): number {
  const exp = Math.max(0, attempts);
  const wait = BACKOFF_BASE_MS * Math.pow(2, exp);
  return Math.min(wait, BACKOFF_MAX_MS);
}

/**
 * Klassifiser DM-feil. Permanente feil prøves ikke på nytt — de
 * markeres manualFollowupRequired umiddelbart slik at agenten kan
 * rotere token / re-koble kontoen.
 *
 *   - missing_credential / missing_routing_metadata / unsupported_provider
 *     ⇒ permanent (oppsett-problem, ikke API-utfall).
 *   - meta:4xx, tiktok:4xx (HTTP 4xx) ⇒ permanent (token utløpt,
 *     mangler permissions, ugyldig recipient).
 *   - tiktok:CODE:msg (business-error-kode) ⇒ permanent (vanligvis
 *     token/permission-relatert, og vi har ingen pålitelig retry-policy).
 *   - meta:5xx, tiktok:5xx, network/exception ⇒ transient ⇒ retry.
 */
export function isPermanentDmError(error: string | null | undefined): boolean {
  if (!error) return false;
  if (error === "missing_credential") return true;
  if (error === "missing_routing_metadata") return true;
  if (error === "unsupported_provider") return true;
  if (/^(meta|tiktok):4\d\d(?::|$)/.test(error)) return true;
  if (/^tiktok:\d+:/.test(error)) return true;
  return false;
}

export function isRetryableDispatchMeta(meta: DispatchMeta | null | undefined): boolean {
  if (!meta) return false;
  if (meta.manualFollowupRequired === true) return false;
  if (meta.ok !== false) return false;
  if (isPermanentDmError(meta.error)) return false;
  return true;
}

export interface HelpdeskDmReplyRetryResult {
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
  sentAt: Date;
  dispatchMeta: DispatchMeta;
}

export async function processHelpdeskDmReplyRetries(
  now: Date = new Date(),
): Promise<HelpdeskDmReplyRetryResult> {
  let rawRows: Array<{
    id: string;
    tenant_id: string;
    ticket_id: string;
    body_text: string;
    sent_at: Date;
    dispatch_meta: unknown;
  }>;
  try {
    const result = await db.execute(sql`
      SELECT m.id, m.tenant_id, m.ticket_id, m.body_text, m.sent_at, m.dispatch_meta
      FROM helpdesk_ticket_messages m
      JOIN helpdesk_tickets t ON t.id = m.ticket_id
      WHERE m.author_kind = 'agent'
        AND m.is_internal_note = false
        AND m.dispatch_meta IS NOT NULL
        AND t.channel IN ('instagram_dm', 'facebook_dm', 'tiktok_dm')
        AND COALESCE((m.dispatch_meta->>'manualFollowupRequired')::boolean, false) = false
        AND (m.dispatch_meta->>'ok')::boolean = false
      ORDER BY m.sent_at ASC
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
    sentAt: r.sent_at instanceof Date ? r.sent_at : new Date(r.sent_at),
    dispatchMeta: (r.dispatch_meta as DispatchMeta | null) ?? {},
  }));

  let attempted = 0;
  let succeeded = 0;
  let failed = 0;
  let exhausted = 0;
  let skipped = 0;

  for (const cand of candidates) {
    // Permanent-feil-snapping: markeres manualFollowupRequired uten å
    // konsumere et retry-forsøk.
    if (isPermanentDmError(cand.dispatchMeta.error)) {
      const meta: DispatchMeta = {
        ...cand.dispatchMeta,
        manualFollowupRequired: true,
      };
      try {
        await db.update(helpdeskTicketMessages)
          .set({ dispatchMeta: meta })
          .where(eq(helpdeskTicketMessages.id, cand.id));
        exhausted++;
        logger.warn(TAG, "permanent DM-feil — overlater til manuell oppfølging", {
          ticketId: cand.ticketId,
          messageId: cand.id,
          error: cand.dispatchMeta.error,
        });
      } catch (err) {
        logger.warn(TAG, "kunne ikke flagge permanent feil", {
          messageId: cand.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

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
    if (!ticket || !DM_CHANNELS.includes(ticket.channel as DmChannel)) {
      skipped++;
      continue;
    }
    const ticketMeta = (ticket.metadata ?? {}) as { externalAccountId?: string };
    const externalAccountId = ticketMeta.externalAccountId;
    const conversationId = ticket.channelExternalId;
    if (!externalAccountId || !conversationId) {
      // Mangler routing — flag som permanent uten å konsumere retry.
      const meta: DispatchMeta = {
        ...cand.dispatchMeta,
        error: "missing_routing_metadata",
        manualFollowupRequired: true,
      };
      try {
        await db.update(helpdeskTicketMessages)
          .set({ dispatchMeta: meta })
          .where(eq(helpdeskTicketMessages.id, cand.id));
      } catch {
        // ignorert — logges allerede av neste iterasjon
      }
      exhausted++;
      continue;
    }

    attempted++;
    let result;
    try {
      result = await sendSocialDmReply({
        tenantId: cand.tenantId,
        provider: ticket.channel as DmChannel,
        externalAccountId,
        conversationId,
        bodyText: cand.bodyText,
      });
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    // Hvis nytt forsøk gir permanent feil, marker som uttømt umiddelbart
    // i stedet for å vente på MAX_ATTEMPTS.
    const newErrorIsPermanent = result.ok === false && isPermanentDmError(result.error);

    const { meta: newMeta, sentForReal, exhausted: isExhausted } = buildRetryDispatchMeta(
      {
        prev: cand.dispatchMeta,
        sentAt: cand.sentAt,
        attemptedAt: now,
        result,
      },
      MAX_ATTEMPTS,
    );

    if (newErrorIsPermanent) {
      newMeta.manualFollowupRequired = true;
    }
    const reallyExhausted = isExhausted || newErrorIsPermanent;

    if (sentForReal) {
      succeeded++;
    } else {
      failed++;
      if (reallyExhausted) {
        exhausted++;
        logger.warn(TAG, "auto-retry uttømt — overlater til manuell oppfølging", {
          ticketId: cand.ticketId,
          messageId: cand.id,
          attempts: newMeta.retryAttempts,
          error: result.error ?? null,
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
