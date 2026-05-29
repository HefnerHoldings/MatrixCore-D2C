// Task #3043 — Varsle drift når hold-back-køen vokser unaturlig.
//
// Fraud-gate kan i verste fall fange ekte ordrer (false positives). Hvis
// terskelen er feilkalibrert vil køen vokse uten at noen merker det. Denne
// watcheren kjøres som del av runQuickTasks (hvert 5. min), men har en
// intern guard slik at selve evalueringen ikke skjer oftere enn hvert 15. min.
//
// Per-tenant sjekkes to terskler fra system_settings.holdback_queue_alert_config
// (med fornuftige defaults):
//   - absoluteThreshold: antall åpne held-back rader (default 50)
//   - percentThreshold: andel av siste times purchase-volum (default 0.20 = 20%)
//
// Hvis begge er 0/null hoppes eval over (deaktivert). En terskel på null/0
// betyr «ikke sjekk denne». Minimum éin av de to må bryte for at alert sendes.
//
// Auto-resolve: Når køen synker under terskelen igjen og det finnes en åpen
// (acknowledged_at IS NULL) orb-notifikasjon for tenanten, settes
// acknowledged_at = now() slik at drift-innboksen rydder seg selv.
//
// Varselet går via dispatch() → drift-innboks (orb_notifications) + admin-bjella
// + per-bruker e-post for brukere med drift-e-post aktivert.
// I tillegg sendes e-post til mottakerne i system_settings.driftsko_alerts
// (samme adresseliste som andre drift-watchere bruker).

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { getSystemSetting } from "../storage/fronts";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";

const TAG = "Scheduler/HoldbackQueueAlert";

// Interne konstanter
export const DEFAULT_ABSOLUTE_THRESHOLD = 50;
export const DEFAULT_PERCENT_THRESHOLD = 0.20; // 20 %
export const COOLDOWN_HOURS = 1; // dedupKey-vindu for dispatch()
export const INTERNAL_GUARD_MS = 15 * 60_000; // 15 min
const ORBS_NOTIF_TYPE = "holdback_queue_overflow";

let lastRun = 0;

export interface HoldbackQueueAlertConfig {
  absoluteThreshold: number | null;
  percentThreshold: number | null;
  enabled: boolean;
}

const DEFAULT_CONFIG: HoldbackQueueAlertConfig = {
  absoluteThreshold: DEFAULT_ABSOLUTE_THRESHOLD,
  percentThreshold: DEFAULT_PERCENT_THRESHOLD,
  enabled: true,
};

interface TenantQueueRow {
  tenantId: string;
  openCount: number;
  hourlyPurchases: number;
}

interface TenantQueueBreach {
  tenantId: string;
  openCount: number;
  hourlyPurchases: number;
  reasons: Array<"absolute" | "percent">;
}

export function evaluateHoldbackBreaches(
  rows: TenantQueueRow[],
  config: HoldbackQueueAlertConfig,
): TenantQueueBreach[] {
  if (!config.enabled) return [];
  const out: TenantQueueBreach[] = [];
  for (const r of rows) {
    const reasons: TenantQueueBreach["reasons"] = [];
    if (config.absoluteThreshold != null && config.absoluteThreshold > 0) {
      if (r.openCount >= config.absoluteThreshold) reasons.push("absolute");
    }
    if (config.percentThreshold != null && config.percentThreshold > 0) {
      if (r.hourlyPurchases > 0) {
        const pct = r.openCount / r.hourlyPurchases;
        if (pct >= config.percentThreshold) reasons.push("percent");
      }
    }
    if (reasons.length === 0) continue;
    out.push({ ...r, reasons });
  }
  return out;
}

async function loadConfig(): Promise<HoldbackQueueAlertConfig> {
  try {
    const raw = await getSystemSetting<Partial<HoldbackQueueAlertConfig>>(
      SYSTEM_SETTING_KEYS.HOLDBACK_QUEUE_ALERT_CONFIG,
    );
    if (!raw || typeof raw !== "object") return DEFAULT_CONFIG;
    return {
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : true,
      absoluteThreshold:
        typeof raw.absoluteThreshold === "number" && raw.absoluteThreshold >= 0
          ? raw.absoluteThreshold
          : DEFAULT_ABSOLUTE_THRESHOLD,
      percentThreshold:
        typeof raw.percentThreshold === "number" && raw.percentThreshold >= 0
          ? raw.percentThreshold
          : DEFAULT_PERCENT_THRESHOLD,
    };
  } catch (err) {
    logger.warn(TAG, "load config failed — using defaults", { error: String(err) });
    return DEFAULT_CONFIG;
  }
}

