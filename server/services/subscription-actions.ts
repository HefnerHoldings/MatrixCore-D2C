// State machine + admin actions for the internal subscription engine.
// All actions log to subscription_events for traceability in admin.

import * as subStorage from "../storage/subscriptions";
import type { Subscription } from "@shared/schema";
import { logger } from "../logger";

type ActionResult = { ok: boolean; subscription?: Subscription; error?: string };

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
  return { ok: true, subscription: updated };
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
