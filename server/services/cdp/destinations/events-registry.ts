// Task #3014 — Registry for event-tracking-adaptere (skilt fra
// audience-sync-registriet i destinations/index.ts).
import type { EventDestinationAdapter } from "./event-types";
import { metaCapiAdapter } from "./meta-capi";
import { tiktokEventsAdapter } from "./tiktok-events";
import { googleEnhancedAdapter } from "./google-enhanced";
import { klaviyoEventsAdapter } from "./klaviyo-events";
import { ga4MeasurementProtocolAdapter } from "./ga4-measurement-protocol";

const EVENT_ADAPTERS: Record<string, EventDestinationAdapter> = {
  meta_capi: metaCapiAdapter,
  tiktok_events: tiktokEventsAdapter,
  google_enhanced_conversions: googleEnhancedAdapter,
  klaviyo_events: klaviyoEventsAdapter,
  // Task #3033 — GA4 Measurement Protocol fan-out fra MatrixCORE-pixel.
  ga4_measurement_protocol: ga4MeasurementProtocolAdapter,
};

export function getEventDestinationAdapter(type: string): EventDestinationAdapter | null {
  return EVENT_ADAPTERS[type] ?? null;
}

export function listEventDestinationTypes(): string[] {
  return Object.keys(EVENT_ADAPTERS);
}

export type { EventDestinationAdapter, TrackEventResult } from "./event-types";
