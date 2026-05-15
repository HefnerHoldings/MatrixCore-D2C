// Task #484 — Workflow-engine. Tar en graf og en trigger-payload og
// walker noder via edges. Per node-kjøring lagres en rad i
// `workflow_node_runs` med input/output, varighet og evt. feil.
//
// Støttede node-typer (se `types.ts`):
//   - trigger              — startpunkt; output = trigger-payload
//   - action               — kaller connector.actions[].run() (eller sampleOutput i dry-run)
//   - condition            — utleder true/false fra et JSONPath-uttrykk
//   - split                — A/B-prosent splitt (deterministisk hash av node-id+run-id i prod, random i dry)
//   - filter               — slipper igjennom kun rader som matcher uttrykk
//   - transform_map        — felt-til-felt-mapping (input -> output)
//   - transform_enrich     — slår opp i annen connector og merger inn felter
//   - transform_aggregate  — aggregerer en liste til ett tall (sum/avg/count)
//
// Engine'en er bevisst sync-i-sin-helhet — async-kall skjer per node.
// Dette gjør drilldown enklere (rekkefølgen er deterministisk) og lar
// drift se nøyaktig hvor en kjøring stoppet.

import type {
  NodeRunRecord,
  RunOptions,
  RunOutcome,
  WorkflowGraph,
  WorkflowGraphNode,
} from "./types";
import { getConnectorAction } from "../connectors/registry";
import type { ConnectorContext, ConnectorKind } from "../connectors/base-connector";

interface RunCtx {
  options: RunOptions;
  nodeRuns: NodeRunRecord[];
  /** Map<nodeId, output> — siste-kjøring-output per node. */
  outputs: Map<string, unknown>;
  startedAt: number;
  visited: Set<string>;
}

const MAX_NODES_PER_RUN = 200; // beskyttelse mot cycles og pathologisk store grafer

function nowMs(): number {
  return Date.now();
}

function safeJson(value: unknown): unknown {
  try {
    return JSON.parse(JSON.stringify(value ?? null));
  } catch {
    return null;
  }
}

/**
 * Slå opp en verdi i input via dot-path. Tom path = hele input.
 * Eks: pickPath({a: {b: 2}}, "a.b") -> 2.
 */
export function pickPath(source: unknown, path: string | undefined | null): unknown {
  if (!path) return source;
  const parts = path.split(".").filter(Boolean);
  let cur: unknown = source;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

/**
 * Trygg evaluering av et betingelse-uttrykk. Tillatte operatorer er
 * begrenset så vi ikke trenger en full expression-parser:
 *   { path: "order.total", op: "gt", value: 100 }
 *   { path: "customer.country", op: "eq", value: "NO" }
 *   { path: "tags", op: "contains", value: "vip" }
 *   { path: "email", op: "exists" }
 *   { path: "items.length", op: "gte", value: 1 }
 */
export type ConditionOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "contains" | "exists" | "truthy" | "product_margin_below";

export interface ConditionExpr {
  path: string;
  op: ConditionOp;
  value?: unknown;
}

/**
 * Frontend lagrer betingelser som flate `field`/`operator`/`value` på node.data
 * for å holde inspektøren enkel. Bygger lagrer også eldre format `expression`.
 * Denne hjelperen normaliserer begge til en `ConditionExpr`.
 */
export function readExpression(data: Record<string, unknown>): ConditionExpr | null {
  const nested = (data as { expression?: ConditionExpr }).expression;
  if (nested && nested.path) return nested;
  const field = (data as { field?: string }).field;
  const operator = (data as { operator?: ConditionOp }).operator;
  if (!field || !operator) return null;
  return { path: field, op: operator, value: (data as { value?: unknown }).value };
}

export async function evalConditionAsync(input: unknown, expr: ConditionExpr | null | undefined): Promise<boolean> {
  if (!expr || !expr.op) return false;
  if (expr.op === "product_margin_below") {
    // Task #2374 — produkt-margin-condition. Forventer at expr.path peker
    // på en produkt-id i input (f.eks. "order.productId" eller bare "productId"),
    // og expr.value er prosent-terskelen (0-100).
    const productId = pickPath(input, expr.path);
    const threshold = Number(expr.value);
    if (typeof productId !== "string" || !Number.isFinite(threshold)) return false;
    try {
      const mod = await import("../profit-engine");
      const result = await mod.computeMarginAtPrice(productId, { channel: "b2c", fulfillmentMethod: "all" });
      return result.marginPct < threshold;
    } catch {
      return false;
    }
  }
  return evalCondition(input, expr);
}

export function evalCondition(input: unknown, expr: ConditionExpr | null | undefined): boolean {
  if (!expr || !expr.op) return false;
  const left = pickPath(input, expr.path);
  switch (expr.op) {
    case "exists":
      return left !== undefined && left !== null;
    case "truthy":
      return Boolean(left);
    case "eq":
      return left === expr.value;
    case "neq":
      return left !== expr.value;
    case "gt":
      return typeof left === "number" && typeof expr.value === "number" && left > expr.value;
    case "gte":
      return typeof left === "number" && typeof expr.value === "number" && left >= expr.value;
    case "lt":
      return typeof left === "number" && typeof expr.value === "number" && left < expr.value;
    case "lte":
      return typeof left === "number" && typeof expr.value === "number" && left <= expr.value;
    case "contains":
      if (Array.isArray(left)) return left.includes(expr.value);
      if (typeof left === "string" && typeof expr.value === "string") return left.includes(expr.value);
      return false;
    default:
      return false;
  }
}

/**
 * Map-noder: data.mapping er { destinationKey: "sourcePath" }.
 * Eks: { customerName: "customer.name", total: "order.total" }
 */
function applyMapping(input: unknown, mapping: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [dest, srcPath] of Object.entries(mapping)) {
    out[dest] = pickPath(input, srcPath);
  }
  return out;
}

