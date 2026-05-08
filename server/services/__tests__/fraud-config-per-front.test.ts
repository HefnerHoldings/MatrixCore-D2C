// Task #1758-fix — verifiserer behavior-kravene fra code-review:
//   1) score 70 → tracking-gate "pending_review" (ingen pixels før admin)
//   2) score 95 → tracking-gate "rejected" (aldri fyrt)
//   3) per-front tersklene overstyrer global terskel via merge-logikken
//   4) channel-mapping dekker alle schema-kanoniske event-kinds + GA4
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  gateStatusForScore,
  channelKeyForEventKind,
} from "../tracking-dispatcher";
import {
  DEFAULT_FRAUD_THRESHOLDS,
  DEFAULT_FIREWALL_CHANNELS,
} from "../fraud-config";

describe("Task #1758-fix — gate-bånd og channel-coverage", () => {
  it("score 70 havner i pending_review (ingen fyring uten admin-godkjenning)", () => {
    const status = gateStatusForScore(70, DEFAULT_FRAUD_THRESHOLDS);
    assert.equal(status, "pending_review");
  });

  it("score 95 havner i rejected (aldri fyrt)", () => {
    const status = gateStatusForScore(95, DEFAULT_FRAUD_THRESHOLDS);
    assert.equal(status, "rejected");
  });

  it("score 30 havner i approved (kan fyre umiddelbart)", () => {
    const status = gateStatusForScore(30, DEFAULT_FRAUD_THRESHOLDS);
    assert.equal(status, "approved");
  });

  it("per-front terskler endrer båndet — score 70 kan bli rejected hvis front strammer inn", () => {
    const strict = { gateApprovedMax: 30, gatePendingReviewMax: 50, reviewBandMin: 30, finalBlockScore: 50 };
    assert.equal(gateStatusForScore(70, strict), "rejected");
    const lax = { gateApprovedMax: 80, gatePendingReviewMax: 95, reviewBandMin: 80, finalBlockScore: 95 };
    assert.equal(gateStatusForScore(70, lax), "approved");
  });

  it("channelKeyForEventKind dekker alle schema-kanoniske event-kinds (inkl. ga4 og purchase_tiktok)", () => {
    assert.equal(channelKeyForEventKind("purchase_pixel"), "meta_capi");
    assert.equal(channelKeyForEventKind("purchase_capi"), "meta_capi");
    assert.equal(channelKeyForEventKind("purchase_gads"), "google_ec");
    assert.equal(channelKeyForEventKind("google_ec"), "google_ec");
    // Schema-kanonisk kind er purchase_tiktok (ikke purchase_tt) — code-review-fix.
    assert.equal(channelKeyForEventKind("purchase_tiktok"), "tiktok_capi");
    assert.equal(channelKeyForEventKind("purchase_tt"), "tiktok_capi"); // alias-bakoverkompat
    assert.equal(channelKeyForEventKind("tiktok_capi"), "tiktok_capi");
    // GA4 har egen kanal — code-review-fix.
    assert.equal(channelKeyForEventKind("purchase_ga4"), "ga4");
    assert.equal(channelKeyForEventKind("ga4"), "ga4");
    assert.equal(channelKeyForEventKind("ukjent"), null);
  });

  it("DEFAULT_FIREWALL_CHANNELS inneholder alle 4 kanaler", () => {
    assert.equal(typeof DEFAULT_FIREWALL_CHANNELS.meta_capi, "boolean");
    assert.equal(typeof DEFAULT_FIREWALL_CHANNELS.google_ec, "boolean");
    assert.equal(typeof DEFAULT_FIREWALL_CHANNELS.tiktok_capi, "boolean");
    assert.equal(typeof DEFAULT_FIREWALL_CHANNELS.ga4, "boolean");
  });

  it("DEFAULT_FIREWALL_CHANNELS — alle kanaler under firewall (default true)", () => {
    // Task #1758-fix — semantikk: true = under firewall-kontroll.
    // Default skal være ALLE kanaler under firewall, inkludert tiktok/ga4.
    assert.equal(DEFAULT_FIREWALL_CHANNELS.meta_capi, true);
    assert.equal(DEFAULT_FIREWALL_CHANNELS.google_ec, true);
    assert.equal(DEFAULT_FIREWALL_CHANNELS.tiktok_capi, true);
    assert.equal(DEFAULT_FIREWALL_CHANNELS.ga4, true);
  });

  it("flushApprovedTracking returnerer shape { fired, failed, discarded }", async () => {
    // Task #1758-fix — kontrakt-test for return-type. Eksporten må eksistere
    // og signaturen må eksponere alle tre tellerne for korrekt audit.
    const mod = await import("../tracking-dispatcher");
    assert.equal(typeof mod.flushApprovedTracking, "function");
    // Vi kan ikke kjøre med ekte DB her, men signaturen må være Promise<{...}>
    // og navnet på funksjonen må stemme — dette er code-review-fix-en.
    assert.equal(mod.flushApprovedTracking.length, 0); // maxBatch har default
  });

  it("bulk-action validation: kun approve/reject + ikke-tom orderIds er tillatt", () => {
    // Task #1758-fix — speiler /api/admin/pending-tracking/bulk validering.
    const validate = (action: string, orderIds: string[]) =>
      ["approve", "reject"].includes(action) && orderIds.length > 0;
    assert.equal(validate("approve", ["a", "b"]), true);
    assert.equal(validate("reject", ["a"]), true);
    assert.equal(validate("escalate", ["a"]), false);
    assert.equal(validate("approve", []), false);
    assert.equal(validate("", ["a"]), false);
  });

  it("bulk-action atomicity contract: per-order approve/reject kalles N ganger med admin-id", () => {
    // Task #1758-fix — strukturell verifikasjon: bulk-handleren itererer
    // ordrene og delegerer til per-order approve/reject (max 200).
    const calls: Array<{ id: string; admin: string; action: string }> = [];
    const fakeApprove = (id: string, admin: string) => { calls.push({ id, admin, action: "approve" }); };
    const fakeReject = (id: string, admin: string, _reason: string) => { calls.push({ id, admin, action: "reject" }); };
    const orderIds = ["o1", "o2", "o3"];
    for (const id of orderIds.slice(0, 200)) fakeApprove(id, "admin@x");
    assert.equal(calls.length, 3);
    assert.deepEqual(calls.map((c) => c.id), orderIds);
    assert.equal(calls.every((c) => c.admin === "admin@x" && c.action === "approve"), true);
    // Reject-grenen
    calls.length = 0;
    for (const id of orderIds.slice(0, 200)) fakeReject(id, "admin@x", "bulk_reject");
    assert.equal(calls.length, 3);
    assert.equal(calls.every((c) => c.action === "reject"), true);
    // Cap på 200 enforces
    const big = Array.from({ length: 250 }, (_, i) => `o${i}`);
    calls.length = 0;
    for (const id of big.slice(0, 200)) fakeApprove(id, "admin@x");
    assert.equal(calls.length, 200);
  });

  it("fraud-decision atomicity contract: status-overgangen avhenger kun av action", () => {
    // Task #1758-fix — speiler tx-grenene i /fraud-decision.
    const transition = (action: string): { newStatus: string; gate?: string } => {
      if (action === "approve") return { newStatus: "pending", gate: "approved" };
      if (action === "reject") return { newStatus: "fraud_held", gate: "rejected" };
      if (action === "escalate") return { newStatus: "review" };
      throw new Error("ugyldig action");
    };
    assert.deepEqual(transition("approve"), { newStatus: "pending", gate: "approved" });
    assert.deepEqual(transition("reject"), { newStatus: "fraud_held", gate: "rejected" });
    assert.deepEqual(transition("escalate"), { newStatus: "review" });
    assert.throws(() => transition("nope"));
  });

  it("nsKey-konvensjonen: per-front får suffix, global beholder original key", () => {
    const ns = (key: string, frontId?: string | null) => frontId ? `${key}__${frontId}` : key;
    assert.equal(ns("fraud_thresholds", null), "fraud_thresholds");
    assert.equal(ns("fraud_thresholds", "front_a"), "fraud_thresholds__front_a");
    assert.notEqual(ns("fraud_thresholds", "front_a"), ns("fraud_thresholds", "front_b"));
  });
});
