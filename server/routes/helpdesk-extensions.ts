// Task #2501 — Admin-API for Helpdesk-utvidelsene: eskalerings-regler,
// chat-widget-konfig, kanal-credentials (IG/TikTok DM), rapport-
// abonnementer og rapport-eksport (JSON + CSV) + ad-hoc kjøring av
// ukerapporten. Tenant-scoped via req.tenantContext, requireAdmin.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";
import {
  helpdeskEscalationRules,
  helpdeskEscalationEvents,
  helpdeskChatWidgetConfigs,
  helpdeskChannelCredentials,
  helpdeskReportSubscriptions,
  HELPDESK_ESCALATION_TRIGGERS,
  HELPDESK_SOCIAL_PROVIDERS,
} from "@shared/schema";
import { buildHelpdeskReport, reportToCsv } from "../services/helpdesk/reports";
import { runHelpdeskEscalations, runHelpdeskEscalationsForTenant } from "../services/helpdesk/escalation-engine";
import { runHelpdeskWeeklyReport } from "../scheduler/helpdesk-weekly-report";

const TAG = "HelpdeskExtensionsAdmin";

function tenantId(req: Request): string | null {
  return req.tenantContext?.tenantId ?? null;
}
function requireTenant(req: Request, res: Response): string | null {
  const t = tenantId(req);
  if (!t) { res.status(403).json({ error: "Mangler tenant-kontekst" }); return null; }
  return t;
}

const escalationActionSchema = z.object({
  type: z.enum(["reassign", "set_priority", "notify_email"]),
  value: z.string().min(1),
});

const escalationRuleSchema = z.object({
  name: z.string().min(1).max(200),
  trigger: z.enum(HELPDESK_ESCALATION_TRIGGERS),
  config: z.record(z.unknown()).default({}),
  actions: z.array(escalationActionSchema).default([]),
  isActive: z.boolean().default(true),
  cooldownMinutes: z.number().int().min(0).max(60 * 24 * 7).default(60),
});

const widgetConfigSchema = z.object({
  frontId: z.string().min(1),
  enabled: z.boolean().default(true),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#111111"),
  position: z.enum(["bottom-right", "bottom-left"]).default("bottom-right"),
  greeting: z.string().max(500).optional().nullable(),
  offlineMessage: z.string().max(500).optional().nullable(),
  consentText: z.string().max(1000).optional().nullable(),
  showOutsideHours: z.boolean().default(true),
});

const channelCredentialSchema = z.object({
  provider: z.enum(HELPDESK_SOCIAL_PROVIDERS),
  externalAccountId: z.string().min(1),
  displayName: z.string().optional().nullable(),
  accessToken: z.string().optional().nullable(),
  refreshToken: z.string().optional().nullable(),
  tokenExpiresAt: z.string().datetime().optional().nullable(),
  webhookVerifyToken: z.string().optional().nullable(),
  config: z.record(z.unknown()).optional(),
  isActive: z.boolean().default(true),
  // Task #2805 — test-modus per credential. Når på: outbound DM-dispatch
  // logger payload uten å kalle Graph/TikTok.
  testMode: z.boolean().default(false),
});

const reportSubscriptionSchema = z.object({
  email: z.string().email(),
  enabled: z.boolean().default(true),
});

function maskCred<T extends { accessToken: string | null; refreshToken: string | null; webhookVerifyToken: string | null }>(row: T): T {
  return {
    ...row,
    accessToken: row.accessToken ? "***" : null,
    refreshToken: row.refreshToken ? "***" : null,
    webhookVerifyToken: row.webhookVerifyToken ? "***" : null,
  };
}

