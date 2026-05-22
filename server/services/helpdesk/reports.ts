// Task #2501 — Kundeservice-rapporter. Aggregerer KPI-er pr. agent og
// pr. kanal: CSAT-score, første-svar-tid, total løse-tid, SLA-overholdelse,
// ticket-volum. Bruker `helpdeskTickets`, `helpdeskTicketMessages` og
// `helpdeskTicketCsat`. Tenant-scoped.
import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  helpdeskTickets, helpdeskTicketMessages, helpdeskTicketCsat,
} from "@shared/schema";
import { getDeflectionStats } from "./deflection-stats";

export interface AgentReportRow {
  userId: string | null;
  displayName: string | null;
  ticketsHandled: number;
  ticketsResolved: number;
  csatResponses: number;
  csatAverage: number | null;
  csatPositiveRatio: number | null;       // andel score >= 4
  firstResponseAvgMinutes: number | null;
  resolutionAvgMinutes: number | null;
  slaFirstResponseMet: number;
  slaFirstResponseTotal: number;
  slaResolutionMet: number;
  slaResolutionTotal: number;
}

export interface ChannelReportRow {
  channel: string;
  ticketsCreated: number;
  ticketsResolved: number;
  csatAverage: number | null;
  firstResponseAvgMinutes: number | null;
}

export interface HelpdeskReport {
  tenantId: string;
  fromIso: string;
  toIso: string;
  totals: {
    ticketsCreated: number;
    ticketsResolved: number;
    csatResponses: number;
    csatAverage: number | null;
    firstResponseAvgMinutes: number | null;
    resolutionAvgMinutes: number | null;
    slaFirstResponseRatio: number | null;
    slaResolutionRatio: number | null;
  };
  perAgent: AgentReportRow[];
  perChannel: ChannelReportRow[];
  // Task #3024 — AI-agent-snapshot for ukentlig rapport. `previous` lar
  // mottaker se trend uke-til-uke (kostsnitt, CSAT-delta, deflection-rate).
  aiAgent?: AiAgentReportSection | null;
}

export interface AiAgentReportSection {
  enabled: boolean;
  windowDays: number;
  ticketsHandled: number;
  deflectionRate: number;
  averageCostPerTicketOre: number;
  totalCostOre: number;
  csatAfterAgentAverage: number | null;
  csatAfterAgentResponses: number;
  csatAfterHumanAverage: number | null;
  csatAfterHumanResponses: number;
  csatDelta: number | null;
  budget: {
    enabled: boolean;
    costPerTicketThresholdOre: number;
    breached: boolean;
    overspendOre: number;
  } | null;
  previous: {
    deflectionRate: number;
    averageCostPerTicketOre: number;
    csatAfterAgentAverage: number | null;
  } | null;
}

function avg(nums: Array<number | null | undefined>): number | null {
  const xs = nums.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  if (xs.length === 0) return null;
  return xs.reduce((s, n) => s + n, 0) / xs.length;
}

function ratio(num: number, denom: number): number | null {
  if (!denom) return null;
  return num / denom;
}

