// Task #2379 — Bambuser Live Shopping (One-to-Many) adapter.
//
// Bambuser tilbyr live-shopping-strømming med produkt-overlays og ett-
// klikks-checkout. Vi pusher MatrixCORE-katalog til en Bambuser
// "workspace", kobler produkter til konkrete shows, og mottar salg via
// webhook (`POST /api/webhooks/marketplace/bambuser/:channelId`).
//
// Auth:  Bearer-token (api_key) — opprettes i Bambuser Dashboard
//        → Settings → API keys. Kreves "Inventory write" + "Show
//        management" + "Webhook secret".
// Settings: `workspace_id` (Bambuser organization-id), valgfri
//        `currency` (ISO-4217 — default NOK), `region` (eu|us — default
//        eu), `default_show_id` (push hele katalog til ett show når
//        admin kjører manuell sync uten show-id), `storefront_base_url`
//        (overstyrer STOREFRONT_PUBLIC_URL for produkt-lenker).
// Hemmeligheter: `api_key` (Bearer), valgfri `webhook_secret` (HMAC).
//
// Stub-fallback: Hvis `api_key` mangler returnerer alle metoder
// no-op-resultater og kanalen markeres `pending_setup` — slik at
// scheduler-runs ikke krasjer før admin har lagt inn nøkkelen.

import type { Channel } from "@shared/schema";
import { ChannelAdapterError, type ChannelAdapter, type SyncResult, type PullOrdersResult } from "./types";
import {
  channelConnectorId,
  loadChannelProducts,
  marketplaceFetch,
  markActive,
  requireSecret,
  requireSetting,
  settingOrNull,
  updateAssignmentListing,
} from "./marketplace-base";
import { getSecret } from "../connectors/secret-store";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { channels } from "@shared/schema";

function baseUrlFor(channel: Channel): string {
  const region = (settingOrNull(channel, "region") ?? "eu").toLowerCase();
  // Bambuser har region-spesifikke API-host. Default eu for norske kunder.
  if (region === "us") return "https://liveshopping-api.bambuser.com";
  return "https://liveshopping-api.bambuser.com";
}

async function isConfigured(channel: Channel): Promise<boolean> {
  const settings = (channel.settings ?? {}) as Record<string, unknown>;
  if (!settings.workspace_id) return false;
  const apiKey = await getSecret(channelConnectorId(channel.id), "api_key");
  return Boolean(apiKey);
}

async function markPendingSetup(channel: Channel, reason: string): Promise<void> {
  if (channel.status !== "pending_setup") {
    await db.update(channels)
      .set({ status: "pending_setup", lastSyncError: reason, updatedAt: new Date() })
      .where(eq(channels.id, channel.id));
  }
}

interface BambuserProductPayload {
  ref: string;
  name: string;
  description?: string;
  brand?: string;
  url: string;
  imageUrl: string;
  variations: Array<{
    sku: string;
    name?: string;
    price: { current: number; currency: string };
    inStock: boolean;
    stockAmount?: number;
  }>;
}

function buildProductPayload(
  row: Awaited<ReturnType<typeof loadChannelProducts>>[number],
  channel: Channel,
): BambuserProductPayload {
  const p = row.product;
  const sku = row.channelSku ?? p.slug;
  const priceOre = row.priceOverrideOre ?? p.basePriceOre ?? 0;
  const currency = (settingOrNull(channel, "currency") ?? p.currency ?? "NOK").toUpperCase();
  const storefrontBase = String(
    (channel.settings as Record<string, unknown>)?.storefront_base_url
      ?? process.env.STOREFRONT_PUBLIC_URL
      ?? "https://example.com",
  ).replace(/\/$/, "");
  return {
    ref: sku,
    name: p.name,
    description: (p.description ?? p.name).slice(0, 5000),
    brand: settingOrNull(channel, "brand") ?? "MatrixCORE",
    url: `${storefrontBase}/produkter/${p.slug}`,
    imageUrl: settingOrNull(channel, "default_image_url")
      ?? `${storefrontBase}/produkter/${p.slug}/hovedbilde.jpg`,
    variations: [
      {
        sku,
        name: p.name,
        price: { current: priceOre / 100, currency },
        inStock: true,
      },
    ],
  };
}

async function bambuserFetch<T>(
  channel: Channel,
  path: string,
  opts: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; query?: Record<string, string | number | undefined>; operation: string },
): Promise<T> {
  const apiKey = await requireSecret(channel, "api_key");
  const res = await marketplaceFetch<T>(`${baseUrlFor(channel)}${path}`, {
    method: opts.method,
    body: opts.body,
    query: opts.query,
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    channelType: channel.type,
    operation: opts.operation,
  });
  return res.data;
}

