// Task #2327 — eBay Sell APIs (Inventory + Fulfillment).
//
// Auth: OAuth user-token. `refresh_token` byttes mot `access_token` ved
// `https://api.ebay.com/identity/v1/oauth2/token` med Basic-auth
// (client_id:client_secret). Sandbox-endepunkt brukes når
// `sandbox=true` i settings.
//
// Settings: `marketplace_id` (f.eks. `EBAY_NO`, `EBAY_DE`), `fulfillment_policy_id`,
// `payment_policy_id`, `return_policy_id`, `merchant_location_key`,
// `sandbox?: boolean`. Hemmeligheter: `client_id`, `client_secret`,
// `refresh_token`.

import type { Channel } from "@shared/schema";
import { ChannelAdapterError, type ChannelAdapter, type SyncResult, type PullOrdersResult } from "./types";
import {
  getCachedToken,
  loadChannelProducts,
  loadSecrets,
  marketplaceFetch,
  markActive,
  persistChannelOrder,
  requireSetting,
  settingOrNull,
  updateAssignmentListing,
} from "./marketplace-base";

function endpointFor(channel: Channel) {
  const sandbox = settingOrNull(channel, "sandbox") === "true" || (channel.settings as Record<string, unknown>)?.sandbox === true;
  return {
    api: sandbox ? "https://api.sandbox.ebay.com" : "https://api.ebay.com",
    auth: sandbox ? "https://api.sandbox.ebay.com/identity/v1/oauth2/token" : "https://api.ebay.com/identity/v1/oauth2/token",
  };
}

async function getEbayToken(channel: Channel): Promise<string> {
  return getCachedToken(`ebay:${channel.id}`, async () => {
    const s = await loadSecrets(channel, ["client_id", "client_secret", "refresh_token"]);
    if (!s.client_id || !s.client_secret || !s.refresh_token) {
      throw new ChannelAdapterError("missing_credentials", "eBay mangler client_id/client_secret/refresh_token.", channel.type);
    }
    const ep = endpointFor(channel);
    const basic = Buffer.from(`${s.client_id}:${s.client_secret}`).toString("base64");
    const scope = settingOrNull(channel, "oauth_scope") ?? "https://api.ebay.com/oauth/api_scope/sell.inventory https://api.ebay.com/oauth/api_scope/sell.fulfillment";
    const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refresh_token, scope });
    const res = await marketplaceFetch<{ access_token: string; expires_in: number }>(ep.auth, {
      method: "POST", body, headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      channelType: channel.type, operation: "eBay token refresh",
    });
    return { token: res.data.access_token, expiresInSeconds: res.data.expires_in ?? 7200 };
  });
}

async function ebayFetch<T>(channel: Channel, path: string, opts: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; query?: Record<string, string | number | undefined>; operation: string }): Promise<T> {
  const token = await getEbayToken(channel);
  const marketplace = requireSetting(channel, "marketplace_id");
  const ep = endpointFor(channel);
  const res = await marketplaceFetch<T>(`${ep.api}${path}`, {
    method: opts.method, body: opts.body, query: opts.query,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-EBAY-C-MARKETPLACE-ID": marketplace, "Content-Language": settingOrNull(channel, "content_language") ?? "no-NO" },
    channelType: channel.type, operation: opts.operation,
  });
  return res.data;
}

