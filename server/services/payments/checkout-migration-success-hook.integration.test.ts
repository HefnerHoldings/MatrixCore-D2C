// Task #754 — Integrasjonstester som låser inn at vellykkede checkout-
// transaksjoner faktisk stempler `fronts.checkout_last_success_at` /
// `checkout_last_success_provider` slik admin-helsesjekken
// (`/api/admin/checkout-migration/health`) krever.
//
// Helperen `recordCheckoutSuccess(frontId, provider)` ble lagt til i Task
// #753, men de produksjons-callerne som faktisk fyrer den (Vipps captured-
// webhook + Kustom payment.succeeded-webhook) er kritiske å regresjons-
// sikre: glemmes ett av disse kallene i en framtidig refactor, faller
// helsesjekken stille tilbake til den 24-timers ordre-aggregeringen og
// per-provider-stemplet blir aldri oppdatert.
//
// Disse testene seeder en faktisk `fronts`-rad, fyrer hele handler-flyten
// og asserterer at de to kolonnene er oppdatert med riktig provider-kode.
//
// DB-availability-mønsteret er identisk med
// `webhook-handlers.integration.test.ts` (Task #273) — hopper over når
// `DATABASE_URL` mangler så `scripts/run-tests.sh` holder seg grønn i
// lette CI-pipelines uten Postgres.

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { eq, sql } from "drizzle-orm";

import { db, pool } from "../../db";
import { fronts } from "@shared/schema/fronts";
import { payments } from "@shared/schema/payments";
import { orders } from "@shared/schema/orders";

import { handleVippsEvent, type VippsEvent } from "./vipps-webhook-handler";
import { handleKustomEvent } from "../../routes/payments";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over checkout-migration success-hook-testene (krever Postgres).";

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

