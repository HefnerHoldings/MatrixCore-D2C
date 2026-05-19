// Task #2489 — Admin-API for observability + cost-attribution.
import type { Express, Request, Response } from "express";
import { sql, and, eq, desc, gte, lte, isNull } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin, requireSuperAdmin } from "../auth";
import { db } from "../db";
import { logger } from "../logger";
import {
  tenantErrors,
  tenantErrorGroups,
  tenantUptimeIncidents,
  performanceBudgets,
  performanceViolations,
  tenants,
  PERFORMANCE_METRICS,
  PERFORMANCE_DEFAULTS,
} from "@shared/schema";
import { getCostSummary, getTopTenantsByCost, type Granularity } from "../services/observability/cost-aggregates";
import { getViolationStats } from "../services/observability/performance";
import {
  exportAuditCsv,
  exportAiCostCsv,
  exportAuditParquet,
  exportAiCostParquet,
  AUDIT_PARQUET_SCHEMA_VERSION,
  AI_COST_PARQUET_SCHEMA_VERSION,
} from "../services/observability/audit-export";
import { clearStatusPageCache, buildStatusPageData } from "../services/observability/status-page";
import { runDwhParquetUpload } from "../services/observability/dwh-uploader";

const TAG = "ObservabilityAdmin";

function parseRange(req: Request): { from: Date; to: Date; granularity: Granularity } {
  const now = new Date();
  const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const fromStr = (req.query.from as string) || "";
  const toStr   = (req.query.to as string) || "";
  const from = fromStr ? new Date(fromStr) : defaultFrom;
  const to   = toStr   ? new Date(toStr)   : now;
  const g = (req.query.granularity as string) || "day";
  const granularity: Granularity = (g === "week" || g === "month") ? g : "day";
  return { from, to, granularity };
}

// Tenant-scoping er fail-closed: kun superadmin kan se andre tenants ved
// å sende `?tenantId=…`. Vanlige admins får alltid sin egen tenant fra
// session-konteksten, uansett query-string. Dette hindrer en admin i å
// gjette tenant-ID-er og hente ut andre kunders kost-/feil-/perf-data.
function tenantIdFor(req: Request): string | null {
  const isSuperadmin = req.session?.role === "superadmin";
  if (isSuperadmin) {
    const explicit = (req.query.tenantId as string) || null;
    if (explicit) return explicit;
  }
  return req.tenantContext?.tenantId ?? null;
}

