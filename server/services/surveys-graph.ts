// Graf-validering og forgrenings-evaluator for undersøkelser.
//
// Validering håndhever:
//   - nøyaktig én trigger-node
//   - alle edges peker på eksisterende noder
//   - ingen sykler
//   - hvert spørsmål har spørsmålstekst + (for valg) alternativer
//   - logic-noder må ha begge utgående handles ("true" og "false")
//   - alle noder er nåbare fra trigger
//
// Evaluator brukes både i admin (forhåndsvisning av neste-spørsmål) og i
// storefront-renderer for å bestemme neste node basert på partial answers.

import {
  surveyGraph,
  type SurveyGraph,
  type SurveyNode,
  type SurveyEdge,
} from "@shared/schema/surveys";

export interface GraphValidationIssue {
  severity: "error" | "warning";
  nodeId?: string;
  message: string;
}

export interface GraphValidationResult {
  ok: boolean;
  issues: GraphValidationIssue[];
}

export function parseSurveyGraph(input: unknown): SurveyGraph {
  return surveyGraph.parse(input);
}

export function validateSurveyGraph(graph: SurveyGraph): GraphValidationResult {
  const issues: GraphValidationIssue[] = [];
  const ids = new Set<string>();
  for (const n of graph.nodes) {
    if (ids.has(n.id)) issues.push({ severity: "error", nodeId: n.id, message: `Dupliserte node-id: ${n.id}` });
    ids.add(n.id);
  }

  const triggers = graph.nodes.filter((n) => n.kind === "trigger");
  if (triggers.length === 0) {
    issues.push({ severity: "error", message: "Mangler trigger-node" });
  } else if (triggers.length > 1) {
    issues.push({ severity: "error", message: "Maks én trigger-node tillatt" });
  } else if (!triggers[0].triggerKind) {
    issues.push({ severity: "error", nodeId: triggers[0].id, message: "Trigger mangler type" });
  }

  for (const e of graph.edges) {
    if (!ids.has(e.source)) issues.push({ severity: "error", message: `Edge ${e.id} har ukjent source ${e.source}` });
    if (!ids.has(e.target)) issues.push({ severity: "error", message: `Edge ${e.id} har ukjent target ${e.target}` });
  }

  for (const n of graph.nodes) {
    if (n.kind === "question") {
      if (!n.questionType) issues.push({ severity: "error", nodeId: n.id, message: "Spørsmål mangler type" });
      if (!n.questionText || n.questionText.trim().length === 0) {
        issues.push({ severity: "error", nodeId: n.id, message: "Spørsmål mangler tekst" });
      }
      if ((n.questionType === "single_choice" || n.questionType === "multi_choice")) {
        if (!n.questionOptions || n.questionOptions.length < 2) {
          issues.push({ severity: "error", nodeId: n.id, message: "Valg-spørsmål må ha minst to alternativer" });
        }
      }
    }
    if (n.kind === "logic") {
      if (!n.logicQuestionId || !n.logicOperator || n.logicValue === undefined) {
        issues.push({ severity: "error", nodeId: n.id, message: "Logikk-node mangler felter" });
      }
      const out = graph.edges.filter((e) => e.source === n.id);
      const handles = new Set(out.map((e) => e.sourceHandle ?? ""));
      if (!handles.has("true") || !handles.has("false")) {
        issues.push({ severity: "error", nodeId: n.id, message: "Logikk-node må ha både 'true'- og 'false'-utgang" });
      }
    }
    if (n.kind === "action") {
      if (!n.actionKind) issues.push({ severity: "error", nodeId: n.id, message: "Handlings-node mangler type" });
      // Handlings-noder kan kjedes til andre handlings-noder (post-svar-
      // flyter som "takke-kort → tilbud bilde → tilbud video"), men kan
      // ikke peke tilbake til question/logic/filter/trigger.
      const out = graph.edges.filter((e) => e.source === n.id);
      for (const e of out) {
        const tgt = graph.nodes.find((x) => x.id === e.target);
        if (tgt && tgt.kind !== "action") {
          issues.push({
            severity: "error",
            nodeId: n.id,
            message: `Handlings-node kan bare peke på andre handlings-noder, ikke '${tgt.kind}'`,
          });
        }
      }
    }
    if (n.kind === "filter") {
      if (!n.filterKey) issues.push({ severity: "error", nodeId: n.id, message: "Filter-node mangler nøkkel" });
    }
  }

  // Sykel-deteksjon (DFS).
  const adj = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    adj.get(e.source)!.push(e.target);
  }
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>();
  for (const n of graph.nodes) color.set(n.id, WHITE);
  let cycle = false;
  function dfs(id: string): void {
    if (cycle) return;
    color.set(id, GRAY);
    for (const next of adj.get(id) ?? []) {
      const c = color.get(next) ?? WHITE;
      if (c === GRAY) { cycle = true; return; }
      if (c === WHITE) dfs(next);
    }
    color.set(id, BLACK);
  }
  for (const n of graph.nodes) {
    if (color.get(n.id) === WHITE) dfs(n.id);
    if (cycle) break;
  }
  if (cycle) issues.push({ severity: "error", message: "Grafen inneholder en sykel" });

  // Krev minst én action-node.
  const actions = graph.nodes.filter((n) => n.kind === "action");
  if (actions.length === 0) {
    issues.push({ severity: "error", message: "Grafen må inneholde minst én handlings-node (slutt)" });
  }

  // Alle blad-noder må være action.
  for (const n of graph.nodes) {
    if (n.kind === "trigger") continue;
    const hasOut = (adj.get(n.id) ?? []).length > 0;
    if (!hasOut && n.kind !== "action") {
      issues.push({ severity: "error", nodeId: n.id, message: "Node uten utgående edge må være en handlings-node" });
    }
  }

  // Alle noder må være nåbare fra trigger.
  if (triggers.length === 1 && !cycle) {
    const reachable = new Set<string>();
    const stack: string[] = [triggers[0].id];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (reachable.has(id)) continue;
      reachable.add(id);
      for (const next of adj.get(id) ?? []) stack.push(next);
    }
    for (const n of graph.nodes) {
      if (!reachable.has(n.id)) {
        issues.push({ severity: "error", nodeId: n.id, message: "Node er ikke nåbar fra trigger" });
      }
    }
  }

  return { ok: issues.every((i) => i.severity !== "error"), issues };
}