// Unik kjøre-tag så parallelle/etterfølgende test-kjøringer aldri kolliderer
// på UNIQUE-constraints (`fronts.slug`, `payment_events.providerEventId`,
// `payments_provider_intent_uq`).
const RUN_ID = `t754_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextMarker = () => `${RUN_ID}_${(++counter).toString(36)}`;

interface SeededFront {
  frontId: string;
  orderId: string;
  paymentId: string;
  reference: string;
  marker: string;
}

async function seedFront(): Promise<{ frontId: string; marker: string }> {
  const marker = nextMarker();
  const [front] = await db
    .insert(fronts)
    .values({
      slug: `t754-${marker}`,
      name: `Task 754 test front ${marker}`,
      isActive: true,
    })
    .returning({ id: fronts.id });
  return { frontId: front.id, marker };
}

async function seedVippsPaymentForFront(frontId: string, marker: string): Promise<SeededFront> {
  const reference = `vipps_t754_${marker}`;
  const [order] = await db
    .insert(orders)
    .values({
      frontId,
      firstName: "Test",
      lastName: "User",
      email: `${marker}@test.local`,
      phone: `+47${(40000000 + counter).toString().slice(0, 8)}`,
      status: "pending",
      paymentStatus: "pending",
      deliveryMethod: "email",
      // tracking-dispatcher må være no-op (rejected → guarded) så testen
      // ikke prøver å POSTe til Meta CAPI under kjøring.
      trackingGateStatus: "rejected",
    })
    .returning();
  const [payment] = await db
    .insert(payments)
    .values({
      orderId: order.id,
      frontId,
      provider: "vipps",
      status: "pending",
      amount: 12500,
      currency: "NOK",
      providerPaymentIntentId: reference,
      providerCheckoutSessionId: reference,
      metadata: { marker },
    })
    .returning();
  return { frontId, orderId: order.id, paymentId: payment.id, reference, marker };
}

async function seedKustomPaymentForFront(frontId: string, marker: string): Promise<SeededFront> {
  const sessionRef = `kustom_t754_${marker}`;
  const [order] = await db
    .insert(orders)
    .values({
      frontId,
      firstName: "Test",
      lastName: "User",
      email: `${marker}@test.local`,
      phone: `+47${(40000000 + counter).toString().slice(0, 8)}`,
      status: "pending",
      paymentStatus: "pending",
      deliveryMethod: "email",
      trackingGateStatus: "rejected",
    })
    .returning();
  const [payment] = await db
    .insert(payments)
    .values({
      orderId: order.id,
      frontId,
      provider: "kustom",
      status: "pending",
      amount: 12500,
      currency: "NOK",
      providerCheckoutSessionId: sessionRef,
      providerPaymentIntentId: sessionRef,
      metadata: { marker },
    })
    .returning();
  return { frontId, orderId: order.id, paymentId: payment.id, reference: sessionRef, marker };
}

async function getFrontStamp(frontId: string): Promise<{
  at: Date | null;
  provider: string | null;
}> {
  const [row] = await db
    .select({
      at: fronts.checkoutLastSuccessAt,
      provider: fronts.checkoutLastSuccessProvider,
    })
    .from(fronts)
    .where(eq(fronts.id, frontId))
    .limit(1);
  return { at: row?.at ?? null, provider: row?.provider ?? null };
}

async function cleanup(): Promise<void> {
  // Rydd opp i alt vi har lagt inn under denne kjøringen.
  await db.execute(sql`DELETE FROM payment_events WHERE provider_event_id LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM payments WHERE metadata::text LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM orders WHERE email LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM fronts WHERE slug LIKE ${`%${RUN_ID}%`}`);
}

before(async () => {
  await cleanup();
});

after(async () => {
  await cleanup();
  await pool.end().catch(() => {});
});

// ---------------------------------------------------------------------------
// Vipps Checkout (ePayment v1 + WEB_REDIRECT checkout-session) → captured
// ---------------------------------------------------------------------------

test("vipps captured webhook stempler fronts.checkout_last_success_at + provider=vipps_checkout", async () => {
  const { frontId, marker } = await seedFront();
  const seed = await seedVippsPaymentForFront(frontId, marker);

  // Pre-condition: fronten har INGEN suksess-stempel ennå.
  const before = await getFrontStamp(frontId);
  assert.equal(before.at, null);
  assert.equal(before.provider, null);

  const event: VippsEvent = {
    name: "CAPTURED",
    reference: seed.reference,
    pspReference: `psp_${seed.reference}`,
    idempotencyKey: `idem_capt_${seed.reference}`,
    amount: { value: 12500, currency: "NOK" },
    timestamp: "2026-04-29T08:15:00Z",
    success: true,
  };
  const t0 = Date.now();
  const r1 = await handleVippsEvent(event, frontId);
  assert.equal(r1.ok, true);

  const stamp = await getFrontStamp(frontId);
  assert.notEqual(stamp.at, null, "checkout_last_success_at skal være satt etter vellykket capture");
  assert.equal(stamp.provider, "vipps_checkout");
  // Stemplet skal være "fra denne kjøringen" — ikke en gammel cache.
  assert.ok(
    stamp.at!.getTime() >= t0 - 5000 && stamp.at!.getTime() <= Date.now() + 5000,
    `checkout_last_success_at (${stamp.at?.toISOString()}) skal ligge nær wall-clock`,
  );
});

test("vipps recurring captured webhook stempler IKKE fronten (kun checkout-laget)", async () => {
  // Vipps Recurring (subscriptions) er en separat produkt-flyt. Det
  // dashbordet sporer er Vipps Checkout-helsen; recurring-charges skal
  // derfor ikke flippe stemplet — ellers ser fronten "frisk" ut selv om
  // selve checkout-flyten har vært nede i dagevis.
  const { frontId, marker } = await seedFront();
  const seed = await seedVippsPaymentForFront(frontId, marker);
  // Markér payment som recurring ved å sette providerSubscriptionId.
  await db
    .update(payments)
    .set({ providerSubscriptionId: `agr_${marker}` })
    .where(eq(payments.id, seed.paymentId));

  const event: VippsEvent = {
    name: "RECURRING.CHARGE.CAPTURED.V1",
    type: "RECURRING.CHARGE.CAPTURED.V1",
    chargeId: seed.reference,
    idempotencyKey: `idem_rec_${seed.reference}`,
    amount: { value: 12500, currency: "NOK" },
    timestamp: "2026-04-29T08:15:00Z",
    success: true,
  };
  const r1 = await handleVippsEvent(event, frontId);
  assert.equal(r1.ok, true);

  const stamp = await getFrontStamp(frontId);
  assert.equal(stamp.at, null, "recurring-charges skal ikke flippe checkout-suksess-stemplet");
  assert.equal(stamp.provider, null);
});

// ---------------------------------------------------------------------------
// Kustom Checkout → payment.succeeded / session.completed / payment.captured
// ---------------------------------------------------------------------------

test("kustom payment.succeeded webhook stempler fronts.checkout_last_success_at + provider=kustom", async () => {
  const { frontId, marker } = await seedFront();
  const seed = await seedKustomPaymentForFront(frontId, marker);

  const before = await getFrontStamp(frontId);
  assert.equal(before.at, null);
  assert.equal(before.provider, null);

  const t0 = Date.now();
  const result = await handleKustomEvent(
    "payment.succeeded",
    seed.reference,
    seed.reference,
    12500,
    frontId,
  );
  assert.equal(result.handled, true);

  const stamp = await getFrontStamp(frontId);
  assert.notEqual(stamp.at, null, "checkout_last_success_at skal være satt etter kustom-suksess");
  assert.equal(stamp.provider, "kustom");
  assert.ok(
    stamp.at!.getTime() >= t0 - 5000 && stamp.at!.getTime() <= Date.now() + 5000,
    `checkout_last_success_at (${stamp.at?.toISOString()}) skal ligge nær wall-clock`,
  );
});

test("kustom session.completed webhook stempler fronts (alias for payment.succeeded)", async () => {
  // `session.completed` og `payment.captured` er begge gyldige suksess-
  // signaler fra Kustom — vi skal stemple uansett hvilken av dem som kommer.
  const { frontId, marker } = await seedFront();
  const seed = await seedKustomPaymentForFront(frontId, marker);

  const result = await handleKustomEvent(
    "session.completed",
    seed.reference,
    null,
    null,
    frontId,
  );
  assert.equal(result.handled, true);

  const stamp = await getFrontStamp(frontId);
  assert.equal(stamp.provider, "kustom");
  assert.notEqual(stamp.at, null);
});

test("kustom payment.failed webhook stempler IKKE fronten", async () => {
  // Negativ kontroll — kun success-eventer skal flippe stemplet, ellers
  // ville feilede betalinger maskere ekte nedetid.
  const { frontId, marker } = await seedFront();
  const seed = await seedKustomPaymentForFront(frontId, marker);

  const result = await handleKustomEvent(
    "payment.failed",
    seed.reference,
    null,
    null,
    frontId,
  );
  assert.equal(result.handled, true);

  const stamp = await getFrontStamp(frontId);
  assert.equal(stamp.at, null, "feilede betalinger skal ikke flippe stemplet");
  assert.equal(stamp.provider, null);
});

test("kustom suksess uten frontId no-op-er stille (recordCheckoutSuccess(null) er trygt)", async () => {
  // System-default-fronten (frontId=null) skal ikke krasje — helperen
  // returnerer bare uten å gjøre noe. Dette er viktig for systemer uten
  // multi-front oppsett.
  const { frontId, marker } = await seedFront();
  const seed = await seedKustomPaymentForFront(frontId, marker);
  // Klipp frontId fra raden så row.frontId blir null.
  await db.update(payments).set({ frontId: null }).where(eq(payments.id, seed.paymentId));

  const result = await handleKustomEvent(
    "payment.succeeded",
    seed.reference,
    seed.reference,
    12500,
    null,
  );
  assert.equal(result.handled, true);

  // Den seedet fronten skal være uberørt.
  const stamp = await getFrontStamp(frontId);
  assert.equal(stamp.at, null);
  assert.equal(stamp.provider, null);
});
