import type { Express } from "express";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import { getAIProviderStatus } from "../ai-provider";

export function registerNotificationRoutes(app: Express) {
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
