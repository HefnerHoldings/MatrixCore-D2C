// State machine + admin actions for the internal subscription engine.
// All actions log to subscription_events for traceability in admin.
//
// Task #1868 — alle status-mutasjoner (pause/resume/skip/cancel/swap/
// change-plan/set-next-billing/override-price) skriver UPDATE +
// audit-event innenfor én DB-transaksjon (`updateSubscriptionWithEvent`)
// så vi aldri kan ende opp med en tilstandsendring uten audit-spor (eller
// motsatt). `computeProration` bruker faktiske kalenderdager
// (`differenceInDays` fra date-fns) i stedet for hardkodet 30/365 så
// pro-rata blir riktig for korte/lange måneder + skuddår.

import { differenceInDays, sub as subDate } from "date-fns";
import * as subStorage from "../storage/subscriptions";
import type { Subscription, SubscriptionPlan } from "@shared/schema";
import { logger } from "../logger";

export interface ActionActor {
  // E-post eller "admin"/"system" — vises i audit-loggen.
  label?: string;
  // user_id fra session (nullable for system-jobber). Lagres i payload.
  userId?: string | null;
}

type ActionResult = { ok: boolean; subscription?: Subscription; error?: string };

function actorLabel(actor: ActionActor | undefined): string {
  return actor?.label || "admin";
}

// Lager en audit-payload med før/etter-diff og actor-info. Diff'en holder
// kun nøkler hvor verdien faktisk endret seg slik at audit-loggen er kort.
function withAuditContext<T extends Record<string, unknown>>(
  payload: T,
  before: Subscription,
  updates: Record<string, unknown>,
  actor: ActionActor | undefined,
): T & { actor_id: string | null; actor_email: string; diff: Record<string, { from: unknown; to: unknown }> } {
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(updates)) {
    const beforeVal = (before as unknown as Record<string, unknown>)[key];
    const afterVal = updates[key];
    const beforeIso = beforeVal instanceof Date ? beforeVal.toISOString() : beforeVal;
    const afterIso = afterVal instanceof Date ? afterVal.toISOString() : afterVal;
    if (beforeIso !== afterIso) diff[key] = { from: beforeIso ?? null, to: afterIso ?? null };
  }
  return {
    ...payload,
    actor_id: actor?.userId ?? null,
    actor_email: actorLabel(actor),
    diff,
  };
}

// Task #748 — felles enqueue av 3-stegs win-back-flow. Idempotent på
// (subscriptionId, status='pending'). Kalles både fra cancelSubscription
// (immediate cancel) og fra scheduler/subscription-renewals.ts når et
// 'cancel at period end'-abonnement flippes til cancelled av period-end-
// jobben. Holder enqueue-logikken ett sted så vi ikke får divergerende
// tidsplaner.
// Task #3141 — mappe cancellationReason til riktig win-back mal.
// 'price' → rabatt-fokusert mal, 'missing_feature' → feature-roadmap-mal.
function winbackTemplateForReason(reason: string | null | undefined): string {
  if (reason === "price") return "winback_price";
  if (reason === "missing_feature") return "winback_feature";
  return "winback_step1";
}

