// Task #3144 — Revenue Action Queue API.
//
// Endepunkter:
//   GET  /api/admin/revenue/actions          — handlingskø (filter: status, type, priority)
//   PATCH /api/admin/revenue/actions/:id     — oppdater status (approve/done/dismissed + outcome)
//   GET  /api/admin/revenue/profiles         — kundehelse-oversikt
//   POST /api/admin/revenue/score            — manuell trigger av scoring-jobb
//   GET  /api/admin/revenue/actions/:id      — enkelt action

import type { Express } from "express";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { requireAdmin, requireSuperAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { z } from "zod";
import { REVENUE_ACTIONS_DDL } from "@shared/schema/revenue-actions";
import { logAudit } from "../audit";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";

let tablesEnsured: Promise<void> | null = null;
async function ensureTables() {
  if (!tablesEnsured) {
    tablesEnsured = db.execute(REVENUE_ACTIONS_DDL).then(() => {}).catch((err) => {
      tablesEnsured = null;
      throw err;
    });
  }
  return tablesEnsured;
}

export function registerRevenueActionRoutes(app: Express): void {
  // -----------------------------------------------------------------------
  // GET /api/admin/revenue/actions
  //   ?status=open|approved|done|dismissed  (default: open)
  //   ?type=dunning_follow_up|...
  //   ?priority=high|medium|low
  //   ?assignedTo=<text>
  //   ?recoveryFilter=all|fully|partial|none  (only meaningful for status=done)
  //   ?limit=50
  // -----------------------------------------------------------------------
  app.get("/api/admin/revenue/actions", requireAdmin, asyncHandler(async (req, res) => {
    await ensureTables();

    const status = typeof req.query.status === "string" && req.query.status ? req.query.status : "open";
    const type = typeof req.query.type === "string" && req.query.type ? req.query.type : null;
    const priority = typeof req.query.priority === "string" && req.query.priority ? req.query.priority : null;
    const assignedToRaw = typeof req.query.assignedTo === "string" && req.query.assignedTo ? req.query.assignedTo : null;
    const assignedToUnassigned = assignedToRaw === "__unassigned__";
    const assignedTo = assignedToUnassigned ? null : assignedToRaw;
    const recoveryFilter = typeof req.query.recoveryFilter === "string" && req.query.recoveryFilter
      ? req.query.recoveryFilter
      : "all";
    const limitRaw = Number(req.query.limit ?? 50);
    const limit = Math.min(200, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 50));

    // Build the HAVING-style condition on confirmed_saved_mrr_ore.
    // Uses a CTE so the computed column is referenceable in the outer WHERE.
    const recoveryCondition = recoveryFilter === "fully"
      ? sql`AND (confirmed_saved_mrr_ore IS NOT NULL AND estimated_mrr_at_risk_ore > 0 AND confirmed_saved_mrr_ore >= estimated_mrr_at_risk_ore)`
      : recoveryFilter === "partial"
        ? sql`AND (confirmed_saved_mrr_ore IS NOT NULL AND confirmed_saved_mrr_ore > 0 AND confirmed_saved_mrr_ore < estimated_mrr_at_risk_ore)`
        : recoveryFilter === "none"
          ? sql`AND (confirmed_saved_mrr_ore IS NULL OR confirmed_saved_mrr_ore = 0)`
          : sql``;

    const rows = await db.execute(sql`
      WITH base AS (
        SELECT
          ra.id,
          ra.tenant_id,
          ra.customer_id,
          ra.subscription_id,
          ra.action_type,
          ra.priority,
          ra.suggested_action,
          ra.estimated_mrr_at_risk_ore,
          ra.expected_effect,
          ra.requires_approval,
          ra.assigned_to,
          ra.due_at,
          ra.status,
          ra.outcome,
          ra.closed_at,
          ra.created_at,
          c.first_name,
          c.last_name,
          c.email,
          c.phone,
          crp.churn_probability,
          crp.payment_health_score,
          crp.total_mrr_ore AS customer_mrr_ore,
          (
            SELECT ar.saved_mrr_ore
            FROM agent_runs ar
            WHERE ar.revenue_action_id = ra.id AND ar.outcome = 'success'
            ORDER BY ar.updated_at DESC
            LIMIT 1
          ) AS confirmed_saved_mrr_ore
        FROM revenue_actions ra
        LEFT JOIN customers c ON c.id = ra.customer_id
        LEFT JOIN customer_revenue_profiles crp ON crp.customer_id = ra.customer_id
        WHERE ra.status = ${status}
          ${type ? sql`AND ra.action_type = ${type}` : sql``}
          ${priority ? sql`AND ra.priority = ${priority}` : sql``}
          ${assignedToUnassigned ? sql`AND ra.assigned_to IS NULL` : assignedTo ? sql`AND ra.assigned_to = ${assignedTo}` : sql``}
      )
      SELECT * FROM base
      WHERE 1=1
        ${recoveryCondition}
      ORDER BY
        CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END ASC,
        estimated_mrr_at_risk_ore DESC,
        due_at ASC NULLS LAST,
        created_at DESC
      LIMIT ${limit}
    `);

    const actions = (rows.rows as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id ?? ""),
      tenantId: String(r.tenant_id ?? ""),
      customerId: String(r.customer_id ?? ""),
      subscriptionId: r.subscription_id ? String(r.subscription_id) : null,
      actionType: String(r.action_type ?? ""),
      priority: String(r.priority ?? "medium"),
      suggestedAction: r.suggested_action ? String(r.suggested_action) : null,
      estimatedMrrAtRiskOre: Number(r.estimated_mrr_at_risk_ore ?? 0),
      expectedEffect: r.expected_effect ? String(r.expected_effect) : null,
      requiresApproval: Boolean(r.requires_approval),
      assignedTo: r.assigned_to ? String(r.assigned_to) : null,
      dueAt: r.due_at ? new Date(r.due_at as string).toISOString() : null,
      status: String(r.status ?? "open"),
      outcome: r.outcome ? String(r.outcome) : null,
      closedAt: r.closed_at ? new Date(r.closed_at as string).toISOString() : null,
      createdAt: new Date(r.created_at as string).toISOString(),
      customer: {
        firstName: r.first_name ? String(r.first_name) : null,
        lastName: r.last_name ? String(r.last_name) : null,
        email: r.email ? String(r.email) : null,
        phone: r.phone ? String(r.phone) : null,
      },
      churnProbability: r.churn_probability !== null ? Number(r.churn_probability) : null,
      paymentHealthScore: r.payment_health_score !== null ? Number(r.payment_health_score) : null,
      customerMrrOre: Number(r.customer_mrr_ore ?? 0),
      confirmedSavedMrrOre: r.confirmed_saved_mrr_ore !== null && r.confirmed_saved_mrr_ore !== undefined
        ? Number(r.confirmed_saved_mrr_ore)
        : null,
    }));

    res.json({ actions, total: actions.length, status, type, priority, recoveryFilter });
  }));

  // -----------------------------------------------------------------------
  // GET /api/admin/revenue/actions/:id
  // -----------------------------------------------------------------------
  app.get("/api/admin/revenue/actions/:id", requireAdmin, asyncHandler(async (req, res) => {
    await ensureTables();
    const { id } = req.params;

    const rows = await db.execute(sql`
      SELECT ra.*, c.first_name, c.last_name, c.email, c.phone,
             crp.churn_probability, crp.payment_health_score, crp.usage_health_score,
             crp.total_mrr_ore AS customer_mrr_ore, crp.ltv_ore,
             (
               SELECT ar.saved_mrr_ore
               FROM agent_runs ar
               WHERE ar.revenue_action_id = ra.id AND ar.outcome = 'success'
               ORDER BY ar.updated_at DESC
               LIMIT 1
             ) AS confirmed_saved_mrr_ore
      FROM revenue_actions ra
      LEFT JOIN customers c ON c.id = ra.customer_id
      LEFT JOIN customer_revenue_profiles crp ON crp.customer_id = ra.customer_id
      WHERE ra.id = ${id}
      LIMIT 1
    `);

    if (rows.rows.length === 0) {
      return res.status(404).json({ error: "Action ikke funnet" });
    }

    const r = rows.rows[0] as Record<string, unknown>;
    res.json(r);
  }));

  // -----------------------------------------------------------------------
  // PATCH /api/admin/revenue/actions/:id
  //   Body: { status, outcome?, assignedTo? }
  // -----------------------------------------------------------------------
  // requiresApproval is intentionally omitted: it is set at action-creation time
  // by server-side rules (determineActions) and must not be mutable by API clients.
  // This prevents privilege-escalation via PATCH { requiresApproval: false } → done.
  const patchSchema = z.object({
    status: z.enum(["open", "approved", "done", "dismissed"]).optional(),
    outcome: z.string().max(2000).optional(),
    assignedTo: z.string().max(200).nullable().optional(),
    savedMrrOre: z.number().int().nonnegative().optional(),
  });

  app.patch("/api/admin/revenue/actions/:id", requireAdmin, asyncHandler(async (req, res) => {
    await ensureTables();
    const { id } = req.params;
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig input", details: parsed.error.flatten() });
    }
    const { status, outcome, assignedTo, savedMrrOre } = parsed.data;

    // Approval gating: actions that requiresApproval=true cannot transition
    // directly from open → done. They must go open → approved → done.
    if (status === "done") {
      const current = await db.execute(sql`
        SELECT status, requires_approval FROM revenue_actions WHERE id = ${id} LIMIT 1
      `);
      if (current.rows.length === 0) {
        return res.status(404).json({ error: "Action ikke funnet" });
      }
      const row = current.rows[0] as Record<string, unknown>;
      if (Boolean(row.requires_approval) && String(row.status) !== "approved") {
        return res.status(422).json({
          error: "Godkjenning mangler",
          message: "Denne handlingen krever godkjenning før den kan fullføres. Bruk «Godkjenn» først.",
        });
      }
    }

    const isClosed = status === "done" || status === "dismissed";
    const closedAt = isClosed ? new Date() : null;

    // Hent nåværende action-data FØR update (trenger estimated_mrr_at_risk_ore for back-fill)
    const actionBefore = await db.execute(sql`
      SELECT estimated_mrr_at_risk_ore FROM revenue_actions WHERE id = ${id} LIMIT 1
    `);
    const estimatedMrrOre = actionBefore.rows.length > 0
      ? Number((actionBefore.rows[0] as Record<string, unknown>).estimated_mrr_at_risk_ore ?? 0)
      : 0;

    await db.execute(sql`
      UPDATE revenue_actions SET
        ${status !== undefined ? sql`status = ${status},` : sql``}
        ${outcome !== undefined ? sql`outcome = ${outcome},` : sql``}
        ${assignedTo !== undefined ? sql`assigned_to = ${assignedTo},` : sql``}
        ${closedAt ? sql`closed_at = ${closedAt.toISOString()},` : sql``}
        id = id
      WHERE id = ${id}
    `);

    // Back-fill agent_runs når action lukkes: sett outcome + saved_mrr_ore
    if (status === "done" || status === "dismissed") {
      const agentRunOutcome = status === "done" ? "success" : "rejected";
      // Use explicitly provided savedMrrOre if given, otherwise fall back to estimated
      const actualSavedMrrOre = status === "done"
        ? (savedMrrOre !== undefined ? savedMrrOre : estimatedMrrOre)
        : 0;
      await db.execute(sql`
        UPDATE agent_runs
        SET
          outcome = ${agentRunOutcome},
          saved_mrr_ore = ${actualSavedMrrOre},
          outcome_note = ${outcome ?? null},
          updated_at = NOW()
        WHERE revenue_action_id = ${id}
          AND outcome = 'pending'
      `);
    }

    // Audit-logg for godkjennings- og avslutnings-overganger.
    if (status === "approved" || status === "done" || status === "dismissed") {
      await logAudit(req, `revenue_action.${status}`, "revenue_action", id, {
        outcome: outcome ?? null,
        assignedTo: assignedTo ?? null,
      }).catch(() => { /* ikke-blokkerende */ });
    }

    const updated = await db.execute(sql`
      SELECT * FROM revenue_actions WHERE id = ${id} LIMIT 1
    `);
    res.json(updated.rows[0] ?? { id });
  }));

  // -----------------------------------------------------------------------
  // GET /api/admin/revenue/profiles
  //   ?limit=100&sortBy=churn_probability|payment_health_score|total_mrr_ore
  //   &sortDir=desc|asc
  //   ?search=<name/email>
  // -----------------------------------------------------------------------
  app.get("/api/admin/revenue/profiles", requireAdmin, asyncHandler(async (req, res) => {
    await ensureTables();

    const limitRaw = Number(req.query.limit ?? 100);
    const limit = Math.min(500, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 100));
    const sortBy = typeof req.query.sortBy === "string" ? req.query.sortBy : "churn_probability";
    const sortDir = req.query.sortDir === "asc" ? "ASC" : "DESC";
    const search = typeof req.query.search === "string" && req.query.search ? req.query.search.trim() : null;

    const SORT_COLS: Record<string, string> = {
      churn_probability: "crp.churn_probability",
      payment_health_score: "crp.payment_health_score",
      total_mrr_ore: "crp.total_mrr_ore",
      ltv_ore: "crp.ltv_ore",
    };
    const sortCol = SORT_COLS[sortBy] ?? "crp.churn_probability";

    const rows = await db.execute(sql`
      SELECT
        crp.*,
        c.first_name,
        c.last_name,
        c.email,
        c.phone,
        (SELECT COUNT(*)::int FROM revenue_actions ra
         WHERE ra.customer_id = crp.customer_id AND ra.status = 'open') AS open_actions_count
      FROM customer_revenue_profiles crp
      LEFT JOIN customers c ON c.id = crp.customer_id
      ${search
        ? sql`WHERE (c.first_name ILIKE ${"%" + search + "%"}
               OR c.last_name ILIKE ${"%" + search + "%"}
               OR c.email ILIKE ${"%" + search + "%"})`
        : sql``}
      ORDER BY ${sql.raw(sortCol)} ${sql.raw(sortDir)} NULLS LAST
      LIMIT ${limit}
    `);

    const profiles = (rows.rows as Array<Record<string, unknown>>).map((r) => ({
      customerId: String(r.customer_id ?? ""),
      tenantId: String(r.tenant_id ?? ""),
      paymentHealthScore: Number(r.payment_health_score ?? 100),
      usageHealthScore: Number(r.usage_health_score ?? 100),
      churnProbability: Number(r.churn_probability ?? 0),
      expansionPotential: Number(r.expansion_potential ?? 0),
      totalMrrOre: Number(r.total_mrr_ore ?? 0),
      ltvOre: Number(r.ltv_ore ?? 0),
      lastPaymentStatus: r.last_payment_status ? String(r.last_payment_status) : null,
      openDunningStage: r.open_dunning_stage ? String(r.open_dunning_stage) : null,
      lastCalculatedAt: r.last_calculated_at ? new Date(r.last_calculated_at as string).toISOString() : null,
      customer: {
        firstName: r.first_name ? String(r.first_name) : null,
        lastName: r.last_name ? String(r.last_name) : null,
        email: r.email ? String(r.email) : null,
        phone: r.phone ? String(r.phone) : null,
      },
      openActionsCount: Number(r.open_actions_count ?? 0),
    }));

    res.json({ profiles, total: profiles.length });
  }));

  // -----------------------------------------------------------------------
  // GET /api/admin/revenue/historikk  — Task #3160
  //   Returnerer lukkede handlinger (done/dismissed) med aggregerte ROI-metrics
  //   og ukentlig trend (siste 12 uker).
  //
  //   ?type=...  ?limit=100  ?offset=0  ?status=done|dismissed  (tom = begge)
  // -----------------------------------------------------------------------
  app.get("/api/admin/revenue/historikk", requireAdmin, asyncHandler(async (req, res) => {
    await ensureTables();

    const limitRaw = Number(req.query.limit ?? 100);
    const limit = Math.min(500, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 100));
    const offsetRaw = Number(req.query.offset ?? 0);
    const offset = Math.max(0, Number.isFinite(offsetRaw) ? offsetRaw : 0);
    const type = typeof req.query.type === "string" && req.query.type ? req.query.type : null;
    const statusFilter = typeof req.query.status === "string" && req.query.status ? req.query.status : null;

    // Aggregerte ROI-tall
    const aggRows = await db.execute(sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'done')::int                             AS done_count,
        COUNT(*) FILTER (WHERE status = 'dismissed')::int                        AS dismissed_count,
        COALESCE(SUM(estimated_mrr_at_risk_ore) FILTER (WHERE status = 'done'), 0)::bigint AS mrr_risiko_haandtert_ore,
        COALESCE(SUM(estimated_mrr_at_risk_ore) FILTER (WHERE status = 'dismissed'), 0)::bigint AS mrr_risiko_avvist_ore
      FROM revenue_actions
      WHERE status IN ('done', 'dismissed')
        ${type ? sql`AND action_type = ${type}` : sql``}
    `);

    // Bekreftet reddet MRR fra agent_runs (success-kjøringer)
    const savedRows = await db.execute(sql`
      SELECT COALESCE(SUM(ar.saved_mrr_ore), 0)::bigint AS confirmed_saved_ore
      FROM agent_runs ar
      JOIN revenue_actions ra ON ra.id = ar.revenue_action_id
      WHERE ar.outcome = 'success'
        ${type ? sql`AND ra.action_type = ${type}` : sql``}
    `);

    // Ukentlig trend: antall lukkede actions siste 12 uker
    const trendRows = await db.execute(sql`
      SELECT
        TO_CHAR(DATE_TRUNC('week', closed_at), 'YYYY-MM-DD') AS week_start,
        COUNT(*) FILTER (WHERE status = 'done')::int          AS done_count,
        COUNT(*) FILTER (WHERE status = 'dismissed')::int     AS dismissed_count
      FROM revenue_actions
      WHERE status IN ('done', 'dismissed')
        AND closed_at >= NOW() - INTERVAL '12 weeks'
        ${type ? sql`AND action_type = ${type}` : sql``}
      GROUP BY DATE_TRUNC('week', closed_at)
      ORDER BY week_start ASC
    `);

    // Totalt antall (for paginering)
    const countRows = await db.execute(sql`
      SELECT COUNT(*)::int AS total_count
      FROM revenue_actions
      WHERE status IN ('done', 'dismissed')
        ${type ? sql`AND action_type = ${type}` : sql``}
        ${statusFilter ? sql`AND status = ${statusFilter}` : sql``}
    `);
    const totalCount = Number((countRows.rows[0] as Record<string, unknown>)?.total_count ?? 0);

    // Liste over lukkede handlinger
    const listRows = await db.execute(sql`
      SELECT
        ra.id,
        ra.tenant_id,
        ra.customer_id,
        ra.action_type,
        ra.priority,
        ra.suggested_action,
        ra.estimated_mrr_at_risk_ore,
        ra.expected_effect,
        ra.status,
        ra.outcome,
        ra.closed_at,
        ra.created_at,
        c.first_name,
        c.last_name,
        c.email,
        c.phone,
        (
          SELECT ar.saved_mrr_ore
          FROM agent_runs ar
          WHERE ar.revenue_action_id = ra.id AND ar.outcome = 'success'
          ORDER BY ar.updated_at DESC
          LIMIT 1
        ) AS confirmed_saved_mrr_ore
      FROM revenue_actions ra
      LEFT JOIN customers c ON c.id = ra.customer_id
      WHERE ra.status IN ('done', 'dismissed')
        ${type ? sql`AND ra.action_type = ${type}` : sql``}
        ${statusFilter ? sql`AND ra.status = ${statusFilter}` : sql``}
      ORDER BY ra.closed_at DESC NULLS LAST
      LIMIT ${limit} OFFSET ${offset}
    `);

    const agg = (aggRows.rows[0] ?? {}) as Record<string, unknown>;
    const saved = (savedRows.rows[0] ?? {}) as Record<string, unknown>;

    const actions = (listRows.rows as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id ?? ""),
      customerId: String(r.customer_id ?? ""),
      actionType: String(r.action_type ?? ""),
      priority: String(r.priority ?? "medium"),
      suggestedAction: r.suggested_action ? String(r.suggested_action) : null,
      estimatedMrrAtRiskOre: Number(r.estimated_mrr_at_risk_ore ?? 0),
      expectedEffect: r.expected_effect ? String(r.expected_effect) : null,
      status: String(r.status ?? ""),
      outcome: r.outcome ? String(r.outcome) : null,
      closedAt: r.closed_at ? new Date(r.closed_at as string).toISOString() : null,
      createdAt: new Date(r.created_at as string).toISOString(),
      customer: {
        firstName: r.first_name ? String(r.first_name) : null,
        lastName: r.last_name ? String(r.last_name) : null,
        email: r.email ? String(r.email) : null,
        phone: r.phone ? String(r.phone) : null,
      },
      confirmedSavedMrrOre: r.confirmed_saved_mrr_ore !== null && r.confirmed_saved_mrr_ore !== undefined
        ? Number(r.confirmed_saved_mrr_ore)
        : null,
    }));

    res.json({
      summary: {
        doneCount: Number(agg.done_count ?? 0),
        dismissedCount: Number(agg.dismissed_count ?? 0),
        mrrRisikoHaandtertOre: Number(agg.mrr_risiko_haandtert_ore ?? 0),
        mrrRisikoAvvistOre: Number(agg.mrr_risiko_avvist_ore ?? 0),
        confirmedSavedMrrOre: Number(saved.confirmed_saved_ore ?? 0),
      },
      weeklyTrend: (trendRows.rows as Array<Record<string, unknown>>).map((r) => ({
        weekStart: String(r.week_start ?? ""),
        doneCount: Number(r.done_count ?? 0),
        dismissedCount: Number(r.dismissed_count ?? 0),
      })),
      actions,
      total: totalCount,
    });
  }));

  // -----------------------------------------------------------------------
  // POST /api/admin/revenue/score — manuell trigger (kun superadmin)
  //   Kan utløse dyrt Claude-enrichment over hele kundebasen.
  //   Krever superadmin-rolle; alle trigger-hendelser skrives til audit_logs.
  // -----------------------------------------------------------------------
  app.post("/api/admin/revenue/score", requireSuperAdmin, asyncHandler(async (req, res) => {
    await logAudit(req, "revenue_health_scoring.manual_trigger", "revenue_scoring", null, {
      triggeredBy: req.session?.userId ?? "unknown",
    }).catch(() => { /* ikke-blokkerende */ });

    const { processRevenueHealthScoring } = await import("../scheduler/revenue-health-scoring");
    const stats = await processRevenueHealthScoring();
    res.json({ ok: true, ...stats });
  }));

  // -----------------------------------------------------------------------
  // Task #3145 — Agent Control Tower API
  //
  // GET  /api/admin/revenue/agents/kpis           — KPI per agenttype (30d)
  // GET  /api/admin/revenue/agents/runs           — liste kjøringer
  // PATCH /api/admin/revenue/agents/:type/config  — toggle/policy-endring
  // POST /api/admin/revenue/agents/eval           — manuell eval (superadmin)
  // -----------------------------------------------------------------------
  app.get("/api/admin/revenue/agents/kpis", requireAdmin, asyncHandler(async (req, res) => {
    const { getAgentKpis } = await import("../services/agents/agent-runner");
    const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : "matrixcore";
    const kpis = await getAgentKpis(tenantId);
    res.json(kpis);
  }));

  // GET /api/admin/revenue/agents/kpis/trend?weeks=8
  //   Returnerer uke-for-uke suksessrate og reddet MRR per agenttype.
  //   Svar: { [agentType]: [{ weekStart, successRate, savedMrrOre, totalRuns }] }
  app.get("/api/admin/revenue/agents/kpis/trend", requireAdmin, asyncHandler(async (req, res) => {
    const weeksRaw = Number(req.query.weeks ?? 8);
    const weeks = Math.min(26, Math.max(1, Number.isFinite(weeksRaw) ? weeksRaw : 8));
    const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : "matrixcore";

    await ensureTables();

    const rows = (await db.execute(sql`
      SELECT
        agent_type,
        DATE_TRUNC('week', created_at)::date AS week_start,
        COUNT(*)::int AS total_runs,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE outcome = 'success') / NULLIF(COUNT(*), 0)
        )::int AS success_rate,
        COALESCE(SUM(saved_mrr_ore), 0)::bigint AS saved_mrr_ore
      FROM agent_runs
      WHERE tenant_id = ${tenantId}
        AND created_at >= NOW() - (${weeks} * INTERVAL '1 week')
      GROUP BY agent_type, week_start
      ORDER BY agent_type, week_start ASC
    `)).rows as Array<{
      agent_type: string;
      week_start: string;
      total_runs: number;
      success_rate: number;
      saved_mrr_ore: string | number;
    }>;

    const result: Record<string, Array<{
      weekStart: string;
      successRate: number;
      savedMrrOre: number;
      totalRuns: number;
    }>> = {};

    for (const r of rows) {
      if (!result[r.agent_type]) result[r.agent_type] = [];
      result[r.agent_type].push({
        weekStart: String(r.week_start).slice(0, 10),
        successRate: r.success_rate ?? 0,
        savedMrrOre: Number(r.saved_mrr_ore ?? 0),
        totalRuns: r.total_runs,
      });
    }

    res.json(result);
  }));

  app.get("/api/admin/revenue/agents/runs", requireAdmin, asyncHandler(async (req, res) => {
    const { listAgentRuns } = await import("../services/agents/agent-runner");
    const agentType = typeof req.query.agentType === "string" && req.query.agentType
      ? (req.query.agentType as import("@shared/schema/agent-runs").AgentType)
      : undefined;
    const outcome = typeof req.query.outcome === "string" && req.query.outcome
      ? (req.query.outcome as import("@shared/schema/agent-runs").AgentRunOutcome)
      : undefined;
    const limitRaw = Number(req.query.limit ?? 50);
    const limit = Math.min(200, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 50));
    const offsetRaw = Number(req.query.offset ?? 0);
    const offset = Math.max(0, Number.isFinite(offsetRaw) ? offsetRaw : 0);

    const sinceRaw = typeof req.query.since === "string" ? req.query.since : undefined;
    const since = sinceRaw ? new Date(sinceRaw) : undefined;

    const result = await listAgentRuns({ agentType, outcome, limit, offset, since });
    res.json(result);
  }));

  app.patch("/api/admin/revenue/agents/:agentType/config", requireSuperAdmin, asyncHandler(async (req, res) => {
    const { agentType } = req.params;
    const { updateAgentConfig } = await import("../services/agents/agent-runner");
    const schema = z.object({
      enabled: z.boolean().optional(),
      approvalThreshold: z.enum(["low", "medium", "high"]).optional(),
      promptVersion: z.string().optional(),
    });
    const body = schema.parse(req.body);
    await updateAgentConfig(
      agentType as import("@shared/schema/agent-runs").AgentType,
      body,
      req.session?.userId ?? "admin",
    );
    await logAudit(req, "agent_config.update", "agent_configs", agentType, body).catch(() => {});
    res.json({ ok: true });
  }));

  // Task #3205 — Hent varslings-kanal-innstilling for agent-godkjennings-varsler
  app.get("/api/admin/revenue/agents/notify-settings", requireSuperAdmin, asyncHandler(async (req, res) => {
    const { getSystemSetting } = await import("../storage/fronts");
    const setting = await getSystemSetting<{ channels: string; adminPhone?: string }>(
      SYSTEM_SETTING_KEYS.AGENT_APPROVAL_NOTIFY,
    );
    res.json({
      channels: setting?.channels ?? "email",
      adminPhone: setting?.adminPhone ?? "",
    });
  }));

  // Task #3205 — Oppdater varslings-kanal-innstilling for agent-godkjennings-varsler
  app.patch("/api/admin/revenue/agents/notify-settings", requireSuperAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({
      channels: z.enum(["email", "sms", "both"]),
      adminPhone: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const { setSystemSetting } = await import("../storage/fronts");
    await setSystemSetting(SYSTEM_SETTING_KEYS.AGENT_APPROVAL_NOTIFY, {
      channels: body.channels,
      adminPhone: body.adminPhone ?? "",
    });
    await logAudit(req, "agent_approval_notify.update", "system_settings", "agent_approval_notify", body).catch(() => {});
    res.json({ ok: true });
  }));

  app.post("/api/admin/revenue/agents/eval", requireSuperAdmin, asyncHandler(async (req, res) => {
    const { loadEvalStats, generateEvalSummary } = await import("../scheduler/agent-eval-job");
    const stats = await loadEvalStats();
    const summary = await generateEvalSummary(stats);
    res.json({ ok: true, stats, summary });
  }));

  // PATCH /api/admin/revenue/agents/:runId/approve — godkjenn eller avvis en agent-kjøring
  app.patch("/api/admin/revenue/agents/:runId/approve", requireAdmin, asyncHandler(async (req, res) => {
    const { runId } = req.params;
    const schema = z.object({
      action: z.enum(["approve", "reject"]),
      outcomeNote: z.string().optional(),
    });
    const { action, outcomeNote } = schema.parse(req.body);
    const { resolveAgentRunOutcome, getAgentRunById } = await import("../services/agents/agent-runner");

    const run = await getAgentRunById(runId);
    if (!run) {
      res.status(404).json({ error: "Agent-kjøring ikke funnet" });
      return;
    }
    if (run.outcome !== "pending") {
      res.status(409).json({ error: "Kan bare godkjenne/avvise kjøringer med status pending" });
      return;
    }

    const approvedBy = req.session?.userId ?? req.session?.username ?? "admin";

    if (action === "approve") {
      await resolveAgentRunOutcome(runId, "success", { approvedBy });
      await logAudit(req, "agent_run.approved", "agent_runs", runId, { approvedBy }).catch(() => {});
    } else {
      await resolveAgentRunOutcome(runId, "rejected", { outcomeNote, approvedBy });
      await logAudit(req, "agent_run.rejected", "agent_runs", runId, { approvedBy, outcomeNote }).catch(() => {});
    }

    res.json({ ok: true });
  }));

  // -----------------------------------------------------------------------
  // Task #3171 — Back-fill MRR credits for already-closed revenue actions
  //
  // POST /api/admin/revenue/agents/backfill-outcomes  (superadmin only)
  //
  // Finner alle revenue_actions med status 'done' eller 'dismissed' som har
  // tilknyttede agent_runs-rader som fortsatt er stuck på outcome='pending',
  // og oppdaterer dem med korrekt outcome + saved_mrr_ore.
  //
  //   done      → outcome='success',  saved_mrr_ore = estimated_mrr_at_risk_ore
  //   dismissed → outcome='rejected', saved_mrr_ore = 0
  //
  // Idempotent: bare rader med outcome='pending' berøres.
  // -----------------------------------------------------------------------
  app.post("/api/admin/revenue/agents/backfill-outcomes", requireSuperAdmin, asyncHandler(async (req, res) => {
    await ensureTables();

    // done-handlinger: sett outcome='success' og kopier estimated_mrr_at_risk_ore
    const doneResult = await db.execute(sql`
      UPDATE agent_runs ar
      SET
        outcome      = 'success',
        saved_mrr_ore = COALESCE(ra.estimated_mrr_at_risk_ore, 0),
        outcome_note = 'backfill-outcomes',
        updated_at   = NOW()
      FROM revenue_actions ra
      WHERE ar.revenue_action_id = ra.id
        AND ra.status = 'done'
        AND ar.outcome = 'pending'
    `);

    // dismissed-handlinger: sett outcome='rejected', saved_mrr_ore=0
    const dismissedResult = await db.execute(sql`
      UPDATE agent_runs ar
      SET
        outcome      = 'rejected',
        saved_mrr_ore = 0,
        outcome_note = 'backfill-outcomes',
        updated_at   = NOW()
      FROM revenue_actions ra
      WHERE ar.revenue_action_id = ra.id
        AND ra.status = 'dismissed'
        AND ar.outcome = 'pending'
    `);

    const doneCount      = doneResult.rowCount ?? 0;
    const dismissedCount = dismissedResult.rowCount ?? 0;

    await logAudit(req, "agent_runs.backfill_outcomes", "agent_runs", null, {
      doneCount,
      dismissedCount,
      triggeredBy: req.session?.userId ?? "superadmin",
    }).catch(() => { /* ikke-blokkerende */ });

    res.json({
      ok: true,
      doneCount,
      dismissedCount,
      total: doneCount + dismissedCount,
    });
  }));
}
