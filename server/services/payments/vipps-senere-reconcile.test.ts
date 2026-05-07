// Task #1365 — Tester for `reconcileVippsSenerePayments()`.
//
// Reconcile-tjenesten plukker opp Vipps Senere-rader i ikke-terminal
// status (`pending`, `requires_action`), slår opp ePayment-statusen mot
// Vipps og speiler endringer til intern `payments.status`. Vi vil
// dekke kjernescenariene før vi setter den på timeplan slik at vi
// ikke utilsiktet markerer aktive Senere-betalinger som ferdig/feilet.
//
// Dekker:
//   - CREATED         → kept       (samme `pending`, ingen skriv)
//   - CAPTURED        → succeeded  + payment_event
//   - AUTHORIZED      → requires_action (oppgradering fra pending)
//   - ABORTED         → cancelled  + payment_event
//   - NOT_FOUND (404) → failed     + payment_event + result.notFound++
//   - PaymentProvider-feil → telles som error, ingen status-endring
//   - Stub-adapter (manglende creds) → telles som skipped, ingen feil
//   - Idempotens: to kjøringer på rad ≠ duplicate payment_events
//   - Dry-run: ingen DB-skriv

import { test as nodeTest, before as nodeBefore, after as nodeAfter, afterEach as nodeAfterEach } from "node:test";
import { strict as assert } from "node:assert";
import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import { payments, paymentProviders } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { VippsSenereAdapter } from "./vipps-senere-adapter";
import { reconcileVippsSenerePayments, type SenereReconcileResult } from "./vipps-senere-reconcile";
import { clearProviderCache } from "./registry";
import { PaymentProviderError, type PaymentStatus } from "./payment-provider";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Vipps Senere reconcile-tester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}

function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }
function afterEach(fn: HookBody): void { if (!SKIP_REASON) nodeAfterEach(fn); }

