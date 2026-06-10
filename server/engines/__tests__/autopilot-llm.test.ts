// Task #2380 — autopilot LLM-bane: prompt-input + critique-scoring + fallback.
import { test, describe, beforeEach, afterEach } from "node:test";
import { strict as assert } from "node:assert";
import { _autopilotInternals, _setRunTemplateForTest } from "../autopilot-engine";

const { generateTextVariant, scoreTextQuality, newLlmBudget, ruleBasedScore } = _autopilotInternals;

interface RunCall { key: string; expectJson?: boolean; variables: Record<string, unknown> }
let calls: RunCall[] = [];
let nextResponses: Array<unknown | Error> = [];

function installStub() {
  _setRunTemplateForTest(async (input: any) => {
    calls.push({ key: input.key, expectJson: input.expectJson, variables: input.variables });
    const next = nextResponses.shift();
    if (next instanceof Error) throw next;
    return next as any;
  });
}

beforeEach(() => { calls = []; nextResponses = []; installStub(); });
afterEach(() => { _setRunTemplateForTest(null); });

describe("autopilot LLM — text-variant generering", () => {
  test("kaller runTemplate med korrekt prompt-key og variabler", async () => {
    nextResponses.push({
      text: "{}",
      parsed: { primaryText: "Glød innenfra.", headline: "Premium glød", cta: "Bestill" },
      costOre: 5,
    });
    const budget = newLlmBudget();
    const result = await generateTextVariant(
      "education", "professional", "soft", "cold", "meta",
      { productSlug: "vita-pura", productName: "Ditt Selskap" },
      "Brief: vinter-kampanje", 0, budget,
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].key, "autopilot_text_variant");
    assert.equal(calls[0].expectJson, true);
    assert.equal(calls[0].variables.hookCategory, "education");
    assert.equal(calls[0].variables.tone, "professional");
    assert.equal(calls[0].variables.ctaType, "soft");
    assert.equal(calls[0].variables.platform, "meta");
    assert.equal(calls[0].variables.productName, "Ditt Selskap");
    assert.ok(String(calls[0].variables.briefSummary).includes("vinter"));
    assert.equal(typeof calls[0].variables.styleHints, "string");
    assert.equal(result.primaryText, "Glød innenfra.");
    assert.equal(result.headline, "Premium glød");
    assert.equal(result.cta, "Bestill");
    assert.equal(result.fallback, undefined);
    assert.equal(budget.spentOre, 5);
  });

  test("fallback til regel-basert variant når LLM feiler", async () => {
    nextResponses.push(new Error("LLM nede"));
    const budget = newLlmBudget();
    const result = await generateTextVariant(
      "social_proof", "casual", "hard", "warm", "meta", null, "", 0, budget,
    );
    assert.equal(result.fallback, true);
    assert.ok(result.primaryText.length > 0);
  });

  test("hopper over LLM når budsjett er brukt opp", async () => {
    const budget = newLlmBudget();
    budget.spentOre = budget.limitOre + 1;
    const result = await generateTextVariant(
      "education", "professional", "soft", "cold", "meta", null, "", 0, budget,
    );
    assert.equal(calls.length, 0);
    assert.equal(result.fallback, true);
  });
});

describe("autopilot LLM — critique-scoring", () => {
  test("returnerer LLM-score uten random-faktor", async () => {
    nextResponses.push({
      text: "{}",
      parsed: { score: 78, clarity: 80, hook: 75, brandVoice: 80, length: 70, cta: 85, reasoning: "Bra hook" },
      costOre: 3,
    });
    const budget = newLlmBudget();
    const result = await scoreTextQuality(
      "Du fortjener naturlig glød i vinter — uten selvbruning.",
      "Premium glød", "Bestill", "education", "professional", "soft", budget,
    );
    assert.equal(calls[0].key, "autopilot_text_critique");
    assert.equal(result.score, 78);
    assert.equal(result.detail.clarity, 80);
    assert.equal(result.detail.fallback_score, undefined);
    assert.equal(result.detail.reasoning, "Bra hook");
    assert.equal(budget.spentOre, 3);
  });

  test("klamper score utenfor 0-100", async () => {
    nextResponses.push({ text: "{}", parsed: { score: 150, clarity: -10 }, costOre: 1 });
    const result = await scoreTextQuality(
      "tekst", "headline", "cta", "education", "casual", "soft", newLlmBudget(),
    );
    assert.equal(result.score, 100);
    assert.equal(result.detail.clarity, 0);
  });

  test("fallback_score=true når LLM feiler", async () => {
    nextResponses.push(new Error("timeout"));
    const result = await scoreTextQuality(
      "Litt lengre tekst med du og din i seg",
      "Premium", "Bestill", "education", "professional", "soft", newLlmBudget(),
    );
    assert.equal(result.detail.fallback_score, true);
    assert.ok(result.score >= 0 && result.score <= 100);
  });

  test("fallback_score=true når budsjett brukt opp", async () => {
    const budget = newLlmBudget();
    budget.spentOre = budget.limitOre;
    const result = await scoreTextQuality(
      "tekst", "headline", "cta", "education", "casual", "soft", budget,
    );
    assert.equal(calls.length, 0);
    assert.equal(result.detail.fallback_score, true);
  });

  test("ruleBasedScore er deterministisk (ingen random)", () => {
    const a = ruleBasedScore("Du får naturlig glød innenfra.", "Premium");
    const b = ruleBasedScore("Du får naturlig glød innenfra.", "Premium");
    assert.equal(a.score, b.score);
    assert.equal(a.detail.fallback_score, true);
  });
});
