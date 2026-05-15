// Task #2302 — Dispatcher som velger riktig kanal-adapter pr. type.
// Kalles fra admin-routes (`server/routes/admin-channels.ts`) og scheduler-
// jobben (`server/scheduler/channel-sync.ts`).

import { googleShoppingAdapter } from "./google-shopping-adapter";
import {
  metaCommerceAdapter,
  amazonAdapter,
  ebayAdapter,
  etsyAdapter,
  tiktokShopAdapter,
  pinterestAdapter,
  bambuserAdapter,
} from "./marketplace-stub";
import { posAdapter, liveShoppingAdapter } from "./pos-adapter";
import { ChannelAdapterError, type ChannelAdapter } from "./types";

export { ChannelAdapterError } from "./types";
export type { ChannelAdapter, SyncResult, PullOrdersResult } from "./types";
export { buildGoogleShoppingFeed } from "./google-shopping-adapter";

const adapters: Record<string, ChannelAdapter> = {
  google_shopping: googleShoppingAdapter,
  meta_commerce: metaCommerceAdapter,
  amazon: amazonAdapter,
  ebay: ebayAdapter,
  etsy: etsyAdapter,
  tiktok_shop: tiktokShopAdapter,
  pinterest: pinterestAdapter,
  pos: posAdapter,
  live_shopping: liveShoppingAdapter,
  bambuser: bambuserAdapter,
};

export function getChannelAdapter(type: string): ChannelAdapter {
  const adapter = adapters[type];
  if (!adapter) {
    throw new ChannelAdapterError(
      "platform_unsupported",
      `Kanaltypen "${type}" støttes ikke. Kjente: ${Object.keys(adapters).join(", ")}.`,
      type,
    );
  }
  return adapter;
}

export const SUPPORTED_CHANNEL_TYPES = Object.keys(adapters);
