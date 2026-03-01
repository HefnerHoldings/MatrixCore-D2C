import type { Express } from "express";
import { requireAdmin } from "../auth";
import {
  scoreVisitorRealtime,
  trainConversionModel,
  discoverVisitorClusters,
  getModelStatus,
  getAllClusters,
} from "../prediction-engine";

export function registerPredictionRoutes(app: Express) {
  app.post("/api/visitor/score", async (req, res) => {
    try {
      const { visitorId } = req.body;
      if (!visitorId) {
        return res.status(400).json({ error: "visitorId required" });
      }

      const result = await scoreVisitorRealtime(visitorId);
      res.json(result);
    } catch (error: any) {
      console.error("[prediction] Score error:", error);
      res.status(500).json({ error: "Failed to score visitor" });
    }
  });

  app.get("/api/admin/prediction/clusters", requireAdmin, async (_req, res) => {
    try {
      const clusters = await getAllClusters();
      res.json({ clusters });
    } catch (error: any) {
      console.error("[prediction] Clusters error:", error);
      res.status(500).json({ error: "Failed to fetch clusters" });
    }
  });

  app.get("/api/admin/prediction/model-status", requireAdmin, async (_req, res) => {
    try {
      const status = await getModelStatus();
      res.json({ status });
    } catch (error: any) {
      console.error("[prediction] Model status error:", error);
      res.status(500).json({ error: "Failed to fetch model status" });
    }
  });

  app.get("/api/admin/prediction/feature-importance", requireAdmin, async (_req, res) => {
    try {
      const status = await getModelStatus();
      if (!status || !status.featureImportance) {
        return res.json({ featureImportance: null, message: "No trained model found" });
      }
      res.json({ featureImportance: status.featureImportance });
    } catch (error: any) {
      console.error("[prediction] Feature importance error:", error);
      res.status(500).json({ error: "Failed to fetch feature importance" });
    }
  });

  app.post("/api/admin/prediction/retrain", requireAdmin, async (_req, res) => {
    try {
      const [modelResult, clusterResult] = await Promise.all([
        trainConversionModel(),
        discoverVisitorClusters(),
      ]);

      res.json({
        model: modelResult,
        clusters: clusterResult.length,
        message: `Model v${modelResult.version} trained (${(modelResult.accuracy * 100).toFixed(1)}% accuracy), ${clusterResult.length} clusters discovered`,
      });
    } catch (error: any) {
      console.error("[prediction] Retrain error:", error);
      res.status(500).json({ error: "Failed to retrain model" });
    }
  });
}