async function pushAll(channel: Channel): Promise<SyncResult> {
  const rows = await loadChannelProducts(channel.id);
  const fulfillmentPolicyId = settingOrNull(channel, "fulfillment_policy_id");
  const paymentPolicyId = settingOrNull(channel, "payment_policy_id");
  const returnPolicyId = settingOrNull(channel, "return_policy_id");
  const locationKey = settingOrNull(channel, "merchant_location_key") ?? "default";
  let ok = 0; let failed = 0; const errors: Array<{ sku?: string; message: string }> = [];

  for (const r of rows) {
    const sku = r.channelSku ?? r.product.slug;
    const priceOre = r.priceOverrideOre ?? r.product.basePriceOre ?? 0;
    const currency = r.product.currency ?? "NOK";
    try {
      // 1) Upsert inventory item (lager + beskrivelse).
      await ebayFetch(channel, `/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`, {
        method: "PUT", operation: `eBay inventory_item PUT ${sku}`,
        body: {
          availability: { shipToLocationAvailability: { quantity: settingOrNull(channel, "default_stock") ? Number(settingOrNull(channel, "default_stock")) : 0 } },
          condition: "NEW",
          product: { title: r.product.name.slice(0, 80), description: (r.product.description ?? r.product.name).slice(0, 4000), aspects: { Brand: [settingOrNull(channel, "brand") ?? "MatrixCORE"] } },
        },
      });

      // 2) Publish offer hvis policy-id-er er satt.
      if (fulfillmentPolicyId && paymentPolicyId && returnPolicyId) {
        const offerBody = {
          sku, marketplaceId: requireSetting(channel, "marketplace_id"), format: "FIXED_PRICE",
          availableQuantity: settingOrNull(channel, "default_stock") ? Number(settingOrNull(channel, "default_stock")) : 0,
          categoryId: r.categoryMapping ?? settingOrNull(channel, "default_category_id"),
          listingDescription: (r.product.description ?? r.product.name).slice(0, 4000),
          listingPolicies: { fulfillmentPolicyId, paymentPolicyId, returnPolicyId },
          merchantLocationKey: locationKey,
          pricingSummary: { price: { value: (priceOre / 100).toFixed(2), currency } },
        };
        const offer = await ebayFetch<{ offerId?: string }>(channel, `/sell/inventory/v1/offer`, { method: "POST", body: offerBody, operation: `eBay offer create ${sku}` }).catch(async () => {
          // Hvis offer allerede finnes — finn og oppdater.
          const list = await ebayFetch<{ offers?: Array<{ offerId: string }> }>(channel, `/sell/inventory/v1/offer`, { query: { sku }, operation: `eBay offer list ${sku}` });
          const existing = list.offers?.[0];
          if (!existing) throw new ChannelAdapterError("api_error", `Klarte ikke opprette eller finne eBay-offer for ${sku}`, channel.type);
          await ebayFetch(channel, `/sell/inventory/v1/offer/${existing.offerId}`, { method: "PUT", body: offerBody, operation: `eBay offer update ${sku}` });
          return { offerId: existing.offerId };
        });
        if (offer.offerId) {
          const pub = await ebayFetch<{ listingId?: string }>(channel, `/sell/inventory/v1/offer/${offer.offerId}/publish`, { method: "POST", operation: `eBay offer publish ${sku}` });
          await updateAssignmentListing(r.assignmentId, { channelListingId: pub.listingId ?? offer.offerId });
        }
      } else {
        await updateAssignmentListing(r.assignmentId, { channelListingId: sku });
      }
      ok++;
    } catch (err) {
      const msg = err instanceof ChannelAdapterError ? err.userMessage : String(err);
      await updateAssignmentListing(r.assignmentId, { lastError: msg.slice(0, 500) });
      failed++; errors.push({ sku, message: msg });
    }
  }
  if (ok > 0) await markActive(channel);
  return { itemsProcessed: ok, itemsFailed: failed, errors, message: `eBay: ${ok} listings publisert (${failed} feilet)` };
}

export const ebayAdapter: ChannelAdapter = {
  type: "ebay",
  async syncProducts(channel) { return pushAll(channel); },
  async syncInventory(channel) { return pushAll(channel); },
  async syncPrices(channel) { return pushAll(channel); },

  async pullOrders(channel) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const data = await ebayFetch<{ orders?: Array<{ orderId: string; pricingSummary?: { total?: { value?: string; currency?: string } }; buyer?: { username?: string; taxAddress?: { stateOrProvince?: string } } }> }>(
      channel, `/sell/fulfillment/v1/order`, { query: { filter: `lastmodifieddate:[${since}..]`, limit: 100 }, operation: "eBay orders" },
    );
    const orders = data.orders ?? [];
    let received = 0;
    for (const o of orders) {
      const r = await persistChannelOrder(channel, {
        channelOrderId: o.orderId,
        amountOre: o.pricingSummary?.total?.value ? Math.round(parseFloat(o.pricingSummary.total.value) * 100) : null,
        currency: o.pricingSummary?.total?.currency ?? null,
        customerEmail: null, // eBay deler ikke email direkte; krever Restricted Data Token.
        raw: o,
      });
      if (r.inserted) received++;
    }
    await markActive(channel);
    return { ordersReceived: received, ordersFailed: 0, message: `eBay: ${received} nye ordre` };
  },

  async acknowledgeOrder() { /* eBay krever ingen eksplisitt ack utover fulfillment */ },

  async updateFulfillment(channel, channelOrderId, payload) {
    await ebayFetch(channel, `/sell/fulfillment/v1/order/${encodeURIComponent(channelOrderId)}/shipping_fulfillment`, {
      method: "POST", operation: "eBay shipping_fulfillment",
      body: { lineItems: [], trackingNumber: payload.trackingNumber, shippingCarrierCode: payload.carrier ?? "Other", shippedDate: (payload.shippedAt ?? new Date()).toISOString() },
    });
  },

  async testConnection(channel) {
    try {
      await getEbayToken(channel);
      await ebayFetch(channel, `/sell/account/v1/privilege`, { operation: "eBay account privilege" });
      await markActive(channel);
      return { ok: true, message: "eBay tilkoblet og kontoen kan selge." };
    } catch (err) {
      if (err instanceof ChannelAdapterError) return { ok: false, message: err.userMessage };
      throw err;
    }
  },
};
