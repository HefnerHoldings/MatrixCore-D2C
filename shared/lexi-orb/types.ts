export type LexiMode =
  | "manifold"
  | "listening"
  | "reasoning"
  | "exploring"
  | "searching"
  | "analyzing"
  | "structuring"
  | "revealing"
  | "orchestrating"
  | "executing"
  | "broadcasting"
  | "confirmed";

export type LexiEmotion =
  | "calm"
  | "curious"
  | "concerned"
  | "urgent"
  | "joyful"
  | "empathetic"
  | "serious"
  | "celebratory";

export type LexiCategory =
  | "spørsmål"
  | "oppgave"
  | "feil"
  | "varsel"
  | "feiring"
  | "data"
  | "kommunikasjon"
  | "ukjent";

export type LexiSpeaker = "kunde" | "ansatt" | "system" | "leder" | "ukjent";

export interface LexiOrbState {
  mode: LexiMode;
  emotion: LexiEmotion;
  label: string;
  sub: string;
  detail: string;
  theme: string;
  speaker: LexiSpeaker;
  category: LexiCategory;
  reasoning: string;
}

export interface LexiOrbInferRequest {
  input: string;
  context?: {
    speaker?: LexiSpeaker;
    activeProgram?: string;
    recentEvents?: string[];
  };
}

export interface LexiOrbInferResponse {
  state: LexiOrbState;
  source: "ai" | "fallback";
  model?: string;
  latencyMs: number;
}

export const LEXI_MODES: LexiMode[] = [
  "manifold",
  "listening",
  "reasoning",
  "exploring",
  "searching",
  "analyzing",
  "structuring",
  "revealing",
  "orchestrating",
  "executing",
  "broadcasting",
  "confirmed",
];

export const LEXI_EMOTIONS: LexiEmotion[] = [
  "calm",
  "curious",
  "concerned",
  "urgent",
  "joyful",
  "empathetic",
  "serious",
  "celebratory",
];
