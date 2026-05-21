// Task #2975 — Kontrakt-test for `processWooInboundEvent`.
//
// Den gamle WC-inbound-flyten hadde INGEN dedupe-rad i det hele tatt,
// så vi prosesserte samme delivery to ganger ved WC-retries. Hvis vi
// hadde lagt inn dedupe-skriv FØR upsert (slik den opprinnelige bug-en
// i PSP-handlerne var, jf. Task #2968) ville en feilet upsert ha
// "stjålet" delivery-id-en og blokkert WC sin neste retry.
//
// Testene under verifiserer at "logikk først, dedupe sist"-kontrakten
// holder:
//   1. fn() kaster ⇒ ingen rad i `wc_inbound_events` ⇒ andre kall
//      (samme delivery-id) får kjøre fn() på nytt.
//   2. fn() lykkes ⇒ dedupe-rad skrives ⇒ tredje kall returnerer
//      deduped:true uten å re-kjøre fn().
//   3. Pre-sjekken treffer en eksisterende rad ⇒ deduped:true.

import { test as nodeTest, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { processWooInboundEvent } from "./inbound-idempotency";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Woo inbound-idempotency-tester (krever Postgres).";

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

const RUN_ID = `wc_idem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextId = () => `${RUN_ID}_${(++counter).toString(36)}`;

async function countEvents(deliveryId: string): Promise<number> {
  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM wc_inbound_events WHERE delivery_id = ${deliveryId}
  `);
  return Number((rows.rows[0] as { c: number }).c);
}

async function cleanup(): Promise<void> {
  await db.execute(sql`DELETE FROM wc_inbound_events WHERE delivery_id LIKE ${`%${RUN_ID}%`}`);
}

after(async () => {
  await cleanup();
});

function input(deliveryId: string) {
  return {
    deliveryId,
    webhookId: "wh_test",
    topic: "order.updated",
    resourceId: "12345",
    rawPayload: { _testRun: RUN_ID, id: 12345 },
  };
}

test(
  "processWooInboundEvent: upsert kaster → ingen dedupe-rad → WC-retry får kjøre fn() på nytt",
  async () => {
    const deliveryId = nextId();
    let calls = 0;

    // Første kall — simulerer en kortvarig DB-feil i upsert-en.
    // Forventer ok:false, og INGEN rad i wc_inbound_events. Dette er
    // hele poenget med Task #2975: gamle koden ville ha skrevet raden
    // før upsert, så WC' neste retry hadde blitt "deduped" og syncen
    // hadde aldri kommet inn.
    const r1 = await processWooInboundEvent(input(deliveryId), async () => {
      calls++;
      throw new Error("simulert DB-timeout under upsert");
    });
    assert.equal(r1.ok, false, "fn() kaster ⇒ ok:false");
    assert.equal(calls, 1);
    assert.equal(
      await countEvents(deliveryId),
      0,
      "ingen dedupe-rad skal være skrevet når fn() kaster — Task #2975 regresjons-vakt",
    );

    // Andre kall (WC-retry) — denne gangen lykkes upsert. Forventer at
    // fn() faktisk KJØRER (ikke deduped), og at raden skrives som
    // siste steg.
    const r2 = await processWooInboundEvent(input(deliveryId), async () => {
      calls++;
      return "ok";
    });
    assert.equal(r2.ok, true);
    if (r2.ok) {
      assert.equal(r2.deduped, false, "retry skal ikke være deduped — første forsøk skrev ingen rad");
    }
    assert.equal(calls, 2);
    assert.equal(await countEvents(deliveryId), 1, "dedupe-raden skrives NÅR fn() lykkes");

    // Tredje kall — samme delivery-id. Forventer deduped:true uten å
    // kjøre fn() på nytt.
    const r3 = await processWooInboundEvent(input(deliveryId), async () => {
      calls++;
      return "should-not-run";
    });
    assert.equal(r3.ok, true);
    if (r3.ok) {
      assert.equal(r3.deduped, true);
    }
    assert.equal(calls, 2, "fn() skal IKKE ha kjørt på tredje kall");
  },
);

test(
  "processWooInboundEvent: lykkes på første kall → dedupe-rad skrevet → andre kall deduped",
  async () => {
    const deliveryId = nextId();
    let calls = 0;

    const r1 = await processWooInboundEvent(input(deliveryId), async () => {
      calls++;
      return { intent: "ok" };
    });
    assert.equal(r1.ok, true);
    if (r1.ok && !r1.deduped) {
      assert.deepEqual(r1.value, { intent: "ok" });
    }
    assert.equal(await countEvents(deliveryId), 1);

    const r2 = await processWooInboundEvent(input(deliveryId), async () => {
      calls++;
      return "should-not-run";
    });
    assert.equal(r2.ok, true);
    if (r2.ok) {
      assert.equal(r2.deduped, true);
    }
    assert.equal(calls, 1);
  },
);
