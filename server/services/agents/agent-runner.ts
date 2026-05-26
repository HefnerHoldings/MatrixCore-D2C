// Task #3145 — Generisk AgentRunner-klasse for revenue-agenter.
//
// Håndterer:
//   - Logging av input/output/latens/kostnad til agent_runs
//   - Approval-hook (approval-policy fra agent_configs)
//   - Outcome-oppdatering
//   - Idempotens via triggeredBy + agentType

import { db } from "../../db";
import { sql, eq, and } from "drizzle-orm";
import { logger } from "../../logger";
import {
  agentRuns,
  agentConfigs,
  AGENT_RUNS_DDL,
  AGENT_CONFIGS_DDL,
  type AgentType,
  type AgentRunOutcome,
  type AgentRun,
} from "@shared/schema/agent-runs";
import { notifyApprovalRequired } from "./approval-notify";

const TAG = "AgentRunner";

let ddlEnsured: Promise<void> | null = null;

export async function ensureAgentTables(): Promise<void> {
  if (!ddlEnsured) {
    ddlEnsured = (async () => {
      try {
        await db.execute(AGENT_RUNS_DDL);
        await db.execute(AGENT_CONFIGS_DDL);
      } catch (err) {
        ddlEnsured = null;
        throw err;
      }
    })();
  }
  return ddlEnsured;
}

export interface AgentInput {
  [key: string]: unknown;
}

export interface AgentOutput {
  recommendedAction: string;
  reasoning: string;
  riskLevel: "low" | "medium" | "high";
  offerType?: string;
  requiresApproval: boolean;
  estimatedMrrAtRiskOre?: number;
  savedMrrOre?: number;
  [key: string]: unknown;
}

export interface AgentRunResult {
  runId: string;
  agentType: AgentType;
  output: AgentOutput;
  approvalRequired: boolean;
  skipped: boolean;
  skipReason?: string;
}

export async function getAgentConfig(agentType: AgentType): Promise<{
  enabled: boolean;
  approvalThreshold: string;
  promptVersion: string;
  config: Record<string, unknown>;
}> {
  await ensureAgentTables();
  try {
    const rows = await db
      .select()
      .from(agentConfigs)
      .where(eq(agentConfigs.agentType, agentType))
      .limit(1);
    if (rows.length > 0) {
      return {
        enabled: rows[0].enabled,
        approvalThreshold: rows[0].approvalThreshold,
        promptVersion: rows[0].promptVersion,
        config: (rows[0].config as Record<string, unknown>) ?? {},
      };
    }
  } catch {
    // Fallback
  }
  return { enabled: true, approvalThreshold: "medium", promptVersion: "v1", config: {} };
}

export async function updateAgentConfig(
  agentType: AgentType,
  updates: { enabled?: boolean; approvalThreshold?: string; promptVersion?: string; config?: Record<string, unknown> },
  updatedBy?: string,
): Promise<void> {
  await ensureAgentTables();
  const now = new Date();
  await db.execute(sql`
    INSERT INTO agent_configs (agent_type, enabled, approval_threshold, prompt_version, config, updated_at, updated_by)
    VALUES (
      ${agentType},
      ${updates.enabled ?? true},
      ${updates.approvalThreshold ?? "medium"},
      ${updates.promptVersion ?? "v1"},
      ${JSON.stringify(updates.config ?? {})}::jsonb,
      ${now},
      ${updatedBy ?? null}
    )
    ON CONFLICT (agent_type) DO UPDATE SET
      ${updates.enabled !== undefined ? sql`enabled = ${updates.enabled},` : sql``}
      ${updates.approvalThreshold !== undefined ? sql`approval_threshold = ${updates.approvalThreshold},` : sql``}
      ${updates.promptVersion !== undefined ? sql`prompt_version = ${updates.promptVersion},` : sql``}
      ${updates.config !== undefined ? sql`config = ${JSON.stringify(updates.config)}::jsonb,` : sql``}
      updated_at = ${now},
      updated_by = ${updatedBy ?? null}
  `);
}

export async function createAgentRun(args: {
  agentType: AgentType;
  tenantId?: string;
  triggeredBy?: string | null;
  input: AgentInput;
  output: AgentOutput;
  modelUsed?: string;
  promptVersion?: string;
  approvalRequired: boolean;
  latencyMs?: number;
  costUsd?: number;
  revenueActionId?: string | null;
}): Promise<string> {
  await ensureAgentTables();
  const [row] = await db
    .insert(agentRuns)
    .values({
      agentType: args.agentType,
      tenantId: args.tenantId ?? "matrixcore",
      triggeredBy: args.triggeredBy ?? null,
      input: args.input,
      output: args.output as Record<string, unknown>,
      modelUsed: args.modelUsed ?? null,
      promptVersion: args.promptVersion ?? "v1",
      approvalRequired: args.approvalRequired,
      outcome: "pending",
      savedMrrOre: 0,
      latencyMs: args.latencyMs ?? null,
      costUsd: args.costUsd ?? null,
      revenueActionId: args.revenueActionId ?? null,
    })
    .returning({ id: agentRuns.id });

  if (args.approvalRequired) {
    notifyApprovalRequired({
      runId: row.id,
      agentType: args.agentType,
      output: args.output,
    }).catch((err) => {
      logger.warn(TAG, "approval-notify feilet", {
        runId: row.id,
        err: err instanceof Error ? err.message : String(err),
      });
    });
  }

  return row.id;
}

