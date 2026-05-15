// Task #2004 (RR-2) — Auto-decision-motor for selvbetjente retur-saker.
//
// Vurderer hver `withdrawal_request` umiddelbart etter innsending og
// avgjør én av fire utfall:
//   - "auto_approve"   alle hard-gates passerer + ingen blokkerende soft-flagg
//   - "manual_review"  noe må ses på av agent (tracking ok men > beløpsgrense,
//                      type ≠ angrerett, soft-flagg trigget, snooze-maks brukt opp)
//   - "auto_reject"    åpenbart ute av regelverket (utløpt frist, andre/tredje
//                      leveranse i abo)
//   - "snoozed"        tracking-status mangler ('delivered' ikke registrert
//                      enda) — snooze-jobben prøver på nytt hver N timer
//
// Motoren er todelt:
//   1) `decideReturn(input)` — REN funksjon (testbar uten DB-kall) som tar
//      en kontekst-snapshot og returnerer { decision, reasons, softFlags }.
//   2) `evaluateAndPersist(withdrawalId)` — innebar SIDE-EFFEKTER:
//      laster ordre/abo/policy/shipment, kjører decideReturn, persisterer
//      utfallet på raden, oppretter support-tråd (type B/C/D / soft-flagg),
//      setter sub.pending_first_delivery_withdrawal når relevant, og
//      audit-logger.
//
// Trigges fra:
//   - `POST /api/storefront/v1/returns` (rett etter insert)
//   - `runHourlyTasks` snooze-job (hver time, med 6 t-guard pr. rad)
//   - `POST /api/admin/withdrawals/:id/auto-decision/override` (re-run)
//
// Norsk: vi snakker om "saker", ikke "withdrawals", i logger og
// brukervendte tekster — engelske kolonnenavn er kun for DB-konvensjon.

import { db } from "../db";
import { sql, eq, and, desc, inArray, gte } from "drizzle-orm";
import {
  withdrawalRequests,
  orders,
  shipments,
  subscriptions,
  supportThreads,
} from "@shared/schema";
import { logger } from "../logger";
import { getReturnPolicy, type ReturnPolicy } from "./return-policy";

const TAG = "ReturnAutoDecision";

// ---------------------------------------------------------------------
// Typer
// ---------------------------------------------------------------------
export type AutoDecision =
  | "auto_approve"
  | "manual_review"
  | "auto_reject"
  | "snoozed";

export interface AutoDecisionReason {
  code: string;            // maskin-lesbar kode (test-bar, stabil)
  message: string;         // norsk forklaring (vises i admin-UI)
  data?: Record<string, unknown>;
}

export interface DecisionResult {
  decision: AutoDecision;
  reasons: AutoDecisionReason[];     // hard-gates som trigget utfallet
  softFlags: AutoDecisionReason[];   // soft-flagg (informativt)
}

export interface DecisionInput {
  // Selve saken
  requestType: string | null;            // 'angrerett' | 'reklamasjon' | 'bytt' | 'annet'
  proposedRefundAmountOre: number;
  customerPhotoPath: string | null;
  fraudFlagged90d: boolean;              // RR-1 skrev allerede til auto_decision_reason
  fraud90dCount: number;                 // høyest blant identifikatorene
  historicalReturnsAllTime: number;      // totalt antall tidl. saker for kunden

  // Ordre-snapshot
  orderId: string;
  orderValueOre: number;
  withdrawalDeadline: Date | null;       // levert + 14 dg (lagret på ordre)
  hasOpenComplaintOnSameOrder: boolean;  // annen åpen sak (utenom denne)

  // Tracking-snapshot fra siste shipment
  shipmentDelivered: boolean;
  shipmentDeliveredAt: Date | null;
  hasShipment: boolean;                  // false → ikke sendt enda → ikke snooze, men reject
  snoozeRetryCount: number;              // teller hvor mange ganger denne saken er snoozet

  // Abo-snapshot (null = ikke abo-ordre)
  subscription: {
    id: string;
    firstDeliveryOrderId: string | null;
  } | null;

  // Policy
  policy: Pick<ReturnPolicy,
    | "withdrawalWindowDays"
    | "autoApproveMaxAmountOre"
    | "softFlagLargeOrderOre"
    | "historicalReturnsSoftFlag"
    | "snoozeMaxRetries"
  >;

