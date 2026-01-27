import { useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { fbTrackPageView } from "@/lib/fbTracking";

const VISITOR_ID_KEY = "rt_visitor_id";
const SESSION_ID_KEY = "rt_session_id";

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

function getVisitorId(): string {
  let visitorId = localStorage.getItem(VISITOR_ID_KEY);
  if (!visitorId) {
    visitorId = generateId();
    localStorage.setItem(VISITOR_ID_KEY, visitorId);
  }
  return visitorId;
}

function getSessionId(): string | null {
  return sessionStorage.getItem(SESSION_ID_KEY);
}

function setSessionId(id: string): void {
  sessionStorage.setItem(SESSION_ID_KEY, id);
}

export function usePageTracking() {
  const [location] = useLocation();
  const lastTrackedPath = useRef<string | null>(null);

  useEffect(() => {
    if (location === lastTrackedPath.current) return;
    lastTrackedPath.current = location;

    const visitorId = getVisitorId();
    const sessionId = getSessionId();

    fetch("/api/analytics/pageview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: location,
        title: document.title,
        referrer: document.referrer || null,
        visitorId,
        sessionId,
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.sessionId) {
          setSessionId(data.sessionId);
        }
      })
      .catch((err) => {
        console.error("Analytics pageview error:", err);
      });

    fbTrackPageView().catch((err) => {
      console.error("FB PageView tracking error:", err);
    });
  }, [location]);
}

export function useConversionTracking() {
  const trackConversion = useCallback(
    (type: string, metadata?: Record<string, unknown>, orderId?: string, value?: number) => {
      const visitorId = getVisitorId();
      const sessionId = getSessionId();
      
      // Get UTM parameters from URL
      const urlParams = new URLSearchParams(window.location.search);

      fetch("/api/analytics/conversion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visitorId,
          sessionId,
          orderId,
          value,
          utmSource: urlParams.get("utm_source"),
          utmMedium: urlParams.get("utm_medium"),
          utmCampaign: urlParams.get("utm_campaign"),
          landingPage: window.location.pathname,
        }),
      }).catch((err) => {
        console.error("Analytics conversion error:", err);
      });
    },
    []
  );

  return { trackConversion };
}

export function useAnalytics() {
  usePageTracking();
  const { trackConversion } = useConversionTracking();

  return {
    trackConversion,
    trackCTAClick: (ctaName: string) => trackConversion("cta_click", { cta: ctaName }),
    trackOrderStarted: () => trackConversion("order_started"),
    trackOrderCompleted: (orderId: string, revenue: number) =>
      trackConversion("order_completed", undefined, orderId, revenue),
    trackSubscription: (orderId: string, revenue: number) =>
      trackConversion("subscription", undefined, orderId, revenue),
  };
}
