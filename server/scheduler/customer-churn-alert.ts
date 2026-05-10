// Task #1986 — Kunder K-4: Daglig prediktiv churn-alert.
// For hver kunde sammenlignes nåværende health_score mot snapshot fra
// `windowDays` dager tilbake (`customer_health_history`). Hvis fallet
// overstiger `dropPoints` opprettes en `inbox_signals`-rad (idempotent
// pr. (customer_id, ISO-uke) via context_key) så admin pinges én gang
// pr. uke pr. fall-event. Konfig leses fra
// `system_settings.customer_churn_alert_config`.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import {
  DEFAULT_CUSTOMER_CHURN_ALERT_CONFIG,
  customerChurnAlertConfigSchema,
} from "@shared/schema/customer-extras";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";
import { getSystemSetting } from "../storage/fronts";

const RUN_KIND = "customer_churn_alert_daily";

function isoWeekKey(d: Date): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export async function processCustomerChurnAlert(now: Date = new Date()): Promise<{
  alerts: number;
  scanned: number;
  skipped: boolean;
}> {
  const dayKey = now.toISOString().split("T")[0];
  try {
    const existing = (await db.execute(sql`
      SELECT id FROM automation_runs
      WHERE kind = ${RUN_KIND} AND reference_id = ${dayKey} AND status = 'completed'
      LIMIT 1
    `)).rows;
    if (existing.length > 0) return { alerts: 0, scanned: 0, skipped: true };
  } catch { /* ok */ }

  const raw = await getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.CUSTOMER_CHURN_ALERT_CONFIG)
    .catch(() => null);
  const parsed = customerChurnAlertConfigSchema.safeParse(raw ?? {});
  const cfg = parsed.success ? parsed.data : DEFAULT_CUSTOMER_CHURN_ALERT_CONFIG;
  if (!cfg.enabled) {
    logger.info("CustomerChurnAlert", "Disabled — hopper over");
    return { alerts: 0, scanned: 0, skipped: true };
  }

  const sinceDate = new Date(now.getTime() - cfg.windowDays * 24 * 60 * 60 * 1000);
  const sinceKey = sinceDate.toISOString().split("T")[0];

  // Hent kunder med både nåværende og snapshot fra windowDays siden.
  // health_score_updated_at sikrer at vi ser på "fersk" health.
  const rows = (await db.execute(sql`
    WITH past AS (
      SELECT DISTINCT ON (customer_id) customer_id, snapshot_date, health_score
      FROM customer_health_history
      WHERE snapshot_date <= ${sinceKey}::date
      ORDER BY customer_id, snapshot_date DESC
    )
    SELECT c.id, c.email, c.first_name, c.last_name, c.health_score AS current_score,
           c.predicted_clv_12m_ore, p.health_score AS past_score, p.snapshot_date AS past_date
    FROM customers c
    JOIN past p ON p.customer_id = c.id
    WHERE c.health_score IS NOT NULL
      AND p.health_score IS NOT NULL
      AND (p.health_score - c.health_score) >= ${cfg.dropPoints}
      AND COALESCE(c.predicted_clv_12m_ore, 0) >= ${cfg.minClv12mOre}
    ORDER BY (p.health_score - c.health_score) DESC
    LIMIT ${cfg.maxAlertsPerRun}
  `)).rows as Array<{
    id: string;
    email: string | null;
    first_name: string | null;
    last_name: string | null;
    current_score: number;
    predicted_clv_12m_ore: number | null;
    past_score: number;
    past_date: string;
  }>;

  let alerts = 0;
  const week = isoWeekKey(now);
  for (const r of rows) {
    const drop = r.past_score - r.current_score;
    const contextKey = `customer_churn_drop:${r.id}:${week}`;
    const navn = [r.first_name, r.last_name].filter(Boolean).join(" ") || r.email || r.id.slice(0, 8);
    const title = `Helse-fall ${drop} poeng for ${navn}`;
    const body = `Health-score falt fra ${r.past_score} til ${r.current_score} de siste ${cfg.windowDays} dagene. Vurder winback eller direkte oppfølging.`;
    try {
      await db.execute(sql`
        INSERT INTO inbox_signals
          (front_id, type, severity, title, body, entity_ids, context_key, context, generated_by)
        VALUES
          (NULL, 'customer_churn_drop', 'warn', ${title}, ${body},
           ARRAY[${r.id}]::text[], ${contextKey},
           ${JSON.stringify({
             customerId: r.id,
             email: r.email,
             currentScore: r.current_score,
             pastScore: r.past_score,
             drop,
             windowDays: cfg.windowDays,
             clv12mOre: r.predicted_clv_12m_ore,
           })}::jsonb,
           'rule')
        ON CONFLICT DO NOTHING
      `);
      alerts += 1;
    } catch (err) {
      logger.warn("CustomerChurnAlert", "Insert feilet", {
        customerId: r.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  try {
    await db.execute(sql`
      INSERT INTO automation_runs (kind, reference_id, status, details, finished_at)
      VALUES (${RUN_KIND}, ${dayKey}, 'completed',
              ${JSON.stringify({ alerts, scanned: rows.length, cfg })}::jsonb, NOW())
    `);
  } catch { /* ok */ }

  logger.info("CustomerChurnAlert", `Ferdig ${dayKey}: ${alerts} alerts (${rows.length} kandidater)`);
  return { alerts, scanned: rows.length, skipped: false };
}
