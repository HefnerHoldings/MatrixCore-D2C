// Task #1094 — Speil PSP-utløste refusjoner inn i `refunds`-tabellen.
//
// Når Stripe/Vipps/Klarna utløser en refusjon utenfor vårt admin-flow
// (f.eks. via PSP-dashbordet eller en charge.refunded fra en disputt),
// vil vår `refunds`-tabell mangle raden — og Refusjoner-skjermen i admin
// blir ufullstendig.
//
// Denne helperen kalles fra hver webhook-handler for `*.refunded`-events
// og oppretter en `refunds`-rad med `status='done'`, `createdBy='webhook'`
// hvis det ikke allerede finnes en med matchende `pspRefundReference`.
// Idempotent: gjenkalling av samme webhook lager ikke duplikater (både via
// payment_events-dedup på providerEventId og via vårt eksplisitte oppslag
// på pspRefundReference).

import { db } from "../../db";
import { eq } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import { auditLogs } from "@shared/schema";
import type { Payment } from "@shared/schema/payments";
import { logger } from "../../logger";

type Executor = typeof db | PgTransaction<any, any, any>;

const TAG = "MirrorPspRefund";
const SYSTEM_ACTOR = "system:psp_webhook";

const REASON_ENUM = new Set([
  "damaged",
  "wrong_item",
  "not_as_described",
  "late_delivery",
  "duplicate",
  "fraudulent",
  "requested_by_customer",
  "other",
]);

export interface MirrorPspRefundInput {
  payment: Payment;
  /** Stabil PSP-id for refusjonen (Stripe re_…, Vipps refund-reference, …). */
  pspRefundReference: string;
  /** Beløp i øre for THIS refusjon (ikke akkumulert). */
  amountOre: number;
  /** True hvis hele payments-raden er refundert etter denne hendelsen. */
  isFull: boolean;
  /** PSP-rapportert årsak; mappes til vårt enum, default `other`. */
  reason?: string | null;
  provider: "stripe" | "vipps" | "klarna";
}

export async function mirrorPspRefund(
  input: MirrorPspRefundInput,
  exec: Executor = db,
): Promise<void> {
  const { payment, pspRefundReference, amountOre, isFull, provider } = input;
  if (!payment.orderId) return;
  if (!pspRefundReference) return;
  if (!Number.isFinite(amountOre) || amountOre <= 0) return;

  try {
    const { ensureRefundsTables } = await import("../refunds-ensure");
    // `ensureRefundsTables` kjører DDL — må KJØRES på `db` (utenfor
    // eventuell tx), ellers krasjer den nestet i tx-en. Best-effort.
    await ensureRefundsTables();
    const { refunds } = await import("@shared/schema");
    const { orders } = await import("@shared/schema/orders");

    // Idempotency: skip hvis vi allerede har en rad med samme PSP-ref.
    const existing = await exec
      .select({ id: refunds.id })
      .from(refunds)
      .where(eq(refunds.pspRefundReference, pspRefundReference))
      .limit(1);
    if (existing.length > 0) return;

    const [order] = await exec
      .select()
      .from(orders)
      .where(eq(orders.id, payment.orderId))
      .limit(1);

    const reasonLower = (input.reason ?? "").toLowerCase();
    const mappedReason = REASON_ENUM.has(reasonLower) ? reasonLower : "other";

    const [created] = await exec
      .insert(refunds)
      .values({
        orderId: payment.orderId,
        frontId: order?.frontId ?? payment.frontId ?? null,
        customerId: order?.customerId ?? null,
        type: isFull ? "full" : "partial",
        amountOre,
        currency: payment.currency ?? "NOK",
        reason: mappedReason,
        status: "done",
        createdBy: "webhook",
        approvedBy: "webhook",
        approvedAt: new Date(),
        pspRefundReference,
        pspRefundedAt: new Date(),
      })
      .returning();

    if (!created) return;

    try {
      await exec.insert(auditLogs).values({
        adminUser: SYSTEM_ACTOR,
        action: "refund.psp_webhook_mirrored",
        entityType: "refund",
        entityId: created.id,
        details: {
          orderId: payment.orderId,
          paymentId: payment.id,
          provider,
          amountOre,
          type: isFull ? "full" : "partial",
          pspRefundReference,
        },
      });
    } catch (auditErr: unknown) {
      logger.error(TAG, "audit insert failed", {
        pspRefundReference,
        error: String(auditErr),
      });
    }
  } catch (err: unknown) {
    logger.error(TAG, "mirror failed", {
      provider,
      pspRefundReference,
      error: String(err),
    });
  }
}
