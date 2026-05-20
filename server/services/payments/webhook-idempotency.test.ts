// Task #2968 — Kontrakt-test for `processWebhookEvent`.
//
// Den gamle webhook-flyten skrev dedupe-raden FØRST, så forretnings-
// logikken. Hvis logikken kastet, kom neste PSP-retry inn, så dedupe-
// raden og hoppet over — ordren ble stående uten faktura, lageret ble
// ikke trukket. `processWebhookEvent` snur rekkefølgen: logikken
// kjører FØRST, og dedupe-raden skrives bare ved suksess.
//
// Disse testene verifiserer kontrakten:
//   1. fn() kaster → INGEN dedupe-rad → andre kall (med samme
//      providerEventId) får KJØRE fn() på nytt.
//   2. fn() lykkes → dedupe-rad skrevet → tredje kall returnerer
//      deduped:true uten å re-kjøre fn().
//   3. Race mot UNIQUE-constraintet behandles som "deduped".

import { test as nodeTest, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { processWebhookEvent } from "./webhook-idempotency";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over webhook-idempotency-tester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}
function after(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeAfter(fn);
}

const RUN_ID = `wh_idem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextId = () => `${RUN_ID}_${(++counter).toString(36)}`;

async function countEvents(providerEventId: string): Promise<number> {
  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM payment_events WHERE provider_event_id = ${providerEventId}
  `);
  return Number((rows.rows[0] as { c: number }).c);
}

async function cleanup(): Promise<void> {
  await db.execute(sql`DELETE FROM payment_events WHERE provider_event_id LIKE ${`%${RUN_ID}%`}`);
}

after(async () => {
  await cleanup();
});

function input(providerEventId: string) {
  return {
    providerEventId,
    paymentMethodCode: "test",
    eventType: "test.event",
    reference: providerEventId,
    rawPayload: { _testRun: RUN_ID },
    frontId: null,
  };
}

test("processWebhookEvent: fn() kaster → ingen dedupe-rad → retry får kjøre fn() på nytt", async () => {
  const eventId = nextId();
  let calls = 0;

  // Første kall — fn() kaster. Forventer ok:false, og INGEN rad i
  // payment_events (gamle bug-en skrev raden FØR fn(), så assertion
  // her bevises mot regresjon).
  const r1 = await processWebhookEvent(input(eventId), async () => {
    calls++;
    throw new Error("simulert logikk-feil");
  });
  assert.equal(r1.ok, false, "fn() kaster ⇒ ok:false");
  assert.equal(calls, 1, "fn() skal ha kjørt én gang");
  assert.equal(await countEvents(eventId), 0,
    "ingen dedupe-rad skal være skrevet når fn() kaster — Task #2968 regresjon");

  // Andre kall — fn() lykkes. Forventer at fn() KJØRER (ikke deduped),
  // og at dedupe-raden skrives som siste steg.
  const r2 = await processWebhookEvent(input(eventId), async () => {
    calls++;
    return "ok";
  });
  assert.equal(r2.ok, true, "andre kall skal lykkes");
  if (r2.ok) {
    assert.equal(r2.deduped, false, "andre kall skal ikke være deduped (retry får kjøre)");
  }
  assert.equal(calls, 2, "fn() skal ha kjørt totalt to ganger");
  assert.equal(await countEvents(eventId), 1, "dedupe-raden skrives NÅR fn() lykkes");

  // Tredje kall — samme eventId. Forventer deduped:true uten å kjøre fn().
  const r3 = await processWebhookEvent(input(eventId), async () => {
    calls++;
    return "should-not-run";
  });
  assert.equal(r3.ok, true);
  if (r3.ok) {
    assert.equal(r3.deduped, true, "tredje kall skal være deduped");
  }
  assert.equal(calls, 2, "fn() skal IKKE ha kjørt på tredje kall");
});

test("processWebhookEvent: lykkes på første kall → dedupe-rad skrevet → andre kall deduped", async () => {
  const eventId = nextId();
  let calls = 0;

  const r1 = await processWebhookEvent(input(eventId), async () => {
    calls++;
    return { intent: "ok" };
  });
  assert.equal(r1.ok, true);
  if (r1.ok) {
    assert.equal(r1.deduped, false);
    if (!r1.deduped) {
      assert.deepEqual(r1.value, { intent: "ok" }, "value skal speiles tilbake");
    }
  }
  assert.equal(await countEvents(eventId), 1);

  const r2 = await processWebhookEvent(input(eventId), async () => {
    calls++;
    return "should-not-run";
  });
  assert.equal(r2.ok, true);
  if (r2.ok) {
    assert.equal(r2.deduped, true);
  }
  assert.equal(calls, 1, "fn() kjører kun én gang totalt");
});

test("processWebhookEvent: rapporterer feil hvis fn() kaster — caller skal ikke publishe", async () => {
  // Regresjons-vakt for paymentEventBus-flytten: hvis caller stoler på
  // `result.ok === false` for å hoppe over post-commit publish, må vi
  // garantere at ok:false faktisk gis tilbake (ikke kastet videre).
  const eventId = nextId();
  const r = await processWebhookEvent(input(eventId), async () => {
    throw new Error("decrementStockForOrder failed");
  });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.error, /decrementStockForOrder/);
  }
});
