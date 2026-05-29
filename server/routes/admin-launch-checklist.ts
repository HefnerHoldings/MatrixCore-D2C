// Task #3097 — REST-endepunkt for lansering-sjekklisten.
// Task #3103 — Kjører probes (cached ~60 s) og returnerer probe-resultater per rad.
import type { Express } from "express";
import { requireAdmin } from "../auth";
import { buildLaunchChecklist } from "../services/launch-checklist";
import { logger } from "../logger";

export function registerLaunchChecklistRoutes(app: Express): void {
  app.get("/api/admin/launch-checklist", requireAdmin, async (_req, res) => {
    try {
      const summary = await buildLaunchChecklist(true);
      res.json(summary);
    } catch (err) {
      logger.error("LaunchChecklist", "Bygging feilet", {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: "Kunne ikke bygge sjekklisten" });
    }
  });
}