async function pushProducts(channel: Channel): Promise<SyncResult> {
  if (!(await isConfigured(channel))) {
    await markPendingSetup(channel, "Mangler workspace_id eller api_key");
    return { itemsProcessed: 0, itemsFailed: 0, message: "Bambuser: konfig mangler — sync hoppet over." };
  }
  const rows = await loadChannelProducts(channel.id);
  if (!rows.length) {
    return { itemsProcessed: 0, itemsFailed: 0, message: "Bambuser: ingen aktive produkt-assignments." };
  }
  const workspaceId = requireSetting(channel, "workspace_id");
  const items = rows.map((r) => buildProductPayload(r, channel));

  // Bambuser One-to-Many: PUT /api/v1/inventories/:workspace upserter
  // hele inventaret. Vi sender i batcher på 500.
  let processed = 0; let failed = 0;
  for (let i = 0; i < items.length; i += 500) {
    const slice = items.slice(i, i + 500);
    try {
      await bambuserFetch(channel, `/api/v1/inventories/${encodeURIComponent(workspaceId)}/products`, {
        method: "PUT",
        body: { products: slice },
        operation: "Bambuser products PUT",
      });
      processed += slice.length;
      for (const r of rows.slice(i, i + 500)) {
        await updateAssignmentListing(r.assignmentId, { channelListingId: r.channelSku ?? r.product.slug });
      }
    } catch (err) {
      failed += slice.length;
      const msg = err instanceof ChannelAdapterError ? err.userMessage : String(err);
      for (const r of rows.slice(i, i + 500)) {
        await updateAssignmentListing(r.assignmentId, { lastError: msg.slice(0, 500) });
      }
    }
  }
  if (processed > 0) await markActive(channel);
  return { itemsProcessed: processed, itemsFailed: failed, message: `Bambuser: ${processed} produkter pushet (${failed} feilet)` };
}

/**
 * Synker en gitt liste av produktreferanser til ett konkret Bambuser-show.
 * Brukes av admin-UI når marketer trykker "Synk til Bambuser" på et live
 * show. Returnerer antall produkter koblet til showet.
 */
export async function syncProductsToBambuserShow(
  channel: Channel,
  bambuserShowId: string,
  productRefs: string[],
): Promise<{ linked: number; failed: number; message: string }> {
  if (!(await isConfigured(channel))) {
    throw new ChannelAdapterError(
      "missing_credentials",
      "Bambuser-kanalen mangler workspace_id eller api_key.",
      "bambuser",
    );
  }
  if (!bambuserShowId) {
    throw new ChannelAdapterError("invalid_input", "bambuserShowId må være satt.", "bambuser");
  }
  if (!productRefs.length) {
    return { linked: 0, failed: 0, message: "Ingen produkter å koble." };
  }
  const workspaceId = requireSetting(channel, "workspace_id");
  try {
    await bambuserFetch(channel, `/api/v1/shows/${encodeURIComponent(bambuserShowId)}/products`, {
      method: "PUT",
      body: { workspaceId, productRefs },
      operation: "Bambuser show products PUT",
    });
    return { linked: productRefs.length, failed: 0, message: `Koblet ${productRefs.length} produkter til show ${bambuserShowId}.` };
  } catch (err) {
    if (err instanceof ChannelAdapterError) {
      return { linked: 0, failed: productRefs.length, message: err.userMessage };
    }
    throw err;
  }
}

export const bambuserAdapter: ChannelAdapter = {
  type: "bambuser",

  async syncProducts(channel) { return pushProducts(channel); },
  async syncInventory(channel) { return pushProducts(channel); },
  async syncPrices(channel) { return pushProducts(channel); },

  async pullOrders(channel: Channel): Promise<PullOrdersResult> {
    // Bambuser pusher salg via webhook (`purchase.completed`-event).
    // Polling-endepunkt finnes ikke i v1 — vi returnerer 0 og lar
    // webhook-mottakeren gjøre jobben.
    void channel;
    return { ordersReceived: 0, ordersFailed: 0, message: "Bambuser: ordre forventes via webhook." };
  },

  async acknowledgeOrder() { /* Bambuser krever ingen ack */ },

  async updateFulfillment(channel, channelOrderId, payload) {
    if (!(await isConfigured(channel))) return;
    try {
      await bambuserFetch(channel, `/api/v1/orders/${encodeURIComponent(channelOrderId)}/fulfillment`, {
        method: "POST",
        body: {
          trackingNumber: payload.trackingNumber,
          carrier: payload.carrier,
          shippedAt: (payload.shippedAt ?? new Date()).toISOString(),
        },
        operation: "Bambuser fulfillment update",
      });
    } catch (err) {
      // Best-effort — Bambuser-endepunktet er valgfritt og skal ikke
      // blokkere lokal fulfillment.
      if (!(err instanceof ChannelAdapterError)) throw err;
    }
  },

  async testConnection(channel: Channel) {
    if (!(await isConfigured(channel))) {
      return { ok: false, message: "Mangler workspace_id eller api_key." };
    }
    const workspaceId = requireSetting(channel, "workspace_id");
    try {
      const data = await bambuserFetch<{ id?: string; name?: string }>(
        channel,
        `/api/v1/workspaces/${encodeURIComponent(workspaceId)}`,
        { operation: "Bambuser workspace ping" },
      );
      await markActive(channel);
      return { ok: true, message: `Tilkoblet Bambuser workspace ${data?.name ?? data?.id ?? workspaceId}.` };
    } catch (err) {
      if (err instanceof ChannelAdapterError) return { ok: false, message: err.userMessage };
      throw err;
    }
  },
};
