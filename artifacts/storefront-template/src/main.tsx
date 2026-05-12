import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { bootstrapTheme } from "./lib/theme-bootstrap";

// Task #2176 — Hent frontens branding (primær-farge, logo, fonter,
// portal-farger) fra admin før første render. Promise-en swallower
// feil internt så fall-back blir ren default — UI-en mountes uansett.
void bootstrapTheme();

const root = document.getElementById("root");
if (!root) throw new Error("Mangler #root i index.html");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
