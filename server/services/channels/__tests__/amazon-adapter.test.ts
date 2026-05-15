// Task #2457 — Røyk-tester for Amazon SP-API-adapteret. Dekker:
//   - publish-grenen (LWA-token + listings-PUT) via stubbed global.fetch
//   - status-poll (testConnection mot marketplaceParticipations)
//   - feilkode-mapping fra HTTP-status til ChannelAdapterError.code
//     (401 → missing_credentials, 429 → rate_limited, 5xx → api_error)
//
// Tester som krever DB (loadSecrets/loadChannelProducts) skipper når
// DATABASE_URL ikke er satt — samme mønster som de øvrige
// integration-testene under server/.

import { test } from "node:test";
import { strict as assert } from "node:assert";

import { amazonAdapter } from "../amazon-adapter";
import { marketplaceFetch } from "../marketplace-base";
import { ChannelAdapterError } from "../types";
import type { Channel } from "@shared/schema";

const HAS_DB = !!process.env.DATABASE_URL;

function makeChannel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: "ch_amazon_test",
    type: "amazon",
    tenantId: "matrixcore",
    frontId: null,
    name: "Amazon test",
    status: "active",
    settings: {
      seller_id: "A1SELLER",
      marketplace_id: "A28R8C7NBKEWEA",
      region: "eu",
    },
    feedSlug: null,
    feedSigningSecret: null,
    lastSyncAt: null,
    lastSyncError: null,
    createdBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as unknown as Channel;
}

// ---------------------------------------------------------------------
// Adapter-form / type-kontrakt
// ---------------------------------------------------------------------

test("amazonAdapter.type er 'amazon'", () => {
  assert.equal(amazonAdapter.type, "amazon");
});

test("amazonAdapter eksponerer alle ChannelAdapter-metodene", () => {
  assert.equal(typeof amazonAdapter.syncProducts, "function");
  assert.equal(typeof amazonAdapter.syncInventory, "function");
  assert.equal(typeof amazonAdapter.syncPrices, "function");
  assert.equal(typeof amazonAdapter.pullOrders, "function");
  assert.equal(typeof amazonAdapter.acknowledgeOrder, "function");
  assert.equal(typeof amazonAdapter.updateFulfillment, "function");
  assert.equal(typeof amazonAdapter.testConnection, "function");
});

// ---------------------------------------------------------------------
// Konfig-validering: requireSetting/requireSecret må kaste tydelig
// ChannelAdapterError, ikke en TypeError.
// ---------------------------------------------------------------------

test("pullOrders uten marketplace_id i settings → ChannelAdapterError(missing_config)", async () => {
  const ch = makeChannel({ settings: { seller_id: "X" } as Record<string, unknown> });
  await assert.rejects(
    amazonAdapter.pullOrders(ch),
    (err: unknown) => err instanceof ChannelAdapterError && err.code === "missing_config",
  );
});

test("updateFulfillment uten marketplace_id → ChannelAdapterError(missing_config)", async () => {
  const ch = makeChannel({ settings: {} as Record<string, unknown> });
  await assert.rejects(
    amazonAdapter.updateFulfillment(ch, "AMZ-ORDER-1", { trackingNumber: "TRK1", carrier: "PostNord" }),
    (err: unknown) => err instanceof ChannelAdapterError && err.code === "missing_config",
  );
});

// ---------------------------------------------------------------------
// testConnection wrapper-kontrakt: ChannelAdapterError fra getLwaToken
// må fanges og returneres som { ok: false, message } — admin-UI lener
// seg på dette for å vise grønn/rød "Test kobling"-status.
// ---------------------------------------------------------------------

test("testConnection uten LWA-credentials → { ok: false } med credentials-melding", { skip: !HAS_DB }, async () => {
  const ch = makeChannel({ id: `ch_amazon_no_creds_${Date.now()}` });
  const result = await amazonAdapter.testConnection(ch);
  assert.equal(result.ok, false);
  assert.match(result.message, /(credentials|LWA)/i);
});

// ---------------------------------------------------------------------
// Feilkode-mapping i marketplaceFetch — Amazon-adapteret bygger ALL HTTP
// gjennom denne hjelperen, så kontrakten her er publish/status-poll
// sin error-håndterings-kontrakt.
// ---------------------------------------------------------------------

