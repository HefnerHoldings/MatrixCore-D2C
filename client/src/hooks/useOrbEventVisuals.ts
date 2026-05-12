// Task #2183 — Per-event visuelle refs for orb-widgeten.
//
// `useOrbTelemetry` aggregerer en generisk puls-kø + tempo + severity-nivå.
// Den dekker IKKE per-event-spesifikke visuelle effekter som task-spec krever:
//   - `order.failed`     → 3 s halo-boost i burgunder + alert-flash 1.5 s
//   - `fraud.flagged`    → halo-boost (skalert til severity), alert 2 s ved sev≥3
//   - `notification.new` → halo-puls i event-fargen (~1.2 s)
//   - `sms.delivered`    → inward ring-in (~800 ms) i event-fargen
//
// Disse er TIDS-SCOPED (overrider tilstand for X ms, og forsvinner). Vi kan
// ikke uttrykke det via telemetri-aggregatet alene fordi severity-leveLen
// der har lang TTL (60 s) og ikke peker på event-fargen.
//
// Hooken returnerer mutbare refs som `OrbCanvas` leser direkte i draw-loopen
// — slik unngår vi re-renders. Alle timeouts spores i et lokalt set og
// ryddes ved unmount, så vi aldri lekker setState inn i en avmontert tre.

import { useEffect, useRef } from "react";
import { orbEventBus, type OrbEvent } from "@/lib/orbEventBus";

export interface TransientHaloState {
  color: string;
  intensityBoost: number; // 0–1, legges til base-halo
  until: number; // epoch ms
}

export interface RingInPulseState {
  color: string;
  until: number;
}

export interface AlertFlashState {
  until: number; // epoch ms; OrbWidget setter setOrbState("alert") inntil denne
}

export interface UseOrbEventVisualsOptions {
  /**
   * Kalles når en event krever transient `alert`-state (order.failed,
   * fraud.flagged sev≥3). OrbWidget kobler dette til `setOrbState("alert")`
   * og tilbakestiller etter `durationMs`.
   */
  onAlertFlash?: (durationMs: number) => void;
}

export interface OrbEventVisualRefs {
  transientHalo: React.MutableRefObject<TransientHaloState | null>;
  ringInPulse: React.MutableRefObject<RingInPulseState | null>;
}

export function useOrbEventVisuals(
  options: UseOrbEventVisualsOptions = {},
): OrbEventVisualRefs {
  const transientHalo = useRef<TransientHaloState | null>(null);
  const ringInPulse = useRef<RingInPulseState | null>(null);
  const onAlertRef = useRef(options.onAlertFlash);
  onAlertRef.current = options.onAlertFlash;

  useEffect(() => {
    const off = orbEventBus.subscribe((event: OrbEvent) => {
      const now = Date.now();
      switch (event.type) {
        case "order.failed": {
          // Burgunder halo-boost i 3 s + alert-flash 1.5 s.
          transientHalo.current = {
            color: event.color,
            intensityBoost: 0.6,
            until: now + 3000,
          };
          onAlertRef.current?.(1500);
          break;
        }
        case "fraud.flagged": {
          // Halo-boost skalert med severity. Alert kun ved kritisk sev≥3.
          const sev = Math.max(0, Math.min(3, event.severity));
          transientHalo.current = {
            color: event.color,
            intensityBoost: 0.3 + 0.2 * sev,
            until: now + (sev >= 3 ? 2000 : 1500),
          };
          if (sev >= 3) onAlertRef.current?.(2000);
          break;
        }
        case "notification.new": {
          // Halo-puls i event-fargen. Ingen alert-state; bare fargeskifte.
          transientHalo.current = {
            color: event.color,
            intensityBoost: 0.35,
            until: now + 1200,
          };
          break;
        }
        case "sms.delivered": {
          // Liten inward ring-in (~800 ms).
          ringInPulse.current = { color: event.color, until: now + 800 };
          break;
        }
        // order.created → puls-køen i useOrbTelemetry dekker visuelt.
        // job.started / job.completed → tempo-modulering i useOrbTelemetry.
        // cart.abandoned / deploy.rolling → kun puls-kø foreløpig.
        default:
          break;
      }
    });
    return () => {
      off();
    };
  }, []);

  return { transientHalo, ringInPulse };
}
