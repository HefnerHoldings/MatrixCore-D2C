// Task #261 — Ende-til-ende-tester for Vipps + Klarna webhook-handlere.
//
// Komplementerer `webhook-dispatchers.test.ts` (rene helper-tester) med
// integrasjonstester som faktisk kjører `handleVippsEvent` og
// `handleKlarnaEvent` mot databasen for å verifisere:
//   - state-overgang (`payments.status` blir korrekt for hver event-type)
//   - dedupe (samme event prosessert to ganger → kun én rad i
//     `payment_events`, kun ett state-skift)
//
// Klarna-adapteren er injektert som parameter, så vi mocker bare
// `fetchOrder`. Vipps-handleren har ingen utgående PSP-kall (dispatcheren
// reconciler kun lokalt fra payload), så ingen mock trengs der.
//
// Tester kjører uten ekte PSP-credentials fordi:
//   - Vipps: dispatcher-laget bruker kun event-bodyen.
//   - Klarna: vi gir en in-memory adapter med stub for `fetchOrder`.
//
// DB: bruker den samme test-DB-en som resten av `npm test`-suiten
// (`scripts/run-tests.sh`). Hver test rydder etter seg via
// `cleanupByMarker(marker)` som matcher unike test-ID-er på `metadata.marker`.

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { eq, sql } from "drizzle-orm";

import { db, pool } from "../../db";
import { payments } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { orders, subscriptions } from "@shared/schema/orders";

import crypto from "node:crypto";

import { handleVippsEvent, type VippsEvent } from "./vipps-webhook-handler";
import {
  handleKlarnaEvent,
  buildKlarnaStateEventId,
  type KlarnaFetchedOrderState,
} from "./klarna-webhook-handler";
import { KlarnaAdapter } from "./klarna-adapter";
import { VippsAdapter } from "./vipps-adapter";
import { PaymentProviderError } from "./payment-provider";

// ---------------------------------------------------------------------------
// DB-availability guard (Task #273)
// ---------------------------------------------------------------------------
// Disse testene kjører ekte INSERT/UPDATE mot Postgres. På utviklerlaptopper
// og i vanlig CI er `DATABASE_URL` satt og alt funker. For lette CI-job-er
// (f.eks. en "smoke"-pipeline uten DB) ville filen krasje på første
// `db.insert(...)`. For å holde `scripts/run-tests.sh` grønn uavhengig av
// DB-tilgjengelighet wrapper vi `test`/`before`/`after` og:
//   - markerer hver test som skipped med en tydelig melding når
//     `DATABASE_URL` mangler,
//   - no-op-er `before`/`after`-hookene så vi aldri rører `pool`/`db`.
// Resultatet vises som "skipped" i test-runneren, ikke som en silent pass.
const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Vipps/Klarna webhook-integrasjonstester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}

function before(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeBefore(fn);
}

function after(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeAfter(fn);
}

// ---------------------------------------------------------------------------
// Test-harness — fixtures + cleanup
// ---------------------------------------------------------------------------

