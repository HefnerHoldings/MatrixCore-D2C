// Task #2336 — Bulk-fjerning fra Klaviyo-liste skal bruke
// `any(email,[…])`-search og bulk DELETE-relationships, ikke
// enkeltkall pr. medlem. Dekker:
//   1) 250-medlems remove-batch ⇒ 3 search-kall (100/100/50) +
//      3 delete-kall (100/100/50)
//   2) Pr.-medlem feilrapportering bevart når en search-batch feiler
//   3) Medlem uten e-post rapporteres som "no_email_for_lookup"
//   4) Medlem som ikke finnes i Klaviyo rapporteres som
//      "klaviyo_profile_not_found"

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { klaviyoAdapter, _klaviyoSleep } from "./klaviyo";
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

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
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
  id: "dest-1",
  type: "klaviyo",
  settings: { listId: "LIST123" },
  credentials: { apiKey: "pk_test" },
} as unknown as CdpDestination;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

beforeEach(() => {
  // no-op
});

describe("klaviyoAdapter.syncDelta — bulk removed", () => {
  it("batcher 250 medlemmer i 3 search-kall (100/100/50) + 3 delete-kall", async () => {
    const removed = Array.from({ length: 250 }, (_, i) => makeMember(i));

    const searchCalls: { count: number }[] = [];
    const deleteCalls: { count: number }[] = [];

    const calls = installFetchMock(async (call) => {
      if (call.url.includes("/api/profiles/?filter=")) {
        // Tell hvor mange e-poster som ble forespurt og returner én
        // profil-rad pr. e-post.
        const decoded = decodeURIComponent(call.url.split("filter=")[1]!.split("&")[0]!);
        const inside = decoded.slice(decoded.indexOf("[") + 1, decoded.lastIndexOf("]"));
        const emails = inside.split(",").map((e) => e.trim().replace(/^"|"$/g, ""));
        searchCalls.push({ count: emails.length });
        return jsonResponse({
          data: emails.map((email) => ({ id: `kl_${email}`, attributes: { email } })),
        });
      }
      if (call.url.includes("/api/lists/") && call.init?.method === "DELETE") {
        const body = JSON.parse(String(call.init.body)) as { data: Array<{ id: string }> };
        deleteCalls.push({ count: body.data.length });
        return new Response(null, { status: 204 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await klaviyoAdapter.syncDelta!(destination, { added: [], removed });

    // 3 search + 3 delete = 6 totalt.
    assert.equal(calls.length, 6, "skal ha 6 HTTP-kall totalt");
    assert.deepEqual(searchCalls.map((c) => c.count), [100, 100, 50]);
    assert.deepEqual(deleteCalls.map((c) => c.count), [100, 100, 50]);

    assert.equal(res.removedSent, 250);
    assert.equal(res.removedFailed, 0);
    assert.equal(res.errors.length, 0);
  });

  it("bevarer pr.-medlem feilrapportering når search-batch feiler", async () => {
    const removed = Array.from({ length: 150 }, (_, i) => makeMember(i));

    let searchIdx = 0;
    installFetchMock(async (call) => {
      if (call.url.includes("/api/profiles/?filter=")) {
        const decoded = decodeURIComponent(call.url.split("filter=")[1]!.split("&")[0]!);
        const inside = decoded.slice(decoded.indexOf("[") + 1, decoded.lastIndexOf("]"));
        const emails = inside.split(",").map((e) => e.trim().replace(/^"|"$/g, ""));
        searchIdx++;
        if (searchIdx === 1) {
          // Første batch (100) feiler med 429.
          return new Response("rate limited", { status: 429 });
        }
        return jsonResponse({
          data: emails.map((email) => ({ id: `kl_${email}`, attributes: { email } })),
        });
      }
      if (call.url.includes("/api/lists/") && call.init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await klaviyoAdapter.syncDelta!(destination, { added: [], removed });

    // 100 medlemmer skal være feilet med klaviyo_search_429,
    // 50 medlemmer skal være sendt OK.
    assert.equal(res.removedSent, 50);
    assert.equal(res.removedFailed, 100);
    const search429 = res.errors.filter((e) => e.message === "klaviyo_search_429");
    assert.equal(search429.length, 100);
    // Pr.-medlem memberId-prefix er bevart.
    for (const e of search429) {
      assert.match(e.memberId, /^removed:p-\d+$/);
    }
  });

  it("respekterer Retry-After ved 429 og prøver batchen på nytt", async () => {
    const removed = Array.from({ length: 50 }, (_, i) => makeMember(i));

    const sleepCalls: number[] = [];
    const originalSleep = _klaviyoSleep.fn;
    _klaviyoSleep.fn = async (ms: number) => {
      sleepCalls.push(ms);
    };

    let searchAttempts = 0;
    const calls = installFetchMock(async (call) => {
      if (call.url.includes("/api/profiles/?filter=")) {
        searchAttempts++;
        if (searchAttempts === 1) {
          return new Response("rate limited", {
            status: 429,
            headers: { "Retry-After": "2" },
          });
        }
        const decoded = decodeURIComponent(call.url.split("filter=")[1]!.split("&")[0]!);
        const inside = decoded.slice(decoded.indexOf("[") + 1, decoded.lastIndexOf("]"));
        const emails = inside.split(",").map((e) => e.trim().replace(/^"|"$/g, ""));
        return jsonResponse({
          data: emails.map((email) => ({ id: `kl_${email}`, attributes: { email } })),
        });
      }
      if (call.url.includes("/api/lists/") && call.init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    try {
      const res = await klaviyoAdapter.syncDelta!(destination, { added: [], removed });

      // 1 search-429 + 1 search-200 + 1 delete = 3 totalt.
      assert.equal(calls.length, 3, "skal ha 1 retry på search og 1 delete");
      assert.equal(searchAttempts, 2);
      assert.deepEqual(sleepCalls, [2000], "skal ha sovet 2s pga Retry-After: 2");
      assert.equal(res.removedSent, 50);
      assert.equal(res.removedFailed, 0);
      assert.equal(res.errors.length, 0);
    } finally {
      _klaviyoSleep.fn = originalSleep;
    }
  });

  it("sync (add) respekterer Retry-After ved 429 og prøver på nytt", async () => {
    // Task #2356 — add-pathen (sync) skal også bruke klaviyoFetch.
    const added = Array.from({ length: 50 }, (_, i) => makeMember(i));

    const sleepCalls: number[] = [];
    const originalSleep = _klaviyoSleep.fn;
    _klaviyoSleep.fn = async (ms: number) => {
      sleepCalls.push(ms);
    };

    let addAttempts = 0;
    const calls = installFetchMock(async (call) => {
      if (call.url.includes("/api/profile-subscription-bulk-create-jobs/")) {
        addAttempts++;
        if (addAttempts === 1) {
          return new Response("rate limited", {
            status: 429,
            headers: { "Retry-After": "3" },
          });
        }
        return new Response(null, { status: 202 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    try {
      const res = await klaviyoAdapter.sync(destination, added);

      assert.equal(calls.length, 2, "skal ha 1 retry på add");
      assert.equal(addAttempts, 2);
      assert.deepEqual(sleepCalls, [3000], "skal ha sovet 3s pga Retry-After: 3");
      assert.equal(res.sent, 50);
      assert.equal(res.failed, 0);
      assert.equal(res.errors.length, 0);
    } finally {
      _klaviyoSleep.fn = originalSleep;
    }
  });

  it("rapporterer no_email_for_lookup og klaviyo_profile_not_found", async () => {
    const removed: AudienceMember[] = [
      makeMember(1, { email: null }),
      makeMember(2),
      makeMember(3),
    ];

    installFetchMock(async (call) => {
      if (call.url.includes("/api/profiles/?filter=")) {
        // Returner kun match for user2 — user3 finnes ikke.
        return jsonResponse({
          data: [{ id: "kl_user2", attributes: { email: "user2@example.com" } }],
        });
      }
      if (call.url.includes("/api/lists/") && call.init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await klaviyoAdapter.syncDelta!(destination, { added: [], removed });

    assert.equal(res.removedSent, 1);
    assert.equal(res.removedFailed, 2);
    const messages = res.errors.map((e) => `${e.memberId}|${e.message}`).sort();
    assert.deepEqual(messages, [
      "removed:p-1|no_email_for_lookup",
      "removed:p-3|klaviyo_profile_not_found",
    ]);
  });
});
