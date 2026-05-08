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

// Task #1758 — Anomali-vekt fix. Tidligere brukte vi {0.40, 0.35, 0.10, 0.15}
// med anomalyScore hardkodet til 0 — det betyr at 10 % av score-budsjettet
// var dødt og alle composite-scorer ble systematisk for lave (~10 % skjev).
// Inntil ekte z-score-anomali er på plass, normaliserer vi bort anomali-vekten
// og fordeler den på de tre aktive lagene proporsjonalt med de gamle vektene.
// Resultat: rules 0.40/(1-0.10)=0.444 → 0.45, supervised 0.35/0.90=0.388 → 0.40,
// signatures 0.15/0.90=0.166 → 0.15. Sum = 1.00.
export const DEFAULT_WEIGHTS = {
  rules: 0.45,
  supervised: 0.40,
  anomaly: 0,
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