const RUN_ID = `t261_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextMarker = () => `${RUN_ID}_${(++counter).toString(36)}`;

interface SeededOrder {
  marker: string;
  orderId: string;
  paymentId: string;
  reference: string;            // = providerPaymentIntentId
  subscriptionId?: string;
  agreementId?: string;
}

async function seedVippsPayment(opts: {
  reference?: string;
  amount?: number;
  withSubscription?: boolean;
  agreementId?: string;
  initialStatus?: string;
} = {}): Promise<SeededOrder> {
  const marker = nextMarker();
  const reference = opts.reference ?? `vipps_ref_${marker}`;
  const [order] = await db.insert(orders).values({
    firstName: "Test", lastName: "User",
    email: `${marker}@test.local`,
    phone: `+47${(40000000 + counter).toString().slice(0, 8)}_${marker}`.slice(0, 24),
    status: "pending",
    paymentStatus: "pending",
    deliveryMethod: "email",   // skipper auto-issueInvoice-grenen
    trackingGateStatus: "rejected", // tracking-dispatcher blir no-op (ingen ekte CAPI-kall)
  }).returning();

  let subscriptionId: string | undefined;
  if (opts.withSubscription) {
    const [sub] = await db.insert(subscriptions).values({
      status: "pending",
      engine: "internal",
    }).returning();
    subscriptionId = sub.id;
  }

  const [payment] = await db.insert(payments).values({
    orderId: order.id,
    subscriptionId: subscriptionId ?? null,
    provider: "vipps",
    status: opts.initialStatus ?? "pending",
    amount: opts.amount ?? 12500,
    currency: "NOK",
    providerPaymentIntentId: reference,
    providerSubscriptionId: opts.agreementId ?? null,
    metadata: { marker },
  }).returning();

  return {
    marker,
    orderId: order.id,
    paymentId: payment.id,
    reference,
    subscriptionId,
    agreementId: opts.agreementId,
  };
}

async function seedKlarnaPayment(opts: {
  klarnaOrderId?: string;
  amount?: number;
} = {}): Promise<SeededOrder> {
  const marker = nextMarker();
  const klarnaOrderId = opts.klarnaOrderId ?? `KLO_${marker}`;
  const [order] = await db.insert(orders).values({
    firstName: "Test", lastName: "User",
    email: `${marker}@test.local`,
    phone: `+47${(40000000 + counter).toString().slice(0, 8)}_${marker}`.slice(0, 24),
    status: "pending",
    paymentStatus: "pending",
    deliveryMethod: "email",
    trackingGateStatus: "rejected",
  }).returning();
  const [payment] = await db.insert(payments).values({
    orderId: order.id,
    provider: "klarna",
    status: "pending",
    amount: opts.amount ?? 12500,
    currency: "NOK",
    providerPaymentIntentId: klarnaOrderId,
    metadata: { marker },
  }).returning();
  return {
    marker,
    orderId: order.id,
    paymentId: payment.id,
    reference: klarnaOrderId,
  };
}

async function cleanup() {
  // Rydd alt vi har lagt inn under denne test-run-en. Kjøres etter hver
  // suite så vi ikke bygger opp test-data hvis suiten kjører flere ganger.
  await db.execute(sql`
    DELETE FROM payment_events WHERE provider_event_id LIKE ${`%${RUN_ID}%`}
       OR raw_payload::text LIKE ${`%${RUN_ID}%`}
  `);
  await db.execute(sql`DELETE FROM payments WHERE metadata::text LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM orders   WHERE email LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM subscriptions
                       WHERE engine = 'internal'
                         AND id NOT IN (SELECT subscription_id FROM payments WHERE subscription_id IS NOT NULL)`);
}

async function getPayment(id: string) {
  const rows = await db.select().from(payments).where(eq(payments.id, id)).limit(1);
  return rows[0]!;
}
async function getOrder(id: string) {
  const rows = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  return rows[0]!;
}
async function countEventsFor(reference: string): Promise<number> {
  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM payment_events WHERE reference = ${reference}
  `);
  return Number((rows.rows[0] as { c: number }).c);
}

// Stub som matcher `KlarnaAdapter`-typen vi trenger fra `handleKlarnaEvent`
// (kun `fetchOrder` brukes der). `as unknown as KlarnaAdapter` for å slippe
// å fylle resten av PaymentProvider-overflaten i hver test.
function klarnaAdapterStub(state: KlarnaFetchedOrderState | null): KlarnaAdapter {
  return {
    fetchOrder: async () => state,
  } as unknown as KlarnaAdapter;
}

// Vi kobler ned pool-en til slutt så `node --test` kan exit-e cleanly.
after(async () => {
  await cleanup();
  await pool.end().catch(() => {});
});

before(async () => {
  // Defensiv pre-cleanup hvis forrige run krasjet.
  await cleanup();
});

// ---------------------------------------------------------------------------
// Vipps ePayment v1
// ---------------------------------------------------------------------------

function epaymentV1(name: string, reference: string, overrides: Partial<VippsEvent> = {}): VippsEvent {
  return {
    name,
    reference,
    pspReference: `psp_${reference}`,
    idempotencyKey: `idem_${name}_${reference}`,
    amount: { value: 12500, currency: "NOK" },
    timestamp: "2026-04-29T08:15:00Z",
    success: true,
    ...overrides,
  };
}

test("vipps ePayment v1: AUTHORIZED setter payment.status = requires_action", async () => {
  const seed = await seedVippsPayment();
  const event = epaymentV1("AUTHORIZED", seed.reference);

  const r1 = await handleVippsEvent(event, null);
  assert.equal(r1.ok, true);
  assert.equal(r1.ok && r1.deduped, false);

  const updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "requires_action");
  assert.equal(await countEventsFor(seed.reference), 1);

  // Dedupe: samme event én gang til → kun én rad, ingen status-endring.
  const r2 = await handleVippsEvent(event, null);
  assert.equal(r2.ok, true);
  assert.equal(r2.ok && r2.deduped, true);
  assert.equal(await countEventsFor(seed.reference), 1);
});

