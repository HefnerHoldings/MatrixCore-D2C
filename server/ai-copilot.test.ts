// Task #771 — Tester for hardkodede begrensninger og whitelist i ai-copilot.
//
// Vi tester at:
//   1. executeSuggestion kaster på en type som ikke står på WHITELIST
//      (selv om raden ligger i DB), med code 'not_whitelisted'.
//   2. revertSuggestion krever korrekt token, og blir avvist når
//      24-timers-vinduet er utløpt.
//   3. Det partielle unique-indekset (type, context_key) WHERE
//      status='pending' faktisk de-dupliserer to pending-forslag av
//      samme type+contextKey.
//
// Følger HAS_DB-gating-mønsteret fra inbox-admin.test.ts: hopper over
// alt hvis DATABASE_URL ikke er satt, og rydder opp egne rader i after().

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";

import { db } from "./db";
import { aiActionSuggestions, auditLogs } from "@shared/schema";
import {
  CopilotError,
  REVERT_WINDOW_MS,
  executeSuggestion,
  revertSuggestion,
} from "./ai-copilot";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TEST_ADMIN = "test-admin-771";

const createdSuggestionIds: string[] = [];

async function insertSuggestion(values: typeof aiActionSuggestions.$inferInsert): Promise<string> {
  const [row] = await db
    .insert(aiActionSuggestions)
    .values(values)
    .returning({ id: aiActionSuggestions.id });
  createdSuggestionIds.push(row.id);
  return row.id;
}

