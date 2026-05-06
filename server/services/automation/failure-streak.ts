// Task #680 — Streak-deteksjon for påfølgende failed-runs på en flow.
//
// Run-history-fanen viser hver enkelt feil, men admin må selv åpne
// fanen for å oppdage at f.eks. `send_email` har feilet 3 timer på
// rad. Denne helperen brukes av automation-flows-runner-en til å
// trigge en proaktiv Orb-notifikasjon når samme flow får N
// påfølgende failures — én gang per "feil-streak", ikke hver tick.
//
// Helperen er ren (ingen DB / ingen side-effekter) slik at den kan
// enhetstestes uten oppsett.

export const DEFAULT_FAILURE_STREAK_THRESHOLD = 3;
export const MIN_FAILURE_STREAK_THRESHOLD = 2;
export const MAX_FAILURE_STREAK_THRESHOLD = 20;

export interface StreakRun {
  id: string;
  status: "running" | "completed" | "failed" | "skipped";
  details?: Record<string, unknown> | null;
}

/**
 * Leser `failureStreakThreshold` fra en flow-settings-blob med fallback
 * til DEFAULT_FAILURE_STREAK_THRESHOLD. Klemmer til [MIN, MAX] slik at
 * UI ikke kan deaktivere varsling helt eller spamme med for små
 * verdier.
 */
export function readFailureStreakThreshold(
  settings: Record<string, unknown> | null | undefined,
): number {
  const raw = settings && typeof settings === "object" ? (settings as Record<string, unknown>).failureStreakThreshold : undefined;
  const n = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : DEFAULT_FAILURE_STREAK_THRESHOLD;
  if (n < MIN_FAILURE_STREAK_THRESHOLD) return MIN_FAILURE_STREAK_THRESHOLD;
  if (n > MAX_FAILURE_STREAK_THRESHOLD) return MAX_FAILURE_STREAK_THRESHOLD;
  return n;
}

/**
 * Telle antall påfølgende failed-runs starting fra det nyeste runnet.
 * `runs` skal være sortert nyest-først (DESC startedAt). 'running' og
 * 'skipped' bryter ikke streaken — de hoppes over (skipped = ingen
 * trigger-match, ikke en feil; running = pågående). 'completed' bryter
 * streaken umiddelbart.
 */
export function computeFailureStreak(runs: StreakRun[]): number {
  let streak = 0;
  for (const r of runs) {
    if (r.status === "failed") {
      streak += 1;
      continue;
    }
    if (r.status === "completed") break;
    // skipped / running: hopp over uten å bryte
  }
  return streak;
}

/**
 * Sjekker om vi allerede har sendt streak-varsel for den AKTIVE
 * feil-streaken på en flow. Idempotens-tilstanden lagres på selve
 * flow-en (`settings.activeFailureStreakAlerted`) og nullstilles av
 * runner-en når en `completed`-kjøring bryter streaken — slik blir
 * guarden korrekt selv for streak-er som er lengre enn vinduet vi
 * leser run-history fra.
 */
export function streakAlreadyAlerted(
  settings: Record<string, unknown> | null | undefined,
): boolean {
  if (!settings || typeof settings !== "object") return false;
  return (settings as Record<string, unknown>).activeFailureStreakAlerted === true;
}

/**
 * Task #1313 — Admin kan pause streak-varsling per flow uten å
 * deaktivere selve flowen. Brukes for testflows eller flows som er
 * kjent ustabile mens en integrasjon repareres. Når flagget er satt
 * hopper runner-en helt over `maybeNotifyFailureStreak`, slik at
 * admin ikke spammes mens feilen er kjent. Selve flow-kjøringen og
 * run-historikken er upåvirket — varslene er pauset, ikke flowen.
 */
export function isFailureStreakAlertingPaused(
  settings: Record<string, unknown> | null | undefined,
): boolean {
  if (!settings || typeof settings !== "object") return false;
  return (settings as Record<string, unknown>).failureStreakAlertsPaused === true;
}
