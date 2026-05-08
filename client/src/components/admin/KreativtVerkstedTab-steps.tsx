import React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/admin-utils";
import {
  Sparkles, ChevronRight, ChevronLeft, Check,
  Image as ImageIcon, Loader2,
  RefreshCw, Film, Camera, Cpu, Shield,
} from "lucide-react";
import {
  type BriefData, type AngleData, type VariantContent,
  PLATFORMS, TONES, IMAGE_STYLES, PRODUCT_ANGLES, CHAR_LIMITS,
} from "./KreativtVerkstedTab-types";

export function Step1Brief({
  brief, setBrief, onNext, canNext,
}: {
  brief: BriefData;
  setBrief: React.Dispatch<React.SetStateAction<BriefData>>;
  onNext: () => void;
  canNext: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div data-testid="step-brief">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">
            {t("kreativtVerksted.brief.campaignName", "Kampanjenavn")}
          </label>
          <input
            type="text"
            value={brief.campaignName}
            onChange={(e) => setBrief(p => ({ ...p, campaignName: e.target.value }))}
            placeholder="f.eks. Sommer 2026 — Royal Tan"
            className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-campaign-name"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">
            {t("kreativtVerksted.brief.targetAudience", "Målgruppe")}
          </label>
          <input
            type="text"
            value={brief.targetAudience}
            onChange={(e) => setBrief(p => ({ ...p, targetAudience: e.target.value }))}
            placeholder={t("kreativtVerksted.brief.targetAudiencePlaceholder")}
            className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-target-audience"
          />
        </div>
      </div>

      <div className="mb-5">
        <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("kreativtVerksted.brief.messageLabel", "Budskap")}</label>
        <textarea
          value={brief.message}
          onChange={(e) => setBrief(p => ({ ...p, message: e.target.value }))}
          rows={3}
          placeholder={t("kreativtVerksted.brief.messagePlaceholder", "Hva er hovedbudskapet i kampanjen?")}
          className="w-full text-sm border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
          data-testid="input-message"
        />
      </div>

      <div className="mb-5">
        <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">
          {t("kreativtVerksted.brief.platforms", "Plattformer")}
        </label>
        <div className="flex flex-wrap gap-2">
          {PLATFORMS.map(p => {
            const isSelected = brief.platforms.includes(p.value);
            return (
              <button
                key={p.value}
                onClick={() => {
                  setBrief(prev => ({
                    ...prev,
                    platforms: isSelected
                      ? prev.platforms.filter(x => x !== p.value)
                      : [...prev.platforms, p.value],
                  }));
                }}
                className={`flex items-center gap-2 px-3 py-2 text-xs font-medium border transition-colors ${
                  isSelected
                    ? "bg-[#D4AF37] text-[#1C1C1C] border-[#D4AF37]"
                    : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                }`}
                data-testid={`platform-toggle-${p.value}`}
              >
                <span>{p.icon}</span>
                {p.label}
                {isSelected && <Check size={12} />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">
            {t("kreativtVerksted.brief.mediaType", "Medietype")}
          </label>
          <div className="flex gap-1">
            {[
              { value: "images" as const, label: t("kreativtVerksted.brief.images", "Bilder"), icon: <ImageIcon size={12} /> },
              { value: "video" as const, label: t("kreativtVerksted.brief.video", "Video"), icon: <Film size={12} /> },
              { value: "both" as const, label: t("kreativtVerksted.brief.both", "Begge"), icon: <Camera size={12} /> },
            ].map(m => (
              <button
                key={m.value}
                onClick={() => setBrief(p => ({ ...p, mediaType: m.value }))}
                className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-2 text-xs font-medium border transition-colors ${
                  brief.mediaType === m.value
                    ? "bg-stone-800 text-white border-stone-800"
                    : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"
                }`}
                data-testid={`media-type-${m.value}`}
              >
                {m.icon} {m.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">
            {t("kreativtVerksted.brief.variantCount", "Antall varianter: {{count}}", { count: brief.variantCount })}
          </label>
          <input
            type="range"
            min={1}
            max={4}
            value={brief.variantCount}
            onChange={(e) => setBrief(p => ({ ...p, variantCount: parseInt(e.target.value) }))}
            className="w-full accent-[#D4AF37]"
            data-testid="slider-variant-count"
          />
          <div className="flex justify-between text-[10px] text-stone-400 mt-1">
            <span>1</span><span>2</span><span>3</span><span>4</span>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">
            {t("kreativtVerksted.brief.tone", "Tone")}
          </label>
          <div className="flex flex-wrap gap-1">
            {TONES.map(tone => (
              <button
                key={tone.value}
                onClick={() => setBrief(p => ({ ...p, tone: tone.value }))}
                className={`px-2.5 py-1.5 text-[11px] font-medium border transition-colors ${
                  brief.tone === tone.value
                    ? "bg-stone-800 text-white border-stone-800"
                    : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"
                }`}
                data-testid={`tone-${tone.value}`}
              >
                {tone.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <EngineSelectionPanel brief={brief} setBrief={setBrief} />

      <div className="flex justify-end">
        <button
          onClick={onNext}
          disabled={!canNext}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-next-step2"
        >
          {t("kreativtVerksted.brief.nextStep", "Neste: Vinkler")} <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

function EngineSelectionPanel({ brief, setBrief }: { brief: BriefData; setBrief: React.Dispatch<React.SetStateAction<BriefData>> }) {
  const { t } = useTranslation();
  const { data: engines = [] } = useQuery<Array<{ slug: string; name: string; type: string; available: string; stats: { passRate: number; avgScore: number } | null }>>({
    queryKey: ["ci-engines-brief"],
    queryFn: () => apiRequest("/api/creative-intelligence/engines"),
  });

  const relevantEngines = engines.filter(e =>
    e.available === "active" &&
    (brief.mediaType === "video" ? e.type === "video" :
     brief.mediaType === "both" ? true :
     e.type === "image")
  );

  return (
    <div className="mb-5 p-4 border border-stone-200 bg-stone-50/50" data-testid="engine-selection-panel">
      <div className="flex items-center gap-2 mb-3">
        <Cpu size={14} className="text-[#D4AF37]" />
        <span className="text-[11px] font-medium text-stone-600 uppercase tracking-wide">
          {t("kreativtVerksted.brief.engineTitle", "Motor & Quality Gate")}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-[10px] text-stone-500 uppercase mb-1">
            {t("kreativtVerksted.brief.preferredEngine", "Foretrukket motor")}
          </label>
          <select
            value={brief.preferredEngine}
            onChange={(e) => setBrief(p => ({ ...p, preferredEngine: e.target.value }))}
            className="w-full text-sm border border-stone-200 px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="select-preferred-engine"
          >
            <option value="auto">{t("kreativtVerksted.brief.autoEngine", "Auto (intelligent routing)")}</option>
            {relevantEngines.map(e => (
              <option key={e.slug} value={e.slug}>
                {e.name}{e.stats ? ` — ${e.stats.passRate}% pass, snitt ${e.stats.avgScore}` : ""}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-stone-400 mt-1">
            {t("kreativtVerksted.brief.autoEngineHint", "Auto velger den beste motoren basert på prioritet og ytelse.")}
          </p>
        </div>

        <div>
          <label className="block text-[10px] text-stone-500 uppercase mb-1">
            {t("kreativtVerksted.brief.qualityGateTitle", "Quality Gate")}
          </label>
          <button
            onClick={() => setBrief(p => ({ ...p, qualityGateEnabled: !p.qualityGateEnabled }))}
            className={`flex items-center gap-2 w-full px-3 py-2 text-sm font-medium border transition-colors ${
              brief.qualityGateEnabled
                ? "bg-stone-50 text-stone-700 border-stone-200"
                : "bg-white text-stone-500 border-stone-200"
            }`}
            data-testid="toggle-quality-gate"
          >
            <Shield size={14} />
            {brief.qualityGateEnabled
              ? t("kreativtVerksted.brief.qualityGateActive", "Quality Gate aktiv")
              : t("kreativtVerksted.brief.qualityGateInactive", "Quality Gate inaktiv")}
            {brief.qualityGateEnabled && <Check size={12} className="ml-auto" />}
          </button>
          <p className="text-[10px] text-stone-400 mt-1">
            {brief.qualityGateEnabled
              ? t("kreativtVerksted.brief.qualityGateActiveHint", "AI evaluerer hvert bilde på 6 kriterier. Score under 70 trigger automatisk regenerering.")
              : t("kreativtVerksted.brief.qualityGateInactiveHint", "Bilder genereres uten kvalitetskontroll.")}
          </p>
        </div>
      </div>
    </div>
  );
}

export function Step2Vinkler({
  angles, selectedIds, onToggle, maxSelections,
  loading, error, onRegenerate, onNext, onBack, canNext,
}: {
  angles: AngleData[];
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  maxSelections: number;
  loading: boolean;
  error: string;
  onRegenerate: () => void;
  onNext: () => void;
  onBack: () => void;
  canNext: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div data-testid="step-vinkler">
      {loading && (
        <div className="flex items-center gap-3 p-6 bg-stone-50 border border-stone-200 mb-4">
          <Loader2 size={18} className="animate-spin text-[#D4AF37]" />
          <div>
            <p className="text-sm font-medium text-stone-700">
              {t("kreativtVerksted.angles.generating", "Genererer vinkler med AI…")}
            </p>
            <p className="text-xs text-stone-500">
              {t("kreativtVerksted.angles.generatingSeconds", "Dette kan ta noen sekunder")}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 bg-stone-50 border border-stone-200 text-xs text-stone-500 mb-4">{error}</div>
      )}

      {angles.length > 0 && !loading && (
        <>
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs text-stone-500">
              {t("kreativtVerksted.angles.selectCount", "Velg {{max}} vinkel(er) (én per variant). {{selected}}/{{max}} valgt.", {
                max: maxSelections,
                selected: selectedIds.size,
              })}
            </p>
            <button
              onClick={onRegenerate}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 hover:border-stone-300 transition-colors"
              data-testid="button-regenerate-angles"
            >
              <RefreshCw size={12} /> {t("kreativtVerksted.angles.regenerate", "Regenerér")}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
            {angles.map((angle) => {
              const isSelected = selectedIds.has(angle.id);
              const isDisabled = !isSelected && selectedIds.size >= maxSelections;
              return (
                <button
                  key={angle.id}
                  onClick={() => !isDisabled && onToggle(angle.id)}
                  disabled={isDisabled}
                  className={`text-left p-4 border transition-all ${
                    isSelected
                      ? "border-[#D4AF37] bg-stone-50 ring-1 ring-[#D4AF37]/30"
                      : isDisabled
                        ? "border-stone-100 bg-stone-50 opacity-50 cursor-not-allowed"
                        : "border-stone-200 bg-white hover:border-stone-300"
                  }`}
                  data-testid={`angle-card-${angle.id}`}
                >
                  <div className="flex items-start justify-between mb-2">
                    <span className="text-lg">{angle.emoji}</span>
                    {isSelected && <Check size={14} className="text-[#D4AF37] shrink-0" />}
                  </div>
                  <p className="text-xs font-medium text-stone-800 mb-1 leading-snug">{angle.hook}</p>
                  <p className="text-[10px] text-stone-500 mb-2">{angle.description}</p>
                  <div className="flex flex-wrap gap-1">
                    {angle.recommendedPlatforms.map(p => (
                      <span key={p} className="text-[9px] bg-stone-100 text-stone-500 px-1.5 py-0.5">{p}</span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      {angles.length === 0 && !loading && !error && (
        <div className="text-center py-12 border border-stone-200 bg-white mb-4">
          <Sparkles size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-600 mb-1">
            {t("kreativtVerksted.angles.emptyTitle", "Genererer vinkler…")}
          </p>
          <p className="text-xs text-stone-400">
            {t("kreativtVerksted.angles.emptyHint", "AI analyserer briefen din og foreslår vinkler")}
          </p>
        </div>
      )}

      <div className="flex items-center justify-between mt-4">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors"
          data-testid="button-back-step1"
        >
          <ChevronLeft size={14} /> {t("kreativtVerksted.common.back", "Tilbake")}
        </button>
        <button
          onClick={onNext}
          disabled={!canNext}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-next-step3"
        >
          {t("kreativtVerksted.angles.nextStep", "Neste: Innhold")} <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

export function Step3Innhold({
  variantContents, setVariantContents,
  activeVariantTab, setActiveVariantTab,
  activePlatformTab, setActivePlatformTab,
  loading, onNext, onBack,
}: {
  variantContents: VariantContent[];
  setVariantContents: React.Dispatch<React.SetStateAction<VariantContent[]>>;
  activeVariantTab: number;
  setActiveVariantTab: (i: number) => void;
  activePlatformTab: number;
  setActivePlatformTab: (i: number) => void;
  loading: boolean;
  onNext: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();

  if (loading) {
    return (
      <div className="flex items-center gap-3 p-6 bg-stone-50 border border-stone-200" data-testid="step-innhold">
        <Loader2 size={18} className="animate-spin text-[#D4AF37]" />
        <p className="text-sm text-stone-600">
          {t("kreativtVerksted.content.generating", "Genererer innhold for alle varianter…")}
        </p>
      </div>
    );
  }

  const currentVariant = variantContents[activeVariantTab];
  if (!currentVariant) return null;

  const currentPlatformText = currentVariant.platformTexts[activePlatformTab];

  const updateText = (newText: string) => {
    setVariantContents(prev => prev.map((vc, vi) => {
      if (vi !== activeVariantTab) return vc;
      return {
        ...vc,
        platformTexts: vc.platformTexts.map((pt, pi) =>
          pi === activePlatformTab ? { ...pt, text: newText } : pt
        ),
      };
    }));
  };

  const updateVisualDirection = (field: string, value: string) => {
    setVariantContents(prev => prev.map((vc, vi) => {
      if (vi !== activeVariantTab) return vc;
      return {
        ...vc,
        visualDirection: { ...vc.visualDirection, [field]: value },
      };
    }));
  };

  const charCount = currentPlatformText?.text.length || 0;
  const charLimit = currentPlatformText?.charLimit || 125;
  const charStatus = charCount <= charLimit ? "ok" : "over";

  return (
    <div data-testid="step-innhold">
      <div className="flex items-center gap-1 mb-4 border-b border-stone-200">
        {variantContents.map((_, i) => (
          <button
            key={i}
            onClick={() => { setActiveVariantTab(i); setActivePlatformTab(0); }}
            className={`px-4 py-2 text-xs font-medium border-b-2 transition-colors ${
              activeVariantTab === i
                ? "border-[#D4AF37] text-stone-800"
                : "border-transparent text-stone-400 hover:text-stone-600"
            }`}
            data-testid={`variant-tab-${i}`}
          >
            {t("kreativtVerksted.common.variant", "Variant")} {String.fromCharCode(65 + i)}
          </button>
        ))}
      </div>

      <div className="flex items-start gap-2 p-3 bg-stone-50 border border-stone-200 mb-4">
        <Sparkles size={14} className="text-stone-500 mt-0.5 shrink-0" />
        <p className="text-xs text-stone-600">{currentVariant.angleName}</p>
      </div>

      <div className="flex items-center gap-1 mb-3">
        {currentVariant.platformTexts.map((pt, i) => {
          const pLabel = PLATFORMS.find(p => p.value === pt.platform)?.label || pt.platform;
          return (
            <button
              key={i}
              onClick={() => setActivePlatformTab(i)}
              className={`px-3 py-1.5 text-[11px] font-medium border transition-colors ${
                activePlatformTab === i
                  ? "bg-stone-800 text-white border-stone-800"
                  : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"
              }`}
              data-testid={`platform-tab-${pt.platform}`}
            >
              {pLabel}
            </button>
          );
        })}
      </div>

      {currentPlatformText && (
        <div className="mb-4">
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] font-medium text-stone-600 uppercase tracking-wide">
              {t("kreativtVerksted.content.adText", "Annonsetekst")}
            </label>
            <span className={`text-[10px] font-mono px-2 py-0.5 ${
              charStatus === "ok"
                ? "bg-stone-50 text-[#D4AF37] border border-stone-200"
                : "bg-stone-50 text-stone-500 border border-stone-200"
            }`} data-testid="char-count-indicator">
              {charCount}/{charLimit}
            </span>
          </div>
          <textarea
            value={currentPlatformText.text}
            onChange={(e) => updateText(e.target.value)}
            rows={5}
            className={`w-full text-sm border px-3 py-2 resize-none focus:outline-none focus:ring-1 ${
              charStatus === "ok"
                ? "border-stone-200 focus:ring-stone-300"
                : "border-stone-300 focus:ring-stone-300 bg-stone-50/30"
            }`}
            data-testid="textarea-platform-text"
          />
        </div>
      )}

      <div className="border border-stone-200 p-4 mb-4">
        <h4 className="text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-3">
          {t("kreativtVerksted.content.visualDirection", "Visuell retning")}
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-[10px] text-stone-500 mb-1">
              {t("kreativtVerksted.content.imageStyle", "Bildestil")}
            </label>
            <select
              value={currentVariant.visualDirection.imageStyle}
              onChange={(e) => updateVisualDirection("imageStyle", e.target.value)}
              className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-stone-300"
              data-testid="select-image-style"
            >
              {IMAGE_STYLES.map(s => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-stone-500 mb-1">
              {t("kreativtVerksted.content.sceneDescription", "Scene-beskrivelse")}
            </label>
            <input
              type="text"
              value={currentVariant.visualDirection.sceneDescription}
              onChange={(e) => updateVisualDirection("sceneDescription", e.target.value)}
              placeholder={t("kreativtVerksted.content.sceneDescriptionPlaceholder", "f.eks. Strand ved solnedgang")}
              className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-stone-300"
              data-testid="input-scene-description"
            />
          </div>
          <div>
            <label className="block text-[10px] text-stone-500 mb-1">
              {t("kreativtVerksted.content.productAngle", "Produktvinkel")}
            </label>
            <select
              value={currentVariant.visualDirection.productAngle}
              onChange={(e) => updateVisualDirection("productAngle", e.target.value)}
              className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-stone-300"
              data-testid="select-product-angle"
            >
              {PRODUCT_ANGLES.map(a => (
                <option key={a.value} value={a.value}>{a.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between mt-4">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors"
          data-testid="button-back-step2"
        >
          <ChevronLeft size={14} /> {t("kreativtVerksted.common.back", "Tilbake")}
        </button>
        <button
          onClick={onNext}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 transition-colors"
          data-testid="button-next-step4"
        >
          {t("kreativtVerksted.content.nextStep", "Neste: Produksjon")} <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

export { Step4Produksjon, Step5Review } from "./KreativtVerkstedTab-production";
