// Task #1127 — Outbox-flush for `communication_logs`-rader som er køet
// av AI-copilot-handlingen `reactivate_cancelled_subscription`
// (server/ai-copilot.ts). Copilot oppretter rader med
// channel='email', type='subscription_winback', status='queued' og
// `recipientAddress='subscription:<id>'` (placeholder). Denne flushen
// resolver faktisk e-postadresse via subscription → customer, renderer
// `subscription_winback`-malen og sender via dispatcher. Marker raden
// 'sent' med messageId i metadata, eller 'failed' med errorMessage.
//
// Task #1142 — Forbigående feil (Resend nede, render-feil osv.) skal
// IKKE markere raden permanent feilet på første forsøk. Etter en feil
// settes `retryCount += 1` og `nextRetryAt = now + backoff`. Raden
// blir liggende som `status='queued'` så neste flush plukker den opp
// når `nextRetryAt <= NOW()`. Etter MAX_ATTEMPTS regnes raden som
// permanent feilet (`status='failed'`) og daily-alert-jobben varsler.
// Permanente skip-grunner (manglende mottaker, engine-policy) retryes
// aldri — de feiler med en gang og bidrar til daily-alert-summen.

import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../db";
import { communicationLogs } from "@shared/schema/system";
import { subscriptions, customers } from "@shared/schema/orders";
import { sendCustomerEmail } from "../services/email/dispatcher";
import type { EmailDispatchResult, SendCustomerEmailArgs } from "../services/email/dispatcher";
import { logger } from "../logger";
import { computeRetryDecision, MAX_ATTEMPTS } from "./retry-policy";

// Task #1147 — DI-seam så integrasjonstester kan injisere en mock for
// `sendCustomerEmail` uten å treffe Resend. Default holder produksjons-
// stien uendret. Brukes KUN av tester; prod-koden kaller flushen med
// tom opts og får dermed den ekte dispatcheren.
export type WinbackEmailSender = (args: SendCustomerEmailArgs) => Promise<EmailDispatchResult>;

interface WinbackMeta {
  subscriptionId?: string;
  customerId?: string;
  discountPct?: number;
  suggestionId?: string;
}

export interface OutboxFlushResult {
  processed: number;
  sent: number;
  failed: number;
  retried: number;
  skipped: number;
}

/** Marker raden som permanent feilet (gitt opp). Daglig alert-jobb
 *  fanger disse opp via `status='failed' AND retryCount >= MAX`. */
async function markFinalFailed(rowId: string, meta: WinbackMeta, errorMessage: string, attempts: number): Promise<void> {
  await db
    .update(communicationLogs)
    .set({
      status: "failed",
      errorMessage: errorMessage.slice(0, 1000),
      retryCount: attempts,
      nextRetryAt: null,
      metadata: {
        ...meta,
        finalFailedAt: new Date().toISOString(),
        attempts,
      },
    })
    .where(eq(communicationLogs.id, rowId));
}

/** Etter en forbigående feil: bump retryCount og sett nextRetryAt. */
async function scheduleRetry(rowId: string, meta: WinbackMeta, errorMessage: string, nextRetryCount: number, nextRetryAt: Date): Promise<void> {
  await db
    .update(communicationLogs)
    .set({
      // Status forblir 'queued' så fetch-en plukker raden opp neste runde.
      status: "queued",
      errorMessage: errorMessage.slice(0, 1000),
      retryCount: nextRetryCount,
      nextRetryAt,
      metadata: {
        ...meta,
        lastErrorAt: new Date().toISOString(),
        lastError: errorMessage.slice(0, 1000),
        attempts: nextRetryCount,
      },
    })
    .where(eq(communicationLogs.id, rowId));
}

/** Felles wrapper som avgjør om en feil er permanent skip eller skal
 *  retryes med backoff. */
async function handleFailure(
  rowId: string,
  meta: WinbackMeta,
  errorMessage: string,
  currentRetryCount: number,
  now: Date,
): Promise<"retried" | "failed"> {
  const decision = computeRetryDecision(currentRetryCount, now);
  if (decision.shouldRetry && decision.nextRetryAt) {
    await scheduleRetry(rowId, meta, errorMessage, decision.nextRetryCount, decision.nextRetryAt);
    return "retried";
  }
  await markFinalFailed(rowId, meta, errorMessage, decision.nextRetryCount);
  return "failed";
}

