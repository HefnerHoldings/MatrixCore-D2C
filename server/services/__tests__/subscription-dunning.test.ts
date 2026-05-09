// Task #1867 — Integrasjons-test for dunning state-machinen.
//
// Vi seeder en kunde + et internt abo + en fornyings-ordre i test-DB-en,
// stuber `getBillingAdapter()` med en kontrollerbar mock som returnerer
// `ok=false`/`ok=true` på kommando, og verifiserer at:
//   1. `triggerDunning` oppretter state-rad (attempt_1) + sender ETT varsel.
//   2. Gjentatt `triggerDunning` på samme abo er idempotent (ingen ny rad,
//      ingen nytt varsel).
//   3. `runDunningTick` med fortsatt-feilende adapter advancer
//      attempt_1 → attempt_2 → attempt_3 → hard_cancel og setter abo til
//      'cancelled' på siste tikk.
//   4. `markDunningRecovered` fjerner state-raden, sender recovered-varsel
//      og setter abo til 'active' igjen.
//   5. `getDunningPipelineSnapshot` returnerer korrekte stage-tall.
//
// Hopper over hvis DATABASE_URL ikke er satt — samme mønster som
// insights-engine.integration.test.ts.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";

import { db } from "../../db";
import { customers, subscriptions, orders } from "@shared/schema";
import {
  subscriptionDunningState,
  subscriptionDunningNotifications,
} from "@shared/schema/subscription-dunning";
import {
  triggerDunning,
  markDunningRecovered,
  runDunningTick,
  getDunningPipelineSnapshot,
} from "../subscription-dunning";
import * as billingAdapterModule from "../billing-adapter";
import type { BillingAdapter, BillingAdapterResult } from "../billing-adapter";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? undefined : "DATABASE_URL ikke satt — hopper over";
const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;

