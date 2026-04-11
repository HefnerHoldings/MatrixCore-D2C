import { useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Sparkles, ChevronRight, ChevronLeft, Check, Download,
  Image as ImageIcon, Eye, Wand2, FileText, Loader2, Plus,
  Target, X, RefreshCw, ThumbsUp, ThumbsDown, Play,
  Palette, Type, Film, Camera, Pencil, Package,
  Monitor, Smartphone,
} from "lucide-react";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import { AdPreviewMockup, type PreviewPlatform, type AdPreviewData } from "./AdPreviewMockup";

type Step = 1 | 2 | 3 | 4 | 5;

interface BriefData {
  campaignName: string;
  targetAudience: string;
  message: string;
  platforms: string[];
  mediaType: "images" | "video" | "both";
  variantCount: number;
  tone: string;
}

interface AngleData {
  id: string;
  hook: string;
  description: string;
  emoji: string;
  recommendedPlatforms: string[];
}

interface PlatformText {
  platform: string;
  text: string;
  charLimit: number;
}

interface VariantContent {
  angleId: string;
  angleName: string;
  platformTexts: PlatformText[];
  visualDirection: {
    imageStyle: string;
    sceneDescription: string;
    productAngle: string;
  };
}

interface ProductionAsset {
  variantIndex: number;
  type: "image" | "video";
  status: "pending" | "generating" | "done" | "error";
  progress: number;
  sceneUrl?: string;
  compositeUrl?: string;
  finalUrl?: string;
  videoTemplateId?: string;
}

interface VariantReview {
  variantIndex: number;
  status: "pending" | "approved" | "rejected";
}

interface Campaign {
  id: string;
  name: string;
  objective: string;
}

const PLATFORMS = [
  { value: "meta", label: "Meta", icon: "📘" },
  { value: "vg", label: "VG", icon: "📰" },
  { value: "google", label: "Google", icon: "🔍" },
  { value: "snapchat", label: "Snapchat", icon: "👻" },
  { value: "tiktok", label: "TikTok", icon: "🎵" },
];

const TONES = [
  { value: "professional", label: "Profesjonell" },
  { value: "playful", label: "Leken" },
  { value: "urgent", label: "Haster" },
  { value: "emotional", label: "Emosjonell" },
  { value: "educational", label: "Informativ" },
];

const IMAGE_STYLES = [
  { value: "product", label: "Produktfoto" },
  { value: "lifestyle", label: "Livsstil" },
  { value: "minimalist", label: "Minimalist" },
  { value: "ugc", label: "UGC-look" },
];

const PRODUCT_ANGLES = [
  { value: "front", label: "Forfra" },
  { value: "angle", label: "Vinkel" },
  { value: "closeup", label: "Nærbilde" },
  { value: "context", label: "I kontekst" },
];

const CHAR_LIMITS: Record<string, number> = {
  meta: 125,
  vg: 90,
  google: 90,
  snapchat: 80,
  tiktok: 100,
};

const STEPS: { label: string; icon: React.ReactNode }[] = [
  { label: "Brief", icon: <FileText size={14} /> },
  { label: "Vinkler", icon: <Sparkles size={14} /> },
  { label: "Innhold", icon: <Type size={14} /> },
  { label: "Produksjon", icon: <Camera size={14} /> },
  { label: "Review", icon: <Eye size={14} /> },
];

const PREVIEW_PLATFORM_MAP: Record<string, PreviewPlatform> = {
  meta: "facebook",
  vg: "vg",
  tiktok: "tiktok",
  snapchat: "instagram",
  google: "facebook",
};

interface KreativtVerkstedTabProps {
  onBack: () => void;
  briefData?: Record<string, unknown> | null;
}

