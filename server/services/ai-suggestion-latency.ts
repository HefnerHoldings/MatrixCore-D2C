// Task #2203 — Måling av responstid for AI-forslag.
//
// Lagrer per-call latency-samples for `POST /api/admin/articles/:id/suggestions`
// i tabellen `ai_suggestion_latency_samples`. Eksponerer aggregert
// p50/p95/p99 over et tidsvindu og varsler driftsansvarlige (via
// `admin_notifications`) når p95 sklir over 2 s SLO-grensen.

import { sql, and, gte, desc } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { logger } from "../logger";
import {
  aiSuggestionLatencySamples,
  adminNotifications,
} from "@shared/schema";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { storage } from "../storage";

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

// ---------------------------------------------------------------------------
// Task #2210 — Push-varsel (e-post / SMS) til drift ved SLO-brudd.
// Cooldown gjenbrukes fra admin_notifications-raden under: vi sender push
// kun i samme branch som faktisk insertet en ny admin-feed-rad, så samme
// 30-min-vindu gjelder automatisk.
// ---------------------------------------------------------------------------

export const aiSuggestionLatencyAlertSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  email: z.array(z.string().email()).default([]),
  sms: z.array(z.string().min(4)).default([]),
});

export type AiSuggestionLatencyAlertSettings = z.infer<
  typeof aiSuggestionLatencyAlertSettingsSchema
>;

const DEFAULT_ALERT_SETTINGS: AiSuggestionLatencyAlertSettings = {
  enabled: true,
  email: [],
  sms: [],
};

export async function getAiSuggestionLatencyAlertSettings(): Promise<AiSuggestionLatencyAlertSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(
      SYSTEM_SETTING_KEYS.AI_SUGGESTION_LATENCY_ALERTS,
    );
    const parsed = aiSuggestionLatencyAlertSettingsSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      logger.warn(TAG, "Lagrede mottaker-innstillinger er ugyldige — bruker default", {
        issues: parsed.error.flatten(),
      });
      return DEFAULT_ALERT_SETTINGS;
    }
    return parsed.data;
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente mottaker-innstillinger", { err: String(err) });
    return DEFAULT_ALERT_SETTINGS;
  }
}

export async function updateAiSuggestionLatencyAlertSettings(
  patch: Partial<AiSuggestionLatencyAlertSettings>,
): Promise<AiSuggestionLatencyAlertSettings> {
  const current = await getAiSuggestionLatencyAlertSettings();
  const next = aiSuggestionLatencyAlertSettingsSchema.parse({
    ...current,
    ...patch,
  });
  await storage.setSystemSetting(
    SYSTEM_SETTING_KEYS.AI_SUGGESTION_LATENCY_ALERTS,
    next,
  );
  return next;
}

function buildBreachEmailHtml(stats: LatencyStats): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body =
    `p95 for AI-forslag er ${stats.p95Ms} ms (SLO ${stats.sloP95Ms} ms) ` +
    `over siste ${stats.windowMinutes} min — ${stats.count} kall, p50 ${stats.p50Ms} ms ` +
    `(${stats.cachedCount} cache-hit / ${stats.uncachedCount} miss).`;
  return `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D4AF37;margin-bottom:8px">Driftskø-varsel · AI-forslag treg respons</div>
    <h1 style="margin:0 0 12px 0;font-size:18px;color:#fafaf9">SLO-brudd: AI-forslag p95 over ${stats.sloP95Ms} ms</h1>
    <p style="margin:0;color:#d6d3d1;line-height:1.5">${esc(body)}</p>
    <p style="margin-top:16px"><a href="/admin/ai-prompts" style="color:#D4AF37;font-weight:600;text-decoration:none">Åpne AI-prompts →</a></p>
    <hr style="border:none;border-top:1px solid #292524;margin:20px 0" />
    <div style="font-size:10px;color:#78716c">MatrixCORE · automatisk varsel. Endre mottakere under Innstillinger → AI-forslag-varsler.</div>
  </div>
</body></html>`;
}

function buildBreachSmsBody(stats: LatencyStats): string {
  const head = "[MatrixCORE] AI-forslag treg respons";
  const body =
    `p95 ${stats.p95Ms} ms over SLO ${stats.sloP95Ms} ms ` +
    `(${stats.windowMinutes} min, ${stats.count} kall, p50 ${stats.p50Ms} ms).`;
  const full = `${head}\n${body}`;
  return full.length > 600 ? `${full.slice(0, 597)}...` : full;
}

interface PushDispatchResult {
  emailSent: number;
  emailFailed: number;
  smsSent: number;
  smsFailed: number;
}