  now?: Date;
}

// ---------------------------------------------------------------------
// REN beslutningsfunksjon — testbar uten DB.
// ---------------------------------------------------------------------
export function decideReturn(input: DecisionInput): DecisionResult {
  const reasons: AutoDecisionReason[] = [];
  const softFlags: AutoDecisionReason[] = [];
  const now = input.now ?? new Date();

  // ---------- Soft-flagg (kun varsel) ----------
  if (input.orderValueOre >= input.policy.softFlagLargeOrderOre) {
    softFlags.push({
      code: "soft_large_order",
      message: `Stor ordre (${(input.orderValueOre / 100).toFixed(0)} kr) — vurder ekstra sjekk.`,
      data: { orderValueOre: input.orderValueOre, threshold: input.policy.softFlagLargeOrderOre },
    });
  }
  if (input.historicalReturnsAllTime >= input.policy.historicalReturnsSoftFlag) {
    softFlags.push({
      code: "soft_historical_returns",
      message: `Kunden har ${input.historicalReturnsAllTime} tidligere returer historisk.`,
      data: { count: input.historicalReturnsAllTime, threshold: input.policy.historicalReturnsSoftFlag },
    });
  }

  // ---------- Hard-gate: type ≠ angrerett → manual review ----------
  // Reklamasjon/bytt/annet krever alltid agent-vurdering. Vi oppretter
  // også en support-tråd med all kontekst (gjøres i evaluateAndPersist).
  if (input.requestType && input.requestType !== "angrerett") {
    reasons.push({
      code: "non_angrerett_request_type",
      message: `Type "${input.requestType}" krever manuell saksbehandling.`,
      data: { requestType: input.requestType },
    });
    return { decision: "manual_review", reasons, softFlags };
  }

  // ---------- Hard-gate: tracking ----------
  // Hvis shipment ikke finnes (ordren er ikke sendt enda) → kunden kan
  // ikke ha mottatt varen → angrerett gir ikke mening enda. Rute til
  // manual review (ikke snooze, da agent må sjekke om bestillingen
  // faktisk er gyldig).
  if (!input.hasShipment) {
    reasons.push({
      code: "shipment_missing",
      message: "Ordren er ikke registrert som sendt — saksbehandler må sjekke status.",
    });
    return { decision: "manual_review", reasons, softFlags };
  }
  // Shipment finnes, men ikke 'delivered' ennå — snooze maks N ganger,
  // deretter rute til manual review.
  if (!input.shipmentDelivered) {
    if (input.snoozeRetryCount >= input.policy.snoozeMaxRetries) {
      reasons.push({
        code: "snooze_exhausted",
        message: `Tracking-status mangler etter ${input.snoozeRetryCount} forsøk — saksbehandler må sjekke pakken manuelt.`,
        data: { retries: input.snoozeRetryCount, max: input.policy.snoozeMaxRetries },
      });
      return { decision: "manual_review", reasons, softFlags };
    }
    reasons.push({
      code: "tracking_not_delivered_yet",
      message: "Pakken er ikke registrert levert ennå — prøver på nytt automatisk.",
      data: { retryCount: input.snoozeRetryCount },
    });
    return { decision: "snoozed", reasons, softFlags };
  }

  // ---------- Hard-gate: angrefrist (14 dg fra levering) ----------
  if (input.withdrawalDeadline && now > input.withdrawalDeadline) {
    reasons.push({
      code: "withdrawal_window_expired",
      message: `Angrefristen utløp ${input.withdrawalDeadline.toISOString().slice(0, 10)}.`,
      data: { deadline: input.withdrawalDeadline.toISOString() },
    });
    return { decision: "auto_reject", reasons, softFlags };
  }

  // ---------- Hard-gate: abo — kun første leveranse ----------
  if (input.subscription) {
    if (!input.subscription.firstDeliveryOrderId) {
      // Vi vet ikke hva første leveranse var (backfill ikke kjørt eller
      // ingen levering markert ennå) — rute til manual.
      reasons.push({
        code: "subscription_first_delivery_unknown",
        message: "Abonnementets første leveranse er ikke identifisert — manuell sjekk.",
      });
      return { decision: "manual_review", reasons, softFlags };
    }
    if (input.subscription.firstDeliveryOrderId !== input.orderId) {
      reasons.push({
        code: "subscription_not_first_delivery",
        message: "Angrerett gjelder kun første leveranse i abonnementet — kontakt kundeservice for senere leveranser.",
        data: { firstDeliveryOrderId: input.subscription.firstDeliveryOrderId },
      });
      return { decision: "auto_reject", reasons, softFlags };
    }
  }

  // ---------- Hard-gate: andre åpne saker på samme ordre ----------
  if (input.hasOpenComplaintOnSameOrder) {
    reasons.push({
      code: "open_complaint_exists",
      message: "Det finnes allerede en åpen sak på denne ordren — manuell vurdering.",
    });
    return { decision: "manual_review", reasons, softFlags };
  }

  // ---------- Hard-gate: fraud-teller ≥ terskel ----------
  if (input.fraudFlagged90d) {
    reasons.push({
      code: "fraud_threshold_exceeded",
      message: `Kunden har ${input.fraud90dCount} returer siste 90 dager — manuell vurdering.`,
      data: { count: input.fraud90dCount },
    });
    return { decision: "manual_review", reasons, softFlags };
  }

  // ---------- Hard-gate: beløp over auto-approve-grense ----------
  if (input.proposedRefundAmountOre > input.policy.autoApproveMaxAmountOre) {
    reasons.push({
      code: "amount_exceeds_auto_approve",
      message: `Beløpet (${(input.proposedRefundAmountOre / 100).toFixed(0)} kr) er over auto-godkjenn-grensen.`,
      data: {
        amountOre: input.proposedRefundAmountOre,
        limitOre: input.policy.autoApproveMaxAmountOre,
      },
    });
    return { decision: "manual_review", reasons, softFlags };
  }

  // ---------- Alle hard-gates passerte ----------
  // Soft-flagg blokkerer ikke, men speiles i auto_decision_reason så
  // agent ser dem hvis de leser saken i admin.
  reasons.push({
    code: "all_gates_passed",
    message: "Alle krav for auto-godkjennelse er oppfylt.",
  });
  return { decision: "auto_approve", reasons, softFlags };
}

