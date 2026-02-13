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

function getUtmParams(): Record<string, string | null> {
  const params = new URLSearchParams(window.location.search);
  return {
    utmSource: params.get("utm_source"),
    utmMedium: params.get("utm_medium"),
    utmCampaign: params.get("utm_campaign"),
    utmTerm: params.get("utm_term"),
    utmContent: params.get("utm_content"),
    gclid: params.get("gclid"),
    fbclid: params.get("fbclid"),
  };
}

function getDeviceType(): string {
  const ua = navigator.userAgent;
  if (/Mobi|Android/i.test(ua)) return "mobile";
  if (/Tablet|iPad/i.test(ua)) return "tablet";
  return "desktop";
}

function getBrowserName(): string {
  const ua = navigator.userAgent;
  if (ua.includes("Firefox")) return "Firefox";
  if (ua.includes("Edg")) return "Edge";
  if (ua.includes("OPR") || ua.includes("Opera")) return "Opera";
  if (ua.includes("Chrome")) return "Chrome";
  if (ua.includes("Safari")) return "Safari";
  return "Other";
}

export function usePageTracking() {
  const [location] = useLocation();
  const lastTrackedPath = useRef<string | null>(null);

  useEffect(() => {
    if (location === lastTrackedPath.current) return;
    lastTrackedPath.current = location;

    const visitorId = getVisitorId();
    const sessionId = getSessionId();
    const utm = getUtmParams();

    fetch("/api/analytics/pageview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: location,
        title: document.title,
        referrer: document.referrer || null,
        visitorId,
        sessionId,
        ...utm,
        device: getDeviceType(),
        browser: getBrowserName(),
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.sessionId) {
          setSessionId(data.sessionId);
        }
        const resolvedSessionId = data.sessionId || sessionId;
        const funnelStep = mapPageToFunnelStep(location);
        if (funnelStep && resolvedSessionId) {
          fetch("/api/analytics/funnel", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              step: funnelStep,
              visitorId,
              sessionId: resolvedSessionId,
              page: location,
              ...utm,
            }),
          }).catch(() => {});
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

function mapPageToFunnelStep(path: string): string | null {
  if (path === "/") return "landing";
  const productPages = ["/teknologi", "/ingredienser", "/virkestoffer", "/fordeler", "/slik-fungerer-det", "/maksimal-opptak"];
  if (productPages.includes(path)) return "product_view";
  if (path === "/bestill") return "checkout_start";
  if (path === "/takk") return "purchase";
  return null;
}

export function useFunnelTracking() {
  const trackFunnel = useCallback((step: string, page?: string) => {
    const visitorId = getVisitorId();
    const sessionId = getSessionId();
    const utm = getUtmParams();

    fetch("/api/analytics/funnel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        step,
        visitorId,
        sessionId,
        page: page || window.location.pathname,
        ...utm,
      }),
    }).catch((err) => {
      console.error("Funnel tracking error:", err);
    });
  }, []);

  return { trackFunnel };
}

export function useConversionTracking() {
  const trackConversion = useCallback(
    (type: string, metadata?: Record<string, unknown>, orderId?: string, value?: number) => {
      const visitorId = getVisitorId();
      const sessionId = getSessionId();
      const utm = getUtmParams();

      fetch("/api/analytics/conversion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visitorId,
          sessionId,
          orderId,
          value,
          type,
          ...utm,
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
  const { trackFunnel } = useFunnelTracking();

  return {
    trackConversion,
    trackFunnel,
    trackCTAClick: (ctaName: string) => trackConversion("cta_click", { cta: ctaName }),
    trackOrderStarted: () => {
      trackConversion("order_started");
      trackFunnel("checkout_start");
    },
    trackOrderCompleted: (orderId: string, revenue: number) => {
      trackConversion("order_completed", undefined, orderId, revenue);
      trackFunnel("purchase");
    },
    trackSubscription: (orderId: string, revenue: number) => {
      trackConversion("subscription", undefined, orderId, revenue);
      trackFunnel("purchase");
    },
  };
}
