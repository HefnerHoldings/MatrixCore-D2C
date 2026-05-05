// Task #1127 — Outbox-flush for `communication_logs`-rader som er køet
// av AI-copilot-handlingen `reactivate_cancelled_subscription`
// (server/ai-copilot.ts). Copilot oppretter rader med
// channel='email', type='subscription_winback', status='queued' og
// `recipientAddress='subscription:<id>'` (placeholder). Denne flushen
// resolver faktisk e-postadresse via subscription → customer, renderer
// `subscription_winback`-malen og sender via dispatcher. Marker raden
// 'sent' med messageId i metadata, eller 'failed' med errorMessage.

import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { communicationLogs } from "@shared/schema/system";
import { subscriptions, customers } from "@shared/schema/orders";
import { sendCustomerEmail } from "../services/email/dispatcher";
import { logger } from "../logger";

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
  skipped: number;
}

export async function processCommunicationOutboxFlush(
  opts: { limit?: number } = {},
): Promise<OutboxFlushResult> {
  const limit = opts.limit ?? 50;

  const rows = await db
    .select()
    .from(communicationLogs)
    .where(
      and(
        eq(communicationLogs.status, "queued"),
        eq(communicationLogs.channel, "email"),
        eq(communicationLogs.type, "subscription_winback"),
      ),
    )
    .limit(limit);

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of rows) {
    const meta = (row.metadata ?? {}) as WinbackMeta;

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
      await db
        .update(communicationLogs)
        .set({ status: "failed", errorMessage: "missing_customer_id" })
        .where(eq(communicationLogs.id, row.id));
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
      await db
        .update(communicationLogs)
        .set({ status: "failed", errorMessage: "no_recipient_email" })
        .where(eq(communicationLogs.id, row.id));
      failed++;
      continue;
    }

    const baseUrl = process.env.PUBLIC_BASE_URL ?? "https://betakaroten.plus";
    const discountPct = String(meta.discountPct ?? 15);

    try {
      const result = await sendCustomerEmail({
        kind: "subscription_winback",
        customerId,
        frontId,
        variables: {
          discountPct,
          reactivateUrl: `${baseUrl}/min-side/abonnement?reaktiver=1`,
          minSideUrl: `${baseUrl}/min-side`,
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
        // Engine-mode 'never' / Woo aktiv osv. — la raden bli liggende som
        // 'failed' med klar begrunnelse så driftsteamet ser den i utboksen.
        await db
          .update(communicationLogs)
          .set({
            status: "failed",
            errorMessage: `skipped: ${result.reason ?? "engine_policy"}`,
          })
          .where(eq(communicationLogs.id, row.id));
        skipped++;
      } else {
        await db
          .update(communicationLogs)
          .set({
            status: "failed",
            errorMessage: (result.reason ?? "send_failed").slice(0, 1000),
          })
          .where(eq(communicationLogs.id, row.id));
        failed++;
      }
    } catch (err) {
      await db
        .update(communicationLogs)
        .set({
          status: "failed",
          errorMessage: String(err).slice(0, 1000),
        })
        .where(eq(communicationLogs.id, row.id));
      failed++;
    }
  }

  if (rows.length > 0) {
    logger.info(
      "OutboxFlush",
      `subscription_winback: ${rows.length} rader behandlet — ${sent} sendt, ${failed} feilet, ${skipped} skippet`,
    );
  }

  return { processed: rows.length, sent, failed, skipped };
}