test("vipps ePayment v1: CAPTURED setter payment.status = succeeded + order.paymentStatus = paid", async () => {
  const seed = await seedVippsPayment();
  const event = epaymentV1("CAPTURED", seed.reference);

  const r1 = await handleVippsEvent(event, null);
  assert.equal(r1.ok, true);
  assert.equal(r1.ok && r1.deduped, false);

  const updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "succeeded");
  const order = await getOrder(seed.orderId);
  assert.equal(order.paymentStatus, "paid");
  assert.equal(order.status, "paid");

  // Dedupe.
  const r2 = await handleVippsEvent(event, null);
  assert.equal(r2.ok && r2.deduped, true);
  assert.equal(await countEventsFor(seed.reference), 1);
});

test("vipps ePayment v1: REFUNDED akkumulerer og setter status = refunded ved full refund", async () => {
  const seed = await seedVippsPayment({ amount: 10000 });
  // Først capture så payment finnes i succeeded-tilstand.
  await handleVippsEvent(epaymentV1("CAPTURED", seed.reference), null);

  // Partial refund: 4000 av 10000 → partially_refunded.
  const partial = epaymentV1("REFUNDED", seed.reference, {
    idempotencyKey: `idem_refund_partial_${seed.reference}`,
    amount: { value: 4000, currency: "NOK" },
  });
  await handleVippsEvent(partial, null);
  let updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "partially_refunded");
  assert.equal(Number(updated.refundedAmount), 4000);

  // Full refund: ekstra 6000 → totalt 10000 → refunded.
  const full = epaymentV1("REFUNDED", seed.reference, {
    idempotencyKey: `idem_refund_full_${seed.reference}`,
    amount: { value: 6000, currency: "NOK" },
  });
  await handleVippsEvent(full, null);
  updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "refunded");
  assert.equal(Number(updated.refundedAmount), 10000);

  // Dedupe på siste full-refund.
  const dedupe = await handleVippsEvent(full, null);
  assert.equal(dedupe.ok && dedupe.deduped, true);
  // 1 capture + 2 refunds = 3 events
  assert.equal(await countEventsFor(seed.reference), 3);
});

test("vipps ePayment v1: ABORTED setter payment.status = cancelled", async () => {
  const seed = await seedVippsPayment();
  const event = epaymentV1("ABORTED", seed.reference);

  const r1 = await handleVippsEvent(event, null);
  assert.equal(r1.ok, true);
  assert.equal(r1.ok && r1.deduped, false);
  const updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "cancelled");

  const r2 = await handleVippsEvent(event, null);
  assert.equal(r2.ok && r2.deduped, true);
  assert.equal(await countEventsFor(seed.reference), 1);
});

// ---------------------------------------------------------------------------
// Vipps Recurring v3
// ---------------------------------------------------------------------------

function recurringChargeCaptured(chargeId: string, opts: { success?: boolean; idem?: string } = {}): VippsEvent {
  return {
    name: "RECURRING.CHARGE.CAPTURED.V1",
    type: "RECURRING.CHARGE.CAPTURED.V1",
    chargeId,
    idempotencyKey: opts.idem ?? `idem_recur_capt_${chargeId}_${opts.success === false ? "fail" : "ok"}`,
    amount: { value: 12500, currency: "NOK" },
    timestamp: "2026-04-29T08:15:00Z",
    success: opts.success ?? true,
  };
}

function recurringAgreement(name: string, agreementId: string, status: string): VippsEvent {
  return {
    name,
    type: name,
    agreementId,
    status,
    idempotencyKey: `idem_agree_${name}_${agreementId}_${status}`,
    timestamp: "2026-04-29T08:15:00Z",
  };
}

test("vipps Recurring v3: AGREEMENT.ACTIVATED speiler subscription.status = active", async () => {
  const agreementId = `agr_${nextMarker()}`;
  const seed = await seedVippsPayment({
    reference: `vipps_chr_${agreementId}`,
    withSubscription: true,
    agreementId,
  });
  const event = recurringAgreement("RECURRING.AGREEMENT.ACTIVATED.V1", agreementId, "ACTIVE");

  const r1 = await handleVippsEvent(event, null);
  assert.equal(r1.ok, true);
  assert.equal(r1.ok && r1.deduped, false);

  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.id, seed.subscriptionId!)).limit(1);
  assert.equal(sub.status, "active");

  // Dedupe.
  const r2 = await handleVippsEvent(event, null);
  assert.equal(r2.ok && r2.deduped, true);
});

