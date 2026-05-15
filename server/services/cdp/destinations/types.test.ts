// Task #2357 — aggregateAdapterErrors slår sammen identiske
// (memberId, message)-feil til én post med "(N bolker feilet, M
// e-poster berørt)"-suffiks. Per-medlem-attribusjon (unik memberId
// pr. medlem) bevares fordi nøkkelen inneholder memberId.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { aggregateAdapterErrors } from "./types";

describe("aggregateAdapterErrors", () => {
  it("slår sammen flere bolker med samme (memberId, message)", () => {
    const out = aggregateAdapterErrors([
      { memberId: "removed", message: "brevo_remove_429: rate limited", affected: 100 },
      { memberId: "removed", message: "brevo_remove_429: rate limited", affected: 100 },
      { memberId: "removed", message: "brevo_remove_429: rate limited", affected: 50 },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0]!.memberId, "removed");
    assert.equal(
      out[0]!.message,
      "brevo_remove_429: rate limited (3 bolker feilet, 250 e-poster berørt)",
    );
  });

  it("rører ikke meldinger som bare forekommer én gang", () => {
    const out = aggregateAdapterErrors([
      { memberId: "removed", message: "brevo_remove_429", affected: 100 },
      { memberId: "added", message: "brevo_add_500", affected: 30 },
    ]);
    assert.equal(out.length, 2);
    assert.equal(out[0]!.message, "brevo_remove_429");
    assert.equal(out[1]!.message, "brevo_add_500");
  });

  it("bevarer per-medlem-attribusjon når memberId er unik pr. medlem", () => {
    const out = aggregateAdapterErrors([
      { memberId: "removed:p-1", message: "klaviyo_search_429" },
      { memberId: "removed:p-2", message: "klaviyo_search_429" },
      { memberId: "removed:p-3", message: "klaviyo_search_429" },
    ]);
    assert.equal(out.length, 3);
    assert.equal(out[0]!.memberId, "removed:p-1");
    assert.equal(out[1]!.memberId, "removed:p-2");
    assert.equal(out[2]!.memberId, "removed:p-3");
  });

  it("uten affected-tall faller suffiks tilbake til kun bolk-antall", () => {
    const out = aggregateAdapterErrors([
      { memberId: "removed", message: "boom" },
      { memberId: "removed", message: "boom" },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0]!.message, "boom (2 bolker feilet)");
  });

  it("grupperer uavhengig av rekkefølge og holder første-sett rekkefølgen", () => {
    const out = aggregateAdapterErrors([
      { memberId: "removed", message: "A", affected: 10 },
      { memberId: "added", message: "B", affected: 5 },
      { memberId: "removed", message: "A", affected: 20 },
      { memberId: "added", message: "B", affected: 1 },
    ]);
    assert.deepEqual(out, [
      { memberId: "removed", message: "A (2 bolker feilet, 30 e-poster berørt)" },
      { memberId: "added", message: "B (2 bolker feilet, 6 e-poster berørt)" },
    ]);
  });
});
