// Task #2036 — Enhetstester for `suggestSegmentName` (Orb-drevet
// segment-anbefaler). Vi mocker `runTemplate` via test-override-hooken
// `__setRunTemplateForTests` slik at vi kan kjøre uten OpenAI-call.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  recommendSegmentsFromMl,
  suggestSegmentName,
  __setRunTemplateForTests,
} from "../segment-recommender";
import type { runTemplate as RunTemplateFn } from "../ai-prompts-store";
import { db } from "../../db";

type RunTemplateInput = Parameters<typeof RunTemplateFn>[0];
type RunTemplateResult = Awaited<ReturnType<typeof RunTemplateFn>>;

let lastInput: RunTemplateInput | null = null;
let nextResult: RunTemplateResult | null = null;
let nextError: Error | null = null;

function stubResult(parsed: unknown): RunTemplateResult {
  return {
    text: JSON.stringify(parsed ?? {}),
    parsed,
    template: { id: "t", key: "segment_suggest_name" } as never,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 0,
    costOre: 0,
  } as RunTemplateResult;
}

before(() => {
  __setRunTemplateForTests((async (input: RunTemplateInput) => {
    lastInput = input;
    if (nextError) throw nextError;
    return nextResult ?? stubResult(null);
  }) as typeof RunTemplateFn);
});

after(() => {
  __setRunTemplateForTests(null);
});

beforeEach(() => {
  lastInput = null;
  nextResult = null;
  nextError = null;
});

describe("recommendSegmentsFromMl", () => {
  const originalExecute = db.execute.bind(db);
  let executeCalls: number;
  let executeQueue: Array<{ rows: any[] }>;

  before(() => {
    (db as any).execute = async (..._args: any[]) => {
      executeCalls += 1;
      const next = executeQueue.shift();
      if (!next) throw new Error("Uventet db.execute-kall i test");
      return next as any;
    };
  });

  after(() => {
    (db as any).execute = originalExecute;
  });

  beforeEach(() => {
    executeCalls = 0;
    executeQueue = [];
  });

  it("returnerer [] når totalCustomers er 0", async () => {
    executeQueue = [
      { rows: [] }, // cluster distribution
      { rows: [{ p25: null, p50: null, p75: null, p90: null }] }, // percentiles
      { rows: [{ c: 0 }] }, // total
    ];
    const out = await recommendSegmentsFromMl();
    assert.deepEqual(out, []);
    assert.equal(executeCalls, 3);
    assert.equal(lastInput, null, "AI skal ikke kalles uten data");
  });

  it("returnerer [] når clusterDistribution er tom", async () => {
    executeQueue = [
      { rows: [] }, // cluster distribution tom
      { rows: [{ p25: 0.1, p50: 0.2, p75: 0.5, p90: 0.8 }] },
      { rows: [{ c: 1500 }] },
    ];
    const out = await recommendSegmentsFromMl();
    assert.deepEqual(out, []);
    assert.equal(lastInput, null);
  });

  it("kaller AI med distribusjon/percentil/total og returnerer recommendations", async () => {
    executeQueue = [
      { rows: [{ cluster: 2, count: 320 }, { cluster: 0, count: 110 }] },
      { rows: [{ p25: 0.12, p50: 0.34, p75: 0.66, p90: 0.91 }] },
      { rows: [{ c: 4321 }] },
    ];
    nextResult = stubResult({
      recommendations: [
        { name: "A", description: "da", rules: { x: 1 }, rationale: "ra" },
        { name: "B", description: "db", rules: { x: 2 }, rationale: "rb" },
      ],
    });

    const out = await recommendSegmentsFromMl();

    assert.equal(out.length, 2);
    assert.equal(out[0].name, "A");
    assert.equal(lastInput?.key, "segment_recommend_from_ml");
    assert.equal(lastInput?.expectJson, true);
    assert.equal(lastInput?.variables.totalCustomers, "4321");
    const cd = JSON.parse(String(lastInput?.variables.clusterDistribution));
    assert.deepEqual(cd, [
      { cluster: 2, count: 320 },
      { cluster: 0, count: 110 },
    ]);
    const pp = JSON.parse(String(lastInput?.variables.probPercentiles));
    assert.deepEqual(pp, { p25: 0.12, p50: 0.34, p75: 0.66, p90: 0.91 });
  });

  it("slicer til maks 5 anbefalinger selv om AI returnerer flere", async () => {
    executeQueue = [
      { rows: [{ cluster: 1, count: 50 }] },
      { rows: [{ p25: 0, p50: 0, p75: 0, p90: 0 }] },
      { rows: [{ c: 100 }] },
    ];
    const many = Array.from({ length: 9 }, (_, i) => ({
      name: `S${i}`,
      description: "",
      rules: {},
      rationale: "",
    }));
    nextResult = stubResult({ recommendations: many });

    const out = await recommendSegmentsFromMl();
    assert.equal(out.length, 5);
    assert.deepEqual(
      out.map((r) => r.name),
      ["S0", "S1", "S2", "S3", "S4"],
    );
  });

  it("returnerer [] når AI-svaret mangler `recommendations`", async () => {
    executeQueue = [
      { rows: [{ cluster: 1, count: 10 }] },
      { rows: [{ p25: 0, p50: 0, p75: 0, p90: 0 }] },
      { rows: [{ c: 25 }] },
    ];
    nextResult = stubResult({ noted: "ingenting nyttig" });
    const out = await recommendSegmentsFromMl();
    assert.deepEqual(out, []);
  });

  it("returnerer [] når AI gir parsed=null", async () => {
    executeQueue = [
      { rows: [{ cluster: 1, count: 10 }] },
      { rows: [{ p25: 0, p50: 0, p75: 0, p90: 0 }] },
      { rows: [{ c: 25 }] },
    ];
    nextResult = { ...stubResult(null), parsed: null } as RunTemplateResult;
    const out = await recommendSegmentsFromMl();
    assert.deepEqual(out, []);
  });

  it("returnerer [] når `recommendations` ikke er en array", async () => {
    executeQueue = [
      { rows: [{ cluster: 1, count: 10 }] },
      { rows: [{ p25: 0, p50: 0, p75: 0, p90: 0 }] },
      { rows: [{ c: 25 }] },
    ];
    nextResult = stubResult({ recommendations: "not-an-array" });
    const out = await recommendSegmentsFromMl();
    assert.deepEqual(out, []);
  });
});

