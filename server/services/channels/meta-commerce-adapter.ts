// Task #2327 — Meta Commerce (Catalog API + Graph webhook).
//
// Auth: long-lived `access_token` (System User token fra Meta Business
// Manager). Settings: `business_id`, `catalog_id`. Hemmeligheter:
// `access_token` og valgfri `app_secret` (for webhook-signatur). Vi
// bruker Graph API v19.0.
//
// Push: `syncProducts` opprettet/oppdaterer items i katalogen via
// `/<catalog_id>/items_batch`. `syncInventory`/`syncPrices` er aliaser
// (samme batch-endepunkt) — Meta tar full upsert pr. retailer_id.
//
// Pull: Meta sender ordre via Graph webhook (commerce-objektet);
// `pullOrders` faller tilbake til `/<page_id>/commerce_orders` hvis
// `page_id` er konfigurert. Webhook ingeresses i
// `marketplace-webhooks.ts`.

import type { Channel } from "@shared/schema";
import { ChannelAdapterError, type ChannelAdapter, type SyncResult, type PullOrdersResult } from "./types";
import {
  loadChannelProducts,
  loadSecrets,
  marketplaceFetch,
  markActive,
  persistChannelOrder,
  requireSecret,
  requireSetting,
  settingOrNull,
  updateAssignmentListing,
} from "./marketplace-base";

const GRAPH = "https://graph.facebook.com/v19.0";

interface MetaItemRequest {
  method: "CREATE" | "UPDATE" | "DELETE";
  retailer_id: string;
  data: Record<string, unknown>;
}

function buildItemPayload(row: Awaited<ReturnType<typeof loadChannelProducts>>[number], channel: Channel): Record<string, unknown> {
  const p = row.product;
  const priceOre = row.priceOverrideOre ?? p.basePriceOre ?? 0;
  const currency = p.currency ?? "NOK";
  const storefrontBase = String((channel.settings as Record<string, unknown>)?.storefront_base_url ?? process.env.STOREFRONT_PUBLIC_URL ?? "https://example.com").replace(/\/$/, "");
  return {
    title: p.name,
    description: (p.description ?? p.name).slice(0, 5000),
    availability: "in stock",
    condition: "new",
    price: `${(priceOre / 100).toFixed(2)} ${currency}`,
    link: `${storefrontBase}/produkter/${p.slug}`,
    image_link: settingOrNull(channel, "default_image_url") ?? `${storefrontBase}/produkter/${p.slug}/hovedbilde.jpg`,
    brand: settingOrNull(channel, "brand") ?? "MatrixCORE",
    google_product_category: row.categoryMapping ?? undefined,
  };
}

async function pushItemsBatch(channel: Channel, items: MetaItemRequest[]): Promise<{ processed: number; failed: number; handles: string[] }> {
  if (!items.length) return { processed: 0, failed: 0, handles: [] };
  const accessToken = await requireSecret(channel, "access_token");
  const catalogId = requireSetting(channel, "catalog_id");
  // Meta tar maks 5000 requests/batch — vi sender max 1000 for å holde payload under 2 MB.
  let processed = 0; let failed = 0; const handles: string[] = [];
  for (let i = 0; i < items.length; i += 1000) {
    const slice = items.slice(i, i + 1000);
    const res = await marketplaceFetch<{ handles?: string[]; validation_status?: { errors?: unknown[] }[] }>(
      `${GRAPH}/${encodeURIComponent(catalogId)}/items_batch`,
      {
        method: "POST",
        body: { access_token: accessToken, item_type: "PRODUCT_ITEM", requests: slice, allow_upsert: true },
        channelType: channel.type,
        operation: "Meta items_batch",
      },
    );
    if (Array.isArray(res.data.handles)) handles.push(...res.data.handles);
    processed += slice.length;
    const errCount = (res.data.validation_status ?? []).reduce((acc, v) => acc + (v?.errors?.length ?? 0), 0);
    failed += errCount;
  }
  return { processed, failed, handles };
}