class StubBillingAdapter implements BillingAdapter {
  readonly name = "stub";
  result: BillingAdapterResult = { ok: false, chargeMethod: "psp_charge", error: "card_declined" };
  calls = 0;
  async chargeRenewal(_order: unknown): Promise<BillingAdapterResult> {
    this.calls += 1;
    return this.result;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe("subscription-dunning state-machine (Task #1867)", { skip: SKIP }, () => {
  const stub = new StubBillingAdapter();
  const customerId = `cust-dun-${RUN_ID}`;
  const subId = `sub-dun-${RUN_ID}`;
  const orderId = `ord-dun-${RUN_ID}`;
  let originalAdapter: BillingAdapter;

  before(async () => {
    originalAdapter = billingAdapterModule.getBillingAdapter();
    billingAdapterModule.setBillingAdapter(stub);

    await db.insert(customers).values({
      id: customerId,
      email: `dunning-${RUN_ID}@test.local`,
      phone: `+47${(900000000 + Math.floor(Math.random() * 99999999)).toString().slice(0, 8)}`,
      firstName: "Dun",
      lastName: "Tester",
    });
    await db.insert(subscriptions).values({
      id: subId,
      customerId,
      status: "active",
      engine: "internal",
      recurringAmount: 49900,
      nextBillingAt: new Date(Date.now() + 30 * DAY_MS),
    });
    await db.insert(orders).values({
      id: orderId,
      customerId,
      subscriptionId: subId,
      sourceKind: "renewal",
      status: "processing",
      orderValue: 49900,
      orderNumber: `RT-DUN-${RUN_ID}`,
      currency: "NOK",
      firstName: "Dun",
      lastName: "Tester",
      email: `dunning-${RUN_ID}@test.local`,
      phone: `+4790${RUN_ID.slice(-6)}`,
    });
  });

  after(async () => {
    billingAdapterModule.setBillingAdapter(originalAdapter);
    await db.delete(subscriptionDunningNotifications)
      .where(eq(subscriptionDunningNotifications.subscriptionId, subId));
    await db.delete(subscriptionDunningState)
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    await db.delete(orders).where(inArray(orders.id, [orderId]));
    await db.delete(subscriptions).where(eq(subscriptions.id, subId));
    await db.delete(customers).where(eq(customers.id, customerId));
  });

  beforeEach(async () => {
    // Reset state mellom tester.
    await db.delete(subscriptionDunningNotifications)
      .where(eq(subscriptionDunningNotifications.subscriptionId, subId));
    await db.delete(subscriptionDunningState)
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    await db.update(subscriptions).set({ status: "active", cancelledDate: null })
      .where(eq(subscriptions.id, subId));
    stub.calls = 0;
  });

  it("triggerDunning oppretter state og er idempotent", async () => {
    const r1 = await triggerDunning({
      subscriptionId: subId,
      failureReason: "card_declined",
      chargeMethod: "psp_charge",
    });
    assert.equal(r1.created, true);
    assert.equal(r1.stage, "attempt_1");

    const [state1] = await db.select().from(subscriptionDunningState)
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    assert.ok(state1);
    assert.equal(state1.currentStage, "attempt_1");
    assert.equal(state1.attempts, 0);
    assert.ok(state1.nextAttemptAt);

    // Andre kall — idempotent.
    const r2 = await triggerDunning({
      subscriptionId: subId,
      failureReason: "card_declined",
      chargeMethod: "psp_charge",
    });
    assert.equal(r2.created, false);

    const notifs = await db.select().from(subscriptionDunningNotifications)
      .where(eq(subscriptionDunningNotifications.subscriptionId, subId));
    // Bare ÉN attempt_1-rad selv etter to triggerDunning-kall.
    assert.equal(notifs.filter((n) => n.stage === "attempt_1").length, 1);

    // Sub er nå past_due.
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.id, subId));
    assert.equal(sub.status, "past_due");
  });

  it("manual_invoice trigger er no-op", async () => {
    const r = await triggerDunning({
      subscriptionId: subId,
      failureReason: "n/a",
      chargeMethod: "manual_invoice",
    });
    assert.equal(r.created, false);
    const rows = await db.select().from(subscriptionDunningState)
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    assert.equal(rows.length, 0);
  });

  it("runDunningTick eskalerer attempt_1 → _2 → _3 → hard_cancel", async () => {
    stub.result = { ok: false, chargeMethod: "psp_charge", error: "card_declined" };
    await triggerDunning({ subscriptionId: subId, failureReason: "card_declined", chargeMethod: "psp_charge" });

    // Tikk 1: attempt_1 forfalt → advance til attempt_2.
    let now = new Date(Date.now() + 1.1 * DAY_MS);
    // Sett nextAttemptAt manuelt slik at tikk-jobben plukker raden uten å vente i sanntid.
    await db.update(subscriptionDunningState)
      .set({ nextAttemptAt: new Date(now.getTime() - 1000) })
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    let stats = await runDunningTick(now);
    assert.equal(stats.advanced, 1);
    let [state] = await db.select().from(subscriptionDunningState)
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    assert.equal(state.currentStage, "attempt_2");
    assert.equal(state.attempts, 1);

    // Tikk 2: attempt_2 → attempt_3.
    now = new Date(Date.now() + 4.1 * DAY_MS);
    await db.update(subscriptionDunningState)
      .set({ nextAttemptAt: new Date(now.getTime() - 1000) })
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    stats = await runDunningTick(now);
    assert.equal(stats.advanced, 1);
    [state] = await db.select().from(subscriptionDunningState)
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    assert.equal(state.currentStage, "attempt_3");

    // Tikk 3: attempt_3 → hard_cancel.
    now = new Date(Date.now() + 11.1 * DAY_MS);
    await db.update(subscriptionDunningState)
      .set({ nextAttemptAt: new Date(now.getTime() - 1000) })
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    stats = await runDunningTick(now);
    assert.equal(stats.hardCancelled, 1);
    [state] = await db.select().from(subscriptionDunningState)
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    assert.equal(state.currentStage, "hard_cancel");

    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.id, subId));
    assert.equal(sub.status, "cancelled");

    // Sjekk at vi har ETT varsel pr. stage (idempotens).
    const notifs = await db.select().from(subscriptionDunningNotifications)
      .where(eq(subscriptionDunningNotifications.subscriptionId, subId));
    const stages = notifs.map((n) => n.stage).sort();
    assert.deepEqual(stages, ["attempt_1", "attempt_2", "attempt_3", "hard_cancel"]);
  });

  it("markDunningRecovered rydder state og setter sub aktiv", async () => {
    await triggerDunning({ subscriptionId: subId, failureReason: "x", chargeMethod: "psp_charge" });
    const recovered = await markDunningRecovered(subId);
    assert.equal(recovered, true);

    const rows = await db.select().from(subscriptionDunningState)
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    assert.equal(rows.length, 0);

    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.id, subId));
    assert.equal(sub.status, "active");

    // Recovered-varsel er logget.
    const recNotifs = await db.select().from(subscriptionDunningNotifications)
      .where(eq(subscriptionDunningNotifications.subscriptionId, subId));
    assert.ok(recNotifs.some((n) => n.stage === "recovered"));
  });

  it("runDunningTick med ok=true triggerer recovery", async () => {
    stub.result = { ok: false, chargeMethod: "psp_charge", error: "card_declined" };
    await triggerDunning({ subscriptionId: subId, failureReason: "x", chargeMethod: "psp_charge" });

    // Bytt adapteren til "recovered" og kjør tikk.
    stub.result = { ok: true, chargeMethod: "psp_charge", reference: "ok" };
    const now = new Date(Date.now() + 1.1 * DAY_MS);
    await db.update(subscriptionDunningState)
      .set({ nextAttemptAt: new Date(now.getTime() - 1000) })
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    const stats = await runDunningTick(now);
    assert.equal(stats.recovered, 1);

    const rows = await db.select().from(subscriptionDunningState)
      .where(eq(subscriptionDunningState.subscriptionId, subId));
    assert.equal(rows.length, 0);
  });

  it("getDunningPipelineSnapshot reflekterer aktive rader", async () => {
    await triggerDunning({ subscriptionId: subId, failureReason: "x", chargeMethod: "psp_charge" });
    const snap = await getDunningPipelineSnapshot();
    assert.ok(snap.stages.attempt_1 >= 1, "attempt_1 skal inkludere vår sub");
    assert.ok(snap.totals.activeDunning >= 1);
    assert.ok(snap.rows.some((r) => r.subscriptionId === subId));
  });
});
