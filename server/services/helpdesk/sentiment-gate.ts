// Task #3016 — Sentiment-gate. Klassifiserer inngående melding raskt
// for å avgjøre om AI-agenten i det hele tatt skal prøve å svare, eller
// om saken må rett til menneske. Bruker eksisterende
// `helpdesk_frustration_score`-prompt + OpenAI moderation (best-effort).
import { logger } from "../../logger";
import { runTemplate } from "../ai-prompts-store";

const TAG = "SentimentGate";

export type SentimentBucket = "positiv" | "noytral" | "negativ" | "krever_oppfolging";

export interface SentimentResult {
  score: number;            // 0..1, høyere = mer frustrert
  bucket: SentimentBucket;
  routeToHuman: boolean;
  reason: string;
}

const HUMAN_THRESHOLD = 0.7;

const URGENT_KEYWORDS = [
  "advokat", "anmelder", "anmelde", "politi", "forbrukerrad", "forbrukerrådet",
  "selvmord", "skader meg", "selvskading", "trussel",
  "lyver", "svindel", "bedrageri",
];

export async function classifySentiment(args: {
  text: string;
  frontId?: string | null;
}): Promise<SentimentResult> {
  const text = (args.text ?? "").trim();
  if (!text) return { score: 0, bucket: "noytral", routeToHuman: false, reason: "tom melding" };

  const lower = text.toLowerCase();
  const hit = URGENT_KEYWORDS.find((k) => lower.includes(k));
  if (hit) {
    return {
      score: 1,
      bucket: "krever_oppfolging",
      routeToHuman: true,
      reason: `nøkkelord: ${hit}`,
    };
  }

  try {
    const res = await runTemplate({
      key: "helpdesk_frustration_score",
      variables: { messages: text },
      expectJson: true,
      frontId: args.frontId ?? null,
    });
    const parsed = (res.parsed ?? {}) as { score?: number; reason?: string };
    const score = typeof parsed.score === "number" ? Math.max(0, Math.min(1, parsed.score)) : 0;
    const bucket: SentimentBucket = score >= 0.7 ? "negativ"
      : score >= 0.4 ? "noytral"
      : "positiv";
    return {
      score,
      bucket,
      routeToHuman: score >= HUMAN_THRESHOLD,
      reason: parsed.reason ?? "frustrasjons-score",
    };
  } catch (err) {
    logger.warn(TAG, "sentiment classification failed; defaulting to neutral", { error: String(err) });
    return { score: 0, bucket: "noytral", routeToHuman: false, reason: "klassifisering feilet" };
  }
}
