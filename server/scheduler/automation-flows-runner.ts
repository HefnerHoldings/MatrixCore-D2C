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
import { eq, and, gte, isNotNull, desc, sql, lte } from "drizzle-orm";
import {
  automationFlows,
  orders,
  abandonedCarts,
  productReviews,
  type AutomationFlow,
} from "@shared/schema";
import { automationRuns, automationPendingSteps } from "@shared/schema/admin-modules";
import { startRun, finishRun } from "../services/automation/run-history";
import {
  computeFailureStreak,
  readFailureStreakThreshold,
  streakAlreadyAlerted,
  isFailureStreakAlertingPaused,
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
    // Task #1313 — Admin har eksplisitt pauset streak-varsling for
    // denne flowen (typisk testflow eller flow med kjent ustabil
    // integrasjon). Hopp over notifikasjonen helt; vi rører heller
    // ikke `activeFailureStreakAlerted`-flagget slik at varslene
    // gjenopptas korrekt når admin slår pausen av igjen.
    if (isFailureStreakAlertingPaused(settings)) return;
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

// Task #981 — Terskel for "unormalt høy skipped-tellingen"-varsel.
// Idempotens-guarden er forventet adferd, men hvis vi plutselig hopper
// over mange entiteter i samme tick (f.eks. 30+) kan det indikere at
// scheduler-en kjører mye sjeldnere enn forventet, eller at en flow
// nylig ble re-aktivert med stort etterslep. Vi varsler én gang per
// "episode" (flag i settings) — neste tick med skipped < terskel
// resetter flagget slik at nye episoder kan varsles.
const HIGH_SKIPPED_THRESHOLD = 30;

async function clearHighSkippedFlag(flow: AutomationFlow): Promise<void> {
  const settings = (flow.settings ?? {}) as Record<string, unknown>;
  if (settings.activeHighSkippedAlerted !== true) return;
  await mergeFlowSettings(flow.id, { activeHighSkippedAlerted: false });
}

async function maybeNotifyHighSkippedRate(
  flow: AutomationFlow,
  currentRunId: string,
  skippedCount: number,
  matchedCount: number,
): Promise<void> {
  try {
    if (skippedCount < HIGH_SKIPPED_THRESHOLD) {
      await clearHighSkippedFlag(flow);
      return;
    }
    // Re-les settings — andre samtidige skrivere kan ha endret flagget.
    const [row] = await db
      .select({ settings: automationFlows.settings })
      .from(automationFlows)
      .where(eq(automationFlows.id, flow.id))
      .limit(1);
    const settings = (row?.settings ?? {}) as Record<string, unknown>;
    if (settings.activeHighSkippedAlerted === true) return;

    await createAdminNotification(
      "automation_failed",
      `Automatisering hoppet over ${skippedCount} entiteter: ${flow.name}`,
      `Idempotens-guarden ekskluderte ${skippedCount} ordre/kurver fra siste tick (terskel ${HIGH_SKIPPED_THRESHOLD}, kjørte ${matchedCount}). Sjekk Kjørings-loggen for detaljer.`,
      `/admin/matrixcore/auto?flowId=${flow.id}&tab=runs`,
    );
    await mergeFlowSettings(flow.id, { activeHighSkippedAlerted: true });
    const [cur] = await db.select({ details: automationRuns.details }).from(automationRuns).where(eq(automationRuns.id, currentRunId)).limit(1);
    const curDetails = (cur?.details ?? {}) as Record<string, unknown>;
    await db
      .update(automationRuns)
      .set({ details: { ...curDetails, highSkippedAlertSent: true, skippedThreshold: HIGH_SKIPPED_THRESHOLD } })
      .where(eq(automationRuns.id, currentRunId));
  } catch (err) {
    logger.warn(TAG, `High-skipped notify failed for flow ${flow.id}: ${String(err)}`);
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

// Task #656 — En `delay`-node "sover" grafen: traverseringen stopper
// på den, og dens downstream-edges materialiseres som pending-rader
// med `scheduledAt = now + delay`. Når raden vekkes plukkes hver
// nextNodeId opp som ny startnode for samme flow + samme context.
export interface PendingContinuation {
  delayNodeId: string;
  nextNodeId: string;
  delayMs: number;
}

// Parser en delay-nodes config til antall millisekunder å sove.
// Aksepterer `{ amount, unit }` der unit ∈ "minutes" | "hours" | "days".
// Negative/NaN-verdier behandles som 0 slik at en feilkonfigurert node
// ikke "henger" en flow for alltid — admin ser raskt at noden ikke gjør
// noe nyttig og kan rette opp.
export function parseDelayMs(node: FlowNode): number {
  const cfg = (node.config ?? {}) as Record<string, unknown>;
  const rawAmount = typeof cfg.amount === "number" ? cfg.amount : Number(cfg.amount ?? 0);
  const amount = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 0;
  const unit = String(cfg.unit ?? "minutes");
  const unitMs = unit === "days" ? 86_400_000 : unit === "hours" ? 3_600_000 : 60_000;
  return Math.floor(amount * unitMs);
}

// Pure traversering — returnerer både besøks-rekkefølgen og en liste
// med pending continuations (én per outgoing edge fra hver delay-node
// vi traff). Brukes både av walkGraph og av tester.
export function traverseGraph(
  graph: FlowGraph,
  start: FlowNode,
  ctx: Record<string, unknown>,
): { visited: string[]; pending: PendingContinuation[] } {
  const visited = new Set<string>();
  const order: string[] = [];
  const pending: PendingContinuation[] = [];
  const queue: string[] = [start.id];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const node = graph.nodes.find((n) => n.id === cur);
    if (!node) continue;
    order.push(cur);
    if (node.type === "delay") {
      // Stopp traverseringen her — downstream-noder skal kjøres senere
      // som egne pending-steg, ikke i samme tick.
      const delayMs = parseDelayMs(node);
      for (const e of graph.edges.filter((x) => x.from === cur)) {
        pending.push({ delayNodeId: cur, nextNodeId: e.to, delayMs });
      }
      continue;
    }
    const chosenBranch = node.type === "branch" ? (evaluateBranch(node, ctx) ? "true" : "false") : null;
    for (const e of graph.edges.filter((x) => x.from === cur)) {
      if (chosenBranch !== null && e.branch && e.branch !== chosenBranch) continue;
      queue.push(e.to);
    }
  }
  return { visited: order, pending };
}

// Bakoverkompatibel — legacy API som kun returnerer visited-listen.
// Tester for branch-traversering bruker fortsatt denne signaturen.
export function visitedNodeOrder(graph: FlowGraph, trigger: FlowNode, ctx: Record<string, unknown>): string[] {
  return traverseGraph(graph, trigger, ctx).visited;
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

// Traverserer grafen fra startnoden i én gitt context. Action-
// noder utføres i besøks-rekkefølge; branch-noder velger hvilken
// edge-gren som skal følges; delay-noder stopper traverseringen og
// returneres som pending continuations. Visited-sett forhindrer løkker.
// Returnerer både utførte actions, hele besøks-sporet og evt. pending
// continuations som kalleren må persistere som rader i
// `automation_pending_steps`.
async function walkGraph(
  graph: FlowGraph,
  start: FlowNode,
  ctx: Record<string, unknown>,
  frontId: string | null,
  entity?: EntityContext,
): Promise<{ executed: ExecutedAction[]; visited: string[]; pending: PendingContinuation[] }> {
  const executed: ExecutedAction[] = [];
  const { visited, pending } = traverseGraph(graph, start, ctx);
  for (const id of visited) {
    const node = graph.nodes.find((n) => n.id === id);
    if (node?.type === "action") {
      executed.push(await executeAction(node, ctx, frontId, entity));
    }
  }
  return { executed, visited, pending };
}

async function persistPendingContinuations(
  flow: AutomationFlow,
  pending: PendingContinuation[],
  ctx: Record<string, unknown>,
  entity: EntityContext | undefined,
): Promise<number> {
  if (pending.length === 0) return 0;
  const now = Date.now();
  const rows = pending.map((p) => ({
    flowId: flow.id,
    frontId: flow.frontId ?? null,
    delayNodeId: p.delayNodeId,
    nextNodeId: p.nextNodeId,
    context: ctx as Record<string, unknown>,
    entity: (entity ?? null) as Record<string, unknown> | null,
    scheduledAt: new Date(now + p.delayMs),
  }));
  try {
    await db.insert(automationPendingSteps).values(rows);
    // Returnerer faktisk antall persisterte rader så `pendingScheduled`
    // i automation_runs.details aldri over-rapporterer (review-feedback
    // task #656): hvis insert feiler skal admin se 0 — ikke "5 venter"
    // når ingenting er køet.
    return rows.length;
  } catch (err) {
    logger.warn(TAG, `Failed to persist ${rows.length} pending step(s) for flow ${flow.id}: ${String(err)}`);
    return 0;
  }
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

// Task #981 — entitet som ble hoppet over pga. idempotens-guard.
// Lagres i details slik at admin kan se "Hoppet over (allerede prosessert)"
// i logg-detaljen, med samme deep-link-form som executed-grupper.
export interface SkippedEntity {
  entityId: string;
  entityKind: "order" | "cart";
  entityLabel?: string | null;
}

interface TriggerResult {
  matched: number;
  executed: ExecutedAction[];
  visited: string[];
  processedEntityIds: string[];
  pendingScheduled: number;
  skippedEntities: SkippedEntity[];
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
  const out: TriggerResult = { matched: 0, executed: [], visited: [], processedEntityIds: [], pendingScheduled: 0, skippedEntities: [] };

  // Manuell kjøring: gå grafen én gang med tomt context. Idempotens
  // omgås bevisst — admin har eksplisitt klikket "Kjør nå".
  if (manual || flow.trigger === "manual") {
    out.matched = 1;
    const ctx = { manual: true, flowName: flow.name };
    const { executed, visited, pending } = await walkGraph(graph, trigger, ctx, flow.frontId);
    out.executed.push(...executed);
    for (const id of visited) if (!out.visited.includes(id)) out.visited.push(id);
    if (pending.length > 0) {
      out.pendingScheduled += await persistPendingContinuations(flow, pending, ctx, undefined);
    }
    return out;
  }

  switch (flow.trigger) {
    case "order_created": {
      // Plukk ordre fra siste 60 min. Vi henter ALLE i vinduet og
      // partisjonerer i "skipped" (allerede prosessert i tidligere
      // tick) vs "to-process". Tidligere brukte vi notInArray for å
      // ekskludere skipped på serversiden — nå tar vi dem inn slik at
      // admin kan se hvilke entiteter idempotens-guarden hoppet over
      // (Task #981). Uten denne guarden ville samme ordre fyrt off
      // send_email på hver 5-min scheduler-tick i opptil 12 ganger
      // før den faller utenfor 60-min-vinduet.
      const since = new Date(Date.now() - 60 * 60 * 1000);
      const cond = and(
        gte(orders.createdAt, since),
        flow.frontId ? eq(orders.frontId, flow.frontId) : undefined,
      );
      const all = await db
        .select({
          id: orders.id, wooOrderId: orders.wooOrderId, firstName: orders.firstName,
          email: orders.email, phone: orders.phone, orderValue: orders.orderValue,
        })
        .from(orders).where(cond).orderBy(desc(orders.createdAt)).limit(50);
      const recent: typeof all = [];
      for (const ord of all) {
        if (alreadyProcessed.has(ord.id)) {
          out.skippedEntities.push({
            entityId: ord.id,
            entityKind: "order",
            entityLabel: ord.wooOrderId ?? null,
          });
        } else {
          recent.push(ord);
        }
      }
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
        const { executed, visited, pending } = await walkGraph(graph, trigger, ctx, flow.frontId, entity);
        out.executed.push(...executed);
        for (const id of visited) if (!out.visited.includes(id)) out.visited.push(id);
        if (pending.length > 0) {
          out.pendingScheduled += await persistPendingContinuations(flow, pending, ctx, entity);
        }
      }
      return out;
    }
    case "cart_abandoned": {
      const all = await db
        .select({ id: abandonedCarts.id, email: abandonedCarts.email, phone: abandonedCarts.phone, firstName: abandonedCarts.firstName })
        .from(abandonedCarts)
        .where(and(
          isNotNull(abandonedCarts.email),
          eq(abandonedCarts.smsSent, false),
        ))
        .limit(50);
      // Task #981 — partisjoner i skipped vs to-process slik at admin
      // kan se hvilke kurver som ble hoppet over av idempotens-guarden.
      const recent: typeof all = [];
      for (const cart of all) {
        if (alreadyProcessed.has(cart.id)) {
          out.skippedEntities.push({
            entityId: cart.id,
            entityKind: "cart",
            entityLabel: cart.email ?? cart.phone ?? null,
          });
        } else {
          recent.push(cart);
        }
      }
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
        const { executed, visited, pending } = await walkGraph(graph, trigger, ctx, flow.frontId, entity);
        out.executed.push(...executed);
        for (const id of visited) if (!out.visited.includes(id)) out.visited.push(id);
        if (pending.length > 0) {
          out.pendingScheduled += await persistPendingContinuations(flow, pending, ctx, entity);
        }
      }
      return out;
    }
    default:
      return out;
  }
}

async function executeFlow(flow: AutomationFlow, manual: boolean): Promise<{ matched: number; executed: ExecutedAction[]; failures: number; visited: string[]; processedEntityIds: string[]; pendingScheduled: number; skippedEntities: SkippedEntity[] }> {
  const graph = parseGraph(flow);
  const triggers = findTriggerNodes(graph);
  // Dersom flow-grafen ikke har noder ennå, behandler vi den som
  // "evaluert" — vi teller match-count men utfører ingen actions.
  if (triggers.length === 0) {
    const matched = await evaluateTriggerMatchCount(flow);
    return { matched, executed: [], failures: 0, visited: [], processedEntityIds: [], pendingScheduled: 0, skippedEntities: [] };
  }
  // Last entity-set som denne flyten allerede har prosessert. Manuell
  // "Kjør nå" omgår denne sjekken inni runTrigger.
  const alreadyProcessed = manual ? new Set<string>() : await alreadyProcessedEntityIds(flow.id);
  let matched = 0;
  const executed: ExecutedAction[] = [];
  const visited: string[] = [];
  const processedEntityIds: string[] = [];
  let pendingScheduled = 0;
  const skippedEntities: SkippedEntity[] = [];
  const seenSkipped = new Set<string>();
  for (const t of triggers) {
    const r = await runTrigger(flow, graph, t, manual, alreadyProcessed);
    matched += r.matched;
    executed.push(...r.executed);
    for (const id of r.visited) if (!visited.includes(id)) visited.push(id);
    processedEntityIds.push(...r.processedEntityIds);
    pendingScheduled += r.pendingScheduled;
    for (const sk of r.skippedEntities) {
      if (seenSkipped.has(sk.entityId)) continue;
      seenSkipped.add(sk.entityId);
      skippedEntities.push(sk);
    }
    // Legg de nyprosesserte IDene inn i samme set slik at flere
    // trigger-noder i samme flow ikke prosesserer samme entitet.
    for (const id of r.processedEntityIds) alreadyProcessed.add(id);
  }
  const failures = executed.filter((x) => !x.ok).length;
  return { matched, executed, failures, visited, processedEntityIds, pendingScheduled, skippedEntities };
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
      const { matched, executed, failures, visited, processedEntityIds, pendingScheduled, skippedEntities } = await executeFlow(flow, false);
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
        // `pendingScheduled` viser hvor mange delay-baserte fortsettelser
        // som ble lagt på `automation_pending_steps` (Task #656).
        details: {
          trigger: flow.trigger,
          matched,
          executedCount: executed.length,
          failures,
          executed,
          visited,
          processedEntityIds,
          pendingScheduled,
          // Task #981 — eksponer entiteter som ble hoppet over av
          // idempotens-guarden slik at admin kan se dem i logg-detaljen.
          // `skippedEntityIds` beholdes for grep/back-compat.
          skippedEntities,
          skippedEntityIds: skippedEntities.map((s) => s.entityId),
        },
        suppressNotification: true,
      });
      if (failures > 0) await maybeNotifyFailureStreak(flow, runId);
      else await clearStreakAlertFlag(flow);
      await maybeNotifyHighSkippedRate(flow, runId, skippedEntities.length, matched);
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
    const { matched, executed, failures, visited, processedEntityIds, pendingScheduled, skippedEntities } = await executeFlow(flow, true);
    await db
      .update(automationFlows)
      .set({ lastRunAt: new Date(), updatedAt: new Date() })
      .where(eq(automationFlows.id, flow.id));
    const status = failures > 0 ? "failed" : "completed";
    await finishRun({
      runId,
      status,
      errorMessage: failures > 0 ? `${failures} av ${executed.length} actions feilet` : undefined,
      details: {
        trigger: flow.trigger,
        matched,
        executedCount: executed.length,
        failures,
        executed,
        visited,
        processedEntityIds,
        pendingScheduled,
        // Task #981 — manuell "Kjør nå" omgår idempotens, så
        // skippedEntities er normalt tom her, men feltet inkluderes
        // for skjema-kompatibilitet med scheduler-runs.
        skippedEntities,
        skippedEntityIds: skippedEntities.map((s) => s.entityId),
        manual: true,
      },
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

// ---------------------------------------------------------------------
// Task #656 — Pending steps (delay-fortsettelser).
// ---------------------------------------------------------------------
// `processPendingAutomationStepsJob` plukker rader fra
// `automation_pending_steps` der `scheduledAt <= now`, sletter raden
// (idempotens — samme step skal aldri kjøre to ganger), henter den
// tilhørende flow-en og resumerer traverseringen fra `nextNodeId`
// med samme context + entity som den opprinnelige walken.
//
// Hver pending step logges som sin egen `automation_runs`-rad slik at
// admin-Run-loggen viser "Vekket fra delay" eksplisitt og fortsatt får
// failure-varsel hvis en send_email/send_sms i resumeringen feiler.
//
// Vi bruker context-feltet fra raden direkte — entiteten kan ha endret
// seg i mellomtiden (f.eks. ordre kansellert), men vi vil bevare
// snapshot-en av "slik det så ut da ventetiden startet" for forutsigbar
// oppførsel. Branch-evaluering på enkle felter som `firstName`/`email`
// trenger ingen DB-roundtrip.
const PENDING_BATCH_SIZE = 50;

async function enrichContextForResume(
  ctx: Record<string, unknown>,
  entity: EntityContext | undefined,
): Promise<void> {
  if (!entity?.entityId) return;
  if (entity.entityKind === "order") {
    try {
      const reviewRows = await db
        .select({ id: productReviews.id })
        .from(productReviews)
        .where(eq(productReviews.orderId, entity.entityId))
        .limit(50);
      const count = reviewRows.length;
      ctx.hasReviews = count > 0 ? "true" : "false";
      ctx.reviewCount = count;
    } catch (err) {
      // DB-feil her skal ikke stoppe resuming — vi setter trygge defaults
      // slik at branch-evaluering på `hasReviews` faller tilbake på "false".
      logger.warn(TAG, `enrichContextForResume(orderId=${entity.entityId}) failed: ${String(err)}`);
      if (ctx.hasReviews === undefined) ctx.hasReviews = "false";
    }
  }
}

interface PendingResumeResult {
  ok: boolean;
  executedCount: number;
  failures: number;
  visited: string[];
  pendingScheduled: number;
}

async function resumePendingStep(
  flow: AutomationFlow,
  step: { id: string; nextNodeId: string; delayNodeId: string; context: unknown; entity: unknown },
): Promise<PendingResumeResult> {
  const graph = parseGraph(flow);
  const startNode = graph.nodes.find((n) => n.id === step.nextNodeId);
  if (!startNode) {
    // Noden er slettet siden steget ble planlagt — anses som ferdig
    // uten side-effekt. Vi rapporterer 0 executed og lar finishRun
    // markere det som completed.
    return { ok: true, executedCount: 0, failures: 0, visited: [], pendingScheduled: 0 };
  }
  const ctx = (step.context && typeof step.context === "object")
    ? { ...(step.context as Record<string, unknown>) }
    : {};
  const entity = (step.entity && typeof step.entity === "object")
    ? step.entity as EntityContext
    : undefined;
  // Task #656 — Berik context med "live" felter som er typiske å sjekke
  // ETTER en delay (f.eks. "skrev kunden anmeldelse i ventetiden?").
  // For ordre-entiteter slår vi opp `productReviews` og legger på
  // `hasReviews` ("true"/"false") + `reviewCount`. Branch-noder kan
  // bruke disse direkte uten å vite at de er DB-deriverte.
  await enrichContextForResume(ctx, entity);
  const { executed, visited, pending } = await walkGraph(graph, startNode, ctx, flow.frontId, entity);
  let pendingScheduled = 0;
  if (pending.length > 0) {
    pendingScheduled = await persistPendingContinuations(flow, pending, ctx, entity);
  }
  const failures = executed.filter((x) => !x.ok).length;
  return { ok: failures === 0, executedCount: executed.length, failures, visited, pendingScheduled };
}

export async function processPendingAutomationStepsJob(): Promise<void> {
  // Plukker ferdige steg. Kjører i én batch på inntil PENDING_BATCH_SIZE
  // for å holde tick-tiden lav når mange delays "modnes" samtidig.
  let due: Array<typeof automationPendingSteps.$inferSelect>;
  try {
    due = await db
      .select()
      .from(automationPendingSteps)
      .where(lte(automationPendingSteps.scheduledAt, new Date()))
      .orderBy(automationPendingSteps.scheduledAt)
      .limit(PENDING_BATCH_SIZE);
  } catch (err) {
    logger.warn(TAG, `List pending steps failed: ${String(err)}`);
    return;
  }
  if (due.length === 0) return;

  for (const step of due) {
    // Slett raden FØRST — hvis resume krasjer vil vi ikke kjøre
    // send_email/send_sms på nytt. Eventuelle feil rapporteres som
    // failed automation_run.
    try {
      await db.delete(automationPendingSteps).where(eq(automationPendingSteps.id, step.id));
    } catch (err) {
      logger.warn(TAG, `Delete pending step ${step.id} failed: ${String(err)}`);
      continue;
    }
    const [flow] = await db.select().from(automationFlows).where(eq(automationFlows.id, step.flowId)).limit(1);
    if (!flow) continue;
    // Review-feedback task #656: Hvis admin har deaktivert flow-en
    // siden delay-en startet, skal vi IKKE vekke side-effekter (e-post/SMS).
    // Raden er allerede slettet ovenfor, så pending-køen tømmes naturlig
    // og admin kan re-aktivere uten å få en bunke gamle send-out i fleisen.
    if (!flow.isActive) {
      logger.info(TAG, `Skipping resume of pending step for inactive flow "${flow.name}" (${flow.id})`);
      continue;
    }
    const runId = await startRun({
      kind: "automation_flow",
      referenceId: flow.id,
      frontId: flow.frontId,
      details: { trigger: flow.trigger, resumed: true, fromDelayNodeId: step.delayNodeId, nextNodeId: step.nextNodeId },
    });
    try {
      const r = await resumePendingStep(flow, step);
      const status = r.failures > 0 ? "failed" : "completed";
      await finishRun({
        runId,
        status,
        errorMessage: r.failures > 0 ? `${r.failures} av ${r.executedCount} actions feilet etter vekking` : undefined,
        details: {
          trigger: flow.trigger,
          resumed: true,
          fromDelayNodeId: step.delayNodeId,
          nextNodeId: step.nextNodeId,
          executedCount: r.executedCount,
          failures: r.failures,
          visited: r.visited,
          pendingScheduled: r.pendingScheduled,
        },
        notifyTitle: r.failures > 0 ? `Vekket automatisering feilet: ${flow.name}` : undefined,
        notifyLink: r.failures > 0 ? "/admin/matrixcore/auto" : undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await finishRun({
        runId,
        status: "failed",
        errorMessage: msg,
        notifyTitle: `Vekket automatisering feilet: ${flow.name}`,
        notifyLink: "/admin/matrixcore/auto",
      });
      logger.error(TAG, `Resume of pending step ${step.id} (flow "${flow.name}") failed: ${msg}`);
    }
  }
}
