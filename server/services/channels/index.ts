// Task #2302 / Task #2327 — Dispatcher som velger riktig kanal-adapter pr. type.
// Kalles fra admin-routes (`server/routes/admin-channels.ts`) og scheduler-
// jobben (`server/scheduler/channel-sync.ts`).
//
// Task #2327 erstattet stub-adapterne for Meta, Amazon, eBay, Etsy, TikTok
// Shop og Pinterest med ekte API-implementasjoner. `bambuser` er fortsatt
// en stub — Bambuser Live er en separat live-shopping-leverandør og inngår
// ikke i denne tasken.

import { googleShoppingAdapter } from "./google-shopping-adapter";
import { metaCommerceAdapter } from "./meta-commerce-adapter";
import { amazonAdapter } from "./amazon-adapter";
import { ebayAdapter } from "./ebay-adapter";
import { etsyAdapter } from "./etsy-adapter";
import { komplettAdapter } from "./komplett-adapter";
import { tiktokShopAdapter } from "./tiktok-shop-adapter";
import { pinterestAdapter } from "./pinterest-adapter";
import { bambuserAdapter } from "./bambuser-adapter";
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
  komplett: komplettAdapter,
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
