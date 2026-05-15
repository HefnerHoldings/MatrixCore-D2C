// Task #2327 — TikTok Shop Open Platform.
//
// Auth: app_key + app_secret + access_token + shop_cipher. Hver request
// signeres med HMAC-SHA256 over en sortert query-string + body, header
// `x-tts-access-token`. Region-spesifikt endepunkt
// (`open-api.tiktokglobalshop.com` for global, `open-api-sg`/`-eu` for
// regionale instanser).
//
// Settings: `shop_id`, `shop_cipher`, `region` (`global|sg|eu`).
// Hemmeligheter: `app_key`, `app_secret`, `access_token`, `refresh_token`.

import { createHmac } from "crypto";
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

const REGION_BASE: Record<string, string> = {
  global: "https://open-api.tiktokglobalshop.com",
  eu: "https://open-api-eu.tiktokglobalshop.com",
  sg: "https://open-api-sg.tiktokglobalshop.com",
};

function baseFor(channel: Channel) {
  const region = (settingOrNull(channel, "region") ?? "global").toLowerCase();
  return REGION_BASE[region] ?? REGION_BASE.global;
}

function signRequest(appSecret: string, path: string, params: Record<string, string>, body: string): string {
  // TikTok-signering: app_secret + path + sort(params utenom sign og access_token) + body + app_secret
  const filtered = Object.entries(params).filter(([k]) => k !== "sign" && k !== "access_token").sort(([a], [b]) => a.localeCompare(b));
  const concat = filtered.map(([k, v]) => `${k}${v}`).join("");
  const raw = `${appSecret}${path}${concat}${body}${appSecret}`;
  return createHmac("sha256", appSecret).update(raw).digest("hex");
}

async function getAccessToken(channel: Channel): Promise<string> {
  return getCachedToken(`tiktok:${channel.id}`, async () => {
    const s = await loadSecrets(channel, ["app_key", "app_secret", "refresh_token", "access_token"]);
    if (!s.app_key || !s.app_secret) {
      throw new ChannelAdapterError("missing_credentials", "TikTok Shop mangler app_key/app_secret.", channel.type);
    }
    if (!s.refresh_token && s.access_token) {
      // Ingen refresh-token, returner det manuelt-lagrede access-tokenet.
      return { token: s.access_token, expiresInSeconds: 3600 };
    }
    if (!s.refresh_token) {
      throw new ChannelAdapterError("missing_credentials", "TikTok Shop mangler refresh_token (eller access_token).", channel.type);
    }
    const res = await marketplaceFetch<{ data?: { access_token: string; access_token_expire_in: number; refresh_token?: string } }>(
      `https://auth.tiktok-shops.com/api/v2/token/refresh`,
      { query: { app_key: s.app_key, app_secret: s.app_secret, refresh_token: s.refresh_token, grant_type: "refresh_token" }, channelType: channel.type, operation: "TikTok token refresh" },
    );
    const d = res.data.data;
    if (!d?.access_token) throw new ChannelAdapterError("api_error", "TikTok refresh ga ingen access_token.", channel.type);
    if (d.refresh_token && d.refresh_token !== s.refresh_token) {
      await persistRefreshedSecret(channel, "refresh_token", d.refresh_token);
    }
    await persistRefreshedSecret(channel, "access_token", d.access_token);
    return { token: d.access_token, expiresInSeconds: Math.max(60, d.access_token_expire_in - Math.floor(Date.now() / 1000)) };
  });
}

async function ttFetch<T>(channel: Channel, path: string, opts: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; query?: Record<string, string | number | undefined>; operation: string }): Promise<T> {
  const accessToken = await getAccessToken(channel);
  const appKey = await requireSecret(channel, "app_key");
  const appSecret = await requireSecret(channel, "app_secret");
  const shopCipher = requireSetting(channel, "shop_cipher");
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const queryParams: Record<string, string> = {
    app_key: appKey, timestamp, shop_cipher: shopCipher, version: "202309",
  };
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v === undefined || v === null) continue;
    queryParams[k] = String(v);
  }
  const bodyStr = opts.body !== undefined ? (typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body)) : "";
  const sign = signRequest(appSecret, path, queryParams, bodyStr);
  queryParams.sign = sign;
  const res = await marketplaceFetch<{ code?: number; message?: string; data?: T }>(`${baseFor(channel)}${path}`, {
    method: opts.method, body: bodyStr || undefined, query: queryParams,
    headers: { "x-tts-access-token": accessToken, "Content-Type": "application/json" },
    channelType: channel.type, operation: opts.operation,
  });
  if (res.data.code && res.data.code !== 0) {
    throw new ChannelAdapterError("api_error", `${opts.operation}: ${res.data.message ?? "TikTok-feilkode"} (code=${res.data.code})`, channel.type, res.data);
  }
  return res.data.data as T;
}