/**
 * Aggregate-noder: data.field = path til array, data.method = sum|avg|count|min|max.
 */
function applyAggregate(
  input: unknown,
  field: string | undefined,
  method: string,
): { result: number; count: number } {
  const arr = pickPath(input, field) as unknown;
  if (!Array.isArray(arr)) return { result: 0, count: 0 };
  if (method === "count") return { result: arr.length, count: arr.length };
  const nums = arr.map((v) => (typeof v === "number" ? v : Number(v))).filter((n) => Number.isFinite(n));
  if (nums.length === 0) return { result: 0, count: 0 };
  switch (method) {
    case "sum":
      return { result: nums.reduce((a, b) => a + b, 0), count: nums.length };
    case "avg":
      return { result: nums.reduce((a, b) => a + b, 0) / nums.length, count: nums.length };
    case "min":
      return { result: Math.min(...nums), count: nums.length };
    case "max":
      return { result: Math.max(...nums), count: nums.length };
    default:
      return { result: 0, count: nums.length };
  }
}

function deterministicSplit(seed: string, percentA: number): "a" | "b" {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return (h % 100) < Math.max(0, Math.min(100, percentA)) ? "a" : "b";
}

interface NodeOutcome {
  output: unknown;
  /** Hvilken edge-handle som velges fra denne noden ('true'/'false'/'a'/'b' eller null = default). */
  pickHandle: string | null;
  /** Når true, stopper grafen her (filter-no-match). Etterfølgende edges følges ikke. */
  stop: boolean;
}

async function executeNode(
  node: WorkflowGraphNode,
  input: unknown,
  ctx: RunCtx,
): Promise<NodeOutcome> {
  switch (node.type) {
    case "trigger":
      return { output: input, pickHandle: null, stop: false };

    case "action": {
      const data = node.data as {
        connectorKind?: string;
        connectorProvider?: string;
        actionKey?: string;
        actionInput?: Record<string, unknown>;
        inputs?: Record<string, unknown>;
        sampleOutput?: unknown;
      };
      const actionInput = data.actionInput ?? data.inputs ?? {};
      // I dry-run: ikke kall live action — bruk sampleOutput.
      const action = data.connectorKind && data.connectorProvider && data.actionKey
        ? getConnectorAction(data.connectorKind as ConnectorKind, data.connectorProvider, data.actionKey)
        : null;

      if (ctx.options.dryRun || !action?.run) {
        const sample = data.sampleOutput ?? action?.sampleOutput ?? { ok: true, dryRun: true };
        return { output: sample, pickHandle: null, stop: false };
      }

      // Live: kall action.run med konfigurert input + connector-context.
      // For MVP-en henter vi ingen secrets her — connector-actions som
      // krever det leser dem selv via SecretStore (samme mønster som
      // webhook-runner). frontId propageres så multi-front isoleres.
      const connectorCtx: ConnectorContext = {
        connectorId: "workflow-engine",
        frontId: ctx.options.frontId,
        config: data.actionInput ?? {},
        secrets: {},
      };
      const resolvedInput = {
        ...(typeof input === "object" && input !== null ? input as Record<string, unknown> : {}),
        ...actionInput,
      };
      const result = await action.run(connectorCtx, resolvedInput);
      return { output: result, pickHandle: null, stop: false };
    }

    case "condition": {
      const expr = readExpression(node.data);
      const truthy = evalCondition(input, expr);
      return { output: { matched: truthy, input }, pickHandle: truthy ? "true" : "false", stop: false };
    }

    case "split": {
      const d = node.data as { percentA?: number; splitPercent?: number };
      const percentA = Number(d.percentA ?? d.splitPercent ?? 50);
      const seed = ctx.options.dryRun
        ? `${node.id}-${Math.random()}`
        : `${node.id}-${ctx.startedAt}`;
      const handle = deterministicSplit(seed, percentA);
      return { output: { variant: handle, percentA }, pickHandle: handle, stop: false };
    }

    case "filter": {
      const expr = readExpression(node.data);
      const truthy = evalCondition(input, expr);
      if (!truthy) {
        return { output: { passed: false }, pickHandle: null, stop: true };
      }
      return { output: { passed: true, input }, pickHandle: null, stop: false };
    }

    case "transform_map": {
      const mapping = (node.data as { mapping?: Record<string, string> }).mapping ?? {};
      return { output: applyMapping(input, mapping), pickHandle: null, stop: false };
    }

    case "transform_enrich": {
      const data = node.data as {
        connectorKind?: string;
        connectorProvider?: string;
        actionKey?: string;
        mergeKey?: string;
      };
      const action = data.connectorKind && data.connectorProvider && data.actionKey
        ? getConnectorAction(data.connectorKind as ConnectorKind, data.connectorProvider, data.actionKey)
        : null;
      let enriched: Record<string, unknown> = {};
      if (ctx.options.dryRun || !action?.run) {
        enriched = (action?.sampleOutput ?? { enriched: true }) as Record<string, unknown>;
      } else {
        const connectorCtx: ConnectorContext = {
          connectorId: "workflow-engine",
          frontId: ctx.options.frontId,
          config: {},
          secrets: {},
        };
        enriched = await action.run(connectorCtx, (typeof input === "object" && input !== null) ? input as Record<string, unknown> : {});
      }
      const base = (typeof input === "object" && input !== null) ? input as Record<string, unknown> : {};
      const mergeKey = data.mergeKey ?? "enriched";
      return { output: { ...base, [mergeKey]: enriched }, pickHandle: null, stop: false };
    }

    case "transform_aggregate": {
      const data = node.data as { field?: string; method?: string };
      const agg = applyAggregate(input, data.field, data.method ?? "sum");
      return { output: agg, pickHandle: null, stop: false };
    }

    default:
      return { output: input, pickHandle: null, stop: false };
  }
}