async function dispatchBreachPush(
  stats: LatencyStats,
): Promise<PushDispatchResult> {
  const result: PushDispatchResult = {
    emailSent: 0,
    emailFailed: 0,
    smsSent: 0,
    smsFailed: 0,
  };
  const settings = await getAiSuggestionLatencyAlertSettings();
  if (!settings.enabled) return result;
  if (settings.email.length === 0 && settings.sms.length === 0) return result;

  if (settings.email.length > 0) {
    try {
      const { sendDriftskoAlertEmail } = await import("../email");
      const html = buildBreachEmailHtml(stats);
      const subject = `[Driftskø] AI-forslag p95 ${stats.p95Ms} ms (SLO ${stats.sloP95Ms} ms)`;
      for (const to of settings.email) {
        const ok = await sendDriftskoAlertEmail({
          to,
          subject,
          html,
          metadata: {
            kind: NOTIFICATION_TYPE,
            p95Ms: stats.p95Ms,
            p50Ms: stats.p50Ms,
            count: stats.count,
            windowMinutes: stats.windowMinutes,
          },
        });
        if (ok) result.emailSent += 1;
        else result.emailFailed += 1;
      }
    } catch (err) {
      result.emailFailed += settings.email.length;
      logger.warn(TAG, "Push-e-post feilet", { err: String(err) });
    }
  }

  if (settings.sms.length > 0) {
    try {
      const { sendDriftskoAlertSms } = await import("../sms");
      const body = buildBreachSmsBody(stats);
      for (const to of settings.sms) {
        const ok = await sendDriftskoAlertSms(to, body, NOTIFICATION_TYPE);
        if (ok) result.smsSent += 1;
        else result.smsFailed += 1;
      }
    } catch (err) {
      result.smsFailed += settings.sms.length;
      logger.warn(TAG, "Push-SMS feilet", { err: String(err) });
    }
  }

  return result;
}

/**
 * Sjekker p95 over alarm-vinduet og oppretter en `admin_notifications`-
 * rad om SLO er brutt og det ikke er sendt varsel innen cooldown.
 */
export async function maybeNotifyOnBreach(): Promise<{
  notified: boolean;
  reason?: string;
  stats?: LatencyStats;
  push?: PushDispatchResult;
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
    // Task #2210 — Push e-post/SMS til konfigurerte mottakere. Vi sender
    // her, inne i samme branch som inserter admin-feed-raden, slik at
    // 30-min-cooldownen over (recent admin_notifications-sjekken)
    // automatisk gjelder også for push-varselet.
    let push: PushDispatchResult | undefined;
    try {
      push = await dispatchBreachPush(stats);
      if (push.emailSent + push.smsSent > 0 || push.emailFailed + push.smsFailed > 0) {
        logger.info(TAG, "push-varsel sendt", push);
      }
    } catch (err) {
      logger.warn(TAG, "dispatchBreachPush feilet", { err: String(err) });
    }
    return { notified: true, stats, push };
  } catch (err) {
    logger.warn(TAG, "kunne ikke opprette admin-varsel", { err: String(err) });
    return { notified: false, reason: "insert_feilet", stats };
  }
}

// Task #2209 — Trend-buckets for p95-mini-grafen i admin.
export interface LatencyBucket {
  bucketStart: string; // ISO timestamp for bøtte-start
  count: number;
  p50Ms: number;
  p95Ms: number;
}

export interface LatencyBucketsResult {
  windowMinutes: number;
  bucketMinutes: number;
  sloP50Ms: number;
  sloP95Ms: number;
  buckets: LatencyBucket[];
}

/**
 * Returnerer p50/p95-tall pr. tids-bøtte over et tidsvindu. Brukes til
 * å tegne en sparkline som viser om responstiden er på vei opp før
 * alarmen går.
 *
 * Bøtter uten samples returneres med count=0/p50=0/p95=0 så grafen
 * får jevn x-akse.
 */
export async function getLatencyBuckets(
  windowMinutes = 24 * 60,
  bucketMinutes = 60,
): Promise<LatencyBucketsResult> {
  await ensureLatencyTable();
  const win = Math.max(1, Math.floor(windowMinutes));
  const bucket = Math.max(1, Math.floor(bucketMinutes));
  const now = Date.now();
  // Snap "nå" ned til nærmeste bøtte-grense slik at bøttene er stabile
  // mellom kall (hover viser samme tider helt til bøtta ruller over).
  const bucketMs = bucket * 60 * 1000;
  const endMs = Math.floor(now / bucketMs) * bucketMs + bucketMs;
  const startMs = endMs - win * 60 * 1000;
  const since = new Date(startMs);

  const rows = await db
    .select({
      totalMs: aiSuggestionLatencySamples.totalMs,
      occurredAt: aiSuggestionLatencySamples.occurredAt,
    })
    .from(aiSuggestionLatencySamples)
    .where(gte(aiSuggestionLatencySamples.occurredAt, since));

  const bucketCount = Math.ceil(win / bucket);
  const groups: number[][] = Array.from({ length: bucketCount }, () => []);
  for (const r of rows) {
    const t = new Date(r.occurredAt).getTime();
    const idx = Math.floor((t - startMs) / bucketMs);
    if (idx < 0 || idx >= bucketCount) continue;
    groups[idx].push(r.totalMs);
  }

  const buckets: LatencyBucket[] = groups.map((vals, i) => {
    const sorted = [...vals].sort((a, b) => a - b);
    return {
      bucketStart: new Date(startMs + i * bucketMs).toISOString(),
      count: sorted.length,
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
    };
  });

  return {
    windowMinutes: win,
    bucketMinutes: bucket,
    sloP50Ms: SLO_P50_MS,
    sloP95Ms: SLO_P95_MS,
    buckets,
  };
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
