import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installWebVitalsReporter, readRuntimeStorefrontConfig } from "@matrixcore/storefront-sdk";
import App from "./App";
import { bootstrapTheme } from "./lib/theme-bootstrap";

// Task #2176 — Hent frontens branding (primær-farge, logo, fonter,
// portal-farger) fra admin før første render. Promise-en swallower
// feil internt så fall-back blir ren default — UI-en mountes uansett.
void bootstrapTheme();

// Task #2533 — Rapportér Web Vitals (LCP/CLS/INP/FCP/TTFB) til
// `/api/storefront/v1/perf` så performance-budsjettene faktisk får
// data. Lazy-laster `web-vitals`-pakken; alle feil svelges stille.
{
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  const runtime = readRuntimeStorefrontConfig() ?? {};
  const baseUrl = runtime.baseUrl ?? env.VITE_MATRIXCORE_BASE_URL;
  const frontSlug = runtime.frontSlug ?? env.VITE_FRONT_SLUG;
  if (baseUrl && frontSlug) {
    void installWebVitalsReporter({ baseUrl, frontSlug });
  }
}

const root = document.getElementById("root");
if (!root) throw new Error("Mangler #root i index.html");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
