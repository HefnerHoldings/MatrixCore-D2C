// Task #2015 (SS-5) — Nattlig autopilot-loop for no-results-queries.
//
// Finner queries med 0 klikk og volum > terskel siste N dager (default
// 7), og oppretter `search_no_results_tasks`-rader som admin kan kvittere
// ut. Idempotent på (week_key, front_id, query_norm) via UNIQUE-index +
// `automation_runs.kind='autopilot_no_results_loop'` per ISO-uke.
//
// Konfig: `system_settings.autopilot_no_results_loop`.
//   - enabled (boolean, default false)
//   - minSearches (int, default 5)
//   - lookbackDays (int, default 7)
//   - maxTasksPerRun (int, default 50)
//
// Idempotens: cron'en gates til mandag morgen Europe/Oslo og sjekker
// automation_runs for samme ISO-uke før den jobber. UPSERT med
// ON CONFLICT DO NOTHING gjør at re-kjøring i samme uke aldri lager
// duplikater.

import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { recordRunError, recordRunSuccess } from "./run-status";
import { ensureSearchAnalyticsEventsTable } from "../services/search-analytics-events-ensure";
import { ensureSearchNoResultsTasksTable } from "../services/search-no-results-tasks-ensure";

const TAG = "AutopilotNoResults";
const RUN_NAME = "autopilot_no_results_loop";
const RUN_KIND = "autopilot_no_results_loop";

export const autopilotNoResultsSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  minSearches: z.number().int().min(1).max(10000).default(5),
  lookbackDays: z.number().int().min(1).max(90).default(7),
  maxTasksPerRun: z.number().int().min(1).max(500).default(50),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type AutopilotNoResultsSettings = z.infer<typeof autopilotNoResultsSettingsSchema>;

export const autopilotNoResultsSettingsInputSchema = z.object({
  enabled: z.boolean().optional(),
  minSearches: z.number().int().min(1).max(10000).optional(),
  lookbackDays: z.number().int().min(1).max(90).optional(),
  maxTasksPerRun: z.number().int().min(1).max(500).optional(),
});
export type AutopilotNoResultsSettingsInput = z.infer<typeof autopilotNoResultsSettingsInputSchema>;

const DEFAULT_SETTINGS: AutopilotNoResultsSettings = {
  enabled: false,
  minSearches: 5,
  lookbackDays: 7,
  maxTasksPerRun: 50,
};

export async function getAutopilotNoResultsSettings(): Promise<AutopilotNoResultsSettings> {
  const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.AUTOPILOT_NO_RESULTS_LOOP);
  if (!raw) return { ...DEFAULT_SETTINGS };
  const parsed = autopilotNoResultsSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", { issues: parsed.error.flatten() });
    return { ...DEFAULT_SETTINGS };
  }
  return parsed.data;
}

export async function updateAutopilotNoResultsSettings(
  patch: AutopilotNoResultsSettingsInput,
  updatedBy: string | null = null,
): Promise<AutopilotNoResultsSettings> {
  const current = await getAutopilotNoResultsSettings();
  const next: AutopilotNoResultsSettings = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.AUTOPILOT_NO_RESULTS_LOOP, next);
  return next;
}

// ISO-uke i Europe/Oslo (samme mønster som connector-weekly-report).
function osloIsoWeekKey(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Oslo",
    year: "numeric", month: "2-digit", day: "2-digit",
  });
  const parts = fmt.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const year = parseInt(get("year"), 10);
  const month = parseInt(get("month"), 10);
  const day = parseInt(get("day"), 10);
  const d = new Date(Date.UTC(year, month - 1, day));
  const dayNum = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export interface AutopilotNoResultsResult {
  scanned: number;
  created: number;
  weekKey: string;
  skipped?: "disabled" | "already_ran";
}

