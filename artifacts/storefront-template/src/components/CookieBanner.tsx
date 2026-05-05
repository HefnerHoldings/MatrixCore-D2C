// Task #563 — CookieBanner-komponent for storefront-template.
// Task #583 — auto-detekt admin-preview via runtime-flagg.
//
// Kaller `sdk.getCookieBanner()` ved mount og fanger
// `FeatureDisabledError("cookie_banner")` deterministisk via
// `isFeatureDisabled` (samme mønster som Product/Portal/Checkout).
//
// Default-oppførsel når admin har slått av cookie_banner: rendre
// ingenting — slik at sluttkunder ikke får en hvit boks/CMP de ikke har
// satt opp. I admin-preview-iframen settes
// `window.__MATRIXCORE__.adminPreview = true`, og da plukker
// `useAdminPreview()` opp flagget automatisk og viser standard
// `FeatureOffBanner` med `data-testid="banner-cookie_banner-disabled"`
// så pilot-redaktører ser at funksjonen er av — uten at template-en må
// vite hvor den kjører.
//
// `previewDisabled`-propen finnes fortsatt som eksplisitt overstyring
// (snapshot-tester, dokumentasjons-eksempler). Settes den til `true`
// eller `false` vinner den over runtime-flagget; er den `undefined`
// (default) brukes auto-deteksjonen.

import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { useAdminPreview } from "@/hooks/useAdminPreview";
import {
  isFeatureDisabled,
  type CookieBannerConfig,
} from "@matrixcore/storefront-sdk";

export interface CookieBannerProps {
  /** Eksplisitt overstyring av admin-preview-modus. Default (undefined)
   *  leser `window.__MATRIXCORE__.adminPreview` via `useAdminPreview()`,
   *  slik at admin-iframen kan slå på flagget uten at template-en må
   *  vite hvor den kjører. Sett til `true`/`false` for snapshot-tester
   *  eller dokumentasjons-eksempler. */
  previewDisabled?: boolean;
  /** Egendefinert overskrift for tomt-tilstands-banneret (admin kan
   *  overstyre via `frontCapabilities.disabledMessages.cookie_banner`). */
  disabledTitle?: string;
  /** Task #574 — egendefinert under-tekst i av-banneret (admin kan
   *  overstyre via `frontCapabilities.disabledDescriptions.cookie_banner`).
   *  Når undefined faller FeatureOffBanner tilbake til default-fallback. */
  disabledDescription?: string;
}

type State =
  | { kind: "loading" }
  | { kind: "ready"; config: CookieBannerConfig }
  | { kind: "disabled" }
  | { kind: "error" };

export function CookieBanner({ previewDisabled, disabledTitle, disabledDescription }: CookieBannerProps = {}) {
  const adminPreview = useAdminPreview();
  const showDisabledBanner = previewDisabled ?? adminPreview;
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    sdk
      .getCookieBanner()
      .then((config) => {
        if (!cancelled) setState({ kind: "ready", config });
      })
      .catch((e) => {
        if (cancelled) return;
        if (isFeatureDisabled(e, "cookie_banner")) {
          setState({ kind: "disabled" });
        } else {
          // Cookie-banner-feil skal aldri ta ned siden — logg og skjul.
          console.warn("cookie banner failed", e);
          setState({ kind: "error" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.kind === "disabled") {
    if (!showDisabledBanner) return null;
    return <FeatureOffBanner feature="cookie_banner" title={disabledTitle} description={disabledDescription} />;
  }

  if (state.kind !== "ready") return null;
  if (!state.config.enabled) return null;

  const { config } = state;
  return (
    <aside
      role="dialog"
      aria-label="Cookie-samtykke"
      data-testid="banner-cookie-content"
      style={{
        position: "fixed",
        left: 16,
        right: 16,
        bottom: config.position === "top" ? "auto" : 16,
        top: config.position === "top" ? 16 : "auto",
        background: "#fff",
        border: "1px solid #d9d9d9",
        borderRadius: 6,
        padding: "1rem",
        boxShadow: "0 4px 16px rgba(0,0,0,0.08)",
        zIndex: 1000,
      }}
    >
      <p data-testid="text-cookie-categories">
        Vi bruker informasjonskapsler for:{" "}
        {config.categories.map((c) => c.label).join(", ")}.
      </p>
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button type="button" data-testid="button-cookie-accept">
          {config.acceptAllLabel}
        </button>
        <button type="button" data-testid="button-cookie-reject">
          {config.rejectAllLabel}
        </button>
        <button type="button" data-testid="button-cookie-customize">
          {config.customizeLabel}
        </button>
      </div>
    </aside>
  );
}