describe("ai-copilot HARD_LIMITS / WHITELIST", { skip: SKIP }, () => {
  after(async () => {
    if (createdSuggestionIds.length > 0) {
      await db
        .delete(aiActionSuggestions)
        .where(inArray(aiActionSuggestions.id, createdSuggestionIds));
    }
    await db.delete(auditLogs).where(eq(auditLogs.adminUser, TEST_ADMIN));
  });

  it("executeSuggestion kaster CopilotError(not_whitelisted) for ukjent type", async () => {
    const id = await insertSuggestion({
      type: "totally_fake_type_771",
      contextKey: `fake-${Date.now()}-${Math.random()}`,
      title: "Fake suggestion",
      consequenceText: "Skal ikke kjøres",
      context: {},
      score: 1,
      status: "pending",
    });

    let caught: unknown = null;
    try {
      await executeSuggestion({
        id,
        adminUserId: TEST_ADMIN,
        adminRole: "superadmin",
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof CopilotError, "skal kaste CopilotError");
    assert.equal((caught as CopilotError).code, "not_whitelisted");

    // Raden skal ikke være markert som 'executed' — transaksjonen
    // rullet tilbake claim-en, så status går tilbake til 'pending'.
    const [row] = await db
      .select({ status: aiActionSuggestions.status })
      .from(aiActionSuggestions)
      .where(eq(aiActionSuggestions.id, id))
      .limit(1);
    assert.notEqual(row.status, "executed", "ikke-whitelisted type skal aldri ende som 'executed'");
  });

  it("revertSuggestion avviser feil token", async () => {
    const realToken = "a".repeat(32);
    const id = await insertSuggestion({
      type: "pause_low_ctr_campaign",
      contextKey: `revtok-${Date.now()}-${Math.random()}`,
      title: "Revert-token-test",
      consequenceText: "n/a",
      context: { campaignId: "00000000-0000-4000-8000-000000000771" },
      score: 1,
      status: "executed",
    });
    // Patch in token + executedAt så raden ser ut som en gyldig
    // utført handling med kjent token.
    await db
      .update(aiActionSuggestions)
      .set({
        reversalToken: realToken,
        executedAt: new Date(),
        executedBy: TEST_ADMIN,
        revertPayload: {},
      })
      .where(eq(aiActionSuggestions.id, id));

    let caught: unknown = null;
    try {
      await revertSuggestion({
        id,
        reversalToken: "b".repeat(32), // feil token
        adminUserId: TEST_ADMIN,
        adminRole: "superadmin",
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof CopilotError, "skal kaste CopilotError");
    assert.equal((caught as CopilotError).code, "bad_token");
  });

  it("revertSuggestion avviser når 24-timers-vinduet er utløpt", async () => {
    const realToken = "c".repeat(32);
    const id = await insertSuggestion({
      type: "pause_low_ctr_campaign",
      contextKey: `revwin-${Date.now()}-${Math.random()}`,
      title: "Revert-vindu-test",
      consequenceText: "n/a",
      context: { campaignId: "00000000-0000-4000-8000-000000000772" },
      score: 1,
      status: "executed",
    });
    // Sett executedAt til godt utenfor 24t-vinduet.
    const tooOld = new Date(Date.now() - REVERT_WINDOW_MS - 60_000);
    await db
      .update(aiActionSuggestions)
      .set({
        reversalToken: realToken,
        executedAt: tooOld,
        executedBy: TEST_ADMIN,
        revertPayload: {},
      })
      .where(eq(aiActionSuggestions.id, id));

    let caught: unknown = null;
    try {
      await revertSuggestion({
        id,
        reversalToken: realToken,
        adminUserId: TEST_ADMIN,
        adminRole: "superadmin",
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof CopilotError, "skal kaste CopilotError");
    assert.equal((caught as CopilotError).code, "window_expired");
  });

  it("revertSuggestion lykkes innenfor 24t-vinduet med riktig token", async () => {
    const realToken = "d".repeat(32);
    const id = await insertSuggestion({
      type: "pause_low_ctr_campaign",
      contextKey: `revok-${Date.now()}-${Math.random()}`,
      title: "Revert-ok-test",
      consequenceText: "n/a",
      // Tom revertPayload → handler returnerer "Ingen kampanje å
      // rulle tilbake." uten å røre adCampaigns. Det isolerer testen
      // fra produksjonsdata.
      context: {},
      score: 1,
      status: "executed",
    });
    await db
      .update(aiActionSuggestions)
      .set({
        reversalToken: realToken,
        executedAt: new Date(),
        executedBy: TEST_ADMIN,
        revertPayload: {},
      })
      .where(eq(aiActionSuggestions.id, id));

    const result = await revertSuggestion({
      id,
      reversalToken: realToken,
      adminUserId: TEST_ADMIN,
      adminRole: "superadmin",
    });
    assert.equal(result.suggestion.status, "reverted");
    assert.ok(result.suggestion.revertedAt, "revertedAt skal være satt");
  });

  it("partial unique index de-dupliserer to pending forslag av samme type+contextKey", async () => {
    const ctxKey = `dupkey-${Date.now()}-${Math.random()}`;
    const baseValues = {
      type: "setup_restock_alert",
      contextKey: ctxKey,
      title: "Dup-test",
      consequenceText: "n/a",
      context: { skus: ["SKU-A"] },
      score: 10,
      status: "pending",
    } as const;

    // Første insert lykkes.
    const first = await insertSuggestion({ ...baseValues });

    // Andre insert MED onConflictDoNothing skal ikke gi noen ny rad
    // (det partielle uq-indekset stopper duplikatet).
    const dup = await db
      .insert(aiActionSuggestions)
      .values({ ...baseValues })
      .onConflictDoNothing()
      .returning({ id: aiActionSuggestions.id });
    if (dup.length > 0) createdSuggestionIds.push(dup[0].id);
    assert.equal(
      dup.length,
      0,
      "andre pending-rad med samme (type, contextKey) skal de-dupliseres",
    );

    // Andre insert UTEN onConflict skal kaste på unique-violation.
    let conflict: unknown = null;
    try {
      const row = await db
        .insert(aiActionSuggestions)
        .values({ ...baseValues })
        .returning({ id: aiActionSuggestions.id });
      if (row[0]) createdSuggestionIds.push(row[0].id);
    } catch (e) {
      conflict = e;
    }
    assert.ok(conflict, "raw insert av duplikat skal kaste unique-violation");

    // Sanity: bare én pending-rad finnes for (type, contextKey).
    const rows = await db
      .select({ id: aiActionSuggestions.id })
      .from(aiActionSuggestions)
      .where(eq(aiActionSuggestions.contextKey, ctxKey));
    assert.equal(rows.length, 1, "kun én pending-rad skal eksistere for nøkkelen");
    assert.equal(rows[0].id, first);
  });
});