const RUN_TAG = `t1365-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const FRONT_ID = `fr_${RUN_TAG}`;

// ---------------------------------------------------------------------------
// VippsSenereAdapter.getEpaymentStatus-stub
// ---------------------------------------------------------------------------
type StatusMock =
  | { kind: "result"; state: string; status: PaymentStatus }
  | { kind: "throws"; error: Error };
const statusMocks = new Map<string, StatusMock>();
const originalGetEpaymentStatus = VippsSenereAdapter.prototype.getEpaymentStatus;

let providerRowId: string | null = null;

before(async () => {
  // Per-front Vipps Senere-config med dummy-creds. getEpaymentStatus er
  // patchet under, så ingen ekte Vipps-kall skjer. Viktig: vi må sette
  // alle fire creds slik at adapteren ikke ender i stub-modus (som ville
  // kastet 501 før patch-en treffer).
  const [row] = await db.insert(paymentProviders).values({
    frontId: FRONT_ID,
    provider: "vipps_senere",
    mode: "test",
    secretKey: "dummy-secret",
    webhookSecret: "dummy-webhook",
    publishableKey: "dummy-pub",
    config: {
      clientId: "dummy-client",
      subscriptionKey: "dummy-sub-key",
      merchantSerialNumber: "000000",
    },
    isActive: true,
  }).returning({ id: paymentProviders.id });
  providerRowId = row?.id ?? null;

  VippsSenereAdapter.prototype.getEpaymentStatus = async function (reference: string) {
    const mock = statusMocks.get(reference);
    if (!mock) {
      // Ukjente referanser (f.eks. fra parallell-tester) → returner
      // CREATED/pending så reconcileren ikke gjør noe med dem.
      return { state: "CREATED", status: "pending" as PaymentStatus };
    }
    if (mock.kind === "throws") throw mock.error;
    return { state: mock.state, status: mock.status };
  };

  clearProviderCache();
});

after(async () => {
  VippsSenereAdapter.prototype.getEpaymentStatus = originalGetEpaymentStatus;
  statusMocks.clear();
  clearProviderCache();
  if (providerRowId) {
    try {
      await db.delete(paymentProviders).where(eq(paymentProviders.id, providerRowId));
    } catch { /* best-effort */ }
  }
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

interface Fixture {
  paymentId: string;
  reference: string;
}

const createdFixtures: Fixture[] = [];

afterEach(async () => {
  while (createdFixtures.length > 0) {
    const fx = createdFixtures.pop();
    if (!fx) continue;
    try {
      await db.delete(paymentEvents).where(eq(paymentEvents.reference, fx.reference));
      await db.delete(payments).where(eq(payments.id, fx.paymentId));
      statusMocks.delete(fx.reference);
    } catch { /* best-effort */ }
  }
});

async function setupSenerePayment(
  label: string,
  status: PaymentStatus = "pending",
): Promise<Fixture> {
  const reference = `sn_${RUN_TAG}_${label}`;
  const [row] = await db.insert(payments).values({
    provider: "vipps_senere",
    status,
    amount: 19900,
    currency: "NOK",
    providerPaymentIntentId: reference,
    frontId: FRONT_ID,
  }).returning({ id: payments.id });
  const fx: Fixture = { paymentId: row.id, reference };
  createdFixtures.push(fx);
  return fx;
}

async function getStatus(paymentId: string): Promise<string | null> {
  const rows = await db.select({ status: payments.status })
    .from(payments).where(eq(payments.id, paymentId)).limit(1);
  return rows[0]?.status ?? null;
}

async function countReconcileEvents(reference: string): Promise<number> {
  const rows = await db.select({ id: paymentEvents.id })
    .from(paymentEvents).where(and(
      eq(paymentEvents.reference, reference),
      eq(paymentEvents.eventType, "vipps_senere.reconcile.updated"),
    ));
  return rows.length;
}

function findDetail(result: SenereReconcileResult, reference: string) {
  return result.details.find((d) => d.reference === reference);
}

// ---------------------------------------------------------------------------
// CREATED → kept
// ---------------------------------------------------------------------------

test("senere-reconcile: CREATED-state → kept (ingen skriv)", async () => {
  const fx = await setupSenerePayment("created");
  statusMocks.set(fx.reference, { kind: "result", state: "CREATED", status: "pending" });

  const result = await reconcileVippsSenerePayments();

  const detail = findDetail(result, fx.reference);
  assert.ok(detail, "fixture må være med i result.details");
  assert.equal(detail!.action, "kept");
  assert.equal(await getStatus(fx.paymentId), "pending");
  assert.equal(await countReconcileEvents(fx.reference), 0);
});

// ---------------------------------------------------------------------------
// CAPTURED → succeeded + event
// ---------------------------------------------------------------------------

test("senere-reconcile: CAPTURED → status='succeeded' + payment_event logget", async () => {
  const fx = await setupSenerePayment("captured");
  statusMocks.set(fx.reference, { kind: "result", state: "CAPTURED", status: "succeeded" });

  const result = await reconcileVippsSenerePayments();

  const detail = findDetail(result, fx.reference);
  assert.ok(detail);
  assert.equal(detail!.action, "updated");
  assert.equal(detail!.toStatus, "succeeded");
  assert.equal(detail!.vippsState, "CAPTURED");
  assert.ok(result.corrected >= 1);
  assert.equal(await getStatus(fx.paymentId), "succeeded");
  assert.equal(await countReconcileEvents(fx.reference), 1);
});

// ---------------------------------------------------------------------------
// AUTHORIZED → requires_action (oppgradering fra pending)
// ---------------------------------------------------------------------------

test("senere-reconcile: AUTHORIZED → status='requires_action' (pending → requires_action)", async () => {
  const fx = await setupSenerePayment("auth", "pending");
  statusMocks.set(fx.reference, { kind: "result", state: "AUTHORIZED", status: "requires_action" });

  const result = await reconcileVippsSenerePayments();

  const detail = findDetail(result, fx.reference);
  assert.ok(detail);
  assert.equal(detail!.action, "updated");
  assert.equal(detail!.toStatus, "requires_action");
  assert.equal(await getStatus(fx.paymentId), "requires_action");
  assert.equal(await countReconcileEvents(fx.reference), 1);
});

// ---------------------------------------------------------------------------
// ABORTED → cancelled
// ---------------------------------------------------------------------------

test("senere-reconcile: ABORTED → status='cancelled' + payment_event", async () => {
  const fx = await setupSenerePayment("aborted");
  statusMocks.set(fx.reference, { kind: "result", state: "ABORTED", status: "cancelled" });

  const result = await reconcileVippsSenerePayments();

  const detail = findDetail(result, fx.reference);
  assert.ok(detail);
  assert.equal(detail!.action, "updated");
  assert.equal(detail!.toStatus, "cancelled");
  assert.equal(await getStatus(fx.paymentId), "cancelled");
  assert.equal(await countReconcileEvents(fx.reference), 1);
});

// ---------------------------------------------------------------------------
// NOT_FOUND (404) → failed + notFound++
// ---------------------------------------------------------------------------

test("senere-reconcile: NOT_FOUND (404 fra Vipps) → status='failed' + tellt i notFound", async () => {
  const fx = await setupSenerePayment("notfound");
  statusMocks.set(fx.reference, { kind: "result", state: "NOT_FOUND", status: "failed" });

  const result = await reconcileVippsSenerePayments();

  const detail = findDetail(result, fx.reference);
  assert.ok(detail);
  assert.equal(detail!.action, "updated");
  assert.equal(detail!.toStatus, "failed");
  assert.equal(detail!.vippsState, "NOT_FOUND");
  assert.ok(result.notFound >= 1);
  assert.equal(await getStatus(fx.paymentId), "failed");
  assert.equal(await countReconcileEvents(fx.reference), 1);
});

// ---------------------------------------------------------------------------
// PaymentProvider-feil → telles som error
// ---------------------------------------------------------------------------

test("senere-reconcile: PaymentProvider-feil → tellt i errors, ingen status-endring", async () => {
  const fx = await setupSenerePayment("err");
  statusMocks.set(fx.reference, {
    kind: "throws",
    error: new PaymentProviderError("upstream 502", "vipps_senere_http_502", 502),
  });

  const result = await reconcileVippsSenerePayments();

  const detail = findDetail(result, fx.reference);
  assert.ok(detail);
  assert.equal(detail!.action, "error");
  assert.match(String(detail!.error), /upstream 502/);
  assert.ok(result.errors >= 1);
  assert.equal(await getStatus(fx.paymentId), "pending");
  assert.equal(await countReconcileEvents(fx.reference), 0);
});

// ---------------------------------------------------------------------------
// Stub-adapter (501) → skipped, ikke error
// ---------------------------------------------------------------------------

test("senere-reconcile: stub-adapter (501) → tellt i skipped, ingen feil", async () => {
  const fx = await setupSenerePayment("stub");
  statusMocks.set(fx.reference, {
    kind: "throws",
    error: new PaymentProviderError(
      "Vipps Senere er ikke konfigurert (getEpaymentStatus).",
      "vipps_senere_not_implemented",
      501,
    ),
  });

  const result = await reconcileVippsSenerePayments();

  const detail = findDetail(result, fx.reference);
  assert.ok(detail);
  assert.equal(detail!.action, "skipped");
  assert.ok(result.skipped >= 1, `result.skipped skal være ≥1 (var ${result.skipped})`);
  assert.equal(await getStatus(fx.paymentId), "pending",
    "stub-adapter må ikke endre intern status");
  assert.equal(await countReconcileEvents(fx.reference), 0);
});

// ---------------------------------------------------------------------------
// Idempotens
// ---------------------------------------------------------------------------

test("senere-reconcile: to kjøringer på rad er idempotent (ingen duplicate payment_events)", async () => {
  const fx = await setupSenerePayment("idem");
  statusMocks.set(fx.reference, { kind: "result", state: "CAPTURED", status: "succeeded" });

  const first = await reconcileVippsSenerePayments();
  assert.equal(findDetail(first, fx.reference)?.action, "updated");
  assert.equal(await countReconcileEvents(fx.reference), 1);

  // Andre kjøring: raden er nå 'succeeded' (terminal) → ikke i kandidat-settet.
  const second = await reconcileVippsSenerePayments();
  assert.equal(findDetail(second, fx.reference), undefined,
    "andre kjøring må ikke se raden i kandidat-listen");
  assert.equal(await countReconcileEvents(fx.reference), 1);

  // Tving raden tilbake til 'pending' og re-kjør samme CAPTURED-respons —
  // UNIQUE-constrainten på providerEventId skal hindre duplikat.
  await db.update(payments).set({ status: "pending" })
    .where(eq(payments.id, fx.paymentId));
  const third = await reconcileVippsSenerePayments();
  assert.equal(findDetail(third, fx.reference)?.action, "updated");
  assert.equal(await countReconcileEvents(fx.reference), 1,
    "UNIQUE-constraint må hindre duplikat selv ved re-kjøring mot samme state");
  assert.equal(await getStatus(fx.paymentId), "succeeded");
});

// ---------------------------------------------------------------------------
// Dry-run
// ---------------------------------------------------------------------------

test("senere-reconcile: dryRun=true rapporterer korrigering uten DB-skriv", async () => {
  const fx = await setupSenerePayment("dryrun");
  statusMocks.set(fx.reference, { kind: "result", state: "CAPTURED", status: "succeeded" });

  const result = await reconcileVippsSenerePayments({ dryRun: true });

  const detail = findDetail(result, fx.reference);
  assert.ok(detail);
  assert.equal(detail!.action, "updated");
  assert.equal(detail!.toStatus, "succeeded");
  assert.ok(result.corrected >= 1);
  assert.equal(await getStatus(fx.paymentId), "pending",
    "dry-run må ikke endre payments.status");
  assert.equal(await countReconcileEvents(fx.reference), 0,
    "dry-run må ikke logge payment_event");
});