test("vipps Recurring v3: CHARGE.CAPTURED success=true setter payment.status = succeeded", async () => {
  const chargeId = `chr_${nextMarker()}`;
  const seed = await seedVippsPayment({ reference: chargeId });
  const event = recurringChargeCaptured(chargeId, { success: true });

  const r1 = await handleVippsEvent(event, null);
  assert.equal(r1.ok, true);

  const updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "succeeded");

  // Dedupe.
  const r2 = await handleVippsEvent(event, null);
  assert.equal(r2.ok && r2.deduped, true);
  assert.equal(await countEventsFor(chargeId), 1);
});

test("vipps Recurring v3: CHARGE.CAPTURED success=false setter payment.status = failed (Discrepancy #2)", async () => {
  // Selv om `name` sier CAPTURED, må success:false rute til failed-grenen,
  // ellers ville en feilet recurring-belasting feilaktig blitt bokført som
  // suksess. Dette er nøyaktig regresjons-scenarioet fra Task #258.
  const chargeId = `chr_${nextMarker()}`;
  const seed = await seedVippsPayment({ reference: chargeId });
  const event = recurringChargeCaptured(chargeId, { success: false });

  const r1 = await handleVippsEvent(event, null);
  assert.equal(r1.ok, true);

  const updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "failed");
  const order = await getOrder(seed.orderId);
  assert.equal(order.paymentStatus, "psp_failed");

  // Dedupe.
  const r2 = await handleVippsEvent(event, null);
  assert.equal(r2.ok && r2.deduped, true);
  assert.equal(await countEventsFor(chargeId), 1);
});

test("vipps Recurring v3: AGREEMENT.STOPPED speiler subscription.status = cancelled", async () => {
  const agreementId = `agr_${nextMarker()}`;
  const seed = await seedVippsPayment({
    reference: `vipps_chr_${agreementId}`,
    withSubscription: true,
    agreementId,
  });
  // Sett subscription til active først så vi tester en ekte overgang.
  await db.update(subscriptions).set({ status: "active" }).where(eq(subscriptions.id, seed.subscriptionId!));

  const event = recurringAgreement("RECURRING.AGREEMENT.STOPPED.V1", agreementId, "STOPPED");

  const r1 = await handleVippsEvent(event, null);
  assert.equal(r1.ok, true);

  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.id, seed.subscriptionId!)).limit(1);
  assert.equal(sub.status, "cancelled");

  // Dedupe.
  const r2 = await handleVippsEvent(event, null);
  assert.equal(r2.ok && r2.deduped, true);
});

// ---------------------------------------------------------------------------
// Klarna push
// ---------------------------------------------------------------------------

function klarnaPush(orderId: string, eventId: string) {
  return {
    eventId,
    eventType: "klarna.order.push",
    data: { order_id: orderId },
  };
}

test("klarna: push uten order_id auditeres med original eventId og dedupes på samme id", async () => {
  // `data.order_id` mangler — handleren kan ikke fetche. Da bruker den
  // `event.eventId` som dedupe-id direkte, og logger no-op.
  const eventId = `klarna_no_order_${nextMarker()}`;
  const empty = { eventId, eventType: "klarna.order.push", data: {} };

  const r1 = await handleKlarnaEvent(empty, null, klarnaAdapterStub(null));
  assert.equal(r1.ok, true);
  assert.equal(r1.ok && r1.deduped, false);

  // Dedupe på second push.
  const r2 = await handleKlarnaEvent(empty, null, klarnaAdapterStub(null));
  assert.equal(r2.ok && r2.deduped, true);
});

test("klarna: fraud_status=PENDING auditerer event men endrer ikke payment.status", async () => {
  const seed = await seedKlarnaPayment();
  const adapter = klarnaAdapterStub({
    status: "AUTHORIZED",
    captured_amount: 0,
    refunded_amount: 0,
    fraud_status: "PENDING",
  });
  const event = klarnaPush(seed.reference, `klarna_evt_pending_${seed.marker}`);

  const r1 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r1.ok, true);
  assert.equal(r1.ok && r1.deduped, false);

  const updated = await getPayment(seed.paymentId);
  // Reconcile bailer ut på fraud=PENDING — payment forblir 'pending'.
  assert.equal(updated.status, "pending");
  assert.equal(await countEventsFor(seed.reference), 1);

  // Dedupe: samme tilstand igjen → state-derivert id treffer UNIQUE.
  const r2 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r2.ok && r2.deduped, true);
  assert.equal(await countEventsFor(seed.reference), 1);
});

