// State machine + admin actions for the internal subscription engine.
// All actions log to subscription_events for traceability in admin.

import * as subStorage from "../storage/subscriptions";
import type { Subscription, SubscriptionPlan } from "@shared/schema";
import { logger } from "../logger";

type ActionResult = { ok: boolean; subscription?: Subscription; error?: string };

// Task #748 — felles enqueue av 3-stegs win-back-flow. Idempotent på
// (subscriptionId, status='pending'). Kalles både fra cancelSubscription
// (immediate cancel) og fra scheduler/subscription-renewals.ts når et
// 'cancel at period end'-abonnement flippes til cancelled av period-end-
// jobben. Holder enqueue-logikken ett sted så vi ikke får divergerende
// tidsplaner.
export async function enqueueWinbackFlow(subscriptionId: string, customerId: string): Promise<void> {
  if (!subscriptionId || !customerId) return;
  try {
    const { db } = await import("../db");
    const { winbackQueue } = await import("@shared/schema");
    const { and, eq } = await import("drizzle-orm");
    const existing = await db
      .select({ id: winbackQueue.id })
      .from(winbackQueue)
      .where(and(eq(winbackQueue.subscriptionId, subscriptionId), eq(winbackQueue.status, "pending")))
      .limit(1);
    if (existing.length > 0) return;
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    await db.insert(winbackQueue).values([
      { subscriptionId, customerId, step: 1, fireAt: new Date(now + 7 * day), status: "pending", templateType: "winback_step1" },
      { subscriptionId, customerId, step: 2, fireAt: new Date(now + 21 * day), status: "pending", templateType: "winback_step2" },
      { subscriptionId, customerId, step: 3, fireAt: new Date(now + 45 * day), status: "pending", templateType: "winback_step3" },
    ]);
  } catch (err) {
    logger.error("SubscriptionActions", `Failed to enqueue winback flow: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function ensureInternal(sub: Subscription | undefined): Subscription | null {
  if (!sub) return null;
  if (sub.engine !== "internal") return null;
  return sub;
}

export async function pauseSubscription(id: string, opts: { until?: Date | null; actor?: string }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (sub.status === "cancelled" || sub.status === "completed") {
    return { ok: false, error: `Kan ikke pause et ${sub.status}-abonnement` };
  }
  const updated = await subStorage.updateSubscription(id, {
    status: "paused",
    pausedUntil: opts.until ?? null,
  });
  await subStorage.recordSubscriptionEvent({
    subscriptionId: id,
    kind: "paused",
    payload: { until: opts.until ? opts.until.toISOString() : null },
    actor: opts.actor || "admin",
  });
  return { ok: true, subscription: updated };
}

export async function resumeSubscription(id: string, opts: { actor?: string }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (sub.status !== "paused") {
    return { ok: false, error: `Kan ikke resume et ${sub.status}-abonnement` };
  }
  const updated = await subStorage.updateSubscription(id, {
    status: "active",
    pausedUntil: null,
  });
  await subStorage.recordSubscriptionEvent({
    subscriptionId: id,
    kind: "resumed",
    payload: {},
    actor: opts.actor || "admin",
  });
  return { ok: true, subscription: updated };
}

export async function skipNextCycle(id: string, opts: { actor?: string }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (!sub.nextBillingAt || !sub.cycleFrequencyUnit || !sub.cycleFrequencyValue) {
    return { ok: false, error: "Mangler syklus-konfig" };
  }
  const next = subStorage.computeNextBillingAt(sub.nextBillingAt, sub.cycleFrequencyUnit, sub.cycleFrequencyValue);
  const updated = await subStorage.updateSubscription(id, { nextBillingAt: next, nextPaymentDate: next });
  await subStorage.recordSubscriptionEvent({
    subscriptionId: id,
    kind: "skipped_cycle",
    payload: { fromDate: sub.nextBillingAt, toDate: next },
    actor: opts.actor || "admin",
  });
  return { ok: true, subscription: updated };
}

export async function cancelSubscription(id: string, opts: { atPeriodEnd: boolean; actor?: string }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (sub.status === "cancelled") return { ok: false, error: "Allerede kansellert" };
  const updated = opts.atPeriodEnd
    ? await subStorage.updateSubscription(id, { cancelAtPeriodEnd: true })
    : await subStorage.updateSubscription(id, {
        status: "cancelled",
        cancelledDate: new Date(),
        cancelAtPeriodEnd: false,
      });
  await subStorage.recordSubscriptionEvent({
    subscriptionId: id,
    kind: opts.atPeriodEnd ? "cancel_at_period_end" : "cancelled",
    payload: { atPeriodEnd: opts.atPeriodEnd },
    actor: opts.actor || "admin",
  });

  // Task #748 — planlegg win-back-flow (3 steg) KUN når abonnementet
  // faktisk kanselleres umiddelbart. Når kunden velger "avslutt ved
  // periodeslutt" er abonnementet fortsatt aktivt fram til
  // currentPeriodEnd — da hører ikke en win-back-epost hjemme. Den
  // aktuelle enqueueringa skjer når status flippes til 'cancelled'
  // (skjedd via period-end-jobben — se enqueueWinbackFlow-kallet i
  // scheduler/subscription-renewals.ts etter recordRenewalOrder).
  if (!opts.atPeriodEnd && sub.customerId) {
    await enqueueWinbackFlow(id, sub.customerId);
  }

  return { ok: true, subscription: updated };
}

// ---------- Plan swap with pro-rata ----------
//
// `swapPlan` is a richer alternative to `changePlan`:
//   * two timings ("immediate" vs "at_next_renewal")
//   * pro-rata credit/charge based on time remaining in the current cycle,
//     stored as the `nextPriceOverride` so it lands on the next renewal
//     invoice (or the immediately-rescheduled renewal).
//   * `plan_swapped` audit event with full proration payload.
//
// The math never returns a negative charge — if the unused credit is
// larger than the new plan's base price we clamp the override to 0 and
// surface the leftover credit in the event payload for manual handling.

export type SwapTiming = "immediate" | "at_next_renewal";
export type SwapScope = "any" | "same_product";

export async function listAllowedSwapTargets(
  subscriptionId: string,
  scope: SwapScope,
): Promise<SubscriptionPlan[]> {
  const sub = ensureInternal(await subStorage.getSubscription(subscriptionId));
  if (!sub) return [];
  const plans = await subStorage.listSubscriptionPlans();
  const active = plans.filter((p) => (p.status ?? "active") === "active" && p.id !== sub.planId);
  if (scope === "any") return active;
  const current = sub.planId ? plans.find((p) => p.id === sub.planId) : null;
  if (!current) return [];
  if (current.productId) {
    return active.filter((p) => p.productId === current.productId);
  }
  // Plans created before productId existed: fall back to slug prefix match
  // on productSlug, then to the same cycle unit. We never return the full
  // catalog when the source plan lacks productId — that would let the
  // customer jump across product families.
  if (current.productSlug) {
    return active.filter((p) => p.productSlug === current.productSlug);
  }
  return active.filter((p) => p.cycleFrequencyUnit === current.cycleFrequencyUnit);
}

async function assertSwapAllowed(
  subscriptionId: string,
  newPlanId: string,
  scope: SwapScope,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (scope === "any") return { ok: true };
  const allowed = await listAllowedSwapTargets(subscriptionId, scope);
  if (!allowed.some((p) => p.id === newPlanId)) {
    return { ok: false, error: "Denne planen er ikke tilgjengelig som bytte for dette abonnementet" };
  }
  return { ok: true };
}

export interface SwapProration {
  cycleDays: number;
  daysRemaining: number;
  oldRecurringAmount: number;
  newPlanPrice: number;
  unusedCreditOre: number;
  newChargeOre: number;
  netChargeOre: number;
  forfeitedCreditOre: number;
}

export interface SwapPreview {
  ok: true;
  fromPlanId: string | null;
  toPlanId: string;
  newPlanName: string;
  newCycleUnit: string;
  newCycleValue: number;
  currentNextBillingAt: string | null;
  immediateNextBillingAt: string;
  proration: SwapProration;
}

function diffDays(later: Date, earlier: Date): number {
  return Math.max(0, Math.round((later.getTime() - earlier.getTime()) / 86400000));
}

function cycleSpanDays(unit: string, value: number): number {
  const v = Math.max(1, value | 0);
  switch (unit) {
    case "day":   return v;
    case "week":  return v * 7;
    case "month": return v * 30;
    case "year":  return v * 365;
    default:      return v * 30;
  }
}

function computeProration(sub: Subscription, newPlanPrice: number): SwapProration {
  const unit = sub.cycleFrequencyUnit ?? "month";
  const value = sub.cycleFrequencyValue ?? 1;
  const cycleDays = cycleSpanDays(unit, value);
  const now = new Date();
  const nextAt = sub.nextBillingAt ? new Date(sub.nextBillingAt) : null;
  const daysRemaining = nextAt ? Math.min(cycleDays, diffDays(nextAt, now)) : 0;
  const oldRecurringAmount = sub.recurringAmount ?? 0;
  const unusedCreditOre = cycleDays > 0
    ? Math.round((oldRecurringAmount * daysRemaining) / cycleDays)
    : 0;
  const newChargeOre = Math.max(0, newPlanPrice | 0);
  const rawNet = newChargeOre - unusedCreditOre;
  const netChargeOre = Math.max(0, rawNet);
  const forfeitedCreditOre = rawNet < 0 ? -rawNet : 0;
  return {
    cycleDays,
    daysRemaining,
    oldRecurringAmount,
    newPlanPrice: newChargeOre,
    unusedCreditOre,
    newChargeOre,
    netChargeOre,
    forfeitedCreditOre,
  };
}

export async function previewSwapPlan(
  id: string,
  opts: { newPlanId: string; scope?: SwapScope },
): Promise<{ ok: false; error: string } | SwapPreview> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (sub.status === "cancelled") return { ok: false, error: "Kan ikke bytte plan på et kansellert abonnement" };
  const newPlan = await subStorage.getSubscriptionPlan(opts.newPlanId);
  if (!newPlan) return { ok: false, error: "Ny plan finnes ikke" };
  if ((newPlan.status ?? "active") !== "active") return { ok: false, error: "Ny plan er ikke aktiv" };
  if (newPlan.id === sub.planId) return { ok: false, error: "Allerede på denne planen" };
  const allowed = await assertSwapAllowed(id, newPlan.id, opts.scope ?? "any");
  if (!allowed.ok) return allowed;
  const proration = computeProration(sub, newPlan.basePrice);
  const immediateNextBillingAt = subStorage.computeNextBillingAt(
    new Date(),
    newPlan.cycleFrequencyUnit,
    newPlan.cycleFrequencyValue,
  );
  return {
    ok: true,
    fromPlanId: sub.planId ?? null,
    toPlanId: newPlan.id,
    newPlanName: newPlan.name,
    newCycleUnit: newPlan.cycleFrequencyUnit,
    newCycleValue: newPlan.cycleFrequencyValue,
    currentNextBillingAt: sub.nextBillingAt ? new Date(sub.nextBillingAt).toISOString() : null,
    immediateNextBillingAt: immediateNextBillingAt.toISOString(),
    proration,
  };
}

export async function swapPlan(
  id: string,
  opts: { newPlanId: string; timing: SwapTiming; actor?: string; scope?: SwapScope },
): Promise<ActionResult & { proration?: SwapProration; newPlanName?: string; newNextBillingAt?: Date | null }> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (sub.status === "cancelled") return { ok: false, error: "Kan ikke bytte plan på et kansellert abonnement" };
  const newPlan = await subStorage.getSubscriptionPlan(opts.newPlanId);
  if (!newPlan) return { ok: false, error: "Ny plan finnes ikke" };
  if ((newPlan.status ?? "active") !== "active") return { ok: false, error: "Ny plan er ikke aktiv" };
  if (newPlan.id === sub.planId) return { ok: false, error: "Allerede på denne planen" };
  const allowed = await assertSwapAllowed(id, newPlan.id, opts.scope ?? "any");
  if (!allowed.ok) return allowed;

  const proration = computeProration(sub, newPlan.basePrice);
  const isImmediate = opts.timing === "immediate";

  // For "at_next_renewal" we leave nextBillingAt alone — the new plan,
  // cycle, quantity and recurringAmount take effect at the next renewal
  // run because that worker reads these columns at fire-time.
  // For "immediate" we reset nextBillingAt = now + new cycle and store
  // the net charge as the next-renewal price override.
  const updates: Parameters<typeof subStorage.updateSubscription>[1] = {
    planId: newPlan.id,
    cycleFrequencyUnit: newPlan.cycleFrequencyUnit,
    cycleFrequencyValue: newPlan.cycleFrequencyValue,
    quantityPerDelivery: newPlan.quantityPerDelivery,
    recurringAmount: newPlan.basePrice,
    currentCycleNumber: 0,
  };
  if (isImmediate) {
    const nextAt = subStorage.computeNextBillingAt(
      new Date(),
      newPlan.cycleFrequencyUnit,
      newPlan.cycleFrequencyValue,
    );
    updates.nextBillingAt = nextAt;
    updates.nextPaymentDate = nextAt;
    updates.nextPriceOverride = proration.netChargeOre;
  }

  const updated = await subStorage.updateSubscription(id, updates);
  await subStorage.recordSubscriptionEvent({
    subscriptionId: id,
    kind: "plan_swapped",
    payload: {
      fromPlanId: sub.planId,
      toPlanId: newPlan.id,
      timing: opts.timing,
      proration,
      previousNextBillingAt: sub.nextBillingAt ? new Date(sub.nextBillingAt).toISOString() : null,
      newNextBillingAt: updated?.nextBillingAt ? new Date(updated.nextBillingAt).toISOString() : null,
    },
    actor: opts.actor || "admin",
  });
  return {
    ok: true,
    subscription: updated,
    proration,
    newPlanName: newPlan.name,
    newNextBillingAt: updated?.nextBillingAt ?? null,
  };
}

export async function changePlan(id: string, opts: { newPlanId: string; actor?: string }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  const newPlan = await subStorage.getSubscriptionPlan(opts.newPlanId);
  if (!newPlan) return { ok: false, error: "Ny plan finnes ikke" };
  const updated = await subStorage.updateSubscription(id, {
    planId: newPlan.id,
    cycleFrequencyUnit: newPlan.cycleFrequencyUnit,
    cycleFrequencyValue: newPlan.cycleFrequencyValue,
    quantityPerDelivery: newPlan.quantityPerDelivery,
    recurringAmount: newPlan.basePrice,
    // Reset cycle counter so welcome phases on new plan apply from the start.
    currentCycleNumber: 0,
  });
  await subStorage.recordSubscriptionEvent({
    subscriptionId: id,
    kind: "plan_changed",
    payload: { fromPlanId: sub.planId, toPlanId: newPlan.id },
    actor: opts.actor || "admin",
  });
  return { ok: true, subscription: updated };
}

export async function setNextBillingAt(id: string, opts: { date: Date; actor?: string }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  const updated = await subStorage.updateSubscription(id, {
    nextBillingAt: opts.date,
    nextPaymentDate: opts.date,
  });
  await subStorage.recordSubscriptionEvent({
    subscriptionId: id,
    kind: "next_billing_set",
    payload: { fromDate: sub.nextBillingAt, toDate: opts.date.toISOString() },
    actor: opts.actor || "admin",
  });
  return { ok: true, subscription: updated };
}

export async function overrideNextPrice(id: string, opts: { amount: number; actor?: string }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  const updated = await subStorage.updateSubscription(id, { nextPriceOverride: Math.max(0, opts.amount | 0) });
  await subStorage.recordSubscriptionEvent({
    subscriptionId: id,
    kind: "price_overridden",
    payload: { amount: opts.amount },
    actor: opts.actor || "admin",
  });
  return { ok: true, subscription: updated };
}

export { logger as _logger };
