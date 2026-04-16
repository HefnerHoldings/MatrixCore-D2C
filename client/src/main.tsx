import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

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
