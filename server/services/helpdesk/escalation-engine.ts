// Task #2501 — Eskalerings-regel-motor.
// Evaluerer alle aktive `helpdesk_escalation_rules` pr. tenant og utfører
// listede actions når trigger-vilkårene er møtt. Idempotens er sikret pr.
// (rule × ticket × cooldownMinutes) via `helpdesk_escalation_events`.
import { and, desc, eq, gt, gte, lte, sql, isNull, or } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
  helpdeskEscalationRules,
  helpdeskEscalationEvents,
  helpdeskTickets,
  helpdeskTicketCsat,
  type HelpdeskEscalationRule,
} from "@shared/schema";
import { setTicketPriority, assignTicket } from "./queue-service";

const TAG = "HelpdeskEscalation";

export interface EscalationAction {
  type: "reassign" | "set_priority" | "notify_email";
  value: string;
}

export interface EscalationRuleConfig {
  // sla_breach
  scope?: "first_response" | "resolution" | "both";
  // negative_csat
  scoreLte?: number;
  withinDays?: number;
  minResponses?: number;
  // high_clv_priority
  clvOreThreshold?: number;
  setPriority?: string;
}

export interface EscalationPassResult {
  rulesEvaluated: number;
  rulesFired: number;
  actionsExecuted: number;
  errors: number;
}

function parseActions(raw: unknown): EscalationAction[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x) => x && typeof x === "object")
    .map((x) => x as Record<string, unknown>)
    .filter((x) => typeof x.type === "string" && typeof x.value === "string")
    .map((x) => ({ type: x.type as EscalationAction["type"], value: String(x.value) }));
}

function parseConfig(raw: unknown): EscalationRuleConfig {
  if (!raw || typeof raw !== "object") return {};
  return raw as EscalationRuleConfig;
}

async function executeActions(
  rule: HelpdeskEscalationRule,
  ticketId: string | null,
  customerId: string | null,
  actions: EscalationAction[],
  triggerDetails: Record<string, unknown>,
): Promise<number> {
  let executed = 0;
  for (const action of actions) {
    try {
      if (ticketId && action.type === "reassign") {
        await assignTicket(rule.tenantId, ticketId, action.value);
        executed++;
      } else if (ticketId && action.type === "set_priority") {
        await setTicketPriority(rule.tenantId, ticketId, action.value);
        executed++;
      } else if (action.type === "notify_email") {
        try {
          const { sendGenericEmail } = await import("../../email");
          const subject = `[Helpdesk eskalering] ${rule.name}`;
          const body = `<p>Eskalerings-regelen <b>${rule.name}</b> ble utløst (${rule.trigger}).</p><pre>${JSON.stringify(triggerDetails, null, 2)}</pre>`;
          await sendGenericEmail({
            to: action.value,
            subject,
            html: body,
            type: "helpdesk_escalation",
            relatedEntityType: "helpdesk_ticket",
            relatedEntityId: ticketId ?? rule.id,
            metadata: { ruleId: rule.id, trigger: rule.trigger },
          });
          executed++;
        } catch (err) {
          logger.warn(TAG, "notify_email feilet", { error: String(err), ruleId: rule.id });
        }
      }
    } catch (err) {
      logger.warn(TAG, `action ${action.type} feilet`, { error: String(err), ruleId: rule.id });
    }
  }
  await db.insert(helpdeskEscalationEvents).values({
    tenantId: rule.tenantId,
    ruleId: rule.id,
    ticketId: ticketId ?? null,
    customerId: customerId ?? null,
    trigger: rule.trigger,
    details: { ...triggerDetails, actionsExecuted: executed },
  });
  return executed;
}

async function recentlyFired(rule: HelpdeskEscalationRule, ticketId: string | null, now: Date): Promise<boolean> {
  const cutoff = new Date(now.getTime() - rule.cooldownMinutes * 60_000);
  const conds = [
    eq(helpdeskEscalationEvents.ruleId, rule.id),
    gte(helpdeskEscalationEvents.createdAt, cutoff),
  ];
  if (ticketId) conds.push(eq(helpdeskEscalationEvents.ticketId, ticketId));
  else conds.push(isNull(helpdeskEscalationEvents.ticketId));
  const [hit] = await db.select({ id: helpdeskEscalationEvents.id })
    .from(helpdeskEscalationEvents)
    .where(and(...conds))
    .limit(1);
  return !!hit;
}

