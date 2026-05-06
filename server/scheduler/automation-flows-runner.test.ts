// Task #641 — verifiserer at branch-noder i flow-grafen filtrerer
// edges riktig: kun den valgte grenen følges, og noder som henger på
// false-grenens etterkommere blir ikke besøkt. Testen er pure (ingen
// DB / ingen action-execute) — den eksiterer på `visitedNodeOrder`-
// helperen som er det rene byggeleddet runner-en bruker.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  evaluateBranch,
  visitedNodeOrder,
  traverseGraph,
  parseDelayMs,
  type FlowGraph,
  type FlowNode,
} from "./automation-flows-runner";

const trigger: FlowNode = { id: "trigger-1", type: "trigger", kind: "manual", config: {} };

test("evaluateBranch: tomt felt → alltid true (no-op-branch)", () => {
  const node: FlowNode = { id: "b", type: "branch", config: { field: "", equals: "x" } };
  assert.equal(evaluateBranch(node, { foo: "anything" }), true);
});

test("evaluateBranch: streng-likhet på context-felt", () => {
  const node: FlowNode = { id: "b", type: "branch", config: { field: "status", equals: "completed" } };
  assert.equal(evaluateBranch(node, { status: "completed" }), true);
  assert.equal(evaluateBranch(node, { status: "pending" }), false);
});

test("evaluateBranch: undefined context-felt → false (med mindre equals='')", () => {
  const node: FlowNode = { id: "b", type: "branch", config: { field: "missing", equals: "yes" } };
  assert.equal(evaluateBranch(node, {}), false);
  const noopNode: FlowNode = { id: "b2", type: "branch", config: { field: "missing", equals: "" } };
  assert.equal(evaluateBranch(noopNode, {}), true);
});

test("visitedNodeOrder: branch-true → kun true-grenens etterkommere besøkes", () => {
  const graph: FlowGraph = {
    nodes: [
      trigger,
      { id: "branch", type: "branch", kind: "if", config: { field: "isVip", equals: "true" } },
      { id: "act-yes", type: "action", kind: "log", config: { note: "yes" } },
      { id: "act-no",  type: "action", kind: "log", config: { note: "no" } },
      { id: "act-after-yes", type: "action", kind: "log", config: { note: "after-yes" } },
    ],
    edges: [
      { from: "trigger-1", to: "branch" },
      { from: "branch", to: "act-yes", branch: "true" },
      { from: "branch", to: "act-no",  branch: "false" },
      { from: "act-yes", to: "act-after-yes" },
    ],
  };
  const order = visitedNodeOrder(graph, trigger, { isVip: "true" });
  assert.deepEqual(order, ["trigger-1", "branch", "act-yes", "act-after-yes"]);
  assert.equal(order.includes("act-no"), false, "false-grenen skal ikke besøkes");
});

test("visitedNodeOrder: branch-false → kun false-grenens etterkommere besøkes", () => {
  const graph: FlowGraph = {
    nodes: [
      trigger,
      { id: "branch", type: "branch", kind: "if", config: { field: "isVip", equals: "true" } },
      { id: "act-yes", type: "action", kind: "log", config: {} },
      { id: "act-no",  type: "action", kind: "log", config: {} },
    ],
    edges: [
      { from: "trigger-1", to: "branch" },
      { from: "branch", to: "act-yes", branch: "true" },
      { from: "branch", to: "act-no",  branch: "false" },
    ],
  };
  const order = visitedNodeOrder(graph, trigger, { isVip: "false" });
  assert.deepEqual(order, ["trigger-1", "branch", "act-no"]);
});

test("visitedNodeOrder: edges uten branch-felt fra branch-node behandles som begge grener (legacy-kompat)", () => {
  const graph: FlowGraph = {
    nodes: [
      trigger,
      { id: "branch", type: "branch", kind: "if", config: { field: "isVip", equals: "true" } },
      { id: "act-legacy", type: "action", kind: "log", config: {} },
    ],
    edges: [
      { from: "trigger-1", to: "branch" },
      { from: "branch", to: "act-legacy" }, // ingen branch-merkelapp
    ],
  };
  // Uavhengig av branch-resultatet skal en umarkert edge alltid følges.
  assert.deepEqual(visitedNodeOrder(graph, trigger, { isVip: "true" }), ["trigger-1", "branch", "act-legacy"]);
  assert.deepEqual(visitedNodeOrder(graph, trigger, { isVip: "false" }), ["trigger-1", "branch", "act-legacy"]);
});

