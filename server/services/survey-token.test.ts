// HMAC-token roundtrip for undersøkelse-invitasjoner.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createSurveyToken, verifySurveyToken } from "./survey-token";
import { reconstructSurveyToken } from "./survey-token-helpers";

describe("survey-token", () => {
  it("create → verify roundtrip", () => {
    const { tokenId, token } = createSurveyToken();
    assert.equal(verifySurveyToken(token), tokenId);
  });

  it("avviser tomme/ugyldige token", () => {
    assert.equal(verifySurveyToken(""), null);
    assert.equal(verifySurveyToken(null), null);
    assert.equal(verifySurveyToken("ingenpunkt"), null);
    assert.equal(verifySurveyToken("a.b"), null);
  });

  it("avviser tuklet signatur", () => {
    const { token } = createSurveyToken();
    const [id, sig] = token.split(".");
    const tampered = `${id}.${sig.slice(0, -1)}A`;
    assert.equal(verifySurveyToken(tampered), null);
  });

  it("reconstructSurveyToken matcher original signatur", () => {
    const { tokenId, token } = createSurveyToken();
    assert.equal(reconstructSurveyToken(tokenId), token);
  });
});
