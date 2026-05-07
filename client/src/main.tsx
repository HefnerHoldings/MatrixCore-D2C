import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { fetchAndInjectSnippets } from "./lib/snippet-injector";
// Task #1668 — Initialiser admin-i18n så snart bundlen lastes. Idempotent.
import { initAdminI18n } from "./i18n";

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

createRoot(root).render(<App />);

function dismissSplash() {
  const splash = document.getElementById("splash");
  if (splash) {
    splash.classList.add("hidden");
    setTimeout(() => splash.remove(), 700);
  }
  root.classList.add("ready");
}

if (document.readyState === "complete") {
  requestAnimationFrame(dismissSplash);
} else {
  window.addEventListener("load", () => requestAnimationFrame(dismissSplash));
}