test("klarna: fraud_status=ACCEPTED + status=AUTHORIZED setter payment.status = requires_action", async () => {
  const seed = await seedKlarnaPayment();
  const adapter = klarnaAdapterStub({
    status: "AUTHORIZED",
    captured_amount: 0,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  });
  const event = klarnaPush(seed.reference, `klarna_evt_accepted_${seed.marker}`);

  const r1 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r1.ok, true);

  const updated = await getPayment(seed.paymentId);
  // mapKlarnaStatus("AUTHORIZED") = "requires_action".
  assert.equal(updated.status, "requires_action");

  // Dedupe.
  const r2 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r2.ok && r2.deduped, true);
});

test("klarna: fraud_status=REJECTED setter payment.status = failed med fraud-failureCode", async () => {
  const seed = await seedKlarnaPayment();
  const adapter = klarnaAdapterStub({
    status: "AUTHORIZED",
    captured_amount: 0,
    refunded_amount: 0,
    fraud_status: "REJECTED",
  });
  const event = klarnaPush(seed.reference, `klarna_evt_rejected_${seed.marker}`);

  const r1 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r1.ok, true);

  const updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "failed");
  assert.equal(updated.failureCode, "klarna_fraud_rejected");
  const order = await getOrder(seed.orderId);
  assert.equal(order.paymentStatus, "psp_failed");

  // Dedupe.
  const r2 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r2.ok && r2.deduped, true);
});

test("klarna: capture (status=CAPTURED) setter payment.status = succeeded og order.paymentStatus = paid", async () => {
  const seed = await seedKlarnaPayment({ amount: 12500 });
  const adapter = klarnaAdapterStub({
    status: "CAPTURED",
    captured_amount: 12500,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  });
  const event = klarnaPush(seed.reference, `klarna_evt_captured_${seed.marker}`);

  const r1 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r1.ok, true);

  const updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "succeeded");
  const order = await getOrder(seed.orderId);
  assert.equal(order.paymentStatus, "paid");

  // Dedupe på samme tilstand.
  const r2 = await handleKlarnaEvent(event, null, adapter);
  assert.equal(r2.ok && r2.deduped, true);
});

test("klarna: refund (refunded_amount > 0) overstyrer status til partially_refunded / refunded", async () => {
  const seed = await seedKlarnaPayment({ amount: 12500 });
  // Capture først.
  await handleKlarnaEvent(
    klarnaPush(seed.reference, `klarna_evt_capt_${seed.marker}`),
    null,
    klarnaAdapterStub({
      status: "CAPTURED",
      captured_amount: 12500,
      refunded_amount: 0,
      fraud_status: "ACCEPTED",
    }),
  );

  // Partial refund: 5000 av 12500.
  const partialAdapter = klarnaAdapterStub({
    status: "CAPTURED",
    captured_amount: 12500,
    refunded_amount: 5000,
    fraud_status: "ACCEPTED",
  });
  await handleKlarnaEvent(
    klarnaPush(seed.reference, `klarna_evt_partial_${seed.marker}`),
    null,
    partialAdapter,
  );
  let updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "partially_refunded");
  assert.equal(Number(updated.refundedAmount), 5000);

  // Full refund: 12500 av 12500.
  const fullAdapter = klarnaAdapterStub({
    status: "CAPTURED",
    captured_amount: 12500,
    refunded_amount: 12500,
    fraud_status: "ACCEPTED",
  });
  await handleKlarnaEvent(
    klarnaPush(seed.reference, `klarna_evt_full_${seed.marker}`),
    null,
    fullAdapter,
  );
  updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "refunded");
  assert.equal(Number(updated.refundedAmount), 12500);
  const order = await getOrder(seed.orderId);
  assert.equal(order.paymentStatus, "refunded");

  // Dedupe på siste full-refund.
  const r2 = await handleKlarnaEvent(
    klarnaPush(seed.reference, `klarna_evt_full2_${seed.marker}`),
    null,
    fullAdapter,
  );
  assert.equal(r2.ok && r2.deduped, true);
  // 1 capture + 1 partial + 1 full = 3 events; dedupe-pushen blir ikke ny rad.
  assert.equal(await countEventsFor(seed.reference), 3);
});

// ---------------------------------------------------------------------------
// Kombinert: dedupe + state-overgang for Klarna (regresjons-scenario fra
// Task #248: 1 push + 1 retry + 1 ny tilstand → 2 prosessert + 1 dedupet)
// ---------------------------------------------------------------------------

