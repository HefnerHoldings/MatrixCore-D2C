// Task #582 — Sender automatisk `page_view` hver gang kunden navigerer
// til en ny URL i storefront-template-fronten.
//
// Vi bruker wouters `useLocation` slik at både Link-baserte
// klient-navigasjoner og programatiske `setLocation`-kall trigger en
// ny `track({ eventName: "page_view", url })`.
//
// Selve låsingen ved `tracking_pixels`-disabled ligger inne i
// `useTracking`-hooken — denne komponenten har ingen egen retry-logikk.
//
// Task #806 — Når en besøkende lander med `?ref=KODE` fyrer vi i tillegg
// `referral_link_visited` én gang per (kode, kanal) i denne tab-økten,
// slik at admin-rapporten kan måle hvor mange klikk verve-kortet faktisk
// genererer per kanal (utm_medium). Dedupliserer mot sessionStorage så
// samme tab ikke teller den samme landingen flere ganger ved
// klient-rerender.

import { useEffect } from "react";
import { useLocation } from "wouter";
import { useTracking } from "@/hooks/useTracking";

const REF_VISIT_DEDUP_KEY = "matrixcore.referralVisitsSent";

function loadVisitedSet(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.sessionStorage.getItem(REF_VISIT_DEDUP_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveVisitedSet(visited: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(REF_VISIT_DEDUP_KEY, JSON.stringify(Array.from(visited)));
  } catch {
    /* sessionStorage kan være avslått (private mode) — ignorer */
  }
}

const VALID_CHANNELS = new Set([
  "native",
  "copy",
  "whatsapp",
  "sms",
  "email",
  "instagram",
]);

export function TrackingRoot() {
  const [location] = useLocation();
  const { track } = useTracking();

  useEffect(() => {
    void track({ eventName: "page_view", url: location });
  }, [location, track]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let ref: string | null = null;
    let utmMedium: string | null = null;
    try {
      const params = new URLSearchParams(window.location.search);
      ref = params.get("ref");
      utmMedium = params.get("utm_medium");
    } catch {
      return;
    }
    if (!ref) return;
    const code = ref.trim().toUpperCase();
    if (!/^[A-Z0-9-]{1,32}$/.test(code)) return;
    const channel = utmMedium && VALID_CHANNELS.has(utmMedium.toLowerCase())
      ? utmMedium.toLowerCase()
      : "unknown";
    const dedupKey = `${code}|${channel}`;
    const visited = loadVisitedSet();
    if (visited.has(dedupKey)) return;
    visited.add(dedupKey);
    saveVisitedSet(visited);
    void track({
      eventName: "referral_link_visited",
      url: window.location.pathname + window.location.search,
      payload: { code, channel },
    });
    // Vi kjører bare på mount: ?ref= er en landing-signal og skal ikke
    // re-fyres ved client-side route-bytter (page_view dekker det).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
