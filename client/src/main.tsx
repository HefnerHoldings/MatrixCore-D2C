import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { fetchAndInjectSnippets } from "./lib/snippet-injector";
// Task #1668 — Initialiser admin-i18n så snart bundlen lastes. Idempotent.
import { initAdminI18n } from "./i18n";

type ProgressGlobals = {
  __mcProgress?: (pct: number) => void;
  __mcCreep?: (target: number, stepMs?: number) => void;
  __mcAdminReady?: () => void;
  __mcDismissSplash?: () => void;
};
const mc = window as unknown as ProgressGlobals;

// Bundlen er parset og kjører — vi er forbi "last ned JS"-fasen.
mc.__mcProgress?.(45);

initAdminI18n();

// Task #394 — live-injeksjon av admin-konfigurerte sporings-snippets.
// Vi venter ikke på resultatet, men starter henting umiddelbart.
fetchAndInjectSnippets();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((reg) => {
      const scope = reg.scope || "";
      if (!scope.includes("/app/")) {
        reg.unregister().catch(() => {});
      }
    });
  }).catch(() => {});
}

const root = document.getElementById("root")!;

mc.__mcProgress?.(60);
mc.__mcCreep?.(80, 90);

createRoot(root).render(<App />);

// React har mountet (synkront her). Vi krypper opp mot 90 mens første side
// laster sine lazy-chunks; AdminAuthGate / login-side / vendor-side kaller
// __mcAdminReady() når innholdet er klart. Hard fallback (6 s etter `load`)
// ligger i index.html for sikkerhets skyld.
mc.__mcProgress?.(78);
mc.__mcCreep?.(92, 110);
