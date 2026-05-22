// Task #3016 — Admin-API for AI-helpdesk-agenten.
//   GET    /api/admin/helpdesk-agent/dashboard
//   GET    /api/admin/helpdesk-agent/runs
//   GET    /api/admin/helpdesk-agent/hitl
//   POST   /api/admin/helpdesk-agent/hitl/:id/approve
//   POST   /api/admin/helpdesk-agent/hitl/:id/reject
//   POST   /api/admin/helpdesk-agent/run/:ticketId   (manuell trigger)
//   GET    /api/admin/helpdesk-agent/kb-gaps
import type { Express, Request, Response } from "express";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { logAudit } from "../audit";
import { logger } from "../logger";
import {
  helpdeskAgentRuns, helpdeskAgentActionsPending, helpdeskKbGaps,
} from "@shared/schema";
import { getDeflectionStats } from "../services/helpdesk/deflection-stats";
import { getAgentBudget, setAgentBudget } from "../services/helpdesk/agent-budget";
import {
  executePendingAction, runAgentForTicket, isEnabledForTenant,
} from "../services/helpdesk/agent-runner";

const TAG = "HelpdeskAgentRoutes";

function tenantId(req: Request): string | null {
  return req.tenantContext?.tenantId ?? null;
}

function requireTenant(req: Request, res: Response): string | null {
  const t = tenantId(req);
  if (!t) { res.status(400).json({ error: "tenant_required" }); return null; }
  return t;
}

const reviewSchema = z.object({ comment: z.string().max(1000).optional() });

const budgetPatchSchema = z.object({
  enabled: z.boolean().optional(),
  costPerTicketThresholdOre: z.number().int().min(0).max(1_000_000).optional(),
  windowDays: z.number().int().min(1).max(90).optional(),
  minTicketsForAlert: z.number().int().min(1).max(10_000).optional(),
});

export function registerHelpdeskAgentRoutes(app: Express): void {
  app.get("/api/admin/helpdesk-agent/dashboard", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const days = Math.max(1, Math.min(90, parseInt(String(req.query.days ?? "7"), 10) || 7));
    try {
      const stats = await getDeflectionStats({ tenantId: t, windowDays: days });
      const enabled = await isEnabledForTenant(t);
      res.json({ ...stats, enabled });
    } catch (err) {
      logger.error(TAG, "dashboard failed", { error: String(err) });
      res.status(500).json({ error: "dashboard_failed" });
    }
  });

  app.get("/api/admin/helpdesk-agent/runs", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const limit = Math.max(1, Math.min(200, parseInt(String(req.query.limit ?? "50"), 10) || 50));
    const rows = await db.select().from(helpdeskAgentRuns)
      .where(eq(helpdeskAgentRuns.tenantId, t))
      .orderBy(desc(helpdeskAgentRuns.createdAt))
      .limit(limit);
    res.json({ runs: rows });
  });

  app.get("/api/admin/helpdesk-agent/hitl", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const status = String(req.query.status ?? "pending");
    const rows = await db.select().from(helpdeskAgentActionsPending)
      .where(and(
        eq(helpdeskAgentActionsPending.tenantId, t),
        eq(helpdeskAgentActionsPending.status, status),
      ))
      .orderBy(desc(helpdeskAgentActionsPending.createdAt))
      .limit(200);
    res.json({ items: rows });
  });

  app.post("/api/admin/helpdesk-agent/hitl/:id/approve", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = reviewSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
    const userId = req.session?.userId ?? "unknown";
    const result = await executePendingAction({
      tenantId: t, pendingId: req.params.id,
      reviewerUserId: userId, decision: "approve",
      comment: parsed.data.comment,
    });
    await logAudit(req, "helpdesk_agent.hitl.approve", "helpdesk_agent_action", req.params.id, { ok: result.ok, error: result.error });
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post("/api/admin/helpdesk-agent/hitl/:id/reject", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = reviewSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
    const userId = req.session?.userId ?? "unknown";
    const result = await executePendingAction({
      tenantId: t, pendingId: req.params.id,
      reviewerUserId: userId, decision: "reject",
      comment: parsed.data.comment,
    });
    await logAudit(req, "helpdesk_agent.hitl.reject", "helpdesk_agent_action", req.params.id, { ok: result.ok, error: result.error, ...parsed.data });
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post("/api/admin/helpdesk-agent/run/:ticketId", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    try {
      const summary = await runAgentForTicket({
        tenantId: t, ticketId: req.params.ticketId, forceManual: true,
      });
      await logAudit(req, "helpdesk_agent.manual_run", "helpdesk_ticket", req.params.ticketId, summary ?? undefined);
      res.json({ summary });
    } catch (err) {
      logger.error(TAG, "manual run failed", { error: String(err) });
      res.status(500).json({ error: "run_failed" });
    }
  });

  app.get("/api/admin/helpdesk-agent/budget", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    try {
      const budget = await getAgentBudget(t);
      res.json({ budget });
    } catch (err) {
      logger.error(TAG, "budget get failed", { error: String(err) });
      res.status(500).json({ error: "budget_get_failed" });
    }
  });

  app.put("/api/admin/helpdesk-agent/budget", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = budgetPatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
    try {
      const userId = req.session?.userId ?? null;
      const budget = await setAgentBudget({ tenantId: t, ...parsed.data, updatedBy: userId });
      await logAudit(req, "helpdesk_agent.budget.update", "helpdesk_agent_budget", t, parsed.data);
      res.json({ budget });
    } catch (err) {
      logger.error(TAG, "budget put failed", { error: String(err) });
      res.status(500).json({ error: "budget_put_failed" });
    }
  });

  app.get("/api/admin/helpdesk-agent/kb-gaps", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const rows = await db.select().from(helpdeskKbGaps)
      .where(eq(helpdeskKbGaps.tenantId, t))
      .orderBy(desc(helpdeskKbGaps.occurrences))
      .limit(100);
    res.json({ gaps: rows });
  });
}