function withStubbedFetch(impl: (url: string, init?: RequestInit) => Promise<Response>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string, init?: RequestInit) => impl(url, init)) as unknown as typeof fetch;
  return () => { globalThis.fetch = original; };
}

test("marketplaceFetch: 200 → ok med parsed JSON (publish happy-path)", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ sku: "SKU-1", status: "ACCEPTED", submissionId: "sub_42" }),
    { status: 200, headers: { "Content-Type": "application/json", "x-ratelimit-remaining": "199" } },
  ));
  try {
    const res = await marketplaceFetch<{ sku: string; status: string; submissionId: string }>(
      "https://sellingpartnerapi-eu.amazon.com/listings/2021-08-01/items/A1SELLER/SKU-1",
      { method: "PUT", body: { foo: "bar" }, channelType: "amazon", operation: "Amazon listings PUT" },
    );
    assert.equal(res.ok, true);
    assert.equal(res.status, 200);
    assert.equal(res.data.submissionId, "sub_42");
    assert.equal(res.rateLimitRemaining, 199);
  } finally {
    restore();
  }
});

test("marketplaceFetch: 401 → ChannelAdapterError(missing_credentials)", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ errors: [{ code: "Unauthorized", message: "Invalid LWA token" }] }),
    { status: 401, headers: { "Content-Type": "application/json" } },
  ));
  try {
    await assert.rejects(
      marketplaceFetch("https://sellingpartnerapi-eu.amazon.com/orders/v0/orders", {
        channelType: "amazon", operation: "Amazon orders list",
      }),
      (err: unknown) => err instanceof ChannelAdapterError
        && err.code === "missing_credentials"
        && err.channelType === "amazon",
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch: 403 → ChannelAdapterError(missing_credentials)", async () => {
  const restore = withStubbedFetch(async () => new Response("Forbidden", { status: 403 }));
  try {
    await assert.rejects(
      marketplaceFetch("https://sellingpartnerapi-eu.amazon.com/sellers/v1/marketplaceParticipations", {
        channelType: "amazon", operation: "Amazon marketplace participations",
      }),
      (err: unknown) => err instanceof ChannelAdapterError && err.code === "missing_credentials",
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch: 429 → ChannelAdapterError(rate_limited)", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ errors: [{ code: "QuotaExceeded" }] }),
    { status: 429, headers: { "Content-Type": "application/json", "x-ratelimit-remaining": "0" } },
  ));
  try {
    await assert.rejects(
      marketplaceFetch("https://sellingpartnerapi-eu.amazon.com/orders/v0/orders", {
        channelType: "amazon", operation: "Amazon orders list",
      }),
      (err: unknown) => err instanceof ChannelAdapterError && err.code === "rate_limited",
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch: 500 → ChannelAdapterError(api_error) med snippet av platform-feilmelding", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ errors: [{ code: "InternalFailure", message: "Backend exploded" }] }),
    { status: 500, headers: { "Content-Type": "application/json" } },
  ));
  try {
    await assert.rejects(
      marketplaceFetch("https://sellingpartnerapi-eu.amazon.com/listings/2021-08-01/items/A1SELLER/SKU-X", {
        method: "PUT", body: {}, channelType: "amazon", operation: "Amazon listings PUT SKU-X",
      }),
      (err: unknown) => {
        if (!(err instanceof ChannelAdapterError)) return false;
        return err.code === "api_error"
          && /Amazon listings PUT SKU-X/.test(err.userMessage)
          && /Backend exploded|InternalFailure|500/.test(err.userMessage);
      },
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch: timeout → ChannelAdapterError(api_error) med 'timet ut'", async () => {
  const restore = withStubbedFetch(async (_url, init) => {
    // Simuler en hengt request — vent til AbortController fyrer.
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const err = new Error("aborted") as Error & { name: string };
        err.name = "AbortError";
        reject(err);
      });
    });
  });
  try {
    await assert.rejects(
      marketplaceFetch("https://sellingpartnerapi-eu.amazon.com/orders/v0/orders", {
        channelType: "amazon", operation: "Amazon orders list", timeoutMs: 50,
      }),
      (err: unknown) => err instanceof ChannelAdapterError
        && err.code === "api_error"
        && /timet ut/.test(err.userMessage),
    );
  } finally {
    restore();
  }
});
