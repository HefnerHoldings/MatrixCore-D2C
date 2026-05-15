// Task #2302 / Task #2327 — Stub-adapter for kanaler som ennå ikke har
// ekte API-implementasjon.
//
// Etter Task #2327 er Meta, Amazon, eBay, Etsy, TikTok Shop og Pinterest
// flyttet til egne ekte adapter-filer. Det som blir igjen her er
// `bambuserAdapter` (live shopping — egen task).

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

export const bambuserAdapter = createMarketplaceStub({
  type: "bambuser",
  displayName: "Bambuser Live",
  requiredSettings: ["workspace_id"],
});
