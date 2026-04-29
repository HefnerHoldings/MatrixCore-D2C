// Task #301 — Composite-score (vektet sum av de fire lagene).
// I dag er supervised + anomaly stub'et til 0; de aktiveres i senere
// taskbølger. Viktig: vektingen MÅ summere til 1.0 så outputen forblir
// 0–100 og kan sammenlignes på tvers av tenants.
export interface CompositeBreakdown {
  rules: number;
  supervised: number;
  anomaly: number;
  signatures: number;
  weights: { rules: number; supervised: number; anomaly: number; signatures: number };
}

export interface CompositeInput {
  rulesScore: number;
  supervisedScore?: number;
  anomalyScore?: number;
  signaturesScore: number;
}

export const DEFAULT_WEIGHTS = {
  rules: 0.4,
  supervised: 0.35,
  anomaly: 0.1,
  signatures: 0.15,
};

export function computeComposite(input: CompositeInput, weightsOverride?: Partial<typeof DEFAULT_WEIGHTS>): {
  score: number;
  breakdown: CompositeBreakdown;
} {
  const weights = { ...DEFAULT_WEIGHTS, ...(weightsOverride ?? {}) };
  const rules = clamp(input.rulesScore);
  const supervised = clamp(input.supervisedScore ?? 0);
  const anomaly = clamp(input.anomalyScore ?? 0);
  const signatures = clamp(input.signaturesScore);

  const score = Math.round(
    rules * weights.rules +
      supervised * weights.supervised +
      anomaly * weights.anomaly +
      signatures * weights.signatures,
  );
  return {
    score: clamp(score),
    breakdown: { rules, supervised, anomaly, signatures, weights },
  };
}

function clamp(n: number): number {
  if (Number.isNaN(n) || !Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}