export function registerObservabilityAdminRoutes(app: Express): void {
  // === COST & USAGE ===

  // Per-tenant kost-summary med graf-data.
  app.get("/api/admin/observability/cost-summary", requireAdmin, async (req, res) => {
    try {
      const { from, to, granularity } = parseRange(req);
      const tenantId = tenantIdFor(req);
      const summary = await getCostSummary({ tenantId, from, to, granularity });
      res.json({ tenantId, from: from.toISOString(), to: to.toISOString(), granularity, ...summary });
    } catch (err) {
      logger.error(TAG, "cost-summary failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Cost summary failed" });
    }
  });

  // Cross-tenant top-10 (kun superadmin).
  app.get("/api/admin/observability/cost-top-tenants", requireSuperAdmin, async (req, res) => {
    try {
      const { from, to } = parseRange(req);
      const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 10));
      const top = await getTopTenantsByCost(from, to, limit);
      res.json({ from: from.toISOString(), to: to.toISOString(), top });
    } catch (err) {
      logger.error(TAG, "cost-top-tenants failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Top tenants failed" });
    }
  });

  // === ERRORS ===

  app.get("/api/admin/observability/errors", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
      const onlyUnacked = (req.query.onlyUnacked as string) === "1";
      const where = and(
        tenantId ? eq(tenantErrors.tenantId, tenantId) : sql`1=1`,
        onlyUnacked ? isNull(tenantErrors.acknowledgedAt) : sql`1=1`,
      );
      const rows = await db.select().from(tenantErrors).where(where).orderBy(desc(tenantErrors.createdAt)).limit(limit);
      res.json({ errors: rows });
    } catch (err) {
      logger.error(TAG, "errors list failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Errors list failed" });
    }
  });

  app.post("/api/admin/observability/errors/:id/ack", requireAdmin, async (req, res) => {
    try {
      const adminId = req.session?.userId ?? null;
      const tenantId = tenantIdFor(req);
      // Tenant-eierskap er obligatorisk for ikke-superadmin: en admin kan
      // bare kvittere feil i sin egen tenant.
      const isSuperadmin = req.session?.role === "superadmin";
      const where = isSuperadmin
        ? eq(tenantErrors.id, req.params.id)
        : (tenantId
            ? and(eq(tenantErrors.id, req.params.id), eq(tenantErrors.tenantId, tenantId))
            : sql`false`);
      const [row] = await db.update(tenantErrors)
        .set({ acknowledgedAt: new Date(), acknowledgedBy: adminId })
        .where(where)
        .returning({ id: tenantErrors.id });
      if (!row) return res.status(404).json({ error: "Not found or not in your tenant" });
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "ack error failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Ack failed" });
    }
  });

  // === ERROR GROUPS (Sentry-stil dedup) ===
  //
  // Gruppe-listen tar én rad per (tenant, fingerprint). Brukes som
  // primær-visning i admin-UI så on-call ikke drukner i duplikater.
  app.get("/api/admin/observability/error-groups", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
      const statusFilter = (req.query.status as string) || "";
      const where = and(
        tenantId ? eq(tenantErrorGroups.tenantId, tenantId) : sql`1=1`,
        statusFilter === "open" ? eq(tenantErrorGroups.status, "open")
          : statusFilter === "acknowledged" ? eq(tenantErrorGroups.status, "acknowledged")
          : statusFilter === "resolved" ? eq(tenantErrorGroups.status, "resolved")
          : sql`1=1`,
      );
      const rows = await db.select().from(tenantErrorGroups)
        .where(where)
        .orderBy(desc(tenantErrorGroups.lastSeenAt))
        .limit(limit);
      res.json({ groups: rows });
    } catch (err) {
      logger.error(TAG, "error-groups list failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Error groups list failed" });
    }
  });

  app.post("/api/admin/observability/error-groups/:id/resolve", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const isSuperadmin = req.session?.role === "superadmin";
      const where = isSuperadmin
        ? eq(tenantErrorGroups.id, req.params.id)
        : (tenantId
            ? and(eq(tenantErrorGroups.id, req.params.id), eq(tenantErrorGroups.tenantId, tenantId))
            : sql`false`);
      const [row] = await db.update(tenantErrorGroups)
        .set({ status: "resolved", resolvedAt: new Date(), resolvedBy: req.session?.userId ?? null })
        .where(where)
        .returning({ id: tenantErrorGroups.id });
      if (!row) return res.status(404).json({ error: "Not found or not in your tenant" });
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "resolve error-group failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Resolve error-group failed" });
    }
  });

  // === STATUS / INCIDENTS ===

  const incidentSchema = z.object({
    component: z.string().min(1).max(64),
    title: z.string().min(1).max(200),
    description: z.string().max(4000).optional(),
    status: z.enum(["investigating", "identified", "monitoring", "resolved"]).default("investigating"),
    severity: z.enum(["minor", "major", "critical"]).default("minor"),
  });

  app.get("/api/admin/observability/incidents", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.status(400).json({ error: "tenantId required" });
      const rows = await db.select().from(tenantUptimeIncidents)
        .where(eq(tenantUptimeIncidents.tenantId, tenantId))
        .orderBy(desc(tenantUptimeIncidents.startedAt))
        .limit(200);
      res.json({ incidents: rows });
    } catch (err) {
      logger.error(TAG, "incidents list failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Incidents list failed" });
    }
  });

  app.post("/api/admin/observability/incidents", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.status(400).json({ error: "tenantId required" });
      const parsed = incidentSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid body", details: parsed.error.format() });
      const [row] = await db.insert(tenantUptimeIncidents).values({
        tenantId,
        component: parsed.data.component,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        status: parsed.data.status,
        severity: parsed.data.severity,
        createdBy: req.session?.userId ?? null,
      }).returning();
      const tenant = await db.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      if (tenant[0]?.slug) clearStatusPageCache(tenant[0].slug);
      res.json({ incident: row });
    } catch (err) {
      logger.error(TAG, "create incident failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Create incident failed" });
    }
  });

  app.post("/api/admin/observability/incidents/:id/resolve", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const isSuperadmin = req.session?.role === "superadmin";
      // Tenant-eierskap er obligatorisk for ikke-superadmin: en admin kan
      // bare resolve hendelser i sin egen tenant.
      const where = isSuperadmin
        ? eq(tenantUptimeIncidents.id, req.params.id)
        : (tenantId
            ? and(eq(tenantUptimeIncidents.id, req.params.id), eq(tenantUptimeIncidents.tenantId, tenantId))
            : sql`false`);
      const [row] = await db.update(tenantUptimeIncidents)
        .set({ status: "resolved", resolvedAt: new Date(), updatedAt: new Date() })
        .where(where)
        .returning();
      if (!row) return res.status(404).json({ error: "Not found or not in your tenant" });
      const t = await db.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, row.tenantId)).limit(1);
      if (t[0]?.slug) clearStatusPageCache(t[0].slug);
      res.json({ incident: row });
    } catch (err) {
      logger.error(TAG, "resolve incident failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Resolve incident failed" });
    }
  });

  // === STATUS-PAGE (admin-intern visning) ===
  //
  // Public-versjonen serveres på /api/public/observability/status/:slug
  // (cachet 60 s). Admin-intern endepunkt bygger samme data uten cache
  // og scope-r alltid på admins egen tenant (superadmin kan oppgi
  // `?tenantId=`).
  app.get("/api/admin/observability/status-page", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.status(400).json({ error: "tenantId required" });
      const t = await db.select({ id: tenants.id, slug: tenants.slug, name: tenants.name })
        .from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      if (!t[0]) return res.status(404).json({ error: "Tenant not found" });
      const data = await buildStatusPageData(t[0], new Date());
      res.setHeader("Cache-Control", "no-store");
      res.json(data);
    } catch (err) {
      logger.error(TAG, "admin status-page failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Status-page failed" });
    }
  });

  // === DWH PARQUET-EKSPORT (on-demand trigger) ===
  //
  // Nattlig jobb kjører via scheduleren. Knapp i admin trigger samme
  // funksjon on-demand for de superadmin-ene som vil pushe forrige
  // døgns eksport umiddelbart (typisk ved første DWH-onboarding).
  app.post("/api/admin/observability/dwh-export/run", requireSuperAdmin, async (_req, res) => {
    try {
      const result = await runDwhParquetUpload();
      res.json(result);
    } catch (err) {
      logger.error(TAG, "dwh-export trigger failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "DWH-eksport feilet" });
    }
  });

  // === PERFORMANCE BUDGETS ===

  const budgetSchema = z.object({
    frontId: z.string().min(1),
    metric: z.enum(PERFORMANCE_METRICS),
    budgetValue: z.number().positive().finite(),
    violationRate: z.number().min(0).max(1).optional(),
    windowHours: z.number().int().min(1).max(720).optional(),
    alertEnabled: z.boolean().optional(),
  });

  app.get("/api/admin/observability/performance-budgets", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.status(400).json({ error: "tenantId required" });
      const budgets = await db.select().from(performanceBudgets)
        .where(eq(performanceBudgets.tenantId, tenantId));
      const violations = await getViolationStats(tenantId, 24);
      res.json({ budgets, violations, defaults: PERFORMANCE_DEFAULTS });
    } catch (err) {
      logger.error(TAG, "perf budgets failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Perf budgets failed" });
    }
  });

  app.post("/api/admin/observability/performance-budgets", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.status(400).json({ error: "tenantId required" });
      const parsed = budgetSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid body", details: parsed.error.format() });
      const [row] = await db.insert(performanceBudgets).values({
        tenantId,
        frontId: parsed.data.frontId,
        metric: parsed.data.metric,
        budgetValue: parsed.data.budgetValue,
        violationRate: parsed.data.violationRate ?? 0.1,
        windowHours: parsed.data.windowHours ?? 24,
        alertEnabled: parsed.data.alertEnabled ?? true,
      }).onConflictDoUpdate({
        target: [performanceBudgets.frontId, performanceBudgets.metric],
        set: {
          budgetValue: parsed.data.budgetValue,
          violationRate: parsed.data.violationRate ?? 0.1,
          windowHours: parsed.data.windowHours ?? 24,
          alertEnabled: parsed.data.alertEnabled ?? true,
          updatedAt: new Date(),
        },
      }).returning();
      res.json({ budget: row });
    } catch (err) {
      logger.error(TAG, "save perf budget failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Save perf budget failed" });
    }
  });

  app.get("/api/admin/observability/performance-violations", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.status(400).json({ error: "tenantId required" });
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const rows = await db.select().from(performanceViolations)
        .where(and(eq(performanceViolations.tenantId, tenantId), gte(performanceViolations.createdAt, since)))
        .orderBy(desc(performanceViolations.createdAt))
        .limit(500);
      res.json({ violations: rows });
    } catch (err) {
      logger.error(TAG, "perf violations failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Perf violations failed" });
    }
  });

  // Eksponer Parquet-skjema-versjoner slik at admin-UI kan vise dem
  // ved siden av nedlastings-knappene (Task #2628). Holdes som egen
  // lett endpoint for å unngå at versjons-info låses bak en full
  // eksport-runde.
  app.get("/api/admin/observability/audit-export/schema-versions", requireAdmin, (_req, res) => {
    res.json({
      audit: AUDIT_PARQUET_SCHEMA_VERSION,
      aiCost: AI_COST_PARQUET_SCHEMA_VERSION,
    });
  });

  // === AUDIT EXPORT ===

  // Audit-eksport. Tenant-scope er strengt:
  //   • `kind=ai_cost` filtrerer på tenant_id på rad-nivå (trygg for
  //     vanlige admins).
  //   • `kind=audit` leser fra global `audit_logs` (har ingen
  //     tenant_id-kolonne). For ikke-superadmin scope-r vi den derfor til
  //     egne admin-handlinger (adminUser = session.userId). Superadmin
  //     får hele settet uten filter.
  // Parquet (Task #2534) støttes nå ved `?format=parquet`. Skjema-
  // versjonering er dokumentert i
  // `docs/architecture/20-audit-parquet-export.md`.
  app.get("/api/admin/observability/audit-export", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.status(400).json({ error: "tenantId required" });
      const { from, to } = parseRange(req);
      const kind = (req.query.kind as string) || "audit";
      const format = (req.query.format as string) || "csv";
      if (format !== "csv" && format !== "parquet") {
        return res.status(400).json({ error: "Unsupported format. Use 'csv' or 'parquet'." });
      }
      const isSuperadmin = req.session?.role === "superadmin";
      const dateSlug = from.toISOString().slice(0, 10);

      if (format === "parquet") {
        const buf = kind === "ai_cost"
          ? await exportAiCostParquet({ tenantId, from, to })
          : await exportAuditParquet({
              from, to,
              adminUser: isSuperadmin ? null : (req.session?.userId ?? "__none__"),
            });
        const schemaVersion = kind === "ai_cost"
          ? AI_COST_PARQUET_SCHEMA_VERSION
          : AUDIT_PARQUET_SCHEMA_VERSION;
        const filename = `observability-${kind}-${tenantId}-${dateSlug}.parquet`;
        res.setHeader("Content-Type", "application/vnd.apache.parquet");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.setHeader("X-Schema-Version", schemaVersion);
        return res.end(buf);
      }

      const csv = kind === "ai_cost"
        ? await exportAiCostCsv({ tenantId, from, to })
        : await exportAuditCsv({
            from, to,
            adminUser: isSuperadmin ? null : (req.session?.userId ?? "__none__"),
          });
      const filename = `observability-${kind}-${tenantId}-${dateSlug}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (err) {
      logger.error(TAG, "audit export failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Audit export failed" });
    }
  });

  void lte;
}
