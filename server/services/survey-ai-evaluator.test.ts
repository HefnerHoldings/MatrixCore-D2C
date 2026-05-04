// Task #843 — Enhetstester for sentiment-bucketing.
//
// `bucketFromScore(score, redFlag)` er den deterministiske delen av
// sentiment-evaluatoren — den eneste delen vi kan asserte uten å mocke
// OpenAI. Reglene er:
//   redFlag === true        → "krever_oppfolging" (uansett score)
//   score >=  0.6           → "veldig_positiv"
//   score >=  0.2           → "positiv"
//   -0.2 <  score <  0.2    → "noytral"
//   score <= -0.2           → "negativ"
//
// I tillegg verifiserer vi at fingerprint-helperen i evaluator-modulen
// gir samme hash for samme tekst (med whitespace/case-normalisering),
// og forskjellige hash-er for forskjellige template-keys. Det er
// kontrakten som sikrer 30-dagers-cachen treffer.

import { describe, it } from "node:test";
import { strict as assert } from "node:assert";

import { bucketFromScore } from "@shared/schema";
import { _internal } from "./survey-ai-evaluator";

describe("bucketFromScore", () => {
  it("velger «veldig_positiv» når score er >= 0.6 og ingen redFlag", () => {
    assert.equal(bucketFromScore(0.6, false), "veldig_positiv");
    assert.equal(bucketFromScore(0.95, false), "veldig_positiv");
  });

  it("velger «positiv» mellom 0.2 og 0.6", () => {
    assert.equal(bucketFromScore(0.2, false), "positiv");
    assert.equal(bucketFromScore(0.5, false), "positiv");
  });

  it("velger «noytral» i intervallet (-0.2, 0.2)", () => {
    assert.equal(bucketFromScore(0, false), "noytral");
    assert.equal(bucketFromScore(0.19, false), "noytral");
    assert.equal(bucketFromScore(-0.19, false), "noytral");
  });

  it("velger «negativ» ved score <= -0.2 uten redFlag", () => {
    assert.equal(bucketFromScore(-0.2, false), "negativ");
    assert.equal(bucketFromScore(-1, false), "negativ");
  });

  it("redFlag overstyrer alltid til «krever_oppfolging»", () => {
    assert.equal(bucketFromScore(0.95, true), "krever_oppfolging");
    assert.equal(bucketFromScore(0, true), "krever_oppfolging");
    assert.equal(bucketFromScore(-1, true), "krever_oppfolging");
  });

  it("klamrer score utenfor [-1, 1] før klassifisering", () => {
    assert.equal(bucketFromScore(2, false), "veldig_positiv");
    assert.equal(bucketFromScore(-2, false), "negativ");
  });
});

describe("evaluator fingerprint", () => {
  it("normaliserer whitespace og case slik at like svar treffer samme cache-rad", () => {
    const a = _internal.fingerprint("survey_evaluate_sentiment", "  Veldig fornøyd!  ");
    const b = _internal.fingerprint("survey_evaluate_sentiment", "veldig fornøyd!");
    assert.equal(a, b);
  });

  it("gir forskjellig fingerprint for forskjellige template-keys", () => {
    const a = _internal.fingerprint("survey_evaluate_sentiment", "Bra produkt");
    const b = _internal.fingerprint("survey_evaluate_sentiment_supplement", "Bra produkt");
    assert.notEqual(a, b);
  });
});
