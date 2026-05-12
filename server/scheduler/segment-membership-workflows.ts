// Task #2114 — Daglig snapshot/diff-trigger for workflow-noder av typen
// "segment_membership_changed".
//
// Datapipeline:
//   `recomputeSegment()` (tjenesten) skriver entered/exited-events til
//   `audience_segment_events` allerede. Denne joben plukker opp events
//   fra siste 24 t som matcher en aktiv workflow-trigger sin
//   (targetSegmentId, sourceSegmentId, direction) og fyrer workflow-en
//   pr. event/transisjon via `runWorkflow()`. Resultatet persisteres
//   til workflow_runs/workflow_node_runs.
//
// Transisjons-semantikk (kritisk):
//   - direction='in':  kunden ENTERED target. Hvis sourceSegmentId er
//                      satt, krever vi at kunden også EXITED source i
//                      samme vindu — dvs. en ekte source→target-
//                      transisjon (typisk for gjensidig eksklusive
//                      segmenter, f.eks. champions → at_risk).
//   - direction='out': kunden EXITED target. Hvis sourceSegmentId er
//                      satt, krever vi at kunden også ENTERED source i
//                      samme vindu (target→source-transisjon).
//   - direction='both': enten 'in'- eller 'out'-mønsteret matcher.
//
// Idempotens: én rad i den kanoniske `automation_runs`-tabellen
//   (kind='workflow_segment_membership_daily', reference_id=`${workflowId}:${day}`,
//   status='completed') pr. (workflow, UTC-dag). Speiler mønsteret fra
//   customer-health-daily.

import { db } from "../db";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { logger } from "../logger";
import {
  workflows,
  workflowRuns,
  workflowNodeRuns,
  audienceSegmentEvents,
  type Workflow,
} from "@shared/schema";
import { runWorkflow } from "../services/workflow-engine/engine";
import type { WorkflowGraph } from "../services/workflow-engine/types";

const TAG = "WorkflowSegmentMembership";
const RUN_KIND = "workflow_segment_membership_daily";
const TRIGGER_SUBTYPE = "segment_membership_changed";

interface TriggerConfig {
  nodeId: string;
  targetSegmentId: string;
  sourceSegmentId?: string;
  direction: "in" | "out" | "both";
}

let lastDailyKey: string | null = null;

function extractTriggers(graph: Workflow["graph"]): TriggerConfig[] {
  const out: TriggerConfig[] = [];
  if (!graph || !Array.isArray(graph.nodes)) return out;
  for (const node of graph.nodes) {
    if (node.type !== "trigger") continue;
    const data = (node.data ?? {}) as Record<string, unknown>;
    if (data.subtype !== TRIGGER_SUBTYPE) continue;
    const targetSegmentId = typeof data.targetSegmentId === "string" ? data.targetSegmentId : null;
    if (!targetSegmentId) continue;
    const directionRaw = typeof data.direction === "string" ? data.direction : "in";
    const direction = directionRaw === "out" || directionRaw === "both" ? directionRaw : "in";
    const sourceSegmentId = typeof data.sourceSegmentId === "string" && data.sourceSegmentId.length > 0
      ? data.sourceSegmentId
      : undefined;
    out.push({ nodeId: node.id, targetSegmentId, sourceSegmentId, direction });
  }
  return out;
}

async function persistRunInline(
  workflow: Workflow,
  triggerPayload: unknown,
  outcome: Awaited<ReturnType<typeof runWorkflow>>,
): Promise<void> {
  const [run] = await db.insert(workflowRuns).values({
    workflowId: workflow.id,
    workflowVersion: workflow.version,
    status: outcome.status,
    triggerSource: "schedule",
    triggerPayload: triggerPayload as Workflow["graph"] | null,
    durationMs: outcome.durationMs,
    errorMessage: outcome.errorMessage,
    nodeCount: outcome.nodeRuns.length,
    finishedAt: new Date(),
  }).returning();
  if (outcome.nodeRuns.length > 0) {
    await db.insert(workflowNodeRuns).values(
      outcome.nodeRuns.map((nr) => ({
        runId: run.id,
        nodeId: nr.nodeId,
        nodeType: nr.nodeType,
        nodeLabel: nr.nodeLabel,
        status: nr.status,
        input: nr.input as Workflow["graph"] | null,
        output: nr.output as Workflow["graph"] | null,
        durationMs: nr.durationMs,
        error: nr.error,
        startedAt: nr.startedAt,
      })),
    );
  }
}

