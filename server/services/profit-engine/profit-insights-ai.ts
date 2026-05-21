// Task #3015 — AI-genererte insights over profit_facts (ukentlig).
//
// Henter siste 7 dagers profit_facts og diff mot uka før per tenant, ber
// OpenAI om 3–5 oppsummerings-setninger og persisterer som versjonert
// `ai_artifacts`-rad. Gated bak AI_PROFIT_INSIGHTS_ENABLED + ai-budget-
// vakten (default cap 1000 NOK / mnd, justerbart via env).
//
// Modell: gpt-4o-mini (rimelig nok, kort prompt). Hver kjøring koster typisk
// < 0.05 NOK pr. tenant, men vi sjekker budsjett først likevel.
import { sql } from "drizzle-orm";
import crypto from "crypto";
import OpenAI from "openai";
import { db } from "../../db";
import { logger } from "../../logger";
import { withRunHistory } from "../automation/run-history";
import { withTenantScope } from "../../db-scope";
import { checkMonthlyBudget } from "../ai-budget";

const TAG = "ProfitInsights";
const MODEL = "gpt-4o-mini";

function isEnabled(): boolean {
  return process.env.AI_PROFIT_INSIGHTS_ENABLED !== "false";
}

function monthlyCapNok(): number {
  const raw = process.env.AI_PROFIT_INSIGHTS_BUDGET_NOK;
  const n = raw ? parseInt(raw, 10) : 1000;
  return Number.isFinite(n) && n > 0 ? n : 1000;
}

interface ChannelAgg {
  channel: string;
  revenue_ore: number;
  cogs_ore: number;
  ad_spend_ore: number;
  orders_count: number;
}

async function gatherWeeklyAgg(tenantId: string, weekStart: string, weekEnd: string): Promise<ChannelAgg[]> {
  return withTenantScope(tenantId, async (tx) => {
    const rows = (await tx.execute(sql`
      SELECT
        channel,
        COALESCE(SUM(revenue_ore), 0)::bigint AS revenue_ore,
        COALESCE(SUM(cogs_ore + shipping_cost_ore + psp_fee_ore + returns_cost_ore), 0)::bigint AS cogs_ore,
        COALESCE(SUM(attributed_ad_spend_ore), 0)::bigint AS ad_spend_ore,
        COALESCE(SUM(orders_count), 0)::int AS orders_count
      FROM profit_facts
      WHERE tenant_id = ${tenantId}
        AND day >= ${weekStart}::date AND day <= ${weekEnd}::date
      GROUP BY channel
      ORDER BY revenue_ore DESC
    `)).rows as unknown as Array<{ channel: string; revenue_ore: string; cogs_ore: string; ad_spend_ore: string; orders_count: number }>;
    return rows.map((r) => ({
      channel: r.channel,
      revenue_ore: Number(r.revenue_ore),
      cogs_ore: Number(r.cogs_ore),
      ad_spend_ore: Number(r.ad_spend_ore),
      orders_count: Number(r.orders_count),
    }));
  });
}

function fmtKr(ore: number): string {
  return `${Math.round(ore / 100).toLocaleString("nb-NO")} kr`;
}

function buildPrompt(this_week: ChannelAgg[], prev_week: ChannelAgg[]): string {
  const lines: string[] = [];
  lines.push("Du er en DTC e-handels-analytiker. Skriv 3–5 KONKRETE oppsummerings-setninger på norsk om uka som var, basert på tallene under. Pek på de viktigste endringene (ROAS, ad-spend, revenue) og foreslå én konkret handling. Ingen emojis. Maks 80 ord totalt.");
  lines.push("");
  lines.push("UKE SOM VAR — per kanal:");
  for (const c of this_week) {
    const cm = c.revenue_ore - c.cogs_ore;
    const roas = c.ad_spend_ore > 0 ? (c.revenue_ore / c.ad_spend_ore).toFixed(2) : "∞";
    lines.push(`- ${c.channel}: revenue ${fmtKr(c.revenue_ore)}, ad-spend ${fmtKr(c.ad_spend_ore)}, kontribusjons-margin ${fmtKr(cm)}, ROAS ${roas}, ordrer ${c.orders_count}`);
  }
  lines.push("");
  lines.push("UKA FØR — per kanal:");
  for (const c of prev_week) {
    const roas = c.ad_spend_ore > 0 ? (c.revenue_ore / c.ad_spend_ore).toFixed(2) : "∞";
    lines.push(`- ${c.channel}: revenue ${fmtKr(c.revenue_ore)}, ad-spend ${fmtKr(c.ad_spend_ore)}, ROAS ${roas}`);
  }
  return lines.join("\n");
}

