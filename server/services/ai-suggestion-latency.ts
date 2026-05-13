// Task #2203 — Måling av responstid for AI-forslag.
//
// Lagrer per-call latency-samples for `POST /api/admin/articles/:id/suggestions`
// i tabellen `ai_suggestion_latency_samples`. Eksponerer aggregert
// p50/p95/p99 over et tidsvindu og varsler driftsansvarlige (via
// `admin_notifications`) når p95 sklir over 2 s SLO-grensen.

import { sql, and, gte, desc } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  aiSuggestionLatencySamples,
  adminNotifications,
} from "@shared/schema";

const TAG = "AiSuggestionLatency";

// SLO: p50 < 1 s, p95 < 2 s. Varsel når p95 har vært > 2 s i en hel
// måleperiode med minst 10 samples.
export const SLO_P50_MS = 1000;
export const SLO_P95_MS = 2000;
export const ALERT_MIN_SAMPLES = 10;
export const ALERT_WINDOW_MINUTES = 15;
export const ALERT_COOLDOWN_MINUTES = 30;
export const NOTIFICATION_TYPE = "ai_suggestions_latency_breach";

let tableReady: Promise<void> | null = null;
export function ensureLatencyTable(): Promise<void> {
  if (tableReady) return tableReady;
  tableReady = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS ai_suggestion_latency_samples (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          field TEXT NOT NULL,
          ttft_ms INTEGER,
          total_ms INTEGER NOT NULL,
          cached BOOLEAN NOT NULL DEFAULT FALSE,
          success BOOLEAN NOT NULL DEFAULT TRUE,
          occurred_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS ai_suggestion_latency_time_idx
          ON ai_suggestion_latency_samples(occurred_at)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS ai_suggestion_latency_field_time_idx
          ON ai_suggestion_latency_samples(field, occurred_at)
      `);
    } catch (err) {
      tableReady = null;
      throw err;
    }
  })();
  return tableReady;
}

export interface RecordSampleInput {
  field: string;
  totalMs: number;
  ttftMs?: number | null;
  cached?: boolean;
  success?: boolean;
}

/**
 * Logg én latency-sample. Fail-safe: feiler aldri kalleren — om DB er
 * nede, logges advarselen og funksjonen returnerer.
 */
export async function recordLatencySample(input: RecordSampleInput): Promise<void> {
  try {
    await ensureLatencyTable();
    await db.insert(aiSuggestionLatencySamples).values({
      field: input.field,
      ttftMs: input.ttftMs ?? null,
      totalMs: Math.max(0, Math.round(input.totalMs)),
      cached: input.cached ?? false,
      success: input.success ?? true,
    });
    // Etter en suksessfull sample, sjekk SLO i bakgrunnen — vi venter
    // ikke på resultatet så response-tiden ikke påvirkes.
    void maybeNotifyOnBreach().catch((err) => {
      logger.warn(TAG, "SLO-sjekk feilet", { err: String(err) });
    });
  } catch (err) {
    logger.warn(TAG, "kunne ikke logge sample", { err: String(err) });
  }
}

export interface LatencyStats {
  windowMinutes: number;
  count: number;
  cachedCount: number;
  uncachedCount: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  ttftP50Ms: number | null;
  ttftP95Ms: number | null;
  sloP50Ms: number;
  sloP95Ms: number;
  p50Breach: boolean;
  p95Breach: boolean;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

/**
 * Henter latency-stats over et tidsvindu (default 60 min). Inkluderer
 * cachede svar — admin kan se total UX, men også hvor mange som var
 * cache-hits.
 */
export async function getLatencyStats(windowMinutes = 60): Promise<LatencyStats> {
  await ensureLatencyTable();
  const since = new Date(Date.now() - Math.max(1, windowMinutes) * 60 * 1000);
  const rows = await db
    .select({
      totalMs: aiSuggestionLatencySamples.totalMs,
      ttftMs: aiSuggestionLatencySamples.ttftMs,
      cached: aiSuggestionLatencySamples.cached,
    })
    .from(aiSuggestionLatencySamples)
    .where(gte(aiSuggestionLatencySamples.occurredAt, since));

  const totals = rows.map((r) => r.totalMs).sort((a, b) => a - b);
  const ttfts = rows
    .map((r) => r.ttftMs)
    .filter((v): v is number => typeof v === "number")
    .sort((a, b) => a - b);
  const cachedCount = rows.filter((r) => r.cached).length;

  const p50 = percentile(totals, 50);
  const p95 = percentile(totals, 95);
  return {
    windowMinutes,
    count: rows.length,
    cachedCount,
    uncachedCount: rows.length - cachedCount,
    p50Ms: p50,
    p95Ms: p95,
    p99Ms: percentile(totals, 99),
    maxMs: totals[totals.length - 1] ?? 0,
    ttftP50Ms: ttfts.length > 0 ? percentile(ttfts, 50) : null,
    ttftP95Ms: ttfts.length > 0 ? percentile(ttfts, 95) : null,
    sloP50Ms: SLO_P50_MS,
    sloP95Ms: SLO_P95_MS,
    p50Breach: p50 > SLO_P50_MS,
    p95Breach: p95 > SLO_P95_MS,
  };
}

/**
 * Sjekker p95 over alarm-vinduet og oppretter en `admin_notifications`-
 * rad om SLO er brutt og det ikke er sendt varsel innen cooldown.
 */
export async function maybeNotifyOnBreach(): Promise<{
  notified: boolean;
  reason?: string;
  stats?: LatencyStats;
}> {
  const stats = await getLatencyStats(ALERT_WINDOW_MINUTES);
  if (stats.count < ALERT_MIN_SAMPLES) {
    return { notified: false, reason: "for_få_samples", stats };
  }
  if (!stats.p95Breach) {
    return { notified: false, reason: "innenfor_slo", stats };
  }
  const cooldownSince = new Date(Date.now() - ALERT_COOLDOWN_MINUTES * 60 * 1000);
  const recent = await db
    .select({ id: adminNotifications.id })
    .from(adminNotifications)
    .where(
      and(
        sql`${adminNotifications.type} = ${NOTIFICATION_TYPE}`,
        gte(adminNotifications.createdAt, cooldownSince),
      ),
    )
    .orderBy(desc(adminNotifications.createdAt))
    .limit(1);
  if (recent.length > 0) {
    return { notified: false, reason: "cooldown", stats };
  }
  try {
    await db.insert(adminNotifications).values({
      type: NOTIFICATION_TYPE,
      title: "AI-forslag treg respons",
      message:
        `p95 for AI-forslag er ${stats.p95Ms} ms (SLO ${stats.sloP95Ms} ms) ` +
        `over siste ${stats.windowMinutes} min (${stats.count} kall, ` +
        `p50 ${stats.p50Ms} ms).`,
      link: "/admin/ai-prompts",
      isRead: false,
    });
    logger.warn(TAG, "p95 SLO-brudd — varsel opprettet", {
      p95Ms: stats.p95Ms,
      p50Ms: stats.p50Ms,
      count: stats.count,
    });
    return { notified: true, stats };
  } catch (err) {
    logger.warn(TAG, "kunne ikke opprette admin-varsel", { err: String(err) });
    return { notified: false, reason: "insert_feilet", stats };
  }
}

/** Test-helper: tøm alle samples + reset table-ready latch. */
export async function _resetLatencyForTests(): Promise<void> {
  tableReady = null;
  try {
    await db.execute(sql`DELETE FROM ai_suggestion_latency_samples`);
  } catch {
    /* tabell finnes kanskje ikke ennå — ignorer */
  }
}
