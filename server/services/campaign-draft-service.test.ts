// Task #733 — Tester for `resolveCampaignDraftFrontId`.
//
// Auto-genererte kampanjeutkast (`generateCampaignDraftFromArticle`)
// skal arve `frontId` fra artikkelen som publiseres slik at en partner-
// front sin artikkel ikke ender på default-fronten i rapportene. Disse
// testene dekker presedensen mellom eksplisitt parameter og artikkel-
// felt for både default-front- (NULL) og partner-front-tilfellet.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { resolveCampaignDraftFrontId } from "./campaign-draft-service";

describe("resolveCampaignDraftFrontId (Task #733)", () => {
  it("default-front: returnerer null når artikkelen ikke har frontId", () => {
    assert.equal(resolveCampaignDraftFrontId({ frontId: null }), null);
    assert.equal(resolveCampaignDraftFrontId({ frontId: undefined }), null);
    assert.equal(resolveCampaignDraftFrontId({ frontId: null }, undefined), null);
    assert.equal(resolveCampaignDraftFrontId({ frontId: null }, {}), null);
  });

  it("partner-front: arver frontId fra artikkelen", () => {
    assert.equal(
      resolveCampaignDraftFrontId({ frontId: "front-partner-1" }),
      "front-partner-1",
    );
    assert.equal(
      resolveCampaignDraftFrontId({ frontId: "front-partner-1" }, {}),
      "front-partner-1",
    );
  });

  it("eksplisitt options.frontId vinner over artikkelens frontId", () => {
    assert.equal(
      resolveCampaignDraftFrontId(
        { frontId: "front-article" },
        { frontId: "front-override" },
      ),
      "front-override",
    );
  });

  it("eksplisitt options.frontId = null tvinger default-front selv om artikkelen har en", () => {
    assert.equal(
      resolveCampaignDraftFrontId(
        { frontId: "front-article" },
        { frontId: null },
      ),
      null,
    );
  });
});
