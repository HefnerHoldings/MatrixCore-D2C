// Task #3014 — TikTok Events API (Pixel Events) server-side adapter.
//
// Credentials: { accessToken, pixelCode, testEventCode? }
// Settings:    { pixelCode } (overrides creds.pixelCode hvis satt)
import type { CdpDestination } from "@shared/schema";
import { logger } from "../../../logger";
import type { EventDestinationAdapter, TrackEventResult } from "./event-types";
import type { DestinationActivationEvent } from "@shared/contracts/cdp-activation";

const TAG = "CDP/TikTokEvents";
const URL = "https://business-api.tiktok.com/open_api/v1.3/event/track/";

interface TTCreds { accessToken?: string; pixelCode?: string; testEventCode?: string }
interface TTSettings { pixelCode?: string; testEventCode?: string }

export const tiktokEventsAdapter: EventDestinationAdapter = {
  type: "tiktok_events",
  validate(destination: CdpDestination): void {
    const s = destination.settings as TTSettings;
    const c = destination.credentials as TTCreds;
    if (!(s.pixelCode ?? c.pixelCode)) throw new Error("tiktok_events: pixelCode mangler");
  },
  async trackEvent(destination, event): Promise<TrackEventResult> {
    const t0 = Date.now();
    const s = destination.settings as TTSettings;
    const c = destination.credentials as TTCreds;
    const pixelCode = s.pixelCode ?? c.pixelCode;
    if (!c.accessToken || !pixelCode) {
      return { ok: false, latencyMs: Date.now() - t0, error: "missing_credentials" };
    }
    const body = {
      event_source: "web",
      event_source_id: pixelCode,
      test_event_code: s.testEventCode ?? c.testEventCode,
      data: [{
        event: mapEvent(event.eventName),
        event_time: Math.floor(new Date(event.occurredAt).getTime() / 1000),
        event_id: event.eventId,
        user: {
          email: event.hashedEmail ?? undefined,
          phone: event.hashedPhone ?? undefined,
          external_id: event.customerId ?? event.anonymousId ?? undefined,
        },
        properties: event.conversion ? {
          currency: event.conversion.currency,
          value: event.conversion.valueOre / 100,
          order_id: event.conversion.orderId,
        } : {},
      }],
    };
    try {
      const res = await fetch(URL, {
        method: "POST",
        headers: { "content-type": "application/json", "access-token": c.accessToken },
        body: JSON.stringify(body),
      });
      const latencyMs = Date.now() - t0;
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        return { ok: false, latencyMs, error: `http_${res.status}:${txt.slice(0, 200)}` };
      }
      return { ok: true, latencyMs, remoteEventId: event.eventId };
    } catch (err) {
      logger.warn(TAG, "fetch feilet", { error: String(err) });
      return { ok: false, latencyMs: Date.now() - t0, error: String(err) };
    }
  },
};

function mapEvent(name: string): string {
  switch (name) {
    case "purchase": return "CompletePayment";
    case "add_to_cart": return "AddToCart";
    case "checkout_started": return "InitiateCheckout";
    case "product_view": return "ViewContent";
    case "page_view": return "Pageview";
    case "lead": return "SubmitForm";
    // Task #3034 — TikTok Events API har ikke et offisielt
    // "CompletePaymentExcluded"-event. Vi sender en custom event med samme
    // event_id og value=0 slik at TikTok's modell ser tilbaketrekkingen.
    case "purchase_excluded": return "CompletePaymentExcluded";
    default: return name;
  }
}

// Task #3034 — trackExclude bygger negativt signal med samme event_id.
tiktokEventsAdapter.trackExclude = async function trackExcludeImpl(destination, event) {
  return tiktokEventsAdapter.trackEvent(destination, {
    ...event,
    eventName: "purchase_excluded",
    conversion: event.conversion
      ? { ...event.conversion, valueOre: 0 }
      : event.conversion,
  });
};
