// Task #2359 — Varsel når en CDP-modell faller markant i treffsikkerhet.
//
// Vi lagrer drift-evalueringer pr. (tenant, model) i
// `cdp_model_accuracy_history` (Task #2338), men ingen ble varslet hvis
// Brier/MAPE plutselig steg eller treffraten falt. Denne jobben kjører
// rett etter den nattlige `processCdpModelTraining`-runden, sammenligner
// siste eval mot rullerende baseline (default snitt siste 30 d) pr.
// (tenant, model) og varsler Orb + admin når avviket overstiger
// terskelen.
//
// Modeller deles i to: lower-is-better (churn/next_purchase = Brier,
// clv = MAPE) og higher-is-better (best_channel/best_send_time =
// treffrate). Helperen `evaluateAccuracyRegression` er ren og dekkes av
// `cdp-accuracy-regression-alert.test.ts` for begge retninger.
//
// Cooldown via `orb_notifications`-tabellen pr. (model, tenant) for å
// unngå spam når en modell står stille i forverret tilstand.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { getSystemSetting } from "../storage/fronts";

const TAG = "Scheduler/CdpAccuracyRegression";

export const LOWER_IS_BETTER_MODELS = new Set<string>([
  "churn",
  "next_purchase",
  "clv",
]);

export interface AccuracyHistoryPoint {
  evaluatedAt: string | Date;
  metricBp: number | null;
  sampleSize: number;
}

export interface RegressionThresholds {
  /** Minste relative forverring (0..1) for å trigge alert. Default 0.25. */
  regressionPct: number;
  /** Hvor mange dager bakover skal vi snitte baseline over. Default 30. */
  baselineDays: number;
  /** Minste antall samples i siste eval før vi i det hele tatt vurderer alert. */
  minSamples: number;
  /** Cooldown-vindu i timer for å undertrykke gjentatte varsler pr. (model, tenant). */
  cooldownHours: number;
  /** Snooze-til-tidspunkt (ISO 8601). Når satt og i fremtiden er hele jobben pauset. */
  snoozeUntil: string | null;
}

export const DEFAULT_REGRESSION_THRESHOLDS: RegressionThresholds = {
  regressionPct: 0.25,
  baselineDays: 30,
  minSamples: 50,
  cooldownHours: 24,
  snoozeUntil: null,
};

export interface RegressionAlertCandidate {
  model: string;
  tenantId: string | null;
  /** Relativt avvik (0..1+) hvor positiv = forverring. */
  regressionPct: number;
  /** Snitt-metrikk fra baseline-vinduet (i basis-punkter). */
  baselineMetricBp: number;
  /** Siste evaluerings-metrikk (i basis-punkter). */
  latestMetricBp: number;
  latestEvaluatedAt: string;
  latestSampleSize: number;
  baselineSampleCount: number;
  lowerIsBetter: boolean;
}

/** Pure helper. Tar serie av (model → punkter) for én tenant og evaluerer
 *  hvilke modeller som har falt markant siden baseline. Eksportert for
 *  tester. `now` injiseres slik at testene er deterministiske. */
export function evaluateAccuracyRegression(
  history: Record<string, AccuracyHistoryPoint[]>,
  thresholds: RegressionThresholds,
  tenantId: string | null = null,
  now: Date = new Date(),
): RegressionAlertCandidate[] {
  const out: RegressionAlertCandidate[] = [];
  for (const [model, points] of Object.entries(history)) {
    const valid = points
      .filter((p): p is AccuracyHistoryPoint & { metricBp: number } => p.metricBp != null)
      .map((p) => ({ ...p, _t: +new Date(p.evaluatedAt) }))
      .sort((a, b) => a._t - b._t);
    if (valid.length < 2) continue;

    const latest = valid[valid.length - 1];
    if ((latest.sampleSize ?? 0) < thresholds.minSamples) continue;

    const baselineCutoff = latest._t - thresholds.baselineDays * 86_400_000;
    const baseline = valid.slice(0, -1).filter((p) => p._t >= baselineCutoff);
    if (baseline.length === 0) continue;

    const baselineMean =
      baseline.reduce((s, p) => s + p.metricBp, 0) / baseline.length;
    if (!Number.isFinite(baselineMean) || baselineMean === 0) continue;

    const lower = LOWER_IS_BETTER_MODELS.has(model);
    // For lower-is-better (Brier/MAPE): forverring = ny verdi STØRRE enn baseline.
    // For higher-is-better (treffrate): forverring = ny verdi MINDRE enn baseline.
    const rel = lower
      ? (latest.metricBp - baselineMean) / baselineMean
      : (baselineMean - latest.metricBp) / baselineMean;

    if (rel > thresholds.regressionPct) {
      out.push({
        model,
        tenantId,
        regressionPct: rel,
        baselineMetricBp: baselineMean,
        latestMetricBp: latest.metricBp,
        latestEvaluatedAt:
          typeof latest.evaluatedAt === "string"
            ? latest.evaluatedAt
            : latest.evaluatedAt.toISOString(),
        latestSampleSize: latest.sampleSize ?? 0,
        baselineSampleCount: baseline.length,
        lowerIsBetter: lower,
      });
    }
  }
  void now;
  return out;
}

