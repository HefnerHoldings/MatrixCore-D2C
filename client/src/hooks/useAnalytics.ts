import { useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { fbTrackPageView, generateEventId } from "@/lib/fbTracking";
import { gadsTrackViewItem } from "@/lib/gadsTracking";
import { getVisitorId, getSessionId, setSessionId, getUtmParams, getDeviceType, getBrowserName, getEnrichedVisitorData, incrementVisitCount, detectAdBlocker } from "@/lib/visitor";

function isAdminPath(path?: string): boolean {
  const p = path || window.location.pathname;
  return p.startsWith("/admin");
}

function sendDuration(url: string, durationMs: number) {
  if (durationMs < 1000 || durationMs > 1800000) return;
  if (isAdminPath(url)) return;
  const payload = JSON.stringify({
    url,
    duration: Math.round(durationMs / 1000),
    visitorId: getVisitorId(),
    sessionId: getSessionId(),
  });
  if (navigator.sendBeacon) {
    navigator.sendBeacon("/api/analytics/duration", new Blob([payload], { type: "application/json" }));
  } else {
    fetch("/api/analytics/duration", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(() => {});
  }
}

export function usePageTracking() {
  const [location] = useLocation();
  const lastTrackedPath = useRef<string | null>(null);
  const pageEnteredAt = useRef<number>(Date.now());

  useEffect(() => {
    if (location === lastTrackedPath.current) return;

    if (lastTrackedPath.current !== null) {
      const elapsed = Date.now() - pageEnteredAt.current;
      sendDuration(lastTrackedPath.current, elapsed);
    }

    lastTrackedPath.current = location;
    pageEnteredAt.current = Date.now();

    if (isAdminPath(location)) return;

    incrementVisitCount();

    const visitorId = getVisitorId();
    const sessionId = getSessionId();
    const utm = getUtmParams();
    const sharedEventId = generateEventId();

    const enrichedData = sessionId ? {} : getEnrichedVisitorData();
    const sendPageview = (adBlockerResult?: boolean) => {
      if (adBlockerResult !== undefined && !sessionId) {
        (enrichedData as Record<string, unknown>).adBlocker = adBlockerResult;
      }
      fetch("/api/analytics/pageview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: location,
          title: document.title,
          referrer: document.referrer || null,
          visitorId,
          sessionId,
          eventId: sharedEventId,
          ...utm,
          device: getDeviceType(),
          browser: getBrowserName(),
          ...enrichedData,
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
    };

    if (!sessionId) {
      detectAdBlocker().then(sendPageview).catch(() => sendPageview(false));
    } else {
      sendPageview();
    }

    fbTrackPageView(undefined, sharedEventId).catch((err) => {
      console.error("FB PageView tracking error:", err);
    });

    const pageType = mapPageToPageType(location);
    if (typeof window.gtag === "function") {
      window.gtag("event", "page_view", {
        page_location: window.location.href,
        page_path: location,
        page_type: pageType,
      });
    }

    const viewItemPages = ["/", "/teknologi", "/virkestoffer"];
    if (viewItemPages.includes(location)) {
      gadsTrackViewItem();
    }
  }, [location]);

  useEffect(() => {
    const handleUnload = () => {
      if (lastTrackedPath.current) {
        sendDuration(lastTrackedPath.current, Date.now() - pageEnteredAt.current);
      }
    };
    window.addEventListener("beforeunload", handleUnload);
    return () => window.removeEventListener("beforeunload", handleUnload);
  }, []);
}

function mapPageToPageType(path: string): string {
  if (path === "/") return "landing";
  if (path.startsWith("/lp/")) return "landing_page";
  if (path === "/retarget") return "retarget";
  if (path === "/bestill") return "checkout";
  if (path === "/takk") return "thank_you";
  if (path === "/erfaringer") return "reviews";
  if (path.startsWith("/historier")) return "case_study";
  if (path.startsWith("/blogg")) return "blog";
  const productInfoPages = ["/teknologi", "/virkestoffer", "/om-oss", "/ingredienser", "/fordeler", "/slik-fungerer-det", "/maksimal-opptak"];
  if (productInfoPages.includes(path)) return "product_info";
  if (["/vilkar", "/integritetspolicy", "/angrerett-retur"].includes(path)) return "legal";
  if (path === "/support") return "support";
  return "other";
}

function mapPageToFunnelStep(path: string): string | null {
  if (path === "/") return "landing";
  if (path.startsWith("/lp/")) return "landing";
  if (path === "/retarget") return "landing";
  const productPages = ["/teknologi", "/ingredienser", "/virkestoffer", "/fordeler", "/slik-fungerer-det", "/maksimal-opptak"];
  if (productPages.includes(path)) return "product_view";
  if (path === "/erfaringer" || path.startsWith("/historier")) return "social_proof";
  if (path === "/bestill") return "checkout_start";
  if (path === "/takk") return "purchase";
  return null;
}

export function useFunnelTracking() {
  const trackFunnel = useCallback((step: string, page?: string) => {
    if (isAdminPath()) return;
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
      if (isAdminPath()) return;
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
    trackReviewCompleted: (metadata?: Record<string, unknown>) => {
      trackConversion("review_completed", metadata);
    },
    trackVideoReviewUploaded: () => {
      trackConversion("video_review_uploaded");
    },
    trackVideoPlay: (videoId: string, page: string) => {
      trackConversion("video_play", { videoId, page });
    },
    trackShareClick: (platform: string) => {
      trackConversion("share_click", { platform });
    },
  };
}
