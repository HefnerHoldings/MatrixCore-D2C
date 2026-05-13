import { useMemo } from "react";
import { LexiOrb } from "@/features/lexi-orb/LexiOrb";
import type { LexiEmotion, LexiMode, LexiOrbState } from "@shared/lexi-orb/types";
import type { OrbState } from "./CoreOrbCanvas";

interface LexiVoiceOrbProps {
  /** Forenklet legacy-state fra container (drar amp/farge-systemet). */
  orbState: OrbState;
  /** Sann mens mikrofonen tar opp. */
  isRecording: boolean;
  /** Sann mens TTS spiller. */
  isSpeaking: boolean;
  /** Sann mens AI-svar er underveis. */
  isLoading: boolean;
  /** Sist tolkede AI-tilstand (fra /api/lexi-orb/infer). Brukes for emosjon/sub-tema. */
  inferredState?: LexiOrbState | null;
  size: number;
  className?: string;
  /** Lys/mørk variant — orben bytter trail-farge så den leser i begge tema. */
  theme?: "dark" | "light";
}

/**
 * Mapper sanntids-flagg + sist AI-tolkede tilstand til en konkret LexiMode + LexiEmotion
 * og rendrer den rike partikkel-orben. Sanntidsflagg vinner over AI-tilstand for modus
 * (vi vil at orben faktisk reagerer på at den hører/snakker), mens emosjonen kommer fra
 * AI-tolkingen når den finnes.
 */
export function LexiVoiceOrb({
  orbState,
  isRecording,
  isSpeaking,
  isLoading,
  inferredState,
  size,
  className,
  theme = "dark",
}: LexiVoiceOrbProps) {
  const { mode, emotion } = useMemo<{ mode: LexiMode; emotion: LexiEmotion }>(() => {
    const inferredEmotion: LexiEmotion = inferredState?.emotion ?? "calm";

    // Sanntids-aktivitet vinner over AI-tilstand
    if (isRecording) return { mode: "listening", emotion: inferredState?.emotion ?? "curious" };
    if (isSpeaking) return { mode: "broadcasting", emotion: inferredEmotion };
    if (isLoading) return { mode: "reasoning", emotion: inferredState?.emotion ?? "curious" };

    // Legacy "alert"/"happy" får sin egen visuelle signatur
    if (orbState === "alert") return { mode: "executing", emotion: "urgent" };
    if (orbState === "happy") return { mode: "confirmed", emotion: "joyful" };
    if (orbState === "thinking" || orbState === "processing") {
      return { mode: "reasoning", emotion: inferredEmotion };
    }

    // Hviler — bruk siste AI-tolkede modus om vi har en, ellers manifold
    if (inferredState) return { mode: inferredState.mode, emotion: inferredState.emotion };
    return { mode: "manifold", emotion: "calm" };
  }, [orbState, isRecording, isSpeaking, isLoading, inferredState]);

  return (
    <div className={className} style={{ width: size, height: size }} data-testid="lexi-voice-orb">
      <LexiOrb mode={mode} emotion={emotion} size={size} theme={theme} />
    </div>
  );
}
