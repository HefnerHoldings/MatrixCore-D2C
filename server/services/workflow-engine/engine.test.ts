// Task #484 — Tester for workflow-engine. Dekker condition, split,
// filter, transform_map og action-error-path. Bruker dry-run så vi
// ikke trenger ekte connector-er.

import { test } from "node:test";
import assert from "node:assert/strict";
import { runWorkflow, evalCondition, pickPath } from "./engine";
import type { WorkflowGraph } from "./types";

const baseOpts = { dryRun: true, frontId: null } as const;

test("pickPath finner nøstede felt", () => {
  const obj = { a: { b: { c: 42 } }, list: [1, 2, 3] };
  assert.equal(pickPath(obj, "a.b.c"), 42);
  assert.equal(pickPath(obj, "missing"), undefined);
  assert.deepEqual(pickPath(obj, ""), obj);
});

test("evalCondition: eq, gt, contains, exists", () => {
  const input = { total: 100, country: "NO", tags: ["vip", "vip-plus"], optional: null };
  assert.equal(evalCondition(input, { path: "country", op: "eq", value: "NO" }), true);
  assert.equal(evalCondition(input, { path: "country", op: "neq", value: "NO" }), false);
  assert.equal(evalCondition(input, { path: "total", op: "gt", value: 50 }), true);
  assert.equal(evalCondition(input, { path: "total", op: "lt", value: 50 }), false);
  assert.equal(evalCondition(input, { path: "tags", op: "contains", value: "vip" }), true);
  assert.equal(evalCondition(input, { path: "country", op: "exists" }), true);
  assert.equal(evalCondition(input, { path: "missing", op: "exists" }), false);
});

test("trigger → condition (true) → action", async () => {
  const graph: WorkflowGraph = {
    nodes: [
      { id: "t", type: "trigger", position: { x: 0, y: 0 }, data: { label: "T" } },
      { id: "c", type: "condition", position: { x: 0, y: 0 }, data: { label: "C", field: "ok", operator: "eq", value: true } },
      { id: "a", type: "action", position: { x: 0, y: 0 }, data: { label: "A", sampleOutput: { sent: true } } },
      { id: "b", type: "action", position: { x: 0, y: 0 }, data: { label: "B", sampleOutput: { sent: false } } },
    ],
    edges: [
      { id: "e1", source: "t", target: "c" },
      { id: "e2", source: "c", target: "a", sourceHandle: "true" },
      { id: "e3", source: "c", target: "b", sourceHandle: "false" },
    ],
  };
  const out = await runWorkflow(graph, { ...baseOpts, triggerPayload: { ok: true } });
  assert.equal(out.status, "succeeded");
  const visited = out.nodeRuns.map((n) => n.nodeId);
  assert.deepEqual(visited, ["t", "c", "a"]);
});

test("trigger → condition (false) → motsatt gren", async () => {
  const graph: WorkflowGraph = {
    nodes: [
      { id: "t", type: "trigger", position: { x: 0, y: 0 }, data: {} },
      { id: "c", type: "condition", position: { x: 0, y: 0 }, data: { field: "ok", operator: "eq", value: true } },
      { id: "a", type: "action", position: { x: 0, y: 0 }, data: {} },
      { id: "b", type: "action", position: { x: 0, y: 0 }, data: {} },
    ],
    edges: [
      { id: "e1", source: "t", target: "c" },
      { id: "e2", source: "c", target: "a", sourceHandle: "true" },
      { id: "e3", source: "c", target: "b", sourceHandle: "false" },
    ],
  };
  const out = await runWorkflow(graph, { ...baseOpts, triggerPayload: { ok: false } });
  assert.equal(out.status, "succeeded");
  assert.deepEqual(out.nodeRuns.map((n) => n.nodeId), ["t", "c", "b"]);
});

test("split-noden velger en av to grener (dry)", async () => {
  const graph: WorkflowGraph = {
    nodes: [
      { id: "t", type: "trigger", position: { x: 0, y: 0 }, data: {} },
      { id: "s", type: "split", position: { x: 0, y: 0 }, data: { splitPercent: 100 } },
      { id: "a", type: "action", position: { x: 0, y: 0 }, data: {} },
      { id: "b", type: "action", position: { x: 0, y: 0 }, data: {} },
    ],
    edges: [
      { id: "e1", source: "t", target: "s" },
      { id: "e2", source: "s", target: "a", sourceHandle: "a" },
      { id: "e3", source: "s", target: "b", sourceHandle: "b" },
    ],
  };
  const out = await runWorkflow(graph, { ...baseOpts, triggerPayload: {} });
  assert.equal(out.status, "succeeded");
  // Med 100 % a skal vi alltid ha valgt 'a'-grenen.
  const visited = out.nodeRuns.map((n) => n.nodeId);
  assert.ok(visited.includes("s"));
  assert.ok(visited.includes("a"));
  assert.ok(!visited.includes("b"));
});

