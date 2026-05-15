// Task #2382 (sub-step 9) — Viewport-aware polling
//
// React-hook som returnerer `refetchInterval` for TanStack Query basert
// på om et DOM-element er synlig i viewport. Når elementet er off-screen
// (f.eks. en overlay som er lukket eller en fane som ikke vises) returneres
// `false` slik at TanStack Query slutter å polle. Når det kommer inn igjen
// returneres `baseMs`. Dette sparer både CPU på klient og last på backend
// for paneler som ellers ville polle hvert 5/15/30 sekund i bakgrunnen.
//
// Bruk:
//   const containerRef = useRef<HTMLDivElement>(null);
//   const interval = useViewportPolling(containerRef, 15000);
//   useQuery({ queryKey: [...], refetchInterval: interval });
//
// `interval` er enten `baseMs` (synlig) eller `false` (skjult).
import { useEffect, useState, type RefObject } from "react";

export type ViewportPollingInterval = number | false;

export function useViewportPolling(
  ref: RefObject<Element | null>,
  baseMs: number,
  options: { rootMargin?: string; threshold?: number } = {},
): ViewportPollingInterval {
  const [isVisible, setIsVisible] = useState<boolean>(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsVisible(entry.isIntersecting);
      },
      { rootMargin: options.rootMargin ?? "0px", threshold: options.threshold ?? 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, options.rootMargin, options.threshold]);

  // Pause også når dokumentet er skjult (tab byttet, vindu minimert).
  const [docVisible, setDocVisible] = useState<boolean>(
    typeof document === "undefined" ? true : !document.hidden,
  );
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => setDocVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  return isVisible && docVisible ? baseMs : false;
}
