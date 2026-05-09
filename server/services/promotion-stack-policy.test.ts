import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { canStack, combinePromotionsByPriority, type PromotionRef } from "./promotion-stack-policy";

const ref = (id: string, kind: PromotionRef["kind"], priority: number, stackWith: PromotionRef["stackWith"]): PromotionRef =>
  ({ id, kind, priority, stackWith });

describe("promotion-stack-policy", () => {
  it("canStack krever gjensidig opt-in", () => {
    const a = ref("a", "code", 0, ["auto"]);
    const b = ref("b", "auto", 0, ["code"]);
    assert.equal(canStack(a, b), true);
    const c = ref("c", "auto", 0, []);
    assert.equal(canStack(a, c), false);
  });

  it("tom stackWith er eksklusiv", () => {
    const a = ref("a", "code", 10, []);
    const b = ref("b", "auto", 5, ["code"]);
    const winners = combinePromotionsByPriority([a, b]);
    assert.deepEqual(winners.map((w) => w.id), ["a"]);
  });

  it("greedy etter priority desc, dropper inkompatible", () => {
    const a = ref("a", "code", 100, ["auto", "loyalty"]);
    const b = ref("b", "auto", 50, ["code", "loyalty"]);
    const c = ref("c", "loyalty", 75, []);
    const winners = combinePromotionsByPriority([a, b, c]);
    assert.deepEqual(winners.map((w) => w.id), ["a", "b"]);
  });

  it("deterministisk ved lik priority (id-tiebreak)", () => {
    const a = ref("zzz", "code", 10, ["auto"]);
    const b = ref("aaa", "auto", 10, ["code"]);
    const winners = combinePromotionsByPriority([a, b]);
    assert.equal(winners[0].id, "aaa");
  });
});
