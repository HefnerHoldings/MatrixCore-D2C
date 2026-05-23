// Task #3118 — Proaktivt varsel når en push-provider plutselig får mange
// leveringsfeil.
//
// Task #3107 logger hver `sendPush()`-iterasjon i `push_delivery_log` og
// admin-UI viser "X feilet siste 24t" + tabell med siste 20 leveringer i
// Push-varsler-kortet. Det fanger problemet hvis admin ser etter, men en
// plutselig økning (f.eks. utløpt APNS-nøkkel → 100 % `apns_403`) bør
// pushes proaktivt til drift-konsollen / e-post slik at vakthavende slipper
// å åpne innstillingene først.
//
// Watcheren kjøres som del av `runQuickTasks` (hvert 5. min, men dedupKey +
// cooldown garanterer at samme (tenant, provider) ikke spammer mer enn én
// gang pr. 60 min — matcher task-spec "dedupes per (tenant, provider) i
// 60 min"). For hver (tenantId, provider) ser vi 30 min tilbake og varsler
// hvis attempts ≥ MIN_ATTEMPTS og enten:
//   - failed/attempts > FAILURE_RATE_THRESHOLD (default 25 %), eller
//   - failed ≥ ABSOLUTE_FAILURES_THRESHOLD (default 10)
//
// Varselet går via `dispatch()` så det havner i drift-innboksen
// (`orb_notifications`, kategori `drift`) + admin-bjella (`admin_notifications`)
// + per-bruker e-post for de som har skrudd på drift-e-post. I tillegg
// sender vi e-post til support-mottakerne i `system_settings.driftsko_alerts`
// — samme adresseliste som andre drift-varsler bruker — så vakthavende får
// pinge selv om ingen enkelt-bruker har drift-e-post på.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";

const TAG = "Scheduler/PushProviderFailureAlert";

export const WINDOW_MINUTES = 30;
export const MIN_ATTEMPTS = 4;
export const FAILURE_RATE_THRESHOLD = 0.25;
export const ABSOLUTE_FAILURES_THRESHOLD = 10;
export const COOLDOWN_HOURS = 1; // 60 min dedup pr. (tenant, provider)

export type PushProvider = "fcm" | "apns" | "web_push";

export interface PushProviderFailureRow {
  tenantId: string;
  provider: PushProvider;
  attempts: number;
  failed: number;
  topErrorCode: string | null;
  topErrorCount: number;
}

export interface PushProviderBreach extends PushProviderFailureRow {
  failureRate: number;
  reasons: Array<"failure_rate" | "absolute_failures">;
}

export function evaluatePushProviderBreaches(
  rows: PushProviderFailureRow[],
  opts: {
    minAttempts?: number;
    failureRateThreshold?: number;
    absoluteFailuresThreshold?: number;
  } = {},
): PushProviderBreach[] {
  const minAttempts = opts.minAttempts ?? MIN_ATTEMPTS;
  const rateLimit = opts.failureRateThreshold ?? FAILURE_RATE_THRESHOLD;
  const absLimit = opts.absoluteFailuresThreshold ?? ABSOLUTE_FAILURES_THRESHOLD;
  const out: PushProviderBreach[] = [];
  for (const r of rows) {
    if (r.attempts < minAttempts) continue;
    const failureRate = r.attempts > 0 ? r.failed / r.attempts : 0;
    const reasons: PushProviderBreach["reasons"] = [];
    if (failureRate > rateLimit) reasons.push("failure_rate");
    if (r.failed >= absLimit) reasons.push("absolute_failures");
    if (reasons.length === 0) continue;
    out.push({ ...r, failureRate, reasons });
  }
  return out;
}

const PROVIDER_LABEL: Record<PushProvider, string> = {
  fcm: "FCM (Android)",
  apns: "APNS (iOS)",
  web_push: "Web Push",
};