/** Returnerer true hvis snooze-vinduet er aktivt (snoozeUntil i fremtiden). */
export function isSnoozeActive(
  thresholds: RegressionThresholds,
  now: Date = new Date(),
): boolean {
  if (!thresholds.snoozeUntil) return false;
  const ts = Date.parse(thresholds.snoozeUntil);
  if (!Number.isFinite(ts)) return false;
  return ts > +now;
}

interface CooldownRow {
  count: number;
}

async function isInCooldown(
  model: string,
  tenantId: string | null,
  hours: number,
): Promise<boolean> {
  const safeHours = Math.max(1, Math.min(hours, 24 * 30));
  try {
    const dedupKey = `${tenantId ?? "global"}:${model}`;
    const r = (await db.execute(sql`
      SELECT COUNT(*)::int AS count
      FROM orb_notifications
      WHERE type = 'cdp_model_drift'
        AND acknowledged_at IS NULL
        AND metadata->>'dedupKey' = ${dedupKey}
        AND created_at > NOW() - (${safeHours} || ' hours')::interval
    `)).rows as unknown as CooldownRow[];
    return Number(r[0]?.count ?? 0) > 0;
  } catch (err) {
    logger.warn(TAG, "cooldown check failed — assuming not in cooldown", {
      model, tenantId, error: String(err),
    });
    return false;
  }
}

function metricLabel(model: string, metricBp: number): string {
  const v = metricBp / 100;
  if (model === "churn" || model === "next_purchase") return `Brier ${v.toFixed(2)}%`;
  if (model === "clv") return `MAPE ${v.toFixed(1)}%`;
  if (model === "best_channel" || model === "best_send_time") return `Treff ${v.toFixed(1)}%`;
  return `${v.toFixed(2)}%`;
}

const MODEL_LABEL_NB: Record<string, string> = {
  churn: "Churn",
  clv: "CLV",
  next_purchase: "Neste kjøp",
  best_channel: "Beste kanal",
  best_send_time: "Beste sende-tid",
};

function buildAlertCopy(c: RegressionAlertCandidate): { title: string; message: string } {
  const label = MODEL_LABEL_NB[c.model] ?? c.model;
  const direction = c.lowerIsBetter ? "har steget" : "har falt";
  const pct = (c.regressionPct * 100).toFixed(1);
  const title = `CDP-modell «${label}» ${direction} ${pct}% mot baseline`;
  const message =
    `Siste evaluering av ${label}: ${metricLabel(c.model, c.latestMetricBp)}` +
    ` (n=${c.latestSampleSize}). Baseline siste ${c.baselineSampleCount} eval(er):` +
    ` ${metricLabel(c.model, c.baselineMetricBp)}. Vurder å rulle modellen tilbake` +
    ` til statistisk fallback (deaktiver siste ML-artefakt) inntil treningsdata` +
    ` undersøkes.`;
  return { title, message };
}

async function dispatchAlert(c: RegressionAlertCandidate): Promise<boolean> {
  const { title, message } = buildAlertCopy(c);
  const dedupKey = `${c.tenantId ?? "global"}:${c.model}`;
  let ok = false;

  try {
    const { createOrbNotification, ensureOrbTables } = await import("../orb-memory");
    await ensureOrbTables();
    await createOrbNotification("cdp_model_drift", title, message, "warning", {
      dedupKey,
      model: c.model,
      tenantId: c.tenantId,
      regressionPct: c.regressionPct,
      baselineMetricBp: c.baselineMetricBp,
      latestMetricBp: c.latestMetricBp,
      lowerIsBetter: c.lowerIsBetter,
    });
    ok = true;
  } catch (err) {
    logger.error(TAG, "orb notification failed", { model: c.model, error: String(err) });
  }

  try {
    const { createAdminNotification } = await import("../notifications");
    await createAdminNotification(
      "cdp_model_drift",
      title,
      message,
      "/admin/_shell/cdp-prediksjoner",
    );
    ok = true;
  } catch (err) {
    logger.error(TAG, "admin notification failed", { model: c.model, error: String(err) });
  }

  return ok;
}

