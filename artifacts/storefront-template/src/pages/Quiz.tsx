// Task #772 — Quiz-side. 3-7 stegs flyt med svar-persist mot
// `POST /api/storefront/v1/quiz/answers` (gated på `quiz`-feature).
//
// Selve spørsmåls-katalogen er tom-skinn her — admin konfigurerer den
// via `front_conversion_config` i en senere task. Mockup-stuben kjører
// 4 demo-spørsmål så flyten kan demoes i `?design=1`.

import { useMemo, useState } from "react";
import { DesignSlot } from "@/components/DesignSlot";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled } from "@matrixcore/storefront-sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";

interface QuizQuestion {
  id: string;
  prompt: string;
  options: Array<{ value: string; label: string }>;
}

const DEMO_QUESTIONS: QuizQuestion[] = [
  { id: "skin-type", prompt: "Hva slags hudtype har du?", options: [
    { value: "dry", label: "Tørr" },
    { value: "normal", label: "Normal" },
    { value: "oily", label: "Fet" },
  ] },
  { id: "tan-shade", prompt: "Hvor mørk vil du bli?", options: [
    { value: "light", label: "Lys" },
    { value: "medium", label: "Middels" },
    { value: "dark", label: "Mørk" },
  ] },
  { id: "frequency", prompt: "Hvor ofte tan-er du?", options: [
    { value: "weekly", label: "Hver uke" },
    { value: "monthly", label: "Hver måned" },
    { value: "rarely", label: "Sjelden" },
  ] },
  { id: "scent", prompt: "Foretrekker du parfymert produkt?", options: [
    { value: "yes", label: "Ja" },
    { value: "no", label: "Nei" },
  ] },
];

function ensureSessionToken(): string {
  if (typeof window === "undefined") return "ssr";
  const KEY = "storefront:quiz:session";
  try {
    const existing = window.localStorage.getItem(KEY);
    if (existing) return existing;
    const token = `qz-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
    window.localStorage.setItem(KEY, token);
    return token;
  } catch {
    return `qz-${Date.now().toString(36)}`;
  }
}

export default function Quiz() {
  const questions = DEMO_QUESTIONS;
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<{ answerId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [featureOff, setFeatureOff] = useState(false);
  const sessionToken = useMemo(() => ensureSessionToken(), []);

  const current = questions[step];
  const isLast = step === questions.length - 1;
  const total = questions.length;

  function pick(value: string) {
    if (!current) return;
    setAnswers((prev) => ({ ...prev, [current.id]: value }));
  }

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const data = await sdk.submitQuizAnswers({
        quizSlug: "skintype",
        sessionToken,
        answers: Object.entries(answers).map(([questionId, value]) => ({
          questionId,
          value,
        })),
      });
      setSubmitted({ answerId: data.answerId });
    } catch (e) {
      if (isFeatureDisabled(e, "quiz")) {
        setFeatureOff(true);
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }

  if (featureOff) {
    return (
      <section>
        <h1>Finn riktig produkt</h1>
        <FeatureOffBanner feature="quiz" />
      </section>
    );
  }

  return (
    <section>
      <h1>Finn riktig produkt</h1>

      <DesignSlot id="quiz-intro" label="Quiz-intro" hint="Velkomst-tekst og forventning (1-2 setninger).">
        <p data-testid="text-quiz-intro">
          Svar på {total} korte spørsmål så foreslår vi det som passer best for deg.
        </p>
      </DesignSlot>

      <DesignSlot id="quiz-progress" label="Quiz-progresjon" hint="Viser hvilket steg av N brukeren er på.">
        <p data-testid="text-quiz-progress" style={{ fontSize: 12, color: "#666" }}>
          Steg {Math.min(step + 1, total)} av {total}
        </p>
      </DesignSlot>

      <DesignSlot id="quiz-question" label="Quiz-spørsmål" hint="Aktivt spørsmål med svar-knapper.">
        {submitted ? (
          <div data-testid="state-quiz-submitted">
            <p>Takk! Vi har lagret svarene dine.</p>
            <p style={{ fontSize: 11, color: "#888" }}>Svar-id: {submitted.answerId}</p>
          </div>
        ) : current ? (
          <div data-testid={`block-quiz-step-${step}`}>
            <p style={{ fontWeight: 600 }} data-testid="text-quiz-prompt">{current.prompt}</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {current.options.map((opt) => {
                const selected = answers[current.id] === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={`button-quiz-option-${current.id}-${opt.value}`}
                    onClick={() => pick(opt.value)}
                    style={{
                      padding: "8px 12px",
                      borderRadius: 6,
                      border: selected ? "2px solid #1c4f3a" : "1px solid #ccc",
                      background: selected ? "#e6f1eb" : "white",
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button
                type="button"
                data-testid="button-quiz-back"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                disabled={step === 0}
              >
                Tilbake
              </button>
              {!isLast ? (
                <button
                  type="button"
                  data-testid="button-quiz-next"
                  onClick={() => setStep((s) => Math.min(total - 1, s + 1))}
                  disabled={!answers[current.id]}
                >
                  Neste
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="button-quiz-submit"
                  onClick={submit}
                  disabled={!answers[current.id] || submitting}
                >
                  {submitting ? "Sender …" : "Se anbefalingen"}
                </button>
              )}
            </div>
            {error && (
              <p data-testid="text-quiz-error" style={{ color: "crimson", fontSize: 12 }}>{error}</p>
            )}
          </div>
        ) : null}
      </DesignSlot>

      <DesignSlot id="quiz-result" label="Quiz-resultat" hint="Personalisert produkt-anbefaling basert på svarene." />
    </section>
  );
}
