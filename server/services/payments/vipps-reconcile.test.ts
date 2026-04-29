// Task #287 — Tester for `reconcileVippsAgreements()` (Task #267).
//
// Reconcile-tjenesten går gjennom alle interne `subscriptions.status='active'`
// med en Vipps `providerSubscriptionId`, slår opp avtalen mot Vipps Recurring
// v3 og setter status til `cancelled` der avtalen er EXPIRED/STOPPED/NOT_FOUND.
// Vi vil dekke kjernescenariene før vi setter den på timeplan eller bak en
// admin-knapp slik at vi ikke lukker aktive avtaler ved en feil.
//
// Dekker:
//   - ACTIVE         → kept_active (ingen status-endring, ingen payment_event)
//   - EXPIRED        → cancelled  + payment_event
//   - STOPPED        → cancelled  + payment_event
//   - NOT_FOUND (404)→ cancelled  + payment_event
//   - PaymentProvider-feil → telles som error, ingen status-endring
//   - Idempotens: to kjøringer på rad ≠ duplicate payment_events
//   - Dry-run: ingen DB-skriv (verken status-endring eller payment_event)
//
// Strategi: monkey-patcher `VippsAdapter.prototype.getAgreement` per test
// til å returnere/throw det vi ønsker for en spesifikk agreementId. Ukjente
// agreementIds (f.eks. fra parallelle/etterlatte rader fra andre tester)
// returnerer ACTIVE så de blir et no-op for vår reconcile-kjøring. Vi
// asserterer KUN på vår egen subscription/agreement, slik at andre data
// i DB ikke gjør testene flaky.

import { test as nodeTest, before as nodeBefore, after as nodeAfter, afterEach as nodeAfterEach } from "node:test";
import { strict as assert } from "node:assert";
import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import { payments, paymentProviders } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { subscriptions } from "@shared/schema/orders";
import { VippsAdapter } from "./vipps-adapter";
import { reconcileVippsAgreements, type ReconcileResult } from "./vipps-reconcile";
import { clearProviderCache } from "./registry";
import { PaymentProviderError } from "./payment-provider";

// ---------------------------------------------------------------------------
// DB-availability guard (samme mønster som vipps-webhook-handler.integration.test.ts)
// ---------------------------------------------------------------------------
// Filen kjører ekte INSERT/UPDATE mot Postgres. For å holde
// `scripts/run-tests.sh` grønn også i miljøer uten DB skipper vi alle
// hooks + tester når `DATABASE_URL` mangler.
const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Vipps reconcile-tester (krever Postgres).";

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

function afterEach(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeAfterEach(fn);
}

