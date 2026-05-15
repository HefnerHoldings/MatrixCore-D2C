// Task #2349 — Mailchimp remove (PATCH til "unsubscribed") går via
// `/3.0/batches`-endepunktet, men store batcher (>500 ops) treffer
// rate-limit. Vi chunker derfor ops i bolker på 500 og teller
// suksess/feil pr. bolk. Testene dekker:
//   1) 600 remove-ops ⇒ 2 batch-kall (500/100)
//   2) 1100 added + 700 removed ⇒ 5 kall (500/500/100 added,
//      500/200 removed)
//   3) Pr.-bolk feilrapportering når én batch feiler

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";

import { mailchimpAdapter } from "./mailchimp";
import type { AudienceMember } from "./types";
import type { CdpDestination } from "@shared/schema";

interface MockCall { url: string; init?: RequestInit }

const originalFetch = globalThis.fetch;

function installFetchMock(handler: (call: MockCall) => Response | Promise<Response>): MockCall[] {
  const calls: MockCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    const call: MockCall = { url, init };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return calls;
}

function makeMember(i: number, overrides: Partial<AudienceMember> = {}): AudienceMember {
  return {
    profileId: `p-${i}`,
    customerId: `c-${i}`,
    email: `user${i}@example.com`,
    phone: null,
    firstName: null,
    lastName: null,
    countryCode: null,
    ...overrides,
  };
}

const destination = {
  id: "dest-mc-1",
  type: "mailchimp",
  settings: { listId: "L1", dataCenter: "us1" },
  credentials: { apiKey: "abc-us1" },
} as unknown as CdpDestination;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("mailchimpAdapter.syncDelta — bulk batches", () => {
  it("chunker 600 remove-ops i 2 batch-kall (500/100)", async () => {
    const removed = Array.from({ length: 600 }, (_, i) => makeMember(i));

    const batchCalls: { count: number; methods: Set<string> }[] = [];
    installFetchMock(async (call) => {
      if (call.url.endsWith("/3.0/batches")) {
        const body = JSON.parse(String(call.init?.body)) as { operations: Array<{ method: string }> };
        const methods = new Set(body.operations.map((op) => op.method));
        batchCalls.push({ count: body.operations.length, methods });
        return new Response(JSON.stringify({ id: "batch-x" }), { status: 200 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await mailchimpAdapter.syncDelta!(destination, { added: [], removed });

    assert.deepEqual(batchCalls.map((c) => c.count), [500, 100]);
    for (const c of batchCalls) {
      assert.deepEqual([...c.methods], ["PATCH"]);
    }
    assert.equal(res.removedSent, 600);
    assert.equal(res.removedFailed, 0);
    assert.equal(res.errors.length, 0);
  });

  it("chunker 1100 added + 700 removed i 5 separate batch-kall", async () => {
    const added = Array.from({ length: 1100 }, (_, i) => makeMember(i));
    const removed = Array.from({ length: 700 }, (_, i) => makeMember(10000 + i));

    const batchCalls: { count: number; method: string }[] = [];
    installFetchMock(async (call) => {
      if (call.url.endsWith("/3.0/batches")) {
        const body = JSON.parse(String(call.init?.body)) as { operations: Array<{ method: string }> };
        batchCalls.push({ count: body.operations.length, method: body.operations[0]!.method });
        return new Response(JSON.stringify({ id: "batch-x" }), { status: 200 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await mailchimpAdapter.syncDelta!(destination, { added, removed });

    // Added kommer først (500/500/100), så removed (500/200).
    assert.deepEqual(batchCalls, [
      { count: 500, method: "PUT" },
      { count: 500, method: "PUT" },
      { count: 100, method: "PUT" },
      { count: 500, method: "PATCH" },
      { count: 200, method: "PATCH" },
    ]);
    assert.equal(res.addedSent, 1100);
    assert.equal(res.removedSent, 700);
    assert.equal(res.addedFailed, 0);
    assert.equal(res.removedFailed, 0);
  });

  it("rapporterer kun feilet bolk, ikke hele settet, når én batch feiler", async () => {
    const removed = Array.from({ length: 600 }, (_, i) => makeMember(i));

    let idx = 0;
    installFetchMock(async (call) => {
      if (call.url.endsWith("/3.0/batches")) {
        idx++;
        if (idx === 1) return new Response("rate limited", { status: 429 });
        return new Response(JSON.stringify({ id: "batch-x" }), { status: 200 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await mailchimpAdapter.syncDelta!(destination, { added: [], removed });

    assert.equal(res.removedSent, 100);
    assert.equal(res.removedFailed, 500);
    assert.equal(res.errors.length, 1);
    assert.match(res.errors[0]!.message, /^mailchimp_429/);
    assert.equal(res.errors[0]!.memberId, "removed");
  });
});
