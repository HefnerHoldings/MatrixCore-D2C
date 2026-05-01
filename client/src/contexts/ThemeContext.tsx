// ThemeProvider — Task #482.
//
// Leser aktiv front sin tema-konfig + per-front-overrides og injiserer som
// CSS-variabler på et omsluttende <div>. Komponent-biblioteket leser
// variablene via Tailwind/var(--tema-*). Enhver endring i tema reflekteres
// uten redeploy ved at react-query refetcher overrides og temaet på
// `staleTime`-intervallet.
//
// Brukes i landings-byggeren sin live-preview og i Tema-siden sin gallery.
// Når en kunde-rendrer drift den faktiske fronten kan samme provider
// monteres rundt rooten av customer-facade.
import { createContext, useContext, useMemo, ReactNode } from "react";
import {
  useThemes,
  useFrontThemeOverride,
  type ThemeRow,
  type ThemeDefinition,
  type FrontThemeOverrideRow,
} from "@/hooks/useAdminApi";

export interface ResolvedTheme {
  theme: ThemeRow | null;
  override: FrontThemeOverrideRow | null;
  /** Default ⊕ tema ⊕ override (deep-merge). */
  effective: ThemeDefinition;
  cssVars: Record<string, string>;
}

const FALLBACK: ThemeDefinition = {
  fonts: { heading: "system-ui, sans-serif", body: "system-ui, sans-serif", scale: 1.0 },
  colors: {
    primary: "#7C3AED", secondary: "#1C1C1C", accent: "#0EA5E9",
    background: "#FFFFFF", surface: "#F8FAFC", text: "#0F172A",
    muted: "#64748B", border: "#E2E8F0",
  },
  radius: { sm: 4, md: 8, lg: 16 },
  shadows: { card: "0 1px 3px rgba(0,0,0,0.08)", button: "none" },
  buttons: { style: "rounded", weight: "medium" },
  hero: { style: "split", overlay: 0 },
};

function deepMerge<T>(base: T, ...patches: Array<Partial<T> | undefined>): T {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const p of patches) {
    if (!p) continue;
    for (const k of Object.keys(p)) {
      const bv = out[k];
      const pv = (p as Record<string, unknown>)[k];
      if (pv && typeof pv === "object" && !Array.isArray(pv) && bv && typeof bv === "object") {
        out[k] = deepMerge(bv as Record<string, unknown>, pv as Record<string, unknown>);
      } else if (pv !== undefined) {
        out[k] = pv;
      }
    }
  }
  return out as T;
}

export function themeToCssVars(def: ThemeDefinition): Record<string, string> {
  return {
    "--theme-color-primary": def.colors.primary,
    "--theme-color-secondary": def.colors.secondary,
    "--theme-color-accent": def.colors.accent,
    "--theme-color-background": def.colors.background,
    "--theme-color-surface": def.colors.surface,
    "--theme-color-text": def.colors.text,
    "--theme-color-muted": def.colors.muted,
    "--theme-color-border": def.colors.border,
    "--theme-font-heading": def.fonts.heading,
    "--theme-font-body": def.fonts.body,
    "--theme-font-scale": String(def.fonts.scale),
    "--theme-radius-sm": `${def.radius.sm}px`,
    "--theme-radius-md": `${def.radius.md}px`,
    "--theme-radius-lg": `${def.radius.lg}px`,
    "--theme-shadow-card": def.shadows.card,
    "--theme-shadow-button": def.shadows.button,
  };
}

const ThemeContext = createContext<ResolvedTheme>({
  theme: null,
  override: null,
  effective: FALLBACK,
  cssVars: themeToCssVars(FALLBACK),
});

export function useResolvedTheme(): ResolvedTheme {
  return useContext(ThemeContext);
}

interface ThemeProviderProps {
  /** Hvis satt, leser overrides for denne fronten. */
  frontId?: string | null;
  /** Eksplisitt theme-id å bruke (overstyrer frontId-resolusjon). */
  themeId?: string | null;
  children: ReactNode;
}

export function ThemeProvider({ frontId, themeId, children }: ThemeProviderProps) {
  const themesQ = useThemes();
  const overrideQ = useFrontThemeOverride(frontId ?? null);

  const value = useMemo<ResolvedTheme>(() => {
    const themes = themesQ.data ?? [];
    let theme: ThemeRow | null = null;
    if (themeId) {
      theme = themes.find((t) => t.id === themeId) ?? null;
    } else if (overrideQ.data?.themeId) {
      theme = themes.find((t) => t.id === overrideQ.data!.themeId) ?? null;
    }
    if (!theme && themes.length) {
      theme = themes.find((t) => t.kind === "built_in") ?? themes[0];
    }
    const override = overrideQ.data ?? null;
    const effective = deepMerge(
      FALLBACK,
      theme?.definition,
      override?.overrides as Partial<ThemeDefinition> | undefined,
    );
    return {
      theme,
      override,
      effective,
      cssVars: themeToCssVars(effective),
    };
  }, [themesQ.data, overrideQ.data, themeId]);

  return (
    <ThemeContext.Provider value={value}>
      <div style={value.cssVars as React.CSSProperties} data-testid="theme-provider-root">
        {children}
      </div>
    </ThemeContext.Provider>
  );
}
