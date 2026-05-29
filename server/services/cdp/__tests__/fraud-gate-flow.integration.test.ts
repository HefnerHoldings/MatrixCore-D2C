// Task #3044 — Integrasjonstester for fraud-gate-flowen ende-til-ende.
//
// Tester DB-drevet holdback-flyt mot ekte Postgres-instans:
//
//   1. purchase med fraud-score >= reviewBandMin → cdp_pending_conversions
//      med status='pending' (held_back-gren).
//   2. releasePendingConversion → status='released'; idempotens ved dobbel-kall.
//   3. excludeConversionForOrder på released rad → status='excluded' +
//      purchase_excluded i cdp_customer_event_outbox med ':excluded'-suffiks.
//   4. excludeConversionForOrder på pending rad → status='rejected' (ingen
//      exclude-signal, kjøpet ble aldri rapportert til ad-plattformene).
//   5. Faktura-policy: paymentMethod='invoice' → status='invoice_pending' +
//      lead-event i outbox med 'lead:${orderId}'-eventId.
//   6. releaseInvoicePendingForOrder slipper invoice_pending-rader.
//
// Følger mønsteret fra webhook-handlers.integration.test.ts:
//   - node:test API (IKKE vitest-imports)
//   - DB-availability guard (skip hvis DATABASE_URL mangler)
//   - cleanup via RUN_ID-marker på metadata/email

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db, pool } from "../../../db";
import { orders } from "@shared/schema/orders";

import {
  shouldHoldBackConversion,
  holdBackConversion,
  releasePendingConversion,
  rejectPendingConversion,
  excludeConversionForOrder,
  releaseInvoicePendingForOrder,
  publishInvoiceLeadFallback,
} from "../conversion-holdback";
import type { CustomerEvent } from "@shared/contracts/cdp-activation";

