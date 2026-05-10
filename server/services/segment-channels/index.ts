// Task #2000 (S-4) — Sentral registry for kanal-adapterne.

import type { AudienceChannel } from "../audience-sync-cpm";
import { SUPPORTED_CHANNELS } from "../audience-sync-cpm";
import type { SegmentChannelAdapter } from "./types";
import { metaAdapter } from "./meta";
import { googleAdapter } from "./google";
import { klaviyoAdapter } from "./klaviyo";
import { tiktokAdapter } from "./tiktok";
import { snapchatAdapter } from "./snapchat";
import { pinterestAdapter } from "./pinterest";

const ADAPTERS: Record<AudienceChannel, SegmentChannelAdapter> = {
  meta: metaAdapter,
  google: googleAdapter,
  klaviyo: klaviyoAdapter,
  tiktok: tiktokAdapter,
  snapchat: snapchatAdapter,
  pinterest: pinterestAdapter,
};

export function getChannelAdapter(channel: string): SegmentChannelAdapter | null {
  if (!isAudienceChannel(channel)) return null;
  return ADAPTERS[channel];
}

export function isAudienceChannel(channel: string): channel is AudienceChannel {
  return (SUPPORTED_CHANNELS as readonly string[]).includes(channel);
}

export function listAdapters(): SegmentChannelAdapter[] {
  return SUPPORTED_CHANNELS.map((c) => ADAPTERS[c]);
}

export type { SegmentChannelAdapter } from "./types";
