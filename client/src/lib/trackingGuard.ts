// Task #225 — browser-side tracking-guard.
//
// Fronten ringer aldri Meta Pixel direkte med ordre-data uten å gå
// gjennom denne guarden. Guarden:
//   1. ser på orders.trackingGateStatus fra serveren
//   2. fyrer kun hvis 'approved'
//   3. ved 'pending_review' poller den /api/order/:id/tracking-state hvert 5s
//      i opp til 5min, så fyrer hvis godkjent
//   4. ved 'discarded' fyrer den ALDRI
//
// Bruk:
//   import { fireOrPoll } from "@/lib/trackingGuard";
//   fireOrPoll(orderId, gateStatus, () => window.fbq?.("track", "Purchase", {...}));
export type TrackingGateStatus = "approved" | "pending_review" | "discarded";

const POLL_INTERVAL_MS = 5_000;
const POLL_MAX_MS = 5 * 60_000;

export interface TrackingStateResponse {
  ok: boolean;
  orderId: string;
  trackingGateStatus: TrackingGateStatus;
  firedAt: string | null;
}

export async function fetchTrackingState(orderId: string): Promise<TrackingStateResponse | null> {
  try {
    const r = await fetch(`/api/order/${encodeURIComponent(orderId)}/tracking-state`, {
      credentials: "include",
    });
    if (!r.ok) return null;
    return (await r.json()) as TrackingStateResponse;
  } catch {
    return null;
  }
}

/**
 * Fyrer event-builderen *kun* hvis tracking-gaten er åpen.
 * - approved → fyrer med en gang
 * - discarded → ignorerer (logger til console.debug)
 * - pending_review → poller 5s × 60 (5min) til den blir approved/discarded
 */
export async function fireOrPoll(
  orderId: string,
  initialGate: TrackingGateStatus,
  eventBuilder: () => void | Promise<void>,
  opts: { onResolved?: (status: TrackingGateStatus) => void } = {},
): Promise<void> {
  if (initialGate === "approved") {
    await safeFire(eventBuilder);
    opts.onResolved?.("approved");
    return;
  }
  if (initialGate === "discarded") {
    if (typeof console !== "undefined") {
      console.debug("[trackingGuard] discarded — ikke fyrer event for ordre", orderId);
    }
    opts.onResolved?.("discarded");
    return;
  }
  // pending_review → poll
  const startedAt = Date.now();
  while (Date.now() - startedAt < POLL_MAX_MS) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    const state = await fetchTrackingState(orderId);
    if (!state) continue;
    if (state.trackingGateStatus === "approved") {
      await safeFire(eventBuilder);
      opts.onResolved?.("approved");
      return;
    }
    if (state.trackingGateStatus === "discarded") {
      opts.onResolved?.("discarded");
      return;
    }
  }
  if (typeof console !== "undefined") {
    console.debug("[trackingGuard] poll-timeout for ordre", orderId);
  }
  opts.onResolved?.("pending_review");
}

async function safeFire(builder: () => void | Promise<void>): Promise<void> {
  try {
    const result = builder();
    if (result instanceof Promise) await result;
  } catch (err) {
    if (typeof console !== "undefined") {
      console.warn("[trackingGuard] event-builder kastet feil:", err);
    }
  }
}
