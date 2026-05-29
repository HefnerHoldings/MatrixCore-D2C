// Task #3016 — Deflection-dashboard og kost-observability.
// Task #3024 — CSAT-delta (agent vs menneske), kost-per-ticket og budsjett-
// terskel-evaluering. CSAT-delta krever to passes:
//   • agent-bøtte = tickets der minst én run i vinduet hadde deflected=true
//   • menneske-bøtte = øvrige tickets med CSAT-svar i vinduet
// Kost-per-ticket aggregeres ved å summere cost_ore pr. ticket først, så
// snitte over tickets — dette gjenspeiler kostnaden tenant-admin faktisk
// "betaler" pr. støttehenvendelse (flere kjøringer på samme ticket teller
// som én sak).
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { getAgentBudget } from "./agent-budget";

export interface DeflectionStats {
  windowDays: number;
  totalRuns: number;
  deflectedRuns: number;
  deflectionRate: number;        // 0..1
  averageCostOre: number;        // pr. run (snitt cost_ore over alle runs)
  averageCostPerTicketOre: number; // pr. ticket (sum cost_ore pr. ticket, så snitt)
  ticketsHandled: number;        // unike tickets agenten har kjørt på i vinduet
  averageLatencyMs: number;
  totalCostOre: number;
  costPerDeflectedOre: number | null;
  decisions: Array<{ decision: string; count: number }>;
  hitlPending: number;
  hitlApprovedLast7d: number;
  hitlRejectedLast7d: number;
  topKbGaps: Array<{ query: string; occurrences: number; lastSeenAt: string }>;
  csatAfterAgentAverage: number | null;     // tickets løst av agenten (deflected)
  csatAfterAgentResponses: number;
  csatAfterHumanAverage: number | null;     // tickets løst av menneske
  csatAfterHumanResponses: number;
  csatDelta: number | null;                 // agent − menneske (positiv = agent bedre)
  budget: {
    enabled: boolean;
    costPerTicketThresholdOre: number;
    windowDays: number;
    minTicketsForAlert: number;
    breached: boolean;
    overspendOre: number;                   // 0 hvis ikke brutt
  } | null;
}

export interface DailyCostTrendPoint {
  date: string;               // YYYY-MM-DD
  costPerTicketOre: number;   // gjennomsnitt kost pr. ticket den dagen
  csatAgent: number | null;   // snitt CSAT for agent-håndterte tickets
  csatHuman: number | null;   // snitt CSAT for menneske-håndterte tickets
}

export async function getDailyCostTrend(args: {
  tenantId: string;
  days?: number;
}): Promise<DailyCostTrendPoint[]> {
  const days = args.days ?? 30;

  // Daglig kost-per-ticket: summer cost_ore pr. ticket pr. dag, ta snitt over tickets
  const costRes = await db.execute(sql`
    WITH per_ticket_day AS (
      SELECT
        DATE(created_at AT TIME ZONE 'UTC') AS day,
        ticket_id,
        SUM(cost_ore) AS ticket_cost
      FROM helpdesk_agent_runs
      WHERE tenant_id = ${args.tenantId}
        AND created_at >= NOW() - (${days} || ' days')::interval
        AND decision <> 'skipped'
      GROUP BY day, ticket_id
    )
    SELECT day, AVG(ticket_cost)::numeric AS avg_cost_per_ticket
    FROM per_ticket_day
    GROUP BY day
    ORDER BY day
  `);
  const costRows = (costRes as unknown as { rows: Array<{ day: string; avg_cost_per_ticket: string | number }> }).rows;

  // Daglig CSAT agent vs menneske
  const csatRes = await db.execute(sql`
    WITH agent_tickets AS (
      SELECT DISTINCT ticket_id
      FROM helpdesk_agent_runs
      WHERE tenant_id = ${args.tenantId}
        AND created_at >= NOW() - (${days} || ' days')::interval
        AND deflected = true
    )
    SELECT
      DATE(c.answered_at AT TIME ZONE 'UTC') AS day,
      AVG(c.score) FILTER (WHERE at.ticket_id IS NOT NULL)::numeric AS agent_avg,
      AVG(c.score) FILTER (WHERE at.ticket_id IS NULL)::numeric AS human_avg
    FROM helpdesk_ticket_csat c
    LEFT JOIN agent_tickets at ON at.ticket_id = c.ticket_id
    WHERE c.tenant_id = ${args.tenantId}
      AND c.score IS NOT NULL
      AND c.answered_at >= NOW() - (${days * 2} || ' days')::interval
    GROUP BY day
    ORDER BY day
  `);
  const csatRows = (csatRes as unknown as { rows: Array<{ day: string; agent_avg: string | null; human_avg: string | null }> }).rows;

  // Bygg et map for enkel oppslagsstid
  const csatByDay = new Map<string, { agent: number | null; human: number | null }>();
  for (const row of csatRows) {
    const d = String(row.day).slice(0, 10);
    csatByDay.set(d, {
      agent: row.agent_avg != null ? Number(row.agent_avg) : null,
      human: row.human_avg != null ? Number(row.human_avg) : null,
    });
  }

  return costRows.map((row) => {
    const d = String(row.day).slice(0, 10);
    const csat = csatByDay.get(d);
    return {
      date: d,
      costPerTicketOre: Math.round(Number(row.avg_cost_per_ticket)),
      csatAgent: csat?.agent ?? null,
      csatHuman: csat?.human ?? null,
    };
  });
}

