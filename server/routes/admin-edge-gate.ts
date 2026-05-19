// Task #2864 — Admin API for MatrixCORE Edge-gate.
//
// Endepunkter for CRUD på edge-gate-konfig + regler, samt
// observability-sammendrag for admin-dashbordet. Tenant-scoping
// følger samme mønster som admin-cdp: vi avviser requests uten
// tenantContext og bruker `platform_super_admin` for cross-tenant-
// inspeksjon.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  edgeGateConfigs,
  edgeGateRouteRules,
  insertEdgeGateConfigSchema,
  insertEdgeGateRouteRuleSchema,
  EDGE_GATE_RUNTIMES,
  EDGE_GATE_AUTH_MODES,
  EDGE_GATE_FAIL_MODES,
  EDGE_GATE_ROUTE_ACTIONS,
  EDGE_GATE_ROUTE_HANDLERS,
} from "@shared/schema";
import {
  requireTenantContext,
  tenantScopeMiddleware,
  type TenantContext,
} from "../middleware/tenant-scope";
import {
  listEdgeGateConfigsForTenant,
  getEdgeGateConfigForTenant,
  summarizeEdgeMetrics,
} from "../services/edge-gate";

const TAG = "AdminEdgeGate";

interface ScopedAdmin {
  ctx: TenantContext;
  isSuperAdmin: boolean;
}

function scopedAdmin(req: Request, res: Response): ScopedAdmin | null {
  const ctx = requireTenantContext(req);
  if (!ctx) {
    res.status(403).json({ error: "tenant_context_required" });
    return null;
  }
  const isSuperAdmin = ctx.roles.includes("platform_super_admin");
  if (!ctx.tenantId && !isSuperAdmin) {
    res.status(403).json({ error: "tenant_required" });
    return null;
  }
  return { ctx, isSuperAdmin };
}

const configUpdateSchema = insertEdgeGateConfigSchema.partial().extend({
  runtime: z.enum(EDGE_GATE_RUNTIMES).optional(),
  authMode: z.enum(EDGE_GATE_AUTH_MODES).optional(),
  failMode: z.enum(EDGE_GATE_FAIL_MODES).optional(),
  status: z.enum(["draft", "active", "paused"]).optional(),
});

const ruleUpsertSchema = insertEdgeGateRouteRuleSchema.extend({
  action: z.enum(EDGE_GATE_ROUTE_ACTIONS),
  handler: z.enum(EDGE_GATE_ROUTE_HANDLERS).nullable().optional(),
});

