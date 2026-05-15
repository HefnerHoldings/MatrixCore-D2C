// Task #2327 — Amazon SP-API (Selling Partner API).
//
// Auth: Login With Amazon (LWA) refresh-token + client_id/client_secret.
// Vi bytter refresh-token mot et access-token (1 t levetid) ved
// `https://api.amazon.com/auth/o2/token` og bruker det i Authorization-
// headeren mot SP-API-endepunktet for valgt region.
//
// Settings: `seller_id` (merchant token), `marketplace_id` (f.eks.
// `A1805IZSGTT6HS` for SE, `APJ6JRA9NG5V4` for IT, `A28R8C7NBKEWEA` for NO),
// `region` (`eu` | `na` | `fe`), valgfri `endpoint_override`.
// Hemmeligheter: `lwa_client_id`, `lwa_client_secret`, `lwa_refresh_token`.
//
// Notater:
//   - SP-API krever ikke lenger AWS Sigv4 etter aug-2023; LWA-token er
//     nok for vendor-roller. (Restricted Data Tokens for kjøper-data
//     er en separat flyt — ikke implementert her.)
//   - Listings-API tar én SKU pr. PUT, så syncProducts itererer.
//   - Orders-API gir ordre-listing pr. marketplace fra `LastUpdatedAfter`.

import type { Channel } from "@shared/schema";
import { ChannelAdapterError, type ChannelAdapter, type SyncResult, type PullOrdersResult } from "./types";
import {
  channelConnectorId,
  getCachedToken,
  loadChannelProducts,
  loadSecrets,
  marketplaceFetch,
  markActive,
  markAssignmentRejected,
  persistChannelOrder,
  requireSecret,
  requireSetting,
  settingOrNull,
  updateAssignmentListing,
} from "./marketplace-base";

const REGION_ENDPOINTS: Record<string, string> = {
  eu: "https://sellingpartnerapi-eu.amazon.com",
  na: "https://sellingpartnerapi-na.amazon.com",
  fe: "https://sellingpartnerapi-fe.amazon.com",
};

function endpointFor(channel: Channel): string {
  const override = settingOrNull(channel, "endpoint_override");
  if (override) return override.replace(/\/$/, "");
  const region = (settingOrNull(channel, "region") ?? "eu").toLowerCase();
  const ep = REGION_ENDPOINTS[region];
  if (!ep) throw new ChannelAdapterError("missing_config", `Ukjent Amazon-region "${region}". Bruk eu, na eller fe.`, channel.type);
  return ep;
}

async function getLwaToken(channel: Channel): Promise<string> {
  return getCachedToken(`amazon:${channel.id}`, async () => {
    const secrets = await loadSecrets(channel, ["lwa_client_id", "lwa_client_secret", "lwa_refresh_token"]);
    if (!secrets.lwa_client_id || !secrets.lwa_client_secret || !secrets.lwa_refresh_token) {
      throw new ChannelAdapterError("missing_credentials", "Amazon SP-API mangler LWA-credentials (client_id/secret/refresh_token).", channel.type);
    }
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: secrets.lwa_refresh_token,
      client_id: secrets.lwa_client_id,
      client_secret: secrets.lwa_client_secret,
    });
    const res = await marketplaceFetch<{ access_token: string; expires_in: number }>(
      "https://api.amazon.com/auth/o2/token",
      { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" }, channelType: channel.type, operation: "LWA token refresh" },
    );
    return { token: res.data.access_token, expiresInSeconds: res.data.expires_in ?? 3600 };
  });
}

async function spFetch<T>(channel: Channel, path: string, opts: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; query?: Record<string, string | number | undefined>; operation: string }): Promise<T> {
  const token = await getLwaToken(channel);
  const url = `${endpointFor(channel)}${path}`;
  const res = await marketplaceFetch<T>(url, {
    method: opts.method, body: opts.body, query: opts.query,
    headers: { "x-amz-access-token": token, "Content-Type": "application/json" },
    channelType: channel.type, operation: opts.operation,
  });
  return res.data;
}