export async function generateInsightsForTenant(tenantId: string, asOf?: Date): Promise<{ skipped?: string; bodyMd?: string }> {
  if (!isEnabled()) return { skipped: "feature_disabled" };
  const budget = await checkMonthlyBudget(monthlyCapNok());
  if (!budget.ok) {
    logger.warn(TAG, "AI-budsjett oppbrukt — hopper over insights", { tenantId, spent: budget.spentNok, cap: budget.capNok });
    return { skipped: "budget_exceeded" };
  }
  if (!process.env.OPENAI_API_KEY) return { skipped: "no_api_key" };

  const end = asOf ?? new Date();
  const endStr = end.toISOString().slice(0, 10);
  const weekStart = new Date(end.getTime() - 6 * 86400000).toISOString().slice(0, 10);
  const prevEnd = new Date(end.getTime() - 7 * 86400000).toISOString().slice(0, 10);
  const prevStart = new Date(end.getTime() - 13 * 86400000).toISOString().slice(0, 10);

  const thisWeek = await gatherWeeklyAgg(tenantId, weekStart, endStr);
  const prevWeek = await gatherWeeklyAgg(tenantId, prevStart, prevEnd);
  if (thisWeek.length === 0) return { skipped: "no_data" };

  const prompt = buildPrompt(thisWeek, prevWeek);
  const promptHash = crypto.createHash("sha256").update(prompt).digest("hex").slice(0, 16);

  const client = new OpenAI();
  let bodyMd = "";
  try {
    const resp = await client.chat.completions.create({
      model: MODEL,
      temperature: 0.3,
      max_tokens: 250,
      messages: [
        { role: "system", content: "Du er en hjelpsom, kortfattet norsk e-handels-analytiker." },
        { role: "user", content: prompt },
      ],
    });
    bodyMd = (resp.choices[0]?.message?.content ?? "").trim();
  } catch (err) {
    logger.error(TAG, "OpenAI-kall feilet", { tenantId, error: String(err) });
    throw err;
  }
  if (!bodyMd) return { skipped: "empty_response" };

  // UPSERT siste versjon for (tenant, kind, period_end). Versjon = prev+1.
  await db.execute(sql`
    INSERT INTO ai_artifacts
      (tenant_id, kind, scope_key, period_start, period_end, version, model, prompt_hash, body_md, source_pointers)
    SELECT
      ${tenantId}, 'profit_insights_weekly', 'all-channels',
      ${weekStart}::date, ${endStr}::date,
      COALESCE((SELECT MAX(version) FROM ai_artifacts WHERE tenant_id = ${tenantId} AND kind = 'profit_insights_weekly' AND period_end = ${endStr}::date), 0) + 1,
      ${MODEL}, ${promptHash}, ${bodyMd},
      ${JSON.stringify({ table: "profit_facts", periodStart: weekStart, periodEnd: endStr })}::jsonb
  `);

  return { bodyMd };
}

export async function processProfitInsightsDaily(): Promise<{ tenants: number; generated: number; skipped: number }> {
  return withRunHistory(
    { kind: "profit_insights_ai", referenceId: "scheduler" },
    async () => {
      if (!isEnabled()) {
        logger.info(TAG, "AI_PROFIT_INSIGHTS_ENABLED=false — hopper over");
        return { tenants: 0, generated: 0, skipped: 0 };
      }
      const tenants = (await db.execute(sql`
        SELECT DISTINCT tenant_id FROM profit_facts
        WHERE day >= (now()::date - INTERVAL '7 days')
      `)).rows as unknown as Array<{ tenant_id: string }>;
      let generated = 0, skipped = 0;
      for (const t of tenants) {
        try {
          const r = await generateInsightsForTenant(t.tenant_id);
          if (r.bodyMd) generated += 1; else skipped += 1;
        } catch (err) {
          skipped += 1;
          logger.warn(TAG, `Insight-generering feilet for ${t.tenant_id}`, { error: String(err) });
        }
      }
      return { tenants: tenants.length, generated, skipped };
    },
  );
}
