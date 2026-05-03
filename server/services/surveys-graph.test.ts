// Tester for graf-validator og forgrenings-evaluator.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseSurveyGraph,
  validateSurveyGraph,
  nextNodeId,
  firstQuestionId,
  evaluatePath,
} from "./surveys-graph";

function g(input: unknown) { return parseSurveyGraph(input); }

describe("surveys-graph — validering", () => {
  it("krever én trigger-node", () => {
    const r = validateSurveyGraph(g({ nodes: [], edges: [] }));
    assert.equal(r.ok, false);
    assert.ok(r.issues.some((i) => i.message.includes("trigger")));
  });

  it("avviser to triggere", () => {
    const r = validateSurveyGraph(g({
      nodes: [
        { id: "t1", kind: "trigger", position: { x: 0, y: 0 }, triggerKind: "post_purchase" },
        { id: "t2", kind: "trigger", position: { x: 0, y: 0 }, triggerKind: "post_purchase" },
      ],
      edges: [],
    }));
    assert.equal(r.ok, false);
  });

  it("avviser sykler", () => {
    const r = validateSurveyGraph(g({
      nodes: [
        { id: "t", kind: "trigger", position: { x: 0, y: 0 }, triggerKind: "post_purchase" },
        { id: "q1", kind: "question", position: { x: 0, y: 0 }, questionType: "free_text", questionText: "a" },
        { id: "q2", kind: "question", position: { x: 0, y: 0 }, questionType: "free_text", questionText: "b" },
      ],
      edges: [
        { id: "e1", source: "t", target: "q1" },
        { id: "e2", source: "q1", target: "q2" },
        { id: "e3", source: "q2", target: "q1" },
      ],
    }));
    assert.equal(r.ok, false);
    assert.ok(r.issues.some((i) => i.message.includes("sykel")));
  });

  it("godtar gyldig lineær graf", () => {
    const r = validateSurveyGraph(g({
      nodes: [
        { id: "t", kind: "trigger", position: { x: 0, y: 0 }, triggerKind: "post_purchase" },
        { id: "q1", kind: "question", position: { x: 100, y: 0 }, questionType: "star", questionText: "Hvor fornøyd?" },
        { id: "a", kind: "action", position: { x: 200, y: 0 }, actionKind: "thank_you" },
      ],
      edges: [
        { id: "e1", source: "t", target: "q1" },
        { id: "e2", source: "q1", target: "a" },
      ],
    }));
    assert.equal(r.ok, true, JSON.stringify(r.issues));
  });

  it("krever ≥2 alternativer for valg-spørsmål", () => {
    const r = validateSurveyGraph(g({
      nodes: [
        { id: "t", kind: "trigger", position: { x: 0, y: 0 }, triggerKind: "post_purchase" },
        { id: "q", kind: "question", position: { x: 0, y: 0 }, questionType: "single_choice", questionText: "?", questionOptions: ["bare-en"] },
      ],
      edges: [{ id: "e1", source: "t", target: "q" }],
    }));
    assert.equal(r.ok, false);
  });
});

describe("surveys-graph — evaluator", () => {
  const graph = g({
    nodes: [
      { id: "t", kind: "trigger", position: { x: 0, y: 0 }, triggerKind: "post_purchase" },
      { id: "q1", kind: "question", position: { x: 0, y: 0 }, questionType: "star", questionText: "Stjerner?" },
      { id: "lg", kind: "logic", position: { x: 0, y: 0 }, logicQuestionId: "q1", logicOperator: "gte", logicValue: "4" },
      { id: "q_pos", kind: "question", position: { x: 0, y: 0 }, questionType: "free_text", questionText: "Hva likte du?" },
      { id: "q_neg", kind: "question", position: { x: 0, y: 0 }, questionType: "free_text", questionText: "Hva kan vi forbedre?" },
      { id: "a", kind: "action", position: { x: 0, y: 0 }, actionKind: "thank_you" },
    ],
    edges: [
      { id: "e1", source: "t", target: "q1" },
      { id: "e2", source: "q1", target: "lg" },
      { id: "e3", source: "lg", target: "q_pos", sourceHandle: "true" },
      { id: "e4", source: "lg", target: "q_neg", sourceHandle: "false" },
      { id: "e5", source: "q_pos", target: "a" },
      { id: "e6", source: "q_neg", target: "a" },
    ],
  });

  it("firstQuestionId hopper trigger og finner første spørsmål", () => {
    assert.equal(firstQuestionId(graph), "q1");
  });

  it("nextNodeId logic.true → q_pos", () => {
    const nxt = nextNodeId(graph, "lg", { q1: 5 });
    assert.equal(nxt, "q_pos");
  });

  it("nextNodeId logic.false → q_neg", () => {
    const nxt = nextNodeId(graph, "lg", { q1: 2 });
    assert.equal(nxt, "q_neg");
  });

  it("evaluatePath positiv stjerne", () => {
    const path = evaluatePath(graph, { q1: 5 });
    assert.deepEqual(path, ["q1", "q_pos", "a"]);
  });

  it("evaluatePath negativ stjerne", () => {
    const path = evaluatePath(graph, { q1: 1 });
    assert.deepEqual(path, ["q1", "q_neg", "a"]);
  });
});
