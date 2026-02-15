import { useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";

const VISITOR_ID_KEY = "rt_visitor_id";

function getVisitorId(): string {
  let id = localStorage.getItem(VISITOR_ID_KEY);
  if (!id) {
    id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    localStorage.setItem(VISITOR_ID_KEY, id);
  }
  return id;
}

function getSessionId(): string | null {
  return sessionStorage.getItem("rt_session_id");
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

export function useEnhancedTracking() {
  const [location] = useLocation();
  const pageEntryTime = useRef<number>(Date.now());
  const scrollDepths = useRef<number[]>([]);
  const maxScrollDepth = useRef<number>(0);
  const ctaClicks = useRef<string[]>([]);
  const formInteractions = useRef<number>(0);
  const exitIntentCount = useRef<number>(0);
  const hasExitIntent = useRef<boolean>(false);
  const lastPage = useRef<string>(location);
  const hasSentTouchpoint = useRef<boolean>(false);

  const sendTouchpoint = useCallback((page: string, data: TouchpointData) => {
    const visitorId = getVisitorId();
    const sessionId = getSessionId();

    fetch("/api/touchpoint", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        visitorId,
        sessionId,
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
        deviceType: /Mobi|Android/i.test(navigator.userAgent) ? "mobile" : /Tablet|iPad/i.test(navigator.userAgent) ? "tablet" : "desktop",
      }),
    }).catch(() => {});
  }, []);

  const flushTouchpoint = useCallback(() => {
    if (hasSentTouchpoint.current) return;
    hasSentTouchpoint.current = true;

    const timeOnPage = Date.now() - pageEntryTime.current;
    const avgScroll = scrollDepths.current.length > 0
      ? Math.round(scrollDepths.current.reduce((a, b) => a + b, 0) / scrollDepths.current.length)
      : 0;

    sendTouchpoint(lastPage.current, {
      scrollDepthMax: maxScrollDepth.current,
      scrollDepthAvg: avgScroll,
      timeOnPageMs: timeOnPage,
      ctaClicks: ctaClicks.current,
      ctaClickCount: ctaClicks.current.length,
      formInteractions: formInteractions.current,
      exitIntent: hasExitIntent.current,
      exitIntentCount: exitIntentCount.current,
      bounced: timeOnPage < 10000 && maxScrollDepth.current < 25,
    });
  }, [sendTouchpoint]);

  useEffect(() => {
    if (location !== lastPage.current) {
      flushTouchpoint();

      lastPage.current = location;
      pageEntryTime.current = Date.now();
      scrollDepths.current = [];
      maxScrollDepth.current = 0;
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
      scrollDepths.current.push(depth);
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
      flushTouchpoint();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushTouchpoint();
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
