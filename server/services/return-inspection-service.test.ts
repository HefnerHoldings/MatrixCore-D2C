// Task #2005 (RR-3) — Pure-function-tester for refund-kalkulatoren.
// Tester computeReturnShippingDeduction-grenene; calculateRefundForInspection
// dekkes via integrasjon (DB-policy lookup). Ingen DB-tilgang.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { computeReturnShippingDeduction } from "./return-inspection-service";
import type { ReturnPolicy } from "./return-policy";

const baseSettings: ReturnPolicy = {
  withdrawalWindowDays: 14,
  warrantyWindowDays: 730,
  returnShippingPolicy: "we_pay",
  returnShippingFlatOre: 8900,
  freeReturnThresholdOre: 50000,
  refundIdempotencyTtlHours: 24,
};

test("computeReturnShippingDeduction: we_pay → 0", () => {
  assert.equal(
    computeReturnShippingDeduction({ ...baseSettings, returnShippingPolicy: "we_pay" }, 100000),
    0,
  );
});

test("computeReturnShippingDeduction: customer_pays → flat", () => {
  assert.equal(
    computeReturnShippingDeduction(
      { ...baseSettings, returnShippingPolicy: "customer_pays" },
      100000,
    ),
    8900,
  );
});

test("computeReturnShippingDeduction: conditional gratis over terskel", () => {
  assert.equal(
    computeReturnShippingDeduction(
      { ...baseSettings, returnShippingPolicy: "conditional_above_amount" },
      60000,
    ),
    0,
  );
});

test("computeReturnShippingDeduction: conditional trekk under terskel", () => {
  assert.equal(
    computeReturnShippingDeduction(
      { ...baseSettings, returnShippingPolicy: "conditional_above_amount" },
      49999,
    ),
    8900,
  );
});

test("computeReturnShippingDeduction: aldri negativt", () => {
  assert.equal(
    computeReturnShippingDeduction(
      { ...baseSettings, returnShippingPolicy: "customer_pays", returnShippingFlatOre: -100 },
      100000,
    ),
    0,
  );
});
