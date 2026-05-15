// Task #2372 — Pure-math unit-tester for Lønnsomhetsmotoren.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  computePspFeeOre,
  computeShippingOre,
  priceForTargetMarginOre,
} from "./index";

test("computePspFeeOre: fixed + prosent", () => {
  // 500 kr * 1.4% + 2 kr fast = 7 + 200 = 207 øre? Nei: 500 kr = 50000 øre.
  // 50000 * 0.014 = 700 + 200 = 900 øre = 9 kr.
  assert.equal(computePspFeeOre(50000, 200, 1.4), 900);
});

test("computePspFeeOre: respekterer min", () => {
  assert.equal(computePspFeeOre(1000, 0, 0.5, 100, null), 100);
});

test("computePspFeeOre: respekterer max", () => {
  assert.equal(computePspFeeOre(1000000, 0, 5, null, 50000), 50000);
});

test("computeShippingOre: vekt + drivstoff", () => {
  // 2 kg * 50 kr + 30 kr base = 130 kr; + 10% fuel = 143 kr = 14300 øre.
  // base 3000, perKg 5000, weight 2000g → weightCost = 10000, subtotal 13000, fuel 1300.
  assert.equal(computeShippingOre(2000, 3000, 5000, 10), 14300);
});

test("computeShippingOre: 0 fuel ⇒ subtotal", () => {
  assert.equal(computeShippingOre(1000, 5000, 4000, 0), 9000);
});

test("priceForTargetMarginOre: 40% margin på 60 kr cost = 100 kr", () => {
  // 6000 / (1 - 0.4) = 10000.
  assert.equal(priceForTargetMarginOre(6000, 40), 10000);
});

test("priceForTargetMarginOre: 0% margin = cost", () => {
  assert.equal(priceForTargetMarginOre(5000, 0), 5000);
});

test("priceForTargetMarginOre: 50% margin på 100 kr cost = 200 kr", () => {
  assert.equal(priceForTargetMarginOre(10000, 50), 20000);
});

test("priceForTargetMarginOre: 99% margin gir veldig høy pris", () => {
  // 100 / (1 - 0.99) = 10000.
  assert.equal(priceForTargetMarginOre(100, 99), 10000);
});
