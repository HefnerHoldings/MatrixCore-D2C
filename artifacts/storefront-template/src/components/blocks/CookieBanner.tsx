// Egen blokk fra components/CookieBanner.tsx.
//
// Task #2887 — `variant="data"` rendrer den ekte CMP-banner-komponenten
// (med kategori-toggles, persistens og POST til
// `/api/storefront/v1/consent`). Default `variant="placeholder"`
// beholdes for design-slot-preview slik at admin-iframen kan vise hvor
// blokken havner uten å fyre SDK-kall.

import { lazy, Suspense } from "react";
import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

// Lazy import — `../CookieBanner` drar inn `@/lib/sdk` ved import,
// som kaster hvis `VITE_MATRIXCORE_BASE_URL` ikke er satt (typisk i
// unit-tester av placeholder-varianten). Ved å laste den dynamisk
// holder vi placeholder-snapshot-testen ren.
const RealCookieBanner = lazy(() =>
  import("../CookieBanner").then((m) => ({ default: m.CookieBanner })),
);

export interface CookieBannerProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function CookieBanner({
  variant = "placeholder",
  demoData = false,
}: CookieBannerProps = {}) {
  if (variant === "data") {
    return (
      <Suspense fallback={null}>
        <RealCookieBanner />
      </Suspense>
    );
  }
  const demo = demoData;
  return (
    <PlaceholderShell blockName="CookieBanner" minHeight={150} demo={demo}>
      <PlaceholderField label="cookie.tekst" kind="text" minHeight={70} demo={demo} />
      <PlaceholderGrid columns={3}>
        <PlaceholderField label="cookie.accepter" kind="button" demo={demo} />
        <PlaceholderField label="cookie.tilpass" kind="button" demo={demo} />
        <PlaceholderField label="cookie.avvis" kind="button" demo={demo} />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
