// Task #2113 — Dispatcher som velger riktig publisher per plattform.
// Brukes fra `server/routes/ads.ts` så route-laget aldri trenger å vite
// noe om Meta/Google-spesifikke detaljer.

import { metaAdPublisher } from "./meta-publisher";
import { googleAdPublisher } from "./google-publisher";
import { tiktokAdPublisher } from "./tiktok-publisher";
import { AdPublishError, type AdPlatformPublisher } from "./types";

export { AdPublishError } from "./types";
export type { AdPlatformPublisher, PublishInput, PublishResult } from "./types";

const publishers: Record<string, AdPlatformPublisher> = {
  meta: metaAdPublisher,
  facebook: metaAdPublisher,
  instagram: metaAdPublisher,
  google: googleAdPublisher,
  tiktok: tiktokAdPublisher,
};

export function getAdPublisher(platform: string): AdPlatformPublisher {
  const key = (platform || "").toLowerCase();
  const publisher = publishers[key];
  if (!publisher) {
    throw new AdPublishError(
      "platform_unsupported",
      `Plattformen "${platform}" støttes ikke ennå. Støttede plattformer: Meta, Google, TikTok.`,
      platform,
    );
  }
  return publisher;
}

export const SUPPORTED_AD_PLATFORMS = ["meta", "google", "tiktok"] as const;
