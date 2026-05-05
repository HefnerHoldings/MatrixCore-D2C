// Task #636 — AutomatiseringsBygger runtime engine.
//
// Plukker opp automation_flows.isActive=true og kjører dem basert
// på trigger. For hver matchende hendelse traverserer vi nodes/edges
// fra trigger-noden og utfører action-noder (`send_email`, `send_sms`,
// `log`). Hvis flow-en ikke har noder ennå (kun trigger valgt i UI),
// teller vi match-count som et "evaluert"-resultat slik at status-
// pillen i admin er sannferdig.
//
// Node-form: { id: string, type: 'trigger' | 'action' | string,
//              kind?: string, config?: Record<string, unknown> }
// Edge-form: { from: string, to: string }
//
// Action-typer som er implementert:
//   - send_email     (krever to/subject/body i config; templater {{var}})
//   - send_sms       (krever to/body i config; templater {{var}})
//   - log            (no-op; legges i details for audit)
//
// Node-type 'branch' (Task #641) — simple if/else på context-felt.
// Config: { field: string, equals: string }. Edges fra branch-noder
// kan ha en `branch: "true" | "false"` markør; edges uten markør
// behandles som "begge" (legacy-grafer fortsetter å fungere).
import { db } from "../db";
import { eq, and, gte, isNotNull, desc, sql, notInArray } from "drizzle-orm";
import {
  automationFlows,
  orders,
  abandonedCarts,
  type AutomationFlow,
} from "@shared/schema";
import { automationRuns } from "@shared/schema/admin-modules";
import { startRun, finishRun } from "../services/automation/run-history";
import {
  computeFailureStreak,
  readFailureStreakThreshold,
  streakAlreadyAlerted,
  type StreakRun,
} from "../services/automation/failure-streak";
import { createAdminNotification } from "../notifications";
import { logger } from "../logger";

const TAG = "AutomationFlowsRunner";

// Task #680 — Streak-baserte admin-varsler. Idempotens-tilstanden
// (`activeFailureStreakAlerted`) lagres på selve flow-en
// (`automation_flows.settings`) — ikke på run-rader — slik at guarden
// fungerer for vilkårlig lange streaker uten å være avhengig av
// hvor mange historiske runs vi rekker å lese.
//
// Lifecycle:
//   - completed-run → clearStreakAlertFlag() (gir grønt lys for ny
//     varsling neste gang streaken når terskelen)
//   - failed-run + streak ≥ terskel + flag=false → send notifikasjon
//     + setStreakAlertFlag(true). Hver påfølgende failure ser flag=true
//     og hopper stille over.
async function mergeFlowSettings(
  flowId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  // Re-les for å få latest settings — andre samtidige skrivere
  // (canvas-areas etc.) skal ikke overskrives av vår merge.
  const [row] = await db.select({ settings: automationFlows.settings }).from(automationFlows).where(eq(automationFlows.id, flowId)).limit(1);
  const current = (row?.settings ?? {}) as Record<string, unknown>;
  await db
    .update(automationFlows)
    .set({ settings: { ...current, ...patch }, updatedAt: new Date() })
    .where(eq(automationFlows.id, flowId));
}

async function clearStreakAlertFlag(flow: AutomationFlow): Promise<void> {
  const settings = (flow.settings ?? {}) as Record<string, unknown>;
  // Skriv kun hvis flagget faktisk er satt — sparer en write per
  // happy-path-tick.
  if (settings.activeFailureStreakAlerted !== true) return;
  await mergeFlowSettings(flow.id, { activeFailureStreakAlerted: false });
}

