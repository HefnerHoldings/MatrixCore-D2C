// Task #2495 — Komplett Marketplace-adapter.
//
// Komplett Marketplace er Norges nest største elektronikk-markedsplass etter
// Amazon. APIet er REST-basert med bearer-token-auth (statisk API-nøkkel
// utstedt av Komplett pr. selger). Konfig:
//   - Settings: `seller_id` (Komplett selger-ID), `region` (no|se|dk),
//     `default_warehouse_id`. Valgfritt: `category_path`.
//   - Secrets:  `api_key` (bearer), valgfritt `webhook_secret`.
//
// API-endepunkter brukt:
//   POST  /v1/sellers/:sellerId/listings           — opprett listing
//   PUT   /v1/sellers/:sellerId/listings/:sku      — oppdater listing/lager/pris
//   GET   /v1/sellers/:sellerId/orders?since=...   — pull ordre
//   POST  /v1/sellers/:sellerId/orders/:id/ship    — registrer fulfillment
//
// Komplett har relativt grei rate-limit (60 req/min) — vi serialiserer
// pushen med `for…of` slik at vi ikke fyrer parallelt.

import { eq, sql } from "drizzle-orm";
import type { Channel } from "@shared/schema";
import { db } from "../../db";
import { productInventory } from "@shared/schema/intelligence";
import { ChannelAdapterError, type ChannelAdapter, type SyncResult, type PullOrdersResult } from "./types";
import {
  loadChannelProducts,
  marketplaceFetch,
  markActive,
  persistChannelOrder,
  requireSecret,
  requireSetting,
  settingOrNull,
  updateAssignmentListing,
  type ChannelProductRow,
} from "./marketplace-base";

/**
 * Hent reell tilgjengelig stock for en assignment. Velger SUM av
 * `product_inventory.stock_quantity` for produktet (alle SKU/lagre),
 * faller tilbake til SKU-spesifikk rad, og deretter til kanal-settingen
 * `default_stock`. Returnerer 0 om ingen kilde finnes — Komplett krever
 * et tall, og 0 markerer raden som "ikke selgbar" i deres katalog.
 */
async function resolveStock(channel: Channel, row: ChannelProductRow): Promise<number> {
  const fallback = settingOrNull(channel, "default_stock");
  const sku = row.channelSku ?? row.product.slug;
  try {
    if (row.productId) {
      // Vi sjekker både SUM og om det finnes minst én rad — ellers
      // ville `qty=0` vært ikke-distinkt fra "ingen rader" og falt
      // gjennom til fallback (overselling-risiko).
      const [byProduct] = await db
        .select({
          qty: sql<number>`COALESCE(SUM(${productInventory.stockQuantity}), 0)::int`,
          rows: sql<number>`COUNT(*)::int`,
        })
        .from(productInventory)
        .where(eq(productInventory.productId, row.productId));
      if (byProduct && byProduct.rows > 0) return byProduct.qty ?? 0;
    }
    const [bySku] = await db
      .select({ qty: productInventory.stockQuantity })
      .from(productInventory)
      .where(eq(productInventory.sku, sku))
      .limit(1);
    if (bySku !== undefined && typeof bySku.qty === "number") return bySku.qty;
  } catch {
    /* DB-feil → bruk fallback */
  }
  return fallback ? Number(fallback) : 0;
}

const REGION_BASES: Record<string, string> = {
  no: "https://marketplace-api.komplett.no",
  se: "https://marketplace-api.komplett.se",
  dk: "https://marketplace-api.komplett.dk",
};

function baseUrl(channel: Channel): string {
  const region = (settingOrNull(channel, "region") ?? "no").toLowerCase();
  const base = REGION_BASES[region];
  if (!base) {
    throw new ChannelAdapterError(
      "missing_config",
      `Ukjent Komplett-region "${region}". Bruk no, se eller dk.`,
      channel.type,
    );
  }
  return base;
}

async function komplettFetch<T>(
  channel: Channel,
  path: string,
  opts: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; query?: Record<string, string | number | undefined>; operation: string },
): Promise<T> {
  const apiKey = await requireSecret(channel, "api_key");
  const res = await marketplaceFetch<T>(`${baseUrl(channel)}${path}`, {
    method: opts.method,
    body: opts.body,
    query: opts.query,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "X-Marketplace-Source": "MatrixCORE",
    },
    channelType: channel.type,
    operation: opts.operation,
  });
  return res.data;
}

