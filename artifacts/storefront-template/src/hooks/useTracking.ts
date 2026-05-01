// Task #563 — useTracking-hook for storefront-template.
//
// Tynt wrapper rundt `sdk.trackEvent` som:
//   1. fanger `FeatureDisabledError("tracking_pixels")` deterministisk
//      (samme `isFeatureDisabled`-mønster som Product/Portal/Checkout),
//   2. setter status til `"disabled"` så fremtidige `track()`-kall blir
//      no-ops — ingen retry-storm mot et endepunkt admin har slått av,
//   3. eksponerer testbar `status`/`lastError` så UI kan reagere
//      (toast, debug-banner i admin-preview etc.).
//
// Andre feil (nettverk, 5xx) logges som warning og settes på `lastError`
// uten å låse hooken — slik at en midlertidig feil ikke skrur av
// tracking permanent.

import { useCallback, useRef, useState } from "react";
import { sdk } from "@/lib/sdk";
import {
  isFeatureDisabled,
  type TrackingEventRequest,
} from "@matrixcore/storefront-sdk";

export type TrackingStatus = "idle" | "ok" | "disabled" | "error";

export interface UseTrackingResult {
  status: TrackingStatus;
  lastError: unknown;
  track: (event: TrackingEventRequest) => Promise<void>;
}

export function useTracking(): UseTrackingResult {
  const [status, setStatus] = useState<TrackingStatus>("idle");
  const [lastError, setLastError] = useState<unknown>(null);
  // Refs for å unngå at en `track()` som startet før render-loop ender
  // opp med å sende én ekstra kall etter at vi alt har låst hooken.
  const disabledRef = useRef(false);

  const track = useCallback(async (event: TrackingEventRequest) => {
    if (disabledRef.current) return; // No-op: ingen retry-storm.
    try {
      await sdk.trackEvent(event);
      setStatus("ok");
      setLastError(null);
    } catch (e) {
      if (isFeatureDisabled(e, "tracking_pixels")) {
        disabledRef.current = true;
        setStatus("disabled");
        setLastError(e);
        // Logg én gang så pilot-redaktører ser i konsollen at admin
        // har slått av tracking; ingen re-try.
        console.info("tracking disabled for front", e);
        return;
      }
      console.warn("tracking failed", e);
      setStatus("error");
      setLastError(e);
    }
  }, []);

  return { status, lastError, track };
}
