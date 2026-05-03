import type { Express, Request } from "express";
import { requireAdmin, requireSection, requireEditPermission, currentSessionFrontId } from "../auth";
import { requireAdminFeature } from "../middleware/admin-feature";
import { logger } from "../logger";
import {
  listPredictions,
  sendPredictionNow,
  skipPrediction,
} from "../services/replenishment-service";

const TAG = "AdminReplenishment";

function frontScopeOf(req: Request): string | null {
  const u = req.user as { isSuperAdmin?: boolean; role?: string } | undefined;
  if (u?.isSuperAdmin || u?.role === "superadmin") return null;
  return currentSessionFrontId(req);
}

const VALID_WINDOWS = new Set(["0-7", "8-14", "15-30", "later", "all"]);
const VALID_STATUSES = new Set(["pending", "sent", "skipped", "used", "expired"]);

export function registerAdminReplenishmentRoutes(app: Express) {
  app.get(
    "/api/admin/replenishment/predictions",
    requireAdmin,
    requireSection("salg"),
    requireAdminFeature("page:tomt-snart"),
    async (req, res) => {
      try {
        const frontId = frontScopeOf(req);
        const search = typeof req.query.search === "string" ? req.query.search : undefined;
        const windowRaw = typeof req.query.window === "string" ? req.query.window : undefined;
        const window = windowRaw && VALID_WINDOWS.has(windowRaw)
          ? (windowRaw as "0-7" | "8-14" | "15-30" | "later" | "all")
          : undefined;
        const statusRaw = typeof req.query.status === "string" ? req.query.status : undefined;
        const statuses = statusRaw && VALID_STATUSES.has(statusRaw) ? [statusRaw] : undefined;
        const result = await listPredictions({ frontId, search, window, statuses });
        res.json(result);
      } catch (err) {
        logger.error(TAG, "Kunne ikke hente prediksjoner", { error: String(err) });
        res.status(500).json({ error: "Kunne ikke hente prediksjoner" });
      }
    },
  );

  app.post(
    "/api/admin/replenishment/predictions/:id/send-now",
    requireAdmin,
    requireSection("salg"),
    requireEditPermission,
    requireAdminFeature("page:tomt-snart"),
    async (req, res) => {
      try {
        const frontId = frontScopeOf(req);
        const r = await sendPredictionNow(req.params.id, frontId);
        if (!r.ok) {
          if (r.error === "not_found") return res.status(404).json({ error: "not_found" });
          if (r.error === "front_mismatch") return res.status(403).json({ error: "front_mismatch" });
          return res.status(409).json({ error: r.error });
        }
        res.json({ ok: true, channels: r.channels });
      } catch (err) {
        logger.error(TAG, "send-now feilet", { error: String(err) });
        res.status(500).json({ error: "send_failed" });
      }
    },
  );

  app.post(
    "/api/admin/replenishment/predictions/:id/skip",
    requireAdmin,
    requireSection("salg"),
    requireEditPermission,
    requireAdminFeature("page:tomt-snart"),
    async (req, res) => {
      try {
        const frontId = frontScopeOf(req);
        const r = await skipPrediction(req.params.id, frontId);
        if (!r.ok) {
          if (r.error === "not_found") return res.status(404).json({ error: "not_found" });
          if (r.error === "front_mismatch") return res.status(403).json({ error: "front_mismatch" });
        }
        res.json({ ok: true });
      } catch (err) {
        logger.error(TAG, "skip feilet", { error: String(err) });
        res.status(500).json({ error: "skip_failed" });
      }
    },
  );
}