export async function loadTenantQueueRows(): Promise<TenantQueueRow[]> {
  try {
    const res = await db.execute<{
      tenant_id: string;
      open_count: string | number;
      hourly_purchases: string | number;
    }>(sql`
      WITH open_q AS (
        SELECT
          COALESCE(tenant_id, '__system__') AS tenant_id,
          COUNT(*)::int AS open_count
        FROM cdp_pending_conversions
        WHERE status IN ('pending', 'invoice_pending')
        GROUP BY COALESCE(tenant_id, '__system__')
      ),
      hourly_p AS (
        SELECT
          COALESCE(tenant_id::text, '__system__') AS tenant_id,
          COUNT(*)::int AS hourly_purchases
        FROM orders
        WHERE created_at > NOW() - INTERVAL '1 hour'
        GROUP BY COALESCE(tenant_id::text, '__system__')
      )
      SELECT
        q.tenant_id,
        q.open_count,
        COALESCE(p.hourly_purchases, 0) AS hourly_purchases
      FROM open_q q
      LEFT JOIN hourly_p p USING (tenant_id)
      WHERE q.open_count > 0
    `);
    return ((res.rows ?? []) as Array<{
      tenant_id: string;
      open_count: string | number;
      hourly_purchases: string | number;
    }>).map((r) => ({
      tenantId: r.tenant_id,
      openCount: Number(r.open_count ?? 0),
      hourlyPurchases: Number(r.hourly_purchases ?? 0),
    }));
  } catch (err) {
    logger.warn(TAG, "queue rows query failed", { error: String(err) });
    return [];
  }
}

function buildAlertCopy(
  b: TenantQueueBreach,
  config: HoldbackQueueAlertConfig,
): { title: string; message: string; severity: "warning" | "critical" } {
  const severity: "warning" | "critical" =
    b.openCount >= (config.absoluteThreshold ?? DEFAULT_ABSOLUTE_THRESHOLD) * 2 ? "critical" : "warning";
  const reasonParts: string[] = [];
  if (b.reasons.includes("absolute")) {
    reasonParts.push(`${b.openCount} åpne rader (terskel ${config.absoluteThreshold ?? DEFAULT_ABSOLUTE_THRESHOLD})`);
  }
  if (b.reasons.includes("percent")) {
    const pct = b.hourlyPurchases > 0
      ? ((b.openCount / b.hourlyPurchases) * 100).toFixed(1)
      : "N/A";
    const thPct = ((config.percentThreshold ?? DEFAULT_PERCENT_THRESHOLD) * 100).toFixed(0);
    reasonParts.push(`${pct}% av siste times kjøp holdes tilbake (terskel ${thPct}%)`);
  }
  const title = `Hold-back-køen er uvanlig stor — tenant ${b.tenantId}`;
  const message =
    `Hold-back-køen i cdp_pending_conversions har ${b.openCount} åpne rader for tenant ${b.tenantId}. ` +
    `Brudd: ${reasonParts.join("; ")}. ` +
    `Sjekk fraud-terskler i Svindel-senter og manuell review-kø i CDP-konverteringsgateway. ` +
    `Juster terskel i system_settings.${SYSTEM_SETTING_KEYS.HOLDBACK_QUEUE_ALERT_CONFIG}.`;
  return { title, message, severity };
}

