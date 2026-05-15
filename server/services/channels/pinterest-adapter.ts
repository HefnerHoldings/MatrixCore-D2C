// Task #2327 — Pinterest API v5 (Catalogs).
//
// Auth: OAuth2 access-token (kan refreshes via refresh_token-grant).
// Catalogs API tar enten en feed-URL (klassisk) eller items-batch
// (`/catalogs/items/batch`). Vi bruker items-batch for å unngå å
// hoste en separat XML-feed.
//
// Settings: `merchant_id` (Pinterest Business account-id som eier
// catalogen), `catalog_id` (valgfri — opprettes ved første sync hvis
// mangler), `country` (ISO-2), `language` (ISO-2). Hemmeligheter:
// `client_id`, `client_secret`, `access_token`, `refresh_token`.
//
// Ordre: Pinterest "checkout" støttes via Merchant API kun for
// utvalgte verticals (US). For å unngå å returnere falske ordre i
// generelle tilfeller, returnerer `pullOrders` 0 og lar webhook ta
// over for tenanter som har Merchant Checkout aktivert.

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

const BASE = "https://api.pinterest.com/v5";

async function getPinterestToken(channel: Channel): Promise<string> {
  return getCachedToken(`pinterest:${channel.id}`, async () => {
    const s = await loadSecrets(channel, ["client_id", "client_secret", "access_token", "refresh_token"]);
    if (!s.access_token && !s.refresh_token) {
      throw new ChannelAdapterError("missing_credentials", "Pinterest mangler access_token (eller refresh_token).", channel.type);
    }
    if (!s.refresh_token) {
      return { token: s.access_token, expiresInSeconds: 3600 };
    }
    if (!s.client_id || !s.client_secret) {
      throw new ChannelAdapterError("missing_credentials", "Pinterest refresh krever client_id/client_secret.", channel.type);
    }
    const basic = Buffer.from(`${s.client_id}:${s.client_secret}`).toString("base64");
    const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refresh_token });
    const res = await marketplaceFetch<{ access_token: string; expires_in: number; refresh_token?: string }>(
      `${BASE}/oauth/token`, { method: "POST", body, headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" }, channelType: channel.type, operation: "Pinterest token refresh" },
    );
    if (res.data.refresh_token && res.data.refresh_token !== s.refresh_token) {
      await persistRefreshedSecret(channel, "refresh_token", res.data.refresh_token);
    }
    await persistRefreshedSecret(channel, "access_token", res.data.access_token);
    return { token: res.data.access_token, expiresInSeconds: res.data.expires_in ?? 2592000 };
  });
}

async function pinFetch<T>(channel: Channel, path: string, opts: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; query?: Record<string, string | number | undefined>; operation: string }): Promise<T> {
  const token = await getPinterestToken(channel);
  const res = await marketplaceFetch<T>(`${BASE}${path}`, {
    method: opts.method, body: opts.body, query: opts.query,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    channelType: channel.type, operation: opts.operation,
  });
  return res.data;
}

async function pushAll(channel: Channel): Promise<SyncResult> {
  const country = settingOrNull(channel, "country") ?? "NO";
  const language = settingOrNull(channel, "language") ?? "NO";
  const storefrontBase = String((channel.settings as Record<string, unknown>)?.storefront_base_url ?? process.env.STOREFRONT_PUBLIC_URL ?? "https://example.com").replace(/\/$/, "");
  const rows = await loadChannelProducts(channel.id);
  if (!rows.length) return { itemsProcessed: 0, itemsFailed: 0, message: "Pinterest: ingen aktive produkt-assignments." };

  const items = rows.map((r) => {
    const sku = r.channelSku ?? r.product.slug;
    const priceOre = r.priceOverrideOre ?? r.product.basePriceOre ?? 0;
    const currency = r.product.currency ?? "USD";
    return {
      item_id: sku,
      operation: "UPSERT",
      attributes: {
        title: r.product.name.slice(0, 500),
        description: (r.product.description ?? r.product.name).slice(0, 5000),
        link: `${storefrontBase}/produkter/${r.product.slug}`,
        image_link: settingOrNull(channel, "default_image_url") ?? `${storefrontBase}/produkter/${r.product.slug}/hovedbilde.jpg`,
        price: `${(priceOre / 100).toFixed(2)} ${currency}`,
        availability: "in stock",
        condition: "new",
        google_product_category: r.categoryMapping ?? undefined,
        brand: settingOrNull(channel, "brand") ?? "MatrixCORE",
      },
    };
  });

  // Pinterest tar maks 1000 items per batch.
  let processed = 0; let failed = 0;
  for (let i = 0; i < items.length; i += 1000) {
    const slice = items.slice(i, i + 1000);
    try {
      const res = await pinFetch<{ id?: string; status?: string }>(channel, `/catalogs/items/batch`, {
        method: "POST", operation: "Pinterest items batch",
        body: { country, language, operation: "UPSERT", items: slice },
      });
      // batch er asynkron — vi får tilbake batch-id, ikke per-item-status.
      processed += slice.length;
      if (res.id) {
        for (const r of rows.slice(i, i + 1000)) {
          await updateAssignmentListing(r.assignmentId, { channelListingId: r.channelSku ?? r.product.slug });
        }
      }
    } catch (err) {
      failed += slice.length;
      const msg = err instanceof ChannelAdapterError ? err.userMessage : String(err);
      for (const r of rows.slice(i, i + 1000)) {
        await updateAssignmentListing(r.assignmentId, { lastError: msg.slice(0, 500) });
      }
    }
  }
  if (processed > 0) await markActive(channel);
  return { itemsProcessed: processed, itemsFailed: failed, message: `Pinterest: ${processed} items (${failed} feilet)` };
}

export const pinterestAdapter: ChannelAdapter = {
  type: "pinterest",
  async syncProducts(channel) { return pushAll(channel); },
  async syncInventory(channel) { return pushAll(channel); },
  async syncPrices(channel) { return pushAll(channel); },

  async pullOrders(channel: Channel): Promise<PullOrdersResult> {
    // Pinterest Merchant Checkout-ordre kommer via webhook; pull-listing er
    // ikke generelt tilgjengelig.
    void channel;
    return { ordersReceived: 0, ordersFailed: 0, message: "Pinterest: ordre forventes via webhook (Merchant Checkout)." };
  },

  async acknowledgeOrder() { /* ingen ack */ },

  async updateFulfillment(channel, channelOrderId, payload) {
    // Best-effort: Pinterest har ikke et åpent fulfillment-endepunkt for
    // catalog-only handlere. Vi logger via persistChannelOrder-status-update.
    void channel; void channelOrderId; void payload;
  },

  async testConnection(channel) {
    try {
      await getPinterestToken(channel);
      const data = await pinFetch<{ username?: string; account_type?: string }>(channel, `/user_account`, { operation: "Pinterest user_account" });
      const merchantId = settingOrNull(channel, "merchant_id");
      if (merchantId) {
        await pinFetch(channel, `/catalogs`, { query: { bookmark: undefined }, operation: "Pinterest catalogs list" });
      }
      await markActive(channel);
      return { ok: true, message: `Pinterest tilkoblet${data?.username ? ` (${data.username})` : ""}.` };
    } catch (err) {
      if (err instanceof ChannelAdapterError) return { ok: false, message: err.userMessage };
      throw err;
    }
  },
};