async function pushListingForSku(channel: Channel, sellerId: string, marketplaceId: string, row: Awaited<ReturnType<typeof loadChannelProducts>>[number]): Promise<{ ok: boolean; error?: string }> {
  const sku = row.channelSku ?? row.product.slug;
  const priceOre = row.priceOverrideOre ?? row.product.basePriceOre ?? 0;
  const currency = row.product.currency ?? "NOK";
  const productType = row.categoryMapping ?? settingOrNull(channel, "default_product_type") ?? "PRODUCT";
  // Amazon Listings Items v2021-08-01.
  // Body følger A+ skjema-en for product_type. Vi sender en minimal
  // payload — kjøperen må sette produkt-type-spesifikke attributter
  // via assignment.categoryMapping for å passere validering.
  const body = {
    productType,
    requirements: "LISTING_OFFER_ONLY",
    attributes: {
      condition_type: [{ value: "new_new", marketplace_id: marketplaceId }],
      merchant_suggested_asin: settingOrNull(channel, "default_asin") ? [{ value: settingOrNull(channel, "default_asin"), marketplace_id: marketplaceId }] : undefined,
      purchasable_offer: [{
        currency,
        our_price: [{ schedule: [{ value_with_tax: (priceOre / 100).toFixed(2) }] }],
        marketplace_id: marketplaceId,
      }],
      fulfillment_availability: [{ fulfillment_channel_code: "DEFAULT", quantity: settingOrNull(channel, "default_stock") ? Number(settingOrNull(channel, "default_stock")) : 0 }],
    },
  };
  try {
    const res = await spFetch<{ status?: string; submissionId?: string; sku?: string; issues?: Array<{ code?: string; message?: string; severity?: string }> }>(channel, `/listings/2021-08-01/items/${encodeURIComponent(sellerId)}/${encodeURIComponent(sku)}`, {
      method: "PUT", body, query: { marketplaceIds: marketplaceId }, operation: `Amazon listings PUT ${sku}`,
    });
    // Task #2455 — Listings v2021-08-01 returnerer ofte HTTP 200 med
    // `status="INVALID"` + `issues[]` for validerings-feil (manglende
    // GTIN, dårlig bilde, prisbrudd osv.). Behandle disse som rejection.
    const errorIssues = (res.issues ?? []).filter((i) => (i.severity ?? "ERROR").toUpperCase() === "ERROR");
    if (res.status === "INVALID" || errorIssues.length > 0) {
      const reason = errorIssues.length
        ? errorIssues.map((i) => `${i.code ?? "VALIDATION"}: ${i.message ?? ""}`).join("; ")
        : `Amazon avviste oppføringen (status=${res.status ?? "INVALID"}).`;
      await markAssignmentRejected(row.assignmentId, reason);
      return { ok: false, error: reason };
    }
    await updateAssignmentListing(row.assignmentId, { channelListingId: res.sku ?? sku, clearRejection: true });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof ChannelAdapterError ? err.userMessage : String(err);
    // Task #2455 — Klassifiser 4xx api_error fra SP-API som rejection
    // (input/validation feil), 5xx/timeout/auth blir vanlige sync-feil
    // som vises i kanal-status-pill.
    const isRejection = err instanceof ChannelAdapterError
      && err.code === "api_error"
      && /\(4\d\d\)/.test(err.userMessage);
    if (isRejection) {
      await markAssignmentRejected(row.assignmentId, msg);
    } else {
      await updateAssignmentListing(row.assignmentId, { lastError: msg.slice(0, 500) });
    }
    return { ok: false, error: msg };
  }
}

