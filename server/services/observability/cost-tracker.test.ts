// Task #2489 — Pris-matematikk for AI-kost-events.
//
// Validerer at `calcAiCostUsd` gir forventet USD pr. modell og at ukjente
// modeller faller til `_default`-prisen. Holdes ren-logikk slik at testen
// ikke trenger DB.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AI_MODEL_PRICING_PER_MTOK, calcAiCostUsd } from "@shared/schema/observability";

describe("Task #2489 — calcAiCostUsd", () => {
  it("gir 0 for 0 tokens", () => {
    assert.equal(calcAiCostUsd("gpt-4o", 0, 0), 0);
  });

  it("regner kost pr. million tokens for kjent modell (gpt-4o)", () => {
    // 1M input + 1M output → 2.5 + 10 = 12.5 USD
    const v = calcAiCostUsd("gpt-4o", 1_000_000, 1_000_000);
    assert.ok(Math.abs(v - 12.5) < 1e-9, `forventet 12.5, fikk ${v}`);
  });

  it("regner kost for Claude Sonnet 4 (3 / 15 USD per Mtok)", () => {
    // 500k input + 250k output = 1.5 + 3.75 = 5.25 USD
    const v = calcAiCostUsd("claude-sonnet-4-20250514", 500_000, 250_000);
    assert.ok(Math.abs(v - 5.25) < 1e-9, `forventet 5.25, fikk ${v}`);
  });

  it("ukjent modell faller til _default-prisen", () => {
    const def = AI_MODEL_PRICING_PER_MTOK._default;
    assert.ok(def);
    const expected = (1000 / 1_000_000) * def.input + (2000 / 1_000_000) * def.output;
    const v = calcAiCostUsd("ikke-en-ekte-modell-x", 1000, 2000);
    assert.ok(Math.abs(v - expected) < 1e-12);
  });

  it("er additivt (input + output)", () => {
    const inOnly = calcAiCostUsd("gpt-4o-mini", 10_000, 0);
    const outOnly = calcAiCostUsd("gpt-4o-mini", 0, 10_000);
    const both = calcAiCostUsd("gpt-4o-mini", 10_000, 10_000);
    assert.ok(Math.abs(both - (inOnly + outOnly)) < 1e-12);
  });
});
