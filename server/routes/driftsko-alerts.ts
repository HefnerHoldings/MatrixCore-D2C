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
  ALERT_KINDS,
  driftskoAlertSettingsSchema,
  getConsentDuplicateGuardStatus,
  getDriftskoAlertSettings,
  listAlertSnoozes,
  listRecentDispatches,
  listSnoozeHistory,
  processDriftskoAlerts,
  sendTestDriftskoAlert,
  snoozeAlert,
  unsnoozeAlert,
  updateDriftskoAlertSettings,
} from "../services/notifications/driftsko-alerts";

const updateSchema = driftskoAlertSettingsSchema.deepPartial();

// Task #2261 — Snooze-payload. Tidligere låst til `front_brand_fallback`,
// men `processDriftskoAlerts` respekterer nå snoozes for alle kinds, så
// vi åpner validatoren tilsvarende. Selve snooze-tabellen
// (`driftsko_alert_snoozes`) har alltid vært kind-agnostisk.
const snoozeBodySchema = z.object({
  kind: z.enum(ALERT_KINDS),
  entityKey: z.string().min(1).max(200),
  days: z.number().int().min(1).max(90),
  reason: z.string().max(500).optional().nullable(),
});

const unsnoozeBodySchema = z.object({
  kind: z.enum(ALERT_KINDS),
  entityKey: z.string().min(1).max(200),
});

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

  // Task #2259 — Snooze-API for å midlertidig undertrykke et alert
  // (kind, entityKey). Brukes i dag av front-brand-fallback-watch'en
  // når drift bevisst lar en front sende uten egen avsender.
  app.get("/api/admin/driftsko-alerts/snoozes", requireAdmin, async (req, res) => {
    const kind = typeof req.query.kind === "string" && req.query.kind.length > 0
      ? req.query.kind
      : undefined;
    // Task #2260 — `include_expired=true` returnerer historikk-rader (alle
    // tidligere snoozes med status=active|expired|cancelled) i stedet for
    // bare aktive snoozes. Brukes av drifts-konsollens Snooze-logg-tab.
    const includeExpired = String(req.query.include_expired ?? "").toLowerCase() === "true";
    try {
      const rows = await listAlertSnoozes(kind, { includeExpired });
      res.json({ rows });
    } catch (err) {
      logger.error("DriftskoAlerts", "GET snoozes feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente snoozes" });
    }
  });

  // Task #2260 — Egen historikk-endepunkt med rikere felter (action,
  // computed status). UI-en bruker dette til Snooze-logg-tab'en.
  app.get("/api/admin/driftsko-alerts/snooze-history", requireAdmin, async (req, res) => {
    const kind = typeof req.query.kind === "string" && req.query.kind.length > 0
      ? req.query.kind
      : undefined;
    const entityKey = typeof req.query.entityKey === "string" && req.query.entityKey.length > 0
      ? req.query.entityKey
      : undefined;
    const limitRaw = Number.parseInt(String(req.query.limit ?? ""), 10);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 500) : 100;
    try {
      const rows = await listSnoozeHistory({ kind, entityKey, limit });
      res.json({ rows });
    } catch (err) {
      logger.error("DriftskoAlerts", "GET snooze-history feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente snooze-historikk" });
    }
  });

  app.post("/api/admin/driftsko-alerts/snooze", requireAdmin, async (req, res) => {
    const parsed = snoozeBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
    }
    const { kind, entityKey, days, reason } = parsed.data;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    try {
      const snoozedBy = (req.session as { userId?: string | null } | undefined)?.userId ?? null;
      const row = await snoozeAlert({ kind, entityKey, expiresAt, reason: reason ?? null, snoozedBy });
      res.json({ snooze: row });
    } catch (err) {
      logger.error("DriftskoAlerts", "POST snooze feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke snooze varselet" });
    }
  });

  app.delete("/api/admin/driftsko-alerts/snooze", requireAdmin, async (req, res) => {
    const parsed = unsnoozeBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
    }
    try {
      const actor = (req.session as { userId?: string | null } | undefined)?.userId ?? null;
      await unsnoozeAlert(parsed.data.kind, parsed.data.entityKey, actor);
      res.json({ ok: true });
    } catch (err) {
      logger.error("DriftskoAlerts", "DELETE snooze feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke aktivere varselet igjen" });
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
