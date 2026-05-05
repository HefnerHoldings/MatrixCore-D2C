// Task #1136 — enhets-tester for naturlig-språk-intent-parser i
// content-copilot. Vi tester den rene `parseNlCommand`-funksjonen som
// brukes av både `POST /api/admin/content/nl-command`-endepunktet og av
// admin-front-en hvis den vil tolke kommandoer lokalt før round-trip.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseNlCommand } from "../content-copilot";

describe("parseNlCommand", () => {
  it("returnerer 'ukjent' for tom kommando", () => {
    const r = parseNlCommand("");
    assert.equal(r.intent, "ukjent");
    assert.match(r.message, /Skriv en kommando/);
  });

  it("matcher 'planlegg'-verb og navigerer til kalender", () => {
    const r = parseNlCommand("planlegg artikkel om kollagen");
    assert.equal(r.intent, "planlegg");
    assert.equal(r.navigateTo, "kalender");
    assert.equal(r.filter?.q, "artikkel om kollagen");
  });

  it("matcher 'publiser' uten subjekt", () => {
    const r = parseNlCommand("Publiser");
    assert.equal(r.intent, "publiser");
    assert.equal(r.navigateTo, "kalender");
    assert.equal(r.filter, undefined);
  });

  it("matcher 'oversett' og setter reviewStatus-filter", () => {
    const r = parseNlCommand("oversett alle ferdige drafts");
    assert.equal(r.intent, "oversett");
    assert.equal(r.navigateTo, "review");
    assert.equal(r.filter?.reviewStatus, "needs_translation");
    assert.equal(r.filter?.q, "alle ferdige drafts");
  });

  it("matcher 'generer' / 'lag' / 'skriv' til auto-pipeline", () => {
    for (const verb of ["generer ny artikkel", "lag artikkel om magnesium", "skriv en guide"]) {
      const r = parseNlCommand(verb);
      assert.equal(r.intent, "generer", `Verb '${verb}' bør gi 'generer'`);
      assert.equal(r.navigateTo, "auto");
    }
  });

  it("matcher 'review'/'godkjenn'/'tildel' til review-kø", () => {
    for (const verb of ["review køen", "godkjenn artikler", "tildel til Andre"]) {
      const r = parseNlCommand(verb);
      assert.equal(r.intent, "review", `Verb '${verb}' bør gi 'review'`);
      assert.equal(r.navigateTo, "review");
    }
  });

  it("matcher 'søk'/'finn' til biblioteket", () => {
    const r = parseNlCommand("søk kollagen");
    assert.equal(r.intent, "sok");
    assert.equal(r.navigateTo, "bibliotek");
    assert.equal(r.filter?.q, "kollagen");
  });

  it("returnerer 'ukjent' for input uten gjenkjennbart verb", () => {
    const r = parseNlCommand("foobar baz");
    assert.equal(r.intent, "ukjent");
    assert.match(r.message, /Forstod ikke/);
  });

  it("er case-insensitiv", () => {
    const r = parseNlCommand("PLANLEGG noe");
    assert.equal(r.intent, "planlegg");
  });

  it("matcher 'mangler meta'-spørring til bibliotek-filter", () => {
    const r = parseNlCommand("hvilke artikler mangler meta?");
    assert.equal(r.intent, "sok");
    assert.equal(r.navigateTo, "bibliotek");
    assert.equal(r.filter?.missing, "meta");
  });

  it("matcher 'utkast eldre enn N dager' og trekker ut tallet", () => {
    const r = parseNlCommand("utkast eldre enn 14 dager");
    assert.equal(r.intent, "sok");
    assert.equal(r.navigateTo, "bibliotek");
    assert.equal(r.filter?.status, "draft");
    assert.equal(r.filter?.olderThanDays, "14");
  });

  it("matcher 'mangler hovedbilde' til bibliotek-filter", () => {
    const r = parseNlCommand("artikler uten hovedbilde");
    assert.equal(r.intent, "sok");
    assert.equal(r.filter?.missing, "image");
  });
});
