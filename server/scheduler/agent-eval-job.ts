// Task #3145 — Ukentlig eval-jobb for revenue-agenter.
//
// Sammenligner siste 30 dagers agent-kjøringer med outcomes og lager
// en forbedrings-oppsummering via Claude. Vises i admin drift-dashbordet.
// Idempotent per ISO-uke (skriver til automation_runs).

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "AgentEvalJob";
const MODEL = "claude-haiku-4-5";

interface AgentEvalStats {
  agentType: string;
  totalRuns: number;
  successRate: number;
  savedMrrOre: number;
  noActionRate: number;
  errorRate: number;
  avgLatencyMs: number | null;
  avgCostUsd: number | null;
}

export async function loadEvalStats(): Promise<AgentEvalStats[]> {
  const rows = (await db.execute(sql`
    SELECT
      agent_type,
      COUNT(*)::int AS total_runs,
      ROUND(100.0 * COUNT(*) FILTER (WHERE outcome = 'success') / NULLIF(COUNT(*), 0))::int AS success_rate,
      COALESCE(SUM(saved_mrr_ore), 0)::int AS saved_mrr_ore,
      ROUND(100.0 * COUNT(*) FILTER (WHERE outcome = 'no_action') / NULLIF(COUNT(*), 0))::int AS no_action_rate,
      ROUND(100.0 * COUNT(*) FILTER (WHERE outcome = 'error') / NULLIF(COUNT(*), 0))::int AS error_rate,
      ROUND(AVG(latency_ms))::int AS avg_latency_ms,
      ROUND(AVG(cost_usd)::numeric, 6)::float AS avg_cost_usd
    FROM agent_runs
    WHERE created_at >= NOW() - INTERVAL '30 days'
    GROUP BY agent_type
    ORDER BY agent_type
  `)).rows as Array<{
    agent_type: string;
    total_runs: number;
    success_rate: number;
    saved_mrr_ore: number;
    no_action_rate: number;
    error_rate: number;
    avg_latency_ms: number | null;
    avg_cost_usd: number | null;
  }>;

  return rows.map((r) => ({
    agentType: r.agent_type,
    totalRuns: r.total_runs,
    successRate: r.success_rate ?? 0,
    savedMrrOre: r.saved_mrr_ore,
    noActionRate: r.no_action_rate ?? 0,
    errorRate: r.error_rate ?? 0,
    avgLatencyMs: r.avg_latency_ms,
    avgCostUsd: r.avg_cost_usd,
  }));
}

export async function generateEvalSummary(stats: AgentEvalStats[]): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || stats.length === 0) {
    return generateFallbackSummary(stats);
  }

  try {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey });

    const statsText = stats
      .map(
        (s) =>
          `${s.agentType}: ${s.totalRuns} kjøringer, ${s.successRate}% suksess, ${s.noActionRate}% ingen-handling, ${s.errorRate}% feil, ${(s.savedMrrOre / 100).toFixed(0)} kr reddet MRR`,
      )
      .join("\n");

    const resp = await client.messages.create({
      model: MODEL,
      max_tokens: 500,
      messages: [
        {
          role: "user",
          content: `Du er revenue-analytiker for et norsk SaaS-selskap. Analyser agent-kjøringer fra siste 30 dager og lag 3 konkrete forbedringsforslag.

Agent-statistikk:
${statsText}

Svar på norsk med 3 konkrete, handlingsrettede forbedringsforslag for agentene. Vær spesifikk — nevn hvilken agent og hva som kan forbedres. Maks 200 ord totalt.`,
        },
      ],
    });

    return resp.content[0]?.type === "text"
      ? resp.content[0].text
      : generateFallbackSummary(stats);
  } catch (err) {
    logger.warn(TAG, "Claude-eval feilet, bruker fallback", { error: String(err) });
    return generateFallbackSummary(stats);
  }
}

function generateFallbackSummary(stats: AgentEvalStats[]): string {
  if (stats.length === 0) {
    return "Ingen agent-kjøringer i siste 30 dager. Agentene kan ikke evalueres ennå.";
  }

  const lines = stats.map((s) => {
    const parts: string[] = [`**${s.agentType}**: ${s.totalRuns} kjøringer`];
    if (s.successRate > 0) parts.push(`${s.successRate}% suksess`);
    if (s.savedMrrOre > 0) parts.push(`${(s.savedMrrOre / 100).toFixed(0)} kr reddet`);
    if (s.errorRate > 10) parts.push(`⚠️ ${s.errorRate}% feil — undersøk logger`);
    return parts.join(", ");
  });

  return lines.join("\n");
}

export async function processAgentEvalJob(): Promise<{
  ran: boolean;
  week: string;
  summary: string;
}> {
  const now = new Date();
  const isoWeek = `${now.getFullYear()}-W${String(Math.ceil(now.getDate() / 7)).padStart(2, "0")}`;

  // Idempotens: kun én eval per uke og kun på mandager
  if (now.getDay() !== 1) {
    return { ran: false, week: isoWeek, summary: "" };
  }

  try {
    // Sjekk om allerede kjørt denne uken
    const existing = (await db.execute(sql`
      SELECT id FROM automation_runs
      WHERE kind = 'agent_eval'
        AND status = 'success'
        AND started_at >= DATE_TRUNC('week', NOW())
      LIMIT 1
    `)).rows;

    if (existing.length > 0) {
      return { ran: false, week: isoWeek, summary: "" };
    }

    const runId = (await db.execute(sql`
      INSERT INTO automation_runs (kind, status, started_at, payload)
      VALUES ('agent_eval', 'running', NOW(), '{}')
      RETURNING id
    `)).rows[0] as { id: string };

    const stats = await loadEvalStats();
    const summary = await generateEvalSummary(stats);

    // Lagre summary i orb_notifications for drift-dashbordet
    try {
      const { createOrbNotification } = await import("../orb-memory");
      await createOrbNotification(
        "agent_eval_weekly",
        "Revenue-agent eval-rapport",
        summary.slice(0, 500),
        "info",
      );
    } catch {
      // best-effort
    }

    // Lagre summary i system_settings for agent control tower UI
    try {
      await db.execute(sql`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('agent_eval_latest', ${JSON.stringify({ week: isoWeek, summary, stats, generatedAt: now.toISOString() })}, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
      `);
    } catch {
      // best-effort — system_settings kanskje har annen schema
    }

    await db.execute(sql`
      UPDATE automation_runs
      SET status = 'success', finished_at = NOW(),
          payload = ${JSON.stringify({ week: isoWeek, statsCount: stats.length, summaryLength: summary.length })}::jsonb
      WHERE id = ${runId.id}
    `);

    logger.info(TAG, `Eval-rapport generert for uke ${isoWeek}: ${stats.length} agenter analysert`);
    return { ran: true, week: isoWeek, summary };
  } catch (err) {
    logger.error(TAG, `Eval-jobb feilet: ${err instanceof Error ? err.message : String(err)}`);
    return { ran: false, week: isoWeek, summary: "" };
  }
}