// ---------------------------------------------------------------------------
// Run-isolasjon
// ---------------------------------------------------------------------------
// Unik prefix per testkjøring slik at parallelle/etterfølgende kjøringer
// aldri kolliderer på UNIQUE-constraints på `payments_provider_intent_uq`
// eller `payment_events_provider_event_uq`, og slik at vi kan rydde
// presist etterpå.
const RUN_TAG = `t287-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const FRONT_ID = `fr_${RUN_TAG}`;

// ---------------------------------------------------------------------------
// VippsAdapter.getAgreement-stub
// ---------------------------------------------------------------------------
// Per-agreementId mock. Teste setter "status" eller "throws" før den kaller
// reconcileVippsAgreements(). Ukjente agreementIds (f.eks. fra andre rader
// i DB) faller tilbake til ACTIVE → no-op. Original-metoden gjenopprettes
// i `after()`-hooken.
type AgreementMock = { kind: "status"; status: string } | { kind: "throws"; error: Error };
const agreementMocks = new Map<string, AgreementMock>();
const originalGetAgreement = VippsAdapter.prototype.getAgreement;

// Holder rad-ID-en til payment_providers-raden vi setter inn slik at vi
// kan rydde den i `after()`. Beholder dummy-creds: getAgreement er patchet
// så ingen ekte Vipps-kall skjer.
let providerRowId: string | null = null;

before(async () => {
  // Sett inn en per-front Vipps-config så `resolveProvider(FRONT_ID, "vipps")`
  // gir oss en `VippsAdapter`-instans uten å kreve ekte credentials.
  // (frontId, provider) er UNIQUE — vi bruker en unik FRONT_ID per run.
  const [row] = await db.insert(paymentProviders).values({
    frontId: FRONT_ID,
    provider: "vipps",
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

  VippsAdapter.prototype.getAgreement = async function (agreementId: string) {
    const mock = agreementMocks.get(agreementId);
    if (!mock) {
      // Ukjent agreement = ikke en av våre fixtures. Returner ACTIVE så
      // reconcileren ikke gjør noe med den uavhengige raden.
      return { status: "ACTIVE" };
    }
    if (mock.kind === "throws") throw mock.error;
    return { status: mock.status };
  };

  // Tøm provider-cachen så patcheen er aktiv også hvis en VippsAdapter
  // var konstruert tidligere i samme prosess.
  clearProviderCache();
});

after(async () => {
  VippsAdapter.prototype.getAgreement = originalGetAgreement;
  agreementMocks.clear();
  clearProviderCache();
  if (providerRowId) {
    try {
      await db.delete(paymentProviders).where(eq(paymentProviders.id, providerRowId));
    } catch { /* best-effort cleanup */ }
  }
});

// MERK: vi kaller bevisst IKKE `pool.end()` her. Test-runneren kjører
// alle test-filer i samme node-prosess (`npx tsx --test <files…>`); å
// lukke poolen ville ødelagt påfølgende DB-tester.

// ---------------------------------------------------------------------------
// Fixture-hjelpere
// ---------------------------------------------------------------------------

interface Fixture {
  subscriptionId: string;
  paymentId: string;
  agreementId: string;
}

const createdFixtures: Fixture[] = [];

afterEach(async () => {
  while (createdFixtures.length > 0) {
    const fx = createdFixtures.pop();
    if (!fx) continue;
    try {
      await db.delete(paymentEvents).where(eq(paymentEvents.reference, fx.agreementId));
      await db.delete(payments).where(eq(payments.id, fx.paymentId));
      await db.delete(subscriptions).where(eq(subscriptions.id, fx.subscriptionId));
      agreementMocks.delete(fx.agreementId);
    } catch { /* best-effort cleanup */ }
  }
});

async function setupActiveSub(label: string): Promise<Fixture> {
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
    // Hold `providerPaymentIntentId` unik per fixture for å unngå
    // kollisjon på `payments_provider_intent_uq`.
    providerPaymentIntentId: `pi_${RUN_TAG}_${label}`,
    frontId: FRONT_ID,
  }).returning({ id: payments.id });

  const fx: Fixture = { subscriptionId: sub.id, paymentId: pay.id, agreementId };
  createdFixtures.push(fx);
  return fx;
}

async function getStatus(subscriptionId: string): Promise<string | null> {
  const rows = await db.select({ status: subscriptions.status })
    .from(subscriptions).where(eq(subscriptions.id, subscriptionId)).limit(1);
  return rows[0]?.status ?? null;
}

async function countReconcileEvents(agreementId: string): Promise<number> {
  // Reconcile-eventene logges med eventType='vipps.reconcile.cancelled' og
  // `reference=agreementId`. Vi filtrerer på begge så vi ikke teller
  // eventuelle webhook-events fra andre tester som tilfeldigvis bruker
  // samme reference.
  const rows = await db.select({ id: paymentEvents.id })
    .from(paymentEvents).where(and(
      eq(paymentEvents.reference, agreementId),
      eq(paymentEvents.eventType, "vipps.reconcile.cancelled"),
    ));
  return rows.length;
}

function findDetail(result: ReconcileResult, agreementId: string) {
  return result.details.find((d) => d.agreementId === agreementId);
}

// ---------------------------------------------------------------------------
// ACTIVE → kept_active
// ---------------------------------------------------------------------------

test("reconcile: ACTIVE-avtale → kept_active (ingen status-endring, ingen payment_event)", async () => {
  const fx = await setupActiveSub("active");
  agreementMocks.set(fx.agreementId, { kind: "status", status: "ACTIVE" });

  const result = await reconcileVippsAgreements();

  const detail = findDetail(result, fx.agreementId);
  assert.ok(detail, "vår fixture må være med i result.details");
  assert.equal(detail!.action, "kept_active");
  assert.equal(detail!.vippsStatus, "ACTIVE");

  assert.equal(await getStatus(fx.subscriptionId), "active",
    "ACTIVE i Vipps må ikke endre intern status");
  assert.equal(await countReconcileEvents(fx.agreementId), 0,
    "ingen reconcile-event skal logges for ACTIVE");
});

// ---------------------------------------------------------------------------
// EXPIRED → cancelled + payment_event
// ---------------------------------------------------------------------------

test("reconcile: EXPIRED-avtale → status='cancelled' + payment_event logget", async () => {
  const fx = await setupActiveSub("expired");
  agreementMocks.set(fx.agreementId, { kind: "status", status: "EXPIRED" });

  const result = await reconcileVippsAgreements();

  const detail = findDetail(result, fx.agreementId);
  assert.ok(detail, "vår fixture må være med i result.details");
  assert.equal(detail!.action, "cancelled");
  assert.equal(detail!.vippsStatus, "EXPIRED");
  assert.ok((result.corrected ?? 0) >= 1, "result.corrected skal være ≥1");

  assert.equal(await getStatus(fx.subscriptionId), "cancelled",
    "EXPIRED må speiles til subscriptions.status='cancelled'");
  assert.equal(await countReconcileEvents(fx.agreementId), 1,
    "skal logge nøyaktig én vipps.reconcile.cancelled-event");
});

// ---------------------------------------------------------------------------
// STOPPED → cancelled + payment_event
// ---------------------------------------------------------------------------

test("reconcile: STOPPED-avtale → status='cancelled' + payment_event logget", async () => {
  const fx = await setupActiveSub("stopped");
  agreementMocks.set(fx.agreementId, { kind: "status", status: "STOPPED" });

  const result = await reconcileVippsAgreements();

  const detail = findDetail(result, fx.agreementId);
  assert.ok(detail);
  assert.equal(detail!.action, "cancelled");
  assert.equal(detail!.vippsStatus, "STOPPED");

  assert.equal(await getStatus(fx.subscriptionId), "cancelled");
  assert.equal(await countReconcileEvents(fx.agreementId), 1);
});

// ---------------------------------------------------------------------------
// NOT_FOUND (404) → cancelled + payment_event + result.notFound++
// ---------------------------------------------------------------------------

test("reconcile: NOT_FOUND (404 fra Vipps) → cancelled + tellt i result.notFound", async () => {
  const fx = await setupActiveSub("notfound");
  agreementMocks.set(fx.agreementId, { kind: "status", status: "NOT_FOUND" });

  const before = (await reconcileVippsAgreements({ dryRun: true })).notFound;
  // En rask dry-run for å lese baseline; ryddig pga. del av samme run.
  // (Den endret ingen DB.) Så vi vet hvor mye notFound økte for ekte run.
  const result = await reconcileVippsAgreements();

  const detail = findDetail(result, fx.agreementId);
  assert.ok(detail);
  assert.equal(detail!.action, "cancelled",
    "NOT_FOUND er en terminal-state og skal håndteres som cancelled");
  assert.equal(detail!.vippsStatus, "NOT_FOUND");
  assert.ok(result.notFound >= 1, `result.notFound skal være ≥1 (var ${result.notFound}, baseline=${before})`);

  assert.equal(await getStatus(fx.subscriptionId), "cancelled",
    "404 fra Vipps må også speiles til 'cancelled' (avtalen finnes ikke lenger)");
  assert.equal(await countReconcileEvents(fx.agreementId), 1);
});

// ---------------------------------------------------------------------------
// PaymentProvider-feil → telles som error, ingen DB-endring
// ---------------------------------------------------------------------------

test("reconcile: PaymentProvider-feil → tellt i result.errors, ingen status-endring", async () => {
  const fx = await setupActiveSub("err");
  agreementMocks.set(fx.agreementId, {
    kind: "throws",
    error: new PaymentProviderError("upstream 502", "vipps_http_502", 502),
  });

  const result = await reconcileVippsAgreements();

  const detail = findDetail(result, fx.agreementId);
  assert.ok(detail);
  assert.equal(detail!.action, "error");
  assert.match(String(detail!.error), /upstream 502/);
  assert.ok(result.errors >= 1, "result.errors skal være ≥1");

  assert.equal(await getStatus(fx.subscriptionId), "active",
    "feil under getAgreement skal IKKE endre intern status");
  assert.equal(await countReconcileEvents(fx.agreementId), 0,
    "ingen reconcile-event skal logges når getAgreement feiler");
});

// ---------------------------------------------------------------------------
// Idempotens: to kjøringer på rad lager ingen duplicate payment_events
// ---------------------------------------------------------------------------

test("reconcile: to kjøringer på rad er idempotent (ingen duplicate payment_events)", async () => {
  const fx = await setupActiveSub("idem");
  agreementMocks.set(fx.agreementId, { kind: "status", status: "EXPIRED" });

  const first = await reconcileVippsAgreements();
  assert.equal(findDetail(first, fx.agreementId)?.action, "cancelled");
  assert.equal(await countReconcileEvents(fx.agreementId), 1,
    "første kjøring logger nøyaktig én event");

  // Andre kjøring: subscription er allerede 'cancelled', så
  // `findActiveVippsSubscriptions()` plukker den IKKE opp lenger. Dette
  // er den primære idempotens-egenskapen — ingen ny logging fordi raden
  // er ute av kandidat-listen.
  const second = await reconcileVippsAgreements();
  assert.equal(findDetail(second, fx.agreementId), undefined,
    "andre kjøring må ikke se subscription-en i kandidat-listen");
  assert.equal(await countReconcileEvents(fx.agreementId), 1,
    "andre kjøring må ikke lage en ny payment_event");

  // Dobbel-bælter for sikkerhetskobling: hvis en framtidig refactor
  // re-ekspanderer kandidat-settet (f.eks. tar med `cancelled` for å
  // re-bekrefte), må UNIQUE-constrainten fortsatt sørge for at vi ikke
  // logger to like rader. Vi tvinger raden tilbake til 'active' og
  // kjører reconcileren én gang til mot samme EXPIRED-respons.
  await db.update(subscriptions).set({ status: "active" })
    .where(eq(subscriptions.id, fx.subscriptionId));
  const third = await reconcileVippsAgreements();
  assert.equal(findDetail(third, fx.agreementId)?.action, "cancelled");
  assert.equal(await countReconcileEvents(fx.agreementId), 1,
    "UNIQUE-constraint på providerEventId skal hindre duplikat selv ved re-kjøring mot samme state");
  assert.equal(await getStatus(fx.subscriptionId), "cancelled",
    "tredje kjøring må uansett ende opp i 'cancelled'");
});

// ---------------------------------------------------------------------------
// Dry-run: ingen DB-skriv
// ---------------------------------------------------------------------------

test("reconcile: dryRun=true → rapporterer korrigering uten DB-skriv", async () => {
  const fx = await setupActiveSub("dryrun");
  agreementMocks.set(fx.agreementId, { kind: "status", status: "EXPIRED" });

  const result = await reconcileVippsAgreements({ dryRun: true });

  const detail = findDetail(result, fx.agreementId);
  assert.ok(detail);
  assert.equal(detail!.action, "cancelled",
    "dry-run rapporterer fortsatt at raden VILLE blitt cancelled");
  assert.equal(detail!.vippsStatus, "EXPIRED");
  assert.ok((result.corrected ?? 0) >= 1,
    "dry-run teller fortsatt result.corrected for det som ville blitt korrigert");

  assert.equal(await getStatus(fx.subscriptionId), "active",
    "dry-run må ikke endre subscriptions.status");
  assert.equal(await countReconcileEvents(fx.agreementId), 0,
    "dry-run må ikke logge noen payment_event");
});

test("reconcile: dryRun=true skriver heller ikke når Vipps gir NOT_FOUND", async () => {
  // NOT_FOUND er en spesiell sti (separat teller `notFound`) — vi vil
  // sikre at dry-run-checken er FØR DB-skrivene også for den varianten.
  const fx = await setupActiveSub("dryrun-nf");
  agreementMocks.set(fx.agreementId, { kind: "status", status: "NOT_FOUND" });

  const result = await reconcileVippsAgreements({ dryRun: true });

  const detail = findDetail(result, fx.agreementId);
  assert.ok(detail);
  assert.equal(detail!.action, "cancelled");
  assert.equal(detail!.vippsStatus, "NOT_FOUND");
  assert.ok(result.notFound >= 1, "notFound telles uavhengig av dryRun");

  assert.equal(await getStatus(fx.subscriptionId), "active");
  assert.equal(await countReconcileEvents(fx.agreementId), 0);
});