test("klarna: 1 push + retry + ny tilstand → 2 prosessert + 1 dedupet (state-derivert id)", async () => {
  const seed = await seedKlarnaPayment({ amount: 12500 });

  const initial: KlarnaFetchedOrderState = {
    status: "AUTHORIZED",
    captured_amount: 0,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  };
  const captured: KlarnaFetchedOrderState = {
    status: "CAPTURED",
    captured_amount: 12500,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  };
  // Sanity-check at id-ene faktisk er ulike (state-derivert dedupe-key).
  assert.notEqual(
    buildKlarnaStateEventId(seed.reference, initial),
    buildKlarnaStateEventId(seed.reference, captured),
  );

  // Push 1 (initial).
  const r1 = await handleKlarnaEvent(
    klarnaPush(seed.reference, `klarna_evt1_${seed.marker}`),
    null,
    klarnaAdapterStub(initial),
  );
  assert.equal(r1.ok && r1.deduped, false);

  // Push 2 (retry — Klarna sin tilstand er fortsatt initial).
  const r2 = await handleKlarnaEvent(
    klarnaPush(seed.reference, `klarna_evt2_${seed.marker}`),
    null,
    klarnaAdapterStub(initial),
  );
  assert.equal(r2.ok && r2.deduped, true, "retry skulle dedupes på state-derivert id");

  // Push 3 (ekte state-overgang).
  const r3 = await handleKlarnaEvent(
    klarnaPush(seed.reference, `klarna_evt3_${seed.marker}`),
    null,
    klarnaAdapterStub(captured),
  );
  assert.equal(r3.ok && r3.deduped, false);

  const updated = await getPayment(seed.paymentId);
  assert.equal(updated.status, "succeeded");
  // 2 unike rader: initial + captured (retry ble dedupet bort).
  assert.equal(await countEventsFor(seed.reference), 2);
});

// ---------------------------------------------------------------------------
// Task #274 — verifyWebhook (signaturverifisering) for Vipps + Klarna.
//
// Speiler nøyaktig den filtreringen rute-handleren i `server/routes/payments.ts`
// gjør: hvis `verifyWebhook` kaster, returnerer ruten 400/401 og kaller ALDRI
// `handleVippsEvent` / `handleKlarnaEvent`. Konsekvensen vi tester for er at
// `payment_events` aldri får en rad for forfalskede / manglende signaturer
// — dvs. at en angriper ikke kan trigge state-overganger på vår side.
// ---------------------------------------------------------------------------

const VIPPS_WEBHOOK_SECRET = "vipps-test-webhook-secret-123";
const KLARNA_WEBHOOK_SECRET = "klarna-test-shared-bearer-456";

function buildVippsAdapter(): VippsAdapter {
  // Constructor krever full credential-overflate selv om verifyWebhook
  // bare bruker webhookSecret. Resten er dummy — ingen utgående HTTP i
  // disse testene.
  return new VippsAdapter({
    frontId: null,
    providerAccountId: "vipps_test_acct",
    mode: "test",
    clientId: "test-client-id",
    clientSecret: "test-client-secret",
    subscriptionKey: "test-subkey",
    merchantSerialNumber: "123456",
    webhookSecret: VIPPS_WEBHOOK_SECRET,
  });
}

function buildKlarnaAdapter(): KlarnaAdapter {
  return new KlarnaAdapter({
    frontId: null,
    providerAccountId: "klarna_test_acct",
    mode: "test",
    username: "test-user",
    password: "test-pass",
    webhookSecret: KLARNA_WEBHOOK_SECRET,
    region: "eu",
    enabledProducts: ["pay_now", "pay_later"],
  });
}

function vippsHmacHeader(rawBody: string, secret = VIPPS_WEBHOOK_SECRET): string {
  const sig = crypto.createHmac("sha256", secret).update(Buffer.from(rawBody, "utf8")).digest("base64");
  return `HMAC ${sig}`;
}

/**
 * Mini-versjon av `app.post("/api/webhooks/vipps/:frontId", …)`-handleren i
 * `server/routes/payments.ts` (Task #261 impl). Bruker samme rekkefølge:
 *   missing-header → 400 missing
 *   verifyWebhook throw → 400 signature_invalid (og IKKE handleVippsEvent)
 *   ellers → handleVippsEvent
 * Returnerer en flat resultat-shape vi kan asserte på.
 */
async function simulateVippsRoute(
  adapter: VippsAdapter,
  rawBody: string,
  signature: string | undefined,
): Promise<{ status: number; error?: string; result?: Awaited<ReturnType<typeof handleVippsEvent>> }> {
  if (!signature) return { status: 400, error: "missing signature header" };
  let verified;
  try {
    verified = adapter.verifyWebhook(rawBody, signature);
  } catch {
    return { status: 400, error: "signature_invalid" };
  }
  const ev = verified.data as Record<string, unknown>;
  const result = await handleVippsEvent({ ...ev, id: verified.eventId } as never, null);
  return { status: result.ok ? 200 : 500, result };
}