export default function KreativtVerkstedTab({ onBack, briefData }: KreativtVerkstedTabProps) {
  const [step, setStep] = useState<Step>(1);

  const [brief, setBrief] = useState<BriefData>(() => {
    const base: BriefData = {
      campaignName: "",
      targetAudience: "",
      message: "",
      platforms: ["meta"],
      mediaType: "images",
      variantCount: 2,
      tone: "professional",
    };
    if (briefData) {
      if (briefData.platform && typeof briefData.platform === "string") base.platforms = [briefData.platform];
      if (briefData.objective && typeof briefData.objective === "string") base.message = briefData.objective;
      if (briefData.targetAudience && typeof briefData.targetAudience === "string") base.targetAudience = briefData.targetAudience;
      if (briefData.tone && typeof briefData.tone === "string") base.tone = briefData.tone;
    }
    return base;
  });

  const [angles, setAngles] = useState<AngleData[]>([]);
  const [selectedAngleIds, setSelectedAngleIds] = useState<Set<string>>(new Set());
  const [anglesLoading, setAnglesLoading] = useState(false);
  const [anglesError, setAnglesError] = useState("");

  const [variantContents, setVariantContents] = useState<VariantContent[]>([]);
  const [contentLoading, setContentLoading] = useState(false);
  const [activeVariantTab, setActiveVariantTab] = useState(0);
  const [activePlatformTab, setActivePlatformTab] = useState(0);

  const [productionAssets, setProductionAssets] = useState<ProductionAsset[]>([]);
  const [productionRunning, setProductionRunning] = useState(false);

  const [variantReviews, setVariantReviews] = useState<VariantReview[]>([]);
  const [reviewPlatform, setReviewPlatform] = useState<string>("meta");
  const [saveCampaignOpen, setSaveCampaignOpen] = useState(false);
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const canGoNext = (s: Step): boolean => {
    switch (s) {
      case 1: return brief.campaignName.trim().length > 0 && brief.platforms.length > 0;
      case 2: return selectedAngleIds.size > 0 && selectedAngleIds.size <= brief.variantCount;
      case 3: return variantContents.length > 0;
      case 4: return productionAssets.some(a => a.status === "done");
      default: return true;
    }
  };

  const generateAngles = useCallback(async () => {
    setAnglesLoading(true);
    setAnglesError("");
    try {
      const res = await apiRequest<{ angles: Array<{ type: string; hook: string; recommendedPlatform: string; recommendedCTA: string }> }>("/api/admin/ads/generate-angles", {
        method: "POST",
        body: JSON.stringify({
          productContext: brief.message,
          targetAudience: brief.targetAudience,
          campaignGoal: brief.campaignName,
          seasonOrSituation: "",
        }),
        headers: { "Content-Type": "application/json" },
      });
      const mapped: AngleData[] = (res.angles || []).map((a, i) => ({
        id: `angle-${i}`,
        hook: a.hook,
        description: `${a.type} — ${a.recommendedCTA}`,
        emoji: getAngleEmoji(a.type),
        recommendedPlatforms: [a.recommendedPlatform],
      }));
      setAngles(mapped);
      setSelectedAngleIds(new Set());
    } catch (e) {
      setAnglesError(e instanceof Error ? e.message : "Kunne ikke generere vinkler");
    } finally {
      setAnglesLoading(false);
    }
  }, [brief]);

  const generateContent = useCallback(() => {
    setContentLoading(true);
    const selectedAngles = angles.filter(a => selectedAngleIds.has(a.id));
    const contents: VariantContent[] = selectedAngles.map((angle) => ({
      angleId: angle.id,
      angleName: angle.hook,
      platformTexts: brief.platforms.map(p => ({
        platform: p,
        text: `${angle.hook}\n\nPerfekt for ${brief.targetAudience}. ${brief.message}`,
        charLimit: CHAR_LIMITS[p] || 125,
      })),
      visualDirection: {
        imageStyle: "product",
        sceneDescription: "",
        productAngle: "front",
      },
    }));
    setVariantContents(contents);
    setActiveVariantTab(0);
    setActivePlatformTab(0);
    setContentLoading(false);
  }, [angles, selectedAngleIds, brief]);

  const startProduction = useCallback(() => {
    setProductionRunning(true);
    const assets: ProductionAsset[] = variantContents.flatMap((_, vi) => {
      const items: ProductionAsset[] = [];
      if (brief.mediaType === "images" || brief.mediaType === "both") {
        items.push({ variantIndex: vi, type: "image", status: "generating", progress: 0 });
      }
      if (brief.mediaType === "video" || brief.mediaType === "both") {
        items.push({ variantIndex: vi, type: "video", status: "generating", progress: 0, videoTemplateId: "template-1" });
      }
      return items;
    });
    setProductionAssets(assets);

    assets.forEach((_, idx) => {
      const stages = [25, 50, 75, 100];
      stages.forEach((prog, si) => {
        setTimeout(() => {
          setProductionAssets(prev => prev.map((a, ai) =>
            ai === idx
              ? { ...a, progress: prog, status: prog === 100 ? "done" : "generating",
                  sceneUrl: prog >= 25 ? `/api/placeholder/scene-${ai}.jpg` : undefined,
                  compositeUrl: prog >= 50 ? `/api/placeholder/composite-${ai}.jpg` : undefined,
                  finalUrl: prog >= 75 ? `/api/placeholder/final-${ai}.jpg` : undefined,
                }
              : a
          ));
          if (prog === 100 && idx === assets.length - 1) {
            setProductionRunning(false);
          }
        }, (si + 1) * 1200 + idx * 800);
      });
    });

    setVariantReviews(variantContents.map((_, vi) => ({ variantIndex: vi, status: "pending" })));
  }, [variantContents, brief.mediaType]);

  const handleSaveToCampaign = useCallback(async () => {
    if (!selectedCampaignId) return;
    setSaveStatus("saving");
    try {
      for (const vc of variantContents) {
        await apiRequest("/api/admin/ads/creatives", {
          method: "POST",
          body: JSON.stringify({
            campaignId: selectedCampaignId,
            name: `Kreativt Verksted — ${vc.angleName.substring(0, 40)}`,
            primaryText: vc.platformTexts[0]?.text || "",
            headline: vc.angleName,
            description: brief.message,
            callToAction: "SHOP_NOW",
            aiGenerated: true,
            generationContext: { brief, angle: vc.angleId },
          }),
          headers: { "Content-Type": "application/json" },
        });
      }
      setSaveStatus("saved");
      setTimeout(() => { setSaveStatus("idle"); setSaveCampaignOpen(false); }, 2000);
    } catch {
      setSaveStatus("error");
      setTimeout(() => setSaveStatus("idle"), 3000);
    }
  }, [selectedCampaignId, variantContents, brief]);

  const handleExportZip = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/studio/export-zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variants: variantContents, assets: productionAssets }),
        credentials: "include",
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `kreativt-verksted-${Date.now()}.zip`;
        link.click();
        URL.revokeObjectURL(url);
      }
    } catch {
    }
  }, [variantContents, productionAssets]);

  const goToStep = (target: Step) => {
    if (target === 2 && angles.length === 0 && canGoNext(1)) {
      generateAngles();
    }
    if (target === 3 && variantContents.length === 0 && canGoNext(2)) {
      generateContent();
    }
    setStep(target);
  };

  return (
    <div data-testid="panel-kreativt-verksted">
      <FullScreenHeader
        title="Kreativt Verksted"
        icon={<Palette size={16} />}
        onBack={onBack}
      />

      <div className="flex items-center gap-0 mb-6 border border-stone-200">
        {STEPS.map((s, i) => {
          const stepNum = (i + 1) as Step;
          const isActive = step === stepNum;
          const isDone = step > stepNum;
          return (
            <button
              key={stepNum}
              onClick={() => {
                if (isDone || isActive) goToStep(stepNum);
                else if (stepNum === step + 1 && canGoNext(step)) goToStep(stepNum);
              }}
              className={`flex-1 flex items-center justify-center gap-2 py-3 text-xs font-medium border-r border-stone-200 last:border-r-0 transition-colors ${
                isActive ? "bg-[#D4AF37] text-[#1C1C1C]" : isDone ? "bg-stone-50 text-stone-600" : "bg-white text-stone-400"
              }`}
              data-testid={`step-${stepNum}`}
            >
              {isDone ? <Check size={12} className="text-emerald-600" /> : s.icon}
              <span className="hidden sm:inline">{s.label}</span>
              <span className="sm:hidden">{stepNum}</span>
            </button>
          );
        })}
      </div>

      {step === 1 && (
        <Step1Brief
          brief={brief}
          setBrief={setBrief}
          onNext={() => goToStep(2)}
          canNext={canGoNext(1)}
        />
      )}

      {step === 2 && (
        <Step2Vinkler
          angles={angles}
          selectedIds={selectedAngleIds}
          onToggle={(id) => {
            setSelectedAngleIds(prev => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else if (next.size < brief.variantCount) next.add(id);
              return next;
            });
          }}
          maxSelections={brief.variantCount}
          loading={anglesLoading}
          error={anglesError}
          onRegenerate={generateAngles}
          onNext={() => goToStep(3)}
          onBack={() => setStep(1)}
          canNext={canGoNext(2)}
        />
      )}

      {step === 3 && (
        <Step3Innhold
          variantContents={variantContents}
          setVariantContents={setVariantContents}
          activeVariantTab={activeVariantTab}
          setActiveVariantTab={setActiveVariantTab}
          activePlatformTab={activePlatformTab}
          setActivePlatformTab={setActivePlatformTab}
          loading={contentLoading}
          onNext={() => goToStep(4)}
          onBack={() => setStep(2)}
        />
      )}

      {step === 4 && (
        <Step4Produksjon
          assets={productionAssets}
          variantContents={variantContents}
          running={productionRunning}
          onStart={startProduction}
          mediaType={brief.mediaType}
          onNext={() => setStep(5)}
          onBack={() => setStep(3)}
        />
      )}

      {step === 5 && (
        <Step5Review
          variantContents={variantContents}
          productionAssets={productionAssets}
          variantReviews={variantReviews}
          setVariantReviews={setVariantReviews}
          reviewPlatform={reviewPlatform}
          setReviewPlatform={setReviewPlatform}
          platforms={brief.platforms}
          campaigns={campaigns}
          selectedCampaignId={selectedCampaignId}
          setSelectedCampaignId={setSelectedCampaignId}
          saveCampaignOpen={saveCampaignOpen}
          setSaveCampaignOpen={setSaveCampaignOpen}
          onSave={handleSaveToCampaign}
          saveStatus={saveStatus}
          onExportZip={handleExportZip}
          onBack={() => setStep(4)}
        />
      )}
    </div>
  );
}

