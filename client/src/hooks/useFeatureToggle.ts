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
//
// Task #1071 — Felles data-hook (`useEffectiveFeatures`) og helper
// (`isFeatureEnabledIn`) er kanonisk lese-vei mot effective-endepunktet.
// NerveShell og siden-nivå kall skal ikke duplisere useQuery-kallet —
// alle bruker samme query-key, TTL og retry-strategi via hooken under.
import { useQuery, type UseQueryResult } from "@tanstack/react-query";

export type FeatureMode = "on" | "off";

export interface EffectiveResponse {
  modules: Record<string, boolean>;
  pages: Record<string, boolean>;
  fronts: Record<string, Record<string, boolean>>;
}

async function fetchEffective(): Promise<EffectiveResponse> {
  const res = await fetch("/api/admin/feature-toggles/effective", { credentials: "include" });
  if (!res.ok) throw new Error(`feature-toggles effective: ${res.status}`);
  return res.json();
}

/**
 * Felles useQuery mot `/api/admin/feature-toggles/effective`. Cache 30s,
 * ingen retry. Returnerer rå payload — kall-stedet velger selv hvordan
 * manglende data skal tolkes (se `isFeatureEnabledIn` og `useFeatureMode`
 * for de to kanoniserte default-strategiene).
 *
 * Default-strategier (begge dokumentert her, ett sted):
 *   - **Siden-nivå** (`useFeatureMode` / `useFeatureEnabled`): returnerer
 *     "off" mens data lastes. Bevisst valg så skjult innhold aldri
 *     "blinker frem" på en konkret side.
 *   - **NerveShell-filtrering av hubs/nav-rader** (via
 *     `isFeatureEnabledIn`): behandler manglende data som synlig — en
 *     hub/side er bare skjult når payloaden eksplisitt setter
 *     `modules`/`pages`-nøkkelen til `false`. Dette unngår at hele
 *     sidemenyen "blinker bort" mens cachen primes på første render.
 */
export function useEffectiveFeatures(): UseQueryResult<EffectiveResponse> {
  return useQuery({
    queryKey: ["/api/admin/feature-toggles/effective"],
    queryFn: fetchEffective,
    staleTime: 30_000,
    retry: false,
  });
}

/**
 * Sentralisert filter-helper: returnerer `true` med mindre nøkkelen er
 * eksplisitt satt til `false` i payloaden. Brukes av NerveShell sin
 * filtrering av hub-faner og nav-rader (default-on når data mangler) —
 * holder `=== false`-sjekken og prefiks-mappingen på ett sted i stedet
 * for å duplisere den i hver filter-callback.
 *
 * NB: For siden-nivå sjekker (der vi vil unngå flash av skjult innhold)
 * skal man bruke `useFeatureMode`/`useFeatureEnabled` i stedet — de har
 * en strengere default-off mens data lastes.
 */
export function isFeatureEnabledIn(
  data: Pick<EffectiveResponse, "modules" | "pages"> | null | undefined,
  key: string,
): boolean {
  if (!data) return true;
  if (key.startsWith("hub:")) return data.modules[key] !== false;
  if (key.startsWith("page:")) return data.pages[key] !== false;
  return true;
}

/**
 * Returnerer modus ("on"/"off") for en gitt toggle-key. Default er "off"
 * mens data lastes / hvis endepunktet er utilgjengelig — bevisst valg så
 * skjulte funksjoner aldri "blinker frem".
 */
export function useFeatureMode(key: string): FeatureMode {
  const q = useEffectiveFeatures();
  if (!q.data) return "off";
  if (key.startsWith("hub:")) return q.data.modules[key] === false ? "off" : "on";
  if (key.startsWith("page:")) return q.data.pages[key] === false ? "off" : "on";
  return "off";
}

/** Boolean-variant for ergonomi: `if (useFeatureEnabled("hub:lojalitet")) …`. */
export function useFeatureEnabled(key: string): boolean {
  return useFeatureMode(key) === "on";
}