export function buildPushAlertCopy(b: PushProviderBreach): {
  title: string;
  message: string;
  severity: "warning" | "critical";
} {
  const pct = (b.failureRate * 100).toFixed(0);
  const providerLabel = PROVIDER_LABEL[b.provider] ?? b.provider;
  const severity: "warning" | "critical" =
    b.failureRate >= 0.75 || b.failed >= 25 ? "critical" : "warning";
  const reasonLabels = b.reasons.map((r) =>
    r === "failure_rate"
      ? `feil-rate ${pct}% (terskel ${(FAILURE_RATE_THRESHOLD * 100).toFixed(0)}%)`
      : `${b.failed} feil totalt (terskel ${ABSOLUTE_FAILURES_THRESHOLD})`,
  );
  const topError = b.topErrorCode
    ? ` Hyppigste feil: \`${b.topErrorCode}\` (${b.topErrorCount} av ${b.failed}).`
    : "";
  const title = `Push-provider ${providerLabel} har mange leveringsfeil`;
  const message =
    `${providerLabel}-provideren har ${b.failed} feilede leveringer av ` +
    `${b.attempts} forsøk siste ${WINDOW_MINUTES} min ` +
    `(${reasonLabels.join(", ")}).` +
    `${topError}` +
    ` Sjekk credentials (utløpt APNS-nøkkel / FCM-service-account / VAPID)` +
    ` og siste 20 leveringer i Push-varsler-kortet.`;
  return { title, message, severity };
}

interface RawRow {
  tenant_id: string;
  provider: string;
  attempts: string | number;
  failed: string | number;
  top_error_code: string | null;
  top_error_count: string | number | null;
}

const VALID_PROVIDERS: ReadonlySet<string> = new Set(["fcm", "apns", "web_push"]);

export async function loadPushProviderFailureRows(
  windowMinutes: number = WINDOW_MINUTES,
): Promise<PushProviderFailureRow[]> {
  const safeWindow = Math.max(1, Math.min(windowMinutes, 24 * 60));
  // Aggregér attempts/failed pr. (tenant, provider) i vinduet. `top_error_code`
  // hentes via en korrelerte subquery slik at vi får mode() uten å lene oss
  // på PG-spesifikke aggregat-funksjoner — én SQL-rundtur er nok for hele
  // skannet.
  const res = await db.execute(sql`
    WITH agg AS (
      SELECT
        tenant_id,
        provider,
        COUNT(*)::int AS attempts,
        COUNT(*) FILTER (WHERE status = 'failed')::int AS failed
      FROM push_delivery_log
      WHERE created_at > NOW() - (${safeWindow} || ' minutes')::interval
        AND provider IN ('fcm', 'apns', 'web_push')
      GROUP BY tenant_id, provider
    ),
    top_err AS (
      SELECT
        a.tenant_id,
        a.provider,
        (
          SELECT error_code FROM push_delivery_log p
          WHERE p.tenant_id = a.tenant_id
            AND p.provider = a.provider
            AND p.status = 'failed'
            AND p.error_code IS NOT NULL
            AND p.created_at > NOW() - (${safeWindow} || ' minutes')::interval
          GROUP BY error_code
          ORDER BY COUNT(*) DESC
          LIMIT 1
        ) AS top_error_code,
        (
          SELECT COUNT(*)::int FROM push_delivery_log p
          WHERE p.tenant_id = a.tenant_id
            AND p.provider = a.provider
            AND p.status = 'failed'
            AND p.error_code = (
              SELECT error_code FROM push_delivery_log p2
              WHERE p2.tenant_id = a.tenant_id
                AND p2.provider = a.provider
                AND p2.status = 'failed'
                AND p2.error_code IS NOT NULL
                AND p2.created_at > NOW() - (${safeWindow} || ' minutes')::interval
              GROUP BY error_code
              ORDER BY COUNT(*) DESC
              LIMIT 1
            )
            AND p.created_at > NOW() - (${safeWindow} || ' minutes')::interval
        ) AS top_error_count
      FROM agg a
    )
    SELECT
      a.tenant_id,
      a.provider,
      a.attempts,
      a.failed,
      t.top_error_code,
      t.top_error_count
    FROM agg a
    LEFT JOIN top_err t USING (tenant_id, provider)
    WHERE a.failed > 0
  `);
  const rows = (res.rows ?? []) as unknown as RawRow[];
  const out: PushProviderFailureRow[] = [];
  for (const r of rows) {
    if (!VALID_PROVIDERS.has(r.provider)) continue;
    out.push({
      tenantId: r.tenant_id,
      provider: r.provider as PushProvider,
      attempts: Number(r.attempts ?? 0),
      failed: Number(r.failed ?? 0),
      topErrorCode: r.top_error_code,
      topErrorCount: Number(r.top_error_count ?? 0),
    });
  }
  return out;
}

