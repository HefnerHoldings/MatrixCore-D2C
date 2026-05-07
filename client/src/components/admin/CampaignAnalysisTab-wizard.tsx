import { useState, useCallback } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Plus, ChevronRight, ChevronLeft,
  ArrowLeft, PenLine, AlertCircle,
  Clipboard, Copy, Check,
} from "lucide-react";
import {
  type WizardStep, type CampaignForm, type VariantForm,
  PLATFORM_OPTIONS, GOAL_TYPE_OPTIONS,
  buildUtmUrl, parseVariantsFromText,
} from "./CampaignAnalysisTab-types";

import { useTranslation } from "react-i18next";
function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);
  return (
    <button
      onClick={handleCopy}
      className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-[#D4AF37] transition-colors"
      data-testid={`button-copy-${label || "text"}`}
    >
      {copied ? <Check size={12} className="text-[#D4AF37]" /> : <Copy size={12} />}
      {copied ? "Kopiert!" : (label || "Kopier")}
    </button>
  );
}

export function CampaignWizard({ onBack, onSaved }: { onBack: () => void; onSaved: (id: string) => void }) {
  const [step, setStep] = useState<WizardStep>(1);
  const [form, setForm] = useState<CampaignForm>({
    name: "",
    platform: "vg",
    startDate: "",
    endDate: "",
    budget: "",
    objective: "conversions",
    goalType: "konverteringer",
    goalValue: "",
    variants: [{ label: "A", headline: "", primaryText: "", utmId: "", utmContent: "", imageUrl: "", landingPageUrl: "https://betakaroten.plus" }],
  });
  const [error, setError] = useState<string | null>(null);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);

  const applyPaste = () => {
    setPasteError(null);
    const parsed = parseVariantsFromText(pasteText);
    if (parsed.length === 0) {
      setPasteError("Kunne ikke gjenkjenne noen varianter. Støttede formater: (1) overskrift + URL per variant, adskilt med tom linje, eller (2) label:verdi-par med overskrift/utm_id per variant.");
      return;
    }
    setForm(f => ({ ...f, variants: parsed }));
    setPasteMode(false);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const campaign = await apiRequest<{ id: string; [key: string]: unknown }>("/api/admin/ads/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          platform: form.platform,
          objective: form.objective,
          budget: form.budget ? parseInt(form.budget) : null,
          startDate: form.startDate ? new Date(form.startDate) : null,
          endDate: form.endDate ? new Date(form.endDate) : null,
          goalType: form.goalType,
          goalValue: form.goalValue ? parseInt(form.goalValue) : null,
          status: "draft",
        }),
        headers: { "Content-Type": "application/json" },
      });

      const creative = await apiRequest<{ id: string }>("/api/admin/ads/creatives", {
        method: "POST",
        body: JSON.stringify({
          campaignId: campaign.id,
          name: `${form.name} — Varianter`,
          headline: form.variants[0]?.headline || "",
          primaryText: form.variants[0]?.primaryText || "",
          landingPageUrl: "https://betakaroten.plus",
          status: "active",
        }),
        headers: { "Content-Type": "application/json" },
      });

      const campaignSlug = form.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
      for (const v of form.variants) {
        const utmContent = v.utmContent.trim() || `rt-${v.label.toLowerCase()}-${crypto.randomUUID().substring(0, 8)}`;
        const trackingUrl = buildUtmUrl(v.landingPageUrl || "https://betakaroten.plus", form.platform, v.utmId, utmContent, campaignSlug);
        await apiRequest("/api/admin/ads/variants", {
          method: "POST",
          body: JSON.stringify({
            creativeId: creative.id,
            campaignId: campaign.id,
            variantLabel: v.label,
            headline: v.headline,
            primaryText: v.primaryText,
            utmId: v.utmId,
            utmContent,
            trackingUrl,
            imageUrl: v.imageUrl || null,
            status: "active",
          }),
          headers: { "Content-Type": "application/json" },
        });
      }

      return campaign;
    },
    onSuccess: (campaign: { id: string; [key: string]: unknown }) => {
      onSaved(campaign.id as string);
    },
    onError: (err: Error) => {
      setError(err?.message || "Noe gikk galt");
    },
  });

  const addVariant = () => {
    const labels = "ABCDEFGHIJ";
    const label = labels[form.variants.length] || String(form.variants.length + 1);
    setForm(f => ({
      ...f,
      variants: [...f.variants, { label, headline: "", primaryText: "", utmId: "", utmContent: "", imageUrl: "", landingPageUrl: "https://betakaroten.plus" }],
    }));
  };

  const updateVariant = (i: number, field: keyof VariantForm, value: string) => {
    setForm(f => {
      const variants = [...f.variants];
      variants[i] = { ...variants[i], [field]: value };
      return { ...f, variants };
    });
  };

  const removeVariant = (i: number) => {
    if (form.variants.length <= 1) return;
    setForm(f => ({ ...f, variants: f.variants.filter((_, idx) => idx !== i) }));
  };

  const canNext = () => {
    if (step === 1) return form.name.trim().length > 0;
    if (step === 2) return form.goalType.length > 0;
    if (step === 3) return form.variants.every(v => v.headline.trim().length > 0);
    return false;
  };

  return (
    <div data-testid="campaign-wizard">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={onBack} className="p-1.5 hover:bg-stone-100 transition-colors" data-testid="button-wizard-back">
          <ArrowLeft size={16} />
        </button>
        <div>
          <h2 className="text-base font-bold text-stone-900">{"Ny kampanje"}</h2>
          <p className="text-xs text-stone-400">Steg {step} av 3</p>
        </div>
      </div>

      <div className="flex items-center gap-2 mb-6">
        {[1, 2, 3].map((s) => (
          <div key={s} className="flex items-center gap-2">
            <div className={`w-6 h-6 flex items-center justify-center text-[11px] font-bold border transition-colors ${step >= s ? "bg-[#D4AF37] border-[#D4AF37] text-[#1C1C1C]" : "bg-white border-stone-200 text-stone-400"}`}>
              {s}
            </div>
            {s < 3 && <div className={`h-px w-8 transition-colors ${step > s ? "bg-[#D4AF37]" : "bg-stone-200"}`} />}
          </div>
        ))}
        <span className="ml-2 text-xs text-stone-500">
          {step === 1 && "Kampanjeinfo"}
          {step === 2 && "Mål"}
          {step === 3 && "Annonsvarianter"}
        </span>
      </div>

      <div className="bg-white border border-stone-200 p-5 mb-4">
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Kampanjenavn *</label>
              <input
                type="text"
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="F.eks. VG Native — Mai 2025"
                className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-campaign-name"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Plattform</label>
              <div className="flex flex-wrap gap-2">
                {PLATFORM_OPTIONS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setForm(f => ({ ...f, platform: p.value }))}
                    className={`px-3 py-1.5 text-xs border transition-colors ${form.platform === p.value ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium" : "border-stone-200 text-stone-600 hover:border-stone-300"}`}
                    data-testid={`button-platform-${p.value}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Startdato</label>
                <input type="date" value={form.startDate} onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))} className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]" data-testid="input-start-date" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Sluttdato</label>
                <input type="date" value={form.endDate} onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))} className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]" data-testid="input-end-date" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Budsjett (kr)</label>
              <input type="number" value={form.budget} onChange={e => setForm(f => ({ ...f, budget: e.target.value }))} placeholder="F.eks. 50000" className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]" data-testid="input-budget" />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-2">{"Kampanjemål"}</label>
              <div className="flex flex-wrap gap-2">
                {GOAL_TYPE_OPTIONS.map((g) => (
                  <button
                    key={g.value}
                    type="button"
                    onClick={() => setForm(f => ({ ...f, goalType: g.value }))}
                    className={`px-3 py-1.5 text-xs border transition-colors ${form.goalType === g.value ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium" : "border-stone-200 text-stone-600 hover:border-stone-300"}`}
                    data-testid={`button-goal-${g.value}`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">{"Målverdi"}</label>
              <input
                type="number"
                value={form.goalValue}
                onChange={e => setForm(f => ({ ...f, goalValue: e.target.value }))}
                placeholder={form.goalType === "omsetning" || form.goalType === "cpa" ? "kr" : "antall"}
                className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-goal-value"
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-stone-500">Legg til annonsevarianter med UTM-koder, overskrifter og tekster.</p>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => { setPasteMode(false); setPasteError(null); }}
                  className={`flex items-center gap-1 px-2 py-1 text-[10px] border transition-colors ${!pasteMode ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium" : "border-stone-200 text-stone-500 hover:border-stone-300"}`}
                  data-testid="button-mode-manual"
                >
                  <PenLine size={10} /> Manuell
                </button>
                <button
                  type="button"
                  onClick={() => { setPasteMode(true); setPasteError(null); }}
                  className={`flex items-center gap-1 px-2 py-1 text-[10px] border transition-colors ${pasteMode ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium" : "border-stone-200 text-stone-500 hover:border-stone-300"}`}
                  data-testid="button-mode-paste"
                >
                  <Clipboard size={10} /> Lim inn fra dokument
                </button>
              </div>
            </div>

            {pasteMode ? (
              <div className="space-y-3">
                <div className="bg-stone-50 border border-stone-200 p-3 text-[10px] text-stone-500 space-y-1">
                  <p className="font-medium text-stone-700">{"Format — lim inn ett avsnitt per variant:"}</p>
                  <pre className="whitespace-pre-wrap font-mono text-[10px] text-stone-500">{"Overskrift: Få naturlig gyllen hud fra innsiden\nutm_id: variant-a\nLandingsside: /bestill\n\nOverskrift: Beta-karoten — din hemmelige skjønnhetshemmelighet\nutm_id: variant-b\nLandingsside: /bestill"}{`
utm_id: bilde1-vg
utm_content: tekst1-royaltan
Tekst: Royal Tan betakaroten gir deg...
Bilde: https://...

Overskrift: Din sommer-hemmelighet
utm_id: bilde2-vg
utm_content: tekst2-royaltan
Tekst: 8 uker til et nytt skinn...`}</pre>
                  <p className="text-stone-400">{"Nøkkelord som støttes: Overskrift, Tekst, utm_id, utm_content, Bilde, Landingsside"}</p>
                </div>
                <textarea
                  value={pasteText}
                  onChange={e => { setPasteText(e.target.value); setPasteError(null); }}
                  placeholder="Lim inn tekst fra Word-dokument her..."
                  rows={14}
                  className="w-full border border-stone-200 px-3 py-2 text-xs font-mono focus:outline-none focus:border-[#D4AF37] resize-none"
                  data-testid="textarea-paste-variants"
                />
                {pasteError && (
                  <div className="flex items-start gap-2 text-xs text-stone-500 bg-stone-50 border border-stone-200 p-3">
                    <AlertCircle size={14} className="shrink-0 mt-0.5" />
                    {pasteError}
                  </div>
                )}
                <button
                  type="button"
                  onClick={applyPaste}
                  disabled={!pasteText.trim()}
                  className="flex items-center gap-1.5 text-xs font-medium px-4 py-2 bg-stone-800 text-white hover:bg-stone-700 transition-colors disabled:opacity-40"
                  data-testid="button-parse-paste"
                >
                  <Clipboard size={12} /> Analyser og fyll inn varianter
                </button>
              </div>
            ) : (
              <>
            {form.variants.map((v, i) => (
              <div key={i} className="border border-stone-200 p-4 bg-stone-50" data-testid={`variant-form-${i}`}>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold text-stone-700">Variant {v.label}</span>
                  {form.variants.length > 1 && (
                    <button onClick={() => removeVariant(i)} className="text-xs text-stone-400 hover:text-stone-500 transition-colors" data-testid={`button-remove-variant-${i}`}>Fjern</button>
                  )}
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="block text-[10px] font-medium text-stone-600 mb-1">Overskrift *</label>
                    <input
                      type="text"
                      value={v.headline}
                      onChange={e => updateVariant(i, "headline", e.target.value)}
                      placeholder={"F.eks. Få naturlig gyllen hud fra innsiden"}
                      className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                      data-testid={`input-variant-headline-${i}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-stone-600 mb-1">Annonsetekst</label>
                    <textarea
                      value={v.primaryText}
                      onChange={e => updateVariant(i, "primaryText", e.target.value)}
                      placeholder="Kort beskrivelse av annonsen..."
                      rows={2}
                      className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37] resize-none"
                      data-testid={`input-variant-text-${i}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-medium text-stone-600 mb-1">utm_id (bildekode)</label>
                      <input
                        type="text"
                        value={v.utmId}
                        onChange={e => updateVariant(i, "utmId", e.target.value)}
                        placeholder="F.eks. img-solklar-v1"
                        className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                        data-testid={`input-variant-utmid-${i}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-stone-600 mb-1">utm_content (tekstkode)</label>
                      <input
                        type="text"
                        value={v.utmContent}
                        onChange={e => updateVariant(i, "utmContent", e.target.value)}
                        placeholder="F.eks. txt-bronse-v1"
                        className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                        data-testid={`input-variant-utmcontent-${i}`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-stone-600 mb-1">Landingsside-URL</label>
                    <input
                      type="text"
                      value={v.landingPageUrl}
                      onChange={e => updateVariant(i, "landingPageUrl", e.target.value)}
                      className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                      data-testid={`input-variant-landing-${i}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-stone-600 mb-1">Bilde-URL (valgfritt)</label>
                    <input
                      type="text"
                      value={v.imageUrl}
                      onChange={e => updateVariant(i, "imageUrl", e.target.value)}
                      placeholder="https://..."
                      className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                      data-testid={`input-variant-image-${i}`}
                    />
                  </div>
                  {v.headline && (v.utmId || v.utmContent) && (
                    <div className="mt-2 p-2 bg-white border border-stone-200">
                      <p className="text-[10px] text-stone-400 mb-1">{"UTM-URL (forhåndsvisning):"}</p>
                      <p className="text-[10px] text-stone-600 font-mono break-all">
                        {buildUtmUrl(v.landingPageUrl || "https://betakaroten.plus", form.platform, v.utmId, v.utmContent || `rt-${v.label.toLowerCase()}-preview`, form.name)}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ))}
            <button
              onClick={addVariant}
              className="flex items-center gap-1.5 text-xs text-stone-500 hover:text-[#D4AF37] transition-colors border border-dashed border-stone-200 px-3 py-2 w-full justify-center hover:border-[#D4AF37]/50"
              data-testid="button-add-variant"
            >
              <Plus size={12} /> Legg til variant
            </button>
              </>
            )}
          </div>
        )}
      </div>

      {error && <p className="text-xs text-stone-500 mb-3" data-testid="text-wizard-error">{error}</p>}

      <div className="flex items-center justify-between">
        <button
          onClick={() => step > 1 ? setStep((s) => (s - 1) as WizardStep) : onBack()}
          className="flex items-center gap-1.5 text-xs text-stone-500 hover:text-stone-700 transition-colors px-3 py-2 border border-stone-200"
          data-testid="button-wizard-prev"
        >
          <ChevronLeft size={14} /> Tilbake
        </button>
        <button
          onClick={() => {
            if (step < 3) {
              setStep((s) => (s + 1) as WizardStep);
            } else {
              saveMutation.mutate();
            }
          }}
          disabled={!canNext() || saveMutation.isPending}
          className="flex items-center gap-1.5 text-xs font-medium px-4 py-2 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          data-testid="button-wizard-next"
        >
          {step < 3 ? "Neste" : (saveMutation.isPending ? "Lagrer..." : "Opprett kampanje")}
          {step < 3 && <ChevronRight size={14} />}
        </button>
      </div>
    </div>
  );
}