async function maybeNotifyFailureStreak(
  flow: AutomationFlow,
  currentRunId: string,
): Promise<void> {
  try {
    const settings = (flow.settings ?? {}) as Record<string, unknown>;
    const threshold = readFailureStreakThreshold(settings);
    if (streakAlreadyAlerted(settings)) return;

    // Vi trenger bare å vite om de siste `threshold` runs alle er
    // failed. Henter litt ekstra (×2) som buffer for skipped-rader
    // som ikke bryter streaken.
    const limit = Math.max(threshold * 2, 10);
    const recent = await db
      .select({ id: automationRuns.id, status: automationRuns.status })
      .from(automationRuns)
      .where(and(
        eq(automationRuns.kind, "automation_flow"),
        eq(automationRuns.referenceId, flow.id),
      ))
      .orderBy(desc(automationRuns.startedAt))
      .limit(limit);
    const streak = computeFailureStreak(recent as unknown as StreakRun[]);
    if (streak < threshold) return;

    await createAdminNotification(
      "automation_failed",
      `Automatisering har feilet ${streak} ganger på rad: ${flow.name}`,
      `Terskelen for varsling er ${threshold} påfølgende feil. Åpne Kjørings-loggen for å se detaljer.`,
      `/admin/matrixcore/auto?flowId=${flow.id}&tab=runs`,
    );

    // Sett flow-level flag (idempotens for resten av streaken) +
    // stample current run med diagnose-info så Kjørings-loggen kan
    // vise "Streak-varsel sendt" på akkurat den raden.
    await mergeFlowSettings(flow.id, { activeFailureStreakAlerted: true });
    const [cur] = await db.select({ details: automationRuns.details }).from(automationRuns).where(eq(automationRuns.id, currentRunId)).limit(1);
    const curDetails = (cur?.details ?? {}) as Record<string, unknown>;
    await db
      .update(automationRuns)
      .set({ details: { ...curDetails, streakAlertSent: true, streakLength: streak, streakThreshold: threshold } })
      .where(eq(automationRuns.id, currentRunId));
  } catch (err) {
    logger.warn(TAG, `Streak-notify failed for flow ${flow.id}: ${String(err)}`);
  }
}

export interface FlowNode {
  id: string;
  type: string;
  kind?: string;
  config?: Record<string, unknown>;
}
export interface FlowEdge { from: string; to: string; branch?: "true" | "false" }
export interface FlowGraph { nodes: FlowNode[]; edges: FlowEdge[] }

function parseGraph(flow: AutomationFlow): FlowGraph {
  const nodes = Array.isArray(flow.nodes) ? (flow.nodes as FlowNode[]) : [];
  const edges = Array.isArray(flow.edges) ? (flow.edges as FlowEdge[]) : [];
  return { nodes, edges };
}

function interpolate(text: string, vars: Record<string, unknown>): string {
  return text.replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (_m, key) => {
    const val = vars[key];
    return val === undefined || val === null ? "" : String(val);
  });
}

function findTriggerNodes(graph: FlowGraph): FlowNode[] {
  return graph.nodes.filter((n) => n.type === "trigger");
}

// Evaluerer en branch-node mot context. Sammenligning er strengt
// streng-likhet på `field` mot `equals` (case-sensitive). Hvis
// `field` er tomt, returnerer vi true (no-op-branch).
export function evaluateBranch(node: FlowNode, ctx: Record<string, unknown>): boolean {
  const cfg = (node.config ?? {}) as Record<string, string | undefined>;
  const field = (cfg.field ?? "").trim();
  if (!field) return true;
  const expected = (cfg.equals ?? "").trim();
  const actual = ctx[field];
  if (actual === undefined || actual === null) return expected === "";
  return String(actual) === expected;
}

// Pure besøks-rekkefølge for grafen — uten side-effekter. Brukes både
// internt av walkGraph og av tester for å verifisere at branch-edges
// tolkes riktig (kun rett gren følges, false-grenens noder hoppes over).
export function visitedNodeOrder(graph: FlowGraph, trigger: FlowNode, ctx: Record<string, unknown>): string[] {
  const visited = new Set<string>();
  const order: string[] = [];
  const queue: string[] = [trigger.id];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const node = graph.nodes.find((n) => n.id === cur);
    if (!node) continue;
    order.push(cur);
    const chosenBranch = node.type === "branch" ? (evaluateBranch(node, ctx) ? "true" : "false") : null;
    for (const e of graph.edges.filter((x) => x.from === cur)) {
      if (chosenBranch !== null && e.branch && e.branch !== chosenBranch) continue;
      queue.push(e.to);
    }
  }
  return order;
}

