import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { z } from "zod";
import {
  getAutopilotConfig, updateAutopilotConfig,
  getAutopilotRuns, getAutopilotRunById,
  getReviewItems, updateReviewItem, bulkUpdateReviewItems,
  runAutopilotProduction, getAutopilotDashboardData,
  getPartnerAutopilotData,
} from "../engines/autopilot-engine";
import { getSegmentInsightsForBrief } from "../engines/targeting-engine";

const VALID_REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;

const configUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  scheduleDayOfWeek: z.number().int().min(0).max(6).optional(),
  scheduleHour: z.number().int().min(0).max(23).optional(),
  textsPerRun: z.number().int().min(0).max(50).optional(),
  imagesPerRun: z.number().int().min(0).max(50).optional(),
  videosPerRun: z.number().int().min(0).max(20).optional(),
  landingPagesPerRun: z.number().int().min(0).max(10).optional(),
  qualityGateThreshold: z.number().int().min(0).max(100).optional(),
  targetProductSlugs: z.array(z.string()).optional(),
  notifyOnComplete: z.boolean().optional(),
}).strict();

const reviewUpdateSchema = z.object({
  reviewStatus: z.enum(VALID_REVIEW_STATUSES),
  reviewFeedback: z.string().optional(),
  reviewedBy: z.string().optional(),
});

const bulkReviewSchema = z.object({
  ids: z.array(z.string()).min(1),
  reviewStatus: z.enum(VALID_REVIEW_STATUSES),
  reviewedBy: z.string().optional(),
});

export function registerAutopilotRoutes(app: Express) {
  app.get("/api/autopilot/config", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const config = await getAutopilotConfig();
      res.json(config);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put("/api/autopilot/config", requireAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = configUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig konfigurasjon", details: parsed.error.flatten() });
      }
      const updated = await updateAutopilotConfig(parsed.data);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/autopilot/dashboard", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const data = await getAutopilotDashboardData();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/autopilot/runs", requireAdmin, async (req: Request, res: Response) => {
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 20, 1), 100);
      const runs = await getAutopilotRuns(limit);
      res.json(runs);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/autopilot/runs/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const run = await getAutopilotRunById(req.params.id);
      if (!run) return res.status(404).json({ error: "Kjøring ikke funnet" });
      res.json(run);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/autopilot/trigger", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const run = await runAutopilotProduction("manual");
      res.json(run);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/autopilot/review", requireAdmin, async (req: Request, res: Response) => {
    try {
      const runId = req.query.runId as string | undefined;
      const status = req.query.status as string | undefined;
      if (status && !VALID_REVIEW_STATUSES.includes(status as any)) {
        return res.status(400).json({ error: "Ugyldig statusfilter" });
      }
      const items = await getReviewItems(runId, status);
      res.json(items);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put("/api/autopilot/review/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = reviewUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig review-data", details: parsed.error.flatten() });
      }
      const updated = await updateReviewItem(req.params.id, parsed.data);
      if (!updated) return res.status(404).json({ error: "Item ikke funnet" });
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/autopilot/review/bulk", requireAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = bulkReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig bulk-data", details: parsed.error.flatten() });
      }
      const count = await bulkUpdateReviewItems(parsed.data.ids, {
        reviewStatus: parsed.data.reviewStatus,
        reviewedBy: parsed.data.reviewedBy,
      });
      res.json({ updated: count });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/autopilot/segment-insights", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const insights = await getSegmentInsightsForBrief();
      res.json(insights);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/partner/autopilot", async (req: Request, res: Response) => {
    try {
      const session = (req as any).session;
      const partnerId = session?.partnerId;
      if (!partnerId) {
        return res.status(401).json({ error: "Ikke autentisert" });
      }
      const data = await getPartnerAutopilotData(partnerId);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });
}
