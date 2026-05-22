// Task #3016 — Deflection-dashboard og kost-observability.
//
// Returnerer ukentlig deflection-rate, kost per ticket, KB-gap-liste og
// CSAT-snitt på agent-håndterte saker. Brukes av helpdesk-agent-route
// (`GET /api/admin/helpdesk-agent/dashboard`).
import { sql } from "drizzle-orm";
import { db } from "../../db";

export interface DeflectionStats {
  windowDays: number;
  totalRuns: number;
  deflectedRuns: number;
  deflectionRate: number;        // 0..1
  averageCostOre: number;
  averageLatencyMs: number;
  totalCostOre: number;
  costPerDeflectedOre: number | null;
  decisions: Array<{ decision: string; count: number }>;
  hitlPending: number;
  hitlApprovedLast7d: number;
  hitlRejectedLast7d: number;
  topKbGaps: Array<{ query: string; occurrences: number; lastSeenAt: string }>;
  csatAfterAgentAverage: number | null;
}

export async function getDeflectionStats(args: {
  tenantId: string;
  windowDays?: number;
}): Promise<DeflectionStats> {
  const days = args.windowDays ?? 7;

  const aggRows = await db.execute(sql`
    SELECT decision, COUNT(*)::int AS n,
           COALESCE(SUM(cost_ore), 0)::int AS total_cost,
           COALESCE(AVG(latency_ms), 0)::int AS avg_latency
    FROM helpdesk_agent_runs
    WHERE tenant_id = ${args.tenantId}
      AND created_at >= NOW() - (${days} || ' days')::interval
    GROUP BY decision
  `);
  const rows = (aggRows as unknown as { rows: Array<{ decision: string; n: number; total_cost: number; avg_latency: number }> }).rows;
  // Deflection-nevneren skal kun telle FAKTISKE AI-håndteringer.
  // `skipped` betyr at agenten avgjorde å ikke involveres (toggle av,
  // ingen kunde-melding, allerede besvart) — å regne det med ville
  // gjort KPI-en kunstig lav uavhengig av kvalitet.
  const attemptRows = rows.filter((r) => r.decision !== "skipped");
  const totalRuns = attemptRows.reduce((s, r) => s + r.n, 0);
  const totalCost = attemptRows.reduce((s, r) => s + Number(r.total_cost), 0);
  // Deflection = AI sendte faktisk svar til kunden. `tool_only` og
  // `hitl_pending` teller ikke — saken er ikke løst uten menneske.
  const deflectedRuns = rows
    .filter((r) => r.decision === "replied")
    .reduce((s, r) => s + r.n, 0);
  const avgLatency = totalRuns > 0
    ? Math.round(rows.reduce((s, r) => s + Number(r.avg_latency) * r.n, 0) / totalRuns)
    : 0;

  const gapsRes = await db.execute(sql`
    SELECT query, occurrences, last_seen_at
    FROM helpdesk_kb_gaps
    WHERE tenant_id = ${args.tenantId}
    ORDER BY occurrences DESC, last_seen_at DESC
    LIMIT 10
  `);
  const gaps = (gapsRes as unknown as { rows: Array<{ query: string; occurrences: number; last_seen_at: string }> }).rows;

  const hitlRes = await db.execute(sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
      COUNT(*) FILTER (WHERE status = 'executed' AND reviewed_at >= NOW() - INTERVAL '7 days')::int AS approved_7d,
      COUNT(*) FILTER (WHERE status = 'rejected' AND reviewed_at >= NOW() - INTERVAL '7 days')::int AS rejected_7d
    FROM helpdesk_agent_actions_pending
    WHERE tenant_id = ${args.tenantId}
  `);
  const hitl = (hitlRes as unknown as { rows: Array<{ pending: number; approved_7d: number; rejected_7d: number }> }).rows[0] ?? { pending: 0, approved_7d: 0, rejected_7d: 0 };

  // CSAT-snitt på saker som agenten håndterte (deflected i vinduet).
  const csatRes = await db.execute(sql`
    SELECT AVG(c.score)::numeric AS avg
    FROM helpdesk_agent_runs r
    JOIN helpdesk_ticket_csat c
      ON c.ticket_id = r.ticket_id AND c.tenant_id = r.tenant_id
    WHERE r.tenant_id = ${args.tenantId}
      AND r.created_at >= NOW() - (${days} || ' days')::interval
      AND r.deflected = true
      AND c.score IS NOT NULL
  `);
  const csat = (csatRes as unknown as { rows: Array<{ avg: string | null }> }).rows[0]?.avg ?? null;

  return {
    windowDays: days,
    totalRuns,
    deflectedRuns,
    deflectionRate: totalRuns > 0 ? deflectedRuns / totalRuns : 0,
    averageCostOre: totalRuns > 0 ? Math.round(totalCost / totalRuns) : 0,
    averageLatencyMs: avgLatency,
    totalCostOre: totalCost,
    costPerDeflectedOre: deflectedRuns > 0 ? Math.round(totalCost / deflectedRuns) : null,
    decisions: rows.map((r) => ({ decision: r.decision, count: r.n })),
    hitlPending: Number(hitl.pending),
    hitlApprovedLast7d: Number(hitl.approved_7d),
    hitlRejectedLast7d: Number(hitl.rejected_7d),
    topKbGaps: gaps.map((g) => ({
      query: g.query,
      occurrences: Number(g.occurrences),
      lastSeenAt: new Date(g.last_seen_at).toISOString(),
    })),
    csatAfterAgentAverage: csat ? Number(csat) : null,
  };
}