function getAngleEmoji(type: string): string {
  const map: Record<string, string> = {
    "Vitenskaplig": "🔬",
    "Sosial bevis": "👥",
    "Problem-løsning": "💡",
    "Tidspress": "⏰",
    "UGC": "📱",
    "Emosjonell": "❤️",
    "Nyhet": "📢",
  };
  return map[type] || "✨";
}

function Step1Brief({
  brief, setBrief, onNext, canNext,
}: {
  brief: BriefData;
  setBrief: React.Dispatch<React.SetStateAction<BriefData>>;
  onNext: () => void;
  canNext: boolean;
}) {
  return (
    <div data-testid="step-brief">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Kampanjenavn</label>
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
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Målgruppe</label>
          <input
            type="text"
            value={brief.targetAudience}
            onChange={(e) => setBrief(p => ({ ...p, targetAudience: e.target.value }))}
            placeholder="f.eks. Kvinner 25–55 som ønsker naturlig glød"
            className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-target-audience"
          />
        </div>
      </div>

      <div className="mb-5">
        <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Budskap</label>
        <textarea
          value={brief.message}
          onChange={(e) => setBrief(p => ({ ...p, message: e.target.value }))}
          rows={3}
          placeholder="Hva er hovedbudskapet i kampanjen?"
          className="w-full text-sm border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
          data-testid="input-message"
        />
      </div>

      <div className="mb-5">
        <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">Plattformer</label>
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
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">Medietype</label>
          <div className="flex gap-1">
            {[
              { value: "images" as const, label: "Bilder", icon: <ImageIcon size={12} /> },
              { value: "video" as const, label: "Video", icon: <Film size={12} /> },
              { value: "both" as const, label: "Begge", icon: <Camera size={12} /> },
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
            Antall varianter: <span className="text-stone-900 font-bold">{brief.variantCount}</span>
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
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">Tone</label>
          <div className="flex flex-wrap gap-1">
            {TONES.map(t => (
              <button
                key={t.value}
                onClick={() => setBrief(p => ({ ...p, tone: t.value }))}
                className={`px-2.5 py-1.5 text-[11px] font-medium border transition-colors ${
                  brief.tone === t.value
                    ? "bg-stone-800 text-white border-stone-800"
                    : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"
                }`}
                data-testid={`tone-${t.value}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          onClick={onNext}
          disabled={!canNext}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-next-step2"
        >
          Neste: Vinkler <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

function Step2Vinkler({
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
  return (
    <div data-testid="step-vinkler">
      {loading && (
        <div className="flex items-center gap-3 p-6 bg-stone-50 border border-stone-200 mb-4">
          <Loader2 size={18} className="animate-spin text-[#D4AF37]" />
          <div>
            <p className="text-sm font-medium text-stone-700">Genererer vinkler med AI…</p>
            <p className="text-xs text-stone-500">Dette kan ta noen sekunder</p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-600 mb-4">{error}</div>
      )}

      {angles.length > 0 && !loading && (
        <>
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs text-stone-500">
              Velg {maxSelections} vinkel{maxSelections > 1 ? "er" : ""} (én per variant). {selectedIds.size}/{maxSelections} valgt.
            </p>
            <button
              onClick={onRegenerate}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 hover:border-stone-300 transition-colors"
              data-testid="button-regenerate-angles"
            >
              <RefreshCw size={12} /> Regenerér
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
                      ? "border-[#D4AF37] bg-amber-50 ring-1 ring-[#D4AF37]/30"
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
          <p className="text-sm text-stone-600 mb-1">Genererer vinkler…</p>
          <p className="text-xs text-stone-400">AI analyserer briefen din og foreslår vinkler</p>
        </div>
      )}

      <div className="flex items-center justify-between mt-4">
        <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors" data-testid="button-back-step1">
          <ChevronLeft size={14} /> Tilbake
        </button>
        <button
          onClick={onNext}
          disabled={!canNext}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-next-step3"
        >
          Neste: Innhold <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

function Step3Innhold({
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
  if (loading) {
    return (
      <div className="flex items-center gap-3 p-6 bg-stone-50 border border-stone-200" data-testid="step-innhold">
        <Loader2 size={18} className="animate-spin text-[#D4AF37]" />
        <p className="text-sm text-stone-600">Genererer innhold for alle varianter…</p>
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
        {variantContents.map((vc, i) => (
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
            Variant {String.fromCharCode(65 + i)}
          </button>
        ))}
      </div>

      <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 mb-4">
        <Sparkles size={14} className="text-amber-600 mt-0.5 shrink-0" />
        <p className="text-xs text-amber-700">{currentVariant.angleName}</p>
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
            <label className="text-[11px] font-medium text-stone-600 uppercase tracking-wide">Annonsetekst</label>
            <span className={`text-[10px] font-mono px-2 py-0.5 ${
              charStatus === "ok"
                ? "bg-emerald-50 text-emerald-600 border border-emerald-200"
                : "bg-red-50 text-red-600 border border-red-200"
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
                : "border-red-300 focus:ring-red-300 bg-red-50/30"
            }`}
            data-testid="textarea-platform-text"
          />
        </div>
      )}

      <div className="border border-stone-200 p-4 mb-4">
        <h4 className="text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-3">Visuell retning</h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-[10px] text-stone-500 mb-1">Bildestil</label>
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
            <label className="block text-[10px] text-stone-500 mb-1">Scene-beskrivelse</label>
            <input
              type="text"
              value={currentVariant.visualDirection.sceneDescription}
              onChange={(e) => updateVisualDirection("sceneDescription", e.target.value)}
              placeholder="f.eks. Strand ved solnedgang"
              className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-stone-300"
              data-testid="input-scene-description"
            />
          </div>
          <div>
            <label className="block text-[10px] text-stone-500 mb-1">Produktvinkel</label>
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
        <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors" data-testid="button-back-step2">
          <ChevronLeft size={14} /> Tilbake
        </button>
        <button
          onClick={onNext}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 transition-colors"
          data-testid="button-next-step4"
        >
          Neste: Produksjon <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

function Step4Produksjon({
  assets, variantContents, running, onStart, mediaType, onNext, onBack,
}: {
  assets: ProductionAsset[];
  variantContents: VariantContent[];
  running: boolean;
  onStart: () => void;
  mediaType: string;
  onNext: () => void;
  onBack: () => void;
}) {
  return (
    <div data-testid="step-produksjon">
      {assets.length === 0 && (
        <div className="text-center py-12 border border-stone-200 bg-white mb-4">
          <Camera size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm font-medium text-stone-700 mb-2">Klar til å produsere</p>
          <p className="text-xs text-stone-400 mb-4">
            AI genererer {mediaType === "video" ? "video" : mediaType === "both" ? "bilder og video" : "bilder"} for {variantContents.length} variant{variantContents.length > 1 ? "er" : ""}
          </p>
          <button
            onClick={onStart}
            className="flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] text-[#1C1C1C] text-sm font-medium hover:bg-[#C4A030] transition-colors mx-auto"
            data-testid="button-start-production"
          >
            <Wand2 size={14} /> Start produksjon
          </button>
        </div>
      )}

      {assets.length > 0 && (
        <div className="space-y-4 mb-4">
          {variantContents.map((vc, vi) => {
            const variantAssets = assets.filter(a => a.variantIndex === vi);
            return (
              <div key={vi} className="border border-stone-200 bg-white" data-testid={`production-variant-${vi}`}>
                <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-stone-700">Variant {String.fromCharCode(65 + vi)}</span>
                    <span className="text-[10px] text-stone-400 ml-2">{vc.angleName.substring(0, 50)}</span>
                  </div>
                  {variantAssets.every(a => a.status === "done") && (
                    <span className="text-[10px] text-emerald-600 flex items-center gap-1"><Check size={10} /> Ferdig</span>
                  )}
                </div>
                <div className="p-4">
                  {variantAssets.map((asset, ai) => (
                    <div key={ai} className="mb-3 last:mb-0">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] font-medium text-stone-600 uppercase tracking-wide">
                          {asset.type === "image" ? "Bilde" : "Video"}
                        </span>
                        <span className="text-[10px] text-stone-400">
                          {asset.status === "generating" ? `${asset.progress}%` : asset.status === "done" ? "Ferdig" : asset.status}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-stone-100 mb-3">
                        <div
                          className={`h-full transition-all duration-500 ${
                            asset.status === "done" ? "bg-emerald-500" : asset.status === "error" ? "bg-red-500" : "bg-[#D4AF37]"
                          }`}
                          style={{ width: `${asset.progress}%` }}
                        />
                      </div>

                      {asset.type === "image" && (
                        <div className="flex items-center gap-2">
                          {[
                            { label: "Scene", url: asset.sceneUrl },
                            { label: "Kompositt", url: asset.compositeUrl },
                            { label: "Ferdig", url: asset.finalUrl },
                          ].map((stage, si) => (
                            <div key={si} className="flex-1">
                              <p className="text-[9px] text-stone-400 mb-1 text-center">{stage.label}</p>
                              <div className={`w-full h-16 border flex items-center justify-center ${
                                stage.url ? "border-stone-200 bg-stone-50" : "border-dashed border-stone-200 bg-stone-50/50"
                              }`}>
                                {stage.url ? (
                                  <ImageIcon size={14} className="text-stone-400" />
                                ) : (
                                  <div className="w-3 h-3 border-2 border-stone-300 border-t-transparent animate-spin" style={{ borderRadius: "50%" }} />
                                )}
                              </div>
                            </div>
                          ))}
                          {asset.status === "done" && (
                            <div className="flex flex-col gap-1 shrink-0">
                              <button
                                className="flex items-center gap-1 px-2 py-1 text-[10px] text-stone-500 hover:text-stone-700 border border-stone-200 hover:border-stone-300 transition-colors"
                                data-testid={`button-edit-${vi}-${ai}`}
                              >
                                <Pencil size={9} /> Rediger
                              </button>
                              <button
                                className="flex items-center gap-1 px-2 py-1 text-[10px] text-stone-500 hover:text-stone-700 border border-stone-200 hover:border-stone-300 transition-colors"
                                data-testid={`button-regenerate-${vi}-${ai}`}
                              >
                                <RefreshCw size={9} /> Regenerér
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {asset.type === "video" && (
                        <div className="flex items-center gap-3">
                          <div className="w-24 h-16 border border-stone-200 bg-stone-50 flex items-center justify-center">
                            {asset.status === "done" ? (
                              <Play size={16} className="text-stone-400" />
                            ) : (
                              <Film size={14} className="text-stone-300" />
                            )}
                          </div>
                          <div>
                            <p className="text-[10px] text-stone-500">Mal: {asset.videoTemplateId}</p>
                            <p className="text-[10px] text-stone-400">{asset.status === "done" ? "Klar for forhåndsvisning" : "Genererer…"}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {running && (
        <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 text-xs text-amber-700 mb-4">
          <Loader2 size={14} className="animate-spin" />
          Produksjon pågår — vennligst vent…
        </div>
      )}

      <div className="flex items-center justify-between mt-4">
        <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors" data-testid="button-back-step3">
          <ChevronLeft size={14} /> Tilbake
        </button>
        <button
          onClick={onNext}
          disabled={running || !assets.some(a => a.status === "done")}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-next-step5"
        >
          Neste: Review <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

function Step5Review({
  variantContents, productionAssets, variantReviews, setVariantReviews,
  reviewPlatform, setReviewPlatform, platforms, campaigns,
  selectedCampaignId, setSelectedCampaignId, saveCampaignOpen, setSaveCampaignOpen,
  onSave, saveStatus, onExportZip, onBack,
}: {
  variantContents: VariantContent[];
  productionAssets: ProductionAsset[];
  variantReviews: VariantReview[];
  setVariantReviews: React.Dispatch<React.SetStateAction<VariantReview[]>>;
  reviewPlatform: string;
  setReviewPlatform: (p: string) => void;
  platforms: string[];
  campaigns: Campaign[];
  selectedCampaignId: string;
  setSelectedCampaignId: (id: string) => void;
  saveCampaignOpen: boolean;
  setSaveCampaignOpen: (v: boolean) => void;
  onSave: () => void;
  saveStatus: "idle" | "saving" | "saved" | "error";
  onExportZip: () => void;
  onBack: () => void;
}) {
  const previewPlatform = PREVIEW_PLATFORM_MAP[reviewPlatform] || "facebook";

  const mockupPlatformLabels: Record<string, string> = {
    meta: "Facebook Feed",
    vg: "VG.no",
    tiktok: "TikTok Feed",
    snapchat: "Instagram Stories",
    google: "Google Display",
  };

  return (
    <div data-testid="step-review">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <label className="text-[11px] font-medium text-stone-600 uppercase tracking-wide">Plattform-mockup:</label>
          <div className="flex gap-1">
            {platforms.map(p => {
              const label = mockupPlatformLabels[p] || p;
              return (
                <button
                  key={p}
                  onClick={() => setReviewPlatform(p)}
                  className={`px-3 py-1.5 text-[11px] font-medium border transition-colors ${
                    reviewPlatform === p
                      ? "bg-[#D4AF37] text-[#1C1C1C] border-[#D4AF37]"
                      : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"
                  }`}
                  data-testid={`review-platform-${p}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onExportZip}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 hover:border-stone-300 transition-colors"
            data-testid="button-export-zip"
          >
            <Download size={12} /> Last ned alle (ZIP)
          </button>
          <button
            onClick={() => setSaveCampaignOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
            data-testid="button-save-to-campaign"
          >
            <Package size={12} /> Lagre til kampanje
          </button>
        </div>
      </div>

      <div className={`grid gap-4 mb-6 ${
        variantContents.length === 1 ? "grid-cols-1" :
        variantContents.length === 2 ? "grid-cols-1 md:grid-cols-2" :
        variantContents.length === 3 ? "grid-cols-1 md:grid-cols-3" :
        "grid-cols-1 md:grid-cols-2 lg:grid-cols-4"
      }`}>
        {variantContents.map((vc, vi) => {
          const review = variantReviews.find(r => r.variantIndex === vi);
          const platformText = vc.platformTexts.find(pt => pt.platform === reviewPlatform) || vc.platformTexts[0];

          const previewData: AdPreviewData = {
            headline: vc.angleName,
            primaryText: platformText?.text || "",
            description: "",
            imageUrl: productionAssets.find(a => a.variantIndex === vi && a.type === "image")?.finalUrl || "",
          };

          return (
            <div
              key={vi}
              className={`border bg-white ${
                review?.status === "approved" ? "border-emerald-300 ring-1 ring-emerald-100" :
                review?.status === "rejected" ? "border-red-300 ring-1 ring-red-100 opacity-60" :
                "border-stone-200"
              }`}
              data-testid={`review-variant-${vi}`}
            >
              <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between">
                <span className="text-xs font-semibold text-stone-700">Variant {String.fromCharCode(65 + vi)}</span>
                {review?.status === "approved" && (
                  <span className="text-[10px] text-emerald-600 flex items-center gap-1"><ThumbsUp size={10} /> Godkjent</span>
                )}
                {review?.status === "rejected" && (
                  <span className="text-[10px] text-red-500 flex items-center gap-1"><ThumbsDown size={10} /> Avvist</span>
                )}
              </div>

              <div className="p-3">
                <div className="mb-3 flex justify-center">
                  <div className="w-full max-w-[280px]">
                    <AdPreviewMockup platform={previewPlatform} data={previewData} />
                  </div>
                </div>

                <div className="flex items-center gap-1 justify-center">
                  <button
                    onClick={() => setVariantReviews(prev =>
                      prev.map(r => r.variantIndex === vi ? { ...r, status: "approved" } : r)
                    )}
                    className={`flex items-center gap-1 px-3 py-1.5 text-[10px] font-medium border transition-colors ${
                      review?.status === "approved"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                        : "bg-white text-stone-500 border-stone-200 hover:border-emerald-300 hover:text-emerald-600"
                    }`}
                    data-testid={`button-approve-${vi}`}
                  >
                    <ThumbsUp size={10} /> Godkjenn
                  </button>
                  <button
                    onClick={() => setVariantReviews(prev =>
                      prev.map(r => r.variantIndex === vi ? { ...r, status: "rejected" } : r)
                    )}
                    className={`flex items-center gap-1 px-3 py-1.5 text-[10px] font-medium border transition-colors ${
                      review?.status === "rejected"
                        ? "bg-red-50 text-red-600 border-red-300"
                        : "bg-white text-stone-500 border-stone-200 hover:border-red-300 hover:text-red-500"
                    }`}
                    data-testid={`button-reject-${vi}`}
                  >
                    <ThumbsDown size={10} /> Avvis
                  </button>
                  <button
                    className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-medium text-stone-500 border border-stone-200 hover:border-stone-300 transition-colors"
                    data-testid={`button-regenerate-review-${vi}`}
                  >
                    <RefreshCw size={10} /> Regenerér
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {saveCampaignOpen && (
        <div className="border border-stone-200 bg-white p-5 mb-4" data-testid="save-campaign-dialog">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-stone-800">Lagre til kampanje</h3>
            <button onClick={() => setSaveCampaignOpen(false)} className="text-stone-400 hover:text-stone-600 transition-colors" data-testid="button-close-save-dialog">
              <X size={14} />
            </button>
          </div>
          <div className="mb-3">
            <label className="block text-[11px] text-stone-500 mb-1">Velg kampanje</label>
            {campaigns.length === 0 ? (
              <p className="text-xs text-stone-400">Ingen kampanjer opprettet — lagring oppretter en ny</p>
            ) : (
              <select
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
                data-testid="select-campaign"
              >
                <option value="">Velg kampanje…</option>
                {campaigns.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            )}
          </div>
          <button
            onClick={onSave}
            disabled={!selectedCampaignId || saveStatus === "saving"}
            className="w-full flex items-center justify-center gap-2 py-2 bg-[#D4AF37] text-[#1C1C1C] text-sm font-medium hover:bg-[#C4A030] disabled:opacity-50 transition-colors"
            data-testid="button-confirm-save"
          >
            {saveStatus === "saving" ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            {saveStatus === "saving" ? "Lagrer…" : "Lagre til kampanje"}
          </button>
          {saveStatus === "saved" && (
            <p className="text-xs text-emerald-600 mt-2 text-center">Lagret!</p>
          )}
          {saveStatus === "error" && (
            <p className="text-xs text-red-500 mt-2 text-center">Lagring feilet. Prøv igjen.</p>
          )}
        </div>
      )}

      <div className="flex items-center justify-start mt-4">
        <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors" data-testid="button-back-step4">
          <ChevronLeft size={14} /> Tilbake
        </button>
      </div>
    </div>
  );
}