async function simulateKlarnaRoute(
  adapter: KlarnaAdapter,
  rawBody: string,
  signature: string | undefined,
  fetchedState: KlarnaFetchedOrderState | null,
): Promise<{ status: number; error?: string; result?: Awaited<ReturnType<typeof handleKlarnaEvent>> }> {
  if (!signature) return { status: 401, error: "missing authorization" };
  let verified;
  try {
    verified = adapter.verifyWebhook(rawBody, signature);
  } catch {
    return { status: 401, error: "signature_invalid" };
  }
  const stub = klarnaAdapterStub(fetchedState);
  const result = await handleKlarnaEvent(
    { eventId: verified.eventId, eventType: verified.eventType, data: (verified.data as Record<string, unknown>) ?? {} },
    null,
    stub,
  );
  return { status: result.ok ? 200 : 500, result };
}

// ---- Vipps HMAC -----------------------------------------------------------

test("vipps verifyWebhook: gyldig HMAC parser body og returnerer eventId", async () => {
  const adapter = buildVippsAdapter();
  const rawBody = JSON.stringify({
    name: "AUTHORIZED",
    reference: `vipps_verify_ok_${nextMarker()}`,
    pspReference: "psp-1",
    idempotencyKey: "idem-1",
    timestamp: "2026-04-29T08:15:00Z",
  });
  const verified = adapter.verifyWebhook(rawBody, vippsHmacHeader(rawBody));
  assert.equal(verified.eventId, "idem-1");
  assert.equal(verified.eventType, "AUTHORIZED");
});

test("vipps verifyWebhook: forfalsket HMAC kaster webhook_signature_invalid", async () => {
  const adapter = buildVippsAdapter();
  const rawBody = JSON.stringify({ name: "AUTHORIZED", reference: "x" });
  // Signer med feil secret → samme lengde, forskjellig innhold.
  const forged = `HMAC ${crypto.createHmac("sha256", "wrong-secret").update(rawBody).digest("base64")}`;
  assert.throws(
    () => adapter.verifyWebhook(rawBody, forged),
    (err: unknown) => err instanceof PaymentProviderError && err.code === "webhook_signature_invalid",
  );
});

test("vipps verifyWebhook: manglende/tom signatur kaster webhook_signature_invalid", async () => {
  const adapter = buildVippsAdapter();
  const rawBody = JSON.stringify({ name: "AUTHORIZED", reference: "x" });
  // Tom string speiler tilfellet hvor noen sender header-en, men uten verdi.
  assert.throws(
    () => adapter.verifyWebhook(rawBody, ""),
    (err: unknown) => err instanceof PaymentProviderError && err.code === "webhook_signature_invalid",
  );
  // Også HMAC-prefiks uten faktisk base64 (skjer ved feilkonfigurert klient).
  assert.throws(
    () => adapter.verifyWebhook(rawBody, "HMAC "),
    (err: unknown) => err instanceof PaymentProviderError && err.code === "webhook_signature_invalid",
  );
});

test("vipps webhook-rute: forfalsket signatur → ingen payment_events insert, gyldig signatur → 1 rad", async () => {
  const adapter = buildVippsAdapter();
  const seed = await seedVippsPayment();

  // Identisk body i begge kall — kun signaturen endres. Det er nettopp dette
  // som er angreps-modellen vi beskytter mot: angriper sender en "ekte"
  // body men uten gyldig HMAC.
  const rawBody = JSON.stringify({
    name: "AUTHORIZED",
    reference: seed.reference,
    pspReference: `psp_${seed.reference}`,
    idempotencyKey: `idem_${seed.reference}`,
    amount: { value: 12500, currency: "NOK" },
    timestamp: "2026-04-29T08:15:00Z",
    success: true,
  });

  // 1) Manglende header → 400, ingen handler-kall, 0 events.
  const missing = await simulateVippsRoute(adapter, rawBody, undefined);
  assert.equal(missing.status, 400);
  assert.equal(missing.error, "missing signature header");
  assert.equal(await countEventsFor(seed.reference), 0);
  assert.equal((await getPayment(seed.paymentId)).status, "pending");

  // 2) Forfalsket header → 400, ingen handler-kall, fortsatt 0 events.
  const forged = await simulateVippsRoute(
    adapter,
    rawBody,
    `HMAC ${crypto.createHmac("sha256", "wrong-secret").update(rawBody).digest("base64")}`,
  );
  assert.equal(forged.status, 400);
  assert.equal(forged.error, "signature_invalid");
  assert.equal(await countEventsFor(seed.reference), 0);
  assert.equal((await getPayment(seed.paymentId)).status, "pending");

  // 3) Gyldig header → 200, handler kjører, 1 event-rad og state-overgang.
  const ok = await simulateVippsRoute(adapter, rawBody, vippsHmacHeader(rawBody));
  assert.equal(ok.status, 200);
  assert.equal(ok.result?.ok, true);
  assert.equal(await countEventsFor(seed.reference), 1);
  assert.equal((await getPayment(seed.paymentId)).status, "requires_action");
});