export function registerAdminEdgeGateRoutes(app: Express): void {
  // Idempotent middleware — speiler admin-cdp-pattern.
  app.use("/api/admin/edge-gate", tenantScopeMiddleware);

  // ----- list configs -----
  app.get("/api/admin/edge-gate/configs", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin
        ? (typeof req.query.tenantId === "string" ? req.query.tenantId : scope.ctx.tenantId)
        : scope.ctx.tenantId;
      if (!tenantId) {
        res.json({ configs: [] });
        return;
      }
      const configs = await listEdgeGateConfigsForTenant(tenantId);
      res.json({ configs });
    } catch (err) {
      logger.error(TAG, "list_configs_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- get config + rules -----
  app.get("/api/admin/edge-gate/configs/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin
        ? (typeof req.query.tenantId === "string" ? req.query.tenantId : null)
        : scope.ctx.tenantId;
      if (!tenantId) {
        res.status(403).json({ error: "tenant_required" });
        return;
      }
      const result = await getEdgeGateConfigForTenant(tenantId, req.params.id);
      if (!result) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.json(result);
    } catch (err) {
      logger.error(TAG, "get_config_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- create config -----
  app.post("/api/admin/edge-gate/configs", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const parsed = insertEdgeGateConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
        return;
      }
      const tenantId = scope.isSuperAdmin
        ? (parsed.data.tenantId ?? scope.ctx.tenantId)
        : scope.ctx.tenantId;
      if (!tenantId) {
        res.status(403).json({ error: "tenant_required" });
        return;
      }
      const [row] = await db
        .insert(edgeGateConfigs)
        .values({
          ...parsed.data,
          domain: parsed.data.domain.trim().toLowerCase(),
          tenantId,
        })
        .returning();
      res.status(201).json({ config: row });
    } catch (err) {
      logger.error(TAG, "create_config_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- update config -----
  app.patch("/api/admin/edge-gate/configs/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const parsed = configUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
        return;
      }
      const tenantId = scope.isSuperAdmin
        ? (typeof req.query.tenantId === "string" ? req.query.tenantId : null)
        : scope.ctx.tenantId;
      if (!tenantId) {
        res.status(403).json({ error: "tenant_required" });
        return;
      }
      const data: Record<string, unknown> = { ...parsed.data, updatedAt: new Date() };
      if (typeof parsed.data.domain === "string") {
        data.domain = parsed.data.domain.trim().toLowerCase();
      }
      const [row] = await db
        .update(edgeGateConfigs)
        .set(data)
        .where(and(eq(edgeGateConfigs.id, req.params.id), eq(edgeGateConfigs.tenantId, tenantId)))
        .returning();
      if (!row) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.json({ config: row });
    } catch (err) {
      logger.error(TAG, "update_config_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- delete config -----
  app.delete("/api/admin/edge-gate/configs/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin
        ? (typeof req.query.tenantId === "string" ? req.query.tenantId : null)
        : scope.ctx.tenantId;
      if (!tenantId) {
        res.status(403).json({ error: "tenant_required" });
        return;
      }
      const deleted = await db
        .delete(edgeGateConfigs)
        .where(and(eq(edgeGateConfigs.id, req.params.id), eq(edgeGateConfigs.tenantId, tenantId)))
        .returning({ id: edgeGateConfigs.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.json({ deleted: deleted[0].id });
    } catch (err) {
      logger.error(TAG, "delete_config_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- list rules for config -----
  app.get("/api/admin/edge-gate/configs/:id/rules", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin
        ? (typeof req.query.tenantId === "string" ? req.query.tenantId : null)
        : scope.ctx.tenantId;
      if (!tenantId) {
        res.status(403).json({ error: "tenant_required" });
        return;
      }
      const [cfg] = await db
        .select({ id: edgeGateConfigs.id })
        .from(edgeGateConfigs)
        .where(and(eq(edgeGateConfigs.id, req.params.id), eq(edgeGateConfigs.tenantId, tenantId)))
        .limit(1);
      if (!cfg) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      const rules = await db
        .select()
        .from(edgeGateRouteRules)
        .where(eq(edgeGateRouteRules.configId, cfg.id))
        .orderBy(asc(edgeGateRouteRules.priority));
      res.json({ rules });
    } catch (err) {
      logger.error(TAG, "list_rules_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- upsert rule -----
  app.post("/api/admin/edge-gate/configs/:id/rules", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const parsed = ruleUpsertSchema.safeParse({ ...req.body, configId: req.params.id });
      if (!parsed.success) {
        res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
        return;
      }
      const tenantId = scope.isSuperAdmin
        ? (typeof req.query.tenantId === "string" ? req.query.tenantId : null)
        : scope.ctx.tenantId;
      if (!tenantId) {
        res.status(403).json({ error: "tenant_required" });
        return;
      }
      const [cfg] = await db
        .select({ id: edgeGateConfigs.id })
        .from(edgeGateConfigs)
        .where(and(eq(edgeGateConfigs.id, req.params.id), eq(edgeGateConfigs.tenantId, tenantId)))
        .limit(1);
      if (!cfg) {
        res.status(404).json({ error: "config_not_found" });
        return;
      }
      const [row] = await db
        .insert(edgeGateRouteRules)
        .values({
          ...parsed.data,
          configId: cfg.id,
        })
        .onConflictDoUpdate({
          target: [
            edgeGateRouteRules.configId,
            edgeGateRouteRules.pathPattern,
            edgeGateRouteRules.method,
          ],
          set: {
            action: parsed.data.action,
            handler: parsed.data.handler ?? null,
            cacheTtlSec: parsed.data.cacheTtlSec ?? null,
            cacheKeyStrategy: parsed.data.cacheKeyStrategy ?? "url",
            runBotShield: parsed.data.runBotShield ?? false,
            runIdentityScoring: parsed.data.runIdentityScoring ?? false,
            priority: parsed.data.priority ?? 100,
            enabled: parsed.data.enabled ?? true,
            updatedAt: new Date(),
          },
        })
        .returning();
      res.status(201).json({ rule: row });
    } catch (err) {
      logger.error(TAG, "upsert_rule_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- delete rule -----
  app.delete("/api/admin/edge-gate/rules/:ruleId", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin
        ? (typeof req.query.tenantId === "string" ? req.query.tenantId : null)
        : scope.ctx.tenantId;
      if (!tenantId) {
        res.status(403).json({ error: "tenant_required" });
        return;
      }
      // Join på config for å bekrefte tenant-eierskap.
      const [rule] = await db
        .select({
          id: edgeGateRouteRules.id,
          tenantId: edgeGateConfigs.tenantId,
        })
        .from(edgeGateRouteRules)
        .innerJoin(edgeGateConfigs, eq(edgeGateConfigs.id, edgeGateRouteRules.configId))
        .where(eq(edgeGateRouteRules.id, req.params.ruleId))
        .limit(1);
      if (!rule || rule.tenantId !== tenantId) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      await db.delete(edgeGateRouteRules).where(eq(edgeGateRouteRules.id, rule.id));
      res.json({ deleted: rule.id });
    } catch (err) {
      logger.error(TAG, "delete_rule_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- metrics summary -----
  app.get("/api/admin/edge-gate/configs/:id/metrics", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin
        ? (typeof req.query.tenantId === "string" ? req.query.tenantId : null)
        : scope.ctx.tenantId;
      if (!tenantId) {
        res.status(403).json({ error: "tenant_required" });
        return;
      }
      const minutes = Math.min(
        Math.max(parseInt(String(req.query.windowMinutes ?? "60"), 10) || 60, 5),
        24 * 60,
      );
      const [cfg] = await db
        .select({ id: edgeGateConfigs.id })
        .from(edgeGateConfigs)
        .where(and(eq(edgeGateConfigs.id, req.params.id), eq(edgeGateConfigs.tenantId, tenantId)))
        .limit(1);
      if (!cfg) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      const summary = await summarizeEdgeMetrics(tenantId, cfg.id, minutes);
      res.json({ summary });
    } catch (err) {
      logger.error(TAG, "metrics_summary_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });
}
