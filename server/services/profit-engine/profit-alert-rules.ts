// Task #3015 — Evaluering av profit-alert-regler.
//
// Hver natt: for hver aktive regel — beregn metric over window, sammenlign
// mot terskel (eller pct-change mot forrige like lange vindu), og dispatch
// driftsko-alarm via `driftsko_alert_dispatches` ved trigger. Dedup-vindu
// 24 t pr. (kind='profit_rule_trigger', entityKey=ruleId+scopeKey).
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { withRunHistory } from "../automation/run-history";
import { withTenantScope } from "../../db-scope";
import { ensureDriftskoAlertTable } from "../notifications/driftsko-alerts";

const TAG = "ProfitAlertRules";

interface RuleRow {
  id: string;
  tenant_id: string;
  name: string;
  metric: string;
  operator: string;
  threshold: string;
  window_days: number;
  scope: string;
  scope_filter: Record<string, unknown> | null;
  consecutive_periods: number;
}

interface MetricValue { scopeKey: string; value: number; previousValue: number | null; label: string; }

async function computeMetric(rule: RuleRow): Promise<MetricValue[]> {
  const days = Math.max(1, Math.min(90, Number(rule.window_days) || 7));
  const filter = rule.scope_filter ?? {};
  return withTenantScope(rule.tenant_id, async (tx) => {
    let groupBy = "tenant_id";
    let labelExpr = sql`'tenant'`;
    if (rule.scope === "channel") { groupBy = "channel"; labelExpr = sql`channel`; }
    else if (rule.scope === "campaign") { groupBy = "campaign_id"; labelExpr = sql`COALESCE(campaign_id, '(ingen)')`; }
    else if (rule.scope === "product") { groupBy = "product_id"; labelExpr = sql`COALESCE(product_id, '(ingen)')`; }

    const channelFilter = filter.channel ? sql`AND channel = ${String(filter.channel)}` : sql``;
    const productFilter = filter.productId ? sql`AND product_id = ${String(filter.productId)}` : sql``;

    const fields = computeMetricFields(rule.metric);
    const rows = (await tx.execute(sql`
      WITH cur AS (
        SELECT
          ${labelExpr} AS scope_key,
          ${fields.numerator} AS numerator,
          ${fields.denominator} AS denominator,
          ${fields.simple} AS simple
        FROM profit_facts
        WHERE tenant_id = ${rule.tenant_id}
          AND day >= (now()::date - (${days} || ' days')::interval)::date
          ${channelFilter} ${productFilter}
        GROUP BY ${sql.raw(groupBy)}
      ),
      prev AS (
        SELECT
          ${labelExpr} AS scope_key,
          ${fields.numerator} AS numerator,
          ${fields.denominator} AS denominator,
          ${fields.simple} AS simple
        FROM profit_facts
        WHERE tenant_id = ${rule.tenant_id}
          AND day >= (now()::date - (${days * 2} || ' days')::interval)::date
          AND day <  (now()::date - (${days} || ' days')::interval)::date
          ${channelFilter} ${productFilter}
        GROUP BY ${sql.raw(groupBy)}
      )
      SELECT cur.scope_key,
             cur.numerator AS cur_num, cur.denominator AS cur_den, cur.simple AS cur_simple,
             prev.numerator AS prev_num, prev.denominator AS prev_den, prev.simple AS prev_simple
      FROM cur LEFT JOIN prev USING (scope_key)
    `)).rows as unknown as Array<{
      scope_key: string;
      cur_num: string | null; cur_den: string | null; cur_simple: string | null;
      prev_num: string | null; prev_den: string | null; prev_simple: string | null;
    }>;

    return rows.map((r) => {
      const cur = evalMetric(rule.metric, Number(r.cur_num ?? 0), Number(r.cur_den ?? 0), Number(r.cur_simple ?? 0));
      const prev = r.prev_num !== null || r.prev_simple !== null
        ? evalMetric(rule.metric, Number(r.prev_num ?? 0), Number(r.prev_den ?? 0), Number(r.prev_simple ?? 0))
        : null;
      return { scopeKey: r.scope_key, value: cur, previousValue: prev, label: r.scope_key };
    });
  });
}

