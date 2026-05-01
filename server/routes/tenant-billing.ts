// Task #486 — admin-API for plattform-fakturering (tenant-billing).
// Alle endepunkter krever requireAdmin. Skrive-handlinger og oversikt
// over alle fronter krever requireSuperAdmin. Per-front lese-endepunkter
// respekterer userCanAccessFront slik at en front-eier kun ser egen front.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, desc, and, sql } from "drizzle-orm";
import {
  fronts,
  tenantPlans,
  tenantSubscriptions,
  tenantInvoices,
  usageMetrics,
  TENANT_USAGE_METRICS,
  TENANT_USAGE_METRIC_LABELS,
  type TenantPlan,
  type TenantSubscription,
  type TenantInvoice,
  type TenantUsageMetric,
} from "@shared/schema";
import { requireAdmin, requireSuperAdmin, userCanAccessFront, currentSessionFrontId } from "../auth";
import { logger } from "../logger";
import { ensureDefaultPlans, listPlans, getPlanByCode, getOrCreateSubscription, setSubscriptionPlan, getEffectiveLimits, currentPeriod, previousPeriod } from "../services/tenant-billing/plans";
import { getUsageForPeriod, getUsageHistory, getUsageValue } from "../services/tenant-billing/meters";
import { generateMonthlyInvoices, generateInvoiceForFrontNow } from "../services/tenant-billing/invoice-generator";
import { runQuotaAlertCheck } from "../services/tenant-billing/quota-alerts";
import { invalidateTenantRateLimitCache } from "../middleware/tenant-rate-limit";
import { signedArchiveUrl } from "../services/billing/archive";

const TAG = "TenantBillingAdmin";

interface FrontOverviewRow {
  frontId: string;
  slug: string;
  name: string;
  isActive: boolean;
  planCode: string;
  planName: string;
  monthlyPriceOre: number;
  rateLimitOverride: number | null;
  effectiveRatePerMin: number;
  nextInvoicePeriod: string;
  currentPeriod: string;
  usage: Record<TenantUsageMetric, { used: number; quota: number; pct: number }>;
  estimatedOverageOre: number;
  estimatedTotalOre: number;
}

async function buildFrontOverview(frontId: string): Promise<FrontOverviewRow | null> {
  const [front] = await db.select().from(fronts).where(eq(fronts.id, frontId));
  if (!front) return null;
  const eff = await getEffectiveLimits(frontId);
  if (!eff) return null;
  const period = currentPeriod();
  const usageRows = await getUsageForPeriod(frontId, period);
  const usageMap = new Map<string, number>(usageRows.map((r) => [r.metric, Number(r.value)]));

  const usage = {} as FrontOverviewRow["usage"];
  let overageOre = 0;
  for (const m of TENANT_USAGE_METRICS) {
    const used = usageMap.get(m) ?? 0;
    const quota = eff.limits[m] ?? 0;
    const pct = quota > 0 ? Math.round((used / quota) * 100) : 0;
    usage[m] = { used, quota, pct };
    if (quota > 0 && used > quota) {
      const over = used - quota;
      const unit = eff.plan.overageRates[m] ?? 0;
      overageOre += m === "ai_tokens" ? Math.ceil(over / 1000) * unit : over * unit;
    }
  }
  return {
    frontId,
    slug: front.slug,
    name: front.name,
    isActive: front.isActive ?? true,
    planCode: eff.plan.code,
    planName: eff.plan.name,
    monthlyPriceOre: eff.plan.monthlyPriceOre,
    rateLimitOverride: eff.subscription.rateLimitOverride,
    effectiveRatePerMin: eff.limits.api_rate_per_min,
    nextInvoicePeriod: eff.subscription.nextInvoicePeriod,
    currentPeriod: period,
    usage,
    estimatedOverageOre: overageOre,
    estimatedTotalOre: eff.plan.monthlyPriceOre + overageOre,
  };
}

const planUpdateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).nullable().optional(),
  monthlyPriceOre: z.number().int().min(0).optional(),
  limits: z.object({
    orders: z.number().int(),
    emails: z.number().int(),
    sms: z.number().int(),
    ai_tokens: z.number().int(),
    storage_mb: z.number().int(),
    webhook_events: z.number().int(),
    workflow_runs: z.number().int(),
    api_rate_per_min: z.number().int(),
    max_fronts: z.number().int(),
  }).optional(),
  overageRates: z.object({
    orders: z.number().int().min(0),
    emails: z.number().int().min(0),
    sms: z.number().int().min(0),
    ai_tokens: z.number().int().min(0),
    storage_mb: z.number().int().min(0),
    webhook_events: z.number().int().min(0),
    workflow_runs: z.number().int().min(0),
  }).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

const subscriptionUpdateSchema = z.object({
  planCode: z.string().min(1),
  rateLimitOverride: z.number().int().positive().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

const generateInvoicesSchema = z.object({
  period: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  frontId: z.string().uuid().optional(),
  sendMail: z.boolean().optional(),
});

export function registerTenantBillingRoutes(app: Express): void {
  // Sikre at default plan-katalog er tilgjengelig så snart admin-API'et brukes.
  ensureDefaultPlans().catch((e) => logger.warn(TAG, "Initial plan-seed failed", { error: String(e) }));

  // ============================================================
  // PLAN-KATALOG
  // ============================================================
  app.get("/api/admin/tenant-billing/plans", requireAdmin, async (_req, res) => {
    try {
      const plans = await listPlans();
      res.json({ plans });
    } catch (err) {
      logger.error(TAG, "list plans failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.put("/api/admin/tenant-billing/plans/:code", requireSuperAdmin, async (req, res) => {
    try {
      const code = req.params.code;
      const parse = planUpdateSchema.safeParse(req.body);
      if (!parse.success) { res.status(400).json({ error: parse.error.issues }); return; }
      const existing = await getPlanByCode(code);
      if (!existing) { res.status(404).json({ error: "plan_not_found" }); return; }
      const patch: Partial<TenantPlan> = { updatedAt: new Date() } as Partial<TenantPlan>;
      const body = parse.data;
      if (body.name !== undefined) patch.name = body.name;
      if (body.description !== undefined) patch.description = body.description;
      if (body.monthlyPriceOre !== undefined) patch.monthlyPriceOre = body.monthlyPriceOre;
      if (body.limits) patch.limits = body.limits;
      if (body.overageRates) patch.overageRates = body.overageRates;
      if (body.isActive !== undefined) patch.isActive = body.isActive;
      if (body.sortOrder !== undefined) patch.sortOrder = body.sortOrder;
      const [updated] = await db.update(tenantPlans).set(patch).where(eq(tenantPlans.code, code)).returning();
      // Invalider rate-limit-cache så ny grense får effekt umiddelbart
      invalidateTenantRateLimitCache();
      res.json({ plan: updated });
    } catch (err) {
      logger.error(TAG, "update plan failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // ============================================================
  // OVERSIKT — alle fronter med plan, forbruk, estimert faktura
  // (super-admin)
  // ============================================================
  app.get("/api/admin/tenant-billing/overview", requireSuperAdmin, async (_req, res) => {
    try {
      const all = await db.select({ id: fronts.id }).from(fronts).where(eq(fronts.isActive, true));
      const rows: FrontOverviewRow[] = [];
      for (const f of all) {
        const ov = await buildFrontOverview(f.id);
        if (ov) rows.push(ov);
      }
      res.json({ fronts: rows, period: currentPeriod() });
    } catch (err) {
      logger.error(TAG, "overview failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // ============================================================
  // PER-FRONT — abonnement + nåværende forbruk
  // ============================================================
  app.get("/api/admin/tenant-billing/fronts/:id/subscription", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      if (!userCanAccessFront(req, id)) { res.status(403).json({ error: "front_mismatch" }); return; }
      const ov = await buildFrontOverview(id);
      if (!ov) { res.status(404).json({ error: "front_not_found" }); return; }
      res.json(ov);
    } catch (err) {
      logger.error(TAG, "subscription detail failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.put("/api/admin/tenant-billing/fronts/:id/subscription", requireSuperAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const parse = subscriptionUpdateSchema.safeParse(req.body);
      if (!parse.success) { res.status(400).json({ error: parse.error.issues }); return; }
      const sub = await setSubscriptionPlan(id, parse.data.planCode, {
        rateLimitOverride: parse.data.rateLimitOverride ?? null,
        notes: parse.data.notes ?? null,
      });
      invalidateTenantRateLimitCache(id);
      res.json({ subscription: sub });
    } catch (err) {
      logger.error(TAG, "subscription update failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // 12-måneders bruks-historikk per metric (for graf på front-detalj)
  app.get("/api/admin/tenant-billing/fronts/:id/usage-history", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      if (!userCanAccessFront(req, id)) { res.status(403).json({ error: "front_mismatch" }); return; }
      const months = Math.min(Math.max(parseInt((req.query.months as string) ?? "12", 10) || 12, 1), 36);
      const history = await getUsageHistory(id, months);
      res.json({ frontId: id, months, history, labels: TENANT_USAGE_METRIC_LABELS });
    } catch (err) {
      logger.error(TAG, "usage history failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // ============================================================
  // FAKTURAER — listing + detalj + signed URL
  // ============================================================
  app.get("/api/admin/tenant-billing/invoices", requireAdmin, async (req, res) => {
    try {
      const sessionFrontId = currentSessionFrontId(req);
      const queryFrontId = req.query.frontId as string | undefined;
      let effectiveFrontId = queryFrontId;
      if (sessionFrontId) {
        if (queryFrontId && queryFrontId !== sessionFrontId) {
          res.status(403).json({ error: "front_mismatch" });
          return;
        }
        effectiveFrontId = sessionFrontId;
      }
      const limit = Math.min(parseInt((req.query.limit as string) ?? "100", 10), 500);
      const conds = [];
      if (effectiveFrontId) conds.push(eq(tenantInvoices.frontId, effectiveFrontId));
      const invoices = await db.select().from(tenantInvoices)
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(tenantInvoices.issuedAt))
        .limit(limit);
      res.json({ invoices });
    } catch (err) {
      logger.error(TAG, "invoice list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.get("/api/admin/tenant-billing/invoices/:id", requireAdmin, async (req, res) => {
    try {
      const [inv] = await db.select().from(tenantInvoices).where(eq(tenantInvoices.id, req.params.id));
      if (!inv) { res.status(404).json({ error: "not_found" }); return; }
      if (!userCanAccessFront(req, inv.frontId)) { res.status(403).json({ error: "front_mismatch" }); return; }
      let signedUrl: string | null = null;
      if (inv.pdfUrl) {
        try { signedUrl = await signedArchiveUrl(inv.pdfUrl, 900); } catch { /* ignore */ }
      }
      res.json({ invoice: inv, signedUrl });
    } catch (err) {
      logger.error(TAG, "invoice detail failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // ============================================================
  // KJØR-NÅ — superadmin trigger for invoice-generator + quota-check
  // ============================================================
  app.post("/api/admin/tenant-billing/run-invoices", requireSuperAdmin, async (req, res) => {
    try {
      const parse = generateInvoicesSchema.safeParse(req.body ?? {});
      if (!parse.success) { res.status(400).json({ error: parse.error.issues }); return; }
      const result = await generateMonthlyInvoices(parse.data);
      res.json({ ok: true, result });
    } catch (err) {
      logger.error(TAG, "run-invoices failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.post("/api/admin/tenant-billing/run-quota-check", requireSuperAdmin, async (req, res) => {
    try {
      const period = (req.body?.period as string | undefined) ?? undefined;
      const result = await runQuotaAlertCheck({ period });
      res.json({ ok: true, result });
    } catch (err) {
      logger.error(TAG, "run-quota-check failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.post("/api/admin/tenant-billing/fronts/:id/generate-invoice", requireSuperAdmin, async (req, res) => {
    try {
      const period = (req.body?.period as string | undefined) ?? undefined;
      const result = await generateInvoiceForFrontNow(req.params.id, period);
      res.json({ ok: true, result });
    } catch (err) {
      logger.error(TAG, "generate-invoice failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}
