// Admin API routes for the internal subscription engine v1.

import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import * as subStorage from "../storage/subscriptions";
import * as actions from "../services/subscription-actions";
import { notifySubscriptionAction, formatNoDate } from "../services/subscription-notifications";
import {
  insertSubscriptionPlanSchema,
  insertSubscriptionPlanPhaseSchema,
  insertLoyaltyTierSchema,
} from "@shared/schema";

const phaseInputSchema = insertSubscriptionPlanPhaseSchema.omit({ planId: true });
const tierInputSchema = insertLoyaltyTierSchema.omit({ planId: true });

export function registerSubscriptionAdminRoutes(app: Express): void {
  // ===== Plans =====
  app.get("/api/admin/subscription-plans", requireAdmin, asyncHandler(async (_req, res) => {
    const plans = await subStorage.listSubscriptionPlans();
    const counts = await subStorage.countActiveSubscriptionsByPlan();
    const expanded = await Promise.all(plans.map(async (plan) => ({
      ...plan,
      phases: await subStorage.listPlanPhases(plan.id),
      loyaltyTiers: await subStorage.listLoyaltyTiers(plan.id),
      activeSubscriptionsCount: counts[plan.id] ?? 0,
    })));
    res.json(expanded);
  }));

  app.get("/api/admin/subscription-plans/:id", requireAdmin, asyncHandler(async (req, res) => {
    const plan = await subStorage.getSubscriptionPlan(req.params.id);
    if (!plan) return res.status(404).json({ error: "Plan ikke funnet" });
    const phases = await subStorage.listPlanPhases(plan.id);
    const tiers = await subStorage.listLoyaltyTiers(plan.id);
    const activeSubscriptionsCount = await subStorage.countActiveSubscriptionsForPlan(plan.id);
    res.json({ ...plan, phases, loyaltyTiers: tiers, activeSubscriptionsCount });
  }));

  app.post("/api/admin/subscription-plans", requireAdmin, asyncHandler(async (req, res) => {
    const bodySchema = insertSubscriptionPlanSchema.extend({
      phases: z.array(phaseInputSchema).optional(),
      loyaltyTiers: z.array(tierInputSchema).optional(),
    });
    const parsed = bodySchema.parse(req.body);
    const { phases, loyaltyTiers, ...planData } = parsed;
    const created = await subStorage.createSubscriptionPlan(planData);
    if (phases && phases.length > 0) await subStorage.replacePlanPhases(created.id, phases);
    if (loyaltyTiers && loyaltyTiers.length > 0) await subStorage.replaceLoyaltyTiers(created.id, loyaltyTiers);
    res.status(201).json({
      ...created,
      phases: await subStorage.listPlanPhases(created.id),
      loyaltyTiers: await subStorage.listLoyaltyTiers(created.id),
    });
  }));

  app.patch("/api/admin/subscription-plans/:id", requireAdmin, asyncHandler(async (req, res) => {
    const bodySchema = insertSubscriptionPlanSchema.partial().extend({
      phases: z.array(phaseInputSchema).optional(),
      loyaltyTiers: z.array(tierInputSchema).optional(),
    });
    const parsed = bodySchema.parse(req.body);
    const { phases, loyaltyTiers, ...planData } = parsed;
    const updated = await subStorage.updateSubscriptionPlan(req.params.id, planData);
    if (!updated) return res.status(404).json({ error: "Plan ikke funnet" });
    if (phases) await subStorage.replacePlanPhases(req.params.id, phases);
    if (loyaltyTiers) await subStorage.replaceLoyaltyTiers(req.params.id, loyaltyTiers);
    res.json({
      ...updated,
      phases: await subStorage.listPlanPhases(req.params.id),
      loyaltyTiers: await subStorage.listLoyaltyTiers(req.params.id),
    });
  }));

  app.delete("/api/admin/subscription-plans/:id", requireAdmin, asyncHandler(async (req, res) => {
    const activeCount = await subStorage.countActiveSubscriptionsForPlan(req.params.id);
    if (activeCount > 0) {
      return res.status(409).json({
        error: `Kan ikke slette planen — ${activeCount} aktive abonnement${activeCount === 1 ? "" : "er"} bruker den. Migrer eller kanseller disse først.`,
        activeSubscriptionsCount: activeCount,
      });
    }
    const ok = await subStorage.deleteSubscriptionPlan(req.params.id);
    if (!ok) return res.status(404).json({ error: "Plan ikke funnet" });
    res.json({ ok: true });
  }));

  // ===== Subscriptions =====
  // Paginated + searchable admin list over internal subscriptions.
  // Returns `{ rows, total, limit, offset }`. The legacy `status` and
  // `planId` query params are still honoured for backwards compatibility.
  app.get("/api/admin/internal-subscriptions", requireAdmin, asyncHandler(async (req, res) => {
    const params = subStorage.normalizeAdminListParams(req.query as Record<string, unknown>);
    const page = await subStorage.listSubscriptionsForAdmin({ ...params, engine: "internal" });
    res.json(page);
  }));

  app.get("/api/admin/internal-subscriptions/:id", requireAdmin, asyncHandler(async (req, res) => {
    const sub = await subStorage.getSubscription(req.params.id);
    if (!sub || sub.engine !== "internal") return res.status(404).json({ error: "Abonnement ikke funnet" });
    const [events, ordersList, plan] = await Promise.all([
      subStorage.listSubscriptionEvents(sub.id),
      subStorage.listSubscriptionOrders(sub.id),
      sub.planId ? subStorage.getSubscriptionPlan(sub.planId) : Promise.resolve(undefined),
    ]);
    // The drawer needs phases + loyalty tiers to render current phase and
    // discount level — fetched in parallel and attached to the plan object.
    let expandedPlan: unknown = null;
    if (plan) {
      const [phases, loyaltyTiers] = await Promise.all([
        subStorage.listPlanPhases(plan.id),
        subStorage.listLoyaltyTiers(plan.id),
      ]);
      expandedPlan = { ...plan, phases, loyaltyTiers };
    }
    res.json({ subscription: sub, plan: expandedPlan, events, orders: ordersList });
  }));

  // ===== Actions =====
  const actorOf = (req: any) => req.session?.user?.email || "admin";

  app.post("/api/admin/internal-subscriptions/:id/pause", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({ until: z.string().datetime().optional() });
    const { until } = schema.parse(req.body || {});
    const result = await actions.pauseSubscription(req.params.id, { until: until ? new Date(until) : null, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/resume", requireAdmin, asyncHandler(async (req, res) => {
    const result = await actions.resumeSubscription(req.params.id, { actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/skip-next", requireAdmin, asyncHandler(async (req, res) => {
    const result = await actions.skipNextCycle(req.params.id, { actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    await notifySubscriptionAction(req.params.id, "subscription_skip_next", {
      newDate: formatNoDate(result.subscription?.nextBillingAt ?? null),
    });
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/cancel", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({ atPeriodEnd: z.boolean().default(false) });
    const { atPeriodEnd } = schema.parse(req.body || {});
    const result = await actions.cancelSubscription(req.params.id, { atPeriodEnd, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/change-plan", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({ newPlanId: z.string().min(1) });
    const { newPlanId } = schema.parse(req.body || {});
    const result = await actions.changePlan(req.params.id, { newPlanId, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  // Swap-plan with pro-rata: preview returns credit/charge breakdown
  // without writing; commit swaps the plan and (for "immediate") reschedules
  // the next renewal. Admin scope is "any" so support can move customers
  // across products if they ask.
  app.post("/api/admin/internal-subscriptions/:id/swap-plan/preview", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({ newPlanId: z.string().min(1) });
    const { newPlanId } = schema.parse(req.body || {});
    const result = await actions.previewSwapPlan(req.params.id, { newPlanId, scope: "any" });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/swap-plan", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({
      newPlanId: z.string().min(1),
      timing: z.enum(["immediate", "at_next_renewal"]).default("at_next_renewal"),
    });
    const { newPlanId, timing } = schema.parse(req.body || {});
    const result = await actions.swapPlan(req.params.id, { newPlanId, timing, scope: "any", actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    const timingLine = timing === "immediate"
      ? "Endringen trer i kraft umiddelbart, og vi har trukket fra ubrukt kreditt fra inneværende periode."
      : "Endringen trer i kraft fra og med din neste leveranse.";
    await notifySubscriptionAction(req.params.id, "subscription_swapped", {
      newPlanName: result.newPlanName ?? "ny plan",
      timingLine,
      newDate: formatNoDate(result.subscription?.nextBillingAt ?? null),
    });
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/set-next-billing", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({ date: z.string().datetime() });
    const { date } = schema.parse(req.body || {});
    const result = await actions.setNextBillingAt(req.params.id, { date: new Date(date), actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/override-price", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({ amount: z.number().int().min(0) });
    const { amount } = schema.parse(req.body || {});
    const result = await actions.overrideNextPrice(req.params.id, { amount, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  // ===== Reports =====
  app.get("/api/admin/internal-subscriptions/_report/summary", requireAdmin, asyncHandler(async (_req, res) => {
    const report = await subStorage.getSubscriptionReport();
    res.json(report);
  }));

  // ===== Task #387 — Manuelt fornyelses-panel =====

  const runRenewalsBodySchema = z.object({
    subscriptionId: z.string().min(1).optional(),
    dryRun: z.boolean().optional(),
    force: z.boolean().optional(),
  });

  // Manual trigger for the renewal scheduler. Brukes av admin-panelet
  // (force-run + per-abo force-run) og av QA / staging.
  // Body (alle valgfri):
  //   - subscriptionId: kun behandle dette ene abo
  //   - dryRun: simuler uten å skrive
  //   - force: når brukt sammen med subscriptionId, hopp over due-sjekken
  app.post("/api/admin/internal-subscriptions/_run-renewals", requireAdmin, asyncHandler(async (req, res) => {
    const body = runRenewalsBodySchema.parse(req.body || {});
    const { processSubscriptionRenewals } = await import("../scheduler/subscription-renewals");

    const triggerSource = body.subscriptionId
      ? (body.dryRun ? "manual-dry-single" : (body.force ? "manual-force-single" : "manual-single"))
      : (body.dryRun ? "manual-dry" : "manual-all");

    const startedAt = new Date();
    // processSubscriptionRenewals logger automatisk til renewal_runs når
    // triggerSource er satt — én rad per kjøring, samme kodepath som scheduler.
    const result = await processSubscriptionRenewals(startedAt, {
      dryRun: body.dryRun,
      subscriptionId: body.subscriptionId,
      force: body.force,
      triggerSource,
      triggeredByUserId: req.session.userId ?? null,
    });

    // Per-abo force-run skal også etterlate seg et subscription_event slik
    // at abo-historikken forteller hvem som tvang fornyingen.
    if (!body.dryRun && body.subscriptionId) {
      try {
        await subStorage.recordSubscriptionEvent({
          subscriptionId: body.subscriptionId,
          kind: "renewal_forced",
          actor: actorOf(req),
          payload: {
            triggerSource,
            considered: result.considered,
            renewed: result.renewed,
            skipped: result.skipped,
            errors: result.errors,
            force: body.force === true,
          },
        });
      } catch (err) {
        console.warn("[subscriptions-admin] Failed to record renewal_forced event:", err);
      }
    }

    res.json(result);
  }));

  // Convenience-alias for dry-run, så frontend kan kalle et tydelig endepunkt.
  app.post("/api/admin/internal-subscriptions/_dry-run-renewals", requireAdmin, asyncHandler(async (req, res) => {
    const body = runRenewalsBodySchema.omit({ dryRun: true }).parse(req.body || {});
    const { processSubscriptionRenewals } = await import("../scheduler/subscription-renewals");

    const startedAt = new Date();
    const result = await processSubscriptionRenewals(startedAt, {
      dryRun: true,
      subscriptionId: body.subscriptionId,
      force: body.force,
      triggerSource: body.subscriptionId ? "manual-dry-single" : "manual-dry",
      triggeredByUserId: req.session.userId ?? null,
    });

    res.json(result);
  }));

  // Task #1867 — Dunning-pipeline snapshot for AbonnementsMotoren-widget.
  app.get("/api/admin/internal-subscriptions/_dunning/pipeline", requireAdmin, asyncHandler(async (_req, res) => {
    const { getDunningPipelineSnapshot } = await import("../services/subscription-dunning");
    const snap = await getDunningPipelineSnapshot();
    res.json(snap);
  }));

  // Historikk for fornyelses-kjøringer (siste N).
  app.get("/api/admin/internal-subscriptions/_renewal-runs", requireAdmin, asyncHandler(async (req, res) => {
    const limitRaw = Number.parseInt(String(req.query.limit ?? "20"), 10);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 20;
    const runs = await subStorage.listRenewalRuns(limit);
    const last = await subStorage.getLastRenewalRun();
    res.json({ runs, last: last ?? null });
  }));
}
