// Admin API routes for the internal subscription engine v1.

import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import * as subStorage from "../storage/subscriptions";
import * as actions from "../services/subscription-actions";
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
  // Task #384 — Paginert + søkbar admin-liste over interne abonnementer.
  // Returnerer `{ rows, total, limit, offset }` slik at frontend kan vise
  // server-side paginering og total-teller. Beholder også de gamle
  // query-paramene `status` og `planId` for bakoverkompatibilitet.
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
    res.json({ subscription: sub, plan, events, orders: ordersList });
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

  // Manual trigger for the renewal scheduler — useful for QA / staging.
  app.post("/api/admin/internal-subscriptions/_run-renewals", requireAdmin, asyncHandler(async (_req, res) => {
    const { processSubscriptionRenewals } = await import("../scheduler/subscription-renewals");
    const result = await processSubscriptionRenewals(new Date());
    res.json(result);
  }));
}
