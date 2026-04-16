import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";

export function registerCommunicationLogRoutes(app: Express) {
  app.get("/api/admin/communication-log", requireAdmin, asyncHandler(async (req, res) => {
    const { channel, type, status, dateFrom, dateTo, search, limit, offset } = req.query;
    const options = {
      channel: channel as string | undefined,
      type: type as string | undefined,
      status: status as string | undefined,
      dateFrom: dateFrom ? new Date(dateFrom as string) : undefined,
      dateTo: dateTo ? new Date(new Date(dateTo as string).getTime() + 24 * 60 * 60 * 1000 - 1) : undefined,
      search: search as string | undefined,
      limit: limit ? parseInt(limit as string, 10) : 50,
      offset: offset ? parseInt(offset as string, 10) : 0,
    };

    const [logs, total] = await Promise.all([
      storage.getCommunicationLogs(options),
      storage.getCommunicationLogCount(options),
    ]);

    res.json({ logs, total, limit: options.limit, offset: options.offset });
  }));

  app.get("/api/admin/communication-log/stats", requireAdmin, asyncHandler(async (_req, res) => {
    const stats = await storage.getCommunicationLogStats();
    res.json(stats);
  }));

  app.get("/api/admin/communication-log/:id", requireAdmin, asyncHandler(async (req, res) => {
    const log = await storage.getCommunicationLogById(req.params.id);
    if (!log) {
      return res.status(404).json({ error: "Log not found" });
    }
    res.json(log);
  }));
}
