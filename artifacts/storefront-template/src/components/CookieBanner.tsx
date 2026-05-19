// Task #563 — CookieBanner-komponent for storefront-template.
// Task #583 — auto-detekt admin-preview via runtime-flagg.
// Task #862 — persistér besøkerens valg i localStorage så banneret ikke
//             dukker opp på nytt ved hvert sidebytte, og rapportér valget
//             til back-end via `sdk.recordCookieConsent`.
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

import { useEffect, useMemo, useState } from "react";
import { sdk } from "@/lib/sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { useAdminPreview } from "@/hooks/useAdminPreview";
import {
  isFeatureDisabled,
  type CookieBannerConfig,
} from "@matrixcore/storefront-sdk";
import {
  deriveCookieConsentVersion,
  installConsentBridge,
  loadCookieConsent,
  saveCookieConsent,
} from "@/lib/cookie-consent";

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

function defaultsFor(config: CookieBannerConfig): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const c of config.categories) out[c.key] = c.required;
  return out;
}

export function CookieBanner({ previewDisabled, disabledTitle, disabledDescription }: CookieBannerProps = {}) {
  const adminPreview = useAdminPreview();
  const showDisabledBanner = previewDisabled ?? adminPreview;
  const [state, setState] = useState<State>({ kind: "loading" });
  const [dismissed, setDismissed] = useState<boolean>(false);
  const [showCustomize, setShowCustomize] = useState<boolean>(false);
  const [selection, setSelection] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    sdk
      .getCookieBanner()
      .then((config) => {
        if (cancelled) return;
        setState({ kind: "ready", config });
        // Skjul banneret umiddelbart hvis besøkeren allerede har gitt
        // et gyldig samtykke for nåværende kategori-oppsett.
        const version = deriveCookieConsentVersion(config.categories);
        const stored = loadCookieConsent(version);
        if (stored) {
          setDismissed(true);
          setSelection(stored.categories);
        } else {
          setSelection(defaultsFor(config));
        }
        // Task #2887 — eksponer `window.MatrixConsent` så drop-in-pixels
        // (Meta/GA/TikTok) kan early-returne uten samtykke. Vi gjør det
        // her selv om kunden ikke har klikket ennå — `hasConsent(cat)`
        // returnerer da `false` for ikke-required kategorier, som er
        // riktig "ikke samtykket"-default.
        installConsentBridge({
          categories: config.categories,
          bannerVersion: (config as { version?: number | null }).version ?? null,
          stored: stored ?? null,
        });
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

  const config = state.kind === "ready" ? state.config : null;
  const version = useMemo(
    () => (config ? deriveCookieConsentVersion(config.categories) : ""),
    [config],
  );

  function persist(choice: "accepted" | "rejected" | "customized", categories: Record<string, boolean>) {
    if (!config) return;
    const bannerVersionForStore = (config as { version?: number | null }).version ?? null;
    const stored = saveCookieConsent({
      choice,
      categories,
      version,
      bannerVersion: bannerVersionForStore,
    });
    setDismissed(true);
    setShowCustomize(false);
    const accepted = config.categories.some((c) => !c.required && categories[c.key]);
    const bannerVersion = bannerVersionForStore;
    // Task #2887 — oppdater bridgen så pixels skrudd av tidligere blir
    // skrudd på umiddelbart (og motsatt) uten å vente på server-svar.
    installConsentBridge({
      categories: config.categories,
      bannerVersion,
      stored,
    });
    // Fire-and-forget — front-en skal aldri henge på consent-loggingen.
    sdk
      .recordCookieConsent({
        accepted: choice === "accepted" ? true : accepted,
        categories,
        bannerVersion,
      })
      .catch((err) => {
        console.warn("recordCookieConsent failed", err);
      });
  }

  function handleAcceptAll() {
    if (!config) return;
    const next: Record<string, boolean> = {};
    for (const c of config.categories) next[c.key] = true;
    persist("accepted", next);
  }

  function handleRejectAll() {
    if (!config) return;
    const next: Record<string, boolean> = {};
    for (const c of config.categories) next[c.key] = c.required;
    persist("rejected", next);
  }

  function handleCustomize() {
    setShowCustomize(true);
  }

  function handleSaveCustom() {
    if (!config) return;
    const next: Record<string, boolean> = {};
    for (const c of config.categories) next[c.key] = c.required ? true : !!selection[c.key];
    persist("customized", next);
  }

  function toggleCategory(key: string, required: boolean, value: boolean) {
    if (required) return;
    setSelection((prev) => ({ ...prev, [key]: value }));
  }

  // Task #2755 — cookie-orchestrator: injisér scriptTags pr. kategori
  // KUN når besøkeren har samtykket til den kategorien. Skripter
  // markeres med `data-cookie-cat` så ny-injeksjon ikke dupliserer.
  useEffect(() => {
    if (state.kind !== "ready" || !dismissed) return;
    const injected: HTMLScriptElement[] = [];
    for (const cat of state.config.categories) {
      const allowed = cat.required || selection[cat.key] === true;
      const scripts = (cat as { scriptTags?: string[] }).scriptTags ?? [];
      if (!allowed || scripts.length === 0) continue;
      for (const src of scripts) {
        const marker = `script[data-cookie-cat="${cat.key}"][data-cookie-src="${src}"]`;
        if (document.querySelector(marker)) continue;
        const tag = document.createElement("script");
        tag.src = src;
        tag.async = true;
        tag.setAttribute("data-cookie-cat", cat.key);
        tag.setAttribute("data-cookie-src", src);
        document.head.appendChild(tag);
        injected.push(tag);
      }
    }
    return () => {
      for (const tag of injected) tag.remove();
    };
  }, [state, dismissed, selection]);

  if (state.kind === "disabled") {
    if (!showDisabledBanner) return null;
    return <FeatureOffBanner feature="cookie_banner" title={disabledTitle} description={disabledDescription} />;
  }

  if (state.kind !== "ready") return null;
  if (!state.config.enabled) return null;
  if (dismissed) return null;

  return (
    <aside
      role="dialog"
      aria-label="Cookie-samtykke"
      data-testid="banner-cookie-content"
      style={{
        position: "fixed",
        left: 16,
        right: 16,
        bottom: config!.position === "top" ? "auto" : 16,
        top: config!.position === "top" ? 16 : "auto",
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
        {config!.categories.map((c) => c.label).join(", ")}.
      </p>
      {showCustomize && (
        <div data-testid="panel-cookie-customize" style={{ marginTop: 8, display: "grid", gap: 6 }}>
          {config!.categories.map((c) => (
            <label
              key={c.key}
              data-testid={`row-cookie-category-${c.key}`}
              style={{ display: "flex", alignItems: "center", gap: 8 }}
            >
              <input
                type="checkbox"
                data-testid={`checkbox-cookie-category-${c.key}`}
                checked={c.required ? true : !!selection[c.key]}
                disabled={c.required}
                onChange={(e) => toggleCategory(c.key, c.required, e.target.checked)}
              />
              <span data-testid={`text-cookie-category-${c.key}`}>
                {c.label}
                {c.required ? " (nødvendig)" : ""}
              </span>
              {c.description && (
                <span style={{ color: "#666", fontSize: 12 }}>{c.description}</span>
              )}
            </label>
          ))}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button type="button" data-testid="button-cookie-accept" onClick={handleAcceptAll}>
          {config!.acceptAllLabel}
        </button>
        <button type="button" data-testid="button-cookie-reject" onClick={handleRejectAll}>
          {config!.rejectAllLabel}
        </button>
        {!showCustomize ? (
          <button type="button" data-testid="button-cookie-customize" onClick={handleCustomize}>
            {config!.customizeLabel}
          </button>
        ) : (
          <button type="button" data-testid="button-cookie-save" onClick={handleSaveCustom}>
            Lagre valg
          </button>
        )}
      </div>
    </aside>
  );
}