export async function enqueueWinbackFlow(subscriptionId: string, customerId: string, cancellationReason?: string | null): Promise<void> {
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
    const step1Template = winbackTemplateForReason(cancellationReason);
    await db.insert(winbackQueue).values([
      { subscriptionId, customerId, step: 1, fireAt: new Date(now + 7 * day), status: "pending", templateType: step1Template },
      { subscriptionId, customerId, step: 2, fireAt: new Date(now + 21 * day), status: "pending", templateType: "winback_step2" },
      { subscriptionId, customerId, step: 3, fireAt: new Date(now + 45 * day), status: "pending", templateType: "winback_step3" },
    ]);
  } catch (err) {
    logger.error("SubscriptionActions", `Failed to enqueue winback flow: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// Task #3166 — Re-enqueue win-back-flyten dersom kunden oppdaterer
// kansellerings-svaret sitt etter at flyten allerede er startet.
// Eksisterende pending-steg settes til 'skipped' (med årsak i
// failureReason) og en fersk 3-stegs flyt starter med riktig mal basert
// på det oppdaterte svaret. Dersom det ikke finnes noen pending-steg
// for abonnementet gjør funksjonen ingenting — flyten er enten ikke
// startet ennå (scheduler tar seg av det) eller er allerede sendt.
export async function reEnqueueWinbackFlowOnSurveyUpdate(
  subscriptionId: string,
  customerId: string,
  newReason: string | null | undefined,
): Promise<void> {
  if (!subscriptionId || !customerId) return;
  try {
    const { db } = await import("../db");
    const { winbackQueue } = await import("@shared/schema");
    const { and, eq } = await import("drizzle-orm");
    const pending = await db
      .select({ id: winbackQueue.id })
      .from(winbackQueue)
      .where(and(eq(winbackQueue.subscriptionId, subscriptionId), eq(winbackQueue.status, "pending")));
    if (pending.length === 0) return;
    // Sett alle pending steg til 'skipped' — flyten re-startes med oppdatert årsak.
    await db
      .update(winbackQueue)
      .set({ status: "skipped", failureReason: "re-enqueued_after_survey_update" })
      .where(and(eq(winbackQueue.subscriptionId, subscriptionId), eq(winbackQueue.status, "pending")));
    logger.info(
      "SubscriptionActions",
      `Winback re-enqueue for ${subscriptionId}: kansellerte ${pending.length} pending steg, starter ny flyt med årsak '${newReason ?? "ukjent"}'`,
    );
    // enqueueWinbackFlow ser nå ingen pending-steg og insererer en ny flyt.
    await enqueueWinbackFlow(subscriptionId, customerId, newReason);
  } catch (err) {
    logger.error("SubscriptionActions", `Failed to re-enqueue winback flow: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function ensureInternal(sub: Subscription | undefined): Subscription | null {
  if (!sub) return null;
  if (sub.engine !== "internal") return null;
  return sub;
}

// Task #3019 — Publiser status-mutasjon på CDP-aktiveringsbussen så
// lookalike-/churn-modeller og e-post-/SMS-/Orb-motorer kan reagere i
// sanntid. Best-effort: en feil her må aldri rulle tilbake selve
// abonnements-mutasjonen (state-maskinen er allerede committet).
async function publishSubscriptionEvent(args: {
  sub: Subscription;
  kind: string;
  eventName?: string;
  extraPayload?: Record<string, unknown>;
}): Promise<void> {
  try {
    const { db } = await import("../db");
    const { sql } = await import("drizzle-orm");
    const { publishCustomerEvent } = await import("./cdp/customer-event-bus");
    const { readConsentState } = await import("./cdp/consent-gate");
    let email: string | null = null;
    let phone: string | null = null;
    let tenantId: string | null = (args.sub as { tenantId?: string | null }).tenantId ?? null;
    if (args.sub.customerId) {
      try {
        const rows = await db.execute<{ email: string | null; phone: string | null; tenant_id: string | null }>(
          sql`SELECT email, phone, tenant_id FROM customers WHERE id = ${args.sub.customerId} LIMIT 1`,
        );
        const r = (rows as unknown as { rows: Array<{ email: string | null; phone: string | null; tenant_id: string | null }> }).rows?.[0];
        email = r?.email ?? null;
        phone = r?.phone ?? null;
        tenantId = tenantId ?? r?.tenant_id ?? null;
      } catch {
        // best-effort
      }
    }
    const consent = await readConsentState(args.sub.customerId ?? null);
    await publishCustomerEvent({
      tenantId,
      frontId: (args.sub as { frontId?: string | null }).frontId ?? null,
      customerId: args.sub.customerId ?? null,
      email,
      phone,
      eventName: args.eventName ?? "subscription_event",
      eventId: `sub:${args.sub.id}:${args.kind}:${Date.now()}`,
      payload: {
        subscriptionId: args.sub.id,
        kind: args.kind,
        planId: args.sub.planId ?? null,
        status: args.sub.status,
        ...(args.extraPayload ?? {}),
      },
      consent,
    });
  } catch (err) {
    logger.warn("SubscriptionActions", "CDP publish feilet (soft)", {
      subscriptionId: args.sub.id,
      kind: args.kind,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function recordPauseAuditEvent(subscriptionId: string, stage: "subscription.paused" | "subscription.resumed"): Promise<void> {
  try {
    const { db } = await import("../db");
    const { subscriptionDunningNotifications } = await import("@shared/schema/subscription-dunning");
    const attempt = Math.floor(Date.now() / 1000);
    await db
      .insert(subscriptionDunningNotifications)
      .values({ subscriptionId, stage, attempt })
      .onConflictDoNothing();
  } catch (err) {
    logger.warn("SubscriptionActions", `Pause audit event failed (soft): ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function pauseSubscription(id: string, opts: { until?: Date | null; actor?: ActionActor }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (sub.status === "cancelled" || sub.status === "completed") {
    return { ok: false, error: `Kan ikke pause et ${sub.status}-abonnement` };
  }
  const updates = { status: "paused" as const, pausedUntil: opts.until ?? null };
  const updated = await subStorage.updateSubscriptionWithEvent(id, updates, {
    kind: "paused",
    payload: withAuditContext({ until: opts.until ? opts.until.toISOString() : null }, sub, updates, opts.actor),
    actor: actorLabel(opts.actor),
  });
  if (updated) {
    await publishSubscriptionEvent({ sub: updated, kind: "paused", extraPayload: { until: opts.until?.toISOString() ?? null } });
    await recordPauseAuditEvent(id, "subscription.paused");
  }
  return { ok: true, subscription: updated };
}

export async function resumeSubscription(id: string, opts: { actor?: ActionActor }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (sub.status !== "paused") {
    return { ok: false, error: `Kan ikke resume et ${sub.status}-abonnement` };
  }
  const updates = { status: "active" as const, pausedUntil: null };
  const updated = await subStorage.updateSubscriptionWithEvent(id, updates, {
    kind: "resumed",
    payload: withAuditContext({}, sub, updates, opts.actor),
    actor: actorLabel(opts.actor),
  });
  if (updated) {
    await publishSubscriptionEvent({ sub: updated, kind: "resumed" });
    await recordPauseAuditEvent(id, "subscription.resumed");
  }
  return { ok: true, subscription: updated };
}

export async function skipNextCycle(id: string, opts: { actor?: ActionActor }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (!sub.nextBillingAt || !sub.cycleFrequencyUnit || !sub.cycleFrequencyValue) {
    return { ok: false, error: "Mangler syklus-konfig" };
  }
  const next = subStorage.computeNextBillingAt(sub.nextBillingAt, sub.cycleFrequencyUnit, sub.cycleFrequencyValue);
  const updates = { nextBillingAt: next, nextPaymentDate: next };
  const updated = await subStorage.updateSubscriptionWithEvent(id, updates, {
    kind: "skipped_cycle",
    payload: withAuditContext(
      { fromDate: sub.nextBillingAt instanceof Date ? sub.nextBillingAt.toISOString() : sub.nextBillingAt, toDate: next.toISOString() },
      sub,
      updates,
      opts.actor,
    ),
    actor: actorLabel(opts.actor),
  });
  return { ok: true, subscription: updated };
}

export async function cancelSubscription(id: string, opts: { atPeriodEnd: boolean; actor?: ActionActor; reason?: string | null }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  if (sub.status === "cancelled") return { ok: false, error: "Allerede kansellert" };
  const updates = opts.atPeriodEnd
    ? { cancelAtPeriodEnd: true }
    : { status: "cancelled" as const, cancelledDate: new Date(), cancelAtPeriodEnd: false };
  const reason = (opts.reason ?? "").trim() || null;
  const updated = await subStorage.updateSubscriptionWithEvent(id, updates, {
    kind: opts.atPeriodEnd ? "cancel_at_period_end" : "cancelled",
    payload: withAuditContext({ atPeriodEnd: opts.atPeriodEnd, reason }, sub, updates, opts.actor),
    actor: actorLabel(opts.actor),
  });

  if (updated) {
    await publishSubscriptionEvent({
      sub: updated,
      kind: opts.atPeriodEnd ? "cancel_at_period_end" : "cancelled",
      eventName: opts.atPeriodEnd ? "subscription_event" : "subscription_cancelled",
      extraPayload: { atPeriodEnd: opts.atPeriodEnd, reason },
    });
  }

  // Task #748 — planlegg win-back-flow (3 steg) KUN når abonnementet
  // faktisk kanselleres umiddelbart. Når kunden velger "avslutt ved
  // periodeslutt" er abonnementet fortsatt aktivt fram til
  // currentPeriodEnd — da hører ikke en win-back-epost hjemme. Den
  // aktuelle enqueueringa skjer når status flippes til 'cancelled'
  // (skjedd via period-end-jobben — se enqueueWinbackFlow-kallet i
  // scheduler/subscription-renewals.ts etter recordRenewalOrder).
  // Task #3148 — slå opp kansellerings-årsak fra survey-tabellen slik
  // at win-back-malen speiler faktisk grunn (price/feature/generisk).
  if (!opts.atPeriodEnd && sub.customerId) {
    let surveyReason: string | null = null;
    try {
      const { db } = await import("../db");
      const { subscriptionCancellationResponses } = await import("@shared/schema");
      const { eq, desc } = await import("drizzle-orm");
      const [surveyRow] = await db
        .select({ reason: subscriptionCancellationResponses.reason })
        .from(subscriptionCancellationResponses)
        .where(eq(subscriptionCancellationResponses.subscriptionId, id))
        .orderBy(desc(subscriptionCancellationResponses.createdAt))
        .limit(1);
      surveyReason = surveyRow?.reason ?? null;
    } catch {
      // best-effort — fortsett uten årsak
    }
    await enqueueWinbackFlow(id, sub.customerId, surveyReason);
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

// Task #1868 — periodens start regnes ut bakover fra nextBillingAt med
// faktiske kalender-måneder/-år (date-fns), så månedsbytte i februar gir
// 28 dager mens januar gir 31 — aldri lenger den hardkodete 30-dagers
// approksimasjonen som under-/over-debiterte kunder med en hel uke pr.
// bytte i de skjeve månedene.
function periodStartFromNext(nextBillingAt: Date, unit: string, value: number): Date {
  const v = Math.max(1, value | 0);
  switch (unit) {
    case "day":   return subDate(nextBillingAt, { days: v });
    case "week":  return subDate(nextBillingAt, { weeks: v });
    case "month": return subDate(nextBillingAt, { months: v });
    case "year":  return subDate(nextBillingAt, { years: v });
    default:      return subDate(nextBillingAt, { months: v });
  }
}

function computeProration(sub: Subscription, newPlanPrice: number): SwapProration {
  const unit = sub.cycleFrequencyUnit ?? "month";
  const value = sub.cycleFrequencyValue ?? 1;
  const now = new Date();
  const nextAt = sub.nextBillingAt ? new Date(sub.nextBillingAt) : null;

  let cycleDays: number;
  let daysRemaining: number;
  if (nextAt) {
    const periodStart = periodStartFromNext(nextAt, unit, value);
    cycleDays = Math.max(1, differenceInDays(nextAt, periodStart));
    daysRemaining = Math.max(0, Math.min(cycleDays, differenceInDays(nextAt, now)));
  } else {
    // Fallback når nextBillingAt mangler — bruk konservativ approksimasjon
    // så vi ikke krasjer; daysRemaining=0 betyr ingen pro-rata-kreditt.
    const v = Math.max(1, value | 0);
    cycleDays = unit === "day" ? v : unit === "week" ? v * 7 : unit === "year" ? v * 365 : v * 30;
    daysRemaining = 0;
  }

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
  const proration = computeProration(sub, newPlan.basePriceOre);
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
  opts: { newPlanId: string; timing: SwapTiming; actor?: ActionActor; scope?: SwapScope },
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

  const proration = computeProration(sub, newPlan.basePriceOre);
  const isImmediate = opts.timing === "immediate";

  // For "at_next_renewal" we leave nextBillingAt alone — the new plan,
  // cycle, quantity and recurringAmount take effect at the next renewal
  // run because that worker reads these columns at fire-time.
  // For "immediate" we reset nextBillingAt = now + new cycle and store
  // the net charge as the next-renewal price override.
  const updates: Record<string, unknown> = {
    planId: newPlan.id,
    cycleFrequencyUnit: newPlan.cycleFrequencyUnit,
    cycleFrequencyValue: newPlan.cycleFrequencyValue,
    quantityPerDelivery: newPlan.quantityPerDelivery,
    recurringAmount: newPlan.basePriceOre,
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

  const updated = await subStorage.updateSubscriptionWithEvent(id, updates as Parameters<typeof subStorage.updateSubscription>[1], {
    kind: "plan_swapped",
    payload: withAuditContext({
      fromPlanId: sub.planId,
      toPlanId: newPlan.id,
      timing: opts.timing,
      proration,
      previousNextBillingAt: sub.nextBillingAt ? new Date(sub.nextBillingAt).toISOString() : null,
    }, sub, updates, opts.actor),
    actor: actorLabel(opts.actor),
  });
  return {
    ok: true,
    subscription: updated,
    proration,
    newPlanName: newPlan.name,
    newNextBillingAt: updated?.nextBillingAt ?? null,
  };
}

export async function changePlan(id: string, opts: { newPlanId: string; actor?: ActionActor }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  const newPlan = await subStorage.getSubscriptionPlan(opts.newPlanId);
  if (!newPlan) return { ok: false, error: "Ny plan finnes ikke" };
  const updates = {
    planId: newPlan.id,
    cycleFrequencyUnit: newPlan.cycleFrequencyUnit,
    cycleFrequencyValue: newPlan.cycleFrequencyValue,
    quantityPerDelivery: newPlan.quantityPerDelivery,
    recurringAmount: newPlan.basePriceOre,
    // Reset cycle counter so welcome phases on new plan apply from the start.
    currentCycleNumber: 0,
  };
  const updated = await subStorage.updateSubscriptionWithEvent(id, updates, {
    kind: "plan_changed",
    payload: withAuditContext({ fromPlanId: sub.planId, toPlanId: newPlan.id }, sub, updates, opts.actor),
    actor: actorLabel(opts.actor),
  });
  return { ok: true, subscription: updated };
}

export async function setNextBillingAt(id: string, opts: { date: Date; actor?: ActionActor }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  const updates = { nextBillingAt: opts.date, nextPaymentDate: opts.date };
  const updated = await subStorage.updateSubscriptionWithEvent(id, updates, {
    kind: "next_billing_set",
    payload: withAuditContext(
      { fromDate: sub.nextBillingAt instanceof Date ? sub.nextBillingAt.toISOString() : sub.nextBillingAt, toDate: opts.date.toISOString() },
      sub,
      updates,
      opts.actor,
    ),
    actor: actorLabel(opts.actor),
  });
  return { ok: true, subscription: updated };
}

export async function overrideNextPrice(id: string, opts: { amount: number; actor?: ActionActor }): Promise<ActionResult> {
  const sub = ensureInternal(await subStorage.getSubscription(id));
  if (!sub) return { ok: false, error: "Abonnement finnes ikke eller er ikke internt" };
  const updates = { nextPriceOverride: Math.max(0, opts.amount | 0) };
  const updated = await subStorage.updateSubscriptionWithEvent(id, updates, {
    kind: "price_overridden",
    payload: withAuditContext({ amount: opts.amount }, sub, updates, opts.actor),
    actor: actorLabel(opts.actor),
  });
  return { ok: true, subscription: updated };
}

export { logger as _logger };