// ---------------------------------------------------------------------
// SIDE-EFFEKT-laget: laster kontekst, kaller decideReturn, persisterer.
// ---------------------------------------------------------------------
export interface PersistResult {
  decision: AutoDecision;
  reasons: AutoDecisionReason[];
  softFlags: AutoDecisionReason[];
  supportThreadId: string | null;
}

export async function evaluateAndPersist(
  withdrawalId: string,
  opts?: { triggeredBy?: "submit" | "snooze" | "override"; adminUserId?: string | null },
): Promise<PersistResult | null> {
  const triggeredBy = opts?.triggeredBy ?? "submit";

  const [w] = await db.select().from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, withdrawalId)).limit(1);
  if (!w) {
    logger.warn(TAG, "evaluateAndPersist: ukjent withdrawal", { withdrawalId });
    return null;
  }

  const [order] = await db.select().from(orders).where(eq(orders.id, w.orderId)).limit(1);
  if (!order) {
    logger.warn(TAG, "evaluateAndPersist: ukjent ordre på sak", { withdrawalId, orderId: w.orderId });
    return null;
  }

  // Siste shipment for ordren — vi vurderer den nyeste 'delivered' eller
  // den nyeste i det hele tatt.
  const ships = await db.select()
    .from(shipments)
    .where(eq(shipments.orderId, order.id))
    .orderBy(desc(shipments.createdAt))
    .limit(5);
  const deliveredShip = ships.find((s) => s.status === "delivered" || s.deliveredAt !== null);
  const shipmentDelivered = !!deliveredShip;
  const shipmentDeliveredAt = deliveredShip?.deliveredAt ?? null;
  const hasShipment = ships.length > 0;

  // Abo-kobling: ordre kan tilhøre abo via orders.subscriptionId ELLER
  // som første ordre i en sub via subscriptions.sourceOrderId. Vi
  // sjekker begge.
  let subSnapshot: DecisionInput["subscription"] = null;
  if (order.subscriptionId) {
    const [s] = await db.select().from(subscriptions)
      .where(eq(subscriptions.id, order.subscriptionId)).limit(1);
    if (s) subSnapshot = { id: s.id, firstDeliveryOrderId: s.firstDeliveryOrderId };
  } else {
    // Sjekk om denne ordren er sourceOrder for en abo (gratis-fase / før
    // den første shipment-en har trigget firstDeliveryOrderId-update).
    const [s] = await db.select().from(subscriptions)
      .where(eq(subscriptions.sourceOrderId, order.id)).limit(1);
    if (s) subSnapshot = { id: s.id, firstDeliveryOrderId: s.firstDeliveryOrderId };
  }

  // Andre åpne saker på samme ordre (utenom denne).
  const otherOpen = await db.select({ id: withdrawalRequests.id })
    .from(withdrawalRequests)
    .where(and(
      eq(withdrawalRequests.orderId, order.id),
      inArray(withdrawalRequests.status, ["pending", "approved", "in_transit", "received", "received_inspecting"]),
    ));
  const hasOpenComplaintOnSameOrder = otherOpen.some((o) => o.id !== w.id);

  // Historisk teller (all-time) for kunde-id.
  let historicalReturnsAllTime = 0;
  if (w.customerId) {
    const r = await db.execute(sql`
      SELECT COUNT(*)::int AS c FROM withdrawal_requests
      WHERE customer_id = ${w.customerId} AND id <> ${w.id}
    `);
    const rows = (r as { rows?: Array<{ c?: number }> }).rows
      ?? (Array.isArray(r) ? (r as Array<{ c?: number }>) : []);
    historicalReturnsAllTime = Number(rows[0]?.c ?? 0);
  }

  // Hent fraud-info fra autoDecisionReason (skrevet av RR-1).
  const existingReason = (w.autoDecisionReason ?? {}) as {
    fraudSignals?: Array<{ count?: number; flagged?: boolean }>;
  };
  const fraud90dCount = (existingReason.fraudSignals ?? [])
    .reduce((m, s) => Math.max(m, Number(s.count ?? 0)), 0);
  const fraudFlagged90d = (existingReason.fraudSignals ?? []).some((s) => s.flagged === true);

  const policy = await getReturnPolicy();

  const input: DecisionInput = {
    requestType: w.requestType,
    proposedRefundAmountOre: Number(w.proposedRefundAmount ?? 0),
    customerPhotoPath: w.customerPhotoPath,
    fraudFlagged90d,
    fraud90dCount,
    historicalReturnsAllTime,
    orderId: order.id,
    orderValueOre: Number(order.orderValue ?? 0),
    withdrawalDeadline: order.withdrawalDeadline ?? null,
    hasOpenComplaintOnSameOrder,
    shipmentDelivered,
    shipmentDeliveredAt,
    hasShipment,
    snoozeRetryCount: Number(w.autoDecisionRetryCount ?? 0),
    subscription: subSnapshot,
    policy,
  };

  const result = decideReturn(input);

  // ---------- Persistér utfallet ----------
  const now = new Date();
  const updatedReason = {
    ...(existingReason as Record<string, unknown>),
    rr2: {
      decision: result.decision,
      reasons: result.reasons,
      softFlags: result.softFlags,
      decidedAt: now.toISOString(),
      triggeredBy,
    },
  };

  const updates: Record<string, unknown> = {
    autoDecision: result.decision,
    autoDecisionAt: now,
    autoDecisionReason: updatedReason,
    updatedAt: now,
  };

  if (result.decision === "snoozed") {
    const nextAttempt = new Date(now.getTime() + policy.snoozeIntervalHours * 60 * 60 * 1000);
    updates.autoDecisionNextAttemptAt = nextAttempt;
    updates.autoDecisionRetryCount = (Number(w.autoDecisionRetryCount ?? 0)) + 1;
  } else {
    // Tøm snooze-feltet når vi har en endelig avgjørelse.
    updates.autoDecisionNextAttemptAt = null;
  }

  // status-mapping: auto_approve → 'approved', auto_reject → 'rejected'.
  // manual_review og snoozed beholder 'pending' så agent ser dem i køen.
  if (result.decision === "auto_approve" && w.status === "pending") {
    updates.status = "approved";
  } else if (result.decision === "auto_reject" && w.status === "pending") {
    updates.status = "rejected";
  }

  // ---------- Support-tråd for type B/C/D + soft-flagg på manual ----------
  let supportThreadId: string | null = w.supportThreadId ?? null;
  const shouldOpenThread = !supportThreadId && (
    (w.requestType && w.requestType !== "angrerett")
    || (result.decision === "manual_review" && result.softFlags.length > 0)
  );
  if (shouldOpenThread) {
    try {
      const subject = w.requestType === "reklamasjon"
        ? `Reklamasjon på ordre ${order.id.slice(0, 8)}`
        : w.requestType === "bytt"
          ? `Bytte-forespørsel på ordre ${order.id.slice(0, 8)}`
          : `Retur-sak (${w.requestType ?? "annet"}) på ordre ${order.id.slice(0, 8)}`;
      const slaCategory = w.requestType === "reklamasjon" ? "refusjon" : "default";
      const [thread] = await db.insert(supportThreads).values({
        frontId: w.frontId ?? order.frontId ?? null,
        customerId: w.customerId ?? null,
        channel: "return_request",
        subject,
        status: "open",
        priority: result.softFlags.length > 0 ? "high" : "normal",
        slaCategory,
        metadata: {
          source: "rr2_auto_decision",
          withdrawalRequestId: w.id,
          orderId: order.id,
          requestType: w.requestType,
          customerReasonCode: w.customerReasonCode,
          customerReasonText: w.customerReasonText,
          customerPhotoPath: w.customerPhotoPath,
          decision: result.decision,
          reasons: result.reasons,
          softFlags: result.softFlags,
        },
      }).returning();
      supportThreadId = thread!.id;
      updates.supportThreadId = supportThreadId;
    } catch (err) {
      logger.warn(TAG, "support_thread insert failed", { withdrawalId: w.id, error: String(err) });
    }
  }

  await db.update(withdrawalRequests).set(updates).where(eq(withdrawalRequests.id, w.id));

  // ---------- Abo-flagg: marker pending_first_delivery_withdrawal ----------
  // RR-4 vil bruke flagget for å trigge auto-cancel av abonnementet
  // ved selve refusjonen. Vi markerer kun ved auto_approve på første
  // leveranse (regelen i decideReturn fanger andre leveranse).
  if (
    result.decision === "auto_approve"
    && subSnapshot
    && subSnapshot.firstDeliveryOrderId === order.id
  ) {
    try {
      await db.update(subscriptions)
        .set({ pendingFirstDeliveryWithdrawal: true, updatedAt: now })
        .where(eq(subscriptions.id, subSnapshot.id));
    } catch (err) {
      logger.warn(TAG, "subscription flag update failed", { subId: subSnapshot.id, error: String(err) });
    }
  }

  // ---------- Audit ----------
  try {
    await db.execute(sql`
      INSERT INTO audit_logs (action, entity_type, entity_id, admin_user, details)
      VALUES (
        'return_auto_decision',
        'withdrawal_request',
        ${w.id},
        ${opts?.adminUserId ?? null},
        ${JSON.stringify({
          decision: result.decision,
          reasons: result.reasons,
          softFlags: result.softFlags,
          triggeredBy,
          supportThreadId,
        })}::jsonb
      )
    `);
  } catch (err) {
    logger.warn(TAG, "audit_log insert failed", { withdrawalId: w.id, error: String(err) });
  }

  logger.info(TAG, `sak ${w.id} → ${result.decision}`, {
    withdrawalId: w.id,
    orderId: order.id,
    decision: result.decision,
    reasonCodes: result.reasons.map((r) => r.code),
    softCodes: result.softFlags.map((r) => r.code),
    triggeredBy,
    supportThreadId,
  });

  // Task #2006 (RR-4) — auto-approve trigger metode-valg + metode-spesifikk
  // e-post i bakgrunnen. Idempotent (hjelperen no-op'er hvis returnMethod
  // allerede er satt). Vi venter på resultatet så audit-loggen får med
  // riktig timestamp.
  if (result.decision === "auto_approve" && (updates.status === "approved" || w.status === "approved")) {
    try {
      const { applyReturnMethodAndNotify } = await import("./return-method-apply");
      await applyReturnMethodAndNotify(w.id);
    } catch (err) {
      logger.warn(TAG, "applyReturnMethodAndNotify feilet", { withdrawalId: w.id, error: String(err) });
    }
  }

  // Task #2373 — Lønnsomhetsmotor Fase 2: re-snapshot ordre-økonomi når
  // returen er besluttet (godkjent/refundert) så `return_cost_ore` og
  // `recomputed_at` reflekterer den faktiske tap-summen. Best-effort.
  if (w.orderId && (updates.status === "approved" || updates.status === "refunded")) {
    try {
      const { recomputeOrderEconomics } = await import("./profit-engine/order-economics");
      await recomputeOrderEconomics(w.orderId);
    } catch (err) {
      logger.warn(TAG, "recomputeOrderEconomics feilet", { withdrawalId: w.id, orderId: w.orderId, error: String(err) });
    }
  }

  return { ...result, supportThreadId };
}

