// Theme-provider — henter merke, farger og logo fra
// `/api/storefront/v1/theme` ved første mount og setter CSS-variabler på
// `<html>` slik at hele appen får riktig styling. Mens kallet er i flight
// brukes `DEFAULT_THEME` (mørk bakgrunn + nøytralt aksent) — slik at
// portalen aldri viser et "blankt" øyeblikk eller lekker forrige tenants
// farger.
//
// Designvalget er bevisst: ingen tenant-spesifikk styling i bundlen, alt
// kommer fra serverens single source of truth (`fronts`-raden). Når
// admin endrer primærfarge i admin-shellet og oppdaterer fronten, ser
// neste portal-load endringen — uten ny build.

import { useEffect, useMemo, useState } from "react";
import { resolveTenant } from "./tenant";

export interface PortalTheme {
  /** Front-id slik den er kjent server-side. Kun for debug-visning. */
  frontId: string | null;
  /** Slug — `vita-pura`, `royal-tan`, osv. */
  frontSlug: string;
  /** Brukervennlig navn vist i sidebar og <title>. */
  frontName: string;
  /** Primærfarge (hex). Brukes som accent over hele portalen. */
  primaryColor: string;
  /** Logo-URL, eller null hvis fronten ikke har en logo satt. */
  logoUrl: string | null;
  /**
   * Task #710 — Per-tenant portal-shell-farger. Server-validert hex
   * (`#RRGGBB`) eller null hvis fronten ikke har overstyrt. Når null
   * brukes default-mørk i `applyThemeVariables`.
   */
  portalBg: string | null;
  portalCard: string | null;
  portalCardDeep: string | null;
  /**
   * Task #1032 — Tekst-/muted-/border-farger pr. tenant slik at lys-shell
   * får riktig kontrast (lys bakgrunn ⇒ mørk tekst). Server-validert hex
   * eller null; null ⇒ default-mørk i `applyThemeVariables`.
   */
  portalText: string | null;
  portalTextMuted: string | null;
  portalBorder: string | null;
  /** Sant så lenge første theme-fetch ikke har returnert. */
  isLoading: boolean;
}

// Default-fargene for shell-en (det som var hardkodet før Task #710).
// Disse brukes når fronten ikke har overstyrt sine egne shell-farger.
export const DEFAULT_PORTAL_BG = "#0C0C0C";
export const DEFAULT_PORTAL_CARD = "#242424";
export const DEFAULT_PORTAL_CARD_DEEP = "#1A1A1A";
// Task #1032 — Default-mørk kontrastsett. Match `DEFAULT_PORTAL_SHELL_DARK`
// i `shared/schema/fronts.ts` slik at server og portal er enige.
export const DEFAULT_PORTAL_TEXT = "#FFFFFF";
export const DEFAULT_PORTAL_TEXT_MUTED = "#A8A29E";
export const DEFAULT_PORTAL_BORDER = "#292524";

// Default-fargene er bevisst nøytrale grå-toner — ikke knyttet til noen
// spesifikk partner. Portalen ser fortsatt riktig ut hvis theme-kallet
// feiler eller fronten ikke har en primærfarge satt.
export const DEFAULT_THEME: PortalTheme = {
  frontId: null,
  frontSlug: "default",
  frontName: "Partner Portal",
  primaryColor: "#D4AF37",
  logoUrl: null,
  portalBg: null,
  portalCard: null,
  portalCardDeep: null,
  portalText: null,
  portalTextMuted: null,
  portalBorder: null,
  isLoading: true,
};

interface ThemeApiResponse {
  frontId: string;
  frontSlug: string;
  frontName: string;
  primaryColor: string | null;
  logoUrl: string | null;
  portalBg?: string | null;
  portalCard?: string | null;
  portalCardDeep?: string | null;
  portalText?: string | null;
  portalTextMuted?: string | null;
  portalBorder?: string | null;
}

// Modul-cache: holder responsen mellom mounts/re-renders. Vi laster
// _aldri_ tenant-konteksten i samme browser-session, så cachen gjelder
// resten av appens levetid. Bytte krever full reload, akkurat som
// hvilken som helst annen multi-tenant-app.
let cachedTheme: PortalTheme | null = null;
let inflight: Promise<PortalTheme> | null = null;

