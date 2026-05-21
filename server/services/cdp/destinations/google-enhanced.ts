// Task #3014 — Google Enhanced Conversions (Ads API) adapter.
//
// MVP: bygger payload mot Ads sin conversion-upload; en full Ads OAuth-
// flyt er ute av scope og forventes håndtert av eksisterende Google-
// connector. Hvis credentials mangler returnerer vi `missing_credentials`
// uten å feile relayen.
//
// Credentials (i SecretStore): { accessToken, developerToken, refreshToken, loginCustomerId }
// Settings (klartekst i cdp_destinations.settings): { customerId, conversionActionId }
//   — customerId og conversionActionId er ikke secrets (de er IDer i
//     ads-kontoen), så de bor i settings. Det matcher
//     CDP_DESTINATION_CREDENTIAL_KEYS["google_enhanced_conversions"].
import type { CdpDestination } from "@shared/schema";
import { logger } from "../../../logger";
import type { EventDestinationAdapter, TrackEventResult } from "./event-types";
import type { DestinationActivationEvent } from "@shared/contracts/cdp-activation";

const TAG = "CDP/GoogleEnhanced";

interface GCreds { developerToken?: string; accessToken?: string; refreshToken?: string; loginCustomerId?: string }
interface GSettings { customerId?: string; conversionActionId?: string }

export const googleEnhancedAdapter: EventDestinationAdapter = {
  type: "google_enhanced_conversions",
  validate(destination: CdpDestination): void {
    const s = destination.settings as GSettings;
    if (!s.customerId) {
      throw new Error("google_enhanced_conversions: settings.customerId mangler");
    }
    if (!s.conversionActionId) {
      throw new Error("google_enhanced_conversions: settings.conversionActionId mangler");
    }
  },
  async trackEvent(destination, event): Promise<TrackEventResult> {
    const t0 = Date.now();
    const s = destination.settings as GSettings;
    const c = destination.credentials as GCreds;
    if (!c.accessToken || !c.developerToken || !s.customerId || !s.conversionActionId) {
      return { ok: false, latencyMs: Date.now() - t0, error: "missing_credentials" };
    }
    if (!event.conversion) {
      return { ok: false, latencyMs: Date.now() - t0, error: "not_a_conversion_event" };
    }
    const url = `https://googleads.googleapis.com/v17/customers/${s.customerId}:uploadClickConversions`;
    const body = {
      conversions: [{
        conversionAction: `customers/${s.customerId}/conversionActions/${s.conversionActionId}`,
        conversionDateTime: formatGoogleDateTime(new Date(event.occurredAt)),
        currencyCode: event.conversion.currency,
        conversionValue: event.conversion.valueOre / 100,
        orderId: event.conversion.orderId,
        userIdentifiers: [
          event.hashedEmail ? { hashedEmail: event.hashedEmail } : null,
          event.hashedPhone ? { hashedPhoneNumber: event.hashedPhone } : null,
        ].filter(Boolean),
      }],
      partialFailure: true,
    };
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${c.accessToken}`,
          "developer-token": c.developerToken,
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

// Task #3034 — Google Ads har et offisielt endepunkt for å trekke tilbake
// konverteringer: `:uploadConversionAdjustments` med adjustmentType=RETRACTION.
// Krever samme orderId som ble brukt ved den opprinnelige conversion-upload
// for å koble adjustment til riktig konvertering.
googleEnhancedAdapter.trackExclude = async function trackExcludeImpl(destination, event) {
  const t0 = Date.now();
  const s = destination.settings as { customerId?: string; conversionActionId?: string };
  const c = destination.credentials as { developerToken?: string; accessToken?: string };
  if (!c.accessToken || !c.developerToken || !s.customerId || !s.conversionActionId) {
    return { ok: false, latencyMs: Date.now() - t0, error: "missing_credentials" };
  }
  if (!event.conversion?.orderId) {
    return { ok: false, latencyMs: Date.now() - t0, error: "not_a_conversion_event" };
  }
  const url = `https://googleads.googleapis.com/v17/customers/${s.customerId}:uploadConversionAdjustments`;
  const body = {
    conversionAdjustments: [{
      conversionAction: `customers/${s.customerId}/conversionActions/${s.conversionActionId}`,
      adjustmentType: "RETRACTION",
      adjustmentDateTime: formatGoogleDateTime(new Date()),
      orderId: event.conversion.orderId,
    }],
    partialFailure: true,
  };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${c.accessToken}`,
        "developer-token": c.developerToken,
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
    logger.warn(TAG, "retraction-fetch feilet", { error: String(err) });
    return { ok: false, latencyMs: Date.now() - t0, error: String(err) };
  }
};

function formatGoogleDateTime(d: Date): string {
  // YYYY-MM-DD HH:MM:SS+00:00
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+00:00`;
}