async function pushAll(channel: Channel, mode: "products" | "inventory" | "prices"): Promise<SyncResult> {
  const sellerId = requireSetting(channel, "seller_id");
  const warehouseId = settingOrNull(channel, "default_warehouse_id");
  const rows = await loadChannelProducts(channel.id);
  let ok = 0;
  let failed = 0;
  const errors: Array<{ sku?: string; message: string }> = [];

  for (const r of rows) {
    const sku = r.channelSku ?? r.product.slug;
    const priceOre = r.priceOverrideOre ?? r.product.basePriceOre ?? 0;
    try {
      // Hent reell stock én gang pr. assignment så `products`- og
      // `inventory`-pushen sender samme tall til Komplett.
      const stockQty = mode === "prices" ? 0 : await resolveStock(channel, r);
      const fullPayload = {
        sku,
        title: r.product.name.slice(0, 200),
        description: (r.product.description ?? r.product.name).slice(0, 8000),
        price: { amount: parseFloat((priceOre / 100).toFixed(2)), currency: "NOK" },
        category_path: r.categoryMapping ?? settingOrNull(channel, "category_path") ?? undefined,
        warehouse_id: warehouseId ?? undefined,
        stock: { quantity: stockQty },
        active: true,
      };
      // Lett payload for ren lager- eller pris-sync sparer båndbredde og
      // går klar av Komplett sin "title required"-validering.
      const lightPayload =
        mode === "inventory"
          ? { sku, stock: { quantity: stockQty }, warehouse_id: warehouseId ?? undefined }
          : mode === "prices"
            ? { sku, price: { amount: parseFloat((priceOre / 100).toFixed(2)), currency: "NOK" } }
            : fullPayload;

      if (r.channelListingId) {
        await komplettFetch(channel, `/v1/sellers/${sellerId}/listings/${encodeURIComponent(sku)}`, {
          method: "PUT",
          body: lightPayload,
          operation: `Komplett ${mode} ${sku}`,
        });
      } else {
        if (mode !== "products") {
          throw new ChannelAdapterError(
            "invalid_input",
            `Listing for ${sku} eksisterer ikke ennå — kjør produkt-sync først.`,
            channel.type,
          );
        }
        const created = await komplettFetch<{ listing_id?: string; sku?: string }>(
          channel,
          `/v1/sellers/${sellerId}/listings`,
          { method: "POST", body: fullPayload, operation: `Komplett listing create ${sku}` },
        );
        await updateAssignmentListing(r.assignmentId, {
          channelListingId: created.listing_id ?? created.sku ?? sku,
        });
      }
      ok++;
    } catch (err) {
      const msg = err instanceof ChannelAdapterError ? err.userMessage : String(err);
      await updateAssignmentListing(r.assignmentId, { lastError: msg.slice(0, 500) });
      failed++;
      errors.push({ sku, message: msg });
    }
  }

  if (ok > 0) await markActive(channel);
  return {
    itemsProcessed: ok,
    itemsFailed: failed,
    errors,
    message: `Komplett ${mode}: ${ok} OK, ${failed} feilet`,
  };
}

interface KomplettOrder {
  id: string;
  order_number?: string;
  total?: { amount: number; currency: string };
  customer?: { email?: string };
  created_at?: string;
}

export const komplettAdapter: ChannelAdapter = {
  type: "komplett",

  async syncProducts(channel) { return pushAll(channel, "products"); },
  async syncInventory(channel) { return pushAll(channel, "inventory"); },
  async syncPrices(channel) { return pushAll(channel, "prices"); },

  async pullOrders(channel) {
    const sellerId = requireSetting(channel, "seller_id");
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const data = await komplettFetch<{ orders?: KomplettOrder[] }>(
      channel,
      `/v1/sellers/${sellerId}/orders`,
      { query: { since, limit: 100 }, operation: "Komplett orders" },
    );
    const orders = data.orders ?? [];
    let received = 0;
    let failed = 0;
    for (const o of orders) {
      try {
        const amountOre = o.total?.amount ? Math.round(o.total.amount * 100) : null;
        const r = await persistChannelOrder(channel, {
          channelOrderId: o.order_number ?? o.id,
          amountOre,
          currency: o.total?.currency ?? "NOK",
          customerEmail: o.customer?.email ?? null,
          raw: o,
        });
        if (r.inserted) received++;
      } catch {
        failed++;
      }
    }
    await markActive(channel);
    return {
      ordersReceived: received,
      ordersFailed: failed,
      message: `Komplett: ${received} nye ordre (${failed} feilet)`,
    };
  },

  async acknowledgeOrder(channel, channelOrderId) {
    const sellerId = requireSetting(channel, "seller_id");
    await komplettFetch(channel, `/v1/sellers/${sellerId}/orders/${encodeURIComponent(channelOrderId)}/ack`, {
      method: "POST",
      body: { acknowledged_at: new Date().toISOString() },
      operation: "Komplett order ack",
    });
  },

  async updateFulfillment(channel, channelOrderId, payload) {
    const sellerId = requireSetting(channel, "seller_id");
    await komplettFetch(channel, `/v1/sellers/${sellerId}/orders/${encodeURIComponent(channelOrderId)}/ship`, {
      method: "POST",
      operation: "Komplett ship",
      body: {
        tracking_number: payload.trackingNumber,
        carrier: payload.carrier ?? "POSTNORD",
        shipped_at: (payload.shippedAt ?? new Date()).toISOString(),
      },
    });
  },

  async testConnection(channel) {
    try {
      const sellerId = requireSetting(channel, "seller_id");
      await komplettFetch<{ seller_id?: string; name?: string }>(
        channel,
        `/v1/sellers/${sellerId}`,
        { operation: "Komplett seller ping" },
      );
      await markActive(channel);
      return { ok: true, message: `Komplett tilkoblet selger ${sellerId} (${baseUrl(channel)}).` };
    } catch (err) {
      if (err instanceof ChannelAdapterError) return { ok: false, message: err.userMessage };
      throw err;
    }
  },
};