// ---------------------------------------------------------------------
// Hjelp for shipment-service: når første leveranse markeres
// 'delivered' setter vi subscriptions.firstDeliveryOrderId hvis
// ordren tilhører en sub. Idempotent — gjør ingen oppdatering hvis
// feltet allerede er satt.
// ---------------------------------------------------------------------
export async function markSubscriptionFirstDeliveryIfApplicable(
  orderId: string,
  deliveredAt: Date,
): Promise<void> {
  try {
    const [order] = await db.select({
      id: orders.id,
      subscriptionId: orders.subscriptionId,
    }).from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) return;

    // Finn abonnementet via direkte FK eller via sourceOrderId.
    let sub: { id: string; firstDeliveryOrderId: string | null } | null = null;
    if (order.subscriptionId) {
      const [s] = await db.select({ id: subscriptions.id, firstDeliveryOrderId: subscriptions.firstDeliveryOrderId })
        .from(subscriptions).where(eq(subscriptions.id, order.subscriptionId)).limit(1);
      if (s) sub = s;
    } else {
      const [s] = await db.select({ id: subscriptions.id, firstDeliveryOrderId: subscriptions.firstDeliveryOrderId })
        .from(subscriptions).where(eq(subscriptions.sourceOrderId, order.id)).limit(1);
      if (s) sub = s;
    }
    if (!sub) return;
    if (sub.firstDeliveryOrderId) return; // idempotent

    await db.update(subscriptions).set({
      firstDeliveryOrderId: order.id,
      firstDeliveryDeliveredAt: deliveredAt,
      updatedAt: new Date(),
    }).where(eq(subscriptions.id, sub.id));

    logger.info(TAG, "abo: første leveranse markert", { subId: sub.id, orderId: order.id });
  } catch (err) {
    logger.warn(TAG, "markSubscriptionFirstDeliveryIfApplicable failed", { orderId, error: String(err) });
  }
}

// ---------------------------------------------------------------------
// Snooze-jobb (kalt fra runHourlyTasks). Plukker opp saker hvor
// auto_decision='snoozed' og next_attempt_at <= NOW(), kjører motoren
// på nytt. Returnerer antall behandlet.
// ---------------------------------------------------------------------
export async function processReturnAutoDecisionSnoozed(): Promise<{ processed: number; resolved: number }> {
  try {
    const due = await db.select({ id: withdrawalRequests.id })
      .from(withdrawalRequests)
      .where(and(
        eq(withdrawalRequests.autoDecision, "snoozed"),
        gte(sql`NOW()`, withdrawalRequests.autoDecisionNextAttemptAt),
      ))
      .limit(200);

    let resolved = 0;
    for (const row of due) {
      const r = await evaluateAndPersist(row.id, { triggeredBy: "snooze" });
      if (r && r.decision !== "snoozed") resolved += 1;
    }
    if (due.length > 0) {
      logger.info(TAG, `snooze-jobb: ${due.length} saker behandlet, ${resolved} ble resolved`);
    }
    return { processed: due.length, resolved };
  } catch (err) {
    logger.error(TAG, "snooze-jobb feilet", { error: String(err) });
    return { processed: 0, resolved: 0 };
  }
}
