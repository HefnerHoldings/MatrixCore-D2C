// Admin API routes for the internal subscription engine v1.
//
// Task #1868 — sikkerhets- og ytelses-runde:
//   * Tenant-scope (IDOR) på alle `:id`-endepunkter via
//     `loadInternalSubscription()`.
//   * Per-admin rate-limit på status-mutasjoner (pause/resume/cancel/...)
//     orthogonalt fra per-front rate-limit.
//   * `GET /api/admin/subscription-plans` bruker `listSubscriptionPlansWithCounts`
//     (én aggregert SQL + to batch-queries) i stedet for N+1 over hver plan.
//   * Streamet CSV-eksport på `/api/admin/subscriptions/export` — fronten
//     redirecter dit i stedet for å page i blob.
//   * `actor`-info (userId + email) sendes inn til alle action-funksjoner.

import type { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { requireAdmin, userCanAccessFront } from "../auth";
import { asyncHandler } from "./shared";
import { denyFrontMismatch } from "../admin-audit";
import { adminRateLimit } from "../middleware/admin-rate-limit";
import * as subStorage from "../storage/subscriptions";
import * as actions from "../services/subscription-actions";
import { notifySubscriptionAction, formatNoDate } from "../services/subscription-notifications";
import {
  insertSubscriptionPlanSchema,
  insertSubscriptionPlanPhaseSchema,
  insertSubscriptionPlanTemplateSchema,
  insertMultiSubscriptionDiscountRuleSchema,
  insertLoyaltyTierSchema,
  type Subscription,
} from "@shared/schema";
import { subscriptionMetadataSchema, parseSubscriptionMetadata } from "@shared/schema/subscription-metadata";
import { logAudit } from "../audit";
import { BillingProviderUnsupportedError, type BillingProviderAdapter } from "../services/billing-adapter";

const phaseInputSchema = insertSubscriptionPlanPhaseSchema.omit({ planId: true });
const tierInputSchema = insertLoyaltyTierSchema.omit({ planId: true });
// Task #M-2 — template-eide phases/tiers omitter BAADE planId og templateId
  // fordi begge er inherent (planId=NULL, templateId fra path-param).
  const templatePhaseInputSchema = insertSubscriptionPlanPhaseSchema.omit({ planId: true, templateId: true });
  const templateTierInputSchema = insertLoyaltyTierSchema.omit({ planId: true, templateId: true });
  
// Tenant-scope helper: laster abonnementet, sjekker at det finnes, er
// internt og at innlogget admin har tilgang til ressursens front. Skriver
// 404 / 403 (med audit-logg) selv og returnerer null så caller kan return-
// e tidlig. Brukes for alle `:id`-routes.
async function loadInternalSubscription(req: Request, res: Response): Promise<Subscription | null> {
  const sub = await subStorage.getSubscription(req.params.id);
  if (!sub || sub.engine !== "internal") {
    res.status(404).json({ ok: false, error: "Abonnement ikke funnet" });
    return null;
  }
  if (!userCanAccessFront(req, sub.frontId)) {
    await denyFrontMismatch(req, res, {
      resourceType: "subscription",
      resourceId: sub.id,
      resourceFrontId: sub.frontId ?? null,
      okPayload: { ok: false, error: "front_mismatch" },
    });
    return null;
  }
  return sub;
}

function actorOf(req: Request): { label: string; userId: string | null } {
  const sessionUser = (req.session as unknown as { user?: { email?: string } } | undefined)?.user;
  return {
    label: sessionUser?.email || "admin",
    userId: req.session?.userId ?? null,
  };
}

// CSV-eskaping iht. RFC 4180 — wrapp i hermetegn hvis verdien inneholder
// komma, hermetegn eller linjeskift. Brukes av streamet eksport.
function csvField(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = value instanceof Date ? value.toISOString() : String(value);
  if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function registerSubscriptionAdminRoutes(app: Express): void {
  // Per-admin rate limit på alle status-mutasjoner og bulk-jobber. Lese-
  // endepunktene (GET) er bevisst ikke gated her — de styres av
  // `tenantRateLimit` (per-front). Bruker en dedikert middleware-instans
  // per scope så bursts på pause-knappen ikke spiser opp budsjettet for
  // dry-run/force-run.
  const mutationLimit = adminRateLimit("subscriptions-mutation");
  const renewalLimit = adminRateLimit("subscriptions-renewals");

  // ===== Plans =====
  app.get("/api/admin/subscription-plans", requireAdmin, asyncHandler(async (_req, res) => {
    // Task #1868 — én aggregert SQL + to batch-queries i stedet for
    // N+1 over hver plan.
    const expanded = await subStorage.listSubscriptionPlansWithCounts();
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
    await logAudit(req, "subscription_plan.create", "subscription_plan", created.id, {
      name: created.name,
      slug: created.slug,
    });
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
    await logAudit(req, "subscription_plan.update", "subscription_plan", updated.id, {
      fields: Object.keys(planData),
      replacedPhases: !!phases,
      replacedLoyaltyTiers: !!loyaltyTiers,
    });
    res.json({
      ...updated,
      phases: await subStorage.listPlanPhases(req.params.id),
      loyaltyTiers: await subStorage.listLoyaltyTiers(req.params.id),
    });
  }));

  // ===== Task #1866 — Plan-versjonering =====
  // Liste over alle frosne snapshot-versjoner for en plan (nyeste først),
  // med antall aktive abonnement per versjon så admin ser fordelingen
  // mellom grandfatherede og migrerte kunder.
  app.get("/api/admin/subscription-plans/:id/versions", requireAdmin, asyncHandler(async (req, res) => {
    const versions = await subStorage.listSubscriptionPlanVersions(req.params.id);
    res.json(versions);
  }));

  // Opprett en ny versjon = frys en snapshot av nåværende plan + faser +
  // lojalitetsnivåer. Setter ikke automatisk plan_version_id på eksisterende
  // abonnement med mindre `migrateExistingSubs: true` — uten flagget
  // beholder gamle abonnement sin gamle versjon (grandfathering).
  app.post("/api/admin/subscription-plans/:id/versions", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const schema = z.object({
      notes: z.string().max(500).optional(),
      migrateExistingSubs: z.boolean().optional(),
    });
    const { notes, migrateExistingSubs } = schema.parse(req.body || {});
    const actor = actorOf(req);
    const version = await subStorage.createSubscriptionPlanVersionSnapshot(req.params.id, {
      notes: notes ?? null,
      createdBy: actor.label,
    });
    let migratedCount = 0;
    if (migrateExistingSubs) {
      migratedCount = await subStorage.migrateActiveSubscriptionsToVersion(req.params.id, version.id);
    }
    await logAudit(req, "subscription_plan.version_created", "subscription_plan", req.params.id, {
      versionId: version.id,
      migrateExistingSubs: migrateExistingSubs === true,
      migratedCount,
      notes: notes ?? null,
    });
    res.status(201).json({ version, migratedCount });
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
    await logAudit(req, "subscription_plan.delete", "subscription_plan", req.params.id);
    res.json({ ok: true });
  }));

  // ===== Task #M-2 — Plan-maler (templates) =====
    // Mal = oppskrift (faser, lojalitet, frekvens-default, maks-pause for streak).
    // Kan brukes pa flere plan-instanser (Ditt Produkt-mal -> 1 instans;
    // Ditt Selskap-mal -> 6 instanser, ein per produkt).

    app.get("/api/admin/subscription-plan-templates", requireAdmin, asyncHandler(async (_req, res) => {
      const templates = await subStorage.listSubscriptionPlanTemplates();
      const enriched = await Promise.all(templates.map(async (tpl) => {
        const [planCount, phases, tiers] = await Promise.all([
          subStorage.countPlansForTemplate(tpl.id),
          subStorage.listTemplatePhases(tpl.id),
          subStorage.listTemplateLoyaltyTiers(tpl.id),
        ]);
        return {
          ...tpl,
          planInstanceCount: planCount,
          phaseCount: phases.length,
          loyaltyTierCount: tiers.length,
        };
      }));
      res.json(enriched);
    }));

    app.get("/api/admin/subscription-plan-templates/:id", requireAdmin, asyncHandler(async (req, res) => {
      const tpl = await subStorage.getSubscriptionPlanTemplate(req.params.id);
      if (!tpl) return res.status(404).json({ error: "Mal ikke funnet" });
      const [phases, loyaltyTiers, planInstanceCount] = await Promise.all([
        subStorage.listTemplatePhases(tpl.id),
        subStorage.listTemplateLoyaltyTiers(tpl.id),
        subStorage.countPlansForTemplate(tpl.id),
      ]);
      res.json({ ...tpl, phases, loyaltyTiers, planInstanceCount });
    }));

    app.post("/api/admin/subscription-plan-templates", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
      const bodySchema = insertSubscriptionPlanTemplateSchema.extend({
        phases: z.array(templatePhaseInputSchema).optional(),
        loyaltyTiers: z.array(templateTierInputSchema).optional(),
      });
      const parsed = bodySchema.parse(req.body);
      const { phases, loyaltyTiers, ...tplData } = parsed;
      const existing = await subStorage.getSubscriptionPlanTemplateBySlug(tplData.slug);
      if (existing) {
        return res.status(409).json({ error: `Mal med slug "${tplData.slug}" finnes allerede` });
      }
      const created = await subStorage.createSubscriptionPlanTemplate(tplData);
      if (phases && phases.length > 0) await subStorage.replaceTemplatePhases(created.id, phases);
      if (loyaltyTiers && loyaltyTiers.length > 0) await subStorage.replaceTemplateLoyaltyTiers(created.id, loyaltyTiers);
      await logAudit(req, "subscription_plan_template.create", "subscription_plan_template", created.id, {
        slug: created.slug,
        name: created.name,
      });
      res.status(201).json({
        ...created,
        phases: await subStorage.listTemplatePhases(created.id),
        loyaltyTiers: await subStorage.listTemplateLoyaltyTiers(created.id),
      });
    }));

    app.patch("/api/admin/subscription-plan-templates/:id", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
      const bodySchema = insertSubscriptionPlanTemplateSchema.partial().extend({
        phases: z.array(templatePhaseInputSchema).optional(),
        loyaltyTiers: z.array(templateTierInputSchema).optional(),
      });
      const parsed = bodySchema.parse(req.body);
      const { phases, loyaltyTiers, ...tplData } = parsed;
      if (tplData.slug) {
        const existing = await subStorage.getSubscriptionPlanTemplateBySlug(tplData.slug);
        if (existing && existing.id !== req.params.id) {
          return res.status(409).json({ error: `Mal med slug "${tplData.slug}" finnes allerede` });
        }
      }
      const updated = await subStorage.updateSubscriptionPlanTemplate(req.params.id, tplData);
      if (!updated) return res.status(404).json({ error: "Mal ikke funnet" });
      if (phases) await subStorage.replaceTemplatePhases(req.params.id, phases);
      if (loyaltyTiers) await subStorage.replaceTemplateLoyaltyTiers(req.params.id, loyaltyTiers);
      await logAudit(req, "subscription_plan_template.update", "subscription_plan_template", updated.id, {
        fields: Object.keys(tplData),
        replacedPhases: !!phases,
        replacedLoyaltyTiers: !!loyaltyTiers,
      });
      res.json({
        ...updated,
        phases: await subStorage.listTemplatePhases(req.params.id),
        loyaltyTiers: await subStorage.listTemplateLoyaltyTiers(req.params.id),
      });
    }));

    app.delete("/api/admin/subscription-plan-templates/:id", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
      const planCount = await subStorage.countPlansForTemplate(req.params.id);
      if (planCount > 0) {
        return res.status(409).json({
          error: `Kan ikke slette malen — ${planCount} plan-instans${planCount === 1 ? "" : "er"} bruker den. Migrer eller slett dem foerst.`,
          planInstanceCount: planCount,
        });
      }
      const ok = await subStorage.deleteSubscriptionPlanTemplate(req.params.id);
      if (!ok) return res.status(404).json({ error: "Mal ikke funnet" });
      await logAudit(req, "subscription_plan_template.delete", "subscription_plan_template", req.params.id);
      res.json({ ok: true });
    }));

    // ===== Subscriptions =====
  app.get("/api/admin/internal-subscriptions", requireAdmin, asyncHandler(async (req, res) => {
    const params = subStorage.normalizeAdminListParams(req.query as Record<string, unknown>);
    const page = await subStorage.listSubscriptionsForAdmin({ ...params, engine: "internal" });
    res.json(page);
  }));

  // Task #1868 — Streamet CSV-eksport. Skriver header → BOM → rader
  // direkte til responsen så vi aldri laster hele resultatet i minnet.
  // Frontend bruker dette via redirect-download (ikke fetch-page-loop).
  app.get("/api/admin/subscriptions/export", requireAdmin, asyncHandler(async (req, res) => {
    const params = subStorage.normalizeAdminListParams(req.query as Record<string, unknown>);
    const today = new Date().toISOString().slice(0, 10);
    const filename = `abonnementer-${today}.csv`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    // BOM så Excel åpner UTF-8 med norske tegn riktig.
    res.write("\uFEFF");
    res.write([
      "abo_id", "status", "kunde_navn", "epost", "telefon",
      "plan_id", "engine", "rfm_segment", "clv",
      "neste_fornying", "belop_ore", "syklus",
      "totalt_fornyinger", "kanselleres_ved_periode_slutt", "kansellert_dato",
      "start_dato", "opprettet", "oppdatert",
    ].join(",") + "\n");

    // Begrens til innlogget admin sin front (superadmin uten frontId
    // får hele tabellen). Implementert i `streamSubscriptionsForExport`
    // via valgfri `frontId`-filter.
    const sessionFrontId = req.session?.frontId ?? null;
    const isSuperadmin = req.session?.role === "superadmin";
    const frontFilter = isSuperadmin && !sessionFrontId ? null : sessionFrontId;

    for await (const r of subStorage.streamSubscriptionsForExport({
      ...params,
      engine: "internal",
      frontId: frontFilter ?? undefined,
    })) {
      const cancelAt = r.cancelAtPeriodEnd === true ? "ja" : (r.cancelAtPeriodEnd === false ? "nei" : "");
      res.write([
        r.id,
        r.status,
        [r.firstName, r.lastName].filter(Boolean).join(" "),
        r.email ?? "",
        r.phone ?? "",
        r.planId ?? "",
        r.engine,
        r.rfmSegment ?? "",
        r.clv ?? "",
        r.nextBillingAt ?? "",
        r.recurringAmount ?? "",
        r.billingPeriod ?? "",
        r.totalRenewals ?? 0,
        cancelAt,
        r.cancelledDate ?? "",
        r.startDate ?? "",
        r.createdAt ?? "",
        r.updatedAt ?? "",
      ].map(csvField).join(",") + "\n");
    }
    res.end();
  }));

  app.get("/api/admin/internal-subscriptions/:id", requireAdmin, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const [events, ordersList, plan, dunningState] = await Promise.all([
      subStorage.listSubscriptionEvents(sub.id),
      subStorage.listSubscriptionOrders(sub.id),
      sub.planId ? subStorage.getSubscriptionPlan(sub.planId) : Promise.resolve(undefined),
      (async () => {
        try {
          const { subscriptionDunningState, SUBSCRIPTION_DUNNING_DDL } = await import("@shared/schema/subscription-dunning");
          const { db } = await import("../db");
          const { eq } = await import("drizzle-orm");
          await db.execute(SUBSCRIPTION_DUNNING_DDL);
          const rows = await db
            .select()
            .from(subscriptionDunningState)
            .where(eq(subscriptionDunningState.subscriptionId, sub.id))
            .limit(1);
          return rows[0] ?? null;
        } catch {
          return null;
        }
      })(),
    ]);
    let expandedPlan: unknown = null;
    if (plan) {
      const [phases, loyaltyTiers] = await Promise.all([
        subStorage.listPlanPhases(plan.id),
        subStorage.listLoyaltyTiers(plan.id),
      ]);
      expandedPlan = { ...plan, phases, loyaltyTiers };
    }
    const dunning = dunningState ? {
      currentStage: dunningState.currentStage,
      attempts: dunningState.attempts,
      nextAttemptAt: dunningState.nextAttemptAt?.toISOString() ?? null,
      lastAttemptAt: dunningState.lastAttemptAt?.toISOString() ?? null,
      lastFailureReason: dunningState.lastFailureReason ?? null,
      declineCode: dunningState.declineCode ?? null,
      declineType: dunningState.declineType ?? null,
      enteredAt: dunningState.enteredAt.toISOString(),
    } : null;
    const pspMeta = parseSubscriptionMetadata((sub as unknown as { metadata?: unknown }).metadata);
    const psp = pspMeta?.psp ?? "none";
    res.json({ subscription: { ...sub, psp }, plan: expandedPlan, events, orders: ordersList, dunning });
  }));

  // ===== Actions =====
  app.post("/api/admin/internal-subscriptions/:id/pause", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ until: z.string().datetime().optional() });
    const { until } = schema.parse(req.body || {});
    const result = await actions.pauseSubscription(sub.id, { until: until ? new Date(until) : null, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    await logAudit(req, "subscription.pause", "subscription", sub.id, { until: until ?? null });
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/resume", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const result = await actions.resumeSubscription(sub.id, { actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    await logAudit(req, "subscription.resume", "subscription", sub.id);
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/skip-next", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const result = await actions.skipNextCycle(sub.id, { actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    await notifySubscriptionAction(sub.id, "subscription_skip_next", {
      newDate: formatNoDate(result.subscription?.nextBillingAt ?? null),
    });
    await logAudit(req, "subscription.skip_next", "subscription", sub.id, {
      nextBillingAt: result.subscription?.nextBillingAt ?? null,
    });
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/cancel", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ atPeriodEnd: z.boolean().default(false), reason: z.string().max(500).optional() });
    const { atPeriodEnd, reason } = schema.parse(req.body || {});
    const result = await actions.cancelSubscription(sub.id, { atPeriodEnd, reason, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    await logAudit(req, "subscription.cancel", "subscription", sub.id, {
      atPeriodEnd,
      reason: reason ?? null,
    });
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/change-plan", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ newPlanId: z.string().min(1) });
    const { newPlanId } = schema.parse(req.body || {});
    const result = await actions.changePlan(sub.id, { newPlanId, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    await logAudit(req, "subscription.change_plan", "subscription", sub.id, {
      previousPlanId: sub.planId ?? null,
      newPlanId,
    });
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/swap-plan/preview", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ newPlanId: z.string().min(1) });
    const { newPlanId } = schema.parse(req.body || {});
    const result = await actions.previewSwapPlan(sub.id, { newPlanId, scope: "any" });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/swap-plan", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({
      newPlanId: z.string().min(1),
      timing: z.enum(["immediate", "at_next_renewal"]).default("at_next_renewal"),
    });
    const { newPlanId, timing } = schema.parse(req.body || {});
    const result = await actions.swapPlan(sub.id, { newPlanId, timing, scope: "any", actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    const timingLine = timing === "immediate"
      ? "Endringen trer i kraft umiddelbart, og vi har trukket fra ubrukt kreditt fra inneværende periode."
      : "Endringen trer i kraft fra og med din neste leveranse.";
    await notifySubscriptionAction(sub.id, "subscription_swapped", {
      newPlanName: result.newPlanName ?? "ny plan",
      timingLine,
      newDate: formatNoDate(result.subscription?.nextBillingAt ?? null),
    });
    await logAudit(req, "subscription.swap_plan", "subscription", sub.id, {
      previousPlanId: sub.planId ?? null,
      newPlanId,
      timing,
    });
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/set-next-billing", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ date: z.string().datetime() });
    const { date } = schema.parse(req.body || {});
    const result = await actions.setNextBillingAt(sub.id, { date: new Date(date), actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    await logAudit(req, "subscription.set_next_billing", "subscription", sub.id, { date });
    res.json(result);
  }));

  // Task #1868 — eksplisitt metadata-endepunkt for admin/PSP-callbacks.
  // Validerer mot diskriminert union FØR persistering: en Vipps-payload
  // uten `agreementId` blir avvist med 400 så vi aldri kan ende opp med
  // en uthenges-bar abo-rad. Audit-event `metadata_updated` logger
  // hvilken PSP og diff i payloaden (uten å lekke selve hemmeligheter).
  app.put("/api/admin/internal-subscriptions/:id/metadata", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const parsed = subscriptionMetadataSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: "invalid_metadata",
        message: "Metadata-payloaden matcher ingen kjent PSP-variant.",
        issues: parsed.error.issues,
      });
    }
    const previousPsp = (sub as unknown as { metadata?: { psp?: string } }).metadata?.psp ?? null;
    const actor = actorOf(req);
    const updated = await subStorage.updateSubscriptionWithEvent(sub.id, { metadata: parsed.data } as Parameters<typeof subStorage.updateSubscription>[1], {
      kind: "metadata_updated",
      payload: {
        psp: parsed.data.psp,
        previousPsp,
        actor_id: actor.userId,
        actor_email: actor.label,
      },
      actor: actor.label,
    });
    res.json({ ok: true, subscription: updated });
  }));

  app.post("/api/admin/internal-subscriptions/:id/override-price", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ amount: z.number().int().min(0) });
    const { amount } = schema.parse(req.body || {});
    const result = await actions.overrideNextPrice(sub.id, { amount, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    await logAudit(req, "subscription.override_price", "subscription", sub.id, { amountOre: amount });
    res.json(result);
  }));

  // ===== Task #3152 — PSP / BillingProviderAdapter actions =====
  //
  // Helper: resolver riktig BillingProviderAdapter + provider-subscription-ID
  // basert på sub.metadata.psp. Kaster en standard Error med `status`-felt
  // slik at route-handlere kan skille 400 / 502 fra 422 (unsupported).
  async function resolvePspAdapter(
    sub: Subscription,
  ): Promise<{ adapter: BillingProviderAdapter; providerSubscriptionId: string; psp: string }> {
    const meta = parseSubscriptionMetadata((sub as unknown as { metadata?: unknown }).metadata);
    if (!meta || meta.psp === "none") {
      const err = Object.assign(new Error("Abonnementet har ingen PSP-konfig (psp=none)"), { status: 400, code: "no_psp" });
      throw err;
    }
    const { resolveProvider } = await import("../services/payments/registry");
    if (meta.psp === "stripe") {
      const adapter = await resolveProvider(sub.frontId ?? null, "stripe") as unknown as BillingProviderAdapter;
      return { adapter, providerSubscriptionId: meta.subscriptionId, psp: "stripe" };
    }
    if (meta.psp === "vipps") {
      const { VippsBillingAdapter } = await import("../services/payments/vipps-billing-adapter");
      return {
        adapter: new VippsBillingAdapter({ frontId: sub.frontId ?? null }),
        providerSubscriptionId: meta.agreementId,
        psp: "vipps",
      };
    }
    if (meta.psp === "klarna") {
      const adapter = await resolveProvider(sub.frontId ?? null, "klarna") as unknown as BillingProviderAdapter;
      return { adapter, providerSubscriptionId: meta.recurringToken, psp: "klarna" };
    }
    const err = Object.assign(new Error(`Ukjent PSP: ${(meta as { psp: string }).psp}`), { status: 400, code: "unknown_psp" });
    throw err;
  }

  // Mapper PSP-leverandør-status til intern abonnements-status.
  // Returnerer null for ukjente verdier — da hoppes oppdateringen over.
  function mapPspStatusToInternal(pspStatus: string): string | null {
    switch (pspStatus) {
      case "active":
      case "trialing": return "active";
      case "paused": return "paused";
      case "canceled": return "cancelled";
      case "past_due": return "past_due";
      case "incomplete": return "pending";
      case "incomplete_expired": return "cancelled";
      case "unpaid": return "past_due";
      // Vipps agreement-statuser
      case "ACTIVE": return "active";
      case "PENDING": return "pending";
      case "STOPPED": return "cancelled";
      case "EXPIRED": return "cancelled";
      default: return null;
    }
  }

  // Best-effort synk: henter live status fra PSP og skriver tilbake til
  // intern subscription. Kaster aldri — PSP-handlingen er allerede
  // gjennomført, og vi vil ikke at en transient sync-feil skal gi 5xx
  // tilbake til klienten. Avvik logges til stderr.
  async function syncPspStatusToInternal(
    subscriptionId: string,
    adapter: BillingProviderAdapter,
    providerSubscriptionId: string,
  ): Promise<void> {
    try {
      const result = await adapter.syncEntitlements(providerSubscriptionId);
      const rawStatus = String(result.entitlements.status ?? "");
      const mappedStatus = mapPspStatusToInternal(rawStatus);
      if (mappedStatus) {
        await subStorage.updateSubscription(subscriptionId, {
          status: mappedStatus,
        } as Parameters<typeof subStorage.updateSubscription>[1]);
      }
    } catch (syncErr) {
      console.error(
        `[psp-sync] Feil ved synk av PSP-status for subscription ${subscriptionId}:`,
        syncErr,
      );
    }
  }

  // Error-respons-hjelper for mutasjoner (POST): kaster 4xx/5xx.
  function pspMutationErr(err: unknown): { httpStatus: number; body: { ok: false; error: string; unsupported?: true } } {
    if (err instanceof BillingProviderUnsupportedError) {
      return { httpStatus: 422, body: { ok: false, error: err.message, unsupported: true } };
    }
    const status = (err as { status?: number }).status;
    const msg = err instanceof Error ? err.message : String(err);
    return { httpStatus: typeof status === "number" ? status : 502, body: { ok: false, error: msg } };
  }

  // Error-respons-hjelper for les-endepunkter (GET): returnerer alltid HTTP 200
  // slik at TanStack Query plasserer svaret i `data` (ikke i `error`). Klienten
  // leser `data.ok === false` + `data.unsupported` for å vise riktig melding.
  function pspQueryErr(err: unknown): { ok: false; error: string; unsupported?: true } {
    if (err instanceof BillingProviderUnsupportedError) {
      return { ok: false, error: err.message, unsupported: true };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }

  // GET psp-status: live SubscriptionSummary fra PSP (alltid 200 — klient leser ok-feltet)
  app.get("/api/admin/internal-subscriptions/:id/psp-status", requireAdmin, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    try {
      const { adapter, providerSubscriptionId } = await resolvePspAdapter(sub);
      const summary = await adapter.getSubscription(providerSubscriptionId);
      res.json({ ok: true, summary });
    } catch (err) {
      res.json(pspQueryErr(err));
    }
  }));

  // GET psp-invoices: list fakturaer fra PSP (alltid 200 — klient leser ok-feltet)
  app.get("/api/admin/internal-subscriptions/:id/psp-invoices", requireAdmin, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const limitRaw = Number(req.query.limit ?? 25);
    const limit = isNaN(limitRaw) || limitRaw < 1 ? 25 : Math.min(limitRaw, 100);
    try {
      const { adapter, providerSubscriptionId } = await resolvePspAdapter(sub);
      const invoices = await adapter.listInvoices(providerSubscriptionId, limit);
      res.json({ ok: true, invoices });
    } catch (err) {
      res.json(pspQueryErr(err));
    }
  }));

  // GET psp-payment-update-link: opprett Stripe Billing Portal-lenke e.l. (alltid 200)
  app.get("/api/admin/internal-subscriptions/:id/psp-payment-update-link", requireAdmin, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const returnUrl = String(req.query.returnUrl ?? `${req.headers.origin ?? ""}/admin/nettbutikk/abo`);
    try {
      const { adapter, providerSubscriptionId } = await resolvePspAdapter(sub);
      const link = await adapter.createPaymentUpdateLink(providerSubscriptionId, returnUrl);
      res.json({ ok: true, ...link });
    } catch (err) {
      res.json(pspQueryErr(err));
    }
  }));

  // POST psp-pause: pause PSP-abonnementet (kun Stripe) — returnerer 4xx ved feil
  app.post("/api/admin/internal-subscriptions/:id/psp-pause", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ until: z.string().datetime().optional() });
    const { until } = schema.parse(req.body || {});
    try {
      const { adapter, providerSubscriptionId, psp } = await resolvePspAdapter(sub);
      await adapter.pauseSubscription(providerSubscriptionId, until ? new Date(until) : undefined);
      await logAudit(req, "subscription.psp_pause", "subscription", sub.id, { psp, until: until ?? null });
      await syncPspStatusToInternal(sub.id, adapter, providerSubscriptionId);
      res.json({ ok: true });
    } catch (err) {
      const { httpStatus, body } = pspMutationErr(err);
      res.status(httpStatus).json(body);
    }
  }));

  // POST psp-resume: gjenoppta pauset PSP-abonnement (kun Stripe) — returnerer 4xx ved feil
  app.post("/api/admin/internal-subscriptions/:id/psp-resume", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    try {
      const { adapter, providerSubscriptionId, psp } = await resolvePspAdapter(sub);
      await adapter.resumeSubscription(providerSubscriptionId);
      await logAudit(req, "subscription.psp_resume", "subscription", sub.id, { psp });
      await syncPspStatusToInternal(sub.id, adapter, providerSubscriptionId);
      res.json({ ok: true });
    } catch (err) {
      const { httpStatus, body } = pspMutationErr(err);
      res.status(httpStatus).json(body);
    }
  }));

  // POST psp-apply-discount: koble coupon/promotion-kode til PSP-abonnementet — returnerer 4xx ved feil
  app.post("/api/admin/internal-subscriptions/:id/psp-apply-discount", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ coupon: z.string().min(1) });
    const { coupon } = schema.parse(req.body || {});
    try {
      const { adapter, providerSubscriptionId, psp } = await resolvePspAdapter(sub);
      await adapter.applyDiscount(providerSubscriptionId, coupon);
      await logAudit(req, "subscription.psp_apply_discount", "subscription", sub.id, { psp, coupon });
      await syncPspStatusToInternal(sub.id, adapter, providerSubscriptionId);
      res.json({ ok: true });
    } catch (err) {
      const { httpStatus, body } = pspMutationErr(err);
      res.status(httpStatus).json(body);
    }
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

  app.post("/api/admin/internal-subscriptions/_run-renewals", requireAdmin, renewalLimit, asyncHandler(async (req, res) => {
    const body = runRenewalsBodySchema.parse(req.body || {});

    // Task #1868 — tenant-scope også her: hvis body.subscriptionId er gitt
    // må admin ha tilgang til dens front.
    if (body.subscriptionId) {
      const sub = await subStorage.getSubscription(body.subscriptionId);
      if (!sub || sub.engine !== "internal") {
        return res.status(404).json({ ok: false, error: "Abonnement ikke funnet" });
      }
      if (!userCanAccessFront(req, sub.frontId)) {
        await denyFrontMismatch(req, res, {
          resourceType: "subscription",
          resourceId: sub.id,
          resourceFrontId: sub.frontId ?? null,
          okPayload: { ok: false, error: "front_mismatch" },
        });
        return;
      }
    }

    const { processSubscriptionRenewals } = await import("../scheduler/subscription-renewals");

    const triggerSource = body.subscriptionId
      ? (body.dryRun ? "manual-dry-single" : (body.force ? "manual-force-single" : "manual-single"))
      : (body.dryRun ? "manual-dry" : "manual-all");

    const startedAt = new Date();
    const result = await processSubscriptionRenewals(startedAt, {
      dryRun: body.dryRun,
      subscriptionId: body.subscriptionId,
      force: body.force,
      triggerSource,
      triggeredByUserId: req.session.userId ?? null,
    });

    if (!body.dryRun && body.subscriptionId) {
      try {
        const actor = actorOf(req);
        await subStorage.recordSubscriptionEvent({
          subscriptionId: body.subscriptionId,
          kind: "renewal_forced",
          actor: actor.label,
          payload: {
            triggerSource,
            considered: result.considered,
            renewed: result.renewed,
            skipped: result.skipped,
            errors: result.errors,
            force: body.force === true,
            actor_id: actor.userId,
            actor_email: actor.label,
          },
        });
      } catch (err) {
        console.warn("[subscriptions-admin] Failed to record renewal_forced event:", err);
      }
    }

    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/_dry-run-renewals", requireAdmin, renewalLimit, asyncHandler(async (req, res) => {
    const body = runRenewalsBodySchema.omit({ dryRun: true }).parse(req.body || {});

    if (body.subscriptionId) {
      const sub = await subStorage.getSubscription(body.subscriptionId);
      if (!sub || sub.engine !== "internal") {
        return res.status(404).json({ ok: false, error: "Abonnement ikke funnet" });
      }
      if (!userCanAccessFront(req, sub.frontId)) {
        await denyFrontMismatch(req, res, {
          resourceType: "subscription",
          resourceId: sub.id,
          resourceFrontId: sub.frontId ?? null,
          okPayload: { ok: false, error: "front_mismatch" },
        });
        return;
      }
    }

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

    // ===== Task #M-5 — Multi-abo-rabatt-regler (kunde+front) =====
    app.get("/api/admin/multi-subscription-discount-rules", requireAdmin, asyncHandler(async (req, res) => {
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : undefined;
      // Front-scopede admins MAA scope GET med frontId. Superadmin (session.role === "superadmin")
      // har ingen sessionFrontId og kan liste paa tvers.
      const sessionFrontId = req.session?.frontId ?? null;
      const isSuperadmin = req.session?.role === "superadmin";
      if (!isSuperadmin && sessionFrontId && !frontId) {
        return res.status(400).json({ error: "frontId paakrevd for front-scopet admin" });
      }
      if (frontId && !userCanAccessFront(req, frontId)) {
        return res.status(403).json({ error: "front_mismatch" });
      }
      const rules = await subStorage.listMultiSubscriptionDiscountRules(frontId);
      res.json(rules);
    }));

    app.post("/api/admin/multi-subscription-discount-rules", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
      const parsed = insertMultiSubscriptionDiscountRuleSchema.parse(req.body);
      if (!userCanAccessFront(req, parsed.frontId)) {
        return res.status(403).json({ error: "front_mismatch" });
      }
      if (parsed.minActiveSubs < 2) {
        return res.status(400).json({ error: "minActiveSubs maa vaere >= 2" });
      }
      if (parsed.discountMode === "percent_off" && (parsed.value < 0 || parsed.value > 100)) {
        return res.status(400).json({ error: "percent_off-verdi maa vaere 0..100" });
      }
      if (parsed.value < 0) {
        return res.status(400).json({ error: "value kan ikke vaere negativ" });
      }
      try {
        const created = await subStorage.createMultiSubscriptionDiscountRule(parsed);
        await logAudit(req, "multi_subscription_discount_rule.create", "multi_subscription_discount_rule", created.id, {
          frontId: parsed.frontId,
          minActiveSubs: parsed.minActiveSubs,
          discountMode: parsed.discountMode,
          value: parsed.value,
        });
        res.status(201).json(created);
      } catch (err: any) {
        if (err?.code === "23505") {
          return res.status(409).json({ error: `En regel for ${parsed.minActiveSubs} aktive abo finnes allerede paa denne fronten` });
        }
        throw err;
      }
    }));

    app.patch("/api/admin/multi-subscription-discount-rules/:id", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
      const existing = await subStorage.getMultiSubscriptionDiscountRule(req.params.id);
      if (!existing) return res.status(404).json({ error: "Regel ikke funnet" });
      if (!userCanAccessFront(req, existing.frontId)) {
        return res.status(403).json({ error: "front_mismatch" });
      }
      const parsed = insertMultiSubscriptionDiscountRuleSchema.partial().parse(req.body);
      if (parsed.minActiveSubs != null && parsed.minActiveSubs < 2) {
        return res.status(400).json({ error: "minActiveSubs maa vaere >= 2" });
      }
      if (parsed.value != null && parsed.value < 0) {
        return res.status(400).json({ error: "value kan ikke vaere negativ" });
      }
      // Valider mot RESULTERENDE state (ikke bare patch-feltet) — endring av
      // discountMode alene kan etterlate en ugyldig prosent-verdi.
      const effectiveMode = parsed.discountMode ?? existing.discountMode;
      const effectiveValue = parsed.value ?? existing.value;
      if (effectiveMode === "percent_off" && (effectiveValue < 0 || effectiveValue > 100)) {
        return res.status(400).json({ error: "percent_off-verdi maa vaere 0..100" });
      }
      try {
        const updated = await subStorage.updateMultiSubscriptionDiscountRule(req.params.id, parsed);
        await logAudit(req, "multi_subscription_discount_rule.update", "multi_subscription_discount_rule", req.params.id, {
          fields: Object.keys(parsed),
        });
        res.json(updated);
      } catch (err: any) {
        if (err?.code === "23505") {
          return res.status(409).json({ error: "En regel for samme antall aktive abo finnes allerede paa denne fronten" });
        }
        throw err;
      }
    }));

    app.delete("/api/admin/multi-subscription-discount-rules/:id", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
      const existing = await subStorage.getMultiSubscriptionDiscountRule(req.params.id);
      if (!existing) return res.status(404).json({ error: "Regel ikke funnet" });
      if (!userCanAccessFront(req, existing.frontId)) {
        return res.status(403).json({ error: "front_mismatch" });
      }
      const ok = await subStorage.deleteMultiSubscriptionDiscountRule(req.params.id);
      if (!ok) return res.status(404).json({ error: "Regel ikke funnet" });
      await logAudit(req, "multi_subscription_discount_rule.delete", "multi_subscription_discount_rule", req.params.id, {
        frontId: existing.frontId,
      });
      res.json({ ok: true });
    }));
  
}
