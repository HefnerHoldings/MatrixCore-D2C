// Task #2302 — Felles "marketplace stub"-adapter.
//
// Marketplace-konnektorer (Amazon SP-API, eBay Sell, Etsy v3, TikTok
// Business Shop, Pinterest Catalog, Meta Commerce) krever credentials,
// rate-limit-håndtering, kategori-mapping (Browse Node, Etsy taxonomy,
// …) og signerte signaturer som tar uker å implementere ferdig pr.
// kanal. Denne stubben gir et reelt rammeverk:
//
//   - admin kan opprette kanalen og lagre credentials i `connector_secrets`
//   - dispatcher routes kall til stubben uten å krasje
//   - sync-jobber registreres i `channel_sync_jobs` med status="pending_setup"
//   - "Test kobling" returnerer en tydelig norsk feilmelding når
//     credentials mangler
//
// Hver konkret SP-API/Etsy-implementasjon kan senere ta over factory-en
// uten å endre dispatcher-en eller admin-UI-et.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { channels, type Channel } from "@shared/schema";
import { ChannelAdapterError, type ChannelAdapter, type SyncResult, type PullOrdersResult } from "./types";

interface StubOptions {
  type: string;
  displayName: string;
  /** Hvilke nøkler `settings`-jsonb-en MÅ inneholde for at adapteren skal anses som konfigurert. */
  requiredSettings: string[];
}

function isConfigured(channel: Channel, required: string[]): boolean {
  const settings = (channel.settings ?? {}) as Record<string, unknown>;
  return required.every((k) => settings[k] !== undefined && settings[k] !== null && settings[k] !== "");
}

async function markPendingSetup(channel: Channel): Promise<void> {
  if (channel.status !== "pending_setup") {
    await db.update(channels)
      .set({ status: "pending_setup", lastSyncError: "Mangler credentials/konfig", updatedAt: new Date() })
      .where(eq(channels.id, channel.id));
  }
}

export function createMarketplaceStub(opts: StubOptions): ChannelAdapter {
  const guardConfigured = async (channel: Channel) => {
    if (!isConfigured(channel, opts.requiredSettings)) {
      await markPendingSetup(channel);
      throw new ChannelAdapterError(
        "missing_config",
        `${opts.displayName}-kanalen mangler påkrevd konfig (${opts.requiredSettings.join(", ")}). Fyll inn i kanal-detaljer før du kjører sync.`,
        opts.type,
      );
    }
  };

  return {
    type: opts.type,

    async syncProducts(channel: Channel): Promise<SyncResult> {
      await guardConfigured(channel);
      // TODO: ekte implementasjon (Amazon Listings API / eBay Inventory /
      // Etsy listings / TikTok Catalog). Stub returnerer 0 prosessert
      // slik at scheduler-loggen viser at kanalen er aktiv men "tomt".
      return { itemsProcessed: 0, itemsFailed: 0, message: `${opts.displayName}-stub: ingen produkter sendt (implementasjon mangler).` };
    },

    async syncInventory(channel: Channel): Promise<SyncResult> {
      await guardConfigured(channel);
      return { itemsProcessed: 0, itemsFailed: 0, message: `${opts.displayName}-stub: ingen lager-oppdatering sendt.` };
    },

    async syncPrices(channel: Channel): Promise<SyncResult> {
      await guardConfigured(channel);
      return { itemsProcessed: 0, itemsFailed: 0, message: `${opts.displayName}-stub: ingen pris-oppdatering sendt.` };
    },

    async pullOrders(channel: Channel): Promise<PullOrdersResult> {
      await guardConfigured(channel);
      return { ordersReceived: 0, ordersFailed: 0, message: `${opts.displayName}-stub: ingen ordre å hente.` };
    },

    async acknowledgeOrder(channel: Channel): Promise<void> {
      await guardConfigured(channel);
    },

    async updateFulfillment(channel: Channel): Promise<void> {
      await guardConfigured(channel);
    },

    async testConnection(channel: Channel): Promise<{ ok: boolean; message: string }> {
      if (!isConfigured(channel, opts.requiredSettings)) {
        return { ok: false, message: `Mangler: ${opts.requiredSettings.join(", ")}` };
      }
      return { ok: true, message: `${opts.displayName}-konfig ser komplett ut. Full API-test kommer i neste iterasjon.` };
    },
  };
}

// Konkrete adapter-instanser for hver marketplace. Hver kan i fremtiden
// erstattes med en ekte implementasjon i sin egen fil uten at admin-UI
// eller dispatcher trenger endring.

export const metaCommerceAdapter = createMarketplaceStub({
  type: "meta_commerce",
  displayName: "Meta Commerce",
  requiredSettings: ["catalog_id", "business_id"],
});

export const amazonAdapter = createMarketplaceStub({
  type: "amazon",
  displayName: "Amazon SP-API",
  requiredSettings: ["seller_id", "marketplace_id", "region"],
});

export const ebayAdapter = createMarketplaceStub({
  type: "ebay",
  displayName: "eBay",
  requiredSettings: ["seller_account", "site_id"],
});

export const etsyAdapter = createMarketplaceStub({
  type: "etsy",
  displayName: "Etsy",
  requiredSettings: ["shop_id"],
});

export const tiktokShopAdapter = createMarketplaceStub({
  type: "tiktok_shop",
  displayName: "TikTok Shop",
  requiredSettings: ["shop_id", "region"],
});

export const pinterestAdapter = createMarketplaceStub({
  type: "pinterest",
  displayName: "Pinterest",
  requiredSettings: ["merchant_id"],
});

export const bambuserAdapter = createMarketplaceStub({
  type: "bambuser",
  displayName: "Bambuser Live",
  requiredSettings: ["workspace_id"],
});
