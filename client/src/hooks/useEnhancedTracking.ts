import { useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { getVisitorId, getSessionId, getDeviceType } from "@/lib/visitor";
import { gadsTrackEngagement } from "@/lib/gadsTracking";
import { installBehaviorTracker, flushBehaviorBuffer } from "@/lib/behaviorTracker";

const globalCtaClicks: string[] = [];

export function trackCTA(ctaName: string) {
  if (window.location.pathname.startsWith("/admin")) return;
  globalCtaClicks.push(ctaName);
}

interface TouchpointData {
  scrollDepthMax: number;
  scrollDepthAvg: number;
  timeOnPageMs: number;
  ctaClicks: string[];
  ctaClickCount: number;
  formInteractions: number;
  exitIntent: boolean;
  exitIntentCount: number;
  bounced: boolean;
}

function sendViaBeacon(url: string, data: Record<string, unknown>): boolean {
  if (navigator.sendBeacon) {
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    return navigator.sendBeacon(url, blob);
  }
  return false;
}

export function useEnhancedTracking() {
  const [location] = useLocation();
  // Task #301 — adferds-tracker. Idempotent installer; sjekker /admin selv.
  useEffect(() => {
    installBehaviorTracker();
    return () => {
      // Tøm buffer før unmount/navigasjon for ikke å miste signaler
      flushBehaviorBuffer(true, true);
    };
  }, [location]);
  const pageEntryTime = useRef<number>(Date.now());
  const maxScrollDepth = useRef<number>(0);
  const scrollSum = useRef<number>(0);
  const scrollCount = useRef<number>(0);
  const ctaClicks = useRef<string[]>([]);
  const formInteractions = useRef<number>(0);
  const exitIntentCount = useRef<number>(0);
  const hasExitIntent = useRef<boolean>(false);
  const lastPage = useRef<string>(location);
  const hasSentTouchpoint = useRef<boolean>(false);

  const sendTouchpoint = useCallback((page: string, data: TouchpointData, useBeacon = false) => {
    if (page.startsWith("/admin")) return;
    const payload = {
      visitorId: getVisitorId(),
      sessionId: getSessionId(),
      page,
      scrollDepthMax: data.scrollDepthMax,
      scrollDepthAvg: data.scrollDepthAvg,
      timeOnPageMs: data.timeOnPageMs,
      ctaClicks: data.ctaClicks,
      ctaClickCount: data.ctaClickCount,
      formInteractions: data.formInteractions,
      exitIntent: data.exitIntent,
      exitIntentCount: data.exitIntentCount,
      bounced: data.bounced,
      screenWidth: window.innerWidth,
      screenHeight: window.innerHeight,
      deviceType: getDeviceType(),
    };

    if (useBeacon) {
      const sent = sendViaBeacon("/api/touchpoint", payload);
      if (sent) return;
    }

    fetch("/api/touchpoint", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  }, []);

  const flushTouchpoint = useCallback((useBeacon = false) => {
    if (hasSentTouchpoint.current) return;
    hasSentTouchpoint.current = true;

    while (globalCtaClicks.length > 0) {
      ctaClicks.current.push(globalCtaClicks.shift()!);
    }

    const timeOnPage = Date.now() - pageEntryTime.current;
    const avgScroll = scrollCount.current > 0
      ? Math.round(scrollSum.current / scrollCount.current)
      : 0;

    const touchpointData = {
      scrollDepthMax: maxScrollDepth.current,
      scrollDepthAvg: avgScroll,
      timeOnPageMs: timeOnPage,
      ctaClicks: ctaClicks.current.slice(0, 50),
      ctaClickCount: ctaClicks.current.length,
      formInteractions: formInteractions.current,
      exitIntent: hasExitIntent.current,
      exitIntentCount: exitIntentCount.current,
      bounced: timeOnPage < 10000 && maxScrollDepth.current < 25,
    };

    sendTouchpoint(lastPage.current, touchpointData, useBeacon);

    if (timeOnPage > 10000 || maxScrollDepth.current > 25) {
      gadsTrackEngagement(
        maxScrollDepth.current,
        timeOnPage,
        ctaClicks.current.length > 0 ? ctaClicks.current[ctaClicks.current.length - 1] : undefined,
      );
    }
  }, [sendTouchpoint]);

  useEffect(() => {
    if (location !== lastPage.current) {
      flushTouchpoint(false);

      lastPage.current = location;
      pageEntryTime.current = Date.now();
      maxScrollDepth.current = 0;
      scrollSum.current = 0;
      scrollCount.current = 0;
      ctaClicks.current = [];
      formInteractions.current = 0;
      exitIntentCount.current = 0;
      hasExitIntent.current = false;
      hasSentTouchpoint.current = false;
    }
  }, [location, flushTouchpoint]);

  useEffect(() => {
    const handleScroll = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const scrollHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (scrollHeight <= 0) return;
      const depth = Math.round((scrollTop / scrollHeight) * 100);
      scrollSum.current += depth;
      scrollCount.current++;
      if (depth > maxScrollDepth.current) {
        maxScrollDepth.current = depth;
      }
    };

    const handleExitIntent = (e: MouseEvent) => {
      if (e.clientY <= 5) {
        hasExitIntent.current = true;
        exitIntentCount.current++;
      }
    };

    const handleBeforeUnload = () => {
      flushTouchpoint(true);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushTouchpoint(true);
      }
    };

    let scrollTimer: ReturnType<typeof setTimeout>;
    const throttledScroll = () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(handleScroll, 200);
    };

    window.addEventListener('scroll', throttledScroll, { passive: true });
    document.addEventListener('mouseleave', handleExitIntent);
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('scroll', throttledScroll);
      document.removeEventListener('mouseleave', handleExitIntent);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearTimeout(scrollTimer);
    };
  }, [flushTouchpoint]);

  const trackCTAClick = useCallback((ctaName: string) => {
    ctaClicks.current.push(ctaName);
  }, []);

  const trackFormInteraction = useCallback(() => {
    formInteractions.current++;
  }, []);

  return {
    trackCTAClick,
    trackFormInteraction,
    getVisitorId,
    getSessionId,
  };
}
