// Task #2036 — Enhetstester for `suggestSegmentName` (Orb-drevet
// segment-anbefaler). Vi mocker `runTemplate` via test-override-hooken
// `__setRunTemplateForTests` slik at vi kan kjøre uten OpenAI-call.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  suggestSegmentName,
  __setRunTemplateForTests,
} from "../segment-recommender";
import type { runTemplate as RunTemplateFn } from "../ai-prompts-store";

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
