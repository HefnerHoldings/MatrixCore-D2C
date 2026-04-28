import type { Express } from "express";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import { getAIProviderStatus } from "../ai-provider";
import { db } from "../db";
import { adminNotifications, auditLogs, autopilotConfig, contentSchedules } from "@shared/schema";
import { and, count, desc, eq, gte } from "drizzle-orm";

export function registerNotificationRoutes(app: Express) {

  // System hub stats — unread notifications, audit activity, autopilot status
  app.get("/api/admin/system/stats", requireAdmin, async (_req, res) => {
    try {
      const since24h = new Date();
      since24h.setHours(since24h.getHours() - 24);

      const [unreadRow] = await db.select({ value: count() })
        .from(adminNotifications)
        .where(eq(adminNotifications.isRead, false));

      const [auditRow] = await db.select({ value: count() })
        .from(auditLogs)
        .where(gte(auditLogs.createdAt, since24h));

      const [autopilot] = await db.select({
        enabled: autopilotConfig.enabled,
        lastRunAt: autopilotConfig.lastRunAt,
        nextRunAt: autopilotConfig.nextRunAt,
      }).from(autopilotConfig).limit(1);

      // Active automations = active content cron schedules + (1 if autopilot enabled).
      const [activeSchedulesRow] = await db.select({ value: count() })
        .from(contentSchedules)
        .where(eq(contentSchedules.isActive, true));
      const automationsActive = Number(activeSchedulesRow?.value ?? 0) + (autopilot?.enabled ? 1 : 0);

      const [latestAudit] = await db.select({
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        adminUser: auditLogs.adminUser,
        createdAt: auditLogs.createdAt,
      }).from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(1);

      res.json({
        unreadNotifications: Number(unreadRow?.value ?? 0),
        auditEvents24h: Number(auditRow?.value ?? 0),
        automationsActive,
        autopilot: {
          enabled: autopilot?.enabled ?? false,
          lastRunAt: autopilot?.lastRunAt?.toISOString() ?? null,
          nextRunAt: autopilot?.nextRunAt?.toISOString() ?? null,
        },
        latestAudit: latestAudit
          ? {
              action: latestAudit.action,
              entityType: latestAudit.entityType,
              adminUser: latestAudit.adminUser,
              createdAt: latestAudit.createdAt?.toISOString() ?? null,
            }
          : null,
      });
    } catch (error) {
      console.error("System stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente systemstatistikk" });
    }
  });

  app.get("/api/admin/ai-provider-status", requireAdmin, async (_req, res) => {
    try {
      const status = getAIProviderStatus();
      res.json(status);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente AI-status" });
    }
  });

  app.get("/api/admin/notifications", requireAdmin, async (_req, res) => {
    try {
      const notifications = await storage.getAdminNotifications(50);
      res.json(notifications);
    } catch (error) {
      console.error("Get notifications error:", error);
      res.status(500).json({ error: "Kunne ikke hente varsler" });
    }
  });

  app.get("/api/admin/notifications/unread-count", requireAdmin, async (_req, res) => {
    try {
      const count = await storage.getAdminNotificationUnreadCount();
      res.json({ count });
    } catch (error) {
      console.error("Unread count error:", error);
      res.json({ count: 0 });
    }
  });

  app.post("/api/admin/notifications/:id/read", requireAdmin, async (req, res) => {
    try {
      const updated = await storage.markAdminNotificationRead(req.params.id);
      if (!updated) return res.status(404).json({ error: "Varsel ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Mark read error:", error);
      res.status(500).json({ error: "Kunne ikke markere som lest" });
    }
  });

  app.post("/api/admin/notifications/read-all", requireAdmin, async (_req, res) => {
    try {
      await storage.markAllAdminNotificationsRead();
      res.json({ success: true });
    } catch (error) {
      console.error("Mark all read error:", error);
      res.status(500).json({ error: "Kunne ikke markere alle som lest" });
    }
  });
}
