// Task #2302 — POS-kanal-adapter. POS er en pull-only kanal: ordre
// genereres av PWA-en/kiosken og lagres direkte via `pos_transactions`,
// så syncProducts/syncInventory/pullOrders er no-ops her. Vi beholder
// adapteren av symmetri-grunner slik at admin "kanaler"-listen kan vise
// POS-terminaler sammen med øvrige kanaler.

import type { Channel } from "@shared/schema";
import type { ChannelAdapter, SyncResult, PullOrdersResult } from "./types";

export const posAdapter: ChannelAdapter = {
  type: "pos",
  async syncProducts(_c: Channel): Promise<SyncResult> {
    return { itemsProcessed: 0, itemsFailed: 0, message: "POS bruker katalogen direkte — ingen sync nødvendig." };
  },
  async syncInventory(_c: Channel): Promise<SyncResult> {
    return { itemsProcessed: 0, itemsFailed: 0, message: "POS bruker live lager-oppslag." };
  },
  async syncPrices(_c: Channel): Promise<SyncResult> {
    return { itemsProcessed: 0, itemsFailed: 0, message: "POS bruker live priser." };
  },
  async pullOrders(_c: Channel): Promise<PullOrdersResult> {
    return { ordersReceived: 0, ordersFailed: 0, message: "POS pusher ordre direkte ved kjøp." };
  },
  async acknowledgeOrder(): Promise<void> {},
  async updateFulfillment(): Promise<void> {},
  async testConnection(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "POS-kanal er klar." };
  },
};

export const liveShoppingAdapter: ChannelAdapter = {
  ...posAdapter,
  type: "live_shopping",
  async testConnection(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "Live shopping-kanal bruker /admin/marked/live-konsollen for sendinger." };
  },
};
