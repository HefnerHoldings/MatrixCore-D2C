// Task #786 — Mønster-deteksjon for re-bestillingsinvitasjoner.
//
// Vi ser etter (customerId, productId)-par der:
//   - Det finnes ≥2 leverte ordre på produktet.
//   - Intervallet mellom kjøpene er konsistent (median ± 20%).
//   - Forventet neste-kjøp-dato (siste-kjøp + median-intervall) ligger i
//     et "due-vindu" rundt nå (default ±3 dager).
//
// Funksjonen er ren: den tar inn et sett ordre-rader og returnerer
// kandidater. Selve DB-spørringen + e-post/SMS-utsendingen ligger i
// `reorder-service.ts` slik at denne fila kan unit-testes uten DB.

export interface OrderRow {
  customerId: string;
  productId: string;
  createdAt: Date;
}

export interface PatternCandidate {
  customerId: string;
  productId: string;
  /** Median av observerte intervaller, avrundet til nærmeste dag. */
  intervalDays: number;
  /** Hvor mange ordre denne kandidaten er beregnet på (≥2). */
  orderCount: number;
  /** Forventet neste-kjøp-dato (sisteKjøp + intervalDays). */
  expectedNextAt: Date;
  /** Tidsstempel for siste observerte kjøp. */
  lastOrderAt: Date;
  /**
   * Forventet "tomt-dato" = lastOrderAt + intervalDays.
   * Identisk med expectedNextAt for vanlig due-deteksjon, men eksponert
   * som eget felt så proaktiv-flyten kan bygge prognoser uten å re-regne.
   */
  predictedRunoutAt: Date;
  /** Hvor mange dager fra `now` til predictedRunoutAt (negativ = passert). */
  daysUntilRunout: number;
}

export interface DetectPatternsOptions {
  /** Aksepter intervaller som ligger innenfor median ± toleransePct. */
  toleranceFraction?: number; // default 0.20 (20%)
  /** Hvor stort due-vindu rundt forventet-neste-kjøp som teller (dager). */
  dueWindowDays?: number; // default 3
  /** Minimum og maksimum tillatt intervall (dager). */
  minIntervalDays?: number; // default 14
  maxIntervalDays?: number; // default 120
  /** Tidspunktet vi sammenligner mot (default = new Date()). */
  now?: Date;
}

/**
 * Egne opsjoner for proaktiv-deteksjon. I stedet for å se
 * etter "neste kjøp er rundt nå" plukker vi kandidater der forventet
 * tomt-dato ligger N dager FREM i tid, slik at vi kan varsle kunden før
 * de faktisk går tomme.
 */
export interface DetectProactivePatternsOptions
  extends Omit<DetectPatternsOptions, "dueWindowDays"> {
  /**
   * Minimum antall dager FRA `now` TIL predictedRunoutAt for at en
   * kandidat skal regnes som proaktiv. Default = 5.
   */
  minDaysAhead?: number;
  /** Maksimum antall dager fra `now` til predictedRunoutAt. Default = 10. */
  maxDaysAhead?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Detekter re-bestillings-kandidater fra en flat liste med (customer,
 * product, createdAt)-rader. Rene funksjoner — ingen DB.
 */
export function detectReorderPatterns(
  orders: OrderRow[],
  opts: DetectPatternsOptions = {},
): PatternCandidate[] {
  const tolerance = opts.toleranceFraction ?? 0.20;
  const dueWindowMs = (opts.dueWindowDays ?? 3) * DAY_MS;
  const minInterval = opts.minIntervalDays ?? 14;
  const maxInterval = opts.maxIntervalDays ?? 120;
  const now = (opts.now ?? new Date()).getTime();

  // Group by customer+product.
  const groups = new Map<string, OrderRow[]>();
  for (const row of orders) {
    if (!row.customerId || !row.productId) continue;
    const key = `${row.customerId}::${row.productId}`;
    let g = groups.get(key);
    if (!g) {
      g = [];
      groups.set(key, g);
    }
    g.push(row);
  }

  const candidates: PatternCandidate[] = [];
  for (const [, group] of groups) {
    if (group.length < 2) continue;
    const sorted = [...group].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    );
    const intervalsMs: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      intervalsMs.push(sorted[i].createdAt.getTime() - sorted[i - 1].createdAt.getTime());
    }
    if (intervalsMs.length === 0) continue;
    const sortedIntervals = [...intervalsMs].sort((a, b) => a - b);
    const medianMs = median(sortedIntervals);
    if (medianMs <= 0) continue;
    const medianDays = Math.round(medianMs / DAY_MS);
    if (medianDays < minInterval || medianDays > maxInterval) continue;

    // Konsistens: alle intervaller skal ligge innenfor median ± toleranse.
    const lo = medianMs * (1 - tolerance);
    const hi = medianMs * (1 + tolerance);
    const consistent = intervalsMs.every((ms) => ms >= lo && ms <= hi);
    if (!consistent) continue;

    const lastOrderAt = sorted[sorted.length - 1].createdAt;
    const expectedNextAt = new Date(lastOrderAt.getTime() + medianMs);
    const diff = Math.abs(expectedNextAt.getTime() - now);
    if (diff > dueWindowMs) continue;

    const daysUntilRunout = Math.round((expectedNextAt.getTime() - now) / DAY_MS);
    candidates.push({
      customerId: sorted[0].customerId,
      productId: sorted[0].productId,
      intervalDays: medianDays,
      orderCount: sorted.length,
      expectedNextAt,
      lastOrderAt,
      predictedRunoutAt: expectedNextAt,
      daysUntilRunout,
    });
  }
  return candidates;
}

