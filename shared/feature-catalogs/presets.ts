// Task #783 — Ferdige bryter-profiler ("presets") som kan anvendes
// atomisk fra Funksjoner → Profiler-fanen. Hver entry beskriver et helt
// sett med toggles på tvers av storefront- og admin-scope.
//
// `apply-preset`-endepunktet åpner én transaksjon og skriver alle
// toggles på en gang slik at admin ikke ender i en halv-applisert
// tilstand.

import type { FeatureToggleMode, FeatureToggleScope } from "../schema/feature-toggles";

export interface PresetToggle {
  scope: FeatureToggleScope;
  /** null = scope=platform, ellers brukes targetId fra apply-payloaden. */
  key: string;
  mode: FeatureToggleMode;
  rolloutPercent?: number;
}

export interface FeaturePreset {
  id: string;
  label: string;
  description: string;
  /** Brukes i UI-en som forhåndstekst og varsel-melding. */
  summary: string;
  toggles: ReadonlyArray<PresetToggle>;
}

export const FEATURE_PRESETS: ReadonlyArray<FeaturePreset> = [
  {
    id: "royal_tan_standard",
    label: "Ditt Produkt standard",
    description: "Vår egen oppsett: abo, lojalitet, faktura, cookie-banner og tracking.",
    summary: "Aktiverer abonnement, lojalitet, cookie-banner, tracking og partner-portal.",
    toggles: [
      { scope: "front", key: "subscriptions", mode: "on" },
      { scope: "front", key: "loyalty", mode: "on" },
      { scope: "front", key: "cookie_banner", mode: "on" },
      { scope: "front", key: "tracking_pixels", mode: "on" },
      { scope: "front", key: "customer_portal", mode: "on" },
      { scope: "front", key: "reviews", mode: "on" },
      { scope: "admin_module", key: "hub:lojalitet", mode: "on" },
      { scope: "admin_module", key: "hub:partner", mode: "on" },
    ],
  },
  {
    id: "ren_engangs_dtc",
    label: "Ren engangs-DTC",
    description: "Engangs-salg uten abo eller lojalitet — kun express checkout.",
    summary: "Skrur av abonnement, lojalitet og partner. Behold kun express-checkout-flyt.",
    toggles: [
      { scope: "front", key: "subscriptions", mode: "off" },
      { scope: "front", key: "loyalty", mode: "off" },
      { scope: "front", key: "partner_portal", mode: "off" },
      { scope: "front", key: "exit_intent", mode: "off" },
      { scope: "front", key: "tracking_pixels", mode: "on" },
      { scope: "admin_module", key: "hub:lojalitet", mode: "off" },
    ],
  },
  {
    id: "b2b_faktura",
    label: "B2B-faktura",
    description: "Bare faktura-flyt; uten Vipps Express og uten exit-intent.",
    summary: "Aktiverer faktura og kunde-portal; skrur av Vipps-express, exit-intent og lojalitet.",
    toggles: [
      { scope: "front", key: "subscriptions", mode: "off" },
      { scope: "front", key: "loyalty", mode: "off" },
      { scope: "front", key: "exit_intent", mode: "off" },
      { scope: "front", key: "exit_intent_chat", mode: "off" },
      { scope: "front", key: "customer_portal", mode: "on" },
      { scope: "front", key: "self_service_refunds", mode: "on" },
    ],
  },
  {
    id: "pilot_test_merke",
    label: "Pilot/test-merke",
    description:
      "Alt på i test-modus. Admin som anvender presetet legges automatisk til som test-bruker, og superadmin ser uansett alle features (bypass).",
    summary:
      "Setter alle storefront-funksjoner i mode=test og legger til den som anvender presetet i testUserIds. Vanlige kunder påvirkes ikke.",
    toggles: [
      { scope: "front", key: "subscriptions", mode: "test" },
      { scope: "front", key: "loyalty", mode: "test" },
      { scope: "front", key: "ai_recommendations", mode: "test" },
      { scope: "front", key: "exit_intent", mode: "test" },
      { scope: "front", key: "exit_intent_chat", mode: "test" },
      { scope: "front", key: "segment_personalization", mode: "test" },
      { scope: "front", key: "quiz", mode: "test" },
      { scope: "front", key: "bundles", mode: "test" },
    ],
  },
  {
    id: "vedlikeholds_modus",
    label: "Vedlikeholds-modus",
    description: "Alt utenom drift og økonomi midlertidig av.",
    summary: "Skrur av alt unntatt MatrixCore-drift og betalingsflyt. Brukes ved feilsøk eller migrasjon.",
    toggles: [
      { scope: "front", key: "subscriptions", mode: "off" },
      { scope: "front", key: "loyalty", mode: "off" },
      { scope: "front", key: "reviews", mode: "off" },
      { scope: "front", key: "ai_recommendations", mode: "off" },
      { scope: "front", key: "exit_intent", mode: "off" },
      { scope: "front", key: "exit_intent_chat", mode: "off" },
      { scope: "front", key: "bundles", mode: "off" },
      { scope: "front", key: "quiz", mode: "off" },
      { scope: "admin_module", key: "hub:lojalitet", mode: "off" },
      { scope: "admin_module", key: "hub:partner", mode: "off" },
      { scope: "admin_module", key: "hub:innhold", mode: "off" },
      { scope: "admin_module", key: "hub:marked", mode: "off" },
    ],
  },
];

export function getPresetById(id: string): FeaturePreset | undefined {
  return FEATURE_PRESETS.find((p) => p.id === id);
}
