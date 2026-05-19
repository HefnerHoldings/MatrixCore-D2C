// Task #2866 — Admin-API for unified cost-attribution-dashbordet.
//
// Endepunkter:
//   GET  /api/admin/tenant-cost/summary           — graf + KPI for én tenant
//   GET  /api/admin/tenant-cost/events            — drill-down rå-events
//   GET  /api/admin/tenant-cost/top-tenants       — superadmin top-N
//   GET  /api/admin/tenant-cost/invoice.csv       — månedlig faktura-grunnlag
//   GET  /api/admin/tenant-cost/budgets           — list pr. tenant
//   POST /api/admin/tenant-cost/budgets           — upsert budsjett
//   DELETE /api/admin/tenant-cost/budgets/:id     — slett budsjett
//   POST /api/admin/tenant-cost/rollup-run        — superadmin: kjør jobben nå
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { requireAdmin, requireSuperAdmin } from "../auth";
import { db } from "../db";
import { logger } from "../logger";
import {
  tenantCostBudgets,
  TENANT_COST_CATEGORIES,
  type TenantCostCategory,
} from "@shared/schema";
import {
  getTenantCostSummary,
  getTopTenantsByCost,
  getCostEvents,
  getMonthlyInvoiceRows,
  invoiceRowsToCsv,
  evaluateTenantBudgets,
} from "../services/observability/tenant-cost-aggregates";
import { processTenantCostRollup } from "../scheduler/tenant-cost-rollup";
import { signInvoiceToken, verifyInvoiceToken } from "../services/observability/tenant-cost-invoice-token";
import { flushStorefrontApiMeter } from "../middleware/storefront-api-meter";

const TAG = "TenantCostAdmin";

// Task #2866 — Ved invoice-tid må vi (1) flushe in-memory API-meter-
// buckets så dagens delvise kall havner i events-tabellen, og (2)
// re-roll-up alle dager i den forespurte måneden slik at amount_ore
// (CEIL(SUM(quantity)/1000) for api) er oppdatert i `tenant_cost_rollups`
// før vi leser. Best-effort: feiler aldri CSV-en.
async function ensureMonthCutForInvoice(yearMonth: string): Promise<void> {
  try { await flushStorefrontApiMeter({ force: true }); } catch { /* best-effort */ }
  try {
    const [y, m] = yearMonth.split("-").map(Number);
    if (!y || !m) return;
    const monthStart = new Date(Date.UTC(y, m - 1, 1));
    const monthEnd = new Date(Date.UTC(y, m, 1));
    const now = new Date();
    // daysBack må dekke fra dagens UTC-dag og bakover til måneds-start.
    const lastDayWeNeed = now.getTime() < monthEnd.getTime() ? now : new Date(monthEnd.getTime() - 1);
    const daysBack = Math.min(
      31,
      Math.max(1, Math.ceil((lastDayWeNeed.getTime() - monthStart.getTime()) / 86_400_000) + 1),
    );
    await processTenantCostRollup({ daysBack, now: new Date(lastDayWeNeed.getTime() + 86_400_000) });
  } catch (err) {
    logger.warn(TAG, "ensureMonthCutForInvoice failed", { yearMonth, error: err instanceof Error ? err.message : String(err) });
  }
}

function tenantIdFor(req: Request): string | null {
  const isSuperadmin = req.session?.role === "superadmin";
  if (isSuperadmin) {
    const explicit = (req.query.tenantId as string) || (req.body?.tenantId as string) || null;
    if (explicit) return explicit;
  }
  return req.tenantContext?.tenantId ?? null;
}

function parseRange(req: Request): { from: Date; to: Date; granularity: "day" | "month" } {
  const now = new Date();
  const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const from = req.query.from ? new Date(String(req.query.from)) : defaultFrom;
  const to = req.query.to ? new Date(String(req.query.to)) : now;
  const g = String(req.query.granularity || "day");
  return { from, to, granularity: g === "month" ? "month" : "day" };
}

const budgetUpsertSchema = z.object({
  id: z.string().optional(),
  tenantId: z.string().optional(),
  category: z.enum(TENANT_COST_CATEGORIES).nullable().optional(),
  monthlyBudgetOre: z.number().int().min(0),
  thresholdsPct: z.array(z.number().int().min(1).max(500)).min(1).optional(),
  notifyEmail: z.string().email().nullable().optional(),
});

