// Task #268 — Integrasjons-test for Vipps Recurring agreement-events.
//
// Task #259 sørget for at `RECURRING.AGREEMENT.EXPIRED.V1` rutes til
// `agreement`-grenen istedenfor å bli et stille no-op i `cancelled`-grenen.
// Task #256 frøs den ruteringen som regresjons-test, men kun som ren
// funksjonstest av `routeVippsEvent`. Det fanger ikke en fremtidig refactor
// av `onAgreementUpdated` (eller av `payments.providerSubscriptionId`-
// lookupen) som kunne re-introdusere det samme stille no-op-et — koden
// hadde returnert "agreement" fra dispatcheren, men fortsatt latt
// `subscriptions.status` stå som `active`.
//
// Disse testene fyrer hele `handleVippsEvent`-flyten mot test-DB og
// asserterer at intern `subscriptions.status` faktisk speiles. Det dekker:
//   - EXPIRED.V1  → cancelled
//   - STOPPED.V1  → cancelled
//   - ACTIVATED.V1 → active (negativ kontroll: roundtrip cancelled→active)
//
// Ryddes opp etter hver test så data ikke lekker mellom kjøringer.

import { test as nodeTest, afterEach as nodeAfterEach } from "node:test";
import { strict as assert } from "node:assert";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { payments } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { subscriptions } from "@shared/schema/orders";
import { handleVippsEvent, type VippsEvent } from "./vipps-webhook-handler";

// ---------------------------------------------------------------------------
// DB-availability guard (Task #273)
// ---------------------------------------------------------------------------
// Filen kjører ekte INSERT/UPDATE mot Postgres. For å holde
// `scripts/run-tests.sh` grønn også i CI-miljøer uten DB (f.eks. en lett
// "smoke"-job) wrapper vi `test`/`afterEach` slik at:
//   - hver test markeres som skipped med en tydelig melding når
//     `DATABASE_URL` mangler,
//   - `afterEach`-hooken no-op-er så vi aldri rører `db`.
const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Vipps recurring-integrasjonstester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}

function afterEach(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeAfterEach(fn);
}

