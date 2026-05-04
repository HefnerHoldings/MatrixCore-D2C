// Unit-test for HMAC resume-token.

import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SURVEY_TOKEN_SECRET = process.env.SURVEY_TOKEN_SECRET || "test-survey-secret-1234567890abcdef";

const mod = await import("./survey-resume-token");

test("createResumeToken roundtrip verifiserer", () => {
  const { tokenId, token } = mod.createResumeToken();
  assert.equal(mod.verifyResumeToken(token), tokenId);
});

test("verifyResumeToken avviser tukling", () => {
  const { token } = mod.createResumeToken();
  const tampered = token.slice(0, -1) + (token.endsWith("a") ? "b" : "a");
  assert.equal(mod.verifyResumeToken(tampered), null);
});

test("verifyResumeToken avviser ugyldige format", () => {
  assert.equal(mod.verifyResumeToken(null), null);
  assert.equal(mod.verifyResumeToken(""), null);
  assert.equal(mod.verifyResumeToken("noformat"), null);
  assert.equal(mod.verifyResumeToken("a.b.c"), null);
});

test("reconstructResumeToken er stabil for samme tokenId", () => {
  const { tokenId, token } = mod.createResumeToken();
  assert.equal(mod.reconstructResumeToken(tokenId), token);
});

test("survey-token og survey-resume-token er ikke kompatible (ulike prefiks)", async () => {
  const surveyToken = await import("./survey-token");
  const t = surveyToken.createSurveyToken();
  // En vanlig survey-invitasjons-token må ikke kunne brukes som resume-token.
  assert.equal(mod.verifyResumeToken(t.token), null);
});