interface TickResult {
  workflowsConsidered: number;
  workflowsTriggered: number;
  runsCreated: number;
  failed: number;
}

/**
 * Indeksert lookup-struktur over events i vindu-et:
 *   bySegmentKind.get(`${segmentId}:${kind}`) → Map<customerId, Event>.
 * Lar oss matche transisjons-par i O(1) pr. event.
 */
type EvRow = typeof audienceSegmentEvents.$inferSelect;

function indexEvents(rows: EvRow[]): Map<string, Map<string, EvRow>> {
  const out = new Map<string, Map<string, EvRow>>();
  for (const r of rows) {
    const key = `${r.segmentId}:${r.kind}`;
    let inner = out.get(key);
    if (!inner) { inner = new Map(); out.set(key, inner); }
    // Behold tidligste forekomst pr. customer (events kan dupliseres).
    if (!inner.has(r.customerId)) inner.set(r.customerId, r);
  }
  return out;
}

/**
 * Finn matchende (customer, transition)-par for én trigger.
 *  - direction='in':  base = entered(target). Hvis source satt → krev exited(source).
 *  - direction='out': base = exited(target). Hvis source satt → krev entered(source).
 *  - direction='both': union av begge.
 */
interface MatchedTransition {
  customerId: string;
  primaryEvent: EvRow;
  pairedEvent: EvRow | null;
  flow: "in" | "out";
}

function collectMatches(
  trig: TriggerConfig,
  index: Map<string, Map<string, EvRow>>,
): MatchedTransition[] {
  const matches: MatchedTransition[] = [];

  const evalSide = (flow: "in" | "out") => {
    const baseKind = flow === "in" ? "entered" : "exited";
    const pairKind = flow === "in" ? "exited" : "entered";
    const base = index.get(`${trig.targetSegmentId}:${baseKind}`);
    if (!base) return;
    const pair = trig.sourceSegmentId
      ? index.get(`${trig.sourceSegmentId}:${pairKind}`) ?? new Map<string, EvRow>()
      : null;
    for (const [customerId, ev] of base) {
      if (pair) {
        const paired = pair.get(customerId);
        if (!paired) continue; // krever ekte transisjon
        matches.push({ customerId, primaryEvent: ev, pairedEvent: paired, flow });
      } else {
        matches.push({ customerId, primaryEvent: ev, pairedEvent: null, flow });
      }
    }
  };

  if (trig.direction === "in" || trig.direction === "both") evalSide("in");
  if (trig.direction === "out" || trig.direction === "both") evalSide("out");
  return matches;
}

/**
 * Daily snapshot-tick. Plukker events fra siste 24 t og fyrer matchende
 * workflows. Idempotent pr. UTC-dag for hele jobben (in-memory throttle)
 * OG pr. (workflow, dag) i `automation_runs` (siste forsvar mot to noder).
 */
