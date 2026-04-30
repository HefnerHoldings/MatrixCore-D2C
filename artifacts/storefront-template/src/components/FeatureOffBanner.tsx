// Gjenbrukbar tomt-tilstands-banner for når en storefront-feature er
// slått av for fronten (admin har satt `front_feature_flags.is_enabled =
// false`). Vises både når SDK-et kaster `FeatureDisabledError` og når
// `frontCapabilities.features[<key>]` er `false` opp-front.
//
// Tanken er at hele template-fronten skal ha samme rolige copy/utseende
// uansett hvilken funksjon som er av — så vi slipper at hver side
// finner på sin egen feilmelding.

import {
  STOREFRONT_FEATURE_CATALOG,
  type StorefrontFeatureKey,
} from "@matrixcore/storefront-sdk";

const META_BY_KEY: Partial<Record<StorefrontFeatureKey, { label: string }>> =
  Object.fromEntries(
    STOREFRONT_FEATURE_CATALOG.map((m) => [m.key, { label: m.label }]),
  );

export interface FeatureOffBannerProps {
  feature: StorefrontFeatureKey;
  /** Egendefinert overskrift; default = "<Label> er ikke tilgjengelig på denne butikken." */
  title?: string;
  /** Egendefinert under-tekst; default = "Butikken har slått av denne funksjonen." */
  description?: string;
}

export function FeatureOffBanner({
  feature,
  title,
  description,
}: FeatureOffBannerProps) {
  const label = META_BY_KEY[feature]?.label ?? feature;
  return (
    <aside
      role="status"
      data-testid={`banner-${feature}-disabled`}
      style={{
        border: "1px solid #d9d9d9",
        background: "#f7f7f5",
        color: "#444",
        padding: "0.75rem 1rem",
        borderRadius: 6,
        margin: "0.5rem 0",
      }}
    >
      <strong>{title ?? `${label} er ikke tilgjengelig på denne butikken.`}</strong>
      <div style={{ fontSize: "0.9em", opacity: 0.8, marginTop: "0.25rem" }}>
        {description ?? "Butikken har slått av denne funksjonen."}
      </div>
    </aside>
  );
}
