// Task #783 — Klient-helpere for å lese effektiv tilstand av en
// funksjons-bryter (storefront, admin-hub eller admin-side).
//
// Bruk:
//   const mode = useFeatureMode("page:mcp-klienter");      // "on" | "off"
//   const enabled = useFeatureMode("hub:lojalitet") === "on";
//
// Hooken er en tynn wrapper rundt /api/admin/feature-toggles/effective
// (cache 30s) og returnerer "off" som trygg default mens data hentes —
// kall-stedet kan dermed conditional-rendere uten å vise et flash av
// innhold som senere skjules.
import { useQuery } from "@tanstack/react-query";

export type FeatureMode = "on" | "off";

interface EffectiveResponse {
  modules: Record<string, boolean>;
  pages: Record<string, boolean>;
  fronts: Record<string, Record<string, boolean>>;
}

async function fetchEffective(): Promise<EffectiveResponse> {
  const res = await fetch("/api/admin/feature-toggles/effective", { credentials: "include" });
  if (!res.ok) throw new Error(`feature-toggles effective: ${res.status}`);
  return res.json();
}

function useEffective() {
  return useQuery({
    queryKey: ["/api/admin/feature-toggles/effective"],
    queryFn: fetchEffective,
    staleTime: 30_000,
    retry: false,
  });
}

/**
 * Returnerer modus ("on"/"off") for en gitt toggle-key. Default er "off"
 * mens data lastes / hvis endepunktet er utilgjengelig — bevisst valg så
 * skjulte funksjoner aldri "blinker frem".
 */
export function useFeatureMode(key: string): FeatureMode {
  const q = useEffective();
  if (!q.data) return "off";
  if (key.startsWith("hub:")) return q.data.modules[key] === false ? "off" : "on";
  if (key.startsWith("page:")) return q.data.pages[key] === false ? "off" : "on";
  return "off";
}

/** Boolean-variant for ergonomi: `if (useFeatureEnabled("hub:lojalitet")) …`. */
export function useFeatureEnabled(key: string): boolean {
  return useFeatureMode(key) === "on";
}