function buildEmailHtml(b: TenantQueueBreach, title: string, message: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const reasonsHtml = b.reasons
    .map((r) => `<li>${esc(r === "absolute" ? "Absolutt-terskel brutt" : "Prosent-terskel brutt")}</li>`)
    .join("");
  return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:560px;">
      <h2 style="margin:0 0 12px;color:#b00020;">${esc(title)}</h2>
      <p style="margin:0 0 12px;">${esc(message)}</p>
      <p style="margin:0 0 4px;"><strong>Tenant:</strong> ${esc(b.tenantId)}</p>
      <p style="margin:0 0 4px;"><strong>Åpne rader i køen:</strong> ${b.openCount}</p>
      <p style="margin:0 0 4px;"><strong>Siste times kjøp (totalt):</strong> ${b.hourlyPurchases}</p>
      <ul style="margin:0 0 12px 20px;">${reasonsHtml}</ul>
      <p style="margin:0;color:#555;font-size:12px;">
        Konfigurerbar terskel i system_settings.${SYSTEM_SETTING_KEYS.HOLDBACK_QUEUE_ALERT_CONFIG}.
      </p>
    </div>
  `.trim();
}

async function sendSupportEmail(
  b: TenantQueueBreach,
  title: string,
  message: string,
): Promise<void> {
  try {
    const { getDriftskoAlertSettings } = await import(
      "../services/notifications/driftsko-alerts"
    );
    const settings = await getDriftskoAlertSettings();
    if (!settings.enabled) return;
    if (!settings.channels.email) return;
    const recipients = settings.recipients.email ?? [];
    if (recipients.length === 0) return;

    const { sendDriftskoAlertEmail } = await import("../email");
    const html = buildEmailHtml(b, title, message);
    for (const to of recipients) {
      await sendDriftskoAlertEmail({
        to,
        subject: `[Hold-back-watchdog] ${title}`,
        html,
        metadata: {
          source: "holdback_queue_overflow",
          tenantId: b.tenantId,
          openCount: b.openCount,
          hourlyPurchases: b.hourlyPurchases,
          reasons: b.reasons,
        },
      });
    }
  } catch (err) {
    logger.warn(TAG, "support email send failed", {
      tenantId: b.tenantId, error: String(err),
    });
  }
}

async function resolveOpenAlerts(tenantId: string): Promise<void> {
  try {
    await db.execute(sql`
      UPDATE orb_notifications
         SET acknowledged_at = NOW()
       WHERE type = ${ORBS_NOTIF_TYPE}
         AND acknowledged_at IS NULL
         AND metadata->>'tenantId' = ${tenantId}
    `);
  } catch (err) {
    logger.warn(TAG, "auto-resolve failed", { tenantId, error: String(err) });
  }
}

export interface HoldbackQueueAlertResult {
  scanned: number;
  breached: number;
  dispatched: number;
  resolved: number;
}

export async function processHoldbackQueueAlert(): Promise<HoldbackQueueAlertResult> {
  const result: HoldbackQueueAlertResult = { scanned: 0, breached: 0, dispatched: 0, resolved: 0 };

  const now = Date.now();
  if (now - lastRun < INTERNAL_GUARD_MS) return result;
  lastRun = now;

  try {
    const config = await loadConfig();
    if (!config.enabled) return result;

    const rows = await loadTenantQueueRows();
    result.scanned = rows.length;

    const breaches = evaluateHoldbackBreaches(rows, config);
    result.breached = breaches.length;

    // Bestem hvilke tenanter vi så på, men som IKKE er i brudd
    const breachedTenants = new Set(breaches.map((b) => b.tenantId));

    // Auto-resolve for tenanter som var i brudd men nå er under terskel
    for (const r of rows) {
      if (!breachedTenants.has(r.tenantId)) {
        await resolveOpenAlerts(r.tenantId);
        result.resolved += 1;
      }
    }

    if (breaches.length === 0) return result;

    const { dispatch } = await import("../services/notifications/dispatch");

    for (const b of breaches) {
      const { title, message, severity } = buildAlertCopy(b, config);
      try {
        const r = await dispatch({
          tenantId: b.tenantId === "__system__" ? null : b.tenantId,
          category: "drift",
          kind: ORBS_NOTIF_TYPE,
          severity,
          title,
          body: message,
          dedupKey: `${ORBS_NOTIF_TYPE}:${b.tenantId}`,
          cooldownHours: COOLDOWN_HOURS,
          sourceUrl: "/admin/_shell/cdp-konverteringsgate",
          metadata: {
            tenantId: b.tenantId,
            openCount: b.openCount,
            hourlyPurchases: b.hourlyPurchases,
            reasons: b.reasons,
            absoluteThreshold: config.absoluteThreshold,
            percentThreshold: config.percentThreshold,
          },
        });
        if (r.inboxWritten || r.adminBellWritten) {
          result.dispatched += 1;
          await sendSupportEmail(b, title, message);
        }
      } catch (err) {
        logger.error(TAG, "dispatch failed", { tenantId: b.tenantId, error: String(err) });
      }
    }

    if (result.dispatched > 0 || result.breached > 0) {
      logger.warn(TAG, "holdback queue evaluation", { ...result });
    }
  } catch (err) {
    logger.error(TAG, "job failed", { error: String(err) });
  }

  return result;
}
