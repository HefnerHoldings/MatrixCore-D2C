// Task #2349 — Mailchimp remove (PATCH til "unsubscribed") går via
// `/3.0/batches`-endepunktet, men store batcher (>500 ops) treffer
// rate-limit. Vi chunker derfor ops i bolker på 500 og teller
// suksess/feil pr. bolk.
//
// Task #2358 — `/3.0/batches` er asynkron, så vi poller batch-status
// til den er `finished` og henter `response_body_url` for å mappe
// per-op-feil tilbake til `addedFailed`/`removedFailed` + `errors`.
//
// Testene dekker:
//   1) 600 remove-ops ⇒ 2 batch-kall (500/100), begge "finished" uten feil
//   2) 1100 added + 700 removed ⇒ 5 POST-kall (500/500/100 added,
//      500/200 removed), alle "finished"
//   3) Pr.-bolk feilrapportering når én batch-POST feiler
//   4) Delvis suksess: én batch er "finished" med
//      `errored_operations > 0`; per-op-feil hentes fra
//      `response_body_url` og mappes tilbake til riktig memberId

import { describe, it, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
// @ts-expect-error — tar-stream har ingen typer.
import tarStream from "tar-stream";

import {
  mailchimpAdapter,
  __setMailchimpBatchPollingForTesting,
} from "./mailchimp";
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

function finishedBatchResponse(id: string, total: number, errored = 0, responseBodyUrl?: string): Response {
  return new Response(
    JSON.stringify({
      id,
      status: "finished",
      total_operations: total,
      finished_operations: total,
      errored_operations: errored,
      ...(responseBodyUrl ? { response_body_url: responseBodyUrl } : {}),
    }),
    { status: 200 },
  );
}

async function makeBatchResponseTarGz(results: unknown[]): Promise<Buffer> {
  const pack = tarStream.pack();
  pack.entry({ name: "results.json" }, JSON.stringify(results));
  pack.finalize();
  const chunks: Buffer[] = [];
  for await (const c of pack as AsyncIterable<Buffer>) chunks.push(c);
  return zlib.gzipSync(Buffer.concat(chunks));
}

beforeEach(() => {
  __setMailchimpBatchPollingForTesting({
    initialDelayMs: 1,
    maxDelayMs: 1,
    timeoutMs: 5_000,
  });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  __setMailchimpBatchPollingForTesting(null);
});

describe("mailchimpAdapter.syncDelta — bulk batches", () => {
  it("chunker 600 remove-ops i 2 batch-kall (500/100)", async () => {
    const removed = Array.from({ length: 600 }, (_, i) => makeMember(i));

    const batchCalls: { count: number; methods: Set<string> }[] = [];
    let nextBatchId = 0;
    installFetchMock(async (call) => {
      const isPost = (call.init?.method ?? "GET").toUpperCase() === "POST";
      if (call.url.endsWith("/3.0/batches") && isPost) {
        const body = JSON.parse(String(call.init?.body)) as { operations: Array<{ method: string }> };
        const methods = new Set(body.operations.map((op) => op.method));
        batchCalls.push({ count: body.operations.length, methods });
        return new Response(JSON.stringify({ id: `batch-${++nextBatchId}` }), { status: 200 });
      }
      const m = call.url.match(/\/3\.0\/batches\/([^/?]+)$/);
      if (m) return finishedBatchResponse(m[1]!, 0, 0);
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
    let nextBatchId = 0;
    installFetchMock(async (call) => {
      const isPost = (call.init?.method ?? "GET").toUpperCase() === "POST";
      if (call.url.endsWith("/3.0/batches") && isPost) {
        const body = JSON.parse(String(call.init?.body)) as { operations: Array<{ method: string }> };
        batchCalls.push({ count: body.operations.length, method: body.operations[0]!.method });
        return new Response(JSON.stringify({ id: `batch-${++nextBatchId}` }), { status: 200 });
      }
      const m = call.url.match(/\/3\.0\/batches\/([^/?]+)$/);
      if (m) return finishedBatchResponse(m[1]!, 0, 0);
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

    let postIdx = 0;
    let nextBatchId = 0;
    installFetchMock(async (call) => {
      const isPost = (call.init?.method ?? "GET").toUpperCase() === "POST";
      if (call.url.endsWith("/3.0/batches") && isPost) {
        postIdx++;
        if (postIdx === 1) return new Response("rate limited", { status: 429 });
        return new Response(JSON.stringify({ id: `batch-${++nextBatchId}` }), { status: 200 });
      }
      const m = call.url.match(/\/3\.0\/batches\/([^/?]+)$/);
      if (m) return finishedBatchResponse(m[1]!, 0, 0);
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await mailchimpAdapter.syncDelta!(destination, { added: [], removed });

    assert.equal(res.removedSent, 100);
    assert.equal(res.removedFailed, 500);
    assert.equal(res.errors.length, 1);
    assert.match(res.errors[0]!.message, /^mailchimp_429/);
    assert.equal(res.errors[0]!.memberId, "removed");
  });

  it("mapper per-op-feil fra response_body_url ved delvis suksess", async () => {
    const removed = [makeMember(0), makeMember(1), makeMember(2)];
    const responseBodyUrl = "https://mailchimp-batch-results.example.com/batch-x.tar.gz";

    // Mailchimp svarer med 204 No Content for vellykkede unsubscribes
    // og 404 hvis e-posten ikke finnes i lista. operation_id matcher
    // det adapteren genererer (`rm:${index}`).
    const tarGz = await makeBatchResponseTarGz([
      { status_code: 204, operation_id: "rm:0", response: "" },
      {
        status_code: 404,
        operation_id: "rm:1",
        response: JSON.stringify({ title: "Resource Not Found", detail: "ikke i lista" }),
      },
      { status_code: 204, operation_id: "rm:2", response: "" },
    ]);

    let getCalls = 0;
    installFetchMock(async (call) => {
      const isPost = (call.init?.method ?? "GET").toUpperCase() === "POST";
      if (call.url.endsWith("/3.0/batches") && isPost) {
        return new Response(JSON.stringify({ id: "batch-x" }), { status: 200 });
      }
      if (call.url.endsWith("/3.0/batches/batch-x")) {
        getCalls++;
        if (getCalls < 2) {
          return new Response(
            JSON.stringify({
              id: "batch-x",
              status: "started",
              total_operations: 3,
              finished_operations: 1,
              errored_operations: 0,
            }),
            { status: 200 },
          );
        }
        return finishedBatchResponse("batch-x", 3, 1, responseBodyUrl);
      }
      if (call.url === responseBodyUrl) {
        return new Response(tarGz, { status: 200 });
      }
      throw new Error(`uventet kall: ${call.url}`);
    });

    const res = await mailchimpAdapter.syncDelta!(destination, { added: [], removed });

    assert.equal(res.removedSent, 2);
    assert.equal(res.removedFailed, 1);
    assert.equal(res.addedSent, 0);
    assert.equal(res.addedFailed, 0);
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0]!.memberId, "p-1");
    assert.match(res.errors[0]!.message, /^mailchimp_404/);
    assert.match(res.errors[0]!.message, /Resource Not Found|ikke i lista/);
    // Vi skal faktisk ha pollet (minst to GETs før finished).
    assert.ok(getCalls >= 2, `forventet >=2 GET-kall, fikk ${getCalls}`);
  });
});
