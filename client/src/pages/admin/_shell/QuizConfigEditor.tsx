// Task #781 — Quiz-konfigurator. Lar admin definere quiz-slug, spørsmål,
// svar-alternativer og resultat-mapping (svar → produkt-anbefaling) per
// front. Lagres i `front_conversion_config` med config_key="quiz" via
// /api/admin/conversion-config/quiz. Storefront-Quiz-siden henter
// spørsmålene via SDK (`sdk.getQuiz`) og POST /quiz/answers regner ut
// første matchende regel og returnerer den som `recommendation`.

import { useEffect, useState } from "react";
import { Card, ACCENTS } from "./_shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald;

type OptionDraft = { value: string; label: string };
type QuestionDraft = { id: string; prompt: string; options: OptionDraft[] };
// Task #824 — Per-regel rabatt-konfig for Quiz-konverterings-trakten.
// Når feltene er fylt ut og funnel-featuren er på, genererer backend en
// engangs-kode i `discount_codes` og sender e-post via Resend.
type DiscountKind = "percent" | "fixed_ore" | "free_shipping";
// Task #839 — A/B-test-variant per regel. Når `variants` har ≥2 elementer
// genererer backend en deterministisk hash per session og fordeler kunder
// etter `weight`. Med ≤1 variant fungerer feltene som en vanlig single-
// discount (root-feltene brukes).
type DiscountVariantDraft = {
  key: string;
  weight: number;
  kind: DiscountKind;
  value: number;
  hours: number;
  scope: "recommended_product" | "all";
};
type DiscountDraft = {
  enabled: boolean;
  kind: DiscountKind;
  value: number;
  hours: number;
  scope: "recommended_product" | "all";
  variants: DiscountVariantDraft[];
};
type RuleDraft = {
  when: Array<{ questionId: string; value: string }>;
  productSlug: string;
  headline: string;
  body: string;
  discount: DiscountDraft;
};

const DEFAULT_DISCOUNT: DiscountDraft = {
  enabled: false,
  kind: "percent",
  value: 10,
  hours: 24,
  scope: "recommended_product",
  variants: [],
};
type QuizDraft = {
  slug: string;
  title: string;
  intro: string;
  questions: QuestionDraft[];
  results: RuleDraft[];
  defaultProductSlug: string;
};
type ConfigDraft = { enabled: boolean; quizzes: QuizDraft[] };

const DEFAULT_QUIZ: QuizDraft = {
  slug: "skintype",
  title: "Finn riktig produkt",
  intro: t("quizConfigEditor:svarPaa3KorteSpoersmaal"),
  questions: [
    {
      id: "skin-type",
      prompt: "Hva slags hudtype har du?",
      options: [
        { value: "dry", label: t("quizConfigEditor:toerr") },
        { value: "normal", label: "Normal" },
        { value: "oily", label: "Fet" },
      ],
    },
  ],
  results: [],
  defaultProductSlug: "",
};

const DEFAULT_CONFIG: ConfigDraft = { enabled: true, quizzes: [DEFAULT_QUIZ] };

async function fetchQuizConfig(): Promise<ConfigDraft | null> {
  const res = await fetch(`/api/admin/conversion-config`, { credentials: "include" });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  const data = await res.json() as { quiz?: ConfigDraft | null };
  return data.quiz ?? null;
}

async function saveQuizConfig(payload: ConfigDraft): Promise<void> {
  const res = await fetch(`/api/admin/conversion-config/quiz`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payload }),
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
}

