// Task #481 — Mapping-evaluator: skalar, nested, array-utrekk, transforms.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractValue, applyTransform, applyMappings } from "./mapping-evaluator";

describe("mapping-evaluator: extractValue", () => {
  const payload = {
    data: {
      email_id: "abc-123",
      meta: { source: "stripe", "weird key": "x" },
    },
    items: [
      { sku: "A", price: 100 },
      { sku: "B", price: 250 },
      { sku: "C", price: 75 },
    ],
    flag: true,
    nullField: null,
  };

  it("henter root", () => {
    assert.deepEqual(extractValue(payload, "$"), payload);
  });

  it("henter skalar med dot-notasjon", () => {
    assert.equal(extractValue(payload, "$.data.email_id"), "abc-123");
    assert.equal(extractValue(payload, "$.flag"), true);
  });

  it("henter nested med bracket-notasjon for spesialtegn", () => {
    assert.equal(extractValue(payload, '$.data.meta["weird key"]'), "x");
  });

  it("henter array-element med index", () => {
    assert.equal(extractValue(payload, "$.items[0].sku"), "A");
    assert.equal(extractValue(payload, "$.items[2].price"), 75);
  });

  it("støtter negativ index", () => {
    assert.equal(extractValue(payload, "$.items[-1].sku"), "C");
  });

  it("wildcard returnerer liste", () => {
    assert.deepEqual(extractValue(payload, "$.items[*].sku"), ["A", "B", "C"]);
    assert.deepEqual(extractValue(payload, "$.items[*].price"), [100, 250, 75]);
  });

  it("manglende felt → undefined", () => {
    assert.equal(extractValue(payload, "$.does.not.exist"), undefined);
    assert.equal(extractValue(payload, "$.items[99].sku"), undefined);
  });

  it("null-felt returnerer ingen verdi (kortslutter)", () => {
    assert.equal(extractValue(payload, "$.nullField.x"), undefined);
  });

  it("ugyldig path kaster", () => {
    assert.throws(() => extractValue(payload, "data.x"));     // mangler $
    assert.throws(() => extractValue(payload, "$.[bad"));      // ubalansert
  });
});

describe("mapping-evaluator: applyTransform", () => {
  it("identity", () => assert.equal(applyTransform("Foo", "identity"), "Foo"));
  it("uppercase", () => assert.equal(applyTransform("Foo", "uppercase"), "FOO"));
  it("lowercase", () => assert.equal(applyTransform("Foo", "lowercase"), "foo"));
  it("trim", () => assert.equal(applyTransform("  x  ", "trim"), "x"));
  it("to_int parser tall", () => assert.equal(applyTransform("42", "to_int"), 42));
  it("to_int returnerer null på NaN", () => assert.equal(applyTransform("abc", "to_int"), null));
  it("to_bool gjenkjenner true/false-strenger", () => {
    assert.equal(applyTransform("true", "to_bool"), true);
    assert.equal(applyTransform("0", "to_bool"), false);
    assert.equal(applyTransform("yes", "to_bool"), true);
  });
  it("iso_date parser dato", () => {
    const out = applyTransform("2026-04-30", "iso_date");
    assert.match(String(out), /^2026-04-30T/);
  });
  it("null/undefined passerer gjennom uten endring", () => {
    assert.equal(applyTransform(null, "uppercase"), null);
    assert.equal(applyTransform(undefined, "to_int"), undefined);
  });
});

describe("mapping-evaluator: applyMappings", () => {
  const payload = {
    type: "order.created",
    data: { id: "ord_001", customer: { email: "FOO@example.com" } },
    items: [{ sku: "A" }, { sku: "B" }],
  };

  it("bygger event-objekt fra regelsett", () => {
    const out = applyMappings(payload, "order.created", [
      { sourceEventType: "*", sourcePath: "$.data.id", targetEvent: "order.id", transform: "identity" },
      { sourceEventType: "order.created", sourcePath: "$.data.customer.email", targetEvent: "customer.email", transform: "lowercase" },
      { sourceEventType: "*", sourcePath: "$.items[*].sku", targetEvent: "order.skus", transform: "identity" },
    ]);
    assert.deepEqual(out, {
      order: { id: "ord_001", skus: ["A", "B"] },
      customer: { email: "foo@example.com" },
    });
  });

  it("filtrerer regler etter sourceEventType", () => {
    const out = applyMappings(payload, "order.cancelled", [
      { sourceEventType: "order.created", sourcePath: "$.data.id", targetEvent: "id", transform: "identity" },
    ]);
    // Regel matcher ikke → ingenting hentes
    assert.deepEqual(out, {});
  });

  it("ignorerer regler hvis path kaster", () => {
    const out = applyMappings(payload, "order.created", [
      { sourceEventType: "*", sourcePath: "ugyldig", targetEvent: "x", transform: "identity" },
      { sourceEventType: "*", sourcePath: "$.data.id", targetEvent: "id", transform: "identity" },
    ]);
    assert.equal(out["id"], "ord_001");
  });
});
