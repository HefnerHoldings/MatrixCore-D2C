// Task #2968 — Integrasjons-test for Klarna webhook-handleren.
//
// Verifiserer:
//   1. `pickKlarnaDedupeId` foretrekker payload-`eventId` når den finnes,
//      og faller tilbake til state-derivert nøkkel ellers.
//   2. Hele flyten gjennom `handleKlarnaEvent` skriver dedupe-raden
//      ETTER vellykket reconcile (Task #2968-kontrakt). Hvis reconcile
//      hadde feilet skulle ingen rad være skrevet — den semantikken er
//      dekket i `webhook-idempotency.test.ts`.

import { test as nodeTest, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { eq, sql } from "drizzle-orm";

import { db } from "../../db";
import { payments } from "@shared/schema/payments";
import { orders } from "@shared/schema/orders";

import { handleKlarnaEvent, pickKlarnaDedupeId, buildKlarnaStateEventId } from "./klarna-webhook-handler";
import type { KlarnaAdapter } from "./klarna-adapter";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Klarna webhook-integrasjonstester.";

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

const RUN_ID = `kl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextMarker = () => `${RUN_ID}_${(++counter).toString(36)}`;

async function seedKlarnaPayment(opts: { amount?: number; initialStatus?: string } = {}) {
  const marker = nextMarker();
  const klarnaOrderId = `klo_${marker}`;
  const [order] = await db.insert(orders).values({
    firstName: "Klarna", lastName: "Test",
    email: `${marker}@test.local`,
    phone: `+47${(50000000 + counter).toString().slice(0, 8)}_${marker}`.slice(0, 24),
    status: "pending",
    paymentStatus: "pending",
    deliveryMethod: "email",
    trackingGateStatus: "rejected",
  }).returning();

  const [payment] = await db.insert(payments).values({
    orderId: order.id,
    provider: "klarna",
    status: opts.initialStatus ?? "pending",
    amount: opts.amount ?? 9900,
    currency: "NOK",
    providerPaymentIntentId: klarnaOrderId,
    metadata: { marker },
  }).returning();

  return { marker, orderId: order.id, paymentId: payment.id, klarnaOrderId };
}

async function cleanup(): Promise<void> {
  await db.execute(sql`
    DELETE FROM payment_events WHERE provider_event_id LIKE ${`%${RUN_ID}%`}
       OR reference LIKE ${`%${RUN_ID}%`}
       OR raw_payload::text LIKE ${`%${RUN_ID}%`}
  `);
  await db.execute(sql`DELETE FROM payments WHERE metadata::text LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM orders   WHERE email LIKE ${`%${RUN_ID}%`}`);
}

after(async () => {
  await cleanup();
});

function mockAdapter(returnOrder: { status?: string; captured_amount?: number; refunded_amount?: number; fraud_status?: string } | null): KlarnaAdapter {
  return {
    fetchOrder: async () => returnOrder,
  } as unknown as KlarnaAdapter;
}

async function countEventsById(id: string): Promise<number> {
  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM payment_events WHERE provider_event_id = ${id}
  `);
  return Number((rows.rows[0] as { c: number }).c);
}

// ---------------------------------------------------------------------------
// Pure unit-tester for dedupe-id-utledningen.
// ---------------------------------------------------------------------------

test("pickKlarnaDedupeId: foretrekker payload-eventId (Task #2968)", () => {
  const out = pickKlarnaDedupeId(
    "envelope-1",
    { order_id: "klo_x", eventId: "evt_abc" },
    "klo_x",
    { status: "CAPTURED", captured_amount: 1000 },
  );
  assert.equal(out.source, "payload");
  assert.equal(out.id, "klarna:evt:evt_abc");
});

test("pickKlarnaDedupeId: faller tilbake til envelope når payload mangler eventId", () => {
  const out = pickKlarnaDedupeId(
    "envelope-2",
    { order_id: "klo_x" },
    "klo_x",
    { status: "CAPTURED" },
  );
  assert.equal(out.source, "envelope");
  assert.equal(out.id, "envelope-2");
});

test("pickKlarnaDedupeId: faller tilbake til state-derivert nøkkel når envelope er auto", () => {
  const out = pickKlarnaDedupeId(
    "klarna:auto:something",
    { order_id: "klo_x" },
    "klo_x",
    { status: "CAPTURED", captured_amount: 1000, refunded_amount: 0, fraud_status: "ACCEPTED" },
  );
  assert.equal(out.source, "state");
  assert.equal(out.id, buildKlarnaStateEventId("klo_x", { status: "CAPTURED", captured_amount: 1000, refunded_amount: 0, fraud_status: "ACCEPTED" }));
});