async function evaluateSlaBreach(rule: HelpdeskEscalationRule, now: Date): Promise<{ fired: number; actions: number }> {
  const cfg = parseConfig(rule.config);
  const scope = cfg.scope ?? "both";
  const actions = parseActions(rule.actions);
  if (actions.length === 0) return { fired: 0, actions: 0 };

  const conds = [
    eq(helpdeskTickets.tenantId, rule.tenantId),
    sql`${helpdeskTickets.status} NOT IN ('solved','closed','spam')`,
  ];
  const overdueExpr = scope === "first_response"
    ? sql`(${helpdeskTickets.firstResponseDueAt} < ${now} AND ${helpdeskTickets.firstResponseAt} IS NULL)`
    : scope === "resolution"
    ? sql`(${helpdeskTickets.resolutionDueAt} < ${now} AND ${helpdeskTickets.resolvedAt} IS NULL)`
    : sql`((${helpdeskTickets.firstResponseDueAt} < ${now} AND ${helpdeskTickets.firstResponseAt} IS NULL) OR (${helpdeskTickets.resolutionDueAt} < ${now} AND ${helpdeskTickets.resolvedAt} IS NULL))`;
  conds.push(overdueExpr);

  const tickets = await db.select().from(helpdeskTickets).where(and(...conds)).limit(50);
  let fired = 0, executed = 0;
  for (const t of tickets) {
    if (await recentlyFired(rule, t.id, now)) continue;
    fired++;
    executed += await executeActions(rule, t.id, t.customerId ?? null, actions, {
      ticketNumber: t.ticketNumber,
      firstResponseDueAt: t.firstResponseDueAt,
      resolutionDueAt: t.resolutionDueAt,
      scope,
    });
  }
  return { fired, actions: executed };
}

async function evaluateNegativeCsat(rule: HelpdeskEscalationRule, now: Date): Promise<{ fired: number; actions: number }> {
  const cfg = parseConfig(rule.config);
  const scoreLte = typeof cfg.scoreLte === "number" ? cfg.scoreLte : 2;
  const withinDays = typeof cfg.withinDays === "number" ? cfg.withinDays : 30;
  const minResponses = typeof cfg.minResponses === "number" ? cfg.minResponses : 2;
  const since = new Date(now.getTime() - withinDays * 86_400_000);
  const actions = parseActions(rule.actions);
  if (actions.length === 0) return { fired: 0, actions: 0 };

  // Count negative CSAT-svar pr. assignee i vinduet.
  const rows = await db.execute<{ assignee: string; n: string }>(sql`
    SELECT t.assignee_user_id AS assignee, COUNT(*)::text AS n
      FROM helpdesk_ticket_csat c
      JOIN helpdesk_tickets t ON t.id = c.ticket_id
     WHERE c.tenant_id = ${rule.tenantId}
       AND c.score IS NOT NULL
       AND c.score <= ${scoreLte}
       AND c.answered_at >= ${since}
       AND t.assignee_user_id IS NOT NULL
     GROUP BY t.assignee_user_id
  `);
  const arr = (rows as unknown as { rows: Array<{ assignee: string; n: string }> }).rows ?? [];
  let fired = 0, executed = 0;
  for (const r of arr) {
    if (Number(r.n) < minResponses) continue;
    if (await recentlyFired(rule, null, now)) break; // global cooldown for non-ticket-scoped
    fired++;
    executed += await executeActions(rule, null, null, actions, {
      assigneeUserId: r.assignee,
      negativeResponses: Number(r.n),
      scoreLte, withinDays, minResponses,
    });
  }
  return { fired, actions: executed };
}