export function registerHelpdeskExtensionRoutes(app: Express): void {
  // ---------- Escalation rules ----------
  app.get("/api/admin/helpdesk/escalation-rules", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const rows = await db.select().from(helpdeskEscalationRules)
      .where(eq(helpdeskEscalationRules.tenantId, t))
      .orderBy(desc(helpdeskEscalationRules.createdAt));
    res.json({ rules: rows });
  });

  app.post("/api/admin/helpdesk/escalation-rules", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = escalationRuleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const [row] = await db.insert(helpdeskEscalationRules).values({
      tenantId: t,
      name: parsed.data.name,
      trigger: parsed.data.trigger,
      config: parsed.data.config,
      actions: parsed.data.actions,
      isActive: parsed.data.isActive,
      cooldownMinutes: parsed.data.cooldownMinutes,
      createdBy: (req as Request & { user?: { id?: string } }).user?.id ?? null,
    }).returning();
    await logAudit(req, "helpdesk_escalation_rule_created", "helpdesk_escalation_rule", row.id, parsed.data);
    res.status(201).json({ rule: row });
  });

  app.patch("/api/admin/helpdesk/escalation-rules/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = escalationRuleSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const [row] = await db.update(helpdeskEscalationRules)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(helpdeskEscalationRules.tenantId, t), eq(helpdeskEscalationRules.id, req.params.id)))
      .returning();
    if (!row) return res.status(404).json({ error: "not_found" });
    await logAudit(req, "helpdesk_escalation_rule_updated", "helpdesk_escalation_rule", row.id, parsed.data);
    res.json({ rule: row });
  });

  app.delete("/api/admin/helpdesk/escalation-rules/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    await db.delete(helpdeskEscalationRules)
      .where(and(eq(helpdeskEscalationRules.tenantId, t), eq(helpdeskEscalationRules.id, req.params.id)));
    await logAudit(req, "helpdesk_escalation_rule_deleted", "helpdesk_escalation_rule", req.params.id);
    res.json({ ok: true });
  });

  app.get("/api/admin/helpdesk/escalation-rules/:id/events", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const rows = await db.select().from(helpdeskEscalationEvents)
      .where(and(eq(helpdeskEscalationEvents.tenantId, t), eq(helpdeskEscalationEvents.ruleId, req.params.id)))
      .orderBy(desc(helpdeskEscalationEvents.createdAt))
      .limit(100);
    res.json({ events: rows });
  });

  app.post("/api/admin/helpdesk/escalation-rules/run", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const result = await runHelpdeskEscalationsForTenant(t, new Date());
    await logAudit(req, "helpdesk_escalation_run_manual", "helpdesk_escalation_rule", null, result as unknown as Record<string, unknown>);
    res.json({ result });
  });

  // ---------- Chat-widget config ----------
  app.get("/api/admin/helpdesk/widget-configs", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const rows = await db.select().from(helpdeskChatWidgetConfigs)
      .where(eq(helpdeskChatWidgetConfigs.tenantId, t))
      .orderBy(desc(helpdeskChatWidgetConfigs.createdAt));
    res.json({ configs: rows });
  });

  app.put("/api/admin/helpdesk/widget-configs", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = widgetConfigSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const existing = await db.select().from(helpdeskChatWidgetConfigs)
      .where(and(eq(helpdeskChatWidgetConfigs.tenantId, t), eq(helpdeskChatWidgetConfigs.frontId, parsed.data.frontId)))
      .limit(1);
    let row;
    if (existing[0]) {
      [row] = await db.update(helpdeskChatWidgetConfigs)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(helpdeskChatWidgetConfigs.id, existing[0].id))
        .returning();
    } else {
      [row] = await db.insert(helpdeskChatWidgetConfigs)
        .values({ ...parsed.data, tenantId: t })
        .returning();
    }
    await logAudit(req, "helpdesk_widget_config_upsert", "helpdesk_chat_widget_config", row.id, parsed.data);
    res.json({ config: row });
  });

  // ---------- Channel credentials (IG/TikTok DM) ----------
  app.get("/api/admin/helpdesk/channel-credentials", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const rows = await db.select().from(helpdeskChannelCredentials)
      .where(eq(helpdeskChannelCredentials.tenantId, t))
      .orderBy(desc(helpdeskChannelCredentials.createdAt));
    res.json({ credentials: rows.map(maskCred) });
  });

  app.post("/api/admin/helpdesk/channel-credentials", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = channelCredentialSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const tokenExpiresAt = parsed.data.tokenExpiresAt ? new Date(parsed.data.tokenExpiresAt) : null;
    const [row] = await db.insert(helpdeskChannelCredentials).values({
      tenantId: t,
      provider: parsed.data.provider,
      externalAccountId: parsed.data.externalAccountId,
      displayName: parsed.data.displayName ?? null,
      accessToken: parsed.data.accessToken ?? null,
      refreshToken: parsed.data.refreshToken ?? null,
      tokenExpiresAt,
      webhookVerifyToken: parsed.data.webhookVerifyToken ?? null,
      config: parsed.data.config ?? {},
      isActive: parsed.data.isActive,
      testMode: parsed.data.testMode,
    }).onConflictDoUpdate({
      target: [helpdeskChannelCredentials.tenantId, helpdeskChannelCredentials.provider, helpdeskChannelCredentials.externalAccountId],
      set: {
        displayName: parsed.data.displayName ?? null,
        accessToken: parsed.data.accessToken ?? null,
        refreshToken: parsed.data.refreshToken ?? null,
        tokenExpiresAt,
        webhookVerifyToken: parsed.data.webhookVerifyToken ?? null,
        config: parsed.data.config ?? {},
        isActive: parsed.data.isActive,
        testMode: parsed.data.testMode,
        updatedAt: new Date(),
      },
    }).returning();
    await logAudit(req, "helpdesk_channel_credential_upsert", "helpdesk_channel_credential", row.id, {
      provider: parsed.data.provider, externalAccountId: parsed.data.externalAccountId,
    });
    res.status(201).json({ credential: maskCred(row) });
  });

  app.delete("/api/admin/helpdesk/channel-credentials/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    await db.delete(helpdeskChannelCredentials)
      .where(and(eq(helpdeskChannelCredentials.tenantId, t), eq(helpdeskChannelCredentials.id, req.params.id)));
    await logAudit(req, "helpdesk_channel_credential_deleted", "helpdesk_channel_credential", req.params.id);
    res.json({ ok: true });
  });

  // ---------- Report subscriptions ----------
  app.get("/api/admin/helpdesk/report-subscriptions", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const rows = await db.select().from(helpdeskReportSubscriptions)
      .where(eq(helpdeskReportSubscriptions.tenantId, t))
      .orderBy(desc(helpdeskReportSubscriptions.createdAt));
    res.json({ subscriptions: rows });
  });

  app.post("/api/admin/helpdesk/report-subscriptions", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = reportSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const [row] = await db.insert(helpdeskReportSubscriptions).values({
      tenantId: t, email: parsed.data.email, enabled: parsed.data.enabled,
    }).onConflictDoUpdate({
      target: [helpdeskReportSubscriptions.tenantId, helpdeskReportSubscriptions.email],
      set: { enabled: parsed.data.enabled },
    }).returning();
    await logAudit(req, "helpdesk_report_subscription_upsert", "helpdesk_report_subscription", row.id, parsed.data);
    res.status(201).json({ subscription: row });
  });

  app.delete("/api/admin/helpdesk/report-subscriptions/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    await db.delete(helpdeskReportSubscriptions)
      .where(and(eq(helpdeskReportSubscriptions.tenantId, t), eq(helpdeskReportSubscriptions.id, req.params.id)));
    await logAudit(req, "helpdesk_report_subscription_deleted", "helpdesk_report_subscription", req.params.id);
    res.json({ ok: true });
  });

  // ---------- Reports ----------
  app.get("/api/admin/helpdesk/reports/summary", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const days = Math.max(1, Math.min(365, Number(req.query.days ?? 30) || 30));
    try {
      const report = await buildHelpdeskReport(t, days);
      res.json({ report });
    } catch (err) {
      logger.warn(TAG, "report-bygging feilet", { error: String(err) });
      res.status(500).json({ error: "report_failed" });
    }
  });

  app.get("/api/admin/helpdesk/reports/summary.csv", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const days = Math.max(1, Math.min(365, Number(req.query.days ?? 30) || 30));
    try {
      const report = await buildHelpdeskReport(t, days);
      const csv = reportToCsv(report);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="kundeservice-rapport-${days}d.csv"`);
      res.send("\uFEFF" + csv);
    } catch (err) {
      logger.warn(TAG, "csv-eksport feilet", { error: String(err) });
      res.status(500).json({ error: "report_failed" });
    }
  });

  app.post("/api/admin/helpdesk/reports/send-now", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const result = await runHelpdeskWeeklyReport({ trigger: "manual", tenantId: t });
    await logAudit(req, "helpdesk_report_send_manual", "helpdesk_report", null, result as unknown as Record<string, unknown>);
    res.json({ result });
  });
}
