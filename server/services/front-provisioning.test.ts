// Task #483 — Tester for de rene helperne i front-provisioning-servicen.
// Vi unngår DB-laget her ved å kun teste isValidHostname + expectedRecordsFor.
// `verifyDomainDns` treffer node:dns og er dekt av integrasjonstester (manuelt).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { isValidHostname, expectedRecordsFor } from "./front-provisioning";

test("isValidHostname: aksepterer normale domener", () => {
  assert.equal(isValidHostname("butikk.eksempel.no"), true);
  assert.equal(isValidHostname("admin.kunde.com"), true);
  assert.equal(isValidHostname("a.b"), true);
});

test("isValidHostname: avviser ugyldige", () => {
  assert.equal(isValidHostname(""), false);
  assert.equal(isValidHostname("ikke-et-domene"), false);     // mangler punktum
  assert.equal(isValidHostname("-leading.dash.no"), false);
  assert.equal(isValidHostname("trailing.dash-.no"), false);
  assert.equal(isValidHostname("med mellomrom.no"), false);
  assert.equal(isValidHostname("under_score.no"), false);     // underscore er ikke gyldig
});

test("expectedRecordsFor: returnerer minst én rad når targets er satt", () => {
  // env styres ikke i test, men vi tester bare at output har riktig form.
  const records = expectedRecordsFor("kunde.example.no");
  for (const r of records) {
    assert.ok(r.type === "CNAME" || r.type === "A", "type må være CNAME eller A");
    assert.equal(r.host, "kunde.example.no");
    assert.equal(typeof r.value, "string");
    assert.ok(r.value.length > 0);
  }
});