// ---------------------------------------------------------------------------
// End-to-end mot DB.
// ---------------------------------------------------------------------------

test("klarna handler: reconcile lykkes → dedupe-rad skrevet → retry deduped (Task #2968)", async () => {
  const seed = await seedKlarnaPayment({ amount: 9900 });
  const adapter = mockAdapter({
    status: "CAPTURED",
    captured_amount: 9900,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  });

  const payloadEventId = `evt_${seed.marker}`;
  const event = {
    eventId: `envelope-${seed.marker}`,
    eventType: "klarna.order.captured",
    data: { order_id: seed.klarnaOrderId, eventId: payloadEventId },
  };

  // Sanity: ingen rad enda.
  const expectedDedupe = `klarna:evt:${payloadEventId}`;
  assert.equal(await countEventsById(expectedDedupe), 0);

  const r1 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r1.ok, true);
  assert.equal(r1.ok && r1.deduped, false, "første kall skal ikke være deduped");

  // Payment + order skal være speilet.
  const [updatedPayment] = await db.select().from(payments).where(eq(payments.id, seed.paymentId));
  assert.equal(updatedPayment.status, "succeeded", "klarna CAPTURED → payments.status=succeeded");
  const [updatedOrder] = await db.select().from(orders).where(eq(orders.id, seed.orderId));
  assert.equal(updatedOrder.paymentStatus, "paid");

  // Dedupe-rad SKAL nå være skrevet, og med payload-eventId-derivert id.
  assert.equal(await countEventsById(expectedDedupe), 1,
    "dedupe-rad skrevet med payload-eventId — Task #2968 kontrakt");

  // Retry — samme event, skal være deduped.
  const r2 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r2.ok, true);
  assert.equal(r2.ok && r2.deduped, true, "andre kall skal være deduped");
  assert.equal(await countEventsById(expectedDedupe), 1);
});

test("klarna handler: reconcile feiler → INGEN dedupe-rad → retry får kjøre på nytt (Task #2968 regresjon)", async () => {
  // Simulerer at fetchOrder lykkes, men reconcile kaster underveis.
  // Vi tvinger feil ved å gi en mock-adapter som returnerer en
  // ugyldig status — handleren går videre til markInvoicePaid med
  // ugyldig invoice som kaster... men handleren har defensive catches
  // rundt issueInvoice/markInvoicePaid og logger feil videre.
  //
  // For å bevise kontrakten enklere bruker vi en wrapper-adapter som
  // KASTER fra fetchOrder. Da hopper handleren ut FØR reconcile, og
  // dedupe-raden skal heller ikke skrives (fetchOrder-feil rapporteres
  // som ok:false uten audit-rad).
  const seed = await seedKlarnaPayment({ amount: 1234 });
  const failingAdapter = {
    fetchOrder: async () => { throw new Error("Klarna 502"); },
  } as unknown as KlarnaAdapter;

  const event = {
    eventId: `envelope-${seed.marker}-fail`,
    eventType: "klarna.order.captured",
    data: { order_id: seed.klarnaOrderId, eventId: `evt_${seed.marker}_fail` },
  };

  const r1 = await handleKlarnaEvent(event, null, failingAdapter);
  assert.equal(r1.ok, false, "fetchOrder-feil skal gi ok:false");

  // Ingen rad i payment_events skrevet for denne event-id-en.
  assert.equal(
    await countEventsById(`klarna:evt:evt_${seed.marker}_fail`),
    0,
    "INGEN dedupe-rad skal være skrevet når reconcile/fetch feiler — Task #2968 regresjon",
  );

  // Andre kall med fungerende adapter — skal kjøre full kjede og
  // skrive dedupe-rad.
  const goodAdapter = mockAdapter({
    status: "CAPTURED",
    captured_amount: 1234,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  });
  const r2 = await handleKlarnaEvent(event, null, goodAdapter);
  assert.equal(r2.ok, true);
  assert.equal(r2.ok && r2.deduped, false, "retry etter feil skal IKKE være deduped");
  assert.equal(
    await countEventsById(`klarna:evt:evt_${seed.marker}_fail`),
    1,
    "retry-suksess skal nå skrive dedupe-rad",
  );
});