export async function processCommunicationOutboxFlush(
  opts: { limit?: number; now?: Date; emailSender?: WinbackEmailSender } = {},
): Promise<OutboxFlushResult> {
  const limit = opts.limit ?? 50;
  const now = opts.now ?? new Date();
  const emailSender: WinbackEmailSender = opts.emailSender ?? sendCustomerEmail;

  // Plukk opp queued-rader som enten er nye (nextRetryAt IS NULL) eller
  // hvor backoff-vinduet har passert. Vi tar IKKE opp rader som har
  // `status='failed'` — de regnes som permanent gitt opp og fanges av
  // daily-alert-jobben.
  const rows = await db
    .select()
    .from(communicationLogs)
    .where(
      and(
        eq(communicationLogs.status, "queued"),
        eq(communicationLogs.channel, "email"),
        eq(communicationLogs.type, "subscription_winback"),
        or(
          isNull(communicationLogs.nextRetryAt),
          lte(communicationLogs.nextRetryAt, now),
        ),
      ),
    )
    .limit(limit);

  let sent = 0;
  let failed = 0;
  let retried = 0;
  let skipped = 0;

  for (const row of rows) {
    const meta = (row.metadata ?? {}) as WinbackMeta;
    const currentRetryCount = row.retryCount ?? 0;

    let customerId = meta.customerId ?? null;
    if (!customerId && meta.subscriptionId) {
      const [sub] = await db
        .select({ customerId: subscriptions.customerId })
        .from(subscriptions)
        .where(eq(subscriptions.id, meta.subscriptionId))
        .limit(1);
      customerId = sub?.customerId ?? null;
    }

    if (!customerId) {
      // Permanent skip — manglende kunde-id endrer seg ikke ved retry.
      await markFinalFailed(row.id, meta, "missing_customer_id", currentRetryCount);
      failed++;
      continue;
    }

    const [customer] = await db
      .select({ id: customers.id, email: customers.email })
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);

    let frontId: string | null = null;
    if (meta.subscriptionId) {
      const [sub] = await db
        .select({ frontId: subscriptions.frontId })
        .from(subscriptions)
        .where(eq(subscriptions.id, meta.subscriptionId))
        .limit(1);
      frontId = sub?.frontId ?? null;
    }

    if (!customer?.email) {
      await markFinalFailed(row.id, meta, "no_recipient_email", currentRetryCount);
      failed++;
      continue;
    }

    const baseUrl = process.env.PUBLIC_BASE_URL ?? "https://betakaroten.plus";
    const discountPct = String(meta.discountPct ?? 15);

    // Task #2518 — bygg personlig anbefalings-blokk for vinn-tilbake-
    // mailen (logger impressions + bygger sporings-URLer).
    let recommendedProductsHtml = "";
    try {
      const { buildEmailRecommendationsBlock } = await import(
        "../services/email/recommendations-block"
      );
      const recs = await buildEmailRecommendationsBlock({
        kind: "subscription_winback",
        customerId,
        frontId,
        baseUrl,
        limit: 4,
      });
      recommendedProductsHtml = recs.html;
    } catch (err) {
      logger.warn("OutboxFlush", "recommendations build failed", { err: String(err), customerId });
    }

    try {
      const result = await emailSender({
        kind: "subscription_winback",
        customerId,
        frontId,
        variables: {
          discountPct,
          reactivateUrl: `${baseUrl}/min-side/abonnement?reaktiver=1`,
          minSideUrl: `${baseUrl}/min-side`,
          recommendedProducts: recommendedProductsHtml,
        },
      });

      if (result.status === "sent" || result.status === "duplicate") {
        await db
          .update(communicationLogs)
          .set({
            status: "sent",
            sentAt: new Date(),
            recipientAddress: customer.email,
            errorMessage: null,
            nextRetryAt: null,
            metadata: {
              ...meta,
              messageId: result.messageId,
              outboxId: result.outboxId,
              dispatchStatus: result.status,
            },
          })
          .where(eq(communicationLogs.id, row.id));
        sent++;
      } else if (result.status === "skipped") {
        // Engine-mode 'never' / Woo aktiv osv. — permanent skip,
        // raden får 'failed' med klar begrunnelse så driftsteamet ser
        // den i utboksen, men vi varsler ikke daglig (skipped != feil).
        await db
          .update(communicationLogs)
          .set({
            status: "failed",
            errorMessage: `skipped: ${result.reason ?? "engine_policy"}`,
            nextRetryAt: null,
            retryCount: currentRetryCount,
            metadata: {
              ...meta,
              finalSkippedAt: new Date().toISOString(),
              skipReason: result.reason ?? "engine_policy",
            },
          })
          .where(eq(communicationLogs.id, row.id));
        skipped++;
      } else {
        // Forbigående send-feil — retry med backoff.
        const outcome = await handleFailure(
          row.id,
          meta,
          result.reason ?? "send_failed",
          currentRetryCount,
          now,
        );
        if (outcome === "retried") retried++;
        else failed++;
      }
    } catch (err) {
      const outcome = await handleFailure(row.id, meta, String(err), currentRetryCount, now);
      if (outcome === "retried") retried++;
      else failed++;
    }
  }

  if (rows.length > 0) {
    logger.info(
      "OutboxFlush",
      `subscription_winback: ${rows.length} rader behandlet — ${sent} sendt, ${retried} schedulert for retry, ${failed} permanent feilet, ${skipped} skippet`,
    );
  }

  return { processed: rows.length, sent, failed, retried, skipped };
}

/** Eksportert for daily-alert-jobben: rader som har gitt opp etter
 *  MAX_ATTEMPTS forsøk (status='failed' AND retryCount >= MAX og
 *  ikke en permanent skip-grunn). */
export async function listFinalFailedWinbackRows(opts: { limit?: number } = {}) {
  const limit = opts.limit ?? 100;
  return db
    .select({
      id: communicationLogs.id,
      type: communicationLogs.type,
      recipientAddress: communicationLogs.recipientAddress,
      errorMessage: communicationLogs.errorMessage,
      retryCount: communicationLogs.retryCount,
      createdAt: communicationLogs.createdAt,
      metadata: communicationLogs.metadata,
    })
    .from(communicationLogs)
    .where(
      and(
        eq(communicationLogs.status, "failed"),
        eq(communicationLogs.type, "subscription_winback"),
        sql`${communicationLogs.retryCount} >= ${MAX_ATTEMPTS}`,
      ),
    )
    .limit(limit);
}
