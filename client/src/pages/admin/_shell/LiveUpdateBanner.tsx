// Task #2385 — Subtil banner som vises i drawers/overlays når data
// oppdateres i en annen browser-tab. Lytter på BroadcastChannel og en
// fallback-event på `window`.
//
// Bruk:
//   <LiveUpdateBanner channel="orders" recordId={ordreId} onRefetch={() => qc.invalidate(...)} />
//
// Andre tab kaller `notifyLiveUpdate("orders", id, source)` etter mutasjon.
import { useEffect, useState } from "react";

type LiveUpdatePayload = { channel: string; recordId?: string; source?: string; ts: number };

const CHANNEL_NAME = "matrixcore-live-updates";
const EVENT_NAME = "matrixcore:live-update";

let bc: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined") return null;
  if (bc) return bc;
  if (typeof BroadcastChannel === "undefined") return null;
  bc = new BroadcastChannel(CHANNEL_NAME);
  return bc;
}

export function notifyLiveUpdate(channel: string, recordId?: string, source = "admin") {
  const payload: LiveUpdatePayload = { channel, recordId, source, ts: Date.now() };
  const ch = getChannel();
  if (ch) {
    try { ch.postMessage(payload); } catch { /* noop */ }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: payload }));
  }
}

export function LiveUpdateBanner({
  channel,
  recordId,
  onRefetch,
  label = "Denne posten ble oppdatert i en annen fane.",
  actionLabel = "Last på nytt",
}: {
  channel: string;
  recordId?: string;
  onRefetch?: () => void;
  label?: string;
  actionLabel?: string;
}) {
  const [pending, setPending] = useState<LiveUpdatePayload | null>(null);

  useEffect(() => {
    const handle = (payload: LiveUpdatePayload) => {
      if (payload.channel !== channel) return;
      if (recordId && payload.recordId && payload.recordId !== recordId) return;
      setPending(payload);
    };
    const onMessage = (ev: MessageEvent<LiveUpdatePayload>) => handle(ev.data);
    const onWindowEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<LiveUpdatePayload>).detail;
      if (detail) handle(detail);
    };
    const ch = getChannel();
    ch?.addEventListener("message", onMessage as EventListener);
    if (typeof window !== "undefined") {
      window.addEventListener(EVENT_NAME, onWindowEvent);
    }
    return () => {
      ch?.removeEventListener("message", onMessage as EventListener);
      if (typeof window !== "undefined") {
        window.removeEventListener(EVENT_NAME, onWindowEvent);
      }
    };
  }, [channel, recordId]);

  if (!pending) return null;
  return (
    <div
      className="flex items-center justify-between gap-3 px-3 py-1.5 text-[11px] border-b border-amber-300/40 bg-amber-50 text-amber-900"
      role="status"
      aria-live="polite"
      data-testid={`banner-live-update-${channel}`}
    >
      <span className="flex items-center gap-2">
        <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
        <span>{label}</span>
      </span>
      <div className="flex items-center gap-2">
        {onRefetch && (
          <button
            type="button"
            onClick={() => { setPending(null); onRefetch(); }}
            className="font-medium underline decoration-amber-500/60 hover:decoration-amber-700"
            data-testid={`button-live-update-refetch-${channel}`}
          >
            {actionLabel}
          </button>
        )}
        <button
          type="button"
          onClick={() => setPending(null)}
          className="text-amber-700/70 hover:text-amber-900"
          aria-label="Lukk varsel"
          data-testid={`button-live-update-dismiss-${channel}`}
        >
          ×
        </button>
      </div>
    </div>
  );
}
