// Task #2010 — Admin-API for konfig + manuell trigger av auto-rerute-jobben.
//
// Eksponerer:
//   GET  /api/admin/warehouse-reroute/settings  — gjeldende konfig + siste-pass
//   PATCH /api/admin/warehouse-reroute/settings — oppdater konfig
//   POST /api/admin/warehouse-reroute/run       — trigger ett pass utenfor cron
//
// Konfig-endringer er begrenset til superadmin (frontId IS NULL) for å
// unngå at en partner-admin skrur av jobben for hele plattformen.

import type { Express } from "express";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { logAudit } from "../audit";
import { logger } from "../logger";
import { users } from "@shared/schema";
import {
  getWarehouseRerouteSettings,
  updateWarehouseRerouteSettings,
  warehouseRerouteSettingsInputSchema,
} from "../services/warehouse-reroute-settings";
import { processRerouteStaleWarehouseAssignments } from "../scheduler/reroute-stale-warehouse-assignments";

export function registerAdminWarehouseRerouteRoutes(app: Express): void {
  app.get("/api/admin/warehouse-reroute/settings", requireAdmin, async (_req, res) => {
    try {
      const settings = await getWarehouseRerouteSettings();
      res.json(settings);
    } catch (err) {
      logger.error("WarehouseReroute", "Hente konfig feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente konfig" });
    }
  });

  app.patch("/api/admin/warehouse-reroute/settings", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db
        .select({ frontId: users.frontId, email: users.email })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan endre konfig" });
      }
      const parsed = warehouseRerouteSettingsInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig konfig", issues: parsed.error.flatten() });
      }
      const next = await updateWarehouseRerouteSettings(parsed.data, u.email ?? userId);
      await logAudit(req, "warehouse_reroute_settings_update", "system_settings", "warehouse_reroute_settings", {
        next,
      });
      res.json(next);
    } catch (err) {
      logger.error("WarehouseReroute", "Oppdatere konfig feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke oppdatere konfig" });
    }
  });

  // Trigger ett pass manuelt. Tilgjengelig for alle admins så drift
  // raskt kan re-evaluere ordrer etter at et lager er satt inaktivt.
  // `forceEnabled: true` slik at en avskrudd jobb fortsatt kan kjøres
  // ad-hoc fra UI-en (per-front-toggle respekteres fortsatt).
  app.post("/api/admin/warehouse-reroute/run", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      await logAudit(req, "warehouse_reroute_manual_run", "system_settings", "warehouse_reroute_settings", {});
      const result = await processRerouteStaleWarehouseAssignments({
        triggerSource: "manual",
        forceEnabled: true,
      });
      res.json(result);
    } catch (err) {
      logger.error("WarehouseReroute", "Manuell kjøring feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke kjøre passet" });
    }
  });
}