// Task #679 — per-iterasjon entitet-kontekst (ordre/cart) som
// stamples på hver ExecutedAction slik at logg-detalj-panelet kan vise
// "Ordre RT-3284 · send_email feilet" og deep-linke til ordre-dialog
// eller Kunde-Hub. Manuell "Kjør nå" har ingen entitet → undefined.
export interface EntityContext {
  entityId: string;
  entityKind: "order" | "cart";
  /** Menneskelesbar etikett (wooOrderId for ordre, e-post for cart). */
  entityLabel?: string | null;
}

// Traverserer grafen fra trigger-noden i én gitt context. Action-
// noder utføres i besøks-rekkefølge; branch-noder velger hvilken
// edge-gren som skal følges. Visited-sett forhindrer løkker.
// Returnerer både utførte actions og hele besøks-sporet (incl. trigger
// + branch-noder) slik at UI kan markere ALLE besøkte noder etter
// "Kjør nå" — ikke bare action-noder.
async function walkGraph(
  graph: FlowGraph,
  trigger: FlowNode,
  ctx: Record<string, unknown>,
  frontId: string | null,
  entity?: EntityContext,
): Promise<{ executed: ExecutedAction[]; visited: string[] }> {
  const executed: ExecutedAction[] = [];
  const visited = visitedNodeOrder(graph, trigger, ctx);
  for (const id of visited) {
    const node = graph.nodes.find((n) => n.id === id);
    if (node?.type === "action") {
      executed.push(await executeAction(node, ctx, frontId, entity));
    }
  }
  return { executed, visited };
}

interface ExecutedAction {
  actionId: string;
  kind: string;
  ok: boolean;
  reason?: string;
  // Task #679 — entitet (ordre/cart) som denne action-en ble kjørt for.
  // Eldre runs i loggen mangler disse feltene; UI faller tilbake på
  // gruppefri visning når de er undefined.
  entityId?: string;
  entityKind?: "order" | "cart";
  entityLabel?: string | null;
}

async function executeAction(
  node: FlowNode,
  context: Record<string, unknown>,
  frontId: string | null,
  entity?: EntityContext,
): Promise<ExecutedAction> {
  const cfg = (node.config ?? {}) as Record<string, string | undefined>;
  const kind = node.kind ?? "log";
  const stamp = (r: Omit<ExecutedAction, "entityId" | "entityKind" | "entityLabel">): ExecutedAction =>
    entity
      ? { ...r, entityId: entity.entityId, entityKind: entity.entityKind, entityLabel: entity.entityLabel ?? null }
      : r;
  try {
    switch (kind) {
      case "send_email": {
        const to = interpolate(cfg.to ?? "", context);
        const subject = interpolate(cfg.subject ?? "", context);
        const body = interpolate(cfg.body ?? "", context);
        if (!to || !subject) {
          return stamp({ actionId: node.id, kind, ok: false, reason: "missing_to_or_subject" });
        }
        // Bruker eksisterende Resend-integrasjon via lazy import for å
        // unngå sirkulær avhengighet.
        const { sendAutomationEmail } = await import("../services/email/automation-email");
        const r = await sendAutomationEmail({ to, subject, html: body });
        return stamp({ actionId: node.id, kind, ok: r.ok, reason: r.error });
      }
      case "send_sms": {
        const to = interpolate(cfg.to ?? "", context);
        const body = interpolate(cfg.body ?? "", context);
        if (!to || !body) return stamp({ actionId: node.id, kind, ok: false, reason: "missing_to_or_body" });
        const { sendGenericSms } = await import("../sms");
        const r = await sendGenericSms({
          to, body,
          type: "automation_flow",
          frontId,
        });
        return stamp({ actionId: node.id, kind, ok: r.ok, reason: r.error });
      }
      case "log":
      default:
        return stamp({ actionId: node.id, kind, ok: true });
    }
  } catch (err) {
    return stamp({ actionId: node.id, kind, ok: false, reason: err instanceof Error ? err.message : String(err) });
  }
}

interface TriggerResult {
  matched: number;
  executed: ExecutedAction[];
  visited: string[];
  processedEntityIds: string[];
}