/**
 * Plukker kandidater der forventet tomt-dato ligger
 * `[minDaysAhead, maxDaysAhead]` dager frem i tid. Bruker samme
 * konsistens-/intervall-regler som `detectReorderPatterns`, men med
 * et fremover-vindu i stedet for et "rundt nå"-vindu.
 *
 * Returnerte kandidater er sortert med tidligst tomt-dato først.
 */
export function detectProactivePatterns(
  orders: OrderRow[],
  opts: DetectProactivePatternsOptions = {},
): PatternCandidate[] {
  const tolerance = opts.toleranceFraction ?? 0.20;
  const minInterval = opts.minIntervalDays ?? 14;
  const maxInterval = opts.maxIntervalDays ?? 120;
  const minDaysAhead = opts.minDaysAhead ?? 5;
  const maxDaysAhead = opts.maxDaysAhead ?? 10;
  const now = (opts.now ?? new Date()).getTime();
  const minMs = now + minDaysAhead * DAY_MS;
  const maxMs = now + maxDaysAhead * DAY_MS;

  const groups = new Map<string, OrderRow[]>();
  for (const row of orders) {
    if (!row.customerId || !row.productId) continue;
    const key = `${row.customerId}::${row.productId}`;
    let g = groups.get(key);
    if (!g) {
      g = [];
      groups.set(key, g);
    }
    g.push(row);
  }

  const candidates: PatternCandidate[] = [];
  for (const [, group] of groups) {
    if (group.length < 2) continue;
    const sorted = [...group].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    );
    const intervalsMs: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      intervalsMs.push(sorted[i].createdAt.getTime() - sorted[i - 1].createdAt.getTime());
    }
    if (intervalsMs.length === 0) continue;
    const sortedIntervals = [...intervalsMs].sort((a, b) => a - b);
    const medianMs = median(sortedIntervals);
    if (medianMs <= 0) continue;
    const medianDays = Math.round(medianMs / DAY_MS);
    if (medianDays < minInterval || medianDays > maxInterval) continue;

    const lo = medianMs * (1 - tolerance);
    const hi = medianMs * (1 + tolerance);
    const consistent = intervalsMs.every((ms) => ms >= lo && ms <= hi);
    if (!consistent) continue;

    const lastOrderAt = sorted[sorted.length - 1].createdAt;
    const predictedRunoutAt = new Date(lastOrderAt.getTime() + medianMs);
    if (predictedRunoutAt.getTime() < minMs || predictedRunoutAt.getTime() > maxMs) continue;

    const daysUntilRunout = Math.round((predictedRunoutAt.getTime() - now) / DAY_MS);
    candidates.push({
      customerId: sorted[0].customerId,
      productId: sorted[0].productId,
      intervalDays: medianDays,
      orderCount: sorted.length,
      expectedNextAt: predictedRunoutAt,
      lastOrderAt,
      predictedRunoutAt,
      daysUntilRunout,
    });
  }
  candidates.sort((a, b) => a.predictedRunoutAt.getTime() - b.predictedRunoutAt.getTime());
  return candidates;
}