async function sendSupportEmail(
  b: PushProviderBreach,
  title: string,
  message: string,
): Promise<number> {
  try {
    const { getDriftskoAlertSettings } = await import(
      "../services/notifications/driftsko-alerts"
    );
    const settings = await getDriftskoAlertSettings();
    if (!settings.enabled) return 0;
    if (!settings.channels.email) return 0;
    const recipients = settings.recipients.email ?? [];
    if (recipients.length === 0) return 0;

    const { sendDriftskoAlertEmail } = await import("../email");
    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const html = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:560px;">
        <h2 style="margin:0 0 12px;color:#b00020;">${esc(title)}</h2>
        <p style="margin:0 0 12px;">${esc(message)}</p>
        <p style="margin:0 0 4px;"><strong>Tenant:</strong> ${esc(b.tenantId)}</p>
        <p style="margin:0 0 4px;"><strong>Provider:</strong> ${esc(b.provider)}</p>
        <p style="margin:0 0 4px;"><strong>Forsøk siste ${WINDOW_MINUTES} min:</strong> ${b.attempts}</p>
        <p style="margin:0 0 4px;"><strong>Feilet:</strong> ${b.failed} (${(b.failureRate * 100).toFixed(1)}%)</p>
        ${b.topErrorCode ? `<p style="margin:0 0 12px;"><strong>Hyppigste feil:</strong> <code>${esc(b.topErrorCode)}</code> (${b.topErrorCount})</p>` : ""}
        <p style="margin:0;color:#555;font-size:12px;">
          Push-varsler-kortet i admin viser siste 20 leveringer og full feil-fordeling.
        </p>
      </div>
    `.trim();
    let okCount = 0;
    for (const to of recipients) {
      const ok = await sendDriftskoAlertEmail({
        to,
        subject: `[Push-watchdog] ${title}`,
        html,
        metadata: {
          source: "push_provider_failure",
          tenantId: b.tenantId,
          provider: b.provider,
          failed: b.failed,
          attempts: b.attempts,
          failureRate: b.failureRate,
          topErrorCode: b.topErrorCode,
        },
      });
      if (ok) okCount += 1;
    }
    return okCount;
  } catch (err) {
    logger.warn(TAG, "support email send failed", {
      tenantId: b.tenantId,
      provider: b.provider,
      error: String(err),
    });
    return 0;
  }
}

async function dispatchPushAlert(b: PushProviderBreach): Promise<boolean> {
  const { title, message, severity } = buildPushAlertCopy(b);
  let ok = false;
  try {
    const { dispatch } = await import("../services/notifications/dispatch");
    const r = await dispatch({
      tenantId: b.tenantId,
      category: "drift",
      kind: "push_provider_failure",
      severity,
      title,
      body: message,
      dedupKey: `push_provider_failure:${b.tenantId}:${b.provider}`,
      cooldownHours: COOLDOWN_HOURS,
      sourceUrl: "/admin/_shell/innstillinger/push-varsler",
      metadata: {
        tenantId: b.tenantId,
        provider: b.provider,
        attempts: b.attempts,
        failed: b.failed,
        failureRate: b.failureRate,
        reasons: b.reasons,
        topErrorCode: b.topErrorCode,
        topErrorCount: b.topErrorCount,
        windowMinutes: WINDOW_MINUTES,
      },
    });
    if (r.skippedDedup) {
      // dispatch() har allerede blokkert denne — vi vil ikke sende e-post på
      // nytt heller, ellers omgår vi 60-min-vinduet.
      return false;
    }
    if (r.inboxWritten || r.adminBellWritten) ok = true;
  } catch (err) {
    logger.error(TAG, "dispatch failed", {
      tenantId: b.tenantId,
      provider: b.provider,
      error: String(err),
    });
  }
  const emailed = await sendSupportEmail(b, title, message);
  if (emailed > 0) ok = true;
  return ok;
}

export interface ProcessPushProviderFailureResult {
  scanned: number;
  breached: number;
  dispatched: number;
  skipped: number;
}

export async function processPushProviderFailureAlerts(): Promise<ProcessPushProviderFailureResult> {
  const result: ProcessPushProviderFailureResult = {
    scanned: 0,
    breached: 0,
    dispatched: 0,
    skipped: 0,
  };
  try {
    const rows = await loadPushProviderFailureRows(WINDOW_MINUTES);
    result.scanned = rows.length;
    if (rows.length === 0) return result;

    const breaches = evaluatePushProviderBreaches(rows);
    result.breached = breaches.length;
    if (breaches.length === 0) return result;

    for (const b of breaches) {
      const ok = await dispatchPushAlert(b);
      if (ok) result.dispatched += 1;
      else result.skipped += 1;
    }

    if (result.dispatched > 0) {
      logger.warn(TAG, "push provider failure alert(s) dispatched", { ...result });
    }
  } catch (err) {
    logger.error(TAG, "watcher failed", { error: String(err) });
  }
  return result;
}

export const __testing = { dispatchPushAlert };
