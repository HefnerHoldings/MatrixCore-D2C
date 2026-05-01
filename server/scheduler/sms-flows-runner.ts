// Task #636 — SMS-flows runtime engine.
//
// Plukker opp aktive sms_flows-konfig og iverksetter steg-for-steg
// SMS-utsendinger basert på flow-trigger:
//   - "order_created"    → for hver ordre opprettet siste 24t
//   - "cart_abandoned"   → for hver forlatt handlekurv eligibleAt <= now
//
// Idempotens via sms_outbox UNIQUE (related_order_id, kind), der kind
// settes til `flow:${flowId}:${stepOrder}`. Hver kjøring loggføres i
// automation_runs slik at status-pillen i admin-UI er ærlig.
import { db } from "../db";
import { eq, and, gte, isNotNull, sql } from "drizzle-orm";
import {
  smsFlows,
  smsFlowSteps,
  smsOutbox,
  orders,
  abandonedCarts,
  type SmsFlow,
  type SmsFlowStep,
} from "@shared/schema";
import { startRun, finishRun } from "../services/automation/run-history";
import { logger } from "../logger";

const TAG = "SmsFlowsRunner";

function formatNorwegianPhone(phone: string): string {
  let cleaned = phone.replace(/\s+/g, "").replace(/[^+\d]/g, "");
  if (cleaned.startsWith("00")) cleaned = "+" + cleaned.slice(2);
  if (!cleaned.startsWith("+")) {
    if (cleaned.startsWith("47")) cleaned = "+" + cleaned;
    else cleaned = "+47" + cleaned;
  }
  return cleaned;
}

function interpolate(message: string, vars: Record<string, string>): string {
  return message.replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (_m, key) => vars[key] ?? "");
}

// SmsFlows.tsx lar admin skrive triggeren som fritekst (placeholder
// "forlatt-handlevogn, ordre-bekreftelse …"), så vi normaliserer
// canonical-formen før dispatch så ingen flow blir stille forbigått.
// Eksporteres for gjenbruk fra automation-flows-runner og legacy-gate.
export function normalizeSmsTrigger(raw: string | null | undefined): "order_created" | "cart_abandoned" | "manual" | null {
  if (!raw) return null;
  const s = raw.toLowerCase().trim().replace(/\s+/g, "-");
  if (["order_created", "order-created", "ordre-bekreftelse", "ordre_bekreftelse", "ny-ordre", "ny_ordre", "ordrebekreftelse"].includes(s)) {
    return "order_created";
  }
  if (["cart_abandoned", "cart-abandoned", "abandoned_cart", "abandoned-cart", "forlatt-handlevogn", "forlatt_handlevogn", "handlevogn", "forlatt-handlekurv", "forlatt_handlekurv"].includes(s)) {
    return "cart_abandoned";
  }
  if (["manual", "manuell"].includes(s)) return "manual";
  return null;
}

// True hvis det finnes minst én aktiv sms_flows-rad som mapper til
// cart_abandoned. Brukes av legacy abandoned-cart-scheduler for å
// gi konfigurerte flows eierskap til SMS-utsending uten å race.
export async function hasActiveCartAbandonedSmsFlow(): Promise<boolean> {
  const rows = await db.select({ trigger: smsFlows.trigger }).from(smsFlows).where(eq(smsFlows.isActive, true));
  return rows.some((r) => normalizeSmsTrigger(r.trigger) === "cart_abandoned");
}

interface QueueAttempt {
  ok: boolean;
  reason?: string;
  outboxId?: string;
  sent?: boolean;
}