async function fetchTheme(): Promise<PortalTheme> {
  if (cachedTheme) return cachedTheme;
  if (inflight) return inflight;

  const tenant = resolveTenant();
  const headers: Record<string, string> = {};
  if (tenant.slug) headers["x-front-slug"] = tenant.slug;

  inflight = fetch("/api/storefront/v1/theme", { headers })
    .then(async (res) => {
      if (!res.ok) throw new Error(`Theme-kall feilet: ${res.status}`);
      const data: ThemeApiResponse = await res.json();
      const theme: PortalTheme = {
        frontId: data.frontId ?? null,
        frontSlug: data.frontSlug ?? tenant.slug ?? "default",
        frontName: data.frontName || DEFAULT_THEME.frontName,
        primaryColor: data.primaryColor || DEFAULT_THEME.primaryColor,
        logoUrl: data.logoUrl || null,
        portalBg: data.portalBg ?? null,
        portalCard: data.portalCard ?? null,
        portalCardDeep: data.portalCardDeep ?? null,
        portalText: data.portalText ?? null,
        portalTextMuted: data.portalTextMuted ?? null,
        portalBorder: data.portalBorder ?? null,
        isLoading: false,
      };
      cachedTheme = theme;
      inflight = null;
      return theme;
    })
    .catch((err) => {
      // Vi swallower feilen så portalen fortsatt kan fungere med
      // default-styling. Noe vises bedre enn en hvit skjerm.
      console.warn("[Portal] Klarte ikke laste tema, bruker default", err);
      const fallback: PortalTheme = {
        ...DEFAULT_THEME,
        frontSlug: tenant.slug ?? DEFAULT_THEME.frontSlug,
        isLoading: false,
      };
      cachedTheme = fallback;
      inflight = null;
      return fallback;
    });

  return inflight;
}

// Beregner en mørkere variant av primærfargen til hover-states. Vi
// bruker en enkel HSL-shift slik at vi slipper å be admin om både
// primary og hover. ±10% lightness gir et OK trykk-respons-skift for de
// fleste merkene.
function darken(hex: string, amount = 0.08): string {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex);
  if (!m) return hex;
  let raw = m[1];
  if (raw.length === 3) raw = raw.split("").map((c) => c + c).join("");
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 - amount))));
  const toHex = (v: number) => v.toString(16).padStart(2, "0");
  return `#${toHex(f(r))}${toHex(f(g))}${toHex(f(b))}`;
}

function applyThemeVariables(theme: PortalTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.style.setProperty("--portal-accent", theme.primaryColor);
  root.style.setProperty("--portal-accent-hover", darken(theme.primaryColor, 0.1));
  // Task #710 — Bakgrunns-/kort-fargene er nå per-tenant via
  // `brandingExtra.portalBg/portalCard/portalCardDeep`. Når server
  // returnerer null faller vi tilbake til default-mørk så portalen
  // ser riktig ut uten konfigurasjon.
  root.style.setProperty("--portal-bg",        theme.portalBg        ?? DEFAULT_PORTAL_BG);
  root.style.setProperty("--portal-card",      theme.portalCard      ?? DEFAULT_PORTAL_CARD);
  root.style.setProperty("--portal-card-deep", theme.portalCardDeep  ?? DEFAULT_PORTAL_CARD_DEEP);
  // Task #1032 — Tekst-/muted-/border-fargene styres også per tenant
  // slik at lys-shell ikke ender med default-hvit tekst på lys bakgrunn.
  // Når server returnerer null brukes default-mørk så portalen aldri
  // står uten farge.
  root.style.setProperty("--portal-text",       theme.portalText       ?? DEFAULT_PORTAL_TEXT);
  root.style.setProperty("--portal-text-muted", theme.portalTextMuted  ?? DEFAULT_PORTAL_TEXT_MUTED);
  root.style.setProperty("--portal-border",     theme.portalBorder     ?? DEFAULT_PORTAL_BORDER);
  if (theme.frontName) {
    document.title = `${theme.frontName} Portal`;
  }
}

/**
 * Hook som returnerer et alltid-definert tema. Mens første fetch er i
 * flight returneres `DEFAULT_THEME` — komponenter kan vise en spinner
 * via `theme.isLoading`. Etter første hente cacheres temaet i modul-
 * skopet, så subsequent mounts får tilgang umiddelbart.
 */
export function useTheme(): PortalTheme {
  const [theme, setTheme] = useState<PortalTheme>(() => cachedTheme ?? DEFAULT_THEME);

  useEffect(() => {
    if (cachedTheme) {
      applyThemeVariables(cachedTheme);
      if (cachedTheme !== theme) setTheme(cachedTheme);
      return;
    }
    let mounted = true;
    fetchTheme().then((t) => {
      if (!mounted) return;
      applyThemeVariables(t);
      setTheme(t);
    });
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return useMemo(() => theme, [theme]);
}

/** Test-only — nullstiller cachen mellom tester. */
export function _resetThemeCacheForTests(): void {
  cachedTheme = null;
  inflight = null;
}
