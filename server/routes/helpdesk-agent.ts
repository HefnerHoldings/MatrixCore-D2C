// Task #3016 — Admin-API for AI-helpdesk-agenten.
//   GET    /api/admin/helpdesk-agent/dashboard
//   GET    /api/admin/helpdesk-agent/runs
//   GET    /api/admin/helpdesk-agent/hitl
//   POST   /api/admin/helpdesk-agent/hitl/:id/approve
//   POST   /api/admin/helpdesk-agent/hitl/:id/reject
//   POST   /api/admin/helpdesk-agent/run/:ticketId   (manuell trigger)
//   GET    /api/admin/helpdesk-agent/kb-gaps
//   GET    /api/admin/helpdesk-agent/alert-recipients   (Task #3073)
//   POST   /api/admin/helpdesk-agent/alert-recipients   (Task #3073)
//   PATCH  /api/admin/helpdesk-agent/alert-recipients/:id   (Task #3073)
//   DELETE /api/admin/helpdesk-agent/alert-recipients/:id   (Task #3073)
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
import { getDeflectionStats, getDailyCostTrend } from "../services/helpdesk/deflection-stats";
import { getAgentBudget, setAgentBudget } from "../services/helpdesk/agent-budget";
import {
  executePendingAction, runAgentForTicket, isEnabledForTenant,
} from "../services/helpdesk/agent-runner";
import {
  listAlertRecipients, addAlertRecipient,
  toggleAlertRecipient, deleteAlertRecipient,
  updateAlertRecipientQuietHours,
} from "../services/helpdesk/agent-alert-recipients";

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

  // Task #3072 — Daglig kost-per-sak-trend + CSAT overlay siste 30 dager
  app.get("/api/admin/helpdesk-agent/cost-trend", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const days = Math.max(7, Math.min(90, parseInt(String(req.query.days ?? "30"), 10) || 30));
    try {
      const trend = await getDailyCostTrend({ tenantId: t, days });
      res.json({ trend, days });
    } catch (err) {
      logger.error(TAG, "cost-trend failed", { error: String(err) });
      res.status(500).json({ error: "cost_trend_failed" });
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

  // Task #3073 — Mottaker-liste for AI-helpdesk-agent budsjett-alarmer
  const addRecipientSchema = z.object({
    channel: z.enum(["email", "sms"]),
    address: z.string().min(1).max(320),
    quietHoursStart: z.string().regex(/^\d{1,2}:\d{2}$/).nullable().optional(),
    quietHoursEnd: z.string().regex(/^\d{1,2}:\d{2}$/).nullable().optional(),
  });

  const patchRecipientSchema = z.object({
    enabled: z.boolean().optional(),
    quietHoursStart: z.string().regex(/^\d{1,2}:\d{2}$/).nullable().optional(),
    quietHoursEnd: z.string().regex(/^\d{1,2}:\d{2}$/).nullable().optional(),
  });

  app.get("/api/admin/helpdesk-agent/alert-recipients", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    try {
      const recipients = await listAlertRecipients(t);
      res.json({ recipients });
    } catch (err) {
      logger.error(TAG, "alert-recipients get failed", { error: String(err) });
      res.status(500).json({ error: "recipients_get_failed" });
    }
  });

  app.post("/api/admin/helpdesk-agent/alert-recipients", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = addRecipientSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
    try {
      const userId = req.session?.userId ?? null;
      const recipient = await addAlertRecipient({
        tenantId: t,
        channel: parsed.data.channel,
        address: parsed.data.address,
        quietHoursStart: parsed.data.quietHoursStart ?? null,
        quietHoursEnd: parsed.data.quietHoursEnd ?? null,
        createdBy: userId,
      });
      await logAudit(req, "helpdesk_agent.alert_recipient.add", "helpdesk_agent_alert_recipients", recipient.id, { channel: parsed.data.channel, address: parsed.data.address });
      res.status(201).json({ recipient });
    } catch (err) {
      logger.error(TAG, "alert-recipients post failed", { error: String(err) });
      res.status(500).json({ error: "recipient_add_failed" });
    }
  });

  app.patch("/api/admin/helpdesk-agent/alert-recipients/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = patchRecipientSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
    try {
      let recipient = null;
      if (parsed.data.enabled !== undefined) {
        recipient = await toggleAlertRecipient(t, req.params.id, parsed.data.enabled);
      }
      if (parsed.data.quietHoursStart !== undefined || parsed.data.quietHoursEnd !== undefined) {
        recipient = await updateAlertRecipientQuietHours(
          t,
          req.params.id,
          parsed.data.quietHoursStart ?? null,
          parsed.data.quietHoursEnd ?? null,
        );
      }
      if (!recipient) return res.status(404).json({ error: "not_found" });
      await logAudit(req, "helpdesk_agent.alert_recipient.update", "helpdesk_agent_alert_recipients", req.params.id, parsed.data);
      res.json({ recipient });
    } catch (err) {
      logger.error(TAG, "alert-recipients patch failed", { error: String(err) });
      res.status(500).json({ error: "recipient_update_failed" });
    }
  });

  app.delete("/api/admin/helpdesk-agent/alert-recipients/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    try {
      const ok = await deleteAlertRecipient(t, req.params.id);
      if (!ok) return res.status(404).json({ error: "not_found" });
      await logAudit(req, "helpdesk_agent.alert_recipient.delete", "helpdesk_agent_alert_recipients", req.params.id, {});
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "alert-recipients delete failed", { error: String(err) });
      res.status(500).json({ error: "recipient_delete_failed" });
    }
  });
}
