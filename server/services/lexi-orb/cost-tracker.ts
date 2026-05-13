// Cost-meter for Lexi sine OpenAI-kall. Per bruker, per dag.
// Pris-estimater (USD → NOK ~10.5x, lagres som øre):
//   gpt-4o-mini: $0.15 / 1M input, $0.60 / 1M output
//   gpt-4o:      $2.50 / 1M input, $10.00 / 1M output
//   whisper-1:   $0.006 / minutt
//   tts-1:       $0.015 / 1k tegn (anslag → vi logger ikke tegn separat)
import { db } from "../../db";
import { lexiAiCosts } from "@shared/schema/lexi-orb";
import { sql } from "drizzle-orm";

const NOK_PER_USD = 10.5;
const ORE_PER_USD = NOK_PER_USD * 100;

export interface CostInput {
  userId: string;
  inputTokens?: number;
  outputTokens?: number;
  audioSeconds?: number;
  model?: string;
}

function priceOre(input: CostInput): number {
  const m = (input.model ?? "gpt-4o-mini").toLowerCase();
  let usd = 0;
  if (m.includes("gpt-4o-mini") || m.includes("4o-mini")) {
    usd += (input.inputTokens ?? 0) / 1_000_000 * 0.15;
    usd += (input.outputTokens ?? 0) / 1_000_000 * 0.60;
  } else if (m.includes("gpt-4o") || m.includes("4o")) {
    usd += (input.inputTokens ?? 0) / 1_000_000 * 2.50;
    usd += (input.outputTokens ?? 0) / 1_000_000 * 10.00;
  } else if (m.includes("whisper")) {
    usd += (input.audioSeconds ?? 0) / 60 * 0.006;
  } else if (m.includes("tts")) {
    // anslag: 1 tegn ≈ 0.25 token, lagres via outputTokens
    usd += (input.outputTokens ?? 0) / 1000 * 0.015;
  } else {
    // ukjent modell — bruk gpt-4o-mini-prising som default
    usd += (input.inputTokens ?? 0) / 1_000_000 * 0.15;
    usd += (input.outputTokens ?? 0) / 1_000_000 * 0.60;
  }
  return Math.round(usd * ORE_PER_USD);
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function trackAiCost(input: CostInput): Promise<void> {
  if (!input.userId) return;
  const cost = priceOre(input);
  const day = todayStr();
  const model = (input.model ?? "gpt-4o-mini").toLowerCase();
  try {
    await db.execute(sql`
      INSERT INTO lexi_ai_costs (user_id, day, model, input_tokens, output_tokens, audio_seconds, cost_ore, call_count, updated_at)
      VALUES (${input.userId}, ${day}, ${model}, ${input.inputTokens ?? 0}, ${input.outputTokens ?? 0}, ${input.audioSeconds ?? 0}, ${cost}, 1, NOW())
      ON CONFLICT (user_id, day, model) DO UPDATE SET
        input_tokens = lexi_ai_costs.input_tokens + EXCLUDED.input_tokens,
        output_tokens = lexi_ai_costs.output_tokens + EXCLUDED.output_tokens,
        audio_seconds = lexi_ai_costs.audio_seconds + EXCLUDED.audio_seconds,
        cost_ore = lexi_ai_costs.cost_ore + EXCLUDED.cost_ore,
        call_count = lexi_ai_costs.call_count + 1,
        updated_at = NOW()
    `);
  } catch (err) {
    console.warn("[lexi/cost-tracker] insert failed:", err);
  }
}

// Idempotent fallback — kalles fra server-startup som belt-and-braces hvis
// db:push ikke har vært kjørt på prod-noden ennå.
export async function ensureAiCostUniqueIndex(): Promise<void> {
  try {
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS lexi_ai_costs_pk ON lexi_ai_costs (user_id, day, model)`);
  } catch {
    /* ignore */
  }
}
