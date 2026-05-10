// Task #2036 — Idempotens-test for scheduler-wrapperen
// `processAudienceAnomalyDaily`. Vi stubber `db.execute` slik at INSERT-en
// inn i `automation_runs` returnerer en 23505-konflikt (samme dag har
// allerede claimet kjøringen). Da skal wrapperen returnere "skipped" og
// IKKE kjøre selve anomaly-jobben.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../../db";
import { processAudienceAnomalyDaily } from "../segment-anomaly";

type AnyFn = (...args: unknown[]) => unknown;

const ORIG_EXECUTE = db.execute.bind(db);

let executeCalls: string[] = [];
let nextExecute: ((sqlText: string, idx: number) => Promise<{ rows: unknown[] }>) | null = null;

function installStub(): void {
  (db as unknown as { execute: AnyFn }).execute = (async (q: unknown) => {
    let txt = "";
    try {
      txt = JSON.stringify(q);
    } catch {
      txt = String(q);
    }
    const idx = executeCalls.length;
    executeCalls.push(txt);
    if (!nextExecute) return { rows: [] };
    return nextExecute(txt, idx);
  }) as AnyFn;
}

function restoreStub(): void {
  (db as unknown as { execute: AnyFn }).execute = ORIG_EXECUTE as AnyFn;
}

describe("processAudienceAnomalyDaily (scheduler-idempotens)", () => {
  before(installStub);
  after(restoreStub);
  beforeEach(() => {
    executeCalls = [];
    nextExecute = null;
  });

  it("returnerer 'skipped' når dagens kjøring allerede er claimet (23505)", async () => {
    nextExecute = async (txt) => {
      // CREATE TABLE IF NOT EXISTS automation_runs ... → ok
      // INSERT INTO automation_runs ... → 23505 (unique violation)
      if (txt.includes("INSERT INTO automation_runs")) {
        const err = new Error("duplicate key value violates unique constraint") as Error & { code?: string };
        err.code = "23505";
        throw err;
      }
      return { rows: [] };
    };

    const result = await processAudienceAnomalyDaily();
    assert.deepEqual(result, { status: "skipped" });

    // Vi skal ha forsøkt nøyaktig CREATE TABLE + INSERT (2 stk),
    // og INGEN UPDATE — siden vi aldri kjørte selve jobben.
    assert.ok(executeCalls.some((t) => t.includes("CREATE TABLE IF NOT EXISTS automation_runs")));
    assert.ok(executeCalls.some((t) => t.includes("INSERT INTO automation_runs")));
    assert.equal(
      executeCalls.filter((t) => t.includes("UPDATE automation_runs")).length,
      0,
    );
  });

  it("returnerer 'error' når claim-INSERT feiler med ukjent feil", async () => {
    nextExecute = async (txt) => {
      if (txt.includes("INSERT INTO automation_runs")) {
        const err = new Error("connection reset") as Error & { code?: string };
        err.code = "08006";
        throw err;
      }
      return { rows: [] };
    };

    const result = await processAudienceAnomalyDaily();
    assert.equal(result.status, "error");
  });
});
