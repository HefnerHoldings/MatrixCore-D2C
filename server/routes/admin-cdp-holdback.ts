// Task #3034 — Admin-API for hold-back-køen i konverterings-relayet.
//
//   GET    /api/admin/cdp/holdback                     → liste over pending
//   POST   /api/admin/cdp/holdback/:id/release         → slipp gjennom (republish)
//   POST   /api/admin/cdp/holdback/:id/reject          → avvis (ingen exclude trengs)
//   POST   /api/admin/cdp/holdback/order/:orderId/exclude → trigge purchase_excluded
//   GET    /api/admin/cdp/holdback/telemetry           → counters siste døgn
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { requireTenantContext, tenantScopeMiddleware, type TenantContext } from "../middleware/tenant-scope";
import {
  excludeConversionForOrder,
  getHoldbackTelemetry,
  getHoldbackTelemetryWithTrend,
  listPendingConversions,
  rejectPendingConversion,
  releasePendingConversion,
  type HoldbackReason,
} from "../services/cdp/conversion-holdback";

const TAG = "AdminCdpHoldback";

interface ScopedAdmin { ctx: TenantContext; isSuperAdmin: boolean }
function scopedAdmin(req: Request, res: Response): ScopedAdmin | null {
  const ctx = requireTenantContext(req);
  if (!ctx) { res.status(403).json({ error: "tenant_context_required" }); return null; }
  if (!ctx.tenantId && !ctx.roles.includes("platform_super_admin")) {
    res.status(403).json({ error: "tenant_required" }); return null;
  }
  return { ctx, isSuperAdmin: ctx.roles.includes("platform_super_admin") };
}

const statusEnum = z.enum(["pending", "released", "rejected", "excluded", "invoice_pending", "all"]);
const decisionBodySchema = z.object({ note: z.string().max(2000).optional() });
const excludeBodySchema = z.object({
  reason: z.enum(["fraud_score", "manual_review", "fraud_cluster", "chargeback", "inkasso_handoff"]).default("manual_review"),
  note: z.string().max(2000).optional(),
});

export function registerAdminCdpHoldbackRoutes(app: Express): void {
  // tenantScopeMiddleware er idempotent — mountet flere ganger på /api/admin/cdp
  // er trygt og sørger for at requireTenantContext alltid finner kontekst
  // uavhengig av registreringsrekkefølge.
  app.use("/api/admin/cdp", tenantScopeMiddleware);

  app.get("/api/admin/cdp/holdback", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const status = statusEnum.safeParse(req.query.status ?? "pending");
    if (!status.success) return res.status(400).json({ error: "invalid_status" });
    try {
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId;
      const items = await listPendingConversions(tenantId, status.data);
      res.json({ items });
    } catch (err) {
      logger.error(TAG, "list feilet", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  app.get("/api/admin/cdp/holdback/telemetry", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId;
      const minutes = Number(req.query.windowMinutes ?? 60 * 24);
      const summary = await getHoldbackTelemetry(tenantId, Number.isFinite(minutes) ? minutes : 60 * 24);
      res.json({ summary });
    } catch (err) {
      logger.error(TAG, "telemetry feilet", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  app.get("/api/admin/cdp/holdback/telemetry/summary", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId;
      const days = Number(req.query.days ?? 14);
      const windowMinutes = Number(req.query.windowMinutes ?? 60 * 24);
      const result = await getHoldbackTelemetryWithTrend(
        tenantId,
        Number.isFinite(days) && days > 0 ? days : 14,
        Number.isFinite(windowMinutes) ? windowMinutes : 60 * 24,
      );
      res.json(result);
    } catch (err) {
      logger.error(TAG, "telemetry/summary feilet", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  app.post("/api/admin/cdp/holdback/:id/release", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const body = decisionBodySchema.safeParse(req.body ?? {});
    if (!body.success) return res.status(400).json({ error: "invalid_body" });
    try {
      const decidedBy = `admin:${scope.ctx.userId ?? "unknown"}`;
      const result = await releasePendingConversion(req.params.id, decidedBy, body.data.note ?? null);
      if (!result.ok) return res.status(400).json({ error: result.error ?? "release_failed" });
      res.json({ ok: true, status: result.status });
    } catch (err) {
      logger.error(TAG, "release feilet", { error: String(err) });
      res.status(500).json({ error: "release_failed" });
    }
  });

  app.post("/api/admin/cdp/holdback/:id/reject", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const body = decisionBodySchema.safeParse(req.body ?? {});
    if (!body.success) return res.status(400).json({ error: "invalid_body" });
    try {
      const decidedBy = `admin:${scope.ctx.userId ?? "unknown"}`;
      const result = await rejectPendingConversion(req.params.id, decidedBy, body.data.note ?? null);
      if (!result.ok) return res.status(400).json({ error: result.error ?? "reject_failed" });
      res.json({ ok: true, status: result.status });
    } catch (err) {
      logger.error(TAG, "reject feilet", { error: String(err) });
      res.status(500).json({ error: "reject_failed" });
    }
  });

  app.post("/api/admin/cdp/holdback/order/:orderId/exclude", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const body = excludeBodySchema.safeParse(req.body ?? {});
    if (!body.success) return res.status(400).json({ error: "invalid_body" });
    try {
      const decidedBy = `admin:${scope.ctx.userId ?? "unknown"}`;
      const result = await excludeConversionForOrder(
        req.params.orderId,
        body.data.reason as HoldbackReason,
        decidedBy,
        body.data.note ?? null,
      );
      res.json({ ok: true, ...result });
    } catch (err) {
      logger.error(TAG, "exclude feilet", { error: String(err) });
      res.status(500).json({ error: "exclude_failed" });
    }
  });
}