interface FetchedHistory {
  byTenant: Map<string | null, Record<string, AccuracyHistoryPoint[]>>;
}

async function fetchAccuracyHistory(thresholds: RegressionThresholds): Promise<FetchedHistory> {
  const lookbackDays = Math.max(thresholds.baselineDays + 1, 7);
  const r = await db.execute<{
    tenant_id: string | null;
    model: string;
    metric_bp: number | null;
    sample_size: number;
    evaluated_at: Date;
  }>(sql`
    SELECT tenant_id, model, metric_bp, sample_size, evaluated_at
    FROM cdp_model_accuracy_history
    WHERE evaluated_at > now() - (${lookbackDays}::int * interval '1 day')
    ORDER BY evaluated_at ASC
    LIMIT 50000
  `);
  const rows = (r as unknown as { rows: Array<{
    tenant_id: string | null; model: string; metric_bp: number | null;
    sample_size: number; evaluated_at: Date | string;
  }> }).rows ?? [];

  const byTenant = new Map<string | null, Record<string, AccuracyHistoryPoint[]>>();
  for (const row of rows) {
    const t = row.tenant_id ?? null;
    if (!byTenant.has(t)) byTenant.set(t, {});
    const series = byTenant.get(t)!;
    if (!series[row.model]) series[row.model] = [];
    series[row.model].push({
      evaluatedAt: typeof row.evaluated_at === "string"
        ? row.evaluated_at
        : row.evaluated_at.toISOString(),
      metricBp: row.metric_bp != null ? Number(row.metric_bp) : null,
      sampleSize: Number(row.sample_size ?? 0),
    });
  }
  return { byTenant };
}

export async function loadRegressionThresholds(): Promise<RegressionThresholds> {
  try {
    const raw = await getSystemSetting<Partial<RegressionThresholds>>(
      "cdp_model_accuracy_regression",
    );
    if (!raw || typeof raw !== "object") return DEFAULT_REGRESSION_THRESHOLDS;
    return {
      regressionPct: clampPct(raw.regressionPct, DEFAULT_REGRESSION_THRESHOLDS.regressionPct),
      baselineDays: clampInt(raw.baselineDays, 1, 365, DEFAULT_REGRESSION_THRESHOLDS.baselineDays),
      minSamples: clampInt(raw.minSamples, 1, 100_000, DEFAULT_REGRESSION_THRESHOLDS.minSamples),
      cooldownHours: clampInt(raw.cooldownHours, 1, 24 * 30, DEFAULT_REGRESSION_THRESHOLDS.cooldownHours),
      snoozeUntil: typeof raw.snoozeUntil === "string" && Number.isFinite(Date.parse(raw.snoozeUntil))
        ? raw.snoozeUntil
        : null,
    };
  } catch (err) {
    logger.warn(TAG, "load thresholds failed — using defaults", { error: String(err) });
    return DEFAULT_REGRESSION_THRESHOLDS;
  }
}

function clampPct(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  if (value < 0) return 0;
  if (value > 5) return 5;
  return value;
}

function clampInt(value: unknown, lo: number, hi: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const v = Math.round(value);
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

export interface ProcessCdpAccuracyRegressionResult {
  evaluated: number;
  dispatched: number;
  skipped: number;
}

export async function processCdpModelAccuracyRegressionAlerts(): Promise<ProcessCdpAccuracyRegressionResult> {
  const result: ProcessCdpAccuracyRegressionResult = { evaluated: 0, dispatched: 0, skipped: 0 };
  try {
    const thresholds = await loadRegressionThresholds();
    const now = new Date();
    if (isSnoozeActive(thresholds, now)) {
      logger.info(TAG, "snooze active — skipping", { snoozeUntil: thresholds.snoozeUntil });
      return result;
    }
    const { byTenant } = await fetchAccuracyHistory(thresholds);
    for (const [tenantId, series] of byTenant.entries()) {
      const candidates = evaluateAccuracyRegression(series, thresholds, tenantId, now);
      result.evaluated += candidates.length;
      for (const c of candidates) {
        const cooldown = await isInCooldown(c.model, c.tenantId, thresholds.cooldownHours);
        if (cooldown) { result.skipped += 1; continue; }
        const ok = await dispatchAlert(c);
        if (ok) result.dispatched += 1;
      }
    }
    if (result.evaluated > 0) {
      logger.info(TAG, "regression evaluation done", { ...result });
    }
  } catch (err) {
    logger.error(TAG, "regression alert job failed", { error: String(err) });
  }
  return result;
}
