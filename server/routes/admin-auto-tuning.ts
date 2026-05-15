// Task #2380 — Admin-API for å lese/sette konfigurerbare terskler.
// GET  /api/admin/auto-tuning  → { fraudScoreThreshold, shippingDefaultWeightGrams }
// PUT  /api/admin/auto-tuning  → patch én eller begge feltene
import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import {
  getAutoTuningSnapshot,
  setFraudScoreThreshold,
  setDefaultParcelWeightGrams,
  FRAUD_SCORE_THRESHOLD_MIN,
  FRAUD_SCORE_THRESHOLD_MAX,
  SHIPPING_DEFAULT_WEIGHT_GRAMS_MIN,
  SHIPPING_DEFAULT_WEIGHT_GRAMS_MAX,
} from "../services/auto-tuning-config";

const PatchSchema = z.object({
  fraudScoreThreshold: z.number().int().min(FRAUD_SCORE_THRESHOLD_MIN).max(FRAUD_SCORE_THRESHOLD_MAX).optional(),
  shippingDefaultWeightGrams: z.number().int().min(SHIPPING_DEFAULT_WEIGHT_GRAMS_MIN).max(SHIPPING_DEFAULT_WEIGHT_GRAMS_MAX).optional(),
});

export function registerAutoTuningRoutes(app: Express): void {
  app.get("/api/admin/auto-tuning", requireAdmin, async (_req, res) => {
    try {
      const snapshot = await getAutoTuningSnapshot();
      res.json({
        ...snapshot,
        bounds: {
          fraudScoreThreshold: { min: FRAUD_SCORE_THRESHOLD_MIN, max: FRAUD_SCORE_THRESHOLD_MAX },
          shippingDefaultWeightGrams: { min: SHIPPING_DEFAULT_WEIGHT_GRAMS_MIN, max: SHIPPING_DEFAULT_WEIGHT_GRAMS_MAX },
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "ukjent feil" });
    }
  });

  app.put("/api/admin/auto-tuning", requireAdmin, async (req, res) => {
    const parsed = PatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "ugyldige verdier", details: parsed.error.flatten() });
    }
    const updatedBy = req.session?.userId ?? null;
    try {
      if (typeof parsed.data.fraudScoreThreshold === "number") {
        await setFraudScoreThreshold(parsed.data.fraudScoreThreshold, updatedBy ?? undefined);
      }
      if (typeof parsed.data.shippingDefaultWeightGrams === "number") {
        await setDefaultParcelWeightGrams(parsed.data.shippingDefaultWeightGrams, updatedBy ?? undefined);
      }
      const snapshot = await getAutoTuningSnapshot();
      res.json(snapshot);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "ukjent feil" });
    }
  });
}
