// Task #256 — Regresjonstester for Vipps + Klarna webhook-dispatcher.
//
// Disse testene fryser de tre payload-shape-buggene som Task #248 fikset:
//   1. Vipps ePayment v1 sender state-navn i `name` (ikke `type`/`eventType`).
//   2. Vipps `idempotencyKey` er kanonisk dedupe-id og foretrekkes alltid.
//   3. Klarna sin push-body er for tynn til å gi dedupe — id MÅ derfor
//      bygges fra den fetched ordre-tilstanden.
//
// Vi tester de rene helperne (`routeVippsEvent`, `pickVippsEventId`,
// `buildKlarnaStateEventId`) som dispatcher-laget eksponerer. Det dekker
// hele rute-tabellen + dedupe-logikken uten å trenge DB.
//
// Kjøres som del av `test`-validering (se package.json / validation).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  routeVippsEvent,
  pickVippsEventId,
  pickVippsEventType,
  deriveAgreementStateFromEventType,
  type VippsEvent,
  type VippsRoute,
} from "./vipps-webhook-handler";
import {
  buildKlarnaStateEventId,
  type KlarnaFetchedOrderState,
} from "./klarna-webhook-handler";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/**
 * Realistisk Vipps ePayment v1 webhook-body. Ifølge Vipps docs sender de
 * `name` med stort-skrevet state ("CAPTURED", "REFUNDED", "ABORTED", …),
 * `reference` med vår payment-reference, `pspReference` med Vipps' id, og
 * `idempotencyKey` for retry-deduplisering.
 */
function vippsEpaymentV1(name: string, overrides: Partial<VippsEvent> = {}): VippsEvent {
  return {
    name,
    reference: "order_ref_42",
    pspReference: "psp_ref_42",
    idempotencyKey: `idem-epay-${name.toLowerCase()}-1`,
    amount: { value: 12500, currency: "NOK" },
    timestamp: "2026-04-29T08:15:00Z",
    success: true,
    ...overrides,
  };
}

/**
 * Realistisk Vipps Recurring v3 webhook-body. Recurring sender full event-
 * type i `name` ("RECURRING.CHARGE.CAPTURED.V1", …). Type-feltet er ofte
 * også satt; vi tester at begge oppførselene fungerer.
 */
function vippsRecurringV3(name: string, overrides: Partial<VippsEvent> = {}): VippsEvent {
  return {
    name,
    type: name,
    chargeId: "chr_42",
    agreementId: "agr_42",
    idempotencyKey: `idem-rec-${name.toLowerCase()}-1`,
    amount: { value: 12500, currency: "NOK" },
    timestamp: "2026-04-29T08:15:00Z",
    success: true,
    ...overrides,
  };
}

/**
 * Klarna fetched order state. Push-bodyen i seg selv er bare
 * `{ "order_id": "..." }`; vi henter status fra Klarna først.
 */