export async function processSegmentMembershipWorkflows(now: Date = new Date()): Promise<{ skipped: boolean; result?: TickResult }> {
  const dayKey = now.toISOString().slice(0, 10);
  if (lastDailyKey === dayKey) return { skipped: true };

  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const result: TickResult = { workflowsConsidered: 0, workflowsTriggered: 0, runsCreated: 0, failed: 0 };

  try {
    const active = await db
      .select()
      .from(workflows)
      .where(eq(workflows.isActive, true));

    const candidates: Array<{ wf: Workflow; triggers: TriggerConfig[] }> = [];
    for (const wf of active) {
      const triggers = extractTriggers(wf.graph as Workflow["graph"]);
      if (triggers.length > 0) candidates.push({ wf, triggers });
    }
    result.workflowsConsidered = candidates.length;
    if (candidates.length === 0) {
      lastDailyKey = dayKey;
      return { skipped: false, result };
    }

    // Hent ALLE relevante events i siste 24 t i én spørring (per
    // unik segmentId — både target OG source).
    const segmentIds = Array.from(new Set(
      candidates.flatMap((c) => c.triggers.flatMap((t) => t.sourceSegmentId ? [t.targetSegmentId, t.sourceSegmentId] : [t.targetSegmentId])),
    ));
    const events = await db
      .select()
      .from(audienceSegmentEvents)
      .where(and(
        inArray(audienceSegmentEvents.segmentId, segmentIds),
        gt(audienceSegmentEvents.createdAt, since),
      ));
    const index = indexEvents(events);

    for (const { wf, triggers } of candidates) {
      // Idempotens: speil customer-health-daily — sjekk completed-rad
      // før vi gjør noe mutativt for denne (workflow, dag).
      const refKey = `${wf.id}:${dayKey}`;
      try {
        const existing = (await db.execute(sql`
          SELECT id FROM automation_runs
          WHERE kind = ${RUN_KIND}
            AND reference_id = ${refKey}
            AND status = 'completed'
          LIMIT 1
        `)).rows;
        if (existing.length > 0) continue;
      } catch {
        // automation_runs kan mangle på en frisk DB — fortsett uten guard.
      }

      let firedHere = 0;
      for (const trig of triggers) {
        const matches = collectMatches(trig, index);
        for (const m of matches) {
          const payload = {
            triggerNodeId: trig.nodeId,
            customerId: m.customerId,
            segmentId: trig.targetSegmentId,
            sourceSegmentId: trig.sourceSegmentId ?? null,
            kind: m.primaryEvent.kind,
            direction: m.flow,
            transition: trig.sourceSegmentId
              ? (m.flow === "in"
                ? { from: trig.sourceSegmentId, to: trig.targetSegmentId }
                : { from: trig.targetSegmentId, to: trig.sourceSegmentId })
              : null,
            primaryEventId: m.primaryEvent.id,
            pairedEventId: m.pairedEvent?.id ?? null,
            occurredAt: m.primaryEvent.createdAt,
          };
          try {
            const outcome = await runWorkflow(wf.graph as WorkflowGraph, { triggerPayload: payload });
            await persistRunInline(wf, payload, outcome);
            result.runsCreated++;
            firedHere++;
            if (outcome.status === "failed") result.failed++;
          } catch (err) {
            result.failed++;
            logger.warn(TAG, `Workflow ${wf.id} kjøring feilet: ${String(err)}`);
          }
        }
      }
      if (firedHere > 0) result.workflowsTriggered++;

      // Marker (workflow, dag) som ferdig — speiler customer-health-daily.
      try {
        await db.execute(sql`
          INSERT INTO automation_runs (kind, reference_id, status, details, finished_at)
          VALUES (${RUN_KIND}, ${refKey}, 'completed',
                  ${JSON.stringify({ runs: firedHere, day: dayKey })}::jsonb,
                  NOW())
        `);
      } catch {
        // Ikke-kritisk — log only via TAG-loggen under.
      }
    }

    lastDailyKey = dayKey;
    logger.info(TAG, `Daily tick: considered=${result.workflowsConsidered} triggered=${result.workflowsTriggered} runs=${result.runsCreated} failed=${result.failed}`);
    return { skipped: false, result };
  } catch (err) {
    logger.error(TAG, `Daily tick failed: ${String(err)}`);
    return { skipped: false, result };
  }
}

// Hjelpe-export for tester: nullstill daily-throttle.
export function __resetSegmentMembershipWorkflowsThrottle(): void {
  lastDailyKey = null;
}

export type { TickResult };
