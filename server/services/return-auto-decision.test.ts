// Task #2004 (RR-2) — enhetstester for den RENE `decideReturn`-funksjonen.
// Vi tester én gate av gangen ved å starte fra en "happy path"-baseline
// og kun mutere ett felt pr. test. Ingen DB — alt er i minnet.

import { test } from "node:test";
import assert from "node:assert/strict";
import { decideReturn, type DecisionInput } from "./return-auto-decision";

const POLICY: DecisionInput["policy"] = {
  withdrawalWindowDays: 14,
  autoApproveMaxAmountOre: 500_000,
  softFlagLargeOrderOre: 300_000,
  historicalReturnsSoftFlag: 3,
  snoozeMaxRetries: 4,
};

const NOW = new Date("2026-05-10T12:00:00Z");

function baseline(): DecisionInput {
  return {
    requestType: "angrerett",
    proposedRefundAmountOre: 49_900,
    customerPhotoPath: null,
    fraudFlagged90d: false,
    fraud90dCount: 0,
    historicalReturnsAllTime: 0,
    orderId: "order-1",
    orderValueOre: 49_900,
    withdrawalDeadline: new Date("2026-05-20T00:00:00Z"),
    hasOpenComplaintOnSameOrder: false,
    shipmentDelivered: true,
    shipmentDeliveredAt: new Date("2026-05-06T12:00:00Z"),
    hasShipment: true,
    snoozeRetryCount: 0,
    subscription: null,
    policy: POLICY,
    now: NOW,
  };
}

test("decideReturn: auto_approve når alle gates passerer", () => {
  const r = decideReturn(baseline());
  assert.equal(r.decision, "auto_approve");
  assert.ok(r.reasons.some((x) => x.code === "all_gates_passed"));
});

test("decideReturn: auto_reject når angrefristen er utløpt", () => {
  const r = decideReturn({ ...baseline(), withdrawalDeadline: new Date("2026-04-01T00:00:00Z") });
  assert.equal(r.decision, "auto_reject");
  assert.equal(r.reasons[0].code, "withdrawal_window_expired");
});

test("decideReturn: snoozed når shipment ikke har delivered enda", () => {
  const r = decideReturn({ ...baseline(), shipmentDelivered: false, snoozeRetryCount: 0 });
  assert.equal(r.decision, "snoozed");
  assert.equal(r.reasons[0].code, "tracking_not_delivered_yet");
});

test("decideReturn: manual_review når snooze er brukt opp", () => {
  const r = decideReturn({ ...baseline(), shipmentDelivered: false, snoozeRetryCount: POLICY.snoozeMaxRetries });
  assert.equal(r.decision, "manual_review");
  assert.equal(r.reasons[0].code, "snooze_exhausted");
});

test("decideReturn: manual_review når shipment ikke finnes", () => {
  const r = decideReturn({ ...baseline(), hasShipment: false, shipmentDelivered: false });
  assert.equal(r.decision, "manual_review");
  assert.equal(r.reasons[0].code, "shipment_missing");
});

test("decideReturn: manual_review for type=reklamasjon", () => {
  const r = decideReturn({ ...baseline(), requestType: "reklamasjon" });
  assert.equal(r.decision, "manual_review");
  assert.equal(r.reasons[0].code, "non_angrerett_request_type");
});

test("decideReturn: manual_review for type=bytt", () => {
  assert.equal(decideReturn({ ...baseline(), requestType: "bytt" }).decision, "manual_review");
});

test("decideReturn: manual_review når kunden er fraud-flagget", () => {
  const r = decideReturn({ ...baseline(), fraudFlagged90d: true, fraud90dCount: 4 });
  assert.equal(r.decision, "manual_review");
  assert.equal(r.reasons[0].code, "fraud_threshold_exceeded");
});

test("decideReturn: manual_review når beløpet overskrider auto-approve-grensen", () => {
  const r = decideReturn({ ...baseline(), proposedRefundAmountOre: 600_000 });
  assert.equal(r.decision, "manual_review");
  assert.equal(r.reasons[0].code, "amount_exceeds_auto_approve");
});

test("decideReturn: manual_review når annen åpen sak finnes på samme ordre", () => {
  const r = decideReturn({ ...baseline(), hasOpenComplaintOnSameOrder: true });
  assert.equal(r.decision, "manual_review");
  assert.equal(r.reasons[0].code, "open_complaint_exists");
});

test("decideReturn: auto_approve når abo-ordren ER første leveranse", () => {
  const r = decideReturn({
    ...baseline(),
    subscription: { id: "sub-1", firstDeliveryOrderId: "order-1" },
  });
  assert.equal(r.decision, "auto_approve");
});

test("decideReturn: auto_reject når abo-ordren IKKE er første leveranse", () => {
  const r = decideReturn({
    ...baseline(),
    subscription: { id: "sub-1", firstDeliveryOrderId: "order-OTHER" },
  });
  assert.equal(r.decision, "auto_reject");
  assert.equal(r.reasons[0].code, "subscription_not_first_delivery");
});

test("decideReturn: manual_review når abo-ordren har ukjent første leveranse", () => {
  const r = decideReturn({
    ...baseline(),
    subscription: { id: "sub-1", firstDeliveryOrderId: null },
  });
  assert.equal(r.decision, "manual_review");
  assert.equal(r.reasons[0].code, "subscription_first_delivery_unknown");
});

test("decideReturn: soft-flagg på stor ordre, men auto_approve hvis under amount-grense", () => {
  const r = decideReturn({ ...baseline(), orderValueOre: 350_000, proposedRefundAmountOre: 350_000 });
  assert.equal(r.decision, "auto_approve");
  assert.ok(r.softFlags.some((x) => x.code === "soft_large_order"));
});

test("decideReturn: soft-flagg på historisk return-teller, men auto_approve", () => {
  const r = decideReturn({ ...baseline(), historicalReturnsAllTime: 5 });
  assert.equal(r.decision, "auto_approve");
  assert.ok(r.softFlags.some((x) => x.code === "soft_historical_returns"));
});
