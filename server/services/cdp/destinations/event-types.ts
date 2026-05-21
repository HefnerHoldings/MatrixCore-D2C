// Task #3014 — Event-tracking-grensesnitt for destinasjons-adaptere.
//
// Audience-sync (sync/syncDelta) finnes allerede i destinations/types.ts.
// Dette grensesnittet er for SERVER-SIDE EVENT-RELAY (Meta CAPI, TikTok
// Events API, Google Enhanced Conversions, Klaviyo events): én event
// pr. kall, ofte i sanntid like etter checkout-commit.
import type { CdpDestination } from "@shared/schema";
import type { DestinationActivationEvent } from "@shared/contracts/cdp-activation";

export interface TrackEventResult {
  ok: boolean;
  latencyMs: number;
  remoteEventId?: string | null;
  error?: string;
}

export interface EventDestinationAdapter {
  type: string;
  /** Lett validering — kastes ved manglende settings. */
  validate(destination: CdpDestination): void;
  /** Send et enkelt event. Skal være idempotent på `event.eventId`. */
  trackEvent(destination: CdpDestination, event: DestinationActivationEvent): Promise<TrackEventResult>;
}