async function pushProducts(channel: Channel): Promise<SyncResult> {
  const rows = await loadChannelProducts(channel.id);
  const items: MetaItemRequest[] = rows.map((r) => ({
    method: "UPDATE",
    retailer_id: r.channelSku ?? r.product.slug,
    data: buildItemPayload(r, channel),
  }));
  const out = await pushItemsBatch(channel, items);
  // Meta gir oss ikke per-item id i responsen — vi setter handle som channelListingId for sporing.
  for (let i = 0; i < rows.length && i < out.handles.length; i++) {
    await updateAssignmentListing(rows[i].assignmentId, { channelListingId: out.handles[i] });
  }
  await markActive(channel);
  return { itemsProcessed: out.processed, itemsFailed: out.failed, message: `Meta: ${out.processed} items upsertet (${out.failed} feilet)` };
}

export const metaCommerceAdapter: ChannelAdapter = {
  type: "meta_commerce",

  async syncProducts(channel: Channel) { return pushProducts(channel); },
  async syncInventory(channel: Channel) { return pushProducts(channel); },
  async syncPrices(channel: Channel) { return pushProducts(channel); },

  async pullOrders(channel: Channel): Promise<PullOrdersResult> {
    const pageId = settingOrNull(channel, "page_id");
    if (!pageId) {
      return { ordersReceived: 0, ordersFailed: 0, message: "Meta: ingen page_id satt — ordre forventes via webhook." };
    }
    const accessToken = await requireSecret(channel, "access_token");
    const res = await marketplaceFetch<{ data?: Array<{ id: string; buyer_details?: { email?: string }; estimated_payment_details?: { total_amount?: { amount?: string; currency?: string } } }> }>(
      `${GRAPH}/${encodeURIComponent(pageId)}/commerce_orders`,
      { query: { access_token: accessToken, state: "CREATED,IN_PROGRESS" }, channelType: channel.type, operation: "Meta commerce_orders" },
    );
    const orders = res.data.data ?? [];
    let received = 0;
    for (const o of orders) {
      const amount = o.estimated_payment_details?.total_amount?.amount;
      const r = await persistChannelOrder(channel, {
        channelOrderId: o.id,
        amountOre: amount ? Math.round(parseFloat(amount) * 100) : null,
        currency: o.estimated_payment_details?.total_amount?.currency ?? null,
        customerEmail: o.buyer_details?.email ?? null,
        raw: o,
      });
      if (r.inserted) received++;
    }
    await markActive(channel);
    return { ordersReceived: received, ordersFailed: 0, message: `Meta: ${received} nye ordre` };
  },

  async acknowledgeOrder(channel: Channel, channelOrderId: string) {
    const accessToken = await requireSecret(channel, "access_token");
    await marketplaceFetch(`${GRAPH}/${encodeURIComponent(channelOrderId)}/acknowledge_order`, {
      method: "POST", body: { access_token: accessToken, idempotency_key: `${channel.id}:${channelOrderId}` },
      channelType: channel.type, operation: "Meta acknowledge_order",
    });
  },

  async updateFulfillment(channel: Channel, channelOrderId: string, payload) {
    const accessToken = await requireSecret(channel, "access_token");
    await marketplaceFetch(`${GRAPH}/${encodeURIComponent(channelOrderId)}/shipments`, {
      method: "POST", body: {
        access_token: accessToken,
        tracking_info: { tracking_number: payload.trackingNumber, carrier: payload.carrier ?? "OTHER", shipping_method_name: payload.carrier ?? "Standard" },
        shipped_at: (payload.shippedAt ?? new Date()).toISOString(),
      }, channelType: channel.type, operation: "Meta shipments",
    });
  },

  async testConnection(channel: Channel) {
    const accessToken = await requireSecret(channel, "access_token");
    const catalogId = requireSetting(channel, "catalog_id");
    try {
      const res = await marketplaceFetch<{ id: string; name?: string; product_count?: number }>(`${GRAPH}/${encodeURIComponent(catalogId)}`, {
        query: { access_token: accessToken, fields: "id,name,product_count" }, channelType: channel.type, operation: "Meta catalog ping",
      });
      await markActive(channel);
      return { ok: true, message: `Tilkoblet katalog ${res.data.name ?? res.data.id} (${res.data.product_count ?? 0} produkter).` };
    } catch (err) {
      if (err instanceof ChannelAdapterError) return { ok: false, message: err.userMessage };
      throw err;
    }
  },
};