function normalizeQuiz(q: Partial<QuizDraft>): QuizDraft {
  return {
    slug: q.slug ?? "",
    title: q.title ?? "",
    intro: q.intro ?? "",
    questions: (q.questions ?? []).map((qu) => ({
      id: qu.id ?? "",
      prompt: qu.prompt ?? "",
      options: (qu.options ?? []).map((o) => ({ value: o.value ?? "", label: o.label ?? "" })),
    })),
    results: (q.results ?? []).map((r) => {
      const rawDiscount = (r as { discount?: (Partial<DiscountDraft> & { variants?: Array<Partial<DiscountVariantDraft>> }) | null }).discount;
      const normalizeKind = (k: unknown): DiscountKind =>
        k === "fixed_ore" || k === "free_shipping" ? k : "percent";
      const normalizeScope = (s: unknown): DiscountVariantDraft["scope"] =>
        s === "all" ? "all" : "recommended_product";
      const variants: DiscountVariantDraft[] = Array.isArray(rawDiscount?.variants)
        ? rawDiscount!.variants!
            .map((v, idx) => ({
              key: typeof v?.key === "string" && v.key.trim() ? v.key.trim() : `v${idx + 1}`,
              weight: typeof v?.weight === "number" && v.weight > 0 ? Math.floor(v.weight) : 1,
              kind: normalizeKind(v?.kind),
              value: typeof v?.value === "number" ? v.value : DEFAULT_DISCOUNT.value,
              hours: typeof v?.hours === "number" ? v.hours : DEFAULT_DISCOUNT.hours,
              scope: normalizeScope(v?.scope),
            }))
            .slice(0, 8)
        : [];
      const discount: DiscountDraft = rawDiscount && typeof rawDiscount === "object"
        ? {
            enabled: true,
            kind: normalizeKind(rawDiscount.kind),
            value: typeof rawDiscount.value === "number" ? rawDiscount.value : DEFAULT_DISCOUNT.value,
            hours: typeof rawDiscount.hours === "number" ? rawDiscount.hours : DEFAULT_DISCOUNT.hours,
            scope: normalizeScope(rawDiscount.scope),
            variants,
          }
        : { ...DEFAULT_DISCOUNT, variants: [] };
      return {
        when: (r.when ?? []).map((c) => ({ questionId: c.questionId ?? "", value: c.value ?? "" })),
        productSlug: r.productSlug ?? "",
        headline: r.headline ?? "",
        body: r.body ?? "",
        discount,
      };
    }),
    defaultProductSlug: q.defaultProductSlug ?? "",
  };
}

