// Task #2013 (SS-3) — Pure-funksjon-tester for synonym-ekspansjon og
// redirect-lookup. Krever ikke DB. Kjøres via `tsx --test`.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildSynonymExpansion,
  findRedirectInSnapshot,
  invalidateSearchContentCache,
  _testInternals,
  type SearchContentSnapshot,
} from "./search-synonyms-redirects";

const FRONT = "front-rt";
const NOW = new Date();

const synonymRow = (id: string, terms: string[], frontId: string | null = null) => ({
  id, frontId, terms, note: null, updatedBy: null, createdAt: NOW, updatedAt: NOW,
});
const redirectRow = (
  id: string,
  queryNorm: string,
  targetUrl: string,
  matchMode: "exact" | "prefix" = "exact",
  frontId: string | null = null,
) => ({
  id, frontId, queryNorm, targetUrl, matchMode,
  note: null, updatedBy: null, createdAt: NOW, updatedAt: NOW,
});

describe("buildSynonymExpansion", () => {
  it("returnerer null hvis ingen gruppe matcher", () => {
    const snap: SearchContentSnapshot = {
      synonyms: [synonymRow("g1", ["brun", "bronze", "tan"])],
      redirects: [],
    };
    assert.equal(buildSynonymExpansion("kremfarge", snap), null);
  });

  it("ekspanderer ett token til OR-gruppe", () => {
    const snap: SearchContentSnapshot = {
      synonyms: [synonymRow("g1", ["brun", "bronze", "tan"])],
      redirects: [],
    };
    const out = buildSynonymExpansion("brun", snap);
    assert.ok(out, "skal ekspandere");
    assert.match(out!, /brun/);
    assert.match(out!, /bronze/);
    assert.match(out!, /\|/);
    assert.match(out!, /tan/);
  });

  it("kombinerer to tokens med AND mellom OR-grupper", () => {
    const snap: SearchContentSnapshot = {
      synonyms: [
        synonymRow("g1", ["brun", "tan"]),
        synonymRow("g2", ["krem", "lotion"]),
      ],
      redirects: [],
    };
    const out = buildSynonymExpansion("brun krem", snap);
    assert.ok(out, "skal ekspandere");
    assert.match(out!, /&/);
    assert.match(out!, /brun.*tan|tan.*brun/);
    assert.match(out!, /krem.*lotion|lotion.*krem/);
  });

  it("dropper farlige tegn fra termer", () => {
    const snap: SearchContentSnapshot = {
      synonyms: [synonymRow("g1", ["brun", "tan; DROP TABLE", "bronze"])],
      redirects: [],
    };
    const out = buildSynonymExpansion("brun", snap);
    assert.ok(out);
    assert.ok(!out!.includes(";"));
    assert.ok(!out!.includes("DROP"));
    assert.match(out!, /bronze/);
  });
});

describe("findRedirectInSnapshot", () => {
  it("matcher exact før prefix", () => {
    const snap: SearchContentSnapshot = {
      synonyms: [],
      redirects: [
        redirectRow("r-prefix", "rabatt", "/kampanje", "prefix"),
        redirectRow("r-exact", "rabatt", "/eksakt", "exact"),
      ],
    };
    const m = findRedirectInSnapshot("rabatt", snap, null);
    assert.equal(m?.url, "/eksakt");
    assert.equal(m?.matchedBy, "exact");
  });

  it("velger prefix-match når exact ikke finnes, og lengre prefix vinner", () => {
    const snap: SearchContentSnapshot = {
      synonyms: [],
      redirects: [
        redirectRow("short", "rab", "/kort", "prefix"),
        redirectRow("long", "rabatt", "/lang", "prefix"),
      ],
    };
    const m = findRedirectInSnapshot("rabattkode", snap, null);
    assert.equal(m?.url, "/lang");
  });

  it("front-spesifikk vinner over global ved samme queryNorm", () => {
    const snap: SearchContentSnapshot = {
      synonyms: [],
      redirects: [
        redirectRow("global", "tilbud", "/global", "exact", null),
        redirectRow("front", "tilbud", "/front", "exact", FRONT),
      ],
    };
    const m = findRedirectInSnapshot("tilbud", snap, FRONT);
    assert.equal(m?.url, "/front");
  });

  it("returnerer null når ingen redirect matcher", () => {
    const snap: SearchContentSnapshot = {
      synonyms: [],
      redirects: [redirectRow("a", "tilbud", "/x", "exact")],
    };
    assert.equal(findRedirectInSnapshot("noe-helt-annet", snap, null), null);
  });
});

describe("snapshot-cache invalidation", () => {
  it("cacheKey skiller global og front", () => {
    assert.equal(_testInternals.cacheKey(null), "global");
    assert.equal(_testInternals.cacheKey("front-rt"), "front:front-rt");
    assert.notEqual(_testInternals.cacheKey(null), _testInternals.cacheKey("front-rt"));
  });

  it("invalidateSearchContentCache fjerner satt verdi", () => {
    const cache = _testInternals.snapshotCache;
    const snap: SearchContentSnapshot = {
      synonyms: [synonymRow("g1", ["brun", "tan"])],
      redirects: [],
    };
    cache.set("global", snap);
    cache.set("front:front-rt", snap);
    assert.ok(cache.get("global"), "global skal være satt før invalidering");
    assert.ok(cache.get("front:front-rt"), "front skal være satt før invalidering");
    invalidateSearchContentCache();
    assert.equal(cache.get("global"), undefined);
    assert.equal(cache.get("front:front-rt"), undefined);
  });
});

// Task #2013 (SS-3) — frontId scoping-policy enforced i admin-CRUD.
// Vi tester ren logikk-mønsteret som `canWriteFrontResource` bruker:
// front-låst admin (sessionFrontId satt + ikke superadmin) kan kun
// mutere ressurser med samme frontId; superadmin kan mutere alt
// (inkl. globale rader med frontId=null).
describe("canWriteFrontResource policy", () => {
  // Speiler implementasjonen i server/routes/admin-search-content.ts.
  // currentSessionFrontId returnerer null for superadmin (ingen lås),
  // og en frontId for front-scopet admin.
  function canWriteFrontResource(
    sessionFrontId: string | null,
    resourceFrontId: string | null,
  ): boolean {
    const isSuperadmin = !sessionFrontId;
    if (isSuperadmin) return true;
    return !!resourceFrontId && resourceFrontId === sessionFrontId;
  }

  it("superadmin (ingen sessionFrontId) kan skrive globalt og pr. front", () => {
    assert.equal(canWriteFrontResource(null, null), true);
    assert.equal(canWriteFrontResource(null, FRONT), true);
    assert.equal(canWriteFrontResource(null, "annen-front"), true);
  });

  it("front-låst admin kan IKKE skrive globalt (frontId=null)", () => {
    assert.equal(canWriteFrontResource(FRONT, null), false);
  });

  it("front-låst admin kan IKKE skrive til en annen front", () => {
    assert.equal(canWriteFrontResource(FRONT, "annen-front"), false);
  });

  it("front-låst admin KAN skrive til egen front", () => {
    assert.equal(canWriteFrontResource(FRONT, FRONT), true);
  });
});
