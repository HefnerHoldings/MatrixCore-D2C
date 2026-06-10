import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installWebVitalsReporter, readRuntimeStorefrontConfig } from "@matrixcore/storefront-sdk";
import App from "./App";
import "./theme.css";

// Task #2533 — Web Vitals-rapportering. Ditt Produkt arver oppførselen
// fra storefront-template ved å bruke samme SDK-helper.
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