export async function runAutopilotNoResultsLoop(opts?: {
  now?: Date;
  forceRun?: boolean;
}): Promise<AutopilotNoResultsResult> {
  const now = opts?.now ?? new Date();
  const weekKey = osloIsoWeekKey(now);
  const settings = await getAutopilotNoResultsSettings();

  if (!settings.enabled && !opts?.forceRun) {
    return { scanned: 0, created: 0, weekKey, skipped: "disabled" };
  }

  await ensureSearchAnalyticsEventsTable();
  await ensureSearchNoResultsTasksTable();

  // Idempotens pr ISO-uke via automation_runs.
  if (!opts?.forceRun) {
    const prior = await db.execute<{ id: string }>(sql`
      SELECT id FROM automation_runs
      WHERE kind = ${RUN_KIND} AND reference_id = ${weekKey} AND status = 'completed'
      LIMIT 1
    `);
    if (prior.rows.length > 0) {
      return { scanned: 0, created: 0, weekKey, skipped: "already_ran" };
    }
  }

  const lookbackDays = settings.lookbackDays;
  const minSearches = settings.minSearches;
  const maxTasks = settings.maxTasksPerRun;

  // Aggregér searches/clicks per (front_id, query_norm) siste N dager,
  // og finn de uten klikk over terskel.
  const rowsResult = await db.execute<{
    front_id: string | null;
    query_norm: string;
    query_text: string;
    searches: number;
    clicks: number;
  }>(sql`
    SELECT front_id,
           query_norm,
           (ARRAY_AGG(query_text ORDER BY created_at DESC))[1] AS query_text,
           COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
           COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks
      FROM search_analytics_events
     WHERE created_at >= NOW() - (${lookbackDays} || ' days')::interval
     GROUP BY front_id, query_norm
    HAVING COUNT(*) FILTER (WHERE event_name = 'search_performed') >= ${minSearches}
       AND COUNT(*) FILTER (WHERE event_name = 'search_click') = 0
     ORDER BY searches DESC
     LIMIT ${maxTasks}
  `);

  let created = 0;
  for (const r of rowsResult.rows) {
    try {
      const ins = await db.execute<{ id: string }>(sql`
        INSERT INTO search_no_results_tasks
          (week_key, front_id, query_norm, query_text, search_count, status)
        VALUES
          (${weekKey}, ${r.front_id}, ${r.query_norm}, ${r.query_text ?? r.query_norm},
           ${Number(r.searches)}, 'open')
        ON CONFLICT (week_key, COALESCE(front_id, ''), query_norm) DO NOTHING
        RETURNING id
      `);
      if (ins.rows.length > 0) created += 1;
    } catch (err) {
      logger.warn(TAG, "Insert task failed", {
        weekKey,
        queryNorm: r.query_norm,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Markér automation_run for idempotens.
  await db.execute(sql`
    INSERT INTO automation_runs (kind, reference_id, status, finished_at, details)
    VALUES (${RUN_KIND}, ${weekKey}, 'completed', NOW(),
            ${JSON.stringify({ scanned: rowsResult.rows.length, created })}::jsonb)
  `);

  return { scanned: rowsResult.rows.length, created, weekKey };
}

export async function processAutopilotNoResultsLoop(): Promise<AutopilotNoResultsResult> {
  try {
    const result = await runAutopilotNoResultsLoop();
    if (result.skipped) {
      recordRunSuccess(RUN_NAME, `skipped=${result.skipped} weekKey=${result.weekKey}`);
    } else {
      recordRunSuccess(
        RUN_NAME,
        `scanned=${result.scanned} created=${result.created} weekKey=${result.weekKey}`,
      );
      if (result.created > 0) {
        logger.info(TAG, `opprettet ${result.created} nye no-results-tasks (${result.weekKey})`);
      }
    }
    return result;
  } catch (err) {
    recordRunError(RUN_NAME, err instanceof Error ? err.message : String(err));
    logger.error(TAG, "processAutopilotNoResultsLoop feilet", {
      err: err instanceof Error ? err.message : String(err),
    });
    return { scanned: 0, created: 0, weekKey: osloIsoWeekKey() };
  }
}