// =====================================================================
// Forgrenings-evaluator
// =====================================================================
export interface AnswerMap {
  [questionId: string]: string | string[] | number;
}

function compare(left: unknown, op: string, right: string): boolean {
  const ln = typeof left === "number" ? left : Number(left);
  const rn = Number(right);
  switch (op) {
    case "eq":  return String(left) === right;
    case "neq": return String(left) !== right;
    case "lt":  return Number.isFinite(ln) && Number.isFinite(rn) && ln < rn;
    case "lte": return Number.isFinite(ln) && Number.isFinite(rn) && ln <= rn;
    case "gt":  return Number.isFinite(ln) && Number.isFinite(rn) && ln > rn;
    case "gte": return Number.isFinite(ln) && Number.isFinite(rn) && ln >= rn;
    case "contains":
      if (Array.isArray(left)) return left.map(String).includes(right);
      return String(left ?? "").includes(right);
    default: return false;
  }
}

export function nextNodeId(
  graph: SurveyGraph,
  currentId: string,
  answers: AnswerMap,
): string | null {
  const node = graph.nodes.find((n) => n.id === currentId);
  if (!node) return null;
  const out = graph.edges.filter((e) => e.source === currentId);
  if (out.length === 0) return null;

  if (node.kind === "logic" && node.logicQuestionId && node.logicOperator) {
    const v = answers[node.logicQuestionId];
    const matches = compare(v, node.logicOperator, String(node.logicValue ?? ""));
    const wanted = matches ? "true" : "false";
    const hit = out.find((e) => e.sourceHandle === wanted);
    return hit?.target ?? out[0].target;
  }

  if (node.kind === "question" && node.questionType === "single_choice") {
    const v = answers[node.id];
    if (typeof v === "string") {
      const hit = out.find((e) => e.sourceHandle === v);
      if (hit) return hit.target;
    }
  }

  return out[0].target;
}

export function firstQuestionId(graph: SurveyGraph): string | null {
  const trigger = graph.nodes.find((n) => n.kind === "trigger");
  if (!trigger) return null;
  let cur: string | null = trigger.id;
  const visited = new Set<string>();
  while (cur) {
    if (visited.has(cur)) return null;
    visited.add(cur);
    const node = graph.nodes.find((n) => n.id === cur);
    if (!node) return null;
    if (node.kind === "question" || node.kind === "action") return node.id;
    cur = nextNodeId(graph, cur, {});
  }
  return null;
}

export function evaluatePath(graph: SurveyGraph, answers: AnswerMap): string[] {
  const path: string[] = [];
  let cur = firstQuestionId(graph);
  const guard = new Set<string>();
  while (cur) {
    if (guard.has(cur)) break;
    guard.add(cur);
    const node = graph.nodes.find((n) => n.id === cur);
    if (!node) break;
    if (node.kind === "question" || node.kind === "action") path.push(cur);
    if (node.kind === "action") break;
    cur = nextNodeId(graph, cur, answers);
  }
  return path;
}
