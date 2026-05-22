// Task #3014 — Meta Conversions API (CAPI) event-adapter.
//
// Sender server-side konverterings-events til Meta. event_id matcher
// klient-pixel sin event_id for dedupe. Hashing av kontakt-PII (SHA-256
// hex av lowercase/trim) iht. Meta-spec.
//
// Credentials: { accessToken, pixelId, testEventCode? }
// Settings:    { pixelId } (overrides creds.pixelId hvis satt)
import type { CdpDestination } from "@shared/schema";
import { logger } from "../../../logger";
import type { EventDestinationAdapter, TrackEventResult } from "./event-types";
import type { DestinationActivationEvent } from "@shared/contracts/cdp-activation";

const TAG = "CDP/MetaCAPI";
const META_API_VERSION = "v19.0";

interface MetaCreds { accessToken?: string; pixelId?: string; testEventCode?: string }
interface MetaSettings { pixelId?: string; testEventCode?: string }

export const metaCapiAdapter: EventDestinationAdapter = {
  type: "meta_capi",
  validate(destination: CdpDestination): void {
    const s = destination.settings as MetaSettings;
    const c = destination.credentials as MetaCreds;
    const pixelId = s.pixelId ?? c.pixelId;
    if (!pixelId) throw new Error("meta_capi: pixelId mangler");
  },
  async trackEvent(destination, event): Promise<TrackEventResult> {
    const t0 = Date.now();
    const s = destination.settings as MetaSettings;
    const c = destination.credentials as MetaCreds;
    const pixelId = s.pixelId ?? c.pixelId;
    if (!c.accessToken || !pixelId) {
      return { ok: false, latencyMs: Date.now() - t0, error: "missing_credentials" };
    }
    const url = `https://graph.facebook.com/${META_API_VERSION}/${pixelId}/events?access_token=${encodeURIComponent(c.accessToken)}`;
    const body = {
      data: [buildMetaEvent(event)],
      test_event_code: s.testEventCode ?? c.testEventCode,
    };
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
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

function buildMetaEvent(event: DestinationActivationEvent): Record<string, unknown> {
  const userData: Record<string, unknown> = {};
  if (event.hashedEmail) userData.em = [event.hashedEmail];
  if (event.hashedPhone) userData.ph = [event.hashedPhone];
  if (event.anonymousId) userData.external_id = [event.anonymousId];
  if (event.customerId) userData.external_id = [...(userData.external_id as string[] ?? []), event.customerId];
  const customData: Record<string, unknown> = {};
  if (event.conversion) {
    customData.currency = event.conversion.currency;
    customData.value = event.conversion.valueOre / 100;
    customData.order_id = event.conversion.orderId;
  }
  return {
    event_name: mapEventName(event.eventName),
    event_time: Math.floor(new Date(event.occurredAt).getTime() / 1000),
    event_id: event.eventId,
    action_source: "website",
    user_data: userData,
    custom_data: customData,
  };
}

function mapEventName(name: string): string {
  switch (name) {
    case "purchase": return "Purchase";
    case "add_to_cart": return "AddToCart";
    case "checkout_started": return "InitiateCheckout";
    case "product_view": return "ViewContent";
    case "page_view": return "PageView";
    case "subscription_started": return "Subscribe";
    case "lead": return "Lead";
    // Task #3034 — Meta har ikke et offisielt "negativt" Purchase-signal,
    // men en custom event med samme event_id og value=0 hjelper Meta's
    // attribution-modell å nedvurdere lookalike-signalet uten å havne i
    // ad-blocker-listene. Vi bruker "PurchaseExcluded" som event_name.
    case "purchase_excluded": return "PurchaseExcluded";
    default: return name;
  }
}

// Task #3034 — trackExclude bygger samme payload som en vanlig Purchase
// med samme event_id, men event_name=PurchaseExcluded og value=0.
metaCapiAdapter.trackExclude = async function trackExcludeImpl(destination, event) {
  return metaCapiAdapter.trackEvent(destination, {
    ...event,
    eventName: "purchase_excluded",
    conversion: event.conversion
      ? { ...event.conversion, valueOre: 0 }
      : event.conversion,
  });
};
