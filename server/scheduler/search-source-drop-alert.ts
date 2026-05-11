// Task #2081 — Daglig overvåkning av søke-kilders konvertering.
//
// Sammenligner siste `windowDays` mot forrige like lange vindu pr.
// kilde (`source`-kolonnen på `search_analytics_events` for søk, og
// `attribution_meta->>'search_source'` på `orders` for kjøp). Når
// kjøps-raten (orders/searches) faller mer enn `dropPct` for en
// kilde med tilstrekkelig volum, opprettes en `inbox_signals`-rad
// (type=`search_source_conversion_drop`). Hvis `notifyEmail` er satt
// sender vi i tillegg en kort e-post-varsel via Resend.
//
// Idempotent pr. UTC-dag pr. kilde: contextKey-er på inbox-signal er
// `search_source_drop:<source>:<YYYY-MM-DD>` slik at samme kilde ikke
// genererer flere alerts samme dag. `automation_runs` loggføres med
// kind=`search_source_drop_alert` og reference_id = dato.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import {
  DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG,
  searchSourceDropAlertConfigSchema,
  type SearchSourceDropAlertConfig,
} from "@shared/schema/admin-modules";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";
import { getSystemSetting } from "../storage/fronts";
import { ensureSearchAnalyticsEventsTable } from "../services/search-analytics-events-ensure";

const TAG = "SearchSourceDropAlert";
const RUN_KIND = "search_source_drop_alert";

interface SourceWindowRow {
  source: string;
  searches: number;
  orders: number;
}

export interface SearchSourceDropAlertResult {
  alerts: number;
  scanned: number;
  skipped: boolean;
}

function pct(num: number, den: number): number {
  return den > 0 ? num / den : 0;
}

async function fetchSearchesPerSource(
  from: Date,
  to: Date,
): Promise<Map<string, number>> {
  const r = await db.execute<{ source: string | null; searches: number }>(sql`
    SELECT COALESCE(source, 'direct') AS source,
           COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches
      FROM search_analytics_events
     WHERE created_at >= ${from} AND created_at < ${to}
       AND bot_flagged = FALSE
     GROUP BY 1
  `);
  const map = new Map<string, number>();
  for (const row of r.rows) {
    map.set(String(row.source ?? "direct"), Number(row.searches ?? 0));
  }
  return map;
}

async function fetchOrdersPerSource(
  from: Date,
  to: Date,
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  try {
    const r = await db.execute<{ source: string | null; orders: number }>(sql`
      SELECT COALESCE(attribution_meta->>'search_source', 'direct') AS source,
             COUNT(*)::int AS orders
        FROM orders
       WHERE attribution_source = 'site_search'
         AND created_at >= ${from} AND created_at < ${to}
       GROUP BY 1
    `);
    for (const row of r.rows) {
      map.set(String(row.source ?? "direct"), Number(row.orders ?? 0));
    }
  } catch (err) {
    logger.warn(TAG, "orders attribution unavailable — antar 0 ordre", {
      err: err instanceof Error ? err.message : String(err),
    });
  }
  return map;
}

function buildWindowRows(
  searches: Map<string, number>,
  orders: Map<string, number>,
): SourceWindowRow[] {
  const sources = new Set<string>([...searches.keys(), ...orders.keys()]);
  return Array.from(sources).map((source) => ({
    source,
    searches: searches.get(source) ?? 0,
    orders: orders.get(source) ?? 0,
  }));
}

interface CandidateAlert {
  source: string;
  currentSearches: number;
  currentOrders: number;
  currentRate: number;
  baselineSearches: number;
  baselineOrders: number;
  baselineRate: number;
  dropPct: number;
}

export function findDropCandidates(
  current: SourceWindowRow[],
  baseline: SourceWindowRow[],
  cfg: SearchSourceDropAlertConfig,
): CandidateAlert[] {
  const baseMap = new Map(baseline.map((r) => [r.source, r]));
  const out: CandidateAlert[] = [];
  for (const cur of current) {
    const base = baseMap.get(cur.source);
    if (!base) continue;
    // Volum-gate: minst ett av vinduene må ha nok søk.
    if (cur.searches < cfg.minSearches && base.searches < cfg.minSearches) continue;
    const curRate = pct(cur.orders, cur.searches);
    const baseRate = pct(base.orders, base.searches);
    if (baseRate < cfg.minBaselineRate) continue;
    const drop = baseRate > 0 ? (baseRate - curRate) / baseRate : 0;
    if (drop <= cfg.dropPct) continue;
    out.push({
      source: cur.source,
      currentSearches: cur.searches,
      currentOrders: cur.orders,
      currentRate: curRate,
      baselineSearches: base.searches,
      baselineOrders: base.orders,
      baselineRate: baseRate,
      dropPct: drop,
    });
  }
  out.sort((a, b) => b.dropPct - a.dropPct);
  return out;
}