export function registerTenantCostAdminRoutes(app: Express): void {
  // Summary + graf.
  app.get("/api/admin/tenant-cost/summary", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = tenantIdFor(req);
      const { from, to, granularity } = parseRange(req);
      const summary = await getTenantCostSummary({ tenantId, from, to, granularity });
      const budgets = tenantId ? await evaluateTenantBudgets({ tenantId }) : [];
      res.json({ ...summary, budgets });
    } catch (err) {
      logger.error(TAG, "summary failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "summary_failed" });
    }
  });

  // Drill-down: rå events.
  app.get("/api/admin/tenant-cost/events", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const { from, to } = parseRange(req);
      const category = (req.query.category as string) || null;
      const limit = Number(req.query.limit) || 200;
      const events = await getCostEvents({ tenantId, category, from, to, limit });
      res.json({ events });
    } catch (err) {
      logger.error(TAG, "events failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "events_failed" });
    }
  });

  // Top-N tenants — superadmin.
  app.get("/api/admin/tenant-cost/top-tenants", requireSuperAdmin, async (req, res) => {
    try {
      const { from, to } = parseRange(req);
      const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 100);
      const top = await getTopTenantsByCost({ from, to, limit });
      res.json({ from: from.toISOString(), to: to.toISOString(), top });
    } catch (err) {
      logger.error(TAG, "top-tenants failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "top_failed" });
    }
  });

  // Signert lenke for faktura-CSV. Admin må først kalle dette
  // endepunktet for å få et HMAC-signert, tidsbegrenset token (10 min).
  // CSV-en serveres bak token-verifisering — slik kan operatører dele/
  // forwarde lenken til regnskap uten å eksponere admin-sesjonen.
  app.post("/api/admin/tenant-cost/invoice-link", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.status(400).json({ error: "tenant_required" });
      const yearMonth = String(req.body?.yearMonth || req.query.yearMonth || "").trim();
      if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
        return res.status(400).json({ error: "invalid_year_month" });
      }
      let token: string;
      let expiresAt: number;
      try {
        ({ token, expiresAt } = signInvoiceToken({ tenantId, yearMonth }));
      } catch (e) {
        logger.error(TAG, "invoice-link signing failed", { error: e instanceof Error ? e.message : String(e) });
        return res.status(503).json({ error: "signing_unavailable" });
      }
      res.json({
        url: `/api/admin/tenant-cost/invoice-signed.csv?token=${encodeURIComponent(token)}`,
        token,
        expiresAt,
        tenantId,
        yearMonth,
      });
    } catch (err) {
      logger.error(TAG, "invoice-link failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "link_failed" });
    }
  });

  // Signert CSV-nedlasting — ingen sesjon, kun token. Token kodes for
  // (tenantId, yearMonth, exp) og signeres med server-secret.
  app.get("/api/admin/tenant-cost/invoice-signed.csv", async (req, res) => {
    try {
      const token = String(req.query.token || "");
      const payload = verifyInvoiceToken(token);
      if (!payload) return res.status(403).json({ error: "invalid_or_expired_token" });
      await ensureMonthCutForInvoice(payload.yearMonth);
      const { rows, totalOre } = await getMonthlyInvoiceRows({
        tenantId: payload.tenantId,
        yearMonth: payload.yearMonth,
      });
      const csv = invoiceRowsToCsv({
        tenantId: payload.tenantId,
        yearMonth: payload.yearMonth,
        rows,
        totalOre,
      });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="tenant-cost-${payload.tenantId}-${payload.yearMonth}.csv"`,
      );
      res.send(csv);
    } catch (err) {
      logger.error(TAG, "invoice signed csv failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "csv_failed" });
    }
  });

  // Back-compat: kun-admin-sesjon CSV. Beholdes for direkte server-til-
  // server-bruk (cron-jobber som kjører som superadmin), men UI bruker
  // den signerte varianten.
  app.get("/api/admin/tenant-cost/invoice.csv", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.status(400).json({ error: "tenant_required" });
      const yearMonth = String(req.query.yearMonth || "").trim();
      if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
        return res.status(400).json({ error: "invalid_year_month" });
      }
      await ensureMonthCutForInvoice(yearMonth);
      const { rows, totalOre } = await getMonthlyInvoiceRows({ tenantId, yearMonth });
      const csv = invoiceRowsToCsv({ tenantId, yearMonth, rows, totalOre });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="tenant-cost-${tenantId}-${yearMonth}.csv"`);
      res.send(csv);
    } catch (err) {
      logger.error(TAG, "invoice csv failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "csv_failed" });
    }
  });

  // List budsjetter.
  app.get("/api/admin/tenant-cost/budgets", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      if (!tenantId) return res.json({ budgets: [] });
      const rows = await db.select().from(tenantCostBudgets).where(eq(tenantCostBudgets.tenantId, tenantId));
      res.json({ budgets: rows });
    } catch (err) {
      logger.error(TAG, "budgets list failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "budgets_failed" });
    }
  });

  // Upsert budsjett.
  app.post("/api/admin/tenant-cost/budgets", requireAdmin, async (req, res) => {
    try {
      const parsed = budgetUpsertSchema.parse(req.body);
      // Multi-tenant authz: kun superadmin kan oppgi `tenantId` for
      // andre tenants i body. Vanlige admins bindes til egen tenant.
      const isSuperadmin = req.session?.role === "superadmin";
      const ownTenantId = req.tenantContext?.tenantId ?? null;
      let tenantId: string | null;
      if (isSuperadmin) {
        tenantId = parsed.tenantId ?? ownTenantId;
      } else {
        if (parsed.tenantId && parsed.tenantId !== ownTenantId) {
          return res.status(403).json({ error: "forbidden_tenant" });
        }
        tenantId = ownTenantId;
      }
      if (!tenantId) return res.status(400).json({ error: "tenant_required" });
      const category: TenantCostCategory | null = parsed.category ?? null;
      const thresholds = parsed.thresholdsPct ?? [80, 100];

      // Upsert pr. (tenant, category) via UNIQUE. drizzle eq() håndterer
      // ikke NULL pent — vi henter alle pr. tenant og matcher i JS.
      const all = await db.select().from(tenantCostBudgets).where(eq(tenantCostBudgets.tenantId, tenantId));
      const match = all.find((b) => (b.category ?? null) === category);
      if (match) {
        const [updated] = await db.update(tenantCostBudgets).set({
          monthlyBudgetOre: parsed.monthlyBudgetOre,
          thresholdsPct: thresholds,
          notifyEmail: parsed.notifyEmail ?? null,
          updatedAt: new Date(),
        }).where(eq(tenantCostBudgets.id, match.id)).returning();
        return res.json({ budget: updated });
      }
      const [created] = await db.insert(tenantCostBudgets).values({
        tenantId,
        category,
        monthlyBudgetOre: parsed.monthlyBudgetOre,
        thresholdsPct: thresholds,
        notifyEmail: parsed.notifyEmail ?? null,
      }).returning();
      res.json({ budget: created });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ error: "invalid", details: err.flatten() });
      logger.error(TAG, "budget upsert failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "upsert_failed" });
    }
  });

  app.delete("/api/admin/tenant-cost/budgets/:id", requireAdmin, async (req, res) => {
    try {
      const isSuperadmin = req.session?.role === "superadmin";
      const ownTenantId = req.tenantContext?.tenantId ?? null;
      const id = req.params.id;
      // Fail-closed: non-superadmin MÅ ha egen tenant og kan kun slette
      // budgets for den. Superadmin kan slette på tvers (bare id).
      let conds;
      if (isSuperadmin) {
        conds = eq(tenantCostBudgets.id, id);
      } else {
        if (!ownTenantId) return res.status(403).json({ error: "forbidden" });
        conds = and(eq(tenantCostBudgets.id, id), eq(tenantCostBudgets.tenantId, ownTenantId));
      }
      const rows = await db.delete(tenantCostBudgets).where(conds).returning({ id: tenantCostBudgets.id });
      res.json({ deleted: rows.length });
    } catch (err) {
      logger.error(TAG, "budget delete failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "delete_failed" });
    }
  });

  // Manuell rollup-trigger — superadmin (for testing + ad-hoc rerun).
  app.post("/api/admin/tenant-cost/rollup-run", requireSuperAdmin, async (req, res) => {
    try {
      const daysBack = Math.min(Math.max(Number(req.body?.daysBack) || 1, 1), 31);
      const result = await processTenantCostRollup({ daysBack });
      res.json(result);
    } catch (err) {
      logger.error(TAG, "rollup-run failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "rollup_failed" });
    }
  });
}

