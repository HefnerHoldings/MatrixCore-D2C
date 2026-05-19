// Task #2876 — Røyk-tester for Etsy Open API v3-adapteret. Dekker:
//   - Adapter-form / type-kontrakt
//   - testConnection-wrapper fanger ChannelAdapterError og returnerer
//     `{ ok: false, message }`
//   - Konfig-validering: pullOrders/updateFulfillment uten `shop_id`
//     skal kaste `missing_config`
//   - marketplaceFetch oversetter HTTP-statuser konsistent for Etsy-URLer
//
// Mønster fra `amazon-adapter.test.ts` (#2457).

import { test } from "node:test";
import { strict as assert } from "node:assert";

import { etsyAdapter } from "../etsy-adapter";
import { marketplaceFetch } from "../marketplace-base";
import { ChannelAdapterError } from "../types";
import type { Channel } from "@shared/schema";

const HAS_DB = !!process.env.DATABASE_URL;

function makeChannel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: "ch_etsy_test",
    type: "etsy",
    tenantId: "matrixcore",
    frontId: null,
    name: "Etsy test",
    status: "active",
    settings: {
      shop_id: "12345",
      shipping_profile_id: "98765",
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

test("etsyAdapter.type er 'etsy'", () => {
  assert.equal(etsyAdapter.type, "etsy");
});

test("etsyAdapter eksponerer alle ChannelAdapter-metodene", () => {
  assert.equal(typeof etsyAdapter.syncProducts, "function");
  assert.equal(typeof etsyAdapter.syncInventory, "function");
  assert.equal(typeof etsyAdapter.syncPrices, "function");
  assert.equal(typeof etsyAdapter.pullOrders, "function");
  assert.equal(typeof etsyAdapter.acknowledgeOrder, "function");
  assert.equal(typeof etsyAdapter.updateFulfillment, "function");
  assert.equal(typeof etsyAdapter.testConnection, "function");
});

// ---------------------------------------------------------------------
// Konfig-validering — requireSetting må kaste tydelig
// ChannelAdapterError, ikke en TypeError.
// ---------------------------------------------------------------------

test("pullOrders uten shop_id i settings → ChannelAdapterError(missing_config)", async () => {
  const ch = makeChannel({ settings: {} as Record<string, unknown> });
  await assert.rejects(
    etsyAdapter.pullOrders(ch),
    (err: unknown) => err instanceof ChannelAdapterError && err.code === "missing_config",
  );
});

test("updateFulfillment uten shop_id → ChannelAdapterError(missing_config)", async () => {
  const ch = makeChannel({ settings: {} as Record<string, unknown> });
  await assert.rejects(
    etsyAdapter.updateFulfillment(ch, "12345", { trackingNumber: "TRK1", carrier: "PostNord" }),
    (err: unknown) => err instanceof ChannelAdapterError && err.code === "missing_config",
  );
});

// ---------------------------------------------------------------------
// testConnection wrapper-kontrakt
// ---------------------------------------------------------------------

test("testConnection uten Etsy-credentials → { ok: false } med tydelig melding", { skip: !HAS_DB }, async () => {
  const ch = makeChannel({ id: `ch_etsy_no_creds_${Date.now()}` });
  const result = await etsyAdapter.testConnection(ch);
  assert.equal(result.ok, false);
  assert.match(result.message, /(credentials|client_id|refresh_token|Etsy)/i);
});

// ---------------------------------------------------------------------
// Feilkode-mapping i marketplaceFetch for Etsy-URLer.
// ---------------------------------------------------------------------

function withStubbedFetch(impl: (url: string, init?: RequestInit) => Promise<Response>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string, init?: RequestInit) => impl(url, init)) as unknown as typeof fetch;
  return () => { globalThis.fetch = original; };
}

test("marketplaceFetch (Etsy): 200 → ok med parsed JSON (receipts happy-path)", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ count: 1, results: [{ receipt_id: 42, grandtotal: { amount: 1500, divisor: 100, currency_code: "USD" }, buyer_email: "a@b.com" }] }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  ));
  try {
    const res = await marketplaceFetch<{ results: Array<{ receipt_id: number }> }>(
      "https://openapi.etsy.com/v3/application/shops/12345/receipts",
      { channelType: "etsy", operation: "Etsy receipts" },
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.results[0].receipt_id, 42);
  } finally {
    restore();
  }
});

test("marketplaceFetch (Etsy): 401 → missing_credentials", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ error: "invalid_token" }),
    { status: 401, headers: { "Content-Type": "application/json" } },
  ));
  try {
    await assert.rejects(
      marketplaceFetch("https://openapi.etsy.com/v3/application/shops/12345", {
        channelType: "etsy", operation: "Etsy shop ping",
      }),
      (err: unknown) => err instanceof ChannelAdapterError
        && err.code === "missing_credentials"
        && err.channelType === "etsy",
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch (Etsy): 429 → rate_limited", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ error: "rate_limit_exceeded" }),
    { status: 429, headers: { "Content-Type": "application/json", "x-rate-limit-remaining": "0" } },
  ));
  try {
    await assert.rejects(
      marketplaceFetch("https://openapi.etsy.com/v3/application/shops/12345/listings", {
        method: "POST", body: {}, channelType: "etsy", operation: "Etsy listing create",
      }),
      (err: unknown) => err instanceof ChannelAdapterError && err.code === "rate_limited",
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch (Etsy): 500 → api_error med operation-merket melding", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ error: "internal_server_error", error_description: "Etsy backend down" }),
    { status: 500, headers: { "Content-Type": "application/json" } },
  ));
  try {
    await assert.rejects(
      marketplaceFetch("https://openapi.etsy.com/v3/application/shops/12345/receipts/9/tracking", {
        method: "POST", body: {}, channelType: "etsy", operation: "Etsy tracking",
      }),
      (err: unknown) => err instanceof ChannelAdapterError
        && err.code === "api_error"
        && /Etsy tracking/.test(err.userMessage)
        && /Etsy backend down|internal_server_error|500/.test(err.userMessage),
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch (Etsy): timeout → api_error med 'timet ut'", async () => {
  const restore = withStubbedFetch(async (_url, init) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      const err = new Error("aborted") as Error & { name: string };
      err.name = "AbortError";
      reject(err);
    });
  }));
  try {
    await assert.rejects(
      marketplaceFetch("https://openapi.etsy.com/v3/application/shops/12345/receipts", {
        channelType: "etsy", operation: "Etsy receipts", timeoutMs: 50,
      }),
      (err: unknown) => err instanceof ChannelAdapterError
        && err.code === "api_error"
        && /timet ut/.test(err.userMessage),
    );
  } finally {
    restore();
  }
});
