import { orchestratorRun } from "../aiOrchestratorService";
import {
  LEXI_EMOTIONS,
  LEXI_MODES,
  type LexiOrbInferRequest,
  type LexiOrbInferResponse,
  type LexiOrbState,
} from "@shared/lexi-orb/types";
import { pickFallbackState } from "./seed";

const SYSTEM_PROMPT = `Du er Lexi, det levende AI-organismet i MatrixCORE-plattformen. Hver bruker- eller systemhendelse får orben din til å skifte tilstand. Din oppgave er å lese inputten og returnere PRESIST hvilken visuell tilstand orben skal vise — modus, emosjon og menneskelig forklaring på norsk.

Tilgjengelige modus:
- manifold: hvilende hjemtilstand
- listening: tar inn stemme/melding aktivt
- reasoning: vurderer alternativer, ringer av tanke
- exploring: utforsker idéer, skifter mellom former
- searching: søker konkret informasjon
- analyzing: ser mønstre, membran-flyt
- structuring: strukturerer data i rutenett
- revealing: en eureka, danner konstellasjon
- orchestrating: koordinerer flere oppgaver/agenter
- executing: utfører konkret handling, pulserer
- broadcasting: kringkaster, sender ut bølger
- confirmed: oppgave fullført, glinser

Tilgjengelige emosjoner:
- calm: rolig, nøytral
- curious: åpen, nysgjerrig
- concerned: bekymret, men kontrollert
- urgent: kritisk, høy puls
- joyful: lett, glad
- empathetic: varm, varsom
- serious: konsentrert, formell
- celebratory: feirende, sterkt positiv

Du SKAL svare med kun gyldig JSON som matcher dette skjemaet:
{
  "mode": "<en av modusene over>",
  "emotion": "<en av emosjonene over>",
  "label": "<2-4 ord på norsk, hva orben gjør NÅ>",
  "sub": "<kort underlinje, 4-7 ord>",
  "detail": "<én setning som forklarer hva som faktisk skjer i bakgrunnen>",
  "theme": "<2-4 ord temabeskrivelse>",
  "speaker": "<kunde|ansatt|system|leder|ukjent>",
  "category": "<spørsmål|oppgave|feil|varsel|feiring|data|kommunikasjon|ukjent>",
  "reasoning": "<én setning som begrunner valg av modus + emosjon>"
}

Ikke skriv noe annet. Ikke bruk markdown-fences. Ikke oversett feltnavnene.`;

function safeParseJson(raw: string): unknown {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

interface CoerceResult {
  state: LexiOrbState;
  /** True hvis kjernefelt (mode/emotion/label) kom fra modellen, ikke fallback. */
  coreFromAi: boolean;
}

function coerceState(raw: unknown, fallback: LexiOrbState): CoerceResult {
  if (!raw || typeof raw !== "object") return { state: fallback, coreFromAi: false };
  const r = raw as Record<string, unknown>;
  const modeOk = LEXI_MODES.includes(r.mode as never);
  const emotionOk = LEXI_EMOTIONS.includes(r.emotion as never);
  const labelOk = typeof r.label === "string" && (r.label as string).trim().length > 0;
  const mode = modeOk ? (r.mode as LexiOrbState["mode"]) : fallback.mode;
  const emotion = emotionOk ? (r.emotion as LexiOrbState["emotion"]) : fallback.emotion;
  const str = (k: string, fb: string) =>
    typeof r[k] === "string" && (r[k] as string).trim().length > 0 ? (r[k] as string).trim() : fb;
  const speakerOk = ["kunde", "ansatt", "system", "leder", "ukjent"].includes(String(r.speaker));
  const categoryOk = [
    "spørsmål",
    "oppgave",
    "feil",
    "varsel",
    "feiring",
    "data",
    "kommunikasjon",
    "ukjent",
  ].includes(String(r.category));
  return {
    state: {
      mode,
      emotion,
      label: str("label", fallback.label),
      sub: str("sub", fallback.sub),
      detail: str("detail", fallback.detail),
      theme: str("theme", fallback.theme),
      speaker: speakerOk ? (r.speaker as LexiOrbState["speaker"]) : fallback.speaker,
      category: categoryOk ? (r.category as LexiOrbState["category"]) : fallback.category,
      reasoning: str("reasoning", fallback.reasoning),
    },
    coreFromAi: modeOk && emotionOk && labelOk,
  };
}

export interface InferLexiStateOptions extends LexiOrbInferRequest {
  tenantId: string;
  userId: string;
}

export async function inferLexiState(opts: InferLexiStateOptions): Promise<LexiOrbInferResponse> {
  const start = Date.now();
  const fallback = pickFallbackState(opts.input);

  if (!opts.input || !opts.input.trim()) {
    return { state: fallback, source: "fallback", latencyMs: Date.now() - start };
  }

  const ctxParts: string[] = [];
  if (opts.context?.speaker) ctxParts.push(`Avsender: ${opts.context.speaker}`);
  if (opts.context?.activeProgram) ctxParts.push(`Aktivt program: ${opts.context.activeProgram}`);
  if (opts.context?.recentEvents?.length)
    ctxParts.push(`Nylige hendelser: ${opts.context.recentEvents.slice(0, 5).join(" | ")}`);
  const ctxLine = ctxParts.length ? `\n\nKontekst: ${ctxParts.join(". ")}` : "";

  try {
    const result = await orchestratorRun({
      purpose: "fast-cheap",
      module: "system",
      scope: { tenantId: opts.tenantId, userId: opts.userId },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Input: ${opts.input}${ctxLine}` },
      ],
      options: { temperature: 0.4, maxTokens: 400 },
    });

    const parsed = safeParseJson(result.content || "");
    if (parsed === null) {
      console.warn("[lexiOrb] Modellen returnerte ikke gyldig JSON — bruker fallback. Råtekst:", (result.content || "").slice(0, 300));
      return { state: fallback, source: "fallback", latencyMs: Date.now() - start };
    }
    const { state, coreFromAi } = coerceState(parsed, fallback);
    if (!coreFromAi) {
      console.warn("[lexiOrb] Modellsvar manglet gyldige kjernefelt (mode/emotion/label) — markerer som fallback.");
      return { state, source: "fallback", latencyMs: Date.now() - start };
    }
    return {
      state,
      source: "ai",
      model: `${result.provider}/${result.model}`,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    console.warn("[lexiOrb] AI inference failed, using fallback:", err);
    return { state: fallback, source: "fallback", latencyMs: Date.now() - start };
  }
}
