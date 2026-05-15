// Task #2349 — Brevo remove skal batche store remove-kjøringer i bolker
// på 100 e-poster pr. POST `/contacts/lists/{id}/contacts/remove`-kall
// (Brevos hard-grense er 150) slik at en sletting på flere hundre
// medlemmer ikke ryker på rate-limit eller payload-grense.

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";

import { brevoAdapter } from "./brevo";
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
  id: "dest-brevo-1",
  type: "brevo",
  settings: { listId: 42 },
  credentials: { apiKey: "xkeysib-test" },
} as unknown as CdpDestination;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("brevoAdapter.syncDelta — bulk removed", () => {
  it("batcher 250 medlemmer i 3 remove-kall (100/100/50)", async () => {
    const removed = Array.from({ length: 250 }, (_, i) => makeMember(i));

    const removeCalls: { count: number }[] = [];
    installFetchMock(async (call) => {
      if (call.url.endsWith("/contacts/lists/42/contacts/remove")) {
        const body = JSON.parse(String(call.init?.body)) as { emails: string[] };
        removeCalls.push({ count: body.emails.length });
        return new Response(null, { status: 201 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await brevoAdapter.syncDelta!(destination, { added: [], removed });

    assert.deepEqual(removeCalls.map((c) => c.count), [100, 100, 50]);
    assert.equal(res.removedSent, 250);
    assert.equal(res.removedFailed, 0);
    assert.equal(res.errors.length, 0);
  });

  it("rapporterer kun feilet bolk, ikke hele settet, når én batch feiler", async () => {
    const removed = Array.from({ length: 150 }, (_, i) => makeMember(i));

    let idx = 0;
    installFetchMock(async (call) => {
      if (call.url.endsWith("/contacts/lists/42/contacts/remove")) {
        idx++;
        if (idx === 1) return new Response("rate limited", { status: 429 });
        return new Response(null, { status: 201 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await brevoAdapter.syncDelta!(destination, { added: [], removed });

    assert.equal(res.removedSent, 50);
    assert.equal(res.removedFailed, 100);
    assert.equal(res.errors.length, 1);
    assert.match(res.errors[0]!.message, /^brevo_remove_429/);
  });

  it("medlemmer uten e-post telles som removedFailed, resten batches", async () => {
    const removed: AudienceMember[] = [
      makeMember(1, { email: null }),
      ...Array.from({ length: 120 }, (_, i) => makeMember(i + 2)),
    ];

    const removeCalls: { count: number }[] = [];
    installFetchMock(async (call) => {
      if (call.url.endsWith("/contacts/lists/42/contacts/remove")) {
        const body = JSON.parse(String(call.init?.body)) as { emails: string[] };
        removeCalls.push({ count: body.emails.length });
        return new Response(null, { status: 201 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await brevoAdapter.syncDelta!(destination, { added: [], removed });

    assert.deepEqual(removeCalls.map((c) => c.count), [100, 20]);
    assert.equal(res.removedSent, 120);
    assert.equal(res.removedFailed, 1);
  });
});