async function evaluateHighClvPriority(rule: HelpdeskEscalationRule, now: Date): Promise<{ fired: number; actions: number }> {
  const cfg = parseConfig(rule.config);
  const threshold = typeof cfg.clvOreThreshold === "number" ? cfg.clvOreThreshold : 100_000_00;
  const setPriority = cfg.setPriority ?? "high";
  // Effektive actions er enten det som ligger i rule.actions eller en
  // implisitt set_priority basert på cfg.setPriority.
  const declared = parseActions(rule.actions);
  const actions: EscalationAction[] = declared.length > 0
    ? declared
    : [{ type: "set_priority", value: setPriority }];

  // Open/new tickets hvor kunden har CLV ≥ threshold og prioriteten ennå
  // ikke er løftet. Vi spør mot `customers.clv_ore` hvis kolonnen finnes;
  // i mangel faller vi tilbake til ingen treff for å unngå krasj.
  let rows: Array<{ id: string; ticket_number: number; customer_id: string; clv_ore: number }>; 
  try {
    const r = await db.execute<{ id: string; ticket_number: number; customer_id: string; clv_ore: number }>(sql`
      SELECT t.id, t.ticket_number, t.customer_id, c.clv_ore
        FROM helpdesk_tickets t
        JOIN customers c ON c.id = t.customer_id
       WHERE t.tenant_id = ${rule.tenantId}
         AND t.status IN ('new','open','awaiting_agent','pending')
         AND t.priority NOT IN ('high','urgent')
         AND c.clv_ore IS NOT NULL
         AND c.clv_ore >= ${threshold}
       LIMIT 100
    `);
    rows = (r as unknown as { rows: typeof rows }).rows ?? [];
  } catch (err) {
    logger.warn(TAG, "high_clv_priority kunne ikke kjøre — customers.clv_ore mangler?", { error: String(err) });
    return { fired: 0, actions: 0 };
  }

  let fired = 0, executed = 0;
  for (const row of rows) {
    if (await recentlyFired(rule, row.id, now)) continue;
    fired++;
    executed += await executeActions(rule, row.id, row.customer_id, actions, {
      ticketNumber: row.ticket_number, clvOre: row.clv_ore, threshold,
    });
  }
  return { fired, actions: executed };
}

async function runRules(rules: HelpdeskEscalationRule[], now: Date): Promise<EscalationPassResult> {
  const result: EscalationPassResult = { rulesEvaluated: 0, rulesFired: 0, actionsExecuted: 0, errors: 0 };
  for (const rule of rules) {
    result.rulesEvaluated++;
    try {
      let res: { fired: number; actions: number } = { fired: 0, actions: 0 };
      if (rule.trigger === "sla_breach") res = await evaluateSlaBreach(rule, now);
      else if (rule.trigger === "negative_csat") res = await evaluateNegativeCsat(rule, now);
      else if (rule.trigger === "high_clv_priority") res = await evaluateHighClvPriority(rule, now);
      if (res.fired > 0) {
        result.rulesFired++;
        result.actionsExecuted += res.actions;
        await db.update(helpdeskEscalationRules)
          .set({ lastRunAt: now })
          .where(eq(helpdeskEscalationRules.id, rule.id));
      }
    } catch (err) {
      result.errors++;
      logger.warn(TAG, `regel ${rule.id} feilet`, { error: String(err) });
    }
  }
  if (result.rulesFired > 0 || result.errors > 0) {
    logger.info(TAG, `pass: rules=${result.rulesEvaluated} fired=${result.rulesFired} actions=${result.actionsExecuted} errors=${result.errors}`);
  }
  return result;
}

export async function runHelpdeskEscalations(now: Date = new Date()): Promise<EscalationPassResult> {
  let rules: HelpdeskEscalationRule[] = [];
  try {
    rules = await db.select().from(helpdeskEscalationRules)
      .where(eq(helpdeskEscalationRules.isActive, true));
  } catch (err) {
    logger.warn(TAG, "kunne ikke hente regler", { error: String(err) });
    return { rulesEvaluated: 0, rulesFired: 0, actionsExecuted: 0, errors: 0 };
  }
  return runRules(rules, now);
}

export async function runHelpdeskEscalationsForTenant(tenantId: string, now: Date = new Date()): Promise<EscalationPassResult> {
  let rules: HelpdeskEscalationRule[] = [];
  try {
    rules = await db.select().from(helpdeskEscalationRules)
      .where(and(
        eq(helpdeskEscalationRules.isActive, true),
        eq(helpdeskEscalationRules.tenantId, tenantId),
      ));
  } catch (err) {
    logger.warn(TAG, "kunne ikke hente regler for tenant", { tenantId, error: String(err) });
    return { rulesEvaluated: 0, rulesFired: 0, actionsExecuted: 0, errors: 0 };
  }
  return runRules(rules, now);
}
