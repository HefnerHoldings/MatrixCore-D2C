// Task #583 — useAdminPreview-hook for storefront-template.
//
// Tynt wrapper rundt `readRuntimeStorefrontConfig().adminPreview`.
// Returnerer `true` når storefront-en er rendret innenfor admin-iframen
// (admin injiserer `window.__MATRIXCORE__.adminPreview = true`), og
// `false` ellers (live storefront-server lar feltet være usatt).
//
// Hooken er bevisst ikke-reaktiv — runtime-config injiseres én gang i
// `index.html` før Vite-bundlen kjører, og endres ikke i løpet av
// session-en. `useState` med initial-leser sikrer at SSR/test-render
// får riktig verdi første render uten en ekstra effekt-tur.
//
// Komponenter som vil overstyre (f.eks. for snapshot-tester) tar fortsatt
// en eksplisitt prop som vinner over hookens verdi — se `CookieBanner`.

import { useState } from "react";
import { readRuntimeStorefrontConfig } from "@matrixcore/storefront-sdk";

export function useAdminPreview(): boolean {
  const [value] = useState<boolean>(() => {
    return readRuntimeStorefrontConfig()?.adminPreview === true;
  });
  return value;
}