// ---------------------------------------------------------------------------
// DB-availability guard
// ---------------------------------------------------------------------------
const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over fraud-gate integrasjonstester (krever Postgres).";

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
// Test-harness
// ---------------------------------------------------------------------------
const RUN_ID = `t3044_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextMarker = () => `${RUN_ID}_${(++counter).toString(36)}`;

interface SeededOrder {
  orderId: string;
  marker: string;
}

async function seedOrder(opts: {
  compositeFraudScore?: number | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
} = {}): Promise<SeededOrder> {
  const marker = nextMarker();
  const [order] = await db.insert(orders).values({
    firstName: "Test",
    lastName: "FraudGate",
    email: `${marker}@test.local`,
    phone: `+4740${counter.toString().padStart(6, "0")}`,
    status: "pending",
    paymentStatus: opts.paymentStatus ?? "pending",
    deliveryMethod: "email",
    trackingGateStatus: "rejected",
    compositeFraudScore: opts.compositeFraudScore ?? null,
    paymentMethod: opts.paymentMethod ?? null,
  }).returning();
  return { orderId: order.id, marker };
}

function makePurchaseEvent(orderId: string, marker: string): CustomerEvent {
  return {
    tenantId: null,
    frontId: null,
    customerId: null,
    profileId: null,
    anonymousId: null,
    identityKey: null,
    eventName: "purchase",
    eventId: `purchase:${orderId}:${marker}`,
    payload: { orderId, email: `${marker}@test.local` },
    consent: { marketing: true, tracking: true, personalization: false },
    occurredAt: new Date().toISOString(),
  } as unknown as CustomerEvent;
}

async function getPendingRow(eventId: string): Promise<{
  id: string; status: string; reason: string; decided_by: string | null;
} | null> {
  const rows = (await db.execute<{
    id: string; status: string; reason: string; decided_by: string | null;
  }>(sql`
    SELECT id, status, reason, decided_by
      FROM cdp_pending_conversions
     WHERE event_id = ${eventId} LIMIT 1
  `)).rows ?? [];
  return rows[0] ?? null;
}

async function getOutboxRow(eventId: string): Promise<{
  event_id: string; event_name: string;
} | null> {
  const rows = (await db.execute<{ event_id: string; event_name: string }>(sql`
    SELECT event_id, event_name
      FROM cdp_customer_event_outbox
     WHERE event_id = ${eventId} LIMIT 1
  `)).rows ?? [];
  return rows[0] ?? null;
}

async function cleanup() {
  await db.execute(sql`
    DELETE FROM cdp_pending_conversions
     WHERE event_id LIKE ${`%${RUN_ID}%`}
        OR order_id IN (
          SELECT id FROM orders WHERE email LIKE ${`%${RUN_ID}%`}
        )
  `);
  await db.execute(sql`
    DELETE FROM cdp_customer_event_outbox
     WHERE event_id LIKE ${`%${RUN_ID}%`}
  `);
  await db.execute(sql`DELETE FROM orders WHERE email LIKE ${`%${RUN_ID}%`}`);
}

before(async () => { await cleanup(); });
after(async () => {
  await cleanup();
  await pool.end().catch(() => {});
});

// ---------------------------------------------------------------------------
// 1. Fraud-score holdback — shouldHoldBackConversion + holdBackConversion
// ---------------------------------------------------------------------------

test("fraud-score: purchase med høy fraud-score beslutter holdback", async () => {
  const { orderId, marker } = await seedOrder({ compositeFraudScore: 75 });
  const event = makePurchaseEvent(orderId, marker);

  const decision = await shouldHoldBackConversion(event);

  assert.ok(decision !== null, "decision skal ikke være null for høy fraud-score");
  assert.equal(decision!.reason, "fraud_score");
  assert.equal(decision!.holdAs, "pending");
  assert.equal(decision!.fraudScore, 75);
});

test("fraud-score: purchase med lav fraud-score slipper gjennom (ingen holdback)", async () => {
  const { orderId, marker } = await seedOrder({ compositeFraudScore: 10 });
  const event = makePurchaseEvent(orderId, marker);

  const decision = await shouldHoldBackConversion(event);
  assert.equal(decision, null, "lav fraud-score skal ikke trigge holdback");
});

test("fraud-score: ikke-purchase-events holdes aldri tilbake", async () => {
  const { orderId, marker } = await seedOrder({ compositeFraudScore: 99 });
  const event = {
    ...makePurchaseEvent(orderId, marker),
    eventName: "page_view",
    eventId: `page_view:${orderId}:${marker}`,
  } as unknown as CustomerEvent;

  const decision = await shouldHoldBackConversion(event);
  assert.equal(decision, null, "page_view skal aldri holdes tilbake");
});

test("holdBackConversion: innsatt med status=pending og idempotens", async () => {
  const { orderId, marker } = await seedOrder({ compositeFraudScore: 80 });
  const event = makePurchaseEvent(orderId, marker);
  const decision = (await shouldHoldBackConversion(event))!;
  assert.ok(decision);

  const r1 = await holdBackConversion(event, decision);
  assert.equal(r1.created, true);
  assert.ok(r1.pendingId, "skal returnere pendingId");

  const row = await getPendingRow(event.eventId);
  assert.ok(row, "raden skal eksistere i cdp_pending_conversions");
  assert.equal(row!.status, "pending");
  assert.equal(row!.reason, "fraud_score");

  // Idempotens: samme event → ON CONFLICT DO NOTHING → created=false
  const r2 = await holdBackConversion(event, decision);
  assert.equal(r2.created, false);
  assert.equal(r2.pendingId, null);
});

// ---------------------------------------------------------------------------
// 2. held_back → released
// ---------------------------------------------------------------------------

test("releasePendingConversion: setter status=released og fyller decided_by", async () => {
  const { orderId, marker } = await seedOrder({ compositeFraudScore: 70 });
  const event = makePurchaseEvent(orderId, marker);
  const decision = (await shouldHoldBackConversion(event))!;
  const { pendingId } = await holdBackConversion(event, decision);
  assert.ok(pendingId);

  const res = await releasePendingConversion(pendingId!, "test_admin", "integrasjonstest");
  assert.equal(res.ok, true);
  assert.equal(res.status, "released");

  const row = await getPendingRow(event.eventId);
  assert.equal(row!.status, "released");
  assert.equal(row!.decided_by, "test_admin");
});

test("releasePendingConversion: kan ikke release en allerede released rad", async () => {
  const { orderId, marker } = await seedOrder({ compositeFraudScore: 70 });
  const event = makePurchaseEvent(orderId, marker);
  const decision = (await shouldHoldBackConversion(event))!;
  const { pendingId } = await holdBackConversion(event, decision);

  await releasePendingConversion(pendingId!, "test_admin");
  const res2 = await releasePendingConversion(pendingId!, "test_admin");
  assert.equal(res2.ok, false);
  assert.equal(res2.error, "cannot_release_released");
});

test("rejectPendingConversion: setter status=rejected", async () => {
  const { orderId, marker } = await seedOrder({ compositeFraudScore: 65 });
  const event = makePurchaseEvent(orderId, marker);
  const decision = (await shouldHoldBackConversion(event))!;
  const { pendingId } = await holdBackConversion(event, decision);
  assert.ok(pendingId);

  const res = await rejectPendingConversion(pendingId!, "fraud_reviewer", "klart svindel");
  assert.equal(res.ok, true);
  assert.equal(res.status, "rejected");

  const row = await getPendingRow(event.eventId);
  assert.equal(row!.status, "rejected");
});

// ---------------------------------------------------------------------------
// 3. held_back → excluded (released → excluded med :excluded-suffiks)
// ---------------------------------------------------------------------------

test("excludeConversionForOrder: released rad → excluded + purchase_excluded i outbox med :excluded-suffiks", async () => {
  const { orderId, marker } = await seedOrder({ compositeFraudScore: 72 });
  const event = makePurchaseEvent(orderId, marker);
  const decision = (await shouldHoldBackConversion(event))!;
  const { pendingId } = await holdBackConversion(event, decision);

  await releasePendingConversion(pendingId!, "test_admin");

  const result = await excludeConversionForOrder(orderId, "chargeback", "webhook:stripe:dispute:disp_test");
  assert.equal(result.excluded, 1);
  assert.equal(result.rejected, 0);

  const row = await getPendingRow(event.eventId);
  assert.equal(row!.status, "excluded");

  // purchase_excluded skal være i outbox med `:excluded`-suffiks i eventId
  const excludedEventId = `${event.eventId}:excluded`;
  const outboxRow = await getOutboxRow(excludedEventId);
  assert.ok(outboxRow, `purchase_excluded-event mangler i outbox (eventId: ${excludedEventId})`);
  assert.equal(outboxRow!.event_name, "purchase_excluded");
});

// ---------------------------------------------------------------------------
// 4. excludeConversionForOrder på pending rad → rejected (ingen exclude-signal)
// ---------------------------------------------------------------------------

test("excludeConversionForOrder: pending rad (aldri released) → rejected, ingen purchase_excluded i outbox", async () => {
  const { orderId, marker } = await seedOrder({ compositeFraudScore: 68 });
  const event = makePurchaseEvent(orderId, marker);
  const decision = (await shouldHoldBackConversion(event))!;
  await holdBackConversion(event, decision);

  // Uten release — kjøpet ble aldri rapportert til ads
  const result = await excludeConversionForOrder(orderId, "chargeback", "webhook:vipps:refund:ref_test");
  assert.equal(result.excluded, 0);
  assert.equal(result.rejected, 1);

  const row = await getPendingRow(event.eventId);
  assert.equal(row!.status, "rejected");

  // Ingen purchase_excluded i outbox — signalet trengs ikke når kjøpet aldri ble sendt
  const outboxRow = await getOutboxRow(`${event.eventId}:excluded`);
  assert.equal(outboxRow, null, "purchase_excluded skal IKKE publiseres for rad som aldri ble released");
});

// ---------------------------------------------------------------------------
// 5. Faktura-policy: invoice_pending + lead-fallback i outbox
// ---------------------------------------------------------------------------

test("invoice-policy: shouldHoldBackConversion beslutter invoice_pending for ubetalte faktura-ordrer", async () => {
  const { orderId, marker } = await seedOrder({
    paymentMethod: "invoice",
    paymentStatus: "pending",
  });
  const event = makePurchaseEvent(orderId, marker);

  const decision = await shouldHoldBackConversion(event);
  assert.ok(decision !== null, "invoice-ordrer skal trigge holdback");
  assert.equal(decision!.reason, "invoice_pending");
  assert.equal(decision!.holdAs, "invoice_pending");
});

test("invoice-policy: holdBackConversion lagrer status=invoice_pending", async () => {
  const { orderId, marker } = await seedOrder({
    paymentMethod: "invoice",
    paymentStatus: "pending",
  });
  const event = makePurchaseEvent(orderId, marker);
  const decision = (await shouldHoldBackConversion(event))!;

  const { created, pendingId } = await holdBackConversion(event, decision);
  assert.equal(created, true);
  assert.ok(pendingId);

  const row = await getPendingRow(event.eventId);
  assert.equal(row!.status, "invoice_pending");
  assert.equal(row!.reason, "invoice_pending");
});

test("invoice-policy: publishInvoiceLeadFallback skriver lead-event til outbox med 'lead:orderId'-eventId", async () => {
  const { orderId, marker } = await seedOrder({
    paymentMethod: "invoice",
    paymentStatus: "pending",
  });
  const event = makePurchaseEvent(orderId, marker);

  await publishInvoiceLeadFallback(event, orderId);

  const leadEventId = `lead:${orderId}`;
  const outboxRow = await getOutboxRow(leadEventId);
  assert.ok(outboxRow, `lead-event mangler i outbox (eventId: ${leadEventId})`);
  assert.equal(outboxRow!.event_name, "lead");
});

test("invoice-policy: betalt faktura-ordre (paymentStatus=paid) slipper gjennom uten holdback", async () => {
  const { orderId, marker } = await seedOrder({
    paymentMethod: "invoice",
    paymentStatus: "paid",
  });
  const event = makePurchaseEvent(orderId, marker);

  const decision = await shouldHoldBackConversion(event);
  assert.equal(decision, null, "betalt faktura-ordre skal slippe gjennom uten holdback");
});

// ---------------------------------------------------------------------------
// 6. releaseInvoicePendingForOrder — automatisk slipp ved markInvoicePaid
// ---------------------------------------------------------------------------

test("releaseInvoicePendingForOrder: slipper alle invoice_pending-rader for ordre", async () => {
  const { orderId, marker } = await seedOrder({
    paymentMethod: "invoice",
    paymentStatus: "pending",
  });
  const event = makePurchaseEvent(orderId, marker);
  const decision = (await shouldHoldBackConversion(event))!;
  const { pendingId } = await holdBackConversion(event, decision);
  assert.ok(pendingId);

  // Sjekk at raden er invoice_pending
  const before = await getPendingRow(event.eventId);
  assert.equal(before!.status, "invoice_pending");

  const released = await releaseInvoicePendingForOrder(orderId);
  assert.equal(released, 1, "skal slippe nøyaktig 1 rad");

  const after = await getPendingRow(event.eventId);
  assert.equal(after!.status, "released");
  assert.equal(after!.decided_by, "system:invoice_paid");
});

test("releaseInvoicePendingForOrder: returnerer 0 hvis ingen invoice_pending-rader", async () => {
  const { orderId } = await seedOrder({ paymentMethod: "invoice", paymentStatus: "paid" });
  const released = await releaseInvoicePendingForOrder(orderId);
  assert.equal(released, 0);
});

// ---------------------------------------------------------------------------
// 7. excludeConversionForOrder — ingen pending-rad (purchase slapp gjennom direkte)
// ---------------------------------------------------------------------------

test("excludeConversionForOrder: syntetisk rad når ingen pending finnes (lav-risiko-kjøp med chargeback)", async () => {
  // Ordre uten noen rad i cdp_pending_conversions (lav fraud-score, slapp direkte gjennom)
  const { orderId } = await seedOrder({ compositeFraudScore: 5 });

  const result = await excludeConversionForOrder(orderId, "chargeback", "webhook:stripe:dispute:synth_test");
  // Funksjonen syntetiserer en rad og publisher purchase_excluded
  assert.equal(result.excluded, 1);
  assert.equal(result.rejected, 0);

  // Rad skal nå eksistere i cdp_pending_conversions med status=excluded
  const rows = (await db.execute<{ status: string }>(sql`
    SELECT status FROM cdp_pending_conversions WHERE order_id = ${orderId} LIMIT 1
  `)).rows ?? [];
  assert.equal(rows[0]?.status, "excluded");

  // purchase_excluded i outbox (eventId = purchase:${orderId}:excluded)
  const outboxRow = await getOutboxRow(`purchase:${orderId}:excluded`);
  assert.ok(outboxRow, "purchase_excluded skal publiseres selv for direkte-sluppet kjøp");
  assert.equal(outboxRow!.event_name, "purchase_excluded");
});