test("filter stopper når uttrykket ikke matcher", async () => {
  const graph: WorkflowGraph = {
    nodes: [
      { id: "t", type: "trigger", position: { x: 0, y: 0 }, data: {} },
      { id: "f", type: "filter", position: { x: 0, y: 0 }, data: { field: "country", operator: "eq", value: "NO" } },
      { id: "a", type: "action", position: { x: 0, y: 0 }, data: {} },
    ],
    edges: [
      { id: "e1", source: "t", target: "f" },
      { id: "e2", source: "f", target: "a" },
    ],
  };
  const out = await runWorkflow(graph, { ...baseOpts, triggerPayload: { country: "SE" } });
  assert.equal(out.status, "succeeded");
  const visited = out.nodeRuns.map((n) => n.nodeId);
  assert.deepEqual(visited, ["t", "f"]); // 'a' skal ikke nås
});

test("transform_map mapper inn → ut", async () => {
  const graph: WorkflowGraph = {
    nodes: [
      { id: "t", type: "trigger", position: { x: 0, y: 0 }, data: {} },
      {
        id: "m",
        type: "transform_map",
        position: { x: 0, y: 0 },
        data: { mapping: { kunde: "customer.name", sum: "order.total" } },
      },
    ],
    edges: [{ id: "e1", source: "t", target: "m" }],
  };
  const out = await runWorkflow(graph, {
    ...baseOpts,
    triggerPayload: { customer: { name: "Ada" }, order: { total: 199 } },
  });
  assert.equal(out.status, "succeeded");
  const mNode = out.nodeRuns.find((n) => n.nodeId === "m");
  assert.deepEqual(mNode?.output, { kunde: "Ada", sum: 199 });
});

test("transform_aggregate summerer en liste", async () => {
  const graph: WorkflowGraph = {
    nodes: [
      { id: "t", type: "trigger", position: { x: 0, y: 0 }, data: {} },
      { id: "agg", type: "transform_aggregate", position: { x: 0, y: 0 }, data: { field: "items", method: "sum" } },
    ],
    edges: [{ id: "e1", source: "t", target: "agg" }],
  };
  const out = await runWorkflow(graph, { ...baseOpts, triggerPayload: { items: [10, 20, 30] } });
  const node = out.nodeRuns.find((n) => n.nodeId === "agg");
  assert.deepEqual(node?.output, { result: 60, count: 3 });
});

test("action med ukjent connector i dry-run gir default sample", async () => {
  const graph: WorkflowGraph = {
    nodes: [
      { id: "t", type: "trigger", position: { x: 0, y: 0 }, data: {} },
      {
        id: "a",
        type: "action",
        position: { x: 0, y: 0 },
        data: { connectorKind: "messaging", connectorProvider: "ikke_finnes", actionKey: "send" },
      },
    ],
    edges: [{ id: "e1", source: "t", target: "a" }],
  };
  const out = await runWorkflow(graph, { ...baseOpts, triggerPayload: {} });
  assert.equal(out.status, "succeeded");
  const node = out.nodeRuns.find((n) => n.nodeId === "a");
  assert.deepEqual(node?.output, { ok: true, dryRun: true });
});

test("graf uten trigger gir failed-status", async () => {
  const graph: WorkflowGraph = { nodes: [], edges: [] };
  const out = await runWorkflow(graph, { ...baseOpts, triggerPayload: {} });
  assert.equal(out.status, "failed");
  assert.match(out.errorMessage ?? "", /trigger/i);
});

test("ingen-cycle: en node besøkes maks én gang", async () => {
  const graph: WorkflowGraph = {
    nodes: [
      { id: "t", type: "trigger", position: { x: 0, y: 0 }, data: {} },
      { id: "a", type: "action", position: { x: 0, y: 0 }, data: {} },
    ],
    edges: [
      { id: "e1", source: "t", target: "a" },
      { id: "e2", source: "a", target: "a" }, // self-loop
    ],
  };
  const out = await runWorkflow(graph, { ...baseOpts, triggerPayload: {} });
  assert.equal(out.status, "succeeded");
  const aRuns = out.nodeRuns.filter((n) => n.nodeId === "a");
  assert.equal(aRuns.length, 1);
});