test("visitedNodeOrder: enkel kjede uten branch fungerer som BFS", () => {
  const graph: FlowGraph = {
    nodes: [
      trigger,
      { id: "a1", type: "action", kind: "log", config: {} },
      { id: "a2", type: "action", kind: "log", config: {} },
    ],
    edges: [
      { from: "trigger-1", to: "a1" },
      { from: "a1", to: "a2" },
    ],
  };
  assert.deepEqual(visitedNodeOrder(graph, trigger, {}), ["trigger-1", "a1", "a2"]);
});

// Task #656 — Delay-noder.
test("parseDelayMs: minutter/timer/dager med fallback til timer", () => {
  assert.equal(parseDelayMs({ id: "d", type: "delay", config: { amount: 30, unit: "minutes" } }), 30 * 60_000);
  assert.equal(parseDelayMs({ id: "d", type: "delay", config: { amount: 2, unit: "hours" } }), 2 * 3_600_000);
  assert.equal(parseDelayMs({ id: "d", type: "delay", config: { amount: 1, unit: "days" } }), 86_400_000);
  // Ugyldig/ingen unit → fallback til minutter; ingen amount → 0 (ingen pause)
  assert.equal(parseDelayMs({ id: "d", type: "delay", config: { amount: 3 } }), 3 * 60_000);
  assert.equal(parseDelayMs({ id: "d", type: "delay", config: {} }), 0);
  // Negative amount → klampet til 0 så feilkonfig ikke "henger" flow-en for alltid.
  assert.equal(parseDelayMs({ id: "d", type: "delay", config: { amount: -5, unit: "hours" } }), 0);
});

test("traverseGraph: delay-node stopper traversering og emitter PendingContinuation", () => {
  const graph: FlowGraph = {
    nodes: [
      trigger,
      { id: "d1", type: "delay", kind: "wait", config: { amount: 2, unit: "hours" } },
      { id: "post", type: "action", kind: "log", config: { note: "after-delay" } },
    ],
    edges: [
      { from: "trigger-1", to: "d1" },
      { from: "d1", to: "post" },
    ],
  };
  const r = traverseGraph(graph, trigger, {});
  // Delay-noden er besøkt, men `post` er IKKE — den skal kjøres ved resume.
  assert.deepEqual(r.visited, ["trigger-1", "d1"]);
  assert.equal(r.pending.length, 1);
  assert.equal(r.pending[0].delayNodeId, "d1");
  assert.equal(r.pending[0].nextNodeId, "post");
  assert.equal(r.pending[0].delayMs, 2 * 3_600_000);
});

test("traverseGraph: delay uten utgående edge → ingen pending (flow stopper rett og slett)", () => {
  const graph: FlowGraph = {
    nodes: [trigger, { id: "d1", type: "delay", kind: "wait", config: { amount: 1, unit: "hours" } }],
    edges: [{ from: "trigger-1", to: "d1" }],
  };
  const r = traverseGraph(graph, trigger, {});
  assert.deepEqual(r.visited, ["trigger-1", "d1"]);
  assert.equal(r.pending.length, 0);
});

test("visitedNodeOrder: cykler stoppes av visited-set", () => {
  const graph: FlowGraph = {
    nodes: [
      trigger,
      { id: "a1", type: "action", kind: "log", config: {} },
    ],
    edges: [
      { from: "trigger-1", to: "a1" },
      { from: "a1", to: "trigger-1" }, // tilbake til start
    ],
  };
  // Skal ikke henge — visited-set blokkerer trigger-1 andre gang.
  assert.deepEqual(visitedNodeOrder(graph, trigger, {}), ["trigger-1", "a1"]);
});