function klarnaFetched(overrides: Partial<KlarnaFetchedOrderState> = {}): KlarnaFetchedOrderState {
  return {
    status: "AUTHORIZED",
    captured_amount: 0,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Vipps ePayment v1 — rute-tabell pr. kategori
// ---------------------------------------------------------------------------

const epaymentV1Routes: Array<[string, VippsRoute]> = [
  ["AUTHORIZED",          "authorized"], // Task #258 D3: dispatcher matcher nå
                                         // `eventType === "authorized"` (kort
                                         // ePayment v1 state-name) i tillegg
                                         // til `authorized.v1`.
  ["CAPTURED",            "captured"],
  ["REFUNDED",            "refunded"],
  ["PARTIALLY_REFUNDED",  "refunded"],
  ["ABORTED",             "cancelled"],
  ["CANCELLED",           "cancelled"],
  ["EXPIRED",             "cancelled"],
  ["TERMINATED",          "cancelled"],
  ["FAILED",              "failed"],
];

// Task #258 D3 endret routeVippsEvent slik at ePayment v1-bodien
// `name: "AUTHORIZED"` (lowercased "authorized") matcher autorisert-grenen
// eksplisitt — tidligere gjorde dispatcher kun `includes("authorized.v1")`
// og kortformen havnet i "unknown". Vi setter da payment til
// `requires_action` (ikke `succeeded`) inntil admin trykker "Capture nå"
// i admin-UI (se Task #262 for synliggjøring av køen).
test("vipps ePayment v1: AUTHORIZED ruter til 'authorized' (venter capture, Task #258 D3)", () => {
  assert.equal(routeVippsEvent(vippsEpaymentV1("AUTHORIZED")), "authorized");
});

for (const [name, expected] of epaymentV1Routes.filter(([n]) => n !== "AUTHORIZED")) {
  test(`vipps ePayment v1: name=${name} ruter til ${expected}`, () => {
    const event = vippsEpaymentV1(name);
    assert.equal(routeVippsEvent(event), expected);
    // Ekstra sanity: pickVippsEventType faller tilbake til `name` i v1.
    assert.equal(pickVippsEventType(event), name.toLowerCase());
  });
}

// ---------------------------------------------------------------------------
// Vipps Recurring v3 — rute-tabell pr. kategori
// ---------------------------------------------------------------------------

// MERK: dispatcher-precedence sjekker nå `agreement` FØR
// `expired/aborted/cancelled/terminated` (Task #259). Det betyr at alle
// `RECURRING.AGREEMENT.*`-events — også EXPIRED og STOPPED — havner i
// agreement-grenen og blir speilet til intern `subscriptions.status`.
const recurringV3Routes: Array<[string, VippsRoute]> = [
  ["RECURRING.CHARGE.CAPTURED.V1",     "captured"],
  ["RECURRING.CHARGE.REFUNDED.V1",     "refunded"],
  ["RECURRING.CHARGE.CANCELLED.V1",    "cancelled"],
  ["RECURRING.CHARGE.FAILED.V1",       "failed"],
  ["RECURRING.AGREEMENT.UPDATED.V1",   "agreement"],
  ["RECURRING.AGREEMENT.STOPPED.V1",   "agreement"],
  ["RECURRING.AGREEMENT.EXPIRED.V1",   "agreement"],
  ["RECURRING.AGREEMENT.ACTIVATED.V1", "agreement"],
  ["RECURRING.AGREEMENT.REJECTED.V1",  "agreement"],
];

test("vipps Recurring v3: AGREEMENT.EXPIRED.V1 ruter til 'agreement' (Task #259 fix)", () => {
  // Tidligere sjekket dispatcher `.includes('expired')` før `.includes(
  // 'agreement')`, så agreement-expired havnet i cancelled-grenen og ble
  // et stille no-op fordi `pickReference` returnerer null for agreement-
  // events. Resultat: vår interne `subscriptions.status` ble stående som
  // `active` selv etter at Vipps meldte avtalen utløpt. Task #259 snur
  // precedensen.
  assert.equal(
    routeVippsEvent(vippsRecurringV3("RECURRING.AGREEMENT.EXPIRED.V1")),
    "agreement",
  );
});

test("vipps Recurring v3: AGREEMENT.STOPPED.V1 ruter til 'agreement' (ikke cancelled)", () => {
  // Samme presedens-fiks som EXPIRED — STOPPED inneholder ikke noen av
  // 'aborted/cancelled/expired/terminated', men vi ankret den uansett
  // her som vakt mot fremtidige regresjoner i precedence-rekkefølgen.
  assert.equal(
    routeVippsEvent(vippsRecurringV3("RECURRING.AGREEMENT.STOPPED.V1")),
    "agreement",
  );
});

for (const [name, expected] of recurringV3Routes) {
  test(`vipps Recurring v3: ${name} ruter til ${expected}`, () => {
    const event = vippsRecurringV3(name);
    assert.equal(routeVippsEvent(event), expected);
    // Recurring v3 setter ofte `type` lik `name`; type skal også fungere.
    const onlyType = vippsRecurringV3(name, { name: undefined });
    assert.equal(routeVippsEvent(onlyType), expected);
  });
}

test("vipps Recurring v3: success=false på charge ruter til 'failed' selv uten 'failed' i navnet", () => {
  // I praksis sender Vipps `RECURRING.CHARGE.FAILED.V1`, men `success: false`
  // er en ekstra safety-net beskrevet i dispatcher-koden. Test fryser den.
  const event: VippsEvent = {
    name: "RECURRING.CHARGE.RETRIED.V1",
    chargeId: "chr_x",
    success: false,
  };
  assert.equal(routeVippsEvent(event), "failed");
});

test("vipps: ukjent event-type ruter til 'unknown' (no-op log, ingen crash)", () => {
  assert.equal(routeVippsEvent({}), "unknown");
  assert.equal(routeVippsEvent({ name: "VIPPS.SOMETHING.NEW" }), "unknown");
});

// ---------------------------------------------------------------------------
// Vipps Recurring v3 — agreement-state derivert fra event-typen (Task #259)
// ---------------------------------------------------------------------------
//
// Recurring v3 sender ofte agreement-events uten `status`/`state` i
// payloaden — tilstanden ligger i selve event-navnet. `onAgreementUpdated`
// er avhengig av at vi kan plukke ut tilstanden fra navnet for å speile
// den til intern `subscriptions.status`.

test("agreement-state: EXPIRED hentes ut av RECURRING.AGREEMENT.EXPIRED.V1", () => {
  assert.equal(deriveAgreementStateFromEventType("recurring.agreement.expired.v1"), "EXPIRED");
});

test("agreement-state: STOPPED hentes ut av RECURRING.AGREEMENT.STOPPED.V1", () => {
  assert.equal(deriveAgreementStateFromEventType("recurring.agreement.stopped.v1"), "STOPPED");
});

test("agreement-state: ACTIVATED hentes ut av RECURRING.AGREEMENT.ACTIVATED.V1", () => {
  assert.equal(deriveAgreementStateFromEventType("recurring.agreement.activated.v1"), "ACTIVATED");
});

test("agreement-state: REJECTED hentes ut av RECURRING.AGREEMENT.REJECTED.V1", () => {
  assert.equal(deriveAgreementStateFromEventType("recurring.agreement.rejected.v1"), "REJECTED");
});

test("agreement-state: charge-events gir tom streng (kun agreement-events)", () => {
  assert.equal(deriveAgreementStateFromEventType("recurring.charge.captured.v1"), "");
  assert.equal(deriveAgreementStateFromEventType("captured"), "");
});

test("agreement-state: ukjent agreement-event gir tom streng (no-op)", () => {
  assert.equal(deriveAgreementStateFromEventType("recurring.agreement.something.new"), "");
});

// ---------------------------------------------------------------------------
// Vipps dedupe-id — `idempotencyKey` foretrekkes (Task #248, bug 3)
// ---------------------------------------------------------------------------

test("vipps dedupe-id: idempotencyKey foretrekkes over id og eventId", () => {
  const event: VippsEvent = {
    idempotencyKey: "idem-CANONICAL",
    id: "id-fallback",
    eventId: "eventid-fallback",
    name: "CAPTURED",
    reference: "order_ref_42",
    timestamp: "2026-04-29T08:15:00Z",
  };
  assert.equal(pickVippsEventId(event), "idem-CANONICAL");
});

test("vipps dedupe-id: faller tilbake til id når idempotencyKey mangler", () => {
  const event: VippsEvent = {
    id: "id-second",
    eventId: "eventid-third",
    name: "CAPTURED",
    reference: "order_ref_42",
  };
  assert.equal(pickVippsEventId(event), "id-second");
});

test("vipps dedupe-id: faller tilbake til eventId når både idempotencyKey og id mangler", () => {
  const event: VippsEvent = {
    eventId: "eventid-third",
    name: "CAPTURED",
    reference: "order_ref_42",
  };
  assert.equal(pickVippsEventId(event), "eventid-third");
});

test("vipps dedupe-id: syntetisert id er deterministisk (ingen Date.now)", () => {
  // Hvis `Date.now()` snek seg inn i fallback'et, ville to kall med samme
  // event gitt ulike id-er og brutt idempotensen mot UNIQUE-constraint.
  const event: VippsEvent = {
    name: "CAPTURED",
    reference: "order_ref_42",
    timestamp: "2026-04-29T08:15:00Z",
  };
  const a = pickVippsEventId(event);
  const b = pickVippsEventId(event);
  assert.equal(a, b);
  assert.equal(a, "order_ref_42:captured:2026-04-29T08:15:00Z");
});

test("vipps dedupe-id: to retries med samme idempotencyKey gir samme id", () => {
  const first  = vippsEpaymentV1("CAPTURED", { idempotencyKey: "shared-key" });
  const retry  = vippsEpaymentV1("CAPTURED", { idempotencyKey: "shared-key", timestamp: "2026-04-29T08:16:00Z" });
  assert.equal(pickVippsEventId(first), pickVippsEventId(retry));
});

// ---------------------------------------------------------------------------
// Klarna state-derivert dedupe (Task #248, bug 1)
// ---------------------------------------------------------------------------

test("klarna dedupe-id: bygges fra (orderId, status, captured, refunded, fraud_status)", () => {
  const id = buildKlarnaStateEventId("KLO_42", klarnaFetched({
    status: "CAPTURED",
    captured_amount: 12500,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  }));
  assert.equal(id, "klarna:KLO_42:CAPTURED:12500:0:ACCEPTED");
});

test("klarna dedupe-id: tomme felter blir til '_' så ingen NULL-kollisjoner", () => {
  const id = buildKlarnaStateEventId("KLO_42", {});
  assert.equal(id, "klarna:KLO_42:_:0:0:_");
});

test("klarna dedupe-id: 1 push + 1 retry + 1 ny state = 2 unike id-er (1 dedupet)", () => {
  // Dette er nøyaktig regresjons-scenarioet fra Task #248: Klarna sender
  // én push, retry-er den, og sender så en ny push når ordren er capturet.
  // Med riktig state-derivert id → vi får 2 prosessert + 1 dedupet.
  const orderId = "KLO_42";
  const initialState = klarnaFetched({
    status: "AUTHORIZED",
    captured_amount: 0,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  });
  const retryState = klarnaFetched({
    status: "AUTHORIZED",   // retry — Klarna sin tilstand er ikke endret
    captured_amount: 0,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  });
  const newState = klarnaFetched({
    status: "CAPTURED",     // ekte state-overgang
    captured_amount: 12500,
    refunded_amount: 0,
    fraud_status: "ACCEPTED",
  });

  // Simuler UNIQUE-constraint på `payment_events.providerEventId`:
  const seen = new Set<string>();
  let processed = 0;
  let deduped = 0;
  for (const fetched of [initialState, retryState, newState]) {
    const id = buildKlarnaStateEventId(orderId, fetched);
    if (seen.has(id)) {
      deduped += 1;
    } else {
      seen.add(id);
      processed += 1;
    }
  }
  assert.equal(processed, 2, "expected 2 prosessert");
  assert.equal(deduped, 1, "expected 1 dedupet");
  assert.equal(seen.size, 2);
});

test("klarna dedupe-id: fraud-overgang PENDING → ACCEPTED gir ny id (ikke dedupet)", () => {
  const orderId = "KLO_42";
  const pending = buildKlarnaStateEventId(orderId, klarnaFetched({ fraud_status: "PENDING" }));
  const accepted = buildKlarnaStateEventId(orderId, klarnaFetched({ fraud_status: "ACCEPTED" }));
  assert.notEqual(pending, accepted);
});

test("klarna dedupe-id: refundert beløp endrer id (partial → full refund prosesseres separat)", () => {
  const orderId = "KLO_42";
  const partial = buildKlarnaStateEventId(orderId, klarnaFetched({
    status: "CAPTURED", captured_amount: 12500, refunded_amount: 5000,
  }));
  const full = buildKlarnaStateEventId(orderId, klarnaFetched({
    status: "CAPTURED", captured_amount: 12500, refunded_amount: 12500,
  }));
  assert.notEqual(partial, full);
});
