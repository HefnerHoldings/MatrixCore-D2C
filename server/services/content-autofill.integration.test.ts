// Task #1138 — Integrasjonstest for content-autofill-tjenesten.
//
// Dekker tre punkter koderevisjonen krevde verifisert:
//   1. Master-bryter av  → ingen handling, reason="Master-bryter av"
//   2. Terskel nådd      → skip uten å enqueue noe, reason inneholder "terskel"
//   3. Budsjett brukt opp → skip uten å enqueue noe, reason inneholder "budsjett"
//
// Skipper rent hvis DATABASE_URL ikke er satt.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";

import { count } from "drizzle-orm";
import { db } from "../db";
import { contentAutoFillRuns } from "@shared/schema";
import {
  getAutoFillSettings,
  updateAutoFillSettings,
  runContentAutoFill,
  selectCandidates,
} from "./content-autofill";

async function countRuns(): Promise<number> {
  const [r] = await db.select({ value: count() }).from(contentAutoFillRuns);
  return Number(r?.value ?? 0);
}

const RUN = !!process.env.DATABASE_URL;

describe("content-autofill (Task #1138)", { skip: !RUN ? "DATABASE_URL not set" : undefined }, () => {
  // Snapshot original settings → restore etter alle tester slik at vi ikke
  // forstyrrer andre kjøringer. Singleton-tabell, så snapshot er trivielt.
  let snapshot: Awaited<ReturnType<typeof getAutoFillSettings>> | null = null;

  before(async () => {
    snapshot = await getAutoFillSettings();
  });

  after(async () => {
    if (snapshot) {
      await updateAutoFillSettings({
        enabled: snapshot.enabled,
        threshold: snapshot.threshold,
        dailyCap: snapshot.dailyCap,
        monthlyBudgetNok: snapshot.monthlyBudgetNok,
        sourcesEnabled: snapshot.sourcesEnabled,
      });
    }
  });

  it("master-bryter av: returnerer 'Master-bryter av' uten å enqueue", async () => {
    await updateAutoFillSettings({
      enabled: false,
      threshold: 5,
      dailyCap: 3,
      monthlyBudgetNok: 5000,
    });
    const before = await countRuns();
    const r = await runContentAutoFill();
    const after = await countRuns();
    assert.equal(r.enabled, false);
    assert.equal(r.reason, "Master-bryter av");
    assert.deepEqual(r.enqueued, []);
    assert.equal(after, before, "ingen nye runs-rader skal opprettes");
  });

  it("terskel nådd: skip når kø-dybde ≥ terskel", async () => {
    // Setter threshold=1 — i en utviklings-DB med eksisterende artikler/plan-items
    // er køen typisk allerede over 1, så vi treffer terskelen umiddelbart.
    await updateAutoFillSettings({ enabled: true, threshold: 1, dailyCap: 3, monthlyBudgetNok: 5_000_000 });
    const before = await countRuns();
    const r = await runContentAutoFill();
    const after = await countRuns();
    assert.equal(r.enabled, true);
    assert.ok(
      r.queueDepth >= r.threshold,
      `forventet queueDepth(${r.queueDepth}) ≥ threshold(${r.threshold})`,
    );
    assert.match(r.reason, /terskel/i);
    assert.deepEqual(r.enqueued, []);
    assert.equal(after, before);
  });

  it("budsjett brukt opp: skip når månedsforbruk ≥ cap", async () => {
    // Setter cap=0 NOK — uansett spend ≥ 0 vil checkMonthlyBudget returnere
    // ok=false (spent < cap er false når cap=0). Bruker veldig høy terskel
    // slik at threshold-sjekken ikke maskerer budsjettsjekken.
    await updateAutoFillSettings({ enabled: true, threshold: 100_000, dailyCap: 3, monthlyBudgetNok: 0 });
    const before = await countRuns();
    const r = await runContentAutoFill();
    const after = await countRuns();
    assert.equal(r.budget.ok, false);
    assert.match(r.reason, /budsjett/i);
    assert.deepEqual(r.enqueued, []);
    assert.equal(after, before);
  });

  it("selectCandidates: alle kilder av → tom liste", async () => {
    const cands = await selectCandidates(3, { seoGap: false, clusterGap: false, seasonal: false });
    assert.deepEqual(cands, []);
  });

  it("getAutoFillSettings: oppretter singleton hvis fraværende, ellers idempotent", async () => {
    // To kall på rad må returnere samme id (vi sletter ikke raden noensinne).
    const a = await getAutoFillSettings();
    const b = await getAutoFillSettings();
    assert.equal(a.id, b.id);
    // Sjekk at default-feltene gir mening når singleton er fersk.
    assert.equal(typeof a.enabled, "boolean");
    assert.equal(typeof a.threshold, "number");
    assert.equal(typeof a.dailyCap, "number");
    assert.equal(typeof a.monthlyBudgetNok, "number");
  });
});