// Henter set av entityId-er som denne flow-en allerede har prosessert
// i tidligere kjøringer. Brukes som idempotens-guard slik at samme
// ordre/cart ikke trigger send_email/send_sms gjentatte ganger ved
// hver scheduler-tick.
async function alreadyProcessedEntityIds(flowId: string): Promise<Set<string>> {
  // Vi går 30 dager tilbake — lengre lookback er overkill når
  // trigger-vinduet er 60 min for ordre/24t for cart.
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  // jsonb_array_elements_text expanderer details->'processedEntityIds'
  // til én rad per id, slik at vi får distinct ids på serversiden.
  const rows = await db.execute<{ id: string }>(sql`
    SELECT DISTINCT jsonb_array_elements_text(${automationRuns.details}->'processedEntityIds') AS id
    FROM ${automationRuns}
    WHERE ${automationRuns.kind} = 'automation_flow'
      AND ${automationRuns.referenceId} = ${flowId}
      AND ${automationRuns.startedAt} >= ${since}
      AND ${automationRuns.details} ? 'processedEntityIds'
  `);
  const set = new Set<string>();
  for (const r of (rows as unknown as { rows: Array<{ id: string }> }).rows ?? []) {
    if (r.id) set.add(r.id);
  }
  return set;
}

async function runTrigger(
  flow: AutomationFlow,
  graph: FlowGraph,
  trigger: FlowNode,
  manual: boolean,
  alreadyProcessed: Set<string>,
): Promise<TriggerResult> {
  const out: TriggerResult = { matched: 0, executed: [], visited: [], processedEntityIds: [] };

  // Manuell kjøring: gå grafen én gang med tomt context. Idempotens
  // omgås bevisst — admin har eksplisitt klikket "Kjør nå".
  if (manual || flow.trigger === "manual") {
    out.matched = 1;
    const { executed, visited } = await walkGraph(graph, trigger, { manual: true, flowName: flow.name }, flow.frontId);
    out.executed.push(...executed);
    for (const id of visited) if (!out.visited.includes(id)) out.visited.push(id);
    return out;
  }

  switch (flow.trigger) {
    case "order_created": {
      // Plukk ordre fra siste 60 min, men ekskluder dem som denne
      // flyten allerede har prosessert (idempotens-set fra prior runs).
      // Uten denne guarden ville samme ordre fyrt off send_email på
      // hver 5-min scheduler-tick i opptil 12 ganger før den faller
      // utenfor 60-min-vinduet.
      const since = new Date(Date.now() - 60 * 60 * 1000);
      const excludeIds = Array.from(alreadyProcessed);
      const cond = and(
        gte(orders.createdAt, since),
        flow.frontId ? eq(orders.frontId, flow.frontId) : undefined,
        excludeIds.length > 0 ? notInArray(orders.id, excludeIds) : undefined,
      );
      const recent = await db
        .select({
          id: orders.id, wooOrderId: orders.wooOrderId, firstName: orders.firstName,
          email: orders.email, phone: orders.phone, orderValue: orders.orderValue,
        })
        .from(orders).where(cond).orderBy(desc(orders.createdAt)).limit(50);
      out.matched = recent.length;
      for (const ord of recent) {
        // `orderValue` lagres i kroner (ikke øre — se server/routes/orders.ts).
        // Brukes som {{totalAmount}} i send_email/sms-maler.
        const totalAmount = ord.orderValue ?? 0;
        const ctx = {
          orderId: ord.id, orderNumber: ord.wooOrderId ?? ord.id,
          firstName: ord.firstName ?? "kunde",
          email: ord.email ?? "",
          phone: ord.phone ?? "",
          totalAmount,
          flowName: flow.name,
        };
        out.processedEntityIds.push(ord.id);
        // Task #679 — stample entityId/entityKind/entityLabel på hver
        // executed action slik at logg-detalj-panelet kan vise hvilken
        // ordre som feilet og deep-linke til ordre-dialog.
        const entity: EntityContext = {
          entityId: ord.id,
          entityKind: "order",
          entityLabel: ord.wooOrderId ?? null,
        };
        const { executed, visited } = await walkGraph(graph, trigger, ctx, flow.frontId, entity);
        out.executed.push(...executed);
        for (const id of visited) if (!out.visited.includes(id)) out.visited.push(id);
      }
      return out;
    }
    case "cart_abandoned": {
      const excludeIds = Array.from(alreadyProcessed);
      const recent = await db
        .select({ id: abandonedCarts.id, email: abandonedCarts.email, phone: abandonedCarts.phone, firstName: abandonedCarts.firstName })
        .from(abandonedCarts)
        .where(and(
          isNotNull(abandonedCarts.email),
          eq(abandonedCarts.smsSent, false),
          excludeIds.length > 0 ? notInArray(abandonedCarts.id, excludeIds) : undefined,
        ))
        .limit(50);
      out.matched = recent.length;
      for (const cart of recent) {
        const ctx = {
          cartId: cart.id, email: cart.email ?? "", phone: cart.phone ?? "",
          firstName: cart.firstName ?? "kunde", flowName: flow.name,
        };
        out.processedEntityIds.push(cart.id);
        // Task #679 — stample entitet på hver action; bruker e-post som
        // menneskelesbar etikett (carts har ingen ordrenummer).
        const entity: EntityContext = {
          entityId: cart.id,
          entityKind: "cart",
          entityLabel: cart.email ?? cart.phone ?? null,
        };
        const { executed, visited } = await walkGraph(graph, trigger, ctx, flow.frontId, entity);
        out.executed.push(...executed);
        for (const id of visited) if (!out.visited.includes(id)) out.visited.push(id);
      }
      return out;
    }
    default:
      return out;
  }
}