async function maybeSendEmail(
  cfg: SearchSourceDropAlertConfig,
  alerts: CandidateAlert[],
): Promise<void> {
  const to = cfg.notifyEmail ?? process.env.ADMIN_EMAIL ?? null;
  if (!to || alerts.length === 0) return;
  try {
    const { getResendClient } = await import("../email");
    const { client, fromEmail } = await getResendClient();
    const lines = alerts
      .map(
        (a) =>
          `• ${a.source}: kjøps-rate ${(a.baselineRate * 100).toFixed(2)} % → ${(a.currentRate * 100).toFixed(2)} % (-${(a.dropPct * 100).toFixed(0)} %), ${a.currentSearches} søk siste vindu`,
      )
      .join("\n");
    const subject = `Søke-kilde mister konvertering: ${alerts.length} kilde${alerts.length === 1 ? "" : "r"} flagget`;
    const text = `Daglig konverterings-sjekk for søke-kilder fant fall som overstiger terskelen:\n\n${lines}\n\nSe Sokeanalyse → Pr. kilde for full kontekst.`;
    await client.emails.send({
      from: fromEmail,
      to,
      subject,
      text,
    });
  } catch (err) {
    logger.warn(TAG, "Email-varsel feilet", {
      err: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function processSearchSourceDropAlert(
  now: Date = new Date(),
): Promise<SearchSourceDropAlertResult> {
  const dayKey = now.toISOString().split("T")[0];

  // Idempotent pr. UTC-dag.
  try {
    const existing = (await db.execute(sql`
      SELECT id FROM automation_runs
       WHERE kind = ${RUN_KIND}
         AND reference_id = ${dayKey}
         AND status = 'completed'
       LIMIT 1
    `)).rows;
    if (existing.length > 0) return { alerts: 0, scanned: 0, skipped: true };
  } catch {
    /* automation_runs may be missing — kjøre videre */
  }

  const raw = await getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.SEARCH_SOURCE_DROP_ALERT_CONFIG)
    .catch(() => null);
  const parsed = searchSourceDropAlertConfigSchema.safeParse(raw ?? {});
  const cfg = parsed.success ? parsed.data : DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG;
  if (!cfg.enabled) {
    logger.info(TAG, "Disabled — hopper over");
    return { alerts: 0, scanned: 0, skipped: true };
  }

  await ensureSearchAnalyticsEventsTable();

  const dayMs = 24 * 60 * 60 * 1000;
  const currentTo = now;
  const currentFrom = new Date(now.getTime() - cfg.windowDays * dayMs);
  const baselineTo = currentFrom;
  const baselineFrom = new Date(baselineTo.getTime() - cfg.windowDays * dayMs);

  const [curSearches, curOrders, baseSearches, baseOrders] = await Promise.all([
    fetchSearchesPerSource(currentFrom, currentTo),
    fetchOrdersPerSource(currentFrom, currentTo),
    fetchSearchesPerSource(baselineFrom, baselineTo),
    fetchOrdersPerSource(baselineFrom, baselineTo),
  ]);

  const current = buildWindowRows(curSearches, curOrders);
  const baseline = buildWindowRows(baseSearches, baseOrders);
  const candidates = findDropCandidates(current, baseline, cfg).slice(0, cfg.maxAlertsPerRun);

  let alerts = 0;
  for (const c of candidates) {
    const contextKey = `search_source_drop:${c.source}:${dayKey}`;
    const title = `Søke-kilde "${c.source}" mister konvertering`;
    const body =
      `Kjøps-raten for kilden "${c.source}" har falt fra ` +
      `${(c.baselineRate * 100).toFixed(2)} % til ${(c.currentRate * 100).toFixed(2)} % ` +
      `(-${(c.dropPct * 100).toFixed(0)} %) de siste ${cfg.windowDays} dagene ` +
      `(${c.currentOrders}/${c.currentSearches} kjøp/søk).`;
    try {
      await db.execute(sql`
        INSERT INTO inbox_signals
          (front_id, type, severity, title, body, entity_ids, context_key, context, generated_by)
        VALUES
          (NULL, 'search_source_conversion_drop', 'warn', ${title}, ${body},
           ARRAY[${c.source}]::text[], ${contextKey},
           ${JSON.stringify({
             source: c.source,
             windowDays: cfg.windowDays,
             current: {
               from: currentFrom.toISOString(),
               to: currentTo.toISOString(),
               searches: c.currentSearches,
               orders: c.currentOrders,
               rate: c.currentRate,
             },
             baseline: {
               from: baselineFrom.toISOString(),
               to: baselineTo.toISOString(),
               searches: c.baselineSearches,
               orders: c.baselineOrders,
               rate: c.baselineRate,
             },
             dropPct: c.dropPct,
             threshold: cfg.dropPct,
           })}::jsonb,
           'rule')
        ON CONFLICT DO NOTHING
      `);
      alerts += 1;
    } catch (err) {
      logger.warn(TAG, "Insert inbox-signal feilet", {
        source: c.source,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  await maybeSendEmail(cfg, candidates);

  try {
    await db.execute(sql`
      INSERT INTO automation_runs (kind, reference_id, status, details, finished_at)
      VALUES (${RUN_KIND}, ${dayKey}, 'completed',
              ${JSON.stringify({
                alerts,
                scanned: current.length,
                cfg,
              })}::jsonb, NOW())
    `);
  } catch {
    /* ok */
  }

  logger.info(
    TAG,
    `Ferdig ${dayKey}: ${alerts} alert${alerts === 1 ? "" : "s"} (${current.length} kilder vurdert)`,
  );
  return { alerts, scanned: current.length, skipped: false };
}
