// Produkt-quiz som POSTes til /quiz/answers og rendrer admin-konfigurert
// anbefaling. Hvis funnel-featuren er på og regelen har rabatt-konfig,
// returnerer serveren også en personlig engangs-kode med utløp + en
// "Legg i kurv med rabatt"-CTA fyller handlekurven og pre-applies koden
// i Checkout via sessionStorage.

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type QuizQuestion, type QuizPublicResponse, type QuizRecommendation, type QuizDiscountAward } from "@matrixcore/storefront-sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { addProductToCart } from "@/lib/cart";
import { useTracking } from "@/hooks/useTracking";

const QUIZ_SLUG = "skintype";
const PENDING_DISCOUNT_KEY = "mc_pending_discount_code";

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

interface RecommendedProduct {
  id: string;
  sku: string | null;
  name: string;
  priceMinor: number | null;
}

export default function Quiz() {
  const [quiz, setQuiz] = useState<QuizPublicResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notConfigured, setNotConfigured] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<{ answerId: string; recommendation: QuizRecommendation | null; discount: QuizDiscountAward | null } | null>(null);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [addedToCart, setAddedToCart] = useState(false);
  const [recProduct, setRecProduct] = useState<RecommendedProduct | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [featureOff, setFeatureOff] = useState(false);
  const [, setLocation] = useLocation();
  const sessionToken = useMemo(() => ensureSessionToken(), []);
  // `track` er stabil (useCallback med [] deps) — onClick-handler kan
  // referere den uten at re-renders trigger duplikat-events.
  const { track } = useTracking();

  // E-post er valgfri, men hvis kunden oppgir den må samtykke gis før
  // vi har lov til å sende e-post (markedsføring-loven). Server avviser
  // sending uten samtykke uansett, men vi blokker også UI-stien.
  const emailEntered = email.trim().length > 0;
  const phoneEntered = phone.trim().length > 0;
  const consentRequired = emailEntered || phoneEntered;
  const canSubmit = !!quiz && !!answers[(quiz?.questions ?? [])[step]?.id ?? ""] && !submitting
    && (!consentRequired || marketingConsent);

  // Task #824 — Tikker hvert sekund for nedtellings-visningen til
  // rabatt-koden. Aktiveres bare når kunden faktisk har fått en kode,
  // så vi ikke spinner uten grunn.
  useEffect(() => {
    if (!submitted?.discount) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [submitted?.discount]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    sdk.getQuiz(QUIZ_SLUG)
      .then((data) => {
        if (cancelled) return;
        setQuiz(data);
        setLoading(false);
        // Logg åpning av quizen til funnel-rapporten. Best-effort —
        // hvis featuren er av eller serveren feiler, går quizen videre.
        sdk.startQuiz({ quizSlug: QUIZ_SLUG, sessionToken }).catch(() => { /* ignorer */ });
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

  // Når en anbefaling er klar, hent produkt-detaljer slik at "Legg i
  // kurv"-knappen kan fylle linjen med navn + pris uten en ekstra runde
  // til serveren ved klikk.
  useEffect(() => {
    let cancelled = false;
    if (!submitted?.recommendation) return;
    const slug = submitted.recommendation.productSlug;
    sdk.getProduct(slug)
      .then((p: { id: string; name: string; priceMinor: number | null; sku?: string | null }) => {
        if (cancelled) return;
        setRecProduct({
          id: p.id,
          sku: (p as { sku?: string | null }).sku ?? null,
          name: p.name,
          priceMinor: p.priceMinor ?? null,
        });
      })
      .catch(() => { /* ikke-fatal — knappen fungerer fortsatt */ });
    return () => { cancelled = true; };
  }, [submitted?.recommendation]);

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
    if (consentRequired && !marketingConsent) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await sdk.submitQuizAnswers({
        quizSlug: quiz.slug,
        sessionToken,
        customerEmail: emailEntered ? email.trim() : null,
        customerPhone: phoneEntered ? phone.trim() : null,
        marketingConsent: consentRequired ? marketingConsent : false,
        answers: Object.entries(answers).map(([questionId, value]) => ({
          questionId,
          value,
        })),
      });
      setSubmitted({
        answerId: data.answerId,
        recommendation: data.recommendation ?? null,
        discount: data.discount ?? null,
      });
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

  function buyRecommended() {
    if (!recProduct || !submitted?.recommendation) return;
    addProductToCart({
      productId: recProduct.id,
      sku: recProduct.sku ?? recProduct.id,
      name: recProduct.name,
      unitPriceMinor: recProduct.priceMinor,
      qty: 1,
    });
    if (submitted.discount && typeof window !== "undefined") {
      try {
        sessionStorage.setItem(PENDING_DISCOUNT_KEY, submitted.discount.code);
      } catch {
        /* ignorer */
      }
    }
    setAddedToCart(true);
    setTimeout(() => setLocation("/checkout"), 400);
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
    <DesignSlotsProvider surface="page:quiz">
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
                      disabled={!canSubmit}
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

      {!submitted && !loading && !notConfigured && quiz && (
        <DesignSlot id="quiz-email" label="Quiz-kontakt (valgfri)" hint="Kunden må aktivt huke av samtykke før e-post/SMS sendes.">
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#444" }}>
            <span>E-post (valgfri — for å motta rabatt-koden din)</span>
            <input
              type="email"
              data-testid="input-quiz-email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="navn@eksempel.no"
              style={{ padding: "8px 10px", border: "1px solid #ccc", borderRadius: 6, fontSize: 13 }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#444", marginTop: 8 }}>
            <span>Mobilnummer (valgfri — vi sender koden også på SMS)</span>
            <input
              type="tel"
              data-testid="input-quiz-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+47 xxx xx xxx"
              autoComplete="tel"
              style={{ padding: "8px 10px", border: "1px solid #ccc", borderRadius: 6, fontSize: 13 }}
            />
          </label>
          {consentRequired && (
            <label style={{ display: "flex", alignItems: "flex-start", gap: 6, marginTop: 8, fontSize: 12, color: "#444" }}>
              <input
                type="checkbox"
                data-testid="input-quiz-marketing-consent"
                checked={marketingConsent}
                onChange={(e) => setMarketingConsent(e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <span>
                Ja, jeg samtykker til at dere kan sende meg rabatt-koden og én påminnelse på e-post
                {phoneEntered ? " og/eller SMS" : ""}. Uten samtykke får du fortsatt koden vist her,
                men vi sender ingenting.
              </span>
            </label>
          )}
        </DesignSlot>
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
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  data-testid="button-quiz-buy-recommended"
                  onClick={buyRecommended}
                  disabled={!recProduct || addedToCart}
                  style={{ padding: "8px 14px", background: "#1c4f3a", color: "white", border: "none", borderRadius: 6, fontWeight: 600, cursor: recProduct ? "pointer" : "not-allowed", opacity: recProduct ? 1 : 0.5 }}
                >
                  {addedToCart ? "Lagt i kurv — sender deg til kassen …" : (submitted.discount ? "Kjøp anbefalt produkt med rabatt" : "Kjøp anbefalt produkt")}
                </button>
                <a
                  href={`/produkt/${submitted.recommendation.productSlug}`}
                  data-testid={`link-quiz-rec-${submitted.recommendation.productSlug}`}
                  onClick={() => {
                    // product_click — én per klikk; navigasjonen til
                    // /produkt/:slug trigger deretter en page_view via
                    // TrackingRoot. `recProduct.id` kan være null hvis
                    // produkt-detaljene ikke er hentet ennå (sjelden i
                    // praksis), da utelater vi feltet.
                    void track({
                      eventName: "product_click",
                      url: typeof window !== "undefined" ? window.location.pathname : null,
                      payload: {
                        ...(recProduct?.id ? { productId: recProduct.id } : {}),
                        productSlug: submitted.recommendation!.productSlug,
                        quizSlug: quiz?.slug ?? QUIZ_SLUG,
                        source: "recommendation",
                      },
                    });
                  }}
                  style={{ color: "#1c4f3a", fontWeight: 600 }}
                >
                  Se produktet →
                </a>
              </div>
              {submitted.discount && (() => {
                const expiresMs = new Date(submitted.discount.expiresAt).getTime();
                const remainingMs = Math.max(0, expiresMs - now);
                const hours = Math.floor(remainingMs / 3_600_000);
                const minutes = Math.floor((remainingMs % 3_600_000) / 60_000);
                const seconds = Math.floor((remainingMs % 60_000) / 1000);
                const valueLabel = submitted.discount.kind === "percent"
                  ? `${submitted.discount.value} %`
                  : `kr ${(submitted.discount.value / 100).toFixed(0)}`;
                return (
                  <div
                    data-testid="block-quiz-discount"
                    style={{ marginTop: 12, padding: 12, border: "2px dashed #1c4f3a", borderRadius: 8, background: "#fff" }}
                  >
                    <p style={{ fontSize: 11, color: "#666", textTransform: "uppercase", letterSpacing: 0.5, margin: 0 }}>
                      Din personlige rabatt på {valueLabel}
                    </p>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                      <code
                        data-testid="text-quiz-discount-code"
                        style={{ fontSize: 18, fontWeight: 700, letterSpacing: 1, fontFamily: "monospace", flex: 1 }}
                      >
                        {submitted.discount.code}
                      </code>
                      <button
                        type="button"
                        data-testid="button-quiz-discount-copy"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(submitted.discount!.code);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                          } catch {
                            /* ignorer */
                          }
                        }}
                        style={{ padding: "4px 10px", borderRadius: 4, border: "1px solid #1c4f3a", background: copied ? "#1c4f3a" : "white", color: copied ? "white" : "#1c4f3a", cursor: "pointer", fontSize: 12 }}
                      >
                        {copied ? "Kopiert!" : "Kopier"}
                      </button>
                    </div>
                    <p
                      data-testid="text-quiz-discount-countdown"
                      style={{ fontSize: 12, color: remainingMs < 2 * 3_600_000 ? "#a05a00" : "#666", marginTop: 6, marginBottom: 0 }}
                    >
                      {remainingMs > 0
                        ? `Utløper om ${hours}t ${minutes}m ${seconds}s`
                        : "Koden er utløpt"}
                    </p>
                    {submitted.discount.emailStatus === "sent" && (
                      <p style={{ fontSize: 11, color: "#1c4f3a", marginTop: 4, marginBottom: 0 }}>
                        Vi har også sendt koden til e-posten din.
                      </p>
                    )}
                    {submitted.discount.smsStatus === "sent" && (
                      <p
                        data-testid="text-quiz-discount-sms-sent"
                        style={{ fontSize: 11, color: "#1c4f3a", marginTop: 4, marginBottom: 0 }}
                      >
                        Vi har også sendt koden på SMS.
                      </p>
                    )}
                    {submitted.discount.emailStatus === "skipped"
                      && (submitted.discount.smsStatus === "skipped" || !submitted.discount.smsStatus) && (
                      <p style={{ fontSize: 11, color: "#888", marginTop: 4, marginBottom: 0 }}>
                        Koden er klar her — vi sender ikke e-post eller SMS uten samtykke.
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          ) : (
            <p data-testid="text-quiz-rec-empty" style={{ fontSize: 12, color: "#666" }}>
              Ingen anbefaling matcher svarene ennå — admin kan legge til en regel.
            </p>
          )
        ) : null}
      </DesignSlot>
    </section>
    </DesignSlotsProvider>
  );
}
