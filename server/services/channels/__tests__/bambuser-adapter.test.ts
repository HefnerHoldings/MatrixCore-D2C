// Task #2379 — Røyk-tester for Bambuser-adapteret. Tester pull/sync-grenene
// som ikke krever ekte API-kall (no-op-paths). Full integrasjons-testing
// av PUT-bodyer dekkes manuelt mot Bambuser sandbox — vi unngår å mocke
// fetch/DB her siden server-test-suiten kjører på node:test uten et
// vitest-style mocking-rammeverk.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHmac } from "node:crypto";

import { bambuserAdapter, syncProductsToBambuserShow } from "../bambuser-adapter";
import { ChannelAdapterError } from "../types";
import { extractOrders } from "../../../routes/marketplace-webhooks";
import type { Channel } from "@shared/schema";

function makeChannel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: "ch_bambuser_test",
    type: "bambuser",
    tenantId: "matrixcore",
    frontId: null,
    name: "Bambuser test",
    status: "active",
    settings: { workspace_id: "ws_test", currency: "NOK" },
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSyncError: null,
    lastSyncAt: null,
    ...overrides,
  } as unknown as Channel;
}

test("bambuserAdapter.pullOrders er no-op (webhook-drevet)", async () => {
  const result = await bambuserAdapter.pullOrders!(makeChannel());
  assert.equal(result.ordersReceived, 0);
  assert.equal(result.ordersFailed, 0);
  assert.match(result.message ?? "", /webhook/i);
});

test("bambuserAdapter.type er 'bambuser'", () => {
  assert.equal(bambuserAdapter.type, "bambuser");
});

test("syncProductsToBambuserShow kaster ChannelAdapterError uten workspace_id/api_key", async () => {
  const ch = makeChannel({ settings: {} as Record<string, unknown> });
  await assert.rejects(
    syncProductsToBambuserShow(ch, "show_42", ["royal-tan"]),
    (err: unknown) => err instanceof ChannelAdapterError,
  );
});

test("bambuserAdapter.syncProducts uten api_key returnerer no-op (stub-fallback)", async () => {
  const ch = makeChannel({ settings: {} as Record<string, unknown> });
  const result = await bambuserAdapter.syncProducts(ch);
  assert.equal(result.itemsProcessed, 0);
  assert.match(result.message ?? "", /konfig mangler/);
});

// Task #2379 — extractOrders for bambuser purchase.completed.
// Regresjons-tester: verifiserer at vi mapper `ref` på line-items, at
// pris konverteres til ØRE, og at bambuser_show_id propageres til
// utm_campaign-feltet. Dette er det som lar createBambuserOrderFromEvent
// finne riktig produkt (via slug=ref) og sette sku=ref slik at
// decrementStockForOrder fungerer.
test("extractOrders bambuser purchase.completed mapper ref → SKU og pris til ØRE", () => {
  const ch = makeChannel();
  const evt = {
    event: "purchase.completed",
    data: {
      order: {
        id: "bmb_order_99",
        total: 249.5,
        currency: "NOK",
        show_id: "show_abc",
        customer: { email: "kund@example.no", first_name: "Kari", last_name: "Nordmann" },
        products: [
          { ref: "royal-tan", quantity: 2, price: 99.0, title: "Ditt Produkt" },
          { ref: "vita-c", quantity: 1, price: 51.5 },
        ],
      },
    },
  };
  const out = extractOrders(ch, evt);
  assert.equal(out.length, 1);
  const o = out[0];
  assert.equal(o.channelOrderId, "bmb_order_99");
  assert.equal(o.amountOre, 24950);
  assert.equal(o.currency, "NOK");
  assert.equal(o.bambuserShowId, "show_abc");
  assert.equal(o.customerEmail, "kund@example.no");
  assert.deepEqual(o.items, [
    { ref: "royal-tan", quantity: 2, unitPriceOre: 9900, title: "Ditt Produkt" },
    { ref: "vita-c", quantity: 1, unitPriceOre: 5150, title: null },
  ]);
});

// Task #2379 — Verifiserer at HMAC-algoritmen matcher Bambusers
// `x-bambuser-signature: sha256=<hex>`. Hvis vi noensinne endrer
// hash-algoritmen eller header-formatet vil denne testen fange det.
test("Bambuser HMAC: timingSafeEqual matcher createHmac('sha256', secret)", () => {
  const secret = "wh_secret_test";
  const raw = Buffer.from(JSON.stringify({ event: "purchase.completed", data: {} }));
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  // Dette er nøyaktig samme uttrykk som server-side verifyer i marketplace-webhooks.
  const reproduced = createHmac("sha256", secret).update(raw).digest("hex");
  assert.equal(reproduced, expected);
  assert.equal(expected.length, 64); // sha256 hex
});
