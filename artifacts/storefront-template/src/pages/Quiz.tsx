// Task #772 — Quiz-side. Task #781 — Spørsmål, svar-alternativer og
// resultat-mapping styres nå fra admin via `front_conversion_config`.
// Klienten henter spørsmålene via SDK (`sdk.getQuiz`) og rendrer
// anbefalingen som POST /quiz/answers returnerer i `recommendation`.
// Hvis admin ikke har konfigurert quizen, vises et redaktør-banner.

import { useEffect, useMemo, useState } from "react";
import { DesignSlot } from "@/components/DesignSlot";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type QuizQuestion, type QuizPublicResponse, type QuizRecommendation } from "@matrixcore/storefront-sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";

const QUIZ_SLUG = "skintype";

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
  const [quiz, setQuiz] = useState<QuizPublicResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notConfigured, setNotConfigured] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<{ answerId: string; recommendation: QuizRecommendation | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [featureOff, setFeatureOff] = useState(false);
  const sessionToken = useMemo(() => ensureSessionToken(), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    sdk.getQuiz(QUIZ_SLUG)
      .then((data) => {
        if (cancelled) return;
        setQuiz(data);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        if (isFeatureDisabled(e, "quiz")) {
          setFeatureOff(true);
        } else if (e && typeof e === "object" && "code" in e && (e as { code?: string }).code === "quiz_not_found") {
          setNotConfigured(true);
        } else if (e && typeof e === "object" && "status" in e && (e as { status?: number }).status === 404) {
          setNotConfigured(true);
        } else {
          setError(e instanceof Error ? e.message : String(e));
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  const questions: QuizQuestion[] = quiz?.questions ?? [];
  const current = questions[step];
  const total = questions.length;
  const isLast = total > 0 && step === total - 1;

  function pick(value: string) {
    if (!current) return;
    setAnswers((prev) => ({ ...prev, [current.id]: value }));
  }

  async function submit() {
    if (!quiz) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await sdk.submitQuizAnswers({
        quizSlug: quiz.slug,
        sessionToken,
        answers: Object.entries(answers).map(([questionId, value]) => ({
          questionId,
          value,
        })),
      });
      setSubmitted({ answerId: data.answerId, recommendation: data.recommendation ?? null });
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
      <h1 data-testid="text-quiz-title">{quiz?.title ?? "Finn riktig produkt"}</h1>

      <DesignSlot id="quiz-intro" label="Quiz-intro" hint="Velkomst-tekst og forventning (1-2 setninger).">
        {loading ? (
          <p data-testid="text-quiz-loading">Laster quiz …</p>
        ) : notConfigured ? (
          <p data-testid="text-quiz-not-configured" style={{ fontSize: 12, color: "#666" }}>
            Quiz er ikke konfigurert ennå. Admin må definere spørsmål under Innhold → Konvertering.
          </p>
        ) : (
          <p data-testid="text-quiz-intro">
            {quiz?.intro ?? `Svar på ${total} korte spørsmål så foreslår vi det som passer best for deg.`}
          </p>
        )}
      </DesignSlot>

      {!loading && !notConfigured && quiz && (
        <>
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
        </>
      )}

      <DesignSlot id="quiz-result" label="Quiz-resultat" hint="Personalisert produkt-anbefaling basert på svarene.">
        {submitted ? (
          submitted.recommendation ? (
            <div
              data-testid="block-quiz-recommendation"
              style={{ border: "1px solid #1c4f3a", borderRadius: 8, padding: 12, background: "#f4faf6" }}
            >
              <p style={{ fontWeight: 600, marginBottom: 4 }} data-testid="text-quiz-rec-headline">
                {submitted.recommendation.headline ?? "Vi anbefaler dette produktet"}
              </p>
              {submitted.recommendation.body && (
                <p style={{ fontSize: 13, marginBottom: 8 }} data-testid="text-quiz-rec-body">
                  {submitted.recommendation.body}
                </p>
              )}
              <a
                href={`/produkt/${submitted.recommendation.productSlug}`}
                data-testid={`link-quiz-rec-${submitted.recommendation.productSlug}`}
                style={{ color: "#1c4f3a", fontWeight: 600 }}
              >
                Se produktet →
              </a>
            </div>
          ) : (
            <p data-testid="text-quiz-rec-empty" style={{ fontSize: 12, color: "#666" }}>
              Ingen anbefaling matcher svarene ennå — admin kan legge til en regel.
            </p>
          )
        ) : null}
      </DesignSlot>
    </section>
  );
}
