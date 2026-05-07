// Task #1534 — Tester for slug-resolusjon i konverterings-tjenesten.
// Selve DB-bumpen er en triviell SQL-UPDATE; det interessante er at
// vi velger riktig kandidat-rekkefølge (utmContent eksakt → utmContent
// uten variant-suffix → /lp/<slug> i landingPage).
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  resolveCampaignSlugCandidates,
  resolveAttributionConfig,
} from "./campaign-page-conversion-service";

describe("resolveAttributionConfig (Task #1543)", () => {
  it("default = last_touch / 7 dager når env er tom", () => {
    assert.deepEqual(resolveAttributionConfig({} as NodeJS.ProcessEnv), {
      model: "last_touch",
      windowDays: 7,
    });
  });

  it("plukker first_touch når env ber om det", () => {
    assert.deepEqual(
      resolveAttributionConfig({
        CAMPAIGN_PAGE_ATTRIBUTION_MODEL: "first_touch",
        CAMPAIGN_PAGE_ATTRIBUTION_WINDOW_DAYS: "14",
      } as unknown as NodeJS.ProcessEnv),
      { model: "first_touch", windowDays: 14 },
    );
  });

  it("ignorerer ugyldig modell og out-of-range vindu", () => {
    assert.deepEqual(
      resolveAttributionConfig({
        CAMPAIGN_PAGE_ATTRIBUTION_MODEL: "tulle",
        CAMPAIGN_PAGE_ATTRIBUTION_WINDOW_DAYS: "999",
      } as unknown as NodeJS.ProcessEnv),
      { model: "last_touch", windowDays: 7 },
    );
    assert.deepEqual(
      resolveAttributionConfig({
        CAMPAIGN_PAGE_ATTRIBUTION_WINDOW_DAYS: "0",
      } as unknown as NodeJS.ProcessEnv),
      { model: "last_touch", windowDays: 7 },
    );
  });
});

describe("resolveCampaignSlugCandidates (Task #1534)", () => {
  it("returnerer tom liste når verken utmContent eller landingPage finnes", () => {
    assert.deepEqual(resolveCampaignSlugCandidates({}), []);
    assert.deepEqual(
      resolveCampaignSlugCandidates({ utmContent: "", landingPage: null }),
      [],
    );
  });

  it("plukker utmContent som primær kandidat og strippet variant-suffix som fallback", () => {
    assert.deepEqual(
      resolveCampaignSlugCandidates({ utmContent: "sommer-kampanje-b" }),
      ["sommer-kampanje-b", "sommer-kampanje"],
    );
  });

  it("normaliserer til lowercase og fjerner whitespace", () => {
    assert.deepEqual(
      resolveCampaignSlugCandidates({ utmContent: "  Sommerkampanje  " }),
      ["sommerkampanje"],
    );
  });

  it("parser /lp/<slug> ut av landingPage når utmContent mangler", () => {
    assert.deepEqual(
      resolveCampaignSlugCandidates({
        landingPage: "https://royaltan.no/lp/native-advertorial-x9q?utm_source=fb",
      }),
      ["native-advertorial-x9q"],
    );
  });

  it("rangerer utmContent foran landingPage-slug, og dedupliserer overlapp", () => {
    assert.deepEqual(
      resolveCampaignSlugCandidates({
        utmContent: "lp-a-b",
        landingPage: "/lp/lp-a",
      }),
      ["lp-a-b", "lp-a"],
    );
  });

  it("ignorerer landingPage uten /lp/-prefiks", () => {
    assert.deepEqual(
      resolveCampaignSlugCandidates({ landingPage: "/produkt/royal-tan" }),
      [],
    );
  });
});
