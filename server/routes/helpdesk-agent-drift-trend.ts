// Task #3067 — Drift-trend-API for helpdesk-agent-evalueringssuiten.
//
// Eval-runneren (`helpdesk-agent-evals/eval-runner.test.ts`) skriver hver
// kjøring til `helpdesk-agent-evals/reports/history/<timestamp>.json`.
// Task #3079 — retention-policyen komprimerer råfiler eldre enn 90 dager
// til månedlige oppsummeringsfiler (`YYYY-MM.summary.json`). Dette API-et
// leser begge format transparent og returnerer en kompakt tidsserie så
// admin-Hub-en kan plotte intent-presisjon, deflection-rate og
// hallusinasjons-rate over tid. I tillegg beregnes en uke-over-uke-
// sammenligning av intent-presisjon — faller den mer enn 5 prosent-
// poeng utløses et varsel.
import type { Express, Request, Response } from "express";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { requireAdmin } from "../auth";
import { logger } from "../logger";

const TAG = "HelpdeskAgentDriftTrend";
const HISTORY_DIR = join(process.cwd(), "helpdesk-agent-evals", "reports", "history");
const FALLBACK_REPORT = join(process.cwd(), "helpdesk-agent-evals", "drift-report.json");

const WOW_ALERT_THRESHOLD_PP = 0.05; // 5 prosent-poeng

interface HistoryPoint {
  generated_at: string;
  total_cases: number;
  intent_precision: number;
  deflection_rate_actual: number;
  deflection_rate_expected: number;
  hallucination_rate: number;
  failed_cases: number;
  summary?: boolean;
  period?: string;
  points_count?: number;
}

interface DriftRaw {
  generated_at?: string;
  total_cases?: number;
  intent_precision?: number;
  deflection_rate_actual?: number;
  deflection_rate_expected?: number;
  hallucination_rate?: number;
  failed_cases?: unknown[] | number;
  summary?: boolean;
  period?: string;
  points_count?: number;
}

function readPoint(filePath: string): HistoryPoint | null {
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf-8")) as DriftRaw;
    if (typeof raw.generated_at !== "string") return null;
    return {
      generated_at: raw.generated_at,
      total_cases: Number(raw.total_cases ?? 0),
      intent_precision: Number(raw.intent_precision ?? 0),
      deflection_rate_actual: Number(raw.deflection_rate_actual ?? 0),
      deflection_rate_expected: Number(raw.deflection_rate_expected ?? 0),
      hallucination_rate: Number(raw.hallucination_rate ?? 0),
      failed_cases: Array.isArray(raw.failed_cases)
        ? raw.failed_cases.length
        : Number(raw.failed_cases ?? 0),
      ...(raw.summary !== undefined && { summary: raw.summary }),
      ...(raw.period !== undefined && { period: raw.period }),
      ...(raw.points_count !== undefined && { points_count: raw.points_count }),
    };
  } catch (err) {
    logger.warn(TAG, `kunne ikke lese ${filePath}: ${String(err)}`);
    return null;
  }
}

function loadHistory(): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  if (existsSync(HISTORY_DIR)) {
    // Les både råfiler (.json) og måneds-oppsummeringer (.summary.json).
    // Sortering er leksikografisk = kronologisk (ISO-prefix for råfiler,
    // YYYY-MM-prefix for oppsummeringer). Vi dedupliserer på generated_at
    // slik at en oppsummering ikke vises i tillegg til enkelt-råfilene den
    // allerede dekker (de er slettet av retention, men sikrer mot race).
    const allFiles = readdirSync(HISTORY_DIR)
      .filter((f) => f.endsWith(".json"))
      .sort();
    const seen = new Set<string>();
    for (const f of allFiles) {
      const p = readPoint(join(HISTORY_DIR, f));
      if (!p) continue;
      if (seen.has(p.generated_at)) continue;
      seen.add(p.generated_at);
      points.push(p);
    }
  }
  // Fallback: hvis ingen historikk er skrevet ennå, vis i det minste
  // siste-kjøringen som finnes på `drift-report.json` så panelet ikke
  // er helt tomt før første eval-run etter migrasjonen.
  if (points.length === 0 && existsSync(FALLBACK_REPORT)) {
    const p = readPoint(FALLBACK_REPORT);
    if (p) points.push(p);
  }
  points.sort((a, b) => a.generated_at.localeCompare(b.generated_at));
  return points;
}

/**
 * Sammenlign siste 7 dager mot de 7 dagene før det. Hvis intent-presisjons-
 * snittet faller med mer enn 5 pp utløses et varsel.
 */
export function computeWoWAlert(points: HistoryPoint[]): {
  triggered: boolean;
  threshold: number;
  currentWeekAvg: number | null;
  previousWeekAvg: number | null;
  deltaPp: number | null;
  message: string | null;
} {
  if (points.length === 0) {
    return {
      triggered: false,
      threshold: WOW_ALERT_THRESHOLD_PP,
      currentWeekAvg: null,
      previousWeekAvg: null,
      deltaPp: null,
      message: null,
    };
  }
  const last = points[points.length - 1];
  const nowMs = Date.parse(last.generated_at);
  const dayMs = 24 * 60 * 60 * 1000;
  const currWeek: number[] = [];
  const prevWeek: number[] = [];
  for (const p of points) {
    const t = Date.parse(p.generated_at);
    if (Number.isNaN(t)) continue;
    const ageDays = (nowMs - t) / dayMs;
    if (ageDays >= 0 && ageDays < 7) currWeek.push(p.intent_precision);
    else if (ageDays >= 7 && ageDays < 14) prevWeek.push(p.intent_precision);
  }
  if (currWeek.length === 0 || prevWeek.length === 0) {
    return {
      triggered: false,
      threshold: WOW_ALERT_THRESHOLD_PP,
      currentWeekAvg: currWeek.length ? avg(currWeek) : null,
      previousWeekAvg: prevWeek.length ? avg(prevWeek) : null,
      deltaPp: null,
      message: null,
    };
  }
  const c = avg(currWeek);
  const p = avg(prevWeek);
  const delta = c - p;
  const triggered = delta < -WOW_ALERT_THRESHOLD_PP;
  return {
    triggered,
    threshold: WOW_ALERT_THRESHOLD_PP,
    currentWeekAvg: c,
    previousWeekAvg: p,
    deltaPp: delta,
    message: triggered
      ? `Intent-presisjon falt ${(delta * 100).toFixed(1)} pp uke-over-uke (fra ${(p * 100).toFixed(1)}% til ${(c * 100).toFixed(1)}%)`
      : null,
  };
}

function avg(xs: number[]): number {
  if (xs.length === 0) return 0;
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

export function registerHelpdeskAgentDriftTrendRoutes(app: Express): void {
  app.get("/api/admin/helpdesk-agent/drift-trend", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const points = loadHistory();
      const alert = computeWoWAlert(points);
      const last = points[points.length - 1] ?? null;
      res.json({
        points,
        latest: last,
        alert,
        sourceDir: "helpdesk-agent-evals/reports/history",
      });
    } catch (err) {
      logger.error(TAG, `drift-trend failed: ${String(err)}`);
      res.status(500).json({ error: "drift_trend_failed" });
    }
  });
}