async function executeFlow(flow: AutomationFlow, manual: boolean): Promise<{ matched: number; executed: ExecutedAction[]; failures: number; visited: string[]; processedEntityIds: string[] }> {
  const graph = parseGraph(flow);
  const triggers = findTriggerNodes(graph);
  // Dersom flow-grafen ikke har noder ennå, behandler vi den som
  // "evaluert" — vi teller match-count men utfører ingen actions.
  if (triggers.length === 0) {
    const matched = await evaluateTriggerMatchCount(flow);
    return { matched, executed: [], failures: 0, visited: [], processedEntityIds: [] };
  }
  // Last entity-set som denne flyten allerede har prosessert. Manuell
  // "Kjør nå" omgår denne sjekken inni runTrigger.
  const alreadyProcessed = manual ? new Set<string>() : await alreadyProcessedEntityIds(flow.id);
  let matched = 0;
  const executed: ExecutedAction[] = [];
  const visited: string[] = [];
  const processedEntityIds: string[] = [];
  for (const t of triggers) {
    const r = await runTrigger(flow, graph, t, manual, alreadyProcessed);
    matched += r.matched;
    executed.push(...r.executed);
    for (const id of r.visited) if (!visited.includes(id)) visited.push(id);
    processedEntityIds.push(...r.processedEntityIds);
    // Legg de nyprosesserte IDene inn i samme set slik at flere
    // trigger-noder i samme flow ikke prosesserer samme entitet.
    for (const id of r.processedEntityIds) alreadyProcessed.add(id);
  }
  const failures = executed.filter((x) => !x.ok).length;
  return { matched, executed, failures, visited, processedEntityIds };
}

async function evaluateTriggerMatchCount(flow: AutomationFlow): Promise<number> {
  const since = new Date(Date.now() - 60 * 60 * 1000);
  switch (flow.trigger) {
    case "order_created": {
      const cond = and(
        gte(orders.createdAt, since),
        flow.frontId ? eq(orders.frontId, flow.frontId) : undefined,
      );
      const rows = await db.select({ id: orders.id }).from(orders).where(cond).limit(500);
      return rows.length;
    }
    case "cart_abandoned": {
      const rows = await db
        .select({ id: abandonedCarts.id })
        .from(abandonedCarts)
        .where(and(isNotNull(abandonedCarts.phone), gte(abandonedCarts.createdAt, since)))
        .limit(500);
      return rows.length;
    }
    default:
      return 0;
  }
}

