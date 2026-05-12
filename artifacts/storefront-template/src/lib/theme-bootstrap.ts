// Task #2176 — Branding-bootstrap for storefront-template.
//
// Henter `/api/storefront/v1/theme` ved app-mount og applikerer
// frontens primær-farge, logo-URL og brand-extra som CSS custom
// properties på `:root`. Dette gjør at den samme bundlen kan
// serveres som hvilken som helst front bare ved å bytte runtime-
// slug — uten kode-tilpasning per kunde.
//
// Variabler som settes (alle valgfrie; defaulter beholdes når null):
//   --mc-primary           primær-farge (hex)
//   --mc-logo-url          url(...) for bruk i `background-image`
//   --mc-favicon-url       favicon-URL (settes også på <link rel="icon"> hvis funnet)
//   --mc-font-heading      heading-font-family
//   --mc-font-body         body-font-family
//   --mc-portal-bg         portal-shell-bg
//   --mc-portal-card       portal-card-bg
//   --mc-portal-card-deep  portal-card-deep-bg
//   --mc-portal-text       portal-tekst
//   --mc-portal-text-muted portal-muted-tekst
//   --mc-portal-border     portal-border
//   --mc-front-name        i `content`-form (string-litt) — kun ved behov
//
// Faller tilbake til en nøytral default (ingen variabler satt) hvis
// kallet feiler — UI-en skal ALDRI brekke fordi tema-API-et er nede.

import type { Theme } from "@matrixcore/storefront-sdk";

// NB: Vi gjør import av `./sdk` lazy inne i `bootstrapTheme()` slik at
// `applyTheme` (ren funksjon) kan unit-testes uten å trigge SDK-ens
// modul-nivå validering av VITE_MATRIXCORE_BASE_URL.

function setVar(root: HTMLElement, name: string, value: string | null): void {
  if (value && value.length > 0) {
    root.style.setProperty(name, value);
  }
}

// Task #2176 — `brandingExtra` er en åpen, per-front nøkkel/verdi-bag
// (typet som `Record<string, unknown>` i kontrakten). Vi mapper hver
// primitive verdi til en CSS custom property `--mc-extra-<key>` slik
// at fronten kan eksponere f.eks. `accentColor` eller `radiusLg` uten
// at storefront-template-koden må kjenne til feltet på forhånd.
//
// Sikkerhets-/sanitiserings-regler:
//   - Kun primitive (string/number/boolean) verdier brukes — objekter
//     og arrays hoppes over (de hører ikke hjemme i CSS-vars).
//   - Nøkkel-navnet normaliseres til `[a-z0-9-]+` (camelCase ⇒ kebab-
//     case, ukjente tegn droppes) for å hindre at vilkårlig admin-
//     input bryter ut av property-syntaksen.
//   - Tomme nøkler eller tomme verdier hoppes over.
function kebab(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function applyBrandingExtra(
  extra: Record<string, unknown> | null | undefined,
  root: HTMLElement,
): void {
  if (!extra) return;
  for (const [rawKey, rawValue] of Object.entries(extra)) {
    const key = kebab(rawKey);
    if (!key) continue;
    if (rawValue === null || rawValue === undefined) continue;
    const t = typeof rawValue;
    if (t !== "string" && t !== "number" && t !== "boolean") continue;
    const value = String(rawValue);
    if (value.length === 0) continue;
    root.style.setProperty(`--mc-extra-${key}`, value);
  }
}

export function applyTheme(theme: Theme, doc: Document = document): void {
  const root = doc.documentElement;
  setVar(root, "--mc-primary", theme.primaryColor);
  setVar(root, "--mc-logo-url", theme.logoUrl ? `url("${theme.logoUrl}")` : null);
  setVar(root, "--mc-favicon-url", theme.faviconUrl);
  if (theme.fonts) {
    setVar(root, "--mc-font-heading", theme.fonts.heading);
    setVar(root, "--mc-font-body", theme.fonts.body);
  }
  setVar(root, "--mc-portal-bg", theme.portalBg);
  setVar(root, "--mc-portal-card", theme.portalCard);
  setVar(root, "--mc-portal-card-deep", theme.portalCardDeep);
  setVar(root, "--mc-portal-text", theme.portalText);
  setVar(root, "--mc-portal-text-muted", theme.portalTextMuted);
  setVar(root, "--mc-portal-border", theme.portalBorder);

  // Task #2176 — applikér brandingExtra som --mc-extra-*-vars.
  applyBrandingExtra(theme.brandingExtra, root);

  // Oppdater <link rel="icon"> hvis fronten har en favicon. Lar oss
  // bytte favicon uten å måtte editere index.html per kunde.
  if (theme.faviconUrl) {
    let link = doc.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!link) {
      link = doc.createElement("link");
      link.rel = "icon";
      doc.head.appendChild(link);
    }
    link.href = theme.faviconUrl;
  }

  // Oppdater <title> hvis den fortsatt er en placeholder fra template.
  // Vi rører den ikke om kunden allerede har satt en spesifikk tittel
  // i index.html.
  if (theme.frontName && /storefront-template|storefront-demo/i.test(doc.title)) {
    doc.title = theme.frontName;
  }
}

let bootstrapPromise: Promise<void> | null = null;

export function bootstrapTheme(): Promise<void> {
  if (bootstrapPromise) return bootstrapPromise;
  bootstrapPromise = (async () => {
    try {
      const { sdk } = await import("./sdk");
      const theme = await sdk.getTheme();
      if (typeof document !== "undefined") {
        applyTheme(theme);
      }
    } catch {
      // Stille fall-back til nøytral default. Vi vil ikke at en flaky
      // admin skal ta ned hele storefront-en.
    }
  })();
  return bootstrapPromise;
}

/** Test-only: nullstill cachen mellom enhetstester. */
export function __resetThemeBootstrapForTests(): void {
  bootstrapPromise = null;
}
