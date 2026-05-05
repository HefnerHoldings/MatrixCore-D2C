// Task #1142 — Felles retry/backoff-policy for flush-jobbene som sender
// AI win-back e-post (`outbox-flush.ts`) og inkasso-varsel
// (`invoice-reminders.ts`). Når Resend er nede eller en mal-render-feil
// er forbigående, vil flushen tidligere ha markert raden som permanent
// `failed` og aldri prøvd igjen — som ga stille tap av reaktiverings-
// inntekt og lovpålagte inkassovarsler. Denne modulen samler reglene
// for eksponentiell backoff og terskelen for "permanent feilet" så
// begge flushene oppfører seg likt og daily-alert-jobben kan finne
// rader som har gitt opp.
//
// Backoff-trinn (millis): 15min, 1h, 6h.
// Maks 3 forsøk totalt (initial-forsøk + 2 retries).

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/** Backoff-tabell. `BACKOFF_MS[n]` = ventetid før forsøk nr. (n+1).
 *  Indeks 0 brukes etter første mislykkede forsøk (retryCount: 0 → 1). */
export const BACKOFF_MS: readonly number[] = [
  15 * MINUTE_MS, // etter forsøk 1 → vent 15 min før forsøk 2
  1 * HOUR_MS,    // etter forsøk 2 → vent 1 time før forsøk 3
  6 * HOUR_MS,    // etter forsøk 3 → vent 6 timer (brukes ikke om MAX=3)
];

/** Maks antall forsøk per rad (initial + retries). Etter dette regnes
 *  raden som permanent feilet og fanges av daily-alert-jobben. */
export const MAX_ATTEMPTS = 3;

export interface RetryDecision {
  /** Skal raden retryes? Hvis false er den permanent feilet. */
  shouldRetry: boolean;
  /** Ny verdi for `retry_count` etter dette forsøket. */
  nextRetryCount: number;
  /** Tidspunkt for neste forsøk (kun satt hvis shouldRetry=true). */
  nextRetryAt: Date | null;
}

/** Beregner retry-state etter et mislykket forsøk.
 *
 *  @param currentRetryCount  Antall forsøk RAD-en har bak seg FØR dette
 *                             forsøket (dvs. lest rett ut av DB-kolonnen).
 *  @param now                 Referanse-tid (default: now).
 */
export function computeRetryDecision(
  currentRetryCount: number,
  now: Date = new Date(),
): RetryDecision {
  // Antall forsøk inkludert det vi nettopp gjorde:
  const attemptsMade = currentRetryCount + 1;
  const nextRetryCount = attemptsMade;

  if (attemptsMade >= MAX_ATTEMPTS) {
    return { shouldRetry: false, nextRetryCount, nextRetryAt: null };
  }

  // Velg backoff-trinn ut fra hvor mange forsøk vi har gjort.
  // attemptsMade=1 → BACKOFF_MS[0] (15min), attemptsMade=2 → BACKOFF_MS[1] (1h).
  const stepIdx = Math.min(attemptsMade - 1, BACKOFF_MS.length - 1);
  const delayMs = BACKOFF_MS[stepIdx];
  return {
    shouldRetry: true,
    nextRetryCount,
    nextRetryAt: new Date(now.getTime() + delayMs),
  };
}

/** "Skip"-årsaker som IKKE skal retryes — de representerer policy-valg
 *  (engine='never', no_recipient, missing_customer_id) og vil aldri
 *  endre seg ved et nytt forsøk. */
export function isPermanentSkip(reason: string | null | undefined): boolean {
  if (!reason) return false;
  const r = reason.toLowerCase();
  return (
    r.includes("missing_customer_id") ||
    r.includes("no_recipient") ||
    r.includes("engine_policy") ||
    r.startsWith("skipped:")
  );
}