export async function resolveAgentRunOutcome(
  runId: string,
  outcome: AgentRunOutcome,
  opts: {
    outcomeNote?: string;
    savedMrrOre?: number;
    approvedBy?: string;
  } = {},
): Promise<void> {
  await ensureAgentTables();
  const now = new Date();
  await db
    .update(agentRuns)
    .set({
      outcome,
      outcomeNote: opts.outcomeNote ?? null,
      savedMrrOre: opts.savedMrrOre ?? 0,
      approvedBy: opts.approvedBy ?? null,
      approvedAt: opts.approvedBy ? now : undefined,
      updatedAt: now,
    })
    .where(eq(agentRuns.id, runId));
}

export async function approveAgentRun(
  runId: string,
  approvedBy: string,
): Promise<void> {
  await ensureAgentTables();
  await db
    .update(agentRuns)
    .set({
      approvedBy,
      approvedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(agentRuns.id, runId));
}

export async function getAgentRunById(runId: string): Promise<AgentRun | null> {
  await ensureAgentTables();
  const rows = await db
    .select()
    .from(agentRuns)
    .where(eq(agentRuns.id, runId))
    .limit(1);
  return rows[0] ?? null;
}

export async function listAgentRuns(opts: {
  agentType?: AgentType;
  tenantId?: string;
  outcome?: AgentRunOutcome;
  limit?: number;
  offset?: number;
  since?: Date;
}): Promise<{ runs: AgentRun[]; total: number }> {
  await ensureAgentTables();

  const conditions: unknown[] = [];
  if (opts.agentType) conditions.push(eq(agentRuns.agentType, opts.agentType));
  if (opts.tenantId) conditions.push(eq(agentRuns.tenantId, opts.tenantId));
  if (opts.outcome) conditions.push(eq(agentRuns.outcome, opts.outcome));
  if (opts.since) conditions.push(sql`${agentRuns.createdAt} >= ${opts.since}`);

  const whereClause = conditions.length === 0
    ? sql`true`
    : conditions.length === 1
    ? (conditions[0] as ReturnType<typeof eq>)
    : and(...(conditions as Parameters<typeof and>));

  const [{ total }] = (await db.execute(
    sql`SELECT COUNT(*)::int as total FROM agent_runs WHERE ${whereClause}`,
  )).rows as Array<{ total: number }>;

  const runs = await db
    .select()
    .from(agentRuns)
    .where(whereClause as ReturnType<typeof eq>)
    .orderBy(sql`${agentRuns.createdAt} DESC`)
    .limit(opts.limit ?? 50)
    .offset(opts.offset ?? 0);

  return { runs, total };
}

export async function getAgentKpis(tenantId = "matrixcore"): Promise<
  Array<{
    agentType: AgentType;
    totalRuns: number;
    successRate: number;
    savedMrrOre: number;
    failedRuns: number;
    avgLatencyMs: number | null;
    avgCostUsd: number | null;
    promptVersion: string;
    enabled: boolean;
    lastRunAt: string | null;
  }>
> {
  await ensureAgentTables();

  const rows = (await db.execute(sql`
    SELECT
      r.agent_type,
      COUNT(*)::int AS total_runs,
      ROUND(
        100.0 * COUNT(*) FILTER (WHERE r.outcome = 'success') / NULLIF(COUNT(*), 0)
      )::int AS success_rate,
      COALESCE(SUM(r.saved_mrr_ore), 0)::int AS saved_mrr_ore,
      COUNT(*) FILTER (WHERE r.outcome = 'error')::int AS failed_runs,
      ROUND(AVG(r.latency_ms))::int AS avg_latency_ms,
      ROUND(AVG(r.cost_usd)::numeric, 6)::float AS avg_cost_usd,
      MAX(r.created_at) AS last_run_at,
      COALESCE(c.prompt_version, 'v1') AS prompt_version,
      COALESCE(c.enabled, true) AS enabled
    FROM agent_runs r
    LEFT JOIN agent_configs c ON c.agent_type = r.agent_type
    WHERE r.tenant_id = ${tenantId}
      AND r.created_at >= NOW() - INTERVAL '30 days'
    GROUP BY r.agent_type, c.prompt_version, c.enabled
  `)).rows as Array<{
    agent_type: AgentType;
    total_runs: number;
    success_rate: number;
    saved_mrr_ore: number;
    failed_runs: number;
    avg_latency_ms: number | null;
    avg_cost_usd: number | null;
    last_run_at: string | null;
    prompt_version: string;
    enabled: boolean;
  }>;

  const agentTypesMissing = (["dunning_intelligence", "cancellation_save", "trial_conversion"] as AgentType[])
    .filter((t) => !rows.some((r) => r.agent_type === t));

  const configs = await db.select().from(agentConfigs);

  const result = rows.map((r) => ({
    agentType: r.agent_type,
    totalRuns: r.total_runs,
    successRate: r.success_rate ?? 0,
    savedMrrOre: r.saved_mrr_ore,
    failedRuns: r.failed_runs,
    avgLatencyMs: r.avg_latency_ms,
    avgCostUsd: r.avg_cost_usd,
    promptVersion: r.prompt_version,
    enabled: r.enabled,
    lastRunAt: r.last_run_at,
  }));

  for (const t of agentTypesMissing) {
    const cfg = configs.find((c) => c.agentType === t);
    result.push({
      agentType: t,
      totalRuns: 0,
      successRate: 0,
      savedMrrOre: 0,
      failedRuns: 0,
      avgLatencyMs: null,
      avgCostUsd: null,
      promptVersion: cfg?.promptVersion ?? "v1",
      enabled: cfg?.enabled ?? true,
      lastRunAt: null,
    });
  }

  return result.sort((a, b) => {
    const order: AgentType[] = ["dunning_intelligence", "cancellation_save", "trial_conversion"];
    return order.indexOf(a.agentType) - order.indexOf(b.agentType);
  });
}

logger.info(TAG, "Agent runner module loaded");