async function pushAll(channel: Channel): Promise<SyncResult> {
  const sellerId = requireSetting(channel, "seller_id");
  const marketplaceId = requireSetting(channel, "marketplace_id");
  const rows = await loadChannelProducts(channel.id);
  let ok = 0; let failed = 0; const errors: Array<{ sku?: string; message: string }> = [];
  for (const r of rows) {
    const out = await pushListingForSku(channel, sellerId, marketplaceId, r);
    if (out.ok) ok++; else { failed++; errors.push({ sku: r.channelSku ?? r.product.slug, message: out.error ?? "ukjent" }); }
  }
  if (ok > 0) await markActive(channel);
  return { itemsProcessed: ok, itemsFailed: failed, errors, message: `Amazon: ${ok} listings oppdatert (${failed} feilet)` };
}

export const amazonAdapter: ChannelAdapter = {
  type: "amazon",

  async syncProducts(channel) { return pushAll(channel); },
  async syncInventory(channel) { return pushAll(channel); },
  async syncPrices(channel) { return pushAll(channel); },

  async pullOrders(channel: Channel): Promise<PullOrdersResult> {
    const marketplaceId = requireSetting(channel, "marketplace_id");
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const data = await spFetch<{ payload?: { Orders?: Array<{ AmazonOrderId: string; OrderTotal?: { Amount?: string; CurrencyCode?: string }; BuyerEmail?: string }> } }>(
      channel, `/orders/v0/orders`, { query: { MarketplaceIds: marketplaceId, LastUpdatedAfter: since }, operation: "Amazon orders list" },
    );
    const orders = data.payload?.Orders ?? [];
    let received = 0;
    for (const o of orders) {
      const r = await persistChannelOrder(channel, {
        channelOrderId: o.AmazonOrderId,
        amountOre: o.OrderTotal?.Amount ? Math.round(parseFloat(o.OrderTotal.Amount) * 100) : null,
        currency: o.OrderTotal?.CurrencyCode ?? null,
        customerEmail: o.BuyerEmail ?? null,
        raw: o,
      });
      if (r.inserted) received++;
    }
    await markActive(channel);
    return { ordersReceived: received, ordersFailed: 0, message: `Amazon: ${received} nye ordre` };
  },

  async acknowledgeOrder(channel, channelOrderId) {
    // SP-API har ingen eksplisitt ack — fulfillment-oppdateringen er ack.
    void channel; void channelOrderId;
  },

  async updateFulfillment(channel, channelOrderId, payload) {
    const marketplaceId = requireSetting(channel, "marketplace_id");
    await spFetch(channel, `/orders/v0/orders/${encodeURIComponent(channelOrderId)}/shipment`, {
      method: "POST", query: { marketplaceIds: marketplaceId },
      body: {
        marketplaceId,
        codCollectionMethod: undefined,
        packageDetail: {
          packageReferenceId: `${channel.id}-${channelOrderId}`.slice(0, 35),
          carrierCode: payload.carrier ?? "Other",
          trackingNumber: payload.trackingNumber,
          shipDate: (payload.shippedAt ?? new Date()).toISOString(),
        },
      },
      operation: "Amazon shipment confirm",
    });
  },

  async testConnection(channel) {
    try {
      await getLwaToken(channel); // validerer LWA-credentials
      const sellerId = requireSetting(channel, "seller_id");
      const marketplaceId = requireSetting(channel, "marketplace_id");
      void sellerId;
      const data = await spFetch<{ payload?: Array<{ marketplace?: { id?: string; name?: string } }> }>(channel, `/sellers/v1/marketplaceParticipations`, { operation: "Amazon marketplace participations" });
      const found = (data.payload ?? []).some((p) => p.marketplace?.id === marketplaceId);
      if (!found) return { ok: false, message: `Selger har ingen aktiv participation for marketplace ${marketplaceId}.` };
      await markActive(channel);
      return { ok: true, message: `Amazon SP-API tilkoblet (marketplace ${marketplaceId}).` };
    } catch (err) {
      if (err instanceof ChannelAdapterError) return { ok: false, message: err.userMessage };
      throw err;
    }
  },
};
