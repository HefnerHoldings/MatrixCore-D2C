// Task #2074 — Felles signifikans-logikk for AB-rapport og auto-stopp.
//
// Tidligere lå denne matten inline i `/api/admin/reports/search-ab`.
// Når vi auto-stopper eksperimenter trenger vi nøyaktig samme regler
// (p<0.05, lift>0, min sample/variant) — derfor egen modul.

export const SEARCH_AB_MIN_SAMPLE_PER_VARIANT = 100;
export const SEARCH_AB_SIGNIFICANCE_ALPHA = 0.05;

export type SearchAbRecommendation =
  | "winner"
  | "loser"
  | "needs_more_data"
  | "control"
  | "inconclusive";

export interface SearchAbVariantInput {
  experimentId: string;
  variantKey: string;
  searches: number;
  clicks: number;
  impressions: number;
}

export interface SearchAbVariantStats extends SearchAbVariantInput {
  tag: string;
  ctr: number;
  isControl: boolean;
  controlCtr: number | null;
  lift: number | null;
  pValue: number | null;
  confidenceLow: number | null;
  confidenceHigh: number | null;
  recommendation: SearchAbRecommendation;
  minSamplePerVariant: number;
  significanceAlpha: number;
}

// Φ(z): standard normal CDF via erf-approksimasjon (Abramowitz 7.1.26).
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741;
  const a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const t = 1 / (1 + p * ax);
  const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-ax * ax);
  return sign * y;
}
function normalCdf(z: number): number { return 0.5 * (1 + erf(z / Math.SQRT2)); }

export function twoPropZTest(
  clicksA: number, nA: number, clicksB: number, nB: number,
): { z: number; pValue: number } {
  if (nA <= 0 || nB <= 0) return { z: 0, pValue: 1 };
  const pA = clicksA / nA;
  const pB = clicksB / nB;
  const pooled = (clicksA + clicksB) / (nA + nB);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
  if (!Number.isFinite(se) || se === 0) return { z: 0, pValue: 1 };
  const z = (pA - pB) / se;
  const pValue = 2 * (1 - normalCdf(Math.abs(z)));
  return { z, pValue: Math.max(0, Math.min(1, pValue)) };
}

export function computeSearchAbVariantStats(
  raw: SearchAbVariantInput[],
): SearchAbVariantStats[] {
  const byExp = new Map<string, SearchAbVariantInput[]>();
  for (const v of raw) {
    const arr = byExp.get(v.experimentId) ?? [];
    arr.push(v);
    byExp.set(v.experimentId, arr);
  }
  return raw.map((v) => {
    const ctr = v.searches > 0 ? v.clicks / v.searches : 0;
    const tag = `${v.experimentId}::${v.variantKey}`;
    const group = byExp.get(v.experimentId) ?? [];
    const control = group.find((g) => g.variantKey === "control") ?? null;
    const controlCtr = control && control.searches > 0 ? control.clicks / control.searches : null;
    if (!control || v.variantKey === "control") {
      return {
        ...v, tag, ctr,
        isControl: v.variantKey === "control",
        controlCtr,
        lift: null,
        pValue: null,
        confidenceLow: null,
        confidenceHigh: null,
        recommendation: "control" as SearchAbRecommendation,
        minSamplePerVariant: SEARCH_AB_MIN_SAMPLE_PER_VARIANT,
        significanceAlpha: SEARCH_AB_SIGNIFICANCE_ALPHA,
      };
    }
    const lift = ctr - (controlCtr ?? 0);
    const { pValue } = twoPropZTest(v.clicks, v.searches, control.clicks, control.searches);
    const seDiff = Math.sqrt(
      (ctr * (1 - ctr)) / Math.max(1, v.searches)
      + ((controlCtr ?? 0) * (1 - (controlCtr ?? 0))) / Math.max(1, control.searches),
    );
    const z975 = 1.959963984540054;
    const ciLow = lift - z975 * seDiff;
    const ciHigh = lift + z975 * seDiff;
    let recommendation: SearchAbRecommendation;
    if (v.searches < SEARCH_AB_MIN_SAMPLE_PER_VARIANT || control.searches < SEARCH_AB_MIN_SAMPLE_PER_VARIANT) {
      recommendation = "needs_more_data";
    } else if (pValue < SEARCH_AB_SIGNIFICANCE_ALPHA && lift > 0) {
      recommendation = "winner";
    } else if (pValue < SEARCH_AB_SIGNIFICANCE_ALPHA && lift < 0) {
      recommendation = "loser";
    } else {
      recommendation = "inconclusive";
    }
    return {
      ...v, tag, ctr,
      isControl: false,
      controlCtr,
      lift,
      pValue,
      confidenceLow: ciLow,
      confidenceHigh: ciHigh,
      recommendation,
      minSamplePerVariant: SEARCH_AB_MIN_SAMPLE_PER_VARIANT,
      significanceAlpha: SEARCH_AB_SIGNIFICANCE_ALPHA,
    };
  });
}