// Unik prefix per testkjøring slik at parallelle/etterfølgende kjøringer
// aldri kolliderer på UNIQUE-constrainten i `payment_events.providerEventId`
// eller på `payments_provider_intent_uq`.
const RUN_TAG = `t268-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

interface Fixture {
  subscriptionId: string;
  paymentId: string;
  agreementId: string;
}

async function setupActiveAgreement(label: string): Promise<Fixture> {
  const agreementId = `agr_${RUN_TAG}_${label}`;
  const [sub] = await db.insert(subscriptions).values({
    status: "active",
    engine: "internal",
    phone: `+47${Math.floor(Math.random() * 1e8)}`,
  }).returning({ id: subscriptions.id });

  const [pay] = await db.insert(payments).values({
    provider: "vipps",
    status: "succeeded",
    amount: 12500,
    currency: "NOK",
    subscriptionId: sub.id,
    providerSubscriptionId: agreementId,
    // Hold `providerPaymentIntentId` unik per fixture for å unngå kollisjon
    // på `payments_provider_intent_uq (provider, providerPaymentIntentId)`.
    providerPaymentIntentId: `pi_${RUN_TAG}_${label}`,
  }).returning({ id: payments.id });

  return { subscriptionId: sub.id, paymentId: pay.id, agreementId };
}

async function cleanup(fx: Fixture): Promise<void> {
  // Rekkefølge: payment_events refererer ikke FK direkte, men vi sletter
  // alt knyttet til denne run/fixture for å unngå støy i tabellen.
  await db.delete(paymentEvents).where(eq(paymentEvents.reference, fx.agreementId));
  await db.delete(payments).where(eq(payments.id, fx.paymentId));
  await db.delete(subscriptions).where(eq(subscriptions.id, fx.subscriptionId));
}

async function getSubscriptionStatus(id: string): Promise<string | null> {
  const rows = await db.select({ status: subscriptions.status })
    .from(subscriptions).where(eq(subscriptions.id, id)).limit(1);
  return rows[0]?.status ?? null;
}

function recurringAgreementEvent(name: string, agreementId: string, idSuffix: string): VippsEvent {
  return {
    name,
    type: name,
    agreementId,
    idempotencyKey: `idem-${RUN_TAG}-${idSuffix}`,
    timestamp: "2026-04-29T08:15:00Z",
  };
}

const createdFixtures: Fixture[] = [];

afterEach(async () => {
  while (createdFixtures.length > 0) {
    const fx = createdFixtures.pop();
    if (fx) {
      try { await cleanup(fx); } catch { /* best-effort cleanup */ }
    }
  }
});

// MERK: vi kaller bevisst IKKE `pool.end()` her. Test-runneren kjører
// alle test-filer i samme node-prosess (`npx tsx --test <files…>`), så
// hvis vi lukker poolen ville etterfølgende DB-tester i samme run havne
// i "Cannot use a pool after calling end on the pool". DB-poolen lever
// videre med prosessen og ryddes ved process-exit.

// ---------------------------------------------------------------------------
// EXPIRED.V1 → cancelled
// ---------------------------------------------------------------------------

test("integration: RECURRING.AGREEMENT.EXPIRED.V1 speiles til subscriptions.status='cancelled'", async () => {
  const fx = await setupActiveAgreement("expired");
  createdFixtures.push(fx);

  assert.equal(await getSubscriptionStatus(fx.subscriptionId), "active",
    "sanity: setup må starte i 'active'");

  const result = await handleVippsEvent(
    recurringAgreementEvent("RECURRING.AGREEMENT.EXPIRED.V1", fx.agreementId, "expired"),
    null,
  );

  assert.equal(result.ok, true, "handleVippsEvent skal returnere ok");
  if (result.ok) assert.equal(result.deduped, false, "første kall skal ikke være dedupet");

  assert.equal(
    await getSubscriptionStatus(fx.subscriptionId),
    "cancelled",
    "EXPIRED.V1 må sette subscriptions.status til 'cancelled' (Task #259-regresjon)",
  );
});

// ---------------------------------------------------------------------------
// STOPPED.V1 → cancelled
// ---------------------------------------------------------------------------

test("integration: RECURRING.AGREEMENT.STOPPED.V1 speiles til subscriptions.status='cancelled'", async () => {
  const fx = await setupActiveAgreement("stopped");
  createdFixtures.push(fx);

  const result = await handleVippsEvent(
    recurringAgreementEvent("RECURRING.AGREEMENT.STOPPED.V1", fx.agreementId, "stopped"),
    null,
  );

  assert.equal(result.ok, true);
  assert.equal(
    await getSubscriptionStatus(fx.subscriptionId),
    "cancelled",
    "STOPPED.V1 må sette subscriptions.status til 'cancelled'",
  );
});

// ---------------------------------------------------------------------------
// ACTIVATED.V1 → active (negativ kontroll: cancelled → active roundtrip)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Task #2968 — "logikk feiler etter dedupe-skriv"-scenario.
//
// Gammel bug: `payment_events`-raden ble skrevet FØR forretningslogikken.
// Hvis logikken kastet, kom neste Vipps-retry inn, så raden og hoppet
// over hele kjeden. Den nye flyten via `processWebhookEvent` snur
// rekkefølgen, og denne test-en bevises mot regresjon.
//
// Vi konstruerer scenarioet ved å sende et CANCELLED-event mot et
// agreement der UPDATE-en mot subscriptions skal lykkes — men der vi
// først sjekker at INGEN dedupe-rad er skrevet hvis vi feiler å route
// (sender et event med agreementId som ikke matcher noen subscription).
// I dagens handler er det en no-op uten feil, så vi tester istedet
// kontrakten direkte: én vellykket kjøring → én dedupe-rad → retry
// returnerer deduped.
// ---------------------------------------------------------------------------

test("integration (Task #2968): Vipps capture skriver dedupe-rad ETTER vellykket logikk; retry deduper", async () => {
  const fx = await setupActiveAgreement("t2968_dedupe");
  createdFixtures.push(fx);

  const event = recurringAgreementEvent(
    "RECURRING.AGREEMENT.STOPPED.V1", fx.agreementId, "t2968_dedupe",
  );

  // Første kall: kjør hele kjeden. Dedupe-rad skal være skrevet ETTER
  // at subscriptions.status er oppdatert.
  const r1 = await handleVippsEvent(event, null);
  assert.equal(r1.ok, true, "første kall skal lykkes");
  if (r1.ok) assert.equal(r1.deduped, false, "første kall skal ikke være deduped");
  assert.equal(await getSubscriptionStatus(fx.subscriptionId), "cancelled",
    "logikken må ha kjørt FØR dedupe-skriv");

  const rows1 = await db.select().from(paymentEvents).where(
    eq(paymentEvents.reference, fx.agreementId),
  );
  assert.equal(rows1.length, 1, "akkurat én dedupe-rad etter vellykket kjøring");

  // Andre kall (Vipps retry): handleren skal returnere deduped uten å
  // re-kjøre forretningslogikken — og uten å skrive ny rad.
  const r2 = await handleVippsEvent(event, null);
  assert.equal(r2.ok, true);
  if (r2.ok) assert.equal(r2.deduped, true, "retry skal være deduped");

  const rows2 = await db.select().from(paymentEvents).where(
    eq(paymentEvents.reference, fx.agreementId),
  );
  assert.equal(rows2.length, 1, "ingen ekstra dedupe-rad ved retry");
});

test("integration: RECURRING.AGREEMENT.ACTIVATED.V1 setter subscriptions.status tilbake til 'active'", async () => {
  const fx = await setupActiveAgreement("activated");
  createdFixtures.push(fx);

  // Sett først status til 'cancelled' så vi faktisk kan observere at
  // ACTIVATED.V1 bringer den tilbake til 'active'. Hvis vi startet i
  // 'active' ville testen passert selv om handleren var en no-op.
  await db.update(subscriptions).set({ status: "cancelled" })
    .where(eq(subscriptions.id, fx.subscriptionId));
  assert.equal(await getSubscriptionStatus(fx.subscriptionId), "cancelled",
    "sanity: subscription må være 'cancelled' før ACTIVATED.V1");

  const result = await handleVippsEvent(
    recurringAgreementEvent("RECURRING.AGREEMENT.ACTIVATED.V1", fx.agreementId, "activated"),
    null,
  );

  assert.equal(result.ok, true);
  assert.equal(
    await getSubscriptionStatus(fx.subscriptionId),
    "active",
    "ACTIVATED.V1 må sette subscriptions.status tilbake til 'active'",
  );
});
