import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  SUGGESTION_THRESHOLDS,
  buildSuggestions,
  suggestClusterGap,
  suggestImageQualityBump,
  suggestManualEditRule,
  type SuggestionInput,
} from "./suggestions";

function baseInput(overrides: Partial<SuggestionInput> = {}): SuggestionInput {
  return {
    scheduleRunIds: ["run_1"],
    imageQuality: { imageQualityAvg: 80, articleCount: 3, currentVariantCount: 3 },
    manualEdits: { articlesWithManualEdits: 0, articleCount: 3, dominantSegment: null },
    clusterGaps: [{ clusterId: "c1", clusterName: "Betakaroten", spokeCount: 5 }],
    activeRuleTexts: [],
    ...overrides,
  };
}

// ---------- Image-quality rule ----------

test("suggestImageQualityBump triggers when avg quality drops below the floor", () => {
  const input = baseInput({
    imageQuality: { imageQualityAvg: 50, articleCount: 2, currentVariantCount: 3 },
  });
  const s = suggestImageQualityBump(input);
  assert.ok(s, "expected a suggestion");
  assert.equal(s!.type, "config_image_variants");
  assert.equal(s!.payload.fromValue, 3);
  assert.equal(s!.payload.toValue, SUGGESTION_THRESHOLDS.imageVariantBumpTo);
  assert.equal(s!.autoChecked, true);
});

test("suggestImageQualityBump does NOT trigger when quality is at or above the floor", () => {
  const input = baseInput({
    imageQuality: {
      imageQualityAvg: SUGGESTION_THRESHOLDS.imageQualityFloor,
      articleCount: 2,
      currentVariantCount: 3,
    },
  });
  assert.equal(suggestImageQualityBump(input), null);
});

test("suggestImageQualityBump does NOT trigger when variants already at target", () => {
  const input = baseInput({
    imageQuality: {
      imageQualityAvg: 40,
      articleCount: 2,
      currentVariantCount: SUGGESTION_THRESHOLDS.imageVariantBumpTo,
    },
  });
  assert.equal(suggestImageQualityBump(input), null);
});

test("suggestImageQualityBump does NOT trigger without sample data", () => {
  const input = baseInput({
    imageQuality: { imageQualityAvg: null, articleCount: 0, currentVariantCount: 3 },
  });
  assert.equal(suggestImageQualityBump(input), null);
});

// ---------- Manual-edit rule ----------

test("suggestManualEditRule triggers when 2/3 of articles were edited", () => {
  const input = baseInput({
    manualEdits: { articlesWithManualEdits: 2, articleCount: 3, dominantSegment: "intro" },
  });
  const s = suggestManualEditRule(input);
  assert.ok(s, "expected a suggestion");
  assert.equal(s!.type, "rule_manual_edit");
  assert.equal(s!.payload.segment, "intro");
  assert.equal(s!.payload.articlesEdited, 2);
  assert.equal(typeof s!.payload.ruleText, "string");
});

test("suggestManualEditRule does NOT trigger when ratio is below the floor", () => {
  const input = baseInput({
    manualEdits: { articlesWithManualEdits: 1, articleCount: 3, dominantSegment: "intro" },
  });
  assert.equal(suggestManualEditRule(input), null);
});

test("suggestManualEditRule does NOT trigger when sample is too small", () => {
  const input = baseInput({
    manualEdits: { articlesWithManualEdits: 1, articleCount: 1, dominantSegment: "intro" },
  });
  assert.equal(suggestManualEditRule(input), null);
});

test("suggestManualEditRule skips when an active rule already says the same thing", () => {
  const input = baseInput({
    manualEdits: { articlesWithManualEdits: 2, articleCount: 3, dominantSegment: "intro" },
  });
  const first = suggestManualEditRule(input)!;
  const ruleTextFromPayload = String(first.payload.ruleText);
  const dedup = suggestManualEditRule({
    ...input,
    activeRuleTexts: [ruleTextFromPayload],
  });
  assert.equal(dedup, null);
});

// ---------- Cluster-gap rule ----------

test("suggestClusterGap triggers when a cluster has fewer spokes than the floor", () => {
  const input = baseInput({
    clusterGaps: [
      { clusterId: "c1", clusterName: "Sol & vitamin D", spokeCount: 1 },
      { clusterId: "c2", clusterName: "Skinpro", spokeCount: 5 },
    ],
  });
  const s = suggestClusterGap(input);
  assert.ok(s, "expected a suggestion");
  assert.equal(s!.type, "plan_cluster_spokes");
  assert.equal(s!.payload.clusterId, "c1");
  assert.equal(s!.payload.targetSpokeCount, SUGGESTION_THRESHOLDS.clusterSpokeFloor);
});

test("suggestClusterGap does NOT trigger when every cluster meets the floor", () => {
  const input = baseInput({
    clusterGaps: [
      { clusterId: "c1", clusterName: "A", spokeCount: SUGGESTION_THRESHOLDS.clusterSpokeFloor },
      { clusterId: "c2", clusterName: "B", spokeCount: SUGGESTION_THRESHOLDS.clusterSpokeFloor + 2 },
    ],
  });
  assert.equal(suggestClusterGap(input), null);
});

// ---------- Orchestrator ----------

test("buildSuggestions returns an empty list when nothing fires", () => {
  const out = buildSuggestions(baseInput());
  assert.equal(out.length, 0);
});

test("buildSuggestions returns up to 4 deterministic suggestions when all rules fire", () => {
  const out = buildSuggestions(baseInput({
    imageQuality: { imageQualityAvg: 40, articleCount: 3, currentVariantCount: 3 },
    manualEdits: { articlesWithManualEdits: 3, articleCount: 3, dominantSegment: "intro" },
    clusterGaps: [{ clusterId: "c1", clusterName: "Betakaroten", spokeCount: 0 }],
  }));
  assert.equal(out.length, 3);
  assert.deepEqual(
    out.map(s => s.type),
    ["config_image_variants", "rule_manual_edit", "plan_cluster_spokes"],
  );
  assert.ok(out.length <= 4);
});
