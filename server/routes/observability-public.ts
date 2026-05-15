// Task #2489 — Public observability-endepunkter:
//   • GET  /api/public/observability/status/:slug — status-page-data
//   • POST /api/storefront/v1/perf — Web Vitals fra storefront
//
// Status-page er cachet 60 s pr tenant. Perf er fail-open (best-effort).
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { logger } from "../logger";
import { getStatusPageDataForSlug } from "../services/observability/status-page";
import { recordPerformanceReport, isPerformanceMetric } from "../services/observability/performance";

const TAG = "ObservabilityPublic";

const perfSchema = z.object({
  metric: z.string(),
  value: z.number().finite().min(0),
  pageUrl: z.string().max(2000).optional(),
  // FrontId kan komme fra body OR fra `req.front` (resolveren).
  frontId: z.string().optional(),
});

export function registerObservabilityPublicRoutes(app: Express): void {
  app.get("/api/public/observability/status/:slug", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || "").toLowerCase();
      if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
        return res.status(400).json({ error: "Invalid slug" });
      }
      const data = await getStatusPageDataForSlug(slug);
      if (!data) return res.status(404).json({ error: "Tenant not found" });
      // Cache-Control matcher 60 s server-cache så CDN/klient kan respektere det.
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
      res.json(data);
    } catch (err) {
      logger.error(TAG, "status page failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Status page failed" });
    }
  });

  app.post("/api/storefront/v1/perf", async (req: Request, res: Response) => {
    try {
      const parsed = perfSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
      if (!isPerformanceMetric(parsed.data.metric)) {
        return res.status(400).json({ error: "Unknown metric" });
      }
      const reqAny = req as Request & { front?: { frontId?: string; tenantId?: string | null } | null };
      const frontId = parsed.data.frontId ?? reqAny.front?.frontId ?? null;
      if (!frontId) return res.status(400).json({ error: "No front context" });
      const result = await recordPerformanceReport({
        frontId,
        tenantId: reqAny.front?.tenantId ?? null,
        metric: parsed.data.metric,
        observedValue: parsed.data.value,
        pageUrl: parsed.data.pageUrl ?? null,
        userAgent: req.header("user-agent") ?? null,
      });
      res.json(result);
    } catch (err) {
      logger.warn(TAG, "perf report failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(200).json({ recorded: false });  // fail-open
    }
  });
}
