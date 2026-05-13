// Adapter — bundle-kode importerer `useTheme` fra "@/components/ThemeProvider".
// Vi kan ikke bruke prosjektets `useResolvedTheme` her fordi orben er montert
// globalt (utenfor admin-shellet der ThemeProvider lever) — det ville gitt
// "Invalid hook call" når orben prøver å lese tema. Leser i stedet
// dark/light direkte fra <html class="dark">-flagget som settes globalt.
import { useEffect, useState } from "react";

function readMode(): "dark" | "light" {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function useTheme(): { resolvedTheme: "dark" | "light" } {
  const [mode, setMode] = useState<"dark" | "light">(() => readMode());
  useEffect(() => {
    if (typeof window === "undefined") return;
    const obs = new MutationObserver(() => setMode(readMode()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return { resolvedTheme: mode };
}

export { ThemeProvider } from "@/contexts/ThemeContext";