function computeMetricFields(metric: string): {
  numerator: ReturnType<typeof sql>; denominator: ReturnType<typeof sql>; simple: ReturnType<typeof sql>;
} {
  switch (metric) {
    case "roas":
      return { numerator: sql`COALESCE(SUM(revenue_ore), 0)`, denominator: sql`COALESCE(SUM(attributed_ad_spend_ore), 0)`, simple: sql`0` };
    case "mer":
      return { numerator: sql`COALESCE(SUM(revenue_ore), 0)`, denominator: sql`COALESCE(SUM(attributed_ad_spend_ore), 0)`, simple: sql`0` };
    case "ncac_ore":
      return { numerator: sql`COALESCE(SUM(attributed_ad_spend_ore), 0)`, denominator: sql`NULLIF(SUM(orders_count), 0)`, simple: sql`0` };
    case "sku_margin_pct":
      // Netto-margin = revenue - COGS - frakt - PSP - refusjoner - retur-cost - attribuert ad-spend.
      // MÅ matche dashboard-definisjonen (inkl. refunds_ore) ellers vil alarmer
      // gå motsatt vei av det brukeren ser i UI.
      return { numerator: sql`COALESCE(SUM(revenue_ore - cogs_ore - shipping_cost_ore - psp_fee_ore - refunds_ore - returns_cost_ore - attributed_ad_spend_ore), 0)`, denominator: sql`NULLIF(SUM(revenue_ore), 0)`, simple: sql`0` };
    case "sku_margin_ore":
      return { numerator: sql`0`, denominator: sql`1`, simple: sql`COALESCE(SUM(revenue_ore - cogs_ore - shipping_cost_ore - psp_fee_ore - refunds_ore - returns_cost_ore - attributed_ad_spend_ore), 0)` };
    case "ad_spend_ore":
      return { numerator: sql`0`, denominator: sql`1`, simple: sql`COALESCE(SUM(attributed_ad_spend_ore), 0)` };
    case "channel_revenue_ore":
      return { numerator: sql`0`, denominator: sql`1`, simple: sql`COALESCE(SUM(revenue_ore), 0)` };
    default:
      return { numerator: sql`0`, denominator: sql`1`, simple: sql`0` };
  }
}

function evalMetric(metric: string, num: number, den: number, simple: number): number {
  switch (metric) {
    case "roas":
    case "mer":
      return den > 0 ? num / den : 0;
    case "ncac_ore":
      return den > 0 ? num / den : 0;
    case "sku_margin_pct":
      return den > 0 ? (num / den) * 100 : 0;
    default:
      return simple;
  }
}

function triggers(operator: string, value: number, previous: number | null, threshold: number): boolean {
  switch (operator) {
    case "lt": return value < threshold;
    case "lte": return value <= threshold;
    case "gt": return value > threshold;
    case "gte": return value >= threshold;
    case "pct_change": {
      if (previous === null || previous === 0) return false;
      const pct = ((value - previous) / Math.abs(previous)) * 100;
      // Positive threshold = vekst-trigger, negative = fall-trigger.
      return threshold < 0 ? pct <= threshold : pct >= threshold;
    }
    default: return false;
  }
}

async function dispatchAlert(rule: RuleRow, hit: MetricValue): Promise<void> {
  await ensureDriftskoAlertTable();
  const entityKey = `${rule.id}:${hit.scopeKey}`;
  const already = (await db.execute(sql`
    SELECT COUNT(*)::int AS n FROM driftsko_alert_dispatches
    WHERE kind = 'profit_rule_trigger'
      AND entity_key = ${entityKey}
      AND status IN ('sent', 'partial')
      AND dispatched_at > NOW() - INTERVAL '24 hours'
  `)).rows[0] as { n: number };
  if (Number(already.n) > 0) return;

  const title = `Lønnsomhets-regel utløst: ${rule.name}`;
  const message = `Regel "${rule.name}" (${rule.metric} ${rule.operator} ${rule.threshold}) trigget for ${hit.label}. Verdi: ${hit.value.toFixed(2)}${hit.previousValue !== null ? ` (forrige periode ${hit.previousValue.toFixed(2)})` : ""}.`;
  await db.execute(sql`
    INSERT INTO driftsko_alert_dispatches (kind, entity_key, channels, status, title, message, error_message)
    VALUES ('profit_rule_trigger', ${entityKey}, ARRAY['inbox']::text[], 'sent', ${title}, ${message}, NULL)
  `);
  await db.execute(sql`
    UPDATE profit_alert_rules SET last_triggered_at = now() WHERE id = ${rule.id}
  `);
  logger.info(TAG, `Regel "${rule.name}" trigget`, { ruleId: rule.id, scope: hit.scopeKey, value: hit.value });
}

export async function evaluateProfitAlertRules(): Promise<{ rules: number; triggered: number; skipped: number }> {
  return withRunHistory(
    { kind: "profit_alert_rules", referenceId: "scheduler" },
    async () => {
      const rules = (await db.execute(sql`
        SELECT id, tenant_id, name, metric, operator, threshold, window_days, scope, scope_filter, consecutive_periods
        FROM profit_alert_rules WHERE active = true
      `)).rows as unknown as RuleRow[];

      let triggered = 0, skipped = 0;
      for (const rule of rules) {
        try {
          const values = await computeMetric(rule);
          for (const v of values) {
            if (triggers(rule.operator, v.value, v.previousValue, Number(rule.threshold))) {
              await dispatchAlert(rule, v);
              triggered += 1;
            }
          }
          await db.execute(sql`UPDATE profit_alert_rules SET last_evaluated_at = now() WHERE id = ${rule.id}`);
        } catch (err) {
          skipped += 1;
          logger.warn(TAG, `Eval feilet for regel ${rule.id}`, { error: String(err) });
        }
      }
      return { rules: rules.length, triggered, skipped };
    },
  );
}
