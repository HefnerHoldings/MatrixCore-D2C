// Task #2327 — Etsy Open API v3 (Listings + Receipts).
//
// Auth: OAuth2 (PKCE). Refresh-token byttes mot access-token ved
// `https://api.etsy.com/v3/public/oauth/token`. API-keystring (`api_key`)
// må også sendes som `x-api-key` header.
//
// Settings: `shop_id`, valgfri `shipping_profile_id`. Hemmeligheter:
// `api_key`, `client_id`, `client_secret`, `refresh_token`.

import type { Channel } from "@shared/schema";
import { ChannelAdapterError, type ChannelAdapter, type SyncResult, type PullOrdersResult } from "./types";
import {
  getCachedToken,
  loadChannelProducts,
  loadSecrets,
  marketplaceFetch,
  markActive,
  persistChannelOrder,
  persistRefreshedSecret,
  requireSecret,
  requireSetting,
  settingOrNull,
  updateAssignmentListing,
} from "./marketplace-base";

const BASE = "https://openapi.etsy.com/v3";

async function getEtsyToken(channel: Channel): Promise<string> {
  return getCachedToken(`etsy:${channel.id}`, async () => {
    const s = await loadSecrets(channel, ["client_id", "refresh_token"]);
    if (!s.client_id || !s.refresh_token) {
      throw new ChannelAdapterError("missing_credentials", "Etsy mangler client_id/refresh_token.", channel.type);
    }
    const body = new URLSearchParams({ grant_type: "refresh_token", client_id: s.client_id, refresh_token: s.refresh_token });
    const res = await marketplaceFetch<{ access_token: string; refresh_token?: string; expires_in: number }>(
      "https://api.etsy.com/v3/public/oauth/token",
      { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" }, channelType: channel.type, operation: "Etsy token refresh" },
    );
    // Etsy roterer refresh-token ved fornyelse — persistér det nye.
    if (res.data.refresh_token && res.data.refresh_token !== s.refresh_token) {
      await persistRefreshedSecret(channel, "refresh_token", res.data.refresh_token);
    }
    return { token: res.data.access_token, expiresInSeconds: res.data.expires_in ?? 3600 };
  });
}

async function etsyFetch<T>(channel: Channel, path: string, opts: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; query?: Record<string, string | number | undefined>; operation: string }): Promise<T> {
  const token = await getEtsyToken(channel);
  const apiKey = await requireSecret(channel, "api_key");
  const res = await marketplaceFetch<T>(`${BASE}${path}`, {
    method: opts.method, body: opts.body, query: opts.query,
    headers: { Authorization: `Bearer ${token}`, "x-api-key": apiKey },
    channelType: channel.type, operation: opts.operation,
  });
  return res.data;
}

async function pushAll(channel: Channel): Promise<SyncResult> {
  const shopId = requireSetting(channel, "shop_id");
  const shippingProfileId = settingOrNull(channel, "shipping_profile_id");
  if (!shippingProfileId) {
    throw new ChannelAdapterError("missing_config", "Etsy krever `shipping_profile_id` i kanal-konfig før produkter kan publiseres.", channel.type);
  }
  const rows = await loadChannelProducts(channel.id);
  let ok = 0; let failed = 0; const errors: Array<{ sku?: string; message: string }> = [];
  for (const r of rows) {
    const priceOre = r.priceOverrideOre ?? r.product.basePriceOre ?? 0;
    const sku = r.channelSku ?? r.product.slug;
    try {
      const payload = {
        quantity: settingOrNull(channel, "default_stock") ? Number(settingOrNull(channel, "default_stock")) : 1,
        title: r.product.name.slice(0, 140),
        description: (r.product.description ?? r.product.name).slice(0, 5000),
        price: parseFloat((priceOre / 100).toFixed(2)),
        who_made: settingOrNull(channel, "who_made") ?? "i_did",
        when_made: settingOrNull(channel, "when_made") ?? "made_to_order",
        taxonomy_id: r.categoryMapping ? Number(r.categoryMapping) : undefined,
        shipping_profile_id: Number(shippingProfileId),
        sku: [sku],
      };
      let listingId = r.channelListingId ? Number(r.channelListingId) : null;
      if (listingId) {
        await etsyFetch(channel, `/application/shops/${shopId}/listings/${listingId}`, { method: "PUT", body: payload, operation: `Etsy listing update ${sku}` });
      } else {
        const created = await etsyFetch<{ listing_id: number }>(channel, `/application/shops/${shopId}/listings`, { method: "POST", body: { ...payload, state: "active" }, operation: `Etsy listing create ${sku}` });
        listingId = created.listing_id;
        await updateAssignmentListing(r.assignmentId, { channelListingId: String(listingId) });
      }
      ok++;
    } catch (err) {
      const msg = err instanceof ChannelAdapterError ? err.userMessage : String(err);
      await updateAssignmentListing(r.assignmentId, { lastError: msg.slice(0, 500) });
      failed++; errors.push({ sku, message: msg });
    }
  }
  if (ok > 0) await markActive(channel);
  return { itemsProcessed: ok, itemsFailed: failed, errors, message: `Etsy: ${ok} listings (${failed} feilet)` };
}

export const etsyAdapter: ChannelAdapter = {
  type: "etsy",
  async syncProducts(channel) { return pushAll(channel); },
  async syncInventory(channel) { return pushAll(channel); },
  async syncPrices(channel) { return pushAll(channel); },

  async pullOrders(channel) {
    const shopId = requireSetting(channel, "shop_id");
    const since = Math.floor((Date.now() - 24 * 60 * 60 * 1000) / 1000);
    const data = await etsyFetch<{ results?: Array<{ receipt_id: number; grandtotal?: { amount: number; divisor: number; currency_code: string }; buyer_email?: string }> }>(
      channel, `/application/shops/${shopId}/receipts`, { query: { min_created: since, limit: 100 }, operation: "Etsy receipts" },
    );
    const results = data.results ?? [];
    let received = 0;
    for (const o of results) {
      const amt = o.grandtotal?.amount && o.grandtotal?.divisor ? Math.round((o.grandtotal.amount / o.grandtotal.divisor) * 100) : null;
      const r = await persistChannelOrder(channel, {
        channelOrderId: String(o.receipt_id),
        amountOre: amt,
        currency: o.grandtotal?.currency_code ?? null,
        customerEmail: o.buyer_email ?? null,
        raw: o,
      });
      if (r.inserted) received++;
    }
    await markActive(channel);
    return { ordersReceived: received, ordersFailed: 0, message: `Etsy: ${received} nye ordre` };
  },

  async acknowledgeOrder() { /* ingen ack */ },

  async updateFulfillment(channel, channelOrderId, payload) {
    const shopId = requireSetting(channel, "shop_id");
    await etsyFetch(channel, `/application/shops/${shopId}/receipts/${channelOrderId}/tracking`, {
      method: "POST", operation: "Etsy tracking",
      body: { tracking_code: payload.trackingNumber, carrier_name: payload.carrier ?? "Other", send_bcc: false },
    });
  },

  async testConnection(channel) {
    try {
      const shopId = requireSetting(channel, "shop_id");
      const data = await etsyFetch<{ shop_name?: string }>(channel, `/application/shops/${shopId}`, { operation: "Etsy shop ping" });
      await markActive(channel);
      return { ok: true, message: `Etsy tilkoblet butikken ${data.shop_name ?? shopId}.` };
    } catch (err) {
      if (err instanceof ChannelAdapterError) return { ok: false, message: err.userMessage };
      throw err;
    }
  },
};
