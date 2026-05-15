// Task #2445 — Decide whether Orb should hand off to a human.
// Triggers: explicit ("snakk med menneske" / "agent" / "ekte person" / "klage"),
// low confidence (<0.55), high frustration (>0.7), manual button click.

export type HandoffReason = "low_confidence" | "frustration" | "explicit" | "manual";

const EXPLICIT_PATTERNS = [
  /\bsnakk(?:e)?\s+med\s+(?:et\s+)?menneske\b/i,
  /\bekte\s+(?:person|menneske)\b/i,
  /\b(?:menneske|menneskelig)\s+(?:agent|hjelp|kontakt)\b/i,
  /\b(?:human|real\s+person|talk\s+to\s+(?:a\s+)?human)\b/i,
  /\bklage\b/i,
  /\bagent\s+(?:please|takk|nå|na)\b/i,
];

export function detectExplicitHandoff(text: string): boolean {
  if (!text) return false;
  return EXPLICIT_PATTERNS.some((p) => p.test(text));
}

// Lightweight rule-based frustration scorer. The full implementation may
// later call an LLM; for MVP-1 we use lexical heuristics so the handoff
// works even when AI is rate-limited.
const FRUSTRATION_TOKENS = [
  "skuffet","forbanna","forbannet","frustrert","elendig","ubrukelig","håpløs","hapløs",
  "klage","jævlig","jaevlig","fanken","helvete","dårlig","darlig","verste","aldri mer","refunder",
  "angry","useless","horrible","worst","awful","refund","disappointed","frustrated",
];

export function scoreFrustrationLexical(messages: string[]): number {
  if (messages.length === 0) return 0;
  let hits = 0;
  let exclam = 0;
  let upperWords = 0;
  let total = 0;
  for (const m of messages.slice(-3)) {
    const lc = m.toLowerCase();
    for (const tok of FRUSTRATION_TOKENS) if (lc.includes(tok)) hits++;
    exclam += (m.match(/!/g) ?? []).length;
    const words = m.split(/\s+/).filter(Boolean);
    total += words.length;
    for (const w of words) if (w.length > 3 && w === w.toUpperCase() && /[A-ZÆØÅ]/.test(w)) upperWords++;
  }
  let score = 0;
  score += Math.min(0.6, hits * 0.25);
  score += Math.min(0.2, exclam * 0.05);
  if (total > 0) score += Math.min(0.2, (upperWords / total) * 0.6);
  return Math.min(1, score);
}

export interface HandoffDecisionInput {
  lastCustomerText: string;
  recentCustomerMessages: string[];
  orbConfidence: number | null;
  manual?: boolean;
}

export interface HandoffDecision {
  shouldHandoff: boolean;
  reason: HandoffReason | null;
  frustrationScore: number;
}

export function decideHandoff(input: HandoffDecisionInput): HandoffDecision {
  if (input.manual) {
    return { shouldHandoff: true, reason: "manual", frustrationScore: 0 };
  }
  if (input.lastCustomerText && detectExplicitHandoff(input.lastCustomerText)) {
    return { shouldHandoff: true, reason: "explicit", frustrationScore: 0 };
  }
  const frustration = scoreFrustrationLexical(input.recentCustomerMessages);
  if (frustration > 0.7) {
    return { shouldHandoff: true, reason: "frustration", frustrationScore: frustration };
  }
  if (input.orbConfidence != null && input.orbConfidence < 0.55) {
    return { shouldHandoff: true, reason: "low_confidence", frustrationScore: frustration };
  }
  return { shouldHandoff: false, reason: null, frustrationScore: frustration };
}