export async function processAutomationFlowsJob(): Promise<void> {
  let active: AutomationFlow[];
  try {
    active = await db
      .select()
      .from(automationFlows)
      .where(eq(automationFlows.isActive, true));
  } catch (err) {
    logger.warn(TAG, `List automation flows failed: ${String(err)}`);
    return;
  }
  if (active.length === 0) return;

  for (const flow of active) {
    if (flow.trigger === "manual") continue;
    const runId = await startRun({
      kind: "automation_flow",
      referenceId: flow.id,
      frontId: flow.frontId,
      details: { trigger: flow.trigger },
    });
    try {
      const { matched, executed, failures, visited, processedEntityIds } = await executeFlow(flow, false);
      await db
        .update(automationFlows)
        .set({ lastRunAt: new Date(), updatedAt: new Date() })
        .where(eq(automationFlows.id, flow.id));
      // Kjøringen markeres som failed hvis NOEN action feilet — slik
      // får admin en ærlig pille i UI (ikke "OK" når action feilet).
      const status = failures > 0 ? "failed" : "completed";
      // Task #680 — Vi suppresser per-run-notifikasjonen fra
      // finishRun og lar maybeNotifyFailureStreak være eneste
      // alerting-path for automation flows. Det forhindrer dobbelt-
      // varsling: admin får én notifikasjon når streaken når
      // terskelen, ikke en notifikasjon per failed-tick.
      await finishRun({
        runId,
        status,
        errorMessage: failures > 0 ? `${failures} av ${executed.length} actions feilet` : undefined,
        // processedEntityIds lagres slik at neste tick kan ekskludere
        // disse — gir per-flow idempotens uten egen claim-tabell.
        // `visited` lagres så UI kan markere ALLE besøkte noder
        // (trigger + branch + action), ikke bare action-IDene.
        details: { trigger: flow.trigger, matched, executedCount: executed.length, failures, executed, visited, processedEntityIds },
        suppressNotification: true,
      });
      if (failures > 0) await maybeNotifyFailureStreak(flow, runId);
      else await clearStreakAlertFlag(flow);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await finishRun({
        runId,
        status: "failed",
        errorMessage: msg,
        suppressNotification: true,
      });
      await maybeNotifyFailureStreak(flow, runId);
      logger.error(TAG, `Flow "${flow.name}" failed: ${msg}`);
    }
  }
}

export async function runAutomationFlowNow(flowId: string): Promise<{ ok: boolean; matchCount?: number; executed?: number; error?: string }> {
  const [flow] = await db.select().from(automationFlows).where(eq(automationFlows.id, flowId)).limit(1);
  if (!flow) return { ok: false, error: "not_found" };
  const runId = await startRun({
    kind: "automation_flow",
    referenceId: flow.id,
    frontId: flow.frontId,
    details: { trigger: flow.trigger, manual: true },
  });
  try {
    const { matched, executed, failures, visited, processedEntityIds } = await executeFlow(flow, true);
    await db
      .update(automationFlows)
      .set({ lastRunAt: new Date(), updatedAt: new Date() })
      .where(eq(automationFlows.id, flow.id));
    const status = failures > 0 ? "failed" : "completed";
    await finishRun({
      runId,
      status,
      errorMessage: failures > 0 ? `${failures} av ${executed.length} actions feilet` : undefined,
      details: { trigger: flow.trigger, matched, executedCount: executed.length, failures, executed, visited, processedEntityIds, manual: true },
      notifyTitle: failures > 0 ? `Automatisering feilet: ${flow.name}` : undefined,
      notifyLink: failures > 0 ? "/admin/matrixcore/auto" : undefined,
    });
    return { ok: failures === 0, matchCount: matched, executed: executed.length, error: failures > 0 ? `${failures} action(s) failed` : undefined };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await finishRun({
      runId,
      status: "failed",
      errorMessage: msg,
      notifyTitle: `Automatisering feilet: ${flow.name}`,
      notifyLink: "/admin/matrixcore/auto",
    });
    return { ok: false, error: msg };
  }
}