// ---- Klarna shared bearer token ------------------------------------------

test("klarna verifyWebhook: gyldig bearer-token returnerer parsed event", async () => {
  const adapter = buildKlarnaAdapter();
  const rawBody = JSON.stringify({
    order_id: "KLO_verify_ok",
    event_type: "klarna.order.push",
    timestamp: "2026-04-29T08:15:00Z",
  });
  const verified = adapter.verifyWebhook(rawBody, `Bearer ${KLARNA_WEBHOOK_SECRET}`);
  assert.equal(verified.eventType, "klarna.order.push");
  assert.equal((verified.data as { order_id: string }).order_id, "KLO_verify_ok");
});

test("klarna verifyWebhook: feil bearer-token kaster webhook_signature_invalid", async () => {
  const adapter = buildKlarnaAdapter();
  // Samme lengde som riktig secret for å tvinge `timingSafeEqual`-grenen
  // istedenfor lengde-bail-out (begge baner skal forkaste).
  const wrongSameLen = "x".repeat(KLARNA_WEBHOOK_SECRET.length);
  assert.throws(
    () => adapter.verifyWebhook("{}", `Bearer ${wrongSameLen}`),
    (err: unknown) => err instanceof PaymentProviderError && err.code === "webhook_signature_invalid",
  );
  // Helt feil token (annen lengde) — lengde-bail-out grenen.
  assert.throws(
    () => adapter.verifyWebhook("{}", "Bearer not-the-right-token"),
    (err: unknown) => err instanceof PaymentProviderError && err.code === "webhook_signature_invalid",
  );
});

test("klarna verifyWebhook: manglende/tom Authorization kaster webhook_signature_invalid", async () => {
  const adapter = buildKlarnaAdapter();
  assert.throws(
    () => adapter.verifyWebhook("{}", ""),
    (err: unknown) => err instanceof PaymentProviderError && err.code === "webhook_signature_invalid",
  );
  // "Bearer " uten verdi — provided.length === 0 → forkast.
  assert.throws(
    () => adapter.verifyWebhook("{}", "Bearer "),
    (err: unknown) => err instanceof PaymentProviderError && err.code === "webhook_signature_invalid",
  );
});

test("klarna webhook-rute: forfalsket/manglende token → ingen payment_events insert, gyldig token → 1 rad", async () => {
  const adapter = buildKlarnaAdapter();
  const seed = await seedKlarnaPayment({ amount: 12500 });
  const rawBody = JSON.stringify({
    order_id: seed.reference,
    event_type: "klarna.order.push",
    timestamp: "2026-04-29T08:15:00Z",
  });
  const fetchedState: KlarnaFetchedOrderState = {
    status: "AUTHORIZED",
    captured_amount: 0,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  };

  // 1) Manglende Authorization → 401, ingen handler-kall, 0 events.
  const missing = await simulateKlarnaRoute(adapter, rawBody, undefined, fetchedState);
  assert.equal(missing.status, 401);
  assert.equal(missing.error, "missing authorization");
  assert.equal(await countEventsFor(seed.reference), 0);
  assert.equal((await getPayment(seed.paymentId)).status, "pending");

  // 2) Feil token → 401, ingen handler-kall, fortsatt 0 events.
  const wrong = await simulateKlarnaRoute(adapter, rawBody, "Bearer this-is-not-the-secret", fetchedState);
  assert.equal(wrong.status, 401);
  assert.equal(wrong.error, "signature_invalid");
  assert.equal(await countEventsFor(seed.reference), 0);
  assert.equal((await getPayment(seed.paymentId)).status, "pending");

  // 3) Gyldig token → 200, handler kjører, 1 event-rad og state-overgang.
  const ok = await simulateKlarnaRoute(adapter, rawBody, `Bearer ${KLARNA_WEBHOOK_SECRET}`, fetchedState);
  assert.equal(ok.status, 200);
  assert.equal(ok.result?.ok, true);
  assert.equal(await countEventsFor(seed.reference), 1);
  // mapKlarnaStatus("AUTHORIZED") = "requires_action".
  assert.equal((await getPayment(seed.paymentId)).status, "requires_action");
});
