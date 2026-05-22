// Task #3033 — GA4 Measurement Protocol (server-side fan-out).
//
// Settings:    { measurementId: "G-XXXXXXXX" }
// Credentials: { apiSecret: string }            (fra SecretStore)
//
// Sender ett event per kall til mp/collect. `client_id` utledes fra
// anonymousId (faller tilbake til hashed customerId så vi alltid har
// noe). `events[0].name` mappes til GA4-konvensjonelle navn —
// resten av payload sendes som params slik at admin kan se det rå
// i DebugView.
import type { CdpDestination } from "@shared/schema";
import { logger } from "../../../logger";
import type { EventDestinationAdapter, TrackEventResult } from "./event-types";

const TAG = "CDP/GA4MP";
const ENDPOINT = "https://www.google-analytics.com/mp/collect";

interface GA4Settings { measurementId?: string }
interface GA4Creds { apiSecret?: string }

// GA4 har en kort liste reserverte event-navn. Vi mapper det vi sender
// inn fra customer-bussen til de mest sannsynlige treffene.
const EVENT_NAME_MAP: Record<string, string> = {
  page_view: "page_view",
  product_view: "view_item",
  add_to_cart: "add_to_cart",
  checkout_started: "begin_checkout",
  checkout_step: "checkout_progress",
  purchase: "purchase",
  subscription_started: "purchase",
  review_submitted: "post_score",
};

function toGa4Name(name: string): string {
  return EVENT_NAME_MAP[name] ?? name.toLowerCase().replace(/[^a-z0-9_]/g, "_");
}

export const ga4MeasurementProtocolAdapter: EventDestinationAdapter = {
  type: "ga4_measurement_protocol",
  validate(destination: CdpDestination): void {
    const s = (destination.settings ?? {}) as GA4Settings;
    const c = (destination.credentials ?? {}) as GA4Creds;
    if (!s.measurementId) throw new Error("ga4_measurement_protocol: measurementId mangler");
    if (!c.apiSecret) throw new Error("ga4_measurement_protocol: apiSecret mangler");
  },
  async trackEvent(destination, event): Promise<TrackEventResult> {
    const t0 = Date.now();
    const s = (destination.settings ?? {}) as GA4Settings;
    const c = (destination.credentials ?? {}) as GA4Creds;
    if (!s.measurementId || !c.apiSecret) {
      return { ok: false, latencyMs: Date.now() - t0, error: "missing_config" };
    }
    const clientId = event.anonymousId
      ?? event.customerId
      ?? event.identityKey
      ?? `mc-${event.eventId.slice(0, 16)}`;

    const params: Record<string, unknown> = {
      ...event.payload,
      engagement_time_msec: 1,
      // Mapping av event-id til GA4 sin internt-id, kan brukes i BigQuery-eksport.
      matrixcore_event_id: event.eventId,
    };
    if (event.conversion) {
      params.currency = event.conversion.currency;
      params.value = event.conversion.valueOre / 100;
      params.transaction_id = event.conversion.orderId;
    }

    const body = {
      client_id: clientId,
      user_id: event.customerId ?? undefined,
      timestamp_micros: new Date(event.occurredAt).getTime() * 1000,
      non_personalized_ads: !event.consent?.personalization,
      events: [{ name: toGa4Name(event.eventName), params }],
      // Consent Mode v2 — sendes med hver request slik at GA4 vet om
      // bruker har gitt samtykke til ad-/analytics-storage.
      consent: {
        ad_user_data: event.consent?.marketing ? "GRANTED" : "DENIED",
        ad_personalization: event.consent?.personalization ? "GRANTED" : "DENIED",
      },
    };

    try {
      const url = `${ENDPOINT}?measurement_id=${encodeURIComponent(s.measurementId)}&api_secret=${encodeURIComponent(c.apiSecret)}`;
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
      // mp/collect svarer 204 No Content ved suksess — ingen body å lese.
      return { ok: true, latencyMs, remoteEventId: event.eventId };
    } catch (err) {
      logger.warn(TAG, "fetch feilet", { error: String(err) });
      return { ok: false, latencyMs: Date.now() - t0, error: String(err) };
    }
  },
};
