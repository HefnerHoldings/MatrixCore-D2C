import { type Express, type Request, type Response } from "express";
import { requireAdmin } from "../auth";

export function registerAiVisibilityRoutes(app: Express) {
  app.get("/api/admin/ai-visibility", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { getDashboardData } = await import("../ai-visibility-engine");
      const data = await getDashboardData();
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error("[AI Visibility] Dashboard data error:", err);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/admin/ai-visibility/run", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { runFullVisibilityCheck } = await import("../ai-visibility-engine");
      const result = await runFullVisibilityCheck();
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error("[AI Visibility] Run check error:", err);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/admin/ai-visibility/summary", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { generateAISummary } = await import("../ai-visibility-engine");
      const summary = await generateAISummary();
      res.json({ summary });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error("[AI Visibility] Summary error:", err);
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/admin/ai-visibility/history", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { db } = await import("../db");
      const { aiVisibilitySnapshots } = await import("@shared/schema");
      const { desc } = await import("drizzle-orm");

      const snapshots = await db.select().from(aiVisibilitySnapshots)
        .orderBy(desc(aiVisibilitySnapshots.createdAt))
        .limit(52);

      res.json(snapshots.reverse());
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/admin/ai-visibility/mentions", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { db } = await import("../db");
      const { brandMentions } = await import("@shared/schema");
      const { desc } = await import("drizzle-orm");

      const mentions = await db.select().from(brandMentions)
        .orderBy(desc(brandMentions.checkedAt))
        .limit(100);

      res.json(mentions);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/admin/ai-visibility/keywords", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { collectKeywords } = await import("../ai-visibility-engine");
      const keywords = await collectKeywords();
      res.json({ keywords, total: keywords.length });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });
}