export async function getDeflectionStats(args: {
  tenantId: string;
  windowDays?: number;
}): Promise<DeflectionStats> {
  const days = args.windowDays ?? 7;

  const aggRows = await db.execute(sql`
    SELECT decision, COUNT(*)::int AS n,
           COALESCE(SUM(cost_ore), 0)::bigint AS total_cost,
           COALESCE(AVG(latency_ms), 0)::int AS avg_latency
    FROM helpdesk_agent_runs
    WHERE tenant_id = ${args.tenantId}
      AND created_at >= NOW() - (${days} || ' days')::interval
    GROUP BY decision
  `);
  const rows = (aggRows as unknown as { rows: Array<{ decision: string; n: number; total_cost: number | string; avg_latency: number }> }).rows;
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

  // Task #3024 — kost-per-ticket. Summerer cost_ore pr. ticket først så
  // tickets med flere runs ikke blir double-talt. `skipped` ekskluderes
  // av samme grunn som over (ikke en faktisk håndtering).
  const ticketCostRes = await db.execute(sql`
    WITH per_ticket AS (
      SELECT ticket_id, SUM(cost_ore)::bigint AS ticket_cost
      FROM helpdesk_agent_runs
      WHERE tenant_id = ${args.tenantId}
        AND created_at >= NOW() - (${days} || ' days')::interval
        AND decision <> 'skipped'
      GROUP BY ticket_id
    )
    SELECT COUNT(*)::int AS tickets, COALESCE(AVG(ticket_cost), 0)::numeric AS avg_cost
    FROM per_ticket
  `);
  const tcRow = (ticketCostRes as unknown as { rows: Array<{ tickets: number; avg_cost: string | number }> }).rows[0]
    ?? { tickets: 0, avg_cost: 0 };
  const ticketsHandled = Number(tcRow.tickets);
  const averageCostPerTicketOre = ticketsHandled > 0 ? Math.round(Number(tcRow.avg_cost)) : 0;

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

  // Task #3024 — CSAT splittet i agent-håndtert vs menneske-håndtert.
  // En ticket regnes som agent-håndtert hvis det finnes minst én
  // deflected=true-run i vinduet. CSAT-svaret bindes mot tickets som
  // har CSAT-rad — vi looker ikke på når svaret kom (svar er ofte
  // 1-3 dager etter handling, så et stramt vindu ville miste data).
  const csatSplitRes = await db.execute(sql`
    WITH agent_tickets AS (
      SELECT DISTINCT ticket_id
      FROM helpdesk_agent_runs
      WHERE tenant_id = ${args.tenantId}
        AND created_at >= NOW() - (${days} || ' days')::interval
        AND deflected = true
    ),
    scored AS (
      SELECT c.ticket_id, c.score,
             (at.ticket_id IS NOT NULL) AS is_agent
      FROM helpdesk_ticket_csat c
      LEFT JOIN agent_tickets at ON at.ticket_id = c.ticket_id
      WHERE c.tenant_id = ${args.tenantId}
        AND c.score IS NOT NULL
        AND c.answered_at >= NOW() - (${days * 2} || ' days')::interval
    )
    SELECT
      COUNT(*) FILTER (WHERE is_agent)::int AS agent_count,
      AVG(score) FILTER (WHERE is_agent)::numeric AS agent_avg,
      COUNT(*) FILTER (WHERE NOT is_agent)::int AS human_count,
      AVG(score) FILTER (WHERE NOT is_agent)::numeric AS human_avg
    FROM scored
  `);
  const csatRow = (csatSplitRes as unknown as { rows: Array<{
    agent_count: number; agent_avg: string | null;
    human_count: number; human_avg: string | null;
  }> }).rows[0] ?? { agent_count: 0, agent_avg: null, human_count: 0, human_avg: null };
  const agentAvg = csatRow.agent_avg != null ? Number(csatRow.agent_avg) : null;
  const humanAvg = csatRow.human_avg != null ? Number(csatRow.human_avg) : null;
  const csatDelta = agentAvg != null && humanAvg != null ? agentAvg - humanAvg : null;

  // Task #3024 — budsjett-evaluering. Settingen lever pr. tenant i
  // `helpdesk_agent_budgets`. Vi rapporterer breach på samme vindu som
  // er brukt i dashboardet selv om budget.windowDays kan avvike — det
  // gjør UX intuitivt ("dette du ser, brytes det?"). Skanneren bruker
  // budget.windowDays for alarm-evaluering.
  let budget: DeflectionStats["budget"] = null;
  try {
    const b = await getAgentBudget(args.tenantId);
    const breached =
      b.enabled &&
      ticketsHandled >= b.minTicketsForAlert &&
      averageCostPerTicketOre > b.costPerTicketThresholdOre;
    budget = {
      enabled: b.enabled,
      costPerTicketThresholdOre: b.costPerTicketThresholdOre,
      windowDays: b.windowDays,
      minTicketsForAlert: b.minTicketsForAlert,
      breached,
      overspendOre: breached ? averageCostPerTicketOre - b.costPerTicketThresholdOre : 0,
    };
  } catch {
    budget = null;
  }

  return {
    windowDays: days,
    totalRuns,
    deflectedRuns,
    deflectionRate: totalRuns > 0 ? deflectedRuns / totalRuns : 0,
    averageCostOre: totalRuns > 0 ? Math.round(totalCost / totalRuns) : 0,
    averageCostPerTicketOre,
    ticketsHandled,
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
    csatAfterAgentAverage: agentAvg,
    csatAfterAgentResponses: Number(csatRow.agent_count),
    csatAfterHumanAverage: humanAvg,
    csatAfterHumanResponses: Number(csatRow.human_count),
    csatDelta,
    budget,
  };
}