async function dispatchOutboxRow(args: {
  outboxId: string;
  toPhone: string;
  body: string;
  flowId: string;
  frontId: string | null;
  orderId: string | null;
  customerId: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const { sendGenericSms } = await import("../sms");
  const r = await sendGenericSms({
    to: args.toPhone,
    body: args.body,
    type: "sms_flow",
    relatedEntityType: args.orderId ? "order" : "abandoned_cart",
    relatedEntityId: args.orderId ?? args.outboxId,
    frontId: args.frontId,
  });
  if (r.ok) {
    await db
      .update(smsOutbox)
      .set({ status: "sent", sentAt: new Date(), updatedAt: new Date(), attemptCount: sql`${smsOutbox.attemptCount} + 1` })
      .where(eq(smsOutbox.id, args.outboxId));
    return { ok: true };
  } else {
    await db
      .update(smsOutbox)
      .set({ status: "failed", lastError: r.error ?? "ukjent feil", updatedAt: new Date(), attemptCount: sql`${smsOutbox.attemptCount} + 1` })
      .where(eq(smsOutbox.id, args.outboxId));
    return { ok: false, error: r.error };
  }
}

async function queueFlowStep(args: {
  flow: SmsFlow;
  step: SmsFlowStep;
  toNumber: string;
  body: string;
  orderId: string | null;
  customerId: string | null;
  metadata: Record<string, unknown>;
  // For cart_abandoned: cartId bakes inn i `kind` slik at samme telefon
  // som forlater handlevognen flere ganger genererer ulike `kind` og
  // dermed ikke forblir suppressed for evig av (kind+toNumber)-dedupen.
  dedupeEntityId?: string | null;
}): Promise<QueueAttempt> {
  const { flow, step, toNumber, body, orderId, customerId, metadata, dedupeEntityId } = args;
  const kind = dedupeEntityId
    ? `flow:${flow.id}:${step.stepOrder}:e:${dedupeEntityId}`
    : `flow:${flow.id}:${step.stepOrder}`;
  const phone = (() => {
    try { return formatNorwegianPhone(toNumber); } catch { return null; }
  })();
  if (!phone) return { ok: false, reason: "invalid_phone" };

  // Idempotens: UNIQUE (related_order_id, kind) håndhevet i DB.
  // For cart_abandoned uten ordre: kind inneholder cartId, så
  // (kind + toNumber)-sjekken er per-cart og ikke per-telefon-for-evig.
  if (orderId) {
    const [existing] = await db
      .select({ id: smsOutbox.id, status: smsOutbox.status })
      .from(smsOutbox)
      .where(and(eq(smsOutbox.relatedOrderId, orderId), eq(smsOutbox.kind, kind)))
      .limit(1);
    if (existing) return { ok: false, reason: "duplicate", outboxId: existing.id };
  } else {
    // For cart-abandoned uten ordre: fall tilbake til (kind + toNumber).
    // Forventet liten kardinalitet siden vi rydder eligible-flagg etter.
    const [existing] = await db
      .select({ id: smsOutbox.id })
      .from(smsOutbox)
      .where(and(eq(smsOutbox.kind, kind), eq(smsOutbox.toNumber, phone)))
      .limit(1);
    if (existing) return { ok: false, reason: "duplicate", outboxId: existing.id };
  }

  const [row] = await db.insert(smsOutbox).values({
    frontId: flow.frontId,
    toNumber: phone,
    body,
    status: "queued",
    kind,
    relatedOrderId: orderId,
    relatedCustomerId: customerId,
    metadata,
  }).returning({ id: smsOutbox.id });
  return { ok: true, outboxId: row.id };
}

async function runOrderCreatedFlow(flow: SmsFlow, steps: SmsFlowStep[]): Promise<{ queued: number; sent: number; failed: number; skipped: number }> {
  // Plukker ordre opprettet de siste 24 timene som tilhører fronten
  // (eller global hvis flow.frontId er null).
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const cond = and(
    gte(orders.createdAt, since),
    isNotNull(orders.phone),
    flow.frontId ? eq(orders.frontId, flow.frontId) : undefined,
  );
  const recent = await db
    .select({
      id: orders.id,
      phone: orders.phone,
      firstName: orders.firstName,
      wooOrderId: orders.wooOrderId,
      customerId: orders.customerId,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(cond)
    .limit(500);

  let queued = 0;
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const order of recent) {
    if (!order.phone) { skipped++; continue; }
    const orderCreated = order.createdAt ? new Date(order.createdAt).getTime() : Date.now();
    for (const step of steps) {
      // Respekter delayMinutes: kun send hvis ordre er gammel nok.
      const orderAge = Date.now() - orderCreated;
      if (step.delayMinutes > 0 && orderAge < step.delayMinutes * 60 * 1000) {
        skipped++;
        continue;
      }
      const body = interpolate(step.message, {
        firstName: order.firstName ?? "kunde",
        orderNumber: order.wooOrderId ?? order.id,
      });
      const result = await queueFlowStep({
        flow,
        step,
        toNumber: order.phone,
        body,
        orderId: order.id,
        customerId: order.customerId ?? null,
        metadata: { trigger: "order_created", flowName: flow.name },
      });
      if (!result.ok || !result.outboxId) { skipped++; continue; }
      queued++;
      const phone = (() => { try { return formatNorwegianPhone(order.phone!); } catch { return null; } })();
      if (!phone) { failed++; continue; }
      const dispatch = await dispatchOutboxRow({
        outboxId: result.outboxId,
        toPhone: phone,
        body,
        flowId: flow.id,
        frontId: flow.frontId,
        orderId: order.id,
        customerId: order.customerId ?? null,
      });
      if (dispatch.ok) sent++; else failed++;
    }
  }
  return { queued, sent, failed, skipped };
}

async function runCartAbandonedFlow(flow: SmsFlow, steps: SmsFlowStep[]): Promise<{ queued: number; sent: number; failed: number; skipped: number }> {
  // Plukker forlatte handlekurver med phone som er eligible (ikke
  // allerede SMS-sendt).
  // abandoned_carts har ikke frontId-felt; vi behandler globalt og lar
  // første aktive cart_abandoned-flow ta jobben.
  const cond = and(
    isNotNull(abandonedCarts.phone),
    eq(abandonedCarts.smsSent, false),
  );
  const recent = await db
    .select({
      id: abandonedCarts.id,
      phone: abandonedCarts.phone,
      firstName: abandonedCarts.firstName,
    })
    .from(abandonedCarts)
    .where(cond)
    .limit(200);

  let queued = 0;
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const cart of recent) {
    if (!cart.phone) { skipped++; continue; }
    // For cart-abandoned bruker vi første steg (typisk én SMS).
    const step = steps[0];
    if (!step) { skipped++; continue; }
    const body = interpolate(step.message, {
      firstName: cart.firstName ?? "kunde",
    });
    const result = await queueFlowStep({
      flow,
      step,
      toNumber: cart.phone,
      body,
      orderId: null,
      customerId: null,
      metadata: { trigger: "cart_abandoned", cartId: cart.id, flowName: flow.name },
      dedupeEntityId: cart.id,
    });
    if (!result.ok || !result.outboxId) { skipped++; continue; }
    queued++;
    const phone = (() => { try { return formatNorwegianPhone(cart.phone!); } catch { return null; } })();
    if (!phone) { failed++; continue; }
    const dispatch = await dispatchOutboxRow({
      outboxId: result.outboxId,
      toPhone: phone,
      body,
      flowId: flow.id,
      frontId: flow.frontId,
      orderId: null,
      customerId: null,
    });
    if (dispatch.ok) {
      sent++;
      await db
        .update(abandonedCarts)
        .set({ smsSent: true, smsSentAt: new Date() })
        .where(eq(abandonedCarts.id, cart.id));
    } else {
      failed++;
    }
  }
  return { queued, sent, failed, skipped };
}

export async function processSmsFlowsJob(): Promise<void> {
  let activeFlows: SmsFlow[];
  try {
    activeFlows = await db.select().from(smsFlows).where(eq(smsFlows.isActive, true));
  } catch (err) {
    logger.warn(TAG, `List flows failed: ${String(err)}`);
    return;
  }
  if (activeFlows.length === 0) return;

  for (const flow of activeFlows) {
    const steps = await db
      .select()
      .from(smsFlowSteps)
      .where(eq(smsFlowSteps.flowId, flow.id))
      .orderBy(smsFlowSteps.stepOrder);
    if (steps.length === 0) continue;

    const runId = await startRun({
      kind: "sms_flow",
      referenceId: flow.id,
      frontId: flow.frontId,
      details: { trigger: flow.trigger, stepCount: steps.length },
    });

    try {
      // Normaliser trigger — admin kan ha skrevet "forlatt-handlevogn"
      // eller "ordre-bekreftelse" i fritekst-feltet, og uten dette
      // mapping-laget ville flyten blitt loggført som no-op.
      const canonical = normalizeSmsTrigger(flow.trigger);
      let result: { queued: number; sent: number; failed: number; skipped: number };
      if (canonical === "order_created") {
        result = await runOrderCreatedFlow(flow, steps);
      } else if (canonical === "cart_abandoned") {
        result = await runCartAbandonedFlow(flow, steps);
      } else {
        result = { queued: 0, sent: 0, failed: 0, skipped: 0 };
      }
      // Honest status: hvis ALLE forsøk feilet, marker run som failed
      // og varsle admin. Hvis noen lyktes, marker som completed med
      // delvis-feil i details.
      const allFailed = result.queued > 0 && result.sent === 0 && result.failed > 0;
      await finishRun({
        runId,
        status: allFailed ? "failed" : "completed",
        errorMessage: allFailed ? `Alle ${result.failed} SMS-forsøk feilet` : undefined,
        details: {
          trigger: flow.trigger,
          queued: result.queued,
          sent: result.sent,
          failed: result.failed,
          skipped: result.skipped,
        },
        notifyTitle: allFailed ? `SMS-flyt feilet: ${flow.name}` : undefined,
        notifyLink: allFailed ? "/admin/marked/sms" : undefined,
      });
      if (result.sent > 0 || result.failed > 0) {
        logger.info(TAG, `Flow "${flow.name}" (${flow.trigger}): sent ${result.sent}, failed ${result.failed}, skipped ${result.skipped}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await finishRun({
        runId,
        status: "failed",
        errorMessage: msg,
        notifyTitle: `SMS-flyt feilet: ${flow.name}`,
        notifyLink: "/admin/marked/sms",
      });
      logger.error(TAG, `Flow "${flow.name}" failed: ${msg}`);
    }
  }
}
