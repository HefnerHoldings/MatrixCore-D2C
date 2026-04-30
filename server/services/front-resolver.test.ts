// Task #480 — Tester for front-resolverens prioritets-logikk.
// Vi tester den rene `pickFrontResolutionOrder`-helperen som bestemmer
// hvilken kilde-rekkefølge resolveren vil prøve, gitt et input-sett.
// Dette gir oss verifiserbar dokumentasjon av host-vs-session-presedensen
// uten å treffe DB-laget.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { pickFrontResolutionOrder, type FrontResolveInput } from "./front-resolver";

test("resolver-orden: header-id alltid først", () => {
  const order = pickFrontResolutionOrder({
    headerFrontId: "x",
    sessionFrontId: "y",
    host: "z",
    adminContext: true,
  });
  assert.equal(order[0], "headerFrontId");
});

test("resolver-orden: admin-kontekst plasserer session FØR host", () => {
  const order = pickFrontResolutionOrder({
    sessionFrontId: "y",
    host: "z",
    adminContext: true,
  });
  const sessionIdx = order.indexOf("sessionFrontId");
  const hostIdx = order.indexOf("host");
  assert.ok(sessionIdx >= 0 && hostIdx >= 0);
  assert.ok(sessionIdx < hostIdx, "session må prøves før host i admin-kontekst");
});

test("resolver-orden: kunde-rute plasserer host FØR session", () => {
  const order = pickFrontResolutionOrder({
    sessionFrontId: "y",
    host: "z",
    adminContext: false,
  });
  const sessionIdx = order.indexOf("sessionFrontId");
  const hostIdx = order.indexOf("host");
  assert.ok(sessionIdx >= 0 && hostIdx >= 0);
  assert.ok(hostIdx < sessionIdx, "host må prøves før session på kunde-ruter");
});

test("resolver-orden: default er alltid siste fallback", () => {
  const order = pickFrontResolutionOrder({ host: "z" } as FrontResolveInput);
  assert.equal(order[order.length - 1], "default");
});

test("resolver-orden: tomt input → kun default", () => {
  const order = pickFrontResolutionOrder({} as FrontResolveInput);
  assert.deepEqual(order, ["default"]);
});
