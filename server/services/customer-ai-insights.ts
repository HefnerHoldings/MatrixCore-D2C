// Task #1986 — Kunder K-4: AI-genererte kvalitative kunde-profiler.
// Bygger en kort prompt fra kunde-data (RFM, ordre-historikk, kanaler,
// touchpoints, support-tråder), kaller OpenAI gpt-4o-mini, parser strict
// JSON, og UPSERTer til `customer_ai_insights`. Cachet pr kunde og pr
// input-hash slik at vi unngår LLM-kall når lite har endret seg.
import { createHash } from "node:crypto";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import {
  customerAiInsights,
  customerAiInsightsFacetsSchema,
  customerAiNextActionSchema,
  type CustomerAiInsight,
  type CustomerAiNextAction,
  type CustomerAiInsightFacets,
} from "@shared/schema/customer-extras";

const MODEL = "gpt-4o-mini";

interface InsightInput {
  customerId: string;
  customerType: string | null;
  totalOrders: number | null;
  totalRevenueOre: number | null;
  rfmSegment: string | null;
  rfmRecency: number | null;
  rfmFrequency: number | null;
  rfmMonetary: number | null;
  healthScore: number | null;
  lastNpsScore: number | null;
  countryCode: string | null;
  firstOrderAt: Date | null;
  lastOrderAt: Date | null;
  predictedNextOrderAt: Date | null;
  tags: string[] | null;
  recentOrderMonths: string[];
  topProducts: string[];
  channelMix: Record<string, number>;
  recentSupportSubjects: string[];
}

async function loadInput(customerId: string): Promise<InsightInput | null> {
  const cRows = (await db.execute(sql`
    SELECT id, customer_type, total_orders, total_revenue, rfm_segment,
           rfm_recency, rfm_frequency, rfm_monetary, health_score,
           last_nps_score, country_code, first_order_at, last_order_at,
           predicted_next_order_at, tags
    FROM customers WHERE id = ${customerId}
  `)).rows as Array<any>;
  const c = cRows[0];
  if (!c) return null;

  const orderRows = (await db.execute(sql`
    SELECT to_char(created_at, 'YYYY-MM') AS ym
    FROM orders WHERE customer_id = ${customerId}
    ORDER BY created_at DESC LIMIT 24
  `)).rows as Array<{ ym: string }>;

  const productRows = (await db.execute(sql`
    SELECT oi.product_name, COUNT(*)::int AS n
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE o.customer_id = ${customerId}
    GROUP BY oi.product_name
    ORDER BY n DESC LIMIT 5
  `).catch(() => ({ rows: [] }))).rows as Array<{ product_name: string; n: number }>;

  const channelRows = (await db.execute(sql`
    SELECT channel, COUNT(*)::int AS n
    FROM communication_logs
    WHERE related_customer_id = ${customerId} OR customer_id = ${customerId}
    GROUP BY channel ORDER BY n DESC LIMIT 5
  `).catch(() => ({ rows: [] }))).rows as Array<{ channel: string; n: number }>;

  const supportRows = (await db.execute(sql`
    SELECT subject FROM support_threads
    WHERE customer_id = ${customerId}
    ORDER BY last_message_at DESC NULLS LAST LIMIT 5
  `).catch(() => ({ rows: [] }))).rows as Array<{ subject: string | null }>;

  const channelMix: Record<string, number> = {};
  for (const r of channelRows) channelMix[r.channel] = r.n;

  return {
    customerId,
    customerType: c.customer_type,
    totalOrders: c.total_orders,
    totalRevenueOre: c.total_revenue,
    rfmSegment: c.rfm_segment,
    rfmRecency: c.rfm_recency,
    rfmFrequency: c.rfm_frequency,
    rfmMonetary: c.rfm_monetary,
    healthScore: c.health_score,
    lastNpsScore: c.last_nps_score,
    countryCode: c.country_code,
    firstOrderAt: c.first_order_at,
    lastOrderAt: c.last_order_at,
    predictedNextOrderAt: c.predicted_next_order_at,
    tags: c.tags,
    recentOrderMonths: orderRows.map((r) => r.ym),
    topProducts: productRows.map((r) => r.product_name).filter(Boolean),
    channelMix,
    recentSupportSubjects: supportRows.map((r) => r.subject ?? "").filter(Boolean),
  };
}

function hashInput(input: InsightInput): string {
  const h = createHash("sha256");
  h.update(JSON.stringify(input));
  return h.digest("hex").slice(0, 32);
}

interface AiOutput {
  summary: string;
  facets: CustomerAiInsightFacets;
  nextActions: CustomerAiNextAction[];
}