export async function buildHelpdeskReport(
  tenantId: string,
  rangeDays: number = 30,
  now: Date = new Date(),
): Promise<HelpdeskReport> {
  const days = Math.max(1, Math.min(365, Math.floor(rangeDays)));
  const since = new Date(now.getTime() - days * 86_400_000);

  // Pull tickets in window. We aggregate in memory — typical helpdesk
  // volume per tenant fits comfortably (limit 5000 to bound memory).
  const tickets = await db.select().from(helpdeskTickets)
    .where(and(eq(helpdeskTickets.tenantId, tenantId), gte(helpdeskTickets.createdAt, since)))
    .limit(5000);
  const ticketIds = tickets.map((t) => t.id);

  // First agent reply per ticket (for first-response-time).
  const firstAgentReply = new Map<string, Date>();
  if (ticketIds.length > 0) {
    const rows = await db.execute<{ ticket_id: string; first_at: string }>(sql`
      SELECT ticket_id, MIN(sent_at) AS first_at
        FROM helpdesk_ticket_messages
       WHERE author_kind = 'agent'
         AND is_internal_note = false
         AND ticket_id = ANY(${ticketIds})
       GROUP BY ticket_id
    `);
    const arr = (rows as unknown as { rows: Array<{ ticket_id: string; first_at: string }> }).rows ?? [];
    for (const r of arr) firstAgentReply.set(r.ticket_id, new Date(r.first_at));
  }

  // CSAT per ticket.
  const csatPerTicket = new Map<string, number>();
  if (ticketIds.length > 0) {
    const rows = await db.select({
      ticketId: helpdeskTicketCsat.ticketId,
      score: helpdeskTicketCsat.score,
    }).from(helpdeskTicketCsat)
      .where(and(eq(helpdeskTicketCsat.tenantId, tenantId)));
    for (const r of rows) {
      if (r.score != null) csatPerTicket.set(r.ticketId, r.score);
    }
  }

  // Resolve display-names for assignees lazy.
  const assigneeIds = Array.from(new Set(tickets.map((t) => t.assigneeUserId).filter((x): x is string => !!x)));
  const userNames = new Map<string, string>();
  if (assigneeIds.length > 0) {
    const rows = await db.execute<{ id: string; name: string | null; email: string | null }>(sql`
      SELECT id, name, email FROM users WHERE id = ANY(${assigneeIds})
    `);
    const arr = (rows as unknown as { rows: Array<{ id: string; name: string | null; email: string | null }> }).rows ?? [];
    for (const r of arr) userNames.set(r.id, r.name || r.email || r.id);
  }

  // Aggregate per-agent and per-channel.
  const agentBuckets = new Map<string | null, AgentReportRow>();
  const channelBuckets = new Map<string, ChannelReportRow>();

  function ensureAgent(uid: string | null): AgentReportRow {
    const key = uid ?? "__unassigned__";
    let b = agentBuckets.get(key);
    if (!b) {
      b = {
        userId: uid,
        displayName: uid ? (userNames.get(uid) ?? uid) : null,
        ticketsHandled: 0, ticketsResolved: 0,
        csatResponses: 0, csatAverage: null, csatPositiveRatio: null,
        firstResponseAvgMinutes: null, resolutionAvgMinutes: null,
        slaFirstResponseMet: 0, slaFirstResponseTotal: 0,
        slaResolutionMet: 0, slaResolutionTotal: 0,
      };
      agentBuckets.set(key, b);
    }
    return b;
  }
  function ensureChannel(c: string): ChannelReportRow {
    let b = channelBuckets.get(c);
    if (!b) {
      b = { channel: c, ticketsCreated: 0, ticketsResolved: 0, csatAverage: null, firstResponseAvgMinutes: null };
      channelBuckets.set(c, b);
    }
    return b;
  }

  const agentFrtSamples = new Map<string | null, number[]>();
  const agentResSamples = new Map<string | null, number[]>();
  const agentCsatSamples = new Map<string | null, number[]>();
  const channelFrtSamples = new Map<string, number[]>();
  const channelCsatSamples = new Map<string, number[]>();
  const totalFrt: number[] = [];
  const totalRes: number[] = [];
  const totalCsat: number[] = [];
  let totalSlaFrtMet = 0, totalSlaFrtTot = 0, totalSlaResMet = 0, totalSlaResTot = 0;
  let totalResolved = 0;

  for (const t of tickets) {
    const ch = ensureChannel(t.channel);
    ch.ticketsCreated += 1;
    if (t.resolvedAt) { ch.ticketsResolved += 1; totalResolved += 1; }

    const ag = ensureAgent(t.assigneeUserId ?? null);
    ag.ticketsHandled += 1;
    if (t.resolvedAt) ag.ticketsResolved += 1;

    const fr = t.firstResponseAt ?? firstAgentReply.get(t.id) ?? null;
    if (fr) {
      const frMin = (fr.getTime() - new Date(t.createdAt).getTime()) / 60000;
      if (frMin >= 0 && frMin < 60 * 24 * 30) {
        totalFrt.push(frMin);
        if (!agentFrtSamples.has(t.assigneeUserId ?? null)) agentFrtSamples.set(t.assigneeUserId ?? null, []);
        agentFrtSamples.get(t.assigneeUserId ?? null)!.push(frMin);
        if (!channelFrtSamples.has(t.channel)) channelFrtSamples.set(t.channel, []);
        channelFrtSamples.get(t.channel)!.push(frMin);
      }
    }
    if (t.resolvedAt) {
      const resMin = (new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000;
      if (resMin >= 0 && resMin < 60 * 24 * 90) {
        totalRes.push(resMin);
        if (!agentResSamples.has(t.assigneeUserId ?? null)) agentResSamples.set(t.assigneeUserId ?? null, []);
        agentResSamples.get(t.assigneeUserId ?? null)!.push(resMin);
      }
    }

    if (t.firstResponseDueAt) {
      ag.slaFirstResponseTotal += 1;
      totalSlaFrtTot += 1;
      const target = new Date(t.firstResponseDueAt).getTime();
      if (fr && fr.getTime() <= target) { ag.slaFirstResponseMet += 1; totalSlaFrtMet += 1; }
    }
    if (t.resolutionDueAt) {
      ag.slaResolutionTotal += 1;
      totalSlaResTot += 1;
      const target = new Date(t.resolutionDueAt).getTime();
      if (t.resolvedAt && new Date(t.resolvedAt).getTime() <= target) { ag.slaResolutionMet += 1; totalSlaResMet += 1; }
    }

    const csat = csatPerTicket.get(t.id);
    if (typeof csat === "number") {
      ag.csatResponses += 1;
      totalCsat.push(csat);
      if (!agentCsatSamples.has(t.assigneeUserId ?? null)) agentCsatSamples.set(t.assigneeUserId ?? null, []);
      agentCsatSamples.get(t.assigneeUserId ?? null)!.push(csat);
      if (!channelCsatSamples.has(t.channel)) channelCsatSamples.set(t.channel, []);
      channelCsatSamples.get(t.channel)!.push(csat);
    }
  }

  for (const [key, agent] of agentBuckets) {
    const k = key === "__unassigned__" ? null : key;
    agent.firstResponseAvgMinutes = avg(agentFrtSamples.get(k) ?? []);
    agent.resolutionAvgMinutes = avg(agentResSamples.get(k) ?? []);
    const cs = agentCsatSamples.get(k) ?? [];
    agent.csatAverage = avg(cs);
    agent.csatPositiveRatio = cs.length ? cs.filter((s) => s >= 4).length / cs.length : null;
  }
  for (const ch of channelBuckets.values()) {
    ch.firstResponseAvgMinutes = avg(channelFrtSamples.get(ch.channel) ?? []);
    ch.csatAverage = avg(channelCsatSamples.get(ch.channel) ?? []);
  }

  // Task #3024 — AI-agent-snapshot. Vi henter current-vindu + forrige-vindu
  // (samme lengde) for å beregne trend. Feiler stille (returnerer null) hvis
  // deflection-stats av en eller annen grunn kaster — rapporten skal aldri
  // bli blokkert av AI-data.
  let aiAgent: AiAgentReportSection | null = null;
  try {
    const current = await getDeflectionStats({ tenantId, windowDays: days });
    let previous: AiAgentReportSection["previous"] = null;
    try {
      // getDeflectionStats er "siste N dager fra NOW()" — for å få forrige
      // vindu kjører vi en lett ad-hoc query mot agent-runs direkte.
      const prevAggRes = await db.execute<{ tickets: number; avg_cost: string; deflected: number; total: number; csat_avg: string | null }>(sql`
        WITH per_ticket AS (
          SELECT ticket_id, SUM(cost_ore)::bigint AS ticket_cost
          FROM helpdesk_agent_runs
          WHERE tenant_id = ${tenantId}
            AND created_at >= NOW() - (${days * 2} || ' days')::interval
            AND created_at <  NOW() - (${days}     || ' days')::interval
            AND decision <> 'skipped'
          GROUP BY ticket_id
        ),
        runs AS (
          SELECT decision, deflected, ticket_id
          FROM helpdesk_agent_runs
          WHERE tenant_id = ${tenantId}
            AND created_at >= NOW() - (${days * 2} || ' days')::interval
            AND created_at <  NOW() - (${days}     || ' days')::interval
            AND decision <> 'skipped'
        ),
        csat AS (
          SELECT AVG(c.score)::numeric AS csat_avg
          FROM helpdesk_agent_runs r
          JOIN helpdesk_ticket_csat c
            ON c.ticket_id = r.ticket_id AND c.tenant_id = r.tenant_id
          WHERE r.tenant_id = ${tenantId}
            AND r.created_at >= NOW() - (${days * 2} || ' days')::interval
            AND r.created_at <  NOW() - (${days}     || ' days')::interval
            AND r.deflected = true
            AND c.score IS NOT NULL
        )
        SELECT
          (SELECT COUNT(*) FROM per_ticket)::int AS tickets,
          COALESCE((SELECT AVG(ticket_cost) FROM per_ticket), 0)::numeric AS avg_cost,
          (SELECT COUNT(*) FILTER (WHERE deflected) FROM runs)::int AS deflected,
          (SELECT COUNT(*) FROM runs)::int AS total,
          (SELECT csat_avg FROM csat) AS csat_avg
      `);
      const prevRow = (prevAggRes as unknown as { rows: Array<{ tickets: number; avg_cost: string; deflected: number; total: number; csat_avg: string | null }> }).rows[0];
      if (prevRow) {
        previous = {
          deflectionRate: Number(prevRow.total) > 0 ? Number(prevRow.deflected) / Number(prevRow.total) : 0,
          averageCostPerTicketOre: Number(prevRow.tickets) > 0 ? Math.round(Number(prevRow.avg_cost)) : 0,
          csatAfterAgentAverage: prevRow.csat_avg != null ? Number(prevRow.csat_avg) : null,
        };
      }
    } catch { /* trend er nice-to-have */ }

    aiAgent = {
      enabled: true,
      windowDays: current.windowDays,
      ticketsHandled: current.ticketsHandled,
      deflectionRate: current.deflectionRate,
      averageCostPerTicketOre: current.averageCostPerTicketOre,
      totalCostOre: current.totalCostOre,
      csatAfterAgentAverage: current.csatAfterAgentAverage,
      csatAfterAgentResponses: current.csatAfterAgentResponses,
      csatAfterHumanAverage: current.csatAfterHumanAverage,
      csatAfterHumanResponses: current.csatAfterHumanResponses,
      csatDelta: current.csatDelta,
      budget: current.budget
        ? {
            enabled: current.budget.enabled,
            costPerTicketThresholdOre: current.budget.costPerTicketThresholdOre,
            breached: current.budget.breached,
            overspendOre: current.budget.overspendOre,
          }
        : null,
      previous,
    };
  } catch {
    aiAgent = null;
  }

  return {
    tenantId,
    fromIso: since.toISOString(),
    toIso: now.toISOString(),
    totals: {
      ticketsCreated: tickets.length,
      ticketsResolved: totalResolved,
      csatResponses: totalCsat.length,
      csatAverage: avg(totalCsat),
      firstResponseAvgMinutes: avg(totalFrt),
      resolutionAvgMinutes: avg(totalRes),
      slaFirstResponseRatio: ratio(totalSlaFrtMet, totalSlaFrtTot),
      slaResolutionRatio: ratio(totalSlaResMet, totalSlaResTot),
    },
    perAgent: Array.from(agentBuckets.values()).sort((a, b) => b.ticketsHandled - a.ticketsHandled),
    perChannel: Array.from(channelBuckets.values()).sort((a, b) => b.ticketsCreated - a.ticketsCreated),
    aiAgent,
  };
}

function csvEscape(value: string | number | null | undefined): string {
  const s = value == null ? "" : String(value);
  if (/[;"\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function fmtMin(v: number | null): string {
  if (v == null) return "";
  return v.toFixed(1).replace(".", ",");
}

function fmtPct(v: number | null): string {
  if (v == null) return "";
  return `${(v * 100).toFixed(1).replace(".", ",")}%`;
}

function fmtScore(v: number | null): string {
  if (v == null) return "";
  return v.toFixed(2).replace(".", ",");
}

export function reportToCsv(report: HelpdeskReport): string {
  const lines: string[] = [];
  lines.push(["seksjon","kategori","antall_saker","loste","csat_svar","csat_snitt","csat_positive","frt_min","loste_min","sla_frt","sla_lost"].map(csvEscape).join(";"));
  lines.push([
    "totals", "alle",
    report.totals.ticketsCreated, report.totals.ticketsResolved,
    report.totals.csatResponses, fmtScore(report.totals.csatAverage), "",
    fmtMin(report.totals.firstResponseAvgMinutes),
    fmtMin(report.totals.resolutionAvgMinutes),
    fmtPct(report.totals.slaFirstResponseRatio),
    fmtPct(report.totals.slaResolutionRatio),
  ].map(csvEscape).join(";"));
  for (const a of report.perAgent) {
    lines.push([
      "agent", a.displayName ?? "(utildelt)",
      a.ticketsHandled, a.ticketsResolved,
      a.csatResponses, fmtScore(a.csatAverage), fmtPct(a.csatPositiveRatio),
      fmtMin(a.firstResponseAvgMinutes), fmtMin(a.resolutionAvgMinutes),
      a.slaFirstResponseTotal ? fmtPct(a.slaFirstResponseMet / a.slaFirstResponseTotal) : "",
      a.slaResolutionTotal ? fmtPct(a.slaResolutionMet / a.slaResolutionTotal) : "",
    ].map(csvEscape).join(";"));
  }
  for (const c of report.perChannel) {
    lines.push([
      "kanal", c.channel,
      c.ticketsCreated, c.ticketsResolved,
      "", fmtScore(c.csatAverage), "",
      fmtMin(c.firstResponseAvgMinutes), "", "", "",
    ].map(csvEscape).join(";"));
  }
  // Task #3024 — AI-agent-seksjon i samme CSV. Bruker `ai_agent`-prefiks så
  // konsumenter kan filtrere på `seksjon`-kolonnen uten å bryte eksisterende.
  const ai = report.aiAgent;
  if (ai) {
    const fmtKr = (ore: number) => (ore / 100).toFixed(2);
    lines.push(["ai_agent","saker_handtert",ai.ticketsHandled,"","","","","","","",""].map(csvEscape).join(";"));
    lines.push(["ai_agent","deflection_rate","",fmtPct(ai.deflectionRate),"","","","","","",""].map(csvEscape).join(";"));
    lines.push(["ai_agent","kost_per_sak_kr","",fmtKr(ai.averageCostPerTicketOre),"","","","","","",""].map(csvEscape).join(";"));
    lines.push(["ai_agent","total_kost_kr","",fmtKr(ai.totalCostOre),"","","","","","",""].map(csvEscape).join(";"));
    lines.push(["ai_agent","csat_agent","",ai.csatAfterAgentResponses,"",fmtScore(ai.csatAfterAgentAverage),"","","","",""].map(csvEscape).join(";"));
    lines.push(["ai_agent","csat_menneske","",ai.csatAfterHumanResponses,"",fmtScore(ai.csatAfterHumanAverage),"","","","",""].map(csvEscape).join(";"));
    lines.push(["ai_agent","csat_delta","","","",ai.csatDelta != null ? ai.csatDelta.toFixed(2) : "","","","","",""].map(csvEscape).join(";"));
    if (ai.budget) {
      lines.push(["ai_agent","budsjett_terskel_kr","",fmtKr(ai.budget.costPerTicketThresholdOre),"","","","","","",""].map(csvEscape).join(";"));
      lines.push(["ai_agent","budsjett_brudd","",ai.budget.breached ? "ja" : "nei","","","","","","",""].map(csvEscape).join(";"));
    }
    if (ai.previous) {
      lines.push(["ai_agent","forrige_deflection","",fmtPct(ai.previous.deflectionRate),"","","","","","",""].map(csvEscape).join(";"));
      lines.push(["ai_agent","forrige_kost_per_sak_kr","",fmtKr(ai.previous.averageCostPerTicketOre),"","","","","","",""].map(csvEscape).join(";"));
      lines.push(["ai_agent","forrige_csat_agent","","","",fmtScore(ai.previous.csatAfterAgentAverage),"","","","",""].map(csvEscape).join(";"));
    }
  }
  return lines.join("\r\n") + "\r\n";
}
