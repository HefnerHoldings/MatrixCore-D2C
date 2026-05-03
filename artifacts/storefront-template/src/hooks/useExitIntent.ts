// useExitIntent-hook.
//
// Overvåker mus-bevegelse (desktop) og scroll-mønster + tilbake-knapp
// (mobil) for å oppdage at brukeren er på vei ut av siden, og trigger
// callback nøyaktig én gang per økt. "Vist" eller "avvist" lagres i
// `sessionStorage` under nøkkelen `mc_exit_intent_shown` slik at samme
// bruker ikke får overlay flere ganger på samme besøk.
//
// Hooken er bevisst tynn — den kaller bare `onTrigger` når et exit-
// signal oppdages og dedup-flagget ikke er satt. Konsumenten (overlay-
// komponenten) styrer selv om brukeren godtok eller avviste.

import { useEffect, useRef } from "react";

export const EXIT_INTENT_STORAGE_KEY = "mc_exit_intent_shown";

export interface ExitIntentOptions {
  /** Skru av hele hooken (admin har deaktivert featuren). */
  enabled?: boolean;
  /** Topp-grense i piksler — mus over dette → exit-intent. */
  topThresholdPx?: number;
  /** Mobil: scroll-up av minst N piksler i løpet av M ms → exit. */
  scrollUpDeltaPx?: number;
  scrollUpWindowMs?: number;
  /** Override storage (test). */
  storage?: Pick<Storage, "getItem" | "setItem">;
}

export function useExitIntent(onTrigger: () => void, opts: ExitIntentOptions = {}): void {
  const triggeredRef = useRef(false);
  useEffect(() => {
    if (opts.enabled === false) return;
    const storage = opts.storage ?? (typeof sessionStorage !== "undefined" ? sessionStorage : null);
    if (!storage) return;
    if (storage.getItem(EXIT_INTENT_STORAGE_KEY)) return;

    const topThreshold = opts.topThresholdPx ?? 10;
    const scrollDelta = opts.scrollUpDeltaPx ?? 250;
    const scrollWindow = opts.scrollUpWindowMs ?? 800;

    let lastScrollY = typeof window !== "undefined" ? window.scrollY : 0;
    let lastScrollTs = Date.now();

    const trigger = () => {
      if (triggeredRef.current) return;
      triggeredRef.current = true;
      try { storage.setItem(EXIT_INTENT_STORAGE_KEY, "1"); } catch { /* private mode */ }
      onTrigger();
    };

    const onMouseLeave = (e: MouseEvent) => {
      if (e.clientY <= topThreshold) trigger();
    };
    const onScroll = () => {
      const now = Date.now();
      const y = window.scrollY;
      if (now - lastScrollTs < scrollWindow && lastScrollY - y > scrollDelta && y < 200) {
        trigger();
      }
      lastScrollY = y;
      lastScrollTs = now;
    };
    const onPopState = () => {
      // Mobil: tilbake-knapp er et exit-signal når siden ellers var aktiv.
      trigger();
    };

    document.addEventListener("mouseleave", onMouseLeave);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("mouseleave", onMouseLeave);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("popstate", onPopState);
    };
  }, [onTrigger, opts.enabled, opts.topThresholdPx, opts.scrollUpDeltaPx, opts.scrollUpWindowMs, opts.storage]);
}
