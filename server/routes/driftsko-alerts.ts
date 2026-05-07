// Task #437 — admin-API for driftskø-varsler.
//
//   GET    /api/admin/driftsko-alerts/settings   — gjeldende konfig
//   PUT    /api/admin/driftsko-alerts/settings   — oppdater konfig
//   GET    /api/admin/driftsko-alerts/dispatches — siste utsendelser (historikk)
//   POST   /api/admin/driftsko-alerts/test       — send test-varsel til mottakerne
//   POST   /api/admin/driftsko-alerts/run        — kjør skann nå (force)

import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  driftskoAlertSettingsSchema,
  getConsentDuplicateGuardStatus,
  getDriftskoAlertSettings,
  listRecentDispatches,
  processDriftskoAlerts,
  sendTestDriftskoAlert,
  updateDriftskoAlertSettings,
} from "../services/notifications/driftsko-alerts";

const updateSchema = driftskoAlertSettingsSchema.deepPartial();

export function registerDriftskoAlertRoutes(app: Express): void {
  app.get("/api/admin/driftsko-alerts/settings", requireAdmin, async (_req, res) => {
    try {
      const settings = await getDriftskoAlertSettings();
      res.json({ settings });
    } catch (err) {
      logger.error("DriftskoAlerts", "GET settings feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente innstillinger" });
    }
  });

  app.put("/api/admin/driftsko-alerts/settings", requireAdmin, async (req, res) => {
    const parsed = updateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: "Ugyldig payload",
        details: parsed.error.flatten(),
      });
    }
    try {
      const next = await updateDriftskoAlertSettings(parsed.data);
      res.json({ settings: next });
    } catch (err) {
      logger.error("DriftskoAlerts", "PUT settings feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke lagre innstillinger" });
    }
  });

  app.get("/api/admin/driftsko-alerts/dispatches", requireAdmin, async (req, res) => {
    const limitRaw = Number.parseInt(String(req.query.limit ?? ""), 10);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 50;
    try {
      const rows = await listRecentDispatches(limit);
      res.json({ rows });
    } catch (err) {
      logger.error("DriftskoAlerts", "GET dispatches feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente historikk" });
    }
  });

  app.post("/api/admin/driftsko-alerts/test", requireAdmin, async (_req, res) => {
    try {
      const result = await sendTestDriftskoAlert();
      res.json({
        ok: result.status !== "failed",
        status: result.status,
        channels: result.channels,
        errors: result.errors,
      });
    } catch (err) {
      logger.error("DriftskoAlerts", "POST test feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke sende test-varsel" });
    }
  });

  // Task #890 — Status-summary for consent-duplikat-vakten (Task #593).
  // Brukes av Driftsko-konsollen for å vise siste-kjørt-tidspunkt og
  // current-count som en liten widget, slik at operatøren slipper å lete
  // i loggene for å bekrefte at vakten lever.
  app.get("/api/admin/driftsko-alerts/consent-duplicate-status", requireAdmin, async (_req, res) => {
    try {
      const status = await getConsentDuplicateGuardStatus();
      res.json({ status });
    } catch (err) {
      logger.error("DriftskoAlerts", "GET consent-duplicate-status feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente vakt-status" });
    }
  });

  app.post("/api/admin/driftsko-alerts/run", requireAdmin, async (_req, res) => {
    try {
      const result = await processDriftskoAlerts({ force: true });
      res.json(result);
    } catch (err) {
      logger.error("DriftskoAlerts", "POST run feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke kjøre skann" });
    }
  });
}
