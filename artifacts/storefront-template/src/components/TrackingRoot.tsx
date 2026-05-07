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

import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useTracking } from "@/hooks/useTracking";
import { useAdminPreview } from "@/hooks/useAdminPreview";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { sdk } from "@/lib/sdk";
import type { FrontCapabilities } from "@matrixcore/storefront-sdk";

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

export interface TrackingRootProps {
  /** Eksplisitt overstyring av admin-preview-modus. Default (undefined)
   *  leser `window.__MATRIXCORE__.adminPreview` via `useAdminPreview()`,
   *  slik at admin-iframen kan slå på flagget uten at template-en må
   *  vite hvor den kjører. Sett til `true`/`false` for snapshot-tester
   *  eller dokumentasjons-eksempler. Når `true` og `useTracking().status
   *  === "disabled"` rendres en `FeatureOffBanner` så pilot-redaktører
   *  ser at admin har slått av sporing. I prod (default `false`) rendres
   *  fortsatt `null` — sluttkunder skal aldri se status-banner. */
  previewDisabled?: boolean;
  /** Task #1278 — egendefinert overskrift for tomt-tilstands-banneret.
   *  Når undefined faller komponenten tilbake til
   *  `frontCapabilities.disabledMessages.tracking_pixels` hvis admin har
   *  satt den, og deretter til `FeatureOffBanner`-default. */
  disabledTitle?: string;
  /** Task #1278 — egendefinert under-tekst for tomt-tilstands-banneret.
   *  Når undefined faller komponenten tilbake til
   *  `frontCapabilities.disabledDescriptions.tracking_pixels` hvis admin
   *  har satt den, og deretter til `FeatureOffBanner`-default. */
  disabledDescription?: string;
}

export function TrackingRoot({
  previewDisabled,
  disabledTitle,
  disabledDescription,
}: TrackingRootProps = {}) {
  const [location] = useLocation();
  const { track, status } = useTracking();
  const adminPreview = useAdminPreview();
  const showDisabledBanner = previewDisabled ?? adminPreview;
  const [caps, setCaps] = useState<FrontCapabilities | null>(null);

  // Task #1278 — hent fronten sin disabledMessages/disabledDescriptions for
  // `tracking_pixels` slik at pilot-redaktører kan forklare hvorfor sporing
  // er av (GDPR-vurdering, midlertidig pause osv.) gjennom samme admin-felt
  // som CookieBanner og de andre feature-bannerne. Vi henter kun når
  // banneret faktisk kan komme til å vises (admin-preview), så live
  // storefront slipper et ekstra rundetur.
  useEffect(() => {
    if (!showDisabledBanner) return;
    let cancelled = false;
    sdk
      .getCapabilities()
      .then((c) => {
        if (!cancelled) setCaps(c);
      })
      .catch(() => {
        /* caps-feil skal ikke ta ned siden — fall tilbake til default-tekst */
      });
    return () => {
      cancelled = true;
    };
  }, [showDisabledBanner]);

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

  // Task #591 — i admin-iframen (eller når previewDisabled er eksplisitt
  // overstyrt for snapshot-tester) viser vi tomt-tilstands-banneret
  // automatisk når useTracking-hooken har låst seg etter at admin har
  // skrudd av tracking_pixels-featuren. Live storefront (adminPreview
  // = false) rendrer fortsatt ingenting — ingen pilot-banner for
  // sluttkunder. Samme mønster som CookieBanner/Task #583.
  if (showDisabledBanner && status === "disabled") {
    const capsTitle = caps?.disabledMessages?.tracking_pixels?.trim() || undefined;
    const capsDescription =
      caps?.disabledDescriptions?.tracking_pixels?.trim() || undefined;
    return (
      <FeatureOffBanner
        feature="tracking_pixels"
        title={disabledTitle ?? capsTitle}
        description={disabledDescription ?? capsDescription}
      />
    );
  }

  return null;
}
