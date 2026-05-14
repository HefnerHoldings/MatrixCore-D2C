// Task #2254 — Tester for `processFrontBrandFallbackWatch`. Bruker
// dependency-injection (`getFronts` + `dispatch` + `now`) for å unngå DB,
// og typed Front-fixtures (ingen `any`-cast).

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import type { Front } from "@shared/schema/fronts";
import {
  processFrontBrandFallbackWatch,
  _resetFrontBrandFallbackStateForTests,
} from "./front-brand-fallback-watch";

interface DispatchCall {
  kind: string;
  entityKey: string;
  title: string;
  link?: string | null;
}

let dispatchCalls: DispatchCall[] = [];

function makeFront(overrides: Partial<Front> = {}): Front {
  const base: Front = {
    id: "front-1",
    slug: "demo",
    name: "Demo Front",
    domain: "demo.example",
    isDefault: false,
    isActive: true,
    isCatchAll: false,
    emailSenderProfileId: null,
    companyProfileId: null,
    trackingProfileId: null,
    paymentMethodId: null,
    termsVersionId: null,
    hostAliases: [],
    provisioning: null,
    alertSettings: null,
    lowStockAlertSettings: null,
    checkoutLastSuccessAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as unknown as Front;
  return { ...base, ...overrides };
}

describe("processFrontBrandFallbackWatch", () => {
  beforeEach(() => {
    dispatchCalls = [];
    _resetFrontBrandFallbackStateForTests();
  });

  it("varsler kun aktive ikke-default fronter uten egen avsender", async () => {
    const fronts: Front[] = [
      makeFront({ id: "default", isDefault: true, emailSenderProfileId: null }),
      makeFront({ id: "no-sender" }),
      makeFront({ id: "has-sender", emailSenderProfileId: "sender-1" }),
      makeFront({ id: "inactive", isActive: false }),
    ];

    const result = await processFrontBrandFallbackWatch({
      getFronts: async () => fronts,
      dispatch: async (params) => {
        dispatchCalls.push(params);
        return { status: "sent" as const, channels: ["email"], errors: [] };
      },
    });

    assert.equal(result.scanned, 1);
    assert.deepEqual(result.dispatched, ["no-sender"]);
    assert.equal(dispatchCalls.length, 1);
    assert.equal(dispatchCalls[0].kind, "front_brand_fallback");
    assert.equal(dispatchCalls[0].entityKey, "no-sender");
    assert.equal(dispatchCalls[0].link, "/admin/_shell/fronts");
  });

  it("throttler samme front på neste tikk innen 24t-vinduet", async () => {
    const fronts = [makeFront({ id: "no-sender" })];
    let calls = 0;
    const dispatch = async (params: DispatchCall) => {
      calls += 1;
      dispatchCalls.push(params);
      return { status: "sent" as const, channels: ["email"], errors: [] };
    };

    // Første kjøring varsler.
    const first = await processFrontBrandFallbackWatch({
      getFronts: async () => fronts,
      dispatch,
      now: () => 1_000,
    });
    assert.deepEqual(first.dispatched, ["no-sender"]);
    assert.equal(calls, 1);

    // Andre kjøring 1 time senere — fortsatt innenfor 24t-vinduet → throttled.
    const second = await processFrontBrandFallbackWatch({
      getFronts: async () => fronts,
      dispatch,
      now: () => 1_000 + 60 * 60 * 1000,
    });
    assert.deepEqual(second.throttled, ["no-sender"]);
    assert.deepEqual(second.dispatched, []);
    assert.equal(calls, 1);

    // Tredje kjøring 25 timer senere — throttle utløpt → varsler igjen.
    const third = await processFrontBrandFallbackWatch({
      getFronts: async () => fronts,
      dispatch,
      now: () => 1_000 + 25 * 60 * 60 * 1000,
    });
    assert.deepEqual(third.dispatched, ["no-sender"]);
    assert.equal(calls, 2);
  });

  it("nullstiller throttle-state når en front får tilbake avsender", async () => {
    const dispatch = async (params: DispatchCall) => {
      dispatchCalls.push(params);
      return { status: "sent" as const, channels: ["email"], errors: [] };
    };

    // Første tikk: front mangler sender, varsles.
    await processFrontBrandFallbackWatch({
      getFronts: async () => [makeFront({ id: "f1" })],
      dispatch,
      now: () => 1_000,
    });

    // Andre tikk: sender koblet → ikke kandidat → state nullstilles.
    await processFrontBrandFallbackWatch({
      getFronts: async () => [makeFront({ id: "f1", emailSenderProfileId: "sender-1" })],
      dispatch,
      now: () => 2_000,
    });

    // Tredje tikk kort tid etter: sender fjernet igjen → varsler umiddelbart.
    const result = await processFrontBrandFallbackWatch({
      getFronts: async () => [makeFront({ id: "f1" })],
      dispatch,
      now: () => 3_000,
    });
    assert.deepEqual(result.dispatched, ["f1"]);
    assert.deepEqual(result.throttled, []);
  });

  it("returnerer skipped når dispatcher dedup'er varselet", async () => {
    const result = await processFrontBrandFallbackWatch({
      getFronts: async () => [makeFront({ id: "no-sender" })],
      dispatch: async () => ({ status: "skipped" as const, channels: [], errors: [] }),
    });

    assert.equal(result.scanned, 1);
    assert.deepEqual(result.dispatched, []);
    assert.deepEqual(result.skipped, ["no-sender"]);
  });

  it("hopper over fronter som er snoozet av drift (Task #2259)", async () => {
    const fronts = [
      makeFront({ id: "snoozed" }),
      makeFront({ id: "active" }),
    ];
    const dispatch = async (params: DispatchCall) => {
      dispatchCalls.push(params);
      return { status: "sent" as const, channels: ["email"], errors: [] };
    };

    const result = await processFrontBrandFallbackWatch({
      getFronts: async () => fronts,
      dispatch,
      isSnoozed: async (kind, entityKey) => kind === "front_brand_fallback" && entityKey === "snoozed",
    });

    assert.equal(result.scanned, 2);
    assert.deepEqual(result.snoozed, ["snoozed"]);
    assert.deepEqual(result.dispatched, ["active"]);
    assert.equal(dispatchCalls.length, 1);
    assert.equal(dispatchCalls[0].entityKey, "active");
  });

  it("snooze-feil skal ikke blokkere dispatch", async () => {
    const result = await processFrontBrandFallbackWatch({
      getFronts: async () => [makeFront({ id: "f1" })],
      dispatch: async (params) => {
        dispatchCalls.push(params);
        return { status: "sent" as const, channels: ["email"], errors: [] };
      },
      isSnoozed: async () => {
        throw new Error("snooze-tabell nede");
      },
    });
    assert.deepEqual(result.dispatched, ["f1"]);
    assert.deepEqual(result.snoozed, []);
  });

  it("kaster ikke når getFronts feiler", async () => {
    const result = await processFrontBrandFallbackWatch({
      getFronts: async () => {
        throw new Error("db down");
      },
    });
    assert.equal(result.scanned, 0);
    assert.deepEqual(result.dispatched, []);
  });
});
