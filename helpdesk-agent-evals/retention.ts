// Retention-policy for drift-rapport-historikk.
//
// Kjøres etter hver eval-kjøring (og kan eventuelt kalles fra en nattlig
// drift-jobb). Strategien er to-trinns:
//
//   1. Raw-filer eldre enn RAW_RETENTION_DAYS komprimeres til én månedlig
//      oppsummerings-fil (`YYYY-MM.summary.json`) og slettes.
//   2. Måneds-oppsummeringer eldre enn SUMMARY_RETENTION_DAYS slettes.
//
// Trend-API-et leser begge format transparent via det samme HistoryPoint-
// grensesnittet — oppsummeringene er gjennomsnitt av alle råpunkter i måneden.

import {
  readdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";

export const RAW_RETENTION_DAYS = 90;
export const SUMMARY_RETENTION_DAYS = 365;

export interface HistoryPoint {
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

interface RawReport {
  generated_at?: string;
  total_cases?: number;
  intent_precision?: number;
  deflection_rate_actual?: number;
  deflection_rate_expected?: number;
  hallucination_rate?: number;
  failed_cases?: unknown[];
}

function parsePoint(filePath: string): HistoryPoint | null {
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf-8")) as RawReport & {
      summary?: boolean;
      period?: string;
      points_count?: number;
    };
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
  } catch {
    return null;
  }
}

function avgField(points: HistoryPoint[], key: keyof HistoryPoint): number {
  const nums = points.map((p) => Number(p[key])).filter((n) => !Number.isNaN(n));
  if (nums.length === 0) return 0;
  return Math.round((nums.reduce((s, n) => s + n, 0) / nums.length) * 10_000) / 10_000;
}

function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/**
 * Kjør retention-policy mot `historyDir`.
 *
 * @param historyDir  Absolutt sti til history-mappa.
 * @param rawDays     Antall dager å beholde råfiler (default 90).
 * @param summaryDays Antall dager å beholde måneds-oppsummeringer (default 365).
 */
export function pruneHistory(
  historyDir: string,
  rawDays: number = RAW_RETENTION_DAYS,
  summaryDays: number = SUMMARY_RETENTION_DAYS,
): { summarized: number; deleted: number } {
  if (!existsSync(historyDir)) return { summarized: 0, deleted: 0 };

  const nowMs = Date.now();
  const rawCutoffMs = nowMs - rawDays * 24 * 60 * 60 * 1000;
  const summaryCutoffMs = nowMs - summaryDays * 24 * 60 * 60 * 1000;

  const allFiles = readdirSync(historyDir);
  const rawFiles = allFiles.filter(
    (f) => f.endsWith(".json") && !f.endsWith(".summary.json"),
  );
  const summaryFiles = allFiles.filter((f) => f.endsWith(".summary.json"));

  let summarized = 0;
  let deleted = 0;

  // --- Trinn 1: komprimer eldre råfiler til måneds-oppsummeringer ---
  const toSummarize: string[] = [];
  for (const f of rawFiles) {
    const filePath = join(historyDir, f);
    const point = parsePoint(filePath);
    if (!point) continue;
    const t = Date.parse(point.generated_at);
    if (Number.isNaN(t) || t >= rawCutoffMs) continue;
    toSummarize.push(f);
  }

  // Grupper etter YYYY-MM
  const byMonth = new Map<string, { files: string[]; points: HistoryPoint[] }>();
  for (const f of toSummarize) {
    const filePath = join(historyDir, f);
    const point = parsePoint(filePath);
    if (!point) continue;
    const mk = monthKey(point.generated_at);
    if (!byMonth.has(mk)) byMonth.set(mk, { files: [], points: [] });
    byMonth.get(mk)!.files.push(f);
    byMonth.get(mk)!.points.push(point);
  }

  for (const [month, { files, points }] of byMonth) {
    if (points.length === 0) continue;

    // last timestamp i måneden som representativ generated_at
    const lastTs = points
      .map((p) => p.generated_at)
      .sort()
      .at(-1)!;

    const summary: HistoryPoint = {
      generated_at: lastTs,
      summary: true,
      period: month,
      points_count: points.length,
      total_cases: avgField(points, "total_cases"),
      intent_precision: avgField(points, "intent_precision"),
      deflection_rate_actual: avgField(points, "deflection_rate_actual"),
      deflection_rate_expected: avgField(points, "deflection_rate_expected"),
      hallucination_rate: avgField(points, "hallucination_rate"),
      failed_cases: avgField(points, "failed_cases"),
    };

    const summaryPath = join(historyDir, `${month}.summary.json`);
    // Slå sammen med eksisterende oppsummering hvis den allerede finnes
    if (existsSync(summaryPath)) {
      const existing = parsePoint(summaryPath);
      if (existing && existing.points_count) {
        const existingCount = existing.points_count;
        const newCount = points.length;
        const totalCount = existingCount + newCount;
        const merge = (eVal: number, nVal: number) =>
          Math.round(
            ((eVal * existingCount + nVal * newCount) / totalCount) * 10_000,
          ) / 10_000;
        summary.total_cases = merge(existing.total_cases, summary.total_cases);
        summary.intent_precision = merge(
          existing.intent_precision,
          summary.intent_precision,
        );
        summary.deflection_rate_actual = merge(
          existing.deflection_rate_actual,
          summary.deflection_rate_actual,
        );
        summary.deflection_rate_expected = merge(
          existing.deflection_rate_expected,
          summary.deflection_rate_expected,
        );
        summary.hallucination_rate = merge(
          existing.hallucination_rate,
          summary.hallucination_rate,
        );
        summary.failed_cases = merge(existing.failed_cases, summary.failed_cases);
        summary.points_count = totalCount;
        if (existing.generated_at > lastTs) {
          summary.generated_at = existing.generated_at;
        }
      }
    }

    writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + "\n");

    for (const f of files) {
      try {
        unlinkSync(join(historyDir, f));
        summarized++;
      } catch {
        // ignorer race-condition
      }
    }
  }

  // --- Trinn 2: slett utdaterte måneds-oppsummeringer ---
  for (const f of summaryFiles) {
    const filePath = join(historyDir, f);
    const point = parsePoint(filePath);
    if (!point) continue;
    const t = Date.parse(point.generated_at);
    if (!Number.isNaN(t) && t < summaryCutoffMs) {
      try {
        unlinkSync(filePath);
        deleted++;
      } catch {
        // ignorer
      }
    }
  }

  return { summarized, deleted };
}
