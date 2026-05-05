// Task #1138 — Endepunkter for «Auto-fyll AI-kø».
//
// GET   /api/admin/content/autofill/settings  — gjeldende konfig
// PATCH /api/admin/content/autofill/settings  — oppdater konfig
// GET   /api/admin/content/autofill/today     — dagens kjøringer (count + liste)
// POST  /api/admin/content/autofill/run-now   — manuell trigger (debug/QA)
import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  getAutoFillSettings,
  updateAutoFillSettings,
  getTodayAutoFillRuns,
  getRecentAutoFillIndex,
  runContentAutoFill,
} from "../services/content-autofill";
import { checkMonthlyBudget } from "../services/ai-budget";

const patchSchema = z.object({
  enabled: z.boolean().optional(),
  threshold: z.number().int().min(1).max(50).optional(),
  dailyCap: z.number().int().min(1).max(50).optional(),
  monthlyBudgetNok: z.number().int().min(0).max(1_000_000).optional(),
  sourcesEnabled: z
    .object({
      seoGap: z.boolean().optional(),
      clusterGap: z.boolean().optional(),
      seasonal: z.boolean().optional(),
    })
    .optional(),
});

export function registerContentAutoFillRoutes(app: Express): void {
  app.get("/api/admin/content/autofill/settings", requireAdmin, async (_req, res) => {
    try {
      const settings = await getAutoFillSettings();
      const budget = await checkMonthlyBudget(settings.monthlyBudgetNok);
      res.json({ ...settings, budget });
    } catch (e) {
      logger.error("ContentAutoFill", `settings GET failed: ${String(e)}`);
      res.status(500).json({ error: "Kunne ikke hente auto-fyll-innstillinger" });
    }
  });

  app.patch("/api/admin/content/autofill/settings", requireAdmin, async (req, res) => {
    try {
      const parsed = patchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
      }
      const updated = await updateAutoFillSettings(parsed.data);
      const budget = await checkMonthlyBudget(updated.monthlyBudgetNok);
      res.json({ ...updated, budget });
    } catch (e) {
      logger.error("ContentAutoFill", `settings PATCH failed: ${String(e)}`);
      res.status(500).json({ error: "Kunne ikke oppdatere auto-fyll-innstillinger" });
    }
  });

  app.get("/api/admin/content/autofill/today", requireAdmin, async (_req, res) => {
    try {
      const today = await getTodayAutoFillRuns();
      res.json(today);
    } catch (e) {
      logger.error("ContentAutoFill", `today GET failed: ${String(e)}`);
      res.status(500).json({ error: "Kunne ikke hente dagens auto-fyll" });
    }
  });

  // Liste over plan-item-IDer + article-IDer som stammer fra auto-fyll de
  // siste 30 dager. Brukes til «Auto-foreslått»-badge i Artikler/Studio.
  app.get("/api/admin/content/autofill/recent", requireAdmin, async (_req, res) => {
    try {
      const idx = await getRecentAutoFillIndex();
      res.json(idx);
    } catch (e) {
      logger.error("ContentAutoFill", `recent GET failed: ${String(e)}`);
      res.status(500).json({ error: "Kunne ikke hente auto-fyll-indeks" });
    }
  });

  app.post("/api/admin/content/autofill/run-now", requireAdmin, async (_req, res) => {
    try {
      const result = await runContentAutoFill();
      res.json(result);
    } catch (e) {
      logger.error("ContentAutoFill", `run-now failed: ${String(e)}`);
      res.status(500).json({ error: "Kunne ikke kjøre auto-fyll" });
    }
  });
}
