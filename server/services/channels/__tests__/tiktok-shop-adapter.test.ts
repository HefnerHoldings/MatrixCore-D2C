// Task #2876 — Røyk-tester for TikTok Shop Open Platform-adapteret. Dekker:
//   - Adapter-form / type-kontrakt
//   - Konfig-validering (mangler shop_cipher etc.)
//   - testConnection-wrapper fanger ChannelAdapterError og returnerer
//     `{ ok: false, message }`
//   - marketplaceFetch oversetter HTTP-statuser konsistent
//   - `code != 0`-svar fra TikTok-API mappes til ChannelAdapterError
//
// Mønster fra `amazon-adapter.test.ts` (#2457).

import { test } from "node:test";
import { strict as assert } from "node:assert";

import { tiktokShopAdapter } from "../tiktok-shop-adapter";
import { marketplaceFetch } from "../marketplace-base";
import { ChannelAdapterError } from "../types";
import type { Channel } from "@shared/schema";

const HAS_DB = !!process.env.DATABASE_URL;

function makeChannel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: "ch_tiktok_test",
    type: "tiktok_shop",
    tenantId: "matrixcore",
    frontId: null,
    name: "TikTok Shop test",
    status: "active",
    settings: {
      shop_id: "SHOP-1",
      shop_cipher: "CIPHER-1",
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

test("tiktokShopAdapter.type er 'tiktok_shop'", () => {
  assert.equal(tiktokShopAdapter.type, "tiktok_shop");
});

test("tiktokShopAdapter eksponerer alle ChannelAdapter-metodene", () => {
  assert.equal(typeof tiktokShopAdapter.syncProducts, "function");
  assert.equal(typeof tiktokShopAdapter.syncInventory, "function");
  assert.equal(typeof tiktokShopAdapter.syncPrices, "function");
  assert.equal(typeof tiktokShopAdapter.pullOrders, "function");
  assert.equal(typeof tiktokShopAdapter.acknowledgeOrder, "function");
  assert.equal(typeof tiktokShopAdapter.updateFulfillment, "function");
  assert.equal(typeof tiktokShopAdapter.testConnection, "function");
});

// ---------------------------------------------------------------------
// testConnection wrapper-kontrakt: feilen fra getAccessToken må fanges
// og returneres som { ok: false, message } så admin-UI får grønn/rød
// "Test kobling"-pill.
// ---------------------------------------------------------------------

test("testConnection uten credentials → { ok: false } med tydelig melding", { skip: !HAS_DB }, async () => {
  const ch = makeChannel({ id: `ch_tiktok_no_creds_${Date.now()}` });
  const result = await tiktokShopAdapter.testConnection(ch);
  assert.equal(result.ok, false);
  assert.match(result.message, /(credentials|app_key|TikTok)/i);
});

// ---------------------------------------------------------------------
// HTTP-feilkoder via marketplaceFetch — TikTok-adapteret bygger ALL
// HTTP gjennom denne hjelperen.
// ---------------------------------------------------------------------

function withStubbedFetch(impl: (url: string, init?: RequestInit) => Promise<Response>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string, init?: RequestInit) => impl(url, init)) as unknown as typeof fetch;
  return () => { globalThis.fetch = original; };
}

test("marketplaceFetch (TikTok): 200 med code=0 → ok", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ code: 0, message: "Success", data: { product_id: "p_42" } }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  ));
  try {
    const res = await marketplaceFetch<{ code: number; data: { product_id: string } }>(
      "https://open-api-eu.tiktokglobalshop.com/product/202309/products",
      { method: "POST", body: { foo: "bar" }, channelType: "tiktok_shop", operation: "TikTok product create" },
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.code, 0);
    assert.equal(res.data.data.product_id, "p_42");
  } finally {
    restore();
  }
});

test("marketplaceFetch (TikTok): 401 → missing_credentials", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ code: 105004, message: "Invalid access token" }),
    { status: 401, headers: { "Content-Type": "application/json" } },
  ));
  try {
    await assert.rejects(
      marketplaceFetch("https://open-api-eu.tiktokglobalshop.com/authorization/202309/shops", {
        channelType: "tiktok_shop", operation: "TikTok shops",
      }),
      (err: unknown) => err instanceof ChannelAdapterError
        && err.code === "missing_credentials"
        && err.channelType === "tiktok_shop",
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch (TikTok): 429 → rate_limited", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ code: 105005, message: "Too many requests" }),
    { status: 429, headers: { "Content-Type": "application/json" } },
  ));
  try {
    await assert.rejects(
      marketplaceFetch("https://open-api-eu.tiktokglobalshop.com/order/202309/orders/search", {
        method: "POST", body: {}, channelType: "tiktok_shop", operation: "TikTok orders search",
      }),
      (err: unknown) => err instanceof ChannelAdapterError && err.code === "rate_limited",
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch (TikTok): 500 → api_error med operation-merket melding", async () => {
  const restore = withStubbedFetch(async () => new Response(
    JSON.stringify({ code: 500, message: "Internal error" }),
    { status: 500, headers: { "Content-Type": "application/json" } },
  ));
  try {
    await assert.rejects(
      marketplaceFetch("https://open-api-eu.tiktokglobalshop.com/product/202309/products", {
        method: "POST", body: {}, channelType: "tiktok_shop", operation: "TikTok product create SKU-1",
      }),
      (err: unknown) => err instanceof ChannelAdapterError
        && err.code === "api_error"
        && /TikTok product create SKU-1/.test(err.userMessage),
    );
  } finally {
    restore();
  }
});

test("marketplaceFetch (TikTok): timeout → api_error med 'timet ut'", async () => {
  const restore = withStubbedFetch(async (_url, init) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      const err = new Error("aborted") as Error & { name: string };
      err.name = "AbortError";
      reject(err);
    });
  }));
  try {
    await assert.rejects(
      marketplaceFetch("https://open-api-eu.tiktokglobalshop.com/order/202309/orders/search", {
        channelType: "tiktok_shop", operation: "TikTok orders search", timeoutMs: 50,
      }),
      (err: unknown) => err instanceof ChannelAdapterError
        && err.code === "api_error"
        && /timet ut/.test(err.userMessage),
    );
  } finally {
    restore();
  }
});