export function QuizConfigEditor() {
  const { toast } = useToast();
  const [draft, setDraft] = useState<ConfigDraft>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchQuizConfig()
      .then((data) => {
        if (cancelled) return;
        if (data && Array.isArray(data.quizzes) && data.quizzes.length > 0) {
          setDraft({
            enabled: data.enabled !== false,
            quizzes: data.quizzes.map(normalizeQuiz),
          });
        }
        setLoading(false);
      })
      .catch((e) => {
        toast({ title: "Kunne ikke hente quiz-konfig", description: String(e), variant: "destructive" });
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [toast]);

  const active = draft.quizzes[activeIdx];

  function updateActive(patch: Partial<QuizDraft>) {
    setDraft((d) => ({
      ...d,
      quizzes: d.quizzes.map((q, i) => (i === activeIdx ? { ...q, ...patch } : q)),
    }));
  }

  function addQuiz() {
    setDraft((d) => ({
      ...d,
      quizzes: [
        ...d.quizzes,
        { ...DEFAULT_QUIZ, slug: `quiz-${d.quizzes.length + 1}`, title: "Ny quiz", questions: [], results: [] },
      ],
    }));
    setActiveIdx(draft.quizzes.length);
  }

  function removeQuiz(idx: number) {
    if (!confirm("Slette denne quizen?")) return;
    setDraft((d) => ({ ...d, quizzes: d.quizzes.filter((_, i) => i !== idx) }));
    setActiveIdx(0);
  }

  function addQuestion() {
    if (!active) return;
    const id = `q-${active.questions.length + 1}`;
    updateActive({
      questions: [...active.questions, { id, prompt: "", options: [{ value: "yes", label: "Ja" }, { value: "no", label: "Nei" }] }],
    });
  }

  function updateQuestion(qIdx: number, patch: Partial<QuestionDraft>) {
    if (!active) return;
    updateActive({
      questions: active.questions.map((q, i) => (i === qIdx ? { ...q, ...patch } : q)),
    });
  }

  function removeQuestion(qIdx: number) {
    if (!active) return;
    updateActive({ questions: active.questions.filter((_, i) => i !== qIdx) });
  }

  function addOption(qIdx: number) {
    if (!active) return;
    const q = active.questions[qIdx];
    updateQuestion(qIdx, { options: [...q.options, { value: "", label: "" }] });
  }

  function updateOption(qIdx: number, oIdx: number, patch: Partial<OptionDraft>) {
    if (!active) return;
    const q = active.questions[qIdx];
    updateQuestion(qIdx, {
      options: q.options.map((o, i) => (i === oIdx ? { ...o, ...patch } : o)),
    });
  }

  function removeOption(qIdx: number, oIdx: number) {
    if (!active) return;
    const q = active.questions[qIdx];
    updateQuestion(qIdx, { options: q.options.filter((_, i) => i !== oIdx) });
  }

  function addRule() {
    if (!active) return;
    updateActive({
      results: [...active.results, { when: [], productSlug: "", headline: "", body: "", discount: { ...DEFAULT_DISCOUNT, variants: [] } }],
    });
  }

  function updateDiscount(rIdx: number, patch: Partial<DiscountDraft>) {
    if (!active) return;
    const r = active.results[rIdx];
    updateRule(rIdx, { discount: { ...r.discount, ...patch } });
  }

  function addVariant(rIdx: number) {
    if (!active) return;
    const r = active.results[rIdx];
    if (r.discount.variants.length >= 8) return;
    const seed: DiscountVariantDraft = r.discount.variants.length === 0
      ? { key: "kontroll", weight: 1, kind: r.discount.kind, value: r.discount.value, hours: r.discount.hours, scope: r.discount.scope }
      : { key: `variant-${r.discount.variants.length + 1}`, weight: 1, kind: "percent", value: 10, hours: r.discount.hours, scope: r.discount.scope };
    updateDiscount(rIdx, { variants: [...r.discount.variants, seed] });
  }

  function updateVariant(rIdx: number, vIdx: number, patch: Partial<DiscountVariantDraft>) {
    if (!active) return;
    const r = active.results[rIdx];
    updateDiscount(rIdx, {
      variants: r.discount.variants.map((v, i) => (i === vIdx ? { ...v, ...patch } : v)),
    });
  }

  function removeVariant(rIdx: number, vIdx: number) {
    if (!active) return;
    const r = active.results[rIdx];
    updateDiscount(rIdx, { variants: r.discount.variants.filter((_, i) => i !== vIdx) });
  }

  function updateRule(rIdx: number, patch: Partial<RuleDraft>) {
    if (!active) return;
    updateActive({
      results: active.results.map((r, i) => (i === rIdx ? { ...r, ...patch } : r)),
    });
  }

  function removeRule(rIdx: number) {
    if (!active) return;
    updateActive({ results: active.results.filter((_, i) => i !== rIdx) });
  }

  function addCondition(rIdx: number) {
    if (!active) return;
    const r = active.results[rIdx];
    updateRule(rIdx, { when: [...r.when, { questionId: active.questions[0]?.id ?? "", value: "" }] });
  }

  function updateCondition(rIdx: number, cIdx: number, patch: Partial<{ questionId: string; value: string }>) {
    if (!active) return;
    const r = active.results[rIdx];
    updateRule(rIdx, {
      when: r.when.map((c, i) => (i === cIdx ? { ...c, ...patch } : c)),
    });
  }

  function removeCondition(rIdx: number, cIdx: number) {
    if (!active) return;
    const r = active.results[rIdx];
    updateRule(rIdx, { when: r.when.filter((_, i) => i !== cIdx) });
  }

  async function save() {
    setSaving(true);
    try {
      // Konverter tomme tekst-felt til null der kontrakten tillater det.
      const payload: ConfigDraft = {
        enabled: draft.enabled,
        quizzes: draft.quizzes.map((q) => ({
          slug: q.slug.trim(),
          title: q.title.trim(),
          intro: q.intro.trim(),
          defaultProductSlug: q.defaultProductSlug.trim(),
          questions: q.questions.map((qu) => ({
            id: qu.id.trim(),
            prompt: qu.prompt.trim(),
            options: qu.options
              .filter((o) => o.value.trim() && o.label.trim())
              .map((o) => ({ value: o.value.trim(), label: o.label.trim() })),
          })),
          results: q.results.map((r) => ({
            when: r.when.filter((c) => c.questionId && c.value),
            productSlug: r.productSlug.trim(),
            headline: r.headline.trim(),
            body: r.body.trim(),
            discount: r.discount,
          })),
        })),
      };
      // Nulle ut tomme valgfrie felt etter trim slik at validering aksepterer
      // dem (kontrakten har `.nullable().optional()`).
      const sanitized = {
        ...payload,
        quizzes: payload.quizzes.map((q) => ({
          ...q,
          intro: q.intro || null,
          defaultProductSlug: q.defaultProductSlug || null,
          results: q.results.map((r) => ({
            ...r,
            headline: r.headline || null,
            body: r.body || null,
            // Task #824 — kontrakten godtar `null` for ikke-aktiv rabatt.
            // Task #839 — variants er valgfri; tas kun med når ≥1 ikke-tom
            // variant er definert. Backend bruker root-feltene som default
            // når variants mangler eller er tom.
            discount: r.discount.enabled
              ? {
                  kind: r.discount.kind,
                  value: Math.max(0, Math.floor(r.discount.value || 0)),
                  hours: Math.min(168, Math.max(1, Math.floor(r.discount.hours || 1))),
                  scope: r.discount.scope,
                  ...(r.discount.variants.length > 0
                    ? {
                        variants: r.discount.variants
                          .filter((v) => v.key.trim().length > 0)
                          .map((v) => ({
                            key: v.key.trim().slice(0, 60),
                            weight: Math.max(1, Math.min(1000, Math.floor(v.weight || 1))),
                            kind: v.kind,
                            value: Math.max(0, Math.floor(v.value || 0)),
                            hours: Math.min(168, Math.max(1, Math.floor(v.hours || 1))),
                            scope: v.scope,
                          })),
                      }
                    : {}),
                }
              : null,
          })),
        })),
      };
      await saveQuizConfig(sanitized as unknown as ConfigDraft);
      toast({ title: "Quiz-konfig lagret" });
    } catch (e) {
      toast({ title: "Lagring feilet", description: String(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <Card title="Produkt-quiz" subtitle="Laster …" accent={accent}>
        <div />
      </Card>
    );
  }

  return (
    <Card
      title="Produkt-quiz"
      subtitle={t("quizConfigEditor:definerQuizSpoersmaaleneOgHvilket")}
      accent={accent}
    >
      <div className="space-y-4" data-testid="block-quiz-config">
        <label className="flex items-center gap-2 text-[12px]">
          <input
            type="checkbox"
            data-testid="checkbox-quiz-enabled"
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
          />
          <span>{t("quizConfigEditor:slaaPaaProduktQuiz")}</span>
        </label>

        <div className="flex flex-wrap gap-2 items-center border-b pb-2">
          {draft.quizzes.map((q, i) => (
            <button
              key={i}
              type="button"
              data-testid={`tab-quiz-${i}`}
              onClick={() => setActiveIdx(i)}
              className={`px-3 py-1 text-[12px] border rounded ${
                i === activeIdx ? "bg-emerald-50 border-emerald-400" : "bg-white border-slate-200"
              }`}
            >
              {q.slug || `quiz-${i + 1}`}
            </button>
          ))}
          <Button
            type="button"
            data-testid="button-add-quiz"
            variant="outline"
            size="sm"
            onClick={addQuiz}
          >
            + Ny quiz
          </Button>
        </div>

        {active && (
          <div className="space-y-4" data-testid={`block-quiz-edit-${activeIdx}`}>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Slug (URL-bit)</Label>
                <Input
                  data-testid="input-quiz-slug"
                  value={active.slug}
                  onChange={(e) => updateActive({ slug: e.target.value })}
                />
              </div>
              <div>
                <Label>Default-produkt-slug (valgfritt)</Label>
                <Input
                  data-testid="input-quiz-default-product"
                  value={active.defaultProductSlug}
                  onChange={(e) => updateActive({ defaultProductSlug: e.target.value })}
                  placeholder="f.eks. royal-tan"
                />
              </div>
              <div className="col-span-2">
                <Label>Tittel</Label>
                <Input
                  data-testid="input-quiz-title"
                  value={active.title}
                  onChange={(e) => updateActive({ title: e.target.value })}
                />
              </div>
              <div className="col-span-2">
                <Label>Intro</Label>
                <Textarea
                  data-testid="input-quiz-intro"
                  rows={2}
                  value={active.intro}
                  onChange={(e) => updateActive({ intro: e.target.value })}
                />
              </div>
            </div>

            <div className="border rounded p-3 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-[13px] font-semibold">{t("quizConfigEditor:spoersmaal")} ({active.questions.length})</h4>
                <Button type="button" data-testid="button-add-question" size="sm" variant="outline" onClick={addQuestion}>
                  {t("quizConfigEditor:spoersmaal")}
                </Button>
              </div>
              {active.questions.map((q, qIdx) => (
                <div key={qIdx} className="border rounded p-2 space-y-2 bg-slate-50" data-testid={`block-question-${qIdx}`}>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[11px]">{t("quizConfigEditor:spoersmaalId")}</Label>
                      <Input
                        data-testid={`input-question-id-${qIdx}`}
                        value={q.id}
                        onChange={(e) => updateQuestion(qIdx, { id: e.target.value })}
                      />
                    </div>
                    <div className="flex items-end justify-end">
                      <Button
                        type="button"
                        data-testid={`button-remove-question-${qIdx}`}
                        size="sm"
                        variant="outline"
                        onClick={() => removeQuestion(qIdx)}
                      >
                        {t("quizConfigEditor:fjernSpoersmaal")}
                      </Button>
                    </div>
                    <div className="col-span-2">
                      <Label className="text-[11px]">{t("quizConfigEditor:spoersmaalsTekst")}</Label>
                      <Input
                        data-testid={`input-question-prompt-${qIdx}`}
                        value={q.prompt}
                        onChange={(e) => updateQuestion(qIdx, { prompt: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px]">Svar-alternativer</Label>
                    {q.options.map((o, oIdx) => (
                      <div key={oIdx} className="flex gap-2 items-center" data-testid={`block-option-${qIdx}-${oIdx}`}>
                        <Input
                          data-testid={`input-option-value-${qIdx}-${oIdx}`}
                          placeholder="value (ID)"
                          value={o.value}
                          onChange={(e) => updateOption(qIdx, oIdx, { value: e.target.value })}
                          className="flex-1"
                        />
                        <Input
                          data-testid={`input-option-label-${qIdx}-${oIdx}`}
                          placeholder="Label (vises)"
                          value={o.label}
                          onChange={(e) => updateOption(qIdx, oIdx, { label: e.target.value })}
                          className="flex-1"
                        />
                        <Button
                          type="button"
                          data-testid={`button-remove-option-${qIdx}-${oIdx}`}
                          size="sm"
                          variant="outline"
                          onClick={() => removeOption(qIdx, oIdx)}
                        >
                          ×
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      data-testid={`button-add-option-${qIdx}`}
                      size="sm"
                      variant="outline"
                      onClick={() => addOption(qIdx)}
                    >
                      + Alternativ
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="border rounded p-3 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-[13px] font-semibold">Resultat-regler ({active.results.length})</h4>
                <Button type="button" data-testid="button-add-rule" size="sm" variant="outline" onClick={addRule}>
                  + Regel
                </Button>
              </div>
              <p className="text-[11px] text-slate-500">
                {t("quizConfigEditor:foersteRegelBeskrivelse")}
              </p>
              {active.results.map((r, rIdx) => (
                <div key={rIdx} className="border rounded p-2 space-y-2 bg-slate-50" data-testid={`block-rule-${rIdx}`}>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[11px]">Anbefalt produkt-slug</Label>
                      <Input
                        data-testid={`input-rule-product-${rIdx}`}
                        value={r.productSlug}
                        onChange={(e) => updateRule(rIdx, { productSlug: e.target.value })}
                        placeholder="royal-tan"
                      />
                    </div>
                    <div className="flex items-end justify-end">
                      <Button
                        type="button"
                        data-testid={`button-remove-rule-${rIdx}`}
                        size="sm"
                        variant="outline"
                        onClick={() => removeRule(rIdx)}
                      >
                        Fjern regel
                      </Button>
                    </div>
                    <div>
                      <Label className="text-[11px]">Overskrift (valgfri)</Label>
                      <Input
                        data-testid={`input-rule-headline-${rIdx}`}
                        value={r.headline}
                        onChange={(e) => updateRule(rIdx, { headline: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label className="text-[11px]">Begrunnelse (valgfri)</Label>
                      <Input
                        data-testid={`input-rule-body-${rIdx}`}
                        value={r.body}
                        onChange={(e) => updateRule(rIdx, { body: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px]">{t("quizConfigEditor:betingelserAlleMaaVaereSanne")}</Label>
                    {r.when.map((c, cIdx) => {
                      const q = active.questions.find((qu) => qu.id === c.questionId);
                      return (
                        <div key={cIdx} className="flex gap-2 items-center" data-testid={`block-cond-${rIdx}-${cIdx}`}>
                          <select
                            data-testid={`select-cond-question-${rIdx}-${cIdx}`}
                            className="h-9 border rounded px-2 text-[12px] flex-1"
                            value={c.questionId}
                            onChange={(e) => updateCondition(rIdx, cIdx, { questionId: e.target.value, value: "" })}
                          >
                            <option value="">{t("quizConfigEditor:velgSpoersmaal")}</option>
                            {active.questions.map((qu) => (
                              <option key={qu.id} value={qu.id}>{qu.id} — {qu.prompt.slice(0, 30)}</option>
                            ))}
                          </select>
                          <select
                            data-testid={`select-cond-value-${rIdx}-${cIdx}`}
                            className="h-9 border rounded px-2 text-[12px] flex-1"
                            value={c.value}
                            onChange={(e) => updateCondition(rIdx, cIdx, { value: e.target.value })}
                          >
                            <option value="">{t("quizConfigEditor:velgSvar")}</option>
                            {q?.options.map((o) => (
                              <option key={o.value} value={o.value}>{o.label} ({o.value})</option>
                            ))}
                          </select>
                          <Button
                            type="button"
                            data-testid={`button-remove-cond-${rIdx}-${cIdx}`}
                            size="sm"
                            variant="outline"
                            onClick={() => removeCondition(rIdx, cIdx)}
                          >
                            ×
                          </Button>
                        </div>
                      );
                    })}
                    <Button
                      type="button"
                      data-testid={`button-add-cond-${rIdx}`}
                      size="sm"
                      variant="outline"
                      onClick={() => addCondition(rIdx)}
                    >
                      + Betingelse
                    </Button>
                  </div>

                  <div className="border-t pt-2 space-y-2" data-testid={`block-rule-discount-${rIdx}`}>
                    <label className="flex items-center gap-2 text-[12px] font-medium">
                      <input
                        type="checkbox"
                        data-testid={`checkbox-rule-discount-enabled-${rIdx}`}
                        checked={r.discount.enabled}
                        onChange={(e) => updateDiscount(rIdx, { enabled: e.target.checked })}
                      />
                      <span>Auto-utsted rabatt-kode (krever feature «quiz_conversion_funnel»)</span>
                    </label>
                    {r.discount.enabled && (
                      <div className="grid grid-cols-2 gap-2 pl-5">
                        <div>
                          <Label className="text-[11px]">Rabatt-type</Label>
                          <select
                            data-testid={`select-rule-discount-kind-${rIdx}`}
                            className="h-9 border rounded px-2 text-[12px] w-full"
                            value={r.discount.kind}
                            onChange={(e) => updateDiscount(rIdx, { kind: e.target.value as DiscountDraft["kind"] })}
                          >
                            <option value="percent">Prosent</option>
                            <option value="fixed_ore">{t("quizConfigEditor:fastBeloepOere")}</option>
                            <option value="free_shipping">Gratis frakt</option>
                          </select>
                        </div>
                        <div>
                          <Label className="text-[11px]">
                            {r.discount.kind === "percent"
                              ? "Verdi (%)"
                              : r.discount.kind === "free_shipping"
                                ? "Verdi (ignoreres)"
                                : t("quizConfigEditor:verdiOere")}
                          </Label>
                          <Input
                            data-testid={`input-rule-discount-value-${rIdx}`}
                            type="number"
                            min={0}
                            value={r.discount.value}
                            onChange={(e) => updateDiscount(rIdx, { value: Number(e.target.value) })}
                            disabled={r.discount.kind === "free_shipping"}
                          />
                        </div>
                        <div>
                          <Label className="text-[11px]">Gyldig i (timer)</Label>
                          <Input
                            data-testid={`input-rule-discount-hours-${rIdx}`}
                            type="number"
                            min={1}
                            max={168}
                            value={r.discount.hours}
                            onChange={(e) => updateDiscount(rIdx, { hours: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <Label className="text-[11px]">Gjelder for</Label>
                          <select
                            data-testid={`select-rule-discount-scope-${rIdx}`}
                            className="h-9 border rounded px-2 text-[12px] w-full"
                            value={r.discount.scope}
                            onChange={(e) => updateDiscount(rIdx, { scope: e.target.value as DiscountDraft["scope"] })}
                          >
                            <option value="recommended_product">Kun anbefalt produkt</option>
                            <option value="all">Hele kassen</option>
                          </select>
                        </div>
                        <div className="col-span-2 mt-2 border-t pt-2">
                          <div className="flex items-center justify-between mb-1">
                            <Label className="text-[11px] font-semibold">
                              A/B-test-varianter ({r.discount.variants.length})
                            </Label>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-testid={`button-add-variant-${rIdx}`}
                              onClick={() => addVariant(rIdx)}
                              disabled={r.discount.variants.length >= 8}
                            >
                              + Legg til variant
                            </Button>
                          </div>
                          <p className="text-[10px] text-muted-foreground mb-2">
                            {t("quizConfigEditor:trenger2VarianterForAa")}
                            (deterministisk per session-token).
                          </p>
                          {r.discount.variants.map((v, vIdx) => (
                            <div
                              key={vIdx}
                              className="grid grid-cols-12 gap-1 items-end mb-1"
                              data-testid={`row-variant-${rIdx}-${vIdx}`}
                            >
                              <div className="col-span-3">
                                <Label className="text-[10px]">{t("quizConfigEditor:noekkel")}</Label>
                                <Input
                                  className="h-8 text-[11px]"
                                  data-testid={`input-variant-key-${rIdx}-${vIdx}`}
                                  value={v.key}
                                  onChange={(e) => updateVariant(rIdx, vIdx, { key: e.target.value })}
                                />
                              </div>
                              <div className="col-span-1">
                                <Label className="text-[10px]">Vekt</Label>
                                <Input
                                  className="h-8 text-[11px]"
                                  data-testid={`input-variant-weight-${rIdx}-${vIdx}`}
                                  type="number"
                                  min={1}
                                  value={v.weight}
                                  onChange={(e) => updateVariant(rIdx, vIdx, { weight: Number(e.target.value) })}
                                />
                              </div>
                              <div className="col-span-2">
                                <Label className="text-[10px]">Type</Label>
                                <select
                                  className="h-8 border rounded px-1 text-[11px] w-full"
                                  data-testid={`select-variant-kind-${rIdx}-${vIdx}`}
                                  value={v.kind}
                                  onChange={(e) => updateVariant(rIdx, vIdx, { kind: e.target.value as DiscountKind })}
                                >
                                  <option value="percent">%</option>
                                  <option value="fixed_ore">{t("quizConfigEditor:oere")}</option>
                                  <option value="free_shipping">frakt</option>
                                </select>
                              </div>
                              <div className="col-span-2">
                                <Label className="text-[10px]">Verdi</Label>
                                <Input
                                  className="h-8 text-[11px]"
                                  data-testid={`input-variant-value-${rIdx}-${vIdx}`}
                                  type="number"
                                  min={0}
                                  value={v.value}
                                  onChange={(e) => updateVariant(rIdx, vIdx, { value: Number(e.target.value) })}
                                  disabled={v.kind === "free_shipping"}
                                />
                              </div>
                              <div className="col-span-1">
                                <Label className="text-[10px]">Timer</Label>
                                <Input
                                  className="h-8 text-[11px]"
                                  data-testid={`input-variant-hours-${rIdx}-${vIdx}`}
                                  type="number"
                                  min={1}
                                  max={168}
                                  value={v.hours}
                                  onChange={(e) => updateVariant(rIdx, vIdx, { hours: Number(e.target.value) })}
                                />
                              </div>
                              <div className="col-span-2">
                                <Label className="text-[10px]">Scope</Label>
                                <select
                                  className="h-8 border rounded px-1 text-[11px] w-full"
                                  data-testid={`select-variant-scope-${rIdx}-${vIdx}`}
                                  value={v.scope}
                                  onChange={(e) => updateVariant(rIdx, vIdx, { scope: e.target.value as DiscountVariantDraft["scope"] })}
                                >
                                  <option value="recommended_product">prod</option>
                                  <option value="all">alt</option>
                                </select>
                              </div>
                              <div className="col-span-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 px-2 text-[11px]"
                                  data-testid={`button-remove-variant-${rIdx}-${vIdx}`}
                                  onClick={() => removeVariant(rIdx, vIdx)}
                                >
                                  ✕
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-between items-center">
              <Button
                type="button"
                data-testid="button-remove-quiz"
                variant="outline"
                size="sm"
                onClick={() => removeQuiz(activeIdx)}
              >
                {t("quizConfigEditor:slettDenneQuizen")}
              </Button>
              <Button data-testid="button-save-quiz" onClick={save} disabled={saving}>
                {saving ? t("quizConfigEditor:lagrer") : t("quizConfigEditor:lagreQuizKonfig")}
              </Button>
            </div>
          </div>
        )}

        {!active && (
          <p className="text-[12px] text-slate-500">{t("quizConfigEditor:ingenQuizDefinertTrykkNy")}</p>
        )}
      </div>
    </Card>
  );
}
