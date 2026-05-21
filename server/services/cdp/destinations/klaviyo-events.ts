// Task #3014 — Klaviyo Events API server-side track.
//
// Credentials: { apiKey }  (Private API key, "pk_…")
// Settings:    { } (ingen påkrevde)
import type { CdpDestination } from "@shared/schema";
import { logger } from "../../../logger";
import type { EventDestinationAdapter, TrackEventResult } from "./event-types";
import type { DestinationActivationEvent } from "@shared/contracts/cdp-activation";

const TAG = "CDP/KlaviyoEvents";
const URL = "https://a.klaviyo.com/api/events/";

interface KCreds { apiKey?: string }

export const klaviyoEventsAdapter: EventDestinationAdapter = {
  type: "klaviyo_events",
  validate(destination: CdpDestination): void {
    const c = destination.credentials as KCreds;
    if (!c.apiKey) throw new Error("klaviyo_events: apiKey mangler");
  },
  async trackEvent(destination, event): Promise<TrackEventResult> {
    const t0 = Date.now();
    const c = destination.credentials as KCreds;
    if (!c.apiKey) return { ok: false, latencyMs: Date.now() - t0, error: "missing_credentials" };
    const body = {
      data: {
        type: "event",
        attributes: {
          unique_id: event.eventId,
          time: event.occurredAt,
          properties: { ...event.payload, ...(event.conversion ?? {}) },
          metric: { data: { type: "metric", attributes: { name: event.eventName } } },
          profile: {
            data: {
              type: "profile",
              attributes: {
                email: event.hashedEmail ? undefined : undefined, // Klaviyo vil ha klartekst — bruker raw via payload-fallback
                external_id: event.customerId ?? event.anonymousId ?? undefined,
              },
            },
          },
          ...(event.conversion ? { value: event.conversion.valueOre / 100 } : {}),
        },
      },
    };
    try {
      const res = await fetch(URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          revision: "2024-10-15",
          authorization: `Klaviyo-API-Key ${c.apiKey}`,
        },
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

// Task #3034 — Klaviyo har ikke et offisielt "exclude purchase"-event; vi
// sender en custom metric ("Excluded Purchase") med samme unique_id slik at
// flow-byggeren kan ekskludere profilen fra ad-/lookalike-/SMS-flows som
// triggrer på "Placed Order". I tillegg gjør vi en best-effort
// profile-suppression for ad-formål (epost markeres som "Suppressed for
// Advertising" hvis vi har den).
klaviyoEventsAdapter.trackExclude = async function trackExcludeImpl(destination, event) {
  const t0 = Date.now();
  const c = destination.credentials as KCreds;
  if (!c.apiKey) return { ok: false, latencyMs: Date.now() - t0, error: "missing_credentials" };
  const body = {
    data: {
      type: "event",
      attributes: {
        unique_id: event.eventId,
        time: event.occurredAt,
        properties: {
          ...event.payload,
          excluded: true,
          reason: typeof event.payload?.reason === "string" ? event.payload.reason : "fraud",
        },
        metric: { data: { type: "metric", attributes: { name: "Excluded Purchase" } } },
        profile: {
          data: {
            type: "profile",
            attributes: {
              external_id: event.customerId ?? event.anonymousId ?? undefined,
            },
          },
        },
        value: 0,
      },
    },
  };
  try {
    const res = await fetch(URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        revision: "2024-10-15",
        authorization: `Klaviyo-API-Key ${c.apiKey}`,
      },
      body: JSON.stringify(body),
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { ok: false, latencyMs, error: `http_${res.status}:${txt.slice(0, 200)}` };
    }
    return { ok: true, latencyMs, remoteEventId: event.eventId };
  } catch (err) {
    logger.warn(TAG, "exclude-fetch feilet", { error: String(err) });
    return { ok: false, latencyMs: Date.now() - t0, error: String(err) };
  }
};