function fallbackOutput(input: InsightInput): AiOutput {
  const months = input.recentOrderMonths.slice(0, 3).join(", ");
  const summary = [
    `Kunde med ${input.totalOrders ?? 0} ordre i RFM-segment ${input.rfmSegment ?? "ukjent"}.`,
    months ? `Siste ordre-måneder: ${months}.` : null,
    input.topProducts.length ? `Foretrekker: ${input.topProducts.slice(0, 2).join(", ")}.` : null,
    input.lastNpsScore !== null ? `Siste NPS: ${input.lastNpsScore}.` : null,
  ].filter(Boolean).join(" ");
  const nextActions: CustomerAiNextAction[] = [];
  if ((input.healthScore ?? 100) < 50) {
    nextActions.push({ kind: "winback", title: "Winback-tilbud", body: "Send personlig rabatt-kode for å re-aktivere kunden." });
  } else if ((input.totalOrders ?? 0) >= 3) {
    nextActions.push({ kind: "upsell", title: "Foreslå abonnement", body: "Stabilt kjøps-mønster — tilby abonnement med lojalitets-rabatt." });
  } else {
    nextActions.push({ kind: "checkin", title: "Sjekk inn", body: "Send takk-melding og bed om review." });
  }
  return {
    summary: summary || "Ingen AI-analyse tilgjengelig.",
    facets: {
      persona: input.rfmSegment ?? undefined,
      topProducts: input.topProducts,
      buyingMonths: input.recentOrderMonths.slice(0, 6),
    },
    nextActions,
  };
}

async function callOpenAi(input: InsightInput): Promise<{ output: AiOutput; usage: { in: number; out: number } } | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  try {
    const { default: OpenAI } = await import("openai");
    const client = new OpenAI({ apiKey });
    const sys = [
      "Du analyserer kvalitativt en e-handel-kunde for et norsk admin-team.",
      "Returner KUN gyldig JSON med: { summary (string, 3-5 setninger på norsk),",
      "facets: { persona, channelPreference, topProducts (string[]), buyingMonths (string[]),",
      "riskFactors (string[]), opportunities (string[]) },",
      "nextActions: [{title (kort), body (1-2 setninger), kind (winback|upsell|checkin|warning|info)}] (2-3 stk).",
      "Vær konkret, faktabasert, ingen markedsførings-språk.",
    ].join(" ");
    const user = JSON.stringify(input);
    const resp = await client.chat.completions.create({
      model: MODEL,
      messages: [
        { role: "system", content: sys },
        { role: "user", content: user },
      ],
      response_format: { type: "json_object" },
      temperature: 0.3,
      max_tokens: 700,
    });
    const text = resp.choices[0]?.message?.content;
    if (!text) return null;
    const parsed = JSON.parse(text);
    const facets = customerAiInsightsFacetsSchema.parse(parsed.facets ?? {});
    const nextActions = Array.isArray(parsed.nextActions)
      ? parsed.nextActions.map((a: unknown) => customerAiNextActionSchema.parse(a)).slice(0, 5)
      : [];
    return {
      output: {
        summary: String(parsed.summary ?? "").slice(0, 1200),
        facets,
        nextActions,
      },
      usage: {
        in: resp.usage?.prompt_tokens ?? 0,
        out: resp.usage?.completion_tokens ?? 0,
      },
    };
  } catch (err) {
    logger.warn("CustomerAiInsights", "OpenAI feil", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

export async function getCachedInsight(customerId: string): Promise<CustomerAiInsight | null> {
  const rows = (await db.execute(sql`
    SELECT * FROM customer_ai_insights WHERE customer_id = ${customerId}
  `)).rows as Array<CustomerAiInsight>;
  return rows[0] ?? null;
}

export async function generateAndCacheInsight(
  customerId: string,
  opts: { force?: boolean } = {},
): Promise<CustomerAiInsight | null> {
  const input = await loadInput(customerId);
  if (!input) return null;
  const inputHash = hashInput(input);

  if (!opts.force) {
    const cached = await getCachedInsight(customerId);
    if (cached && cached.inputHash === inputHash) {
      const ageMs = Date.now() - new Date(cached.generatedAt).getTime();
      if (ageMs < 7 * 24 * 60 * 60 * 1000) return cached;
    }
  }

  const ai = await callOpenAi(input);
  const output = ai?.output ?? fallbackOutput(input);
  const usageIn = ai?.usage.in ?? null;
  const usageOut = ai?.usage.out ?? null;

  await db.execute(sql`
    INSERT INTO customer_ai_insights
      (customer_id, summary, facets, next_actions, model, input_tokens, output_tokens, generated_at, input_hash)
    VALUES
      (${customerId}, ${output.summary}, ${JSON.stringify(output.facets)}::jsonb,
       ${JSON.stringify(output.nextActions)}::jsonb, ${ai ? MODEL : "fallback"},
       ${usageIn}, ${usageOut}, NOW(), ${inputHash})
    ON CONFLICT (customer_id) DO UPDATE SET
      summary = EXCLUDED.summary,
      facets = EXCLUDED.facets,
      next_actions = EXCLUDED.next_actions,
      model = EXCLUDED.model,
      input_tokens = EXCLUDED.input_tokens,
      output_tokens = EXCLUDED.output_tokens,
      generated_at = EXCLUDED.generated_at,
      input_hash = EXCLUDED.input_hash
  `);

  return await getCachedInsight(customerId);
}
