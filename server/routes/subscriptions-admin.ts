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
  insertLoyaltyTierSchema,
  type Subscription,
} from "@shared/schema";
import { subscriptionMetadataSchema } from "@shared/schema/subscription-metadata";

const phaseInputSchema = insertSubscriptionPlanPhaseSchema.omit({ planId: true });
const tierInputSchema = insertLoyaltyTierSchema.omit({ planId: true });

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
    const [events, ordersList, plan] = await Promise.all([
      subStorage.listSubscriptionEvents(sub.id),
      subStorage.listSubscriptionOrders(sub.id),
      sub.planId ? subStorage.getSubscriptionPlan(sub.planId) : Promise.resolve(undefined),
    ]);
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
  app.post("/api/admin/internal-subscriptions/:id/pause", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ until: z.string().datetime().optional() });
    const { until } = schema.parse(req.body || {});
    const result = await actions.pauseSubscription(sub.id, { until: until ? new Date(until) : null, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/resume", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const result = await actions.resumeSubscription(sub.id, { actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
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
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/cancel", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ atPeriodEnd: z.boolean().default(false), reason: z.string().max(500).optional() });
    const { atPeriodEnd, reason } = schema.parse(req.body || {});
    const result = await actions.cancelSubscription(sub.id, { atPeriodEnd, reason, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/change-plan", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ newPlanId: z.string().min(1) });
    const { newPlanId } = schema.parse(req.body || {});
    const result = await actions.changePlan(sub.id, { newPlanId, actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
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
    res.json(result);
  }));

  app.post("/api/admin/internal-subscriptions/:id/set-next-billing", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    const sub = await loadInternalSubscription(req, res);
    if (!sub) return;
    const schema = z.object({ date: z.string().datetime() });
    const { date } = schema.parse(req.body || {});
    const result = await actions.setNextBillingAt(sub.id, { date: new Date(date), actor: actorOf(req) });
    if (!result.ok) return res.status(400).json(result);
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
}