async function pushAll(channel: Channel): Promise<SyncResult> {
  const rows = await loadChannelProducts(channel.id);
  let ok = 0; let failed = 0; const errors: Array<{ sku?: string; message: string }> = [];
  for (const r of rows) {
    const sku = r.channelSku ?? r.product.slug;
    const priceOre = r.priceOverrideOre ?? r.product.basePriceOre ?? 0;
    try {
      const body = {
        product_name: r.product.name.slice(0, 255),
        description: (r.product.description ?? r.product.name).slice(0, 10000),
        category_id: r.categoryMapping ?? settingOrNull(channel, "default_category_id"),
        skus: [{
          seller_sku: sku,
          price: { amount: (priceOre / 100).toFixed(2), currency: r.product.currency ?? "USD" },
          inventory: [{ warehouse_id: settingOrNull(channel, "warehouse_id") ?? "default", quantity: settingOrNull(channel, "default_stock") ? Number(settingOrNull(channel, "default_stock")) : 0 }],
        }],
      };
      const productId = r.channelListingId;
      const path = productId ? `/product/202309/products/${productId}/partial_edit` : `/product/202309/products`;
      const result = await ttFetch<{ product_id?: string }>(channel, path, { method: productId ? "POST" : "POST", body, operation: `TikTok product ${productId ? "edit" : "create"} ${sku}` });
      if (result?.product_id) await updateAssignmentListing(r.assignmentId, { channelListingId: result.product_id });
      ok++;
    } catch (err) {
      const msg = err instanceof ChannelAdapterError ? err.userMessage : String(err);
      await updateAssignmentListing(r.assignmentId, { lastError: msg.slice(0, 500) });
      failed++; errors.push({ sku, message: msg });
    }
  }
  if (ok > 0) await markActive(channel);
  return { itemsProcessed: ok, itemsFailed: failed, errors, message: `TikTok Shop: ${ok} produkter (${failed} feilet)` };
}

export const tiktokShopAdapter: ChannelAdapter = {
  type: "tiktok_shop",
  async syncProducts(channel) { return pushAll(channel); },
  async syncInventory(channel) { return pushAll(channel); },
  async syncPrices(channel) { return pushAll(channel); },

  async pullOrders(channel) {
    const since = Math.floor((Date.now() - 24 * 60 * 60 * 1000) / 1000);
    const data = await ttFetch<{ orders?: Array<{ id: string; payment?: { total_amount: string; currency: string }; buyer_email?: string }> }>(
      channel, `/order/202309/orders/search`, { method: "POST", body: { create_time_ge: since }, operation: "TikTok orders search" },
    );
    const orders = data?.orders ?? [];
    let received = 0;
    for (const o of orders) {
      const r = await persistChannelOrder(channel, {
        channelOrderId: o.id,
        amountOre: o.payment?.total_amount ? Math.round(parseFloat(o.payment.total_amount) * 100) : null,
        currency: o.payment?.currency ?? null,
        customerEmail: o.buyer_email ?? null,
        raw: o,
      });
      if (r.inserted) received++;
    }
    await markActive(channel);
    return { ordersReceived: received, ordersFailed: 0, message: `TikTok Shop: ${received} nye ordre` };
  },

  async acknowledgeOrder() { /* ingen separat ack */ },

  async updateFulfillment(channel, channelOrderId, payload) {
    await ttFetch(channel, `/fulfillment/202309/orders/${encodeURIComponent(channelOrderId)}/packages/ship`, {
      method: "POST", operation: "TikTok ship",
      body: { tracking_number: payload.trackingNumber, shipping_provider: payload.carrier ?? "Other" },
    });
  },

  async testConnection(channel) {
    try {
      await getAccessToken(channel);
      const data = await ttFetch<{ shop?: { name?: string } }>(channel, `/authorization/202309/shops`, { operation: "TikTok shops" });
      await markActive(channel);
      return { ok: true, message: `TikTok Shop tilkoblet${data?.shop?.name ? ` (${data.shop.name})` : ""}.` };
    } catch (err) {
      if (err instanceof ChannelAdapterError) return { ok: false, message: err.userMessage };
      throw err;
    }
  },
};