describe("suggestSegmentName", () => {
  it("returnerer name + description fra AI-svar og sender riktig input", async () => {
    nextResult = stubResult({
      name: "Lojale storkjøpere",
      description: "Kunder med høy CLV som har handlet de siste 30 dagene.",
    });

    const out = await suggestSegmentName({ rule: "clv > 5000" }, 1234);

    assert.deepEqual(out, {
      name: "Lojale storkjøpere",
      description: "Kunder med høy CLV som har handlet de siste 30 dagene.",
    });
    assert.equal(lastInput?.key, "segment_suggest_name");
    assert.equal(lastInput?.expectJson, true);
    assert.equal(lastInput?.variables.memberCount, "1234");
    assert.equal(lastInput?.variables.rules, JSON.stringify({ rule: "clv > 5000" }));
  });

  it("trunker name til 80 og description til 240 tegn", async () => {
    const longName = "x".repeat(200);
    const longDesc = "y".repeat(500);
    nextResult = stubResult({ name: longName, description: longDesc });

    const out = await suggestSegmentName({}, 0);
    assert.ok(out);
    assert.equal(out!.name.length, 80);
    assert.equal(out!.description.length, 240);
  });

  it("håndterer manglende description (default tom string, max 240)", async () => {
    nextResult = stubResult({ name: "Bare navn" });
    const out = await suggestSegmentName({}, 0);
    assert.deepEqual(out, { name: "Bare navn", description: "" });
  });

  it("returnerer null når runTemplate gir parsed=null", async () => {
    nextResult = {
      ...stubResult(null),
      parsed: null,
    } as RunTemplateResult;
    const out = await suggestSegmentName({}, 0);
    assert.equal(out, null);
  });

  it("returnerer null når AI-svaret mangler `name`", async () => {
    nextResult = stubResult({ description: "Beskrivelse uten navn" });
    const out = await suggestSegmentName({}, 0);
    assert.equal(out, null);
  });

  it("propagerer feil fra runTemplate (admin-flow må fange selv)", async () => {
    nextError = new Error("OpenAI 429 — rate limited");
    await assert.rejects(
      () => suggestSegmentName({}, 0),
      /rate limited/,
    );
  });
});
