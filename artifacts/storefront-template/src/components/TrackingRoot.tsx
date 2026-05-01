// Task #582 — Sender automatisk `page_view` hver gang kunden navigerer
// til en ny URL i storefront-template-fronten.
//
// Vi bruker wouters `useLocation` slik at både Link-baserte
// klient-navigasjoner og programatiske `setLocation`-kall trigger en
// ny `track({ eventName: "page_view", url })`.
//
// Selve låsingen ved `tracking_pixels`-disabled ligger inne i
// `useTracking`-hooken — denne komponenten har ingen egen retry-logikk.

import { useEffect } from "react";
import { useLocation } from "wouter";
import { useTracking } from "@/hooks/useTracking";

export function TrackingRoot() {
  const [location] = useLocation();
  const { track } = useTracking();

  useEffect(() => {
    void track({ eventName: "page_view", url: location });
  }, [location, track]);

  return null;
}