/**
 * Walker grafen og samler node-runs. Returnerer en rapport som
 * routes-laget persisterer til workflow_runs/workflow_node_runs.
 */
export async function runWorkflow(graph: WorkflowGraph, options: RunOptions): Promise<RunOutcome> {
  const ctx: RunCtx = {
    options,
    nodeRuns: [],
    outputs: new Map(),
    startedAt: nowMs(),
    visited: new Set(),
  };

  const nodes = new Map(graph.nodes.map((n) => [n.id, n] as const));
  const outgoing = new Map<string, typeof graph.edges>();
  for (const edge of graph.edges) {
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    outgoing.get(edge.source)!.push(edge);
  }

  // Trigger-noder som startpunkt.
  const triggers = graph.nodes.filter((n) => n.type === "trigger");
  if (triggers.length === 0) {
    return {
      status: "failed",
      durationMs: nowMs() - ctx.startedAt,
      errorMessage: "Ingen trigger-node funnet i grafen.",
      nodeRuns: [],
    };
  }

  // Kø av { node, input } så vi kan håndtere DAG-er med flere stier.
  const queue: Array<{ node: WorkflowGraphNode; input: unknown }> = triggers.map((t) => ({
    node: t,
    input: options.triggerPayload,
  }));

  let runFailed = false;
  let topLevelError: string | null = null;

  while (queue.length > 0 && ctx.nodeRuns.length < MAX_NODES_PER_RUN) {
    const { node, input } = queue.shift()!;
    if (ctx.visited.has(node.id)) continue;
    ctx.visited.add(node.id);

    const startedAt = new Date();
    const t0 = nowMs();
    let outcome: NodeOutcome;
    let status: NodeRunRecord["status"] = "succeeded";
    let error: string | null = null;
    let output: unknown = null;
    try {
      outcome = await executeNode(node, input, ctx);
      output = outcome.output;
    } catch (e) {
      status = "failed";
      error = e instanceof Error ? e.message : String(e);
      outcome = { output: null, pickHandle: null, stop: true };
      runFailed = true;
      if (!topLevelError) topLevelError = `Node "${(node.data as { label?: string }).label ?? node.id}" feilet: ${error}`;
    }
    const durationMs = nowMs() - t0;

    ctx.nodeRuns.push({
      nodeId: node.id,
      nodeType: node.type,
      nodeLabel: (node.data as { label?: string }).label ?? null,
      status,
      input: safeJson(input),
      output: safeJson(output),
      durationMs,
      error,
      startedAt,
    });
    ctx.outputs.set(node.id, output);

    if (outcome.stop || status === "failed") continue;

    // Følg kanter. For condition/split: bare den valgte handle-en.
    const edges = outgoing.get(node.id) ?? [];
    for (const edge of edges) {
      if (outcome.pickHandle != null) {
        if ((edge.sourceHandle ?? null) !== outcome.pickHandle) continue;
      }
      const next = nodes.get(edge.target);
      if (next) queue.push({ node: next, input: output });
    }
  }

  return {
    status: runFailed ? "failed" : "succeeded",
    durationMs: nowMs() - ctx.startedAt,
    errorMessage: topLevelError,
    nodeRuns: ctx.nodeRuns,
  };
}
