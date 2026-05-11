// Task #2016 (SS-6) — enhetstester for AB-tildeling, bot-deteksjon,
// språk-deteksjon og personaliserings-clamp. Disse rører ikke DB —
// de tester rene utility-funksjoner.
import { describe, it, expect, beforeEach } from "vitest";
import { assignAbVariant } from "./search-ab-experiments";
import { detectSearchLanguage } from "./search-language";
import { _PERSONALIZATION_INTERNALS } from "./search-personalization";
import {
  recordSearchAndCheckBot,
  _resetBotDetectionForTests,
  BOT_QUERY_THRESHOLD,
} from "./search-bot-detection";

const dummyExperiment = {
  id: "exp-1",
  frontId: null,
  name: "Test",
  description: null,
  variants: [
    { key: "control", label: "Kontroll" },
    { key: "personalized_high", label: "Personalisert", weights: { personalized: 1.5 } },
  ],
  trafficSplit: 100,
  status: "active" as const,
  startsAt: null,
  endsAt: null,
  createdBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("SS-6 AB-tildeling", () => {
  it("er deterministisk per visitor + experimentId", () => {
    const a1 = assignAbVariant(dummyExperiment, "visitor-abc");
    const a2 = assignAbVariant(dummyExperiment, "visitor-abc");
    expect(a1).toEqual(a2);
  });

  it("respekterer trafficSplit=0 (alle ute)", () => {
    const exp = { ...dummyExperiment, trafficSplit: 0 };
    expect(assignAbVariant(exp, "visitor-1")).toBeNull();
    expect(assignAbVariant(exp, "visitor-2")).toBeNull();
  });

  it("genererer tag `<expId>::<variantKey>`", () => {
    const a = assignAbVariant(dummyExperiment, "visitor-xyz");
    expect(a).not.toBeNull();
    expect(a!.tag).toBe(`${dummyExperiment.id}::${a!.variantKey}`);
  });

  it("fordeler trafikken (over 1000 visitors er begge varianter representert)", () => {
    const counts: Record<string, number> = { control: 0, personalized_high: 0 };
    for (let i = 0; i < 1000; i++) {
      const a = assignAbVariant(dummyExperiment, `v${i}`);
      if (a) counts[a.variantKey] = (counts[a.variantKey] ?? 0) + 1;
    }
    expect(counts.control).toBeGreaterThan(300);
    expect(counts.personalized_high).toBeGreaterThan(300);
  });
});

describe("SS-6 språk-deteksjon", () => {
  it("identifiserer norsk via æøå", () => {
    expect(detectSearchLanguage("solkrem")).toBeNull(); // < 10 tegn, ingen æøå
    expect(detectSearchLanguage("kjøp solkrem nå")).toBe("nb");
    expect(detectSearchLanguage("hudpleie ansikt rynker")).toBe("nb");
  });

  it("identifiserer engelsk", () => {
    expect(detectSearchLanguage("buy sunscreen now")).toBe("en");
    expect(detectSearchLanguage("how to use this product")).toBe("en");
  });
});

describe("SS-6 personaliserings-clamp", () => {
  const { computeBoost, BOOST_MIN, BOOST_MAX } = _PERSONALIZATION_INTERNALS;

  it("clamper boost mellom 0.85 og 1.15", () => {
    const ctx = {
      customerId: "c1",
      visitorHash: "v1",
      lastViewedCategories: new Set(["sol", "ansikt"]),
      rfmSegment: "Champions",
    };
    const factor = computeBoost(ctx, new Set(["sol"]));
    expect(factor).toBeGreaterThanOrEqual(BOOST_MIN);
    expect(factor).toBeLessThanOrEqual(BOOST_MAX);
  });

  it("returnerer 1.0 når kontekst er tom", () => {
    const ctx = {
      customerId: null, visitorHash: null,
      lastViewedCategories: new Set<string>(),
      rfmSegment: null,
    };
    expect(computeBoost(ctx, new Set(["sol"]))).toBe(1);
  });

  it("degraderer for Lost-segment", () => {
    const ctx = {
      customerId: null, visitorHash: null,
      lastViewedCategories: new Set<string>(),
      rfmSegment: "Lost",
    };
    expect(computeBoost(ctx, new Set(["sol"]))).toBeLessThan(1);
  });
});

describe("SS-6 bot-deteksjon (vindu-logikk)", () => {
  beforeEach(() => { _resetBotDetectionForTests(); });

  it("flagger ikke før terskel + 1 unike spørringer", async () => {
    const visitor = "bot-test-1";
    let flagged = false;
    for (let i = 0; i < BOT_QUERY_THRESHOLD; i++) {
      flagged = await recordSearchAndCheckBot(visitor, null, `query_${i}`);
    }
    expect(flagged).toBe(false);
  });

  it("returnerer false for tom visitorHash", async () => {
    expect(await recordSearchAndCheckBot("", null, "hello")).toBe(false);
  });
});
