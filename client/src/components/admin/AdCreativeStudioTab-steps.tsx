import { useState, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import type { Dispatch, SetStateAction } from "react";
import {
  Sparkles, ChevronRight, ChevronLeft, Check, Download,
  Image as ImageIcon, Eye, Loader2, Plus, Pencil, FileText,
  Film, Play,
} from "lucide-react";
import { PlatformCopyEditor } from "./PlatformCopyEditor";
import type { Platform, PlatformCopyData } from "./PlatformCopyEditor";
import { AdPreviewMockup } from "./AdPreviewMockup";
import type { PreviewPlatform, AdPreviewData } from "./AdPreviewMockup";
import type {
  AngleFormState, AdAngle, GeneratedVariant, GeneratedImage, Campaign,
  MediaMode, VideoSettings, VideoTemplate, VideoFormat, VideoDuration, GeneratedVideo,
} from "./AdCreativeStudioTab-types";

const ImageEditorModal = lazy(() => import("./ImageEditorModal"));

export const ANGLE_TYPE_COLORS: Record<string, string> = {
  "Vitenskaplig": "bg-stone-50 text-stone-700 border-stone-200",
  "Sosial bevis": "bg-stone-50 text-stone-700 border-stone-200",
  t("adCreativeStudioTabSteps:problemLoesning"): "bg-stone-50 text-stone-600 border-stone-200",
  "Tidspress": "bg-stone-50 text-stone-600 border-stone-200",
  "UGC": "bg-stone-50 text-stone-700 border-stone-200",
  "Emosjonell": "bg-rose-50 text-rose-700 border-rose-200",
  "Nyhet": "bg-sky-50 text-sky-700 border-sky-200",
};

export const PLATFORMS: { value: Platform; label: string }[] = [
  { value: "vg_native", label: "VG Native" },
  { value: "facebook", label: "Facebook" },
  { value: "google_display", label: "Google Display" },
  { value: "tiktok", label: "TikTok" },
  { value: "instagram", label: "Instagram" },
];

const IMAGE_STYLES: { value: string; label: string; desc: string }[] = [
  { value: "product", label: "Produktfoto", desc: "Flaske + gradient bakgrunn" },
  { value: "lifestyle", label: "Livsstil", desc: t("adCreativeStudioTabSteps:personNaturNaturligGloed") },
  { value: "minimalist", label: "Minimalist", desc: "Tekst + farge, flat design" },
  { value: "ugc", label: "UGC-look", desc: t("adCreativeStudioTabSteps:raaSelfieStilAutentisk") },
];

const IMAGE_FORMATS: { value: string; label: string; desc: string }[] = [
  { value: "horizontal", label: "Horisontal 1200×627", desc: "VG / Facebook" },
  { value: "square", label: "Kvadrat 1:1", desc: "Feed" },
  { value: "vertical", label: "Vertikal 9:16", desc: "Stories / TikTok" },
];

const VIDEO_TEMPLATES: { value: VideoTemplate; label: string; desc: string }[] = [
  { value: "ken-burns", label: "Ken Burns (Zoom)", desc: t("adCreativeStudioTabSteps:sakteZoomInnUtPaa") },
  { value: "story-ad", label: "Story Ad", desc: "Sekvensiell tekst-overlay" },
  { value: "product-hero", label: "Product Hero", desc: "Produktbilde med tekst-animasjon" },
];

const VIDEO_FORMATS: { value: VideoFormat; label: string; desc: string }[] = [
  { value: "9:16", label: "9:16 Vertikal", desc: "Stories / TikTok / Reels" },
  { value: "1:1", label: "1:1 Kvadrat", desc: "Feed" },
  { value: "16:9", label: "16:9 Horisontal", desc: "YouTube / Web" },
];

const VIDEO_DURATIONS: { value: VideoDuration; label: string }[] = [
  { value: 6, label: "6 sek" },
  { value: 10, label: "10 sek" },
  { value: 15, label: "15 sek" },
];

const PREVIEW_PLATFORMS: { value: PreviewPlatform; label: string }[] = [
  { value: "vg", label: "VG.no" },
  { value: "facebook", label: "Facebook Feed" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
];

export function Step1Vinklinger({
  form, setForm, angles, selectedAngle, onSelectAngle,
  loading, error, onGenerate, onNext,
}: {
  form: AngleFormState;
  setForm: Dispatch<SetStateAction<AngleFormState>>;
  angles: AdAngle[];
  selectedAngle: AdAngle | null;
  onSelectAngle: (a: AdAngle) => void;
  loading: boolean;
  error: string;
  onGenerate: () => void;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div data-testid="step-vinklinger">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.steps.vinklingerExtra.productContext", "Produktkontekst")}</label>
          <textarea
            value={form.productContext}
            onChange={(e) => setForm((p) => ({ ...p, productContext: e.target.value }))}
            rows={3}
            className="w-full text-sm border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-product-context"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.steps.vinklingerExtra.targetAudience", t("adCreativeStudioTabSteps:maalgruppe"))}</label>
          <textarea
            value={form.targetAudience}
            onChange={(e) => setForm((p) => ({ ...p, targetAudience: e.target.value }))}
            rows={3}
            className="w-full text-sm border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-target-audience"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.steps.vinklingerExtra.season", "Sesong / situasjon")}</label>
          <input
            type="text"
            value={form.seasonOrSituation}
            onChange={(e) => setForm((p) => ({ ...p, seasonOrSituation: e.target.value }))}
            placeholder={t("adCreative.steps.vinklingerExtra.seasonPlaceholder", "f.eks. Sommer, Black Friday, Vinter")}
            className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-season"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.steps.vinklingerExtra.campaignGoal", t("adCreativeStudioTabSteps:kampanjemaal"))}</label>
          <input
            type="text"
            value={form.campaignGoal}
            onChange={(e) => setForm((p) => ({ ...p, campaignGoal: e.target.value }))}
            className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-campaign-goal"
          />
        </div>
      </div>

      <button
        onClick={onGenerate}
        disabled={loading}
        className="flex items-center gap-2 px-4 py-2 bg-[#D4AF37] text-[#1C1C1C] text-sm font-medium hover:bg-[#C4A030] disabled:opacity-50 transition-colors mb-6"
        data-testid="button-generate-angles"
      >
        {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
        {loading ? t("adCreative.steps.vinklinger.generating", "Genererer vinklinger…") : t("adCreative.steps.vinklinger.generate", "Generer vinklinger")}
      </button>

      {error && <p className="text-xs text-stone-500 mb-4">{error}</p>}

      {angles.length > 0 && (
        <div>
          <p className="text-xs text-stone-500 mb-3">{t("adCreative.steps.vinklingerExtra.clickToSelect", t("adCreativeStudioTabSteps:klikkPaaEnVinklingFor"))}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
            {angles.map((angle, idx) => {
              const isSelected = selectedAngle?.type === angle.type && selectedAngle?.hook === angle.hook;
              const colorClass = ANGLE_TYPE_COLORS[angle.type] || "bg-stone-50 text-stone-700 border-stone-200";
              return (
                <button
                  key={idx}
                  onClick={() => onSelectAngle(angle)}
                  className={`text-left p-4 border transition-all ${
                    isSelected
                      ? "border-[#D4AF37] bg-stone-50 ring-1 ring-[#D4AF37]/30"
                      : "border-stone-200 bg-white hover:border-stone-300"
                  }`}
                  data-testid={`angle-card-${idx}`}
                >
                  <div className="flex items-start justify-between mb-2">
                    <span className={`text-[10px] font-medium px-2 py-0.5 border ${colorClass}`}>
                      {angle.type}
                    </span>
                    {isSelected && <Check size={14} className="text-[#D4AF37] shrink-0" />}
                  </div>
                  <p className="text-xs text-stone-700 leading-relaxed mb-3">{angle.hook}</p>
                  <div className="space-y-1">
                    <p className="text-[10px] text-stone-500">
                      <span className="font-medium">{t("adCreative.steps.vinklingerExtra.platformLabel", "Plattform:")}</span> {angle.recommendedPlatform}
                    </p>
                    <p className="text-[10px] text-stone-500">
                      <span className="font-medium">{t("adCreative.steps.vinklingerExtra.ctaLabel", "CTA:")}</span> {angle.recommendedCTA}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {selectedAngle && (
        <div className="flex justify-end">
          <button
            onClick={onNext}
            className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 transition-colors"
            data-testid="button-next-step2"
          >
            {t("adCreative.steps.vinklingerExtra.nextButton", "Neste: Kopi")} <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

export function Step2Kopi({
  selectedAngle, platform, onPlatformChange, objective, onObjectiveChange,
  variants, selectedVariant, onSelectVariant, loading, error, onGenerate, onNext, onBack,
}: {
  selectedAngle: AdAngle | null; platform: Platform; onPlatformChange: (p: Platform) => void;
  objective: string; onObjectiveChange: (v: string) => void;
  variants: GeneratedVariant[]; selectedVariant: PlatformCopyData | null;
  onSelectVariant: (v: PlatformCopyData) => void; loading: boolean; error: string;
  onGenerate: () => void; onNext: () => void; onBack: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div data-testid="step-kopi">
      {selectedAngle && (
        <div className="flex items-start gap-2 p-3 bg-stone-50 border border-stone-200 mb-4">
          <Sparkles size={14} className="text-stone-500 mt-0.5 shrink-0" />
          <div>
            <p className="text-xs font-medium text-stone-700">{selectedAngle.type}</p>
            <p className="text-xs text-stone-600">{selectedAngle.hook}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.steps.kopiExtra.objective", t("adCreativeStudioTabSteps:kampanjemaal"))}</label>
          <input
            type="text"
            value={objective}
            onChange={(e) => onObjectiveChange(e.target.value)}
            className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-copy-objective"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.steps.kopiExtra.platform", "Plattform")}</label>
          <div className="flex flex-wrap gap-1.5">
            {PLATFORMS.map((p) => (
              <button
                key={p.value}
                onClick={() => onPlatformChange(p.value)}
                className={`px-3 py-1.5 text-xs font-medium border transition-colors ${
                  platform === p.value
                    ? "bg-[#D4AF37] text-[#1C1C1C] border-[#D4AF37]"
                    : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                }`}
                data-testid={`platform-btn-${p.value}`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <button
        onClick={onGenerate}
        disabled={loading || !selectedAngle}
        className="flex items-center gap-2 px-4 py-2 bg-[#D4AF37] text-[#1C1C1C] text-sm font-medium hover:bg-[#C4A030] disabled:opacity-50 transition-colors mb-6"
        data-testid="button-generate-copy"
      >
        {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
        {loading ? t("adCreative.steps.kopi.generating", "Genererer kopi…") : t("adCreative.steps.kopi.generate", "Generer 3 kopivarianter")}
      </button>

      {error && <p className="text-xs text-stone-500 mb-4">{error}</p>}

      {variants.length > 0 && (
        <div className="space-y-3 mb-4">
          {variants.map((v, i) => {
            const isSelected = selectedVariant?.headline === v.headline && selectedVariant?.primaryText === v.primaryText;
            return (
              <div
                key={i}
                className={`border p-4 cursor-pointer transition-all ${
                  isSelected ? "border-[#D4AF37] bg-stone-50" : "border-stone-200 bg-white hover:border-stone-300"
                }`}
                onClick={() => onSelectVariant(v)}
                data-testid={`copy-variant-${i}`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-stone-600">{t("adCreative.steps.kopiExtra.variantLabel", "Variant")} {String.fromCharCode(65 + i)}</span>
                  {isSelected && <Check size={14} className="text-[#D4AF37]" />}
                </div>
                <PlatformCopyEditor
                  platform={platform}
                  data={v}
                  onChange={(updated) => isSelected && onSelectVariant(updated)}
                />
              </div>
            );
          })}
        </div>
      )}

      {selectedVariant && variants.length > 0 && (
        <div className="border-t border-stone-100 pt-4 mb-4">
          <p className="text-xs font-medium text-stone-600 mb-2">{t("adCreative.steps.kopiExtra.editSelected", "Rediger valgt variant:")}</p>
          <PlatformCopyEditor
            platform={platform}
            data={selectedVariant}
            onChange={onSelectVariant}
          />
        </div>
      )}

      <div className="flex items-center justify-between mt-4">
        <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors" data-testid="button-back-step1">
          <ChevronLeft size={14} /> {t("adCreative.steps.kopiExtra.back", "Tilbake")}
        </button>
        <button
          onClick={onNext}
          disabled={!selectedVariant}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-next-step3"
        >
          {t("adCreative.steps.kopiExtra.nextButton", "Neste: Grafikk")} <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

export function Step3Grafikk({
  selectedAngle, imageStyle, onStyleChange, imageFormat, onFormatChange,
  images, selectedImage, onSelectImage, loading, error, onGenerate, onNext, onBack,
  mediaMode, onMediaModeChange,
  videoSettings, onVideoSettingsChange,
  generatedVideo, videoLoading, videoError, videoProgress,
  onGenerateVideo, selectedVariant,
}: {
  selectedAngle: AdAngle | null; imageStyle: string; onStyleChange: (s: string) => void;
  imageFormat: string; onFormatChange: (f: string) => void;
  images: GeneratedImage[]; selectedImage: GeneratedImage | null;
  onSelectImage: (img: GeneratedImage) => void; loading: boolean; error: string;
  onGenerate: () => void; onNext: () => void; onBack: () => void;
  mediaMode: MediaMode; onMediaModeChange: (m: MediaMode) => void;
  videoSettings: VideoSettings; onVideoSettingsChange: (s: VideoSettings) => void;
  generatedVideo: GeneratedVideo | null; videoLoading: boolean; videoError: string; videoProgress: string;
  onGenerateVideo: () => void; selectedVariant: GeneratedVariant | null;
}) {
  const { t } = useTranslation();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingImage, setEditingImage] = useState<GeneratedImage | null>(null);

  const openEditor = (img: GeneratedImage) => {
    setEditingImage(img);
    setEditorOpen(true);
  };

  const handleEditorSave = (result: { imageUrl: string; imagePath: string }) => {
    if (editingImage) {
      const updated: GeneratedImage = {
        ...editingImage,
        imageUrl: result.imageUrl,
        imagePath: result.imagePath,
      };
      onSelectImage(updated);
    }
    setEditorOpen(false);
    setEditingImage(null);
  };

  return (
    <div data-testid="step-grafikk">
      {selectedAngle && (
        <div className="flex items-start gap-2 p-3 bg-stone-50 border border-stone-200 mb-4">
          <Sparkles size={14} className="text-stone-500 mt-0.5 shrink-0" />
          <p className="text-xs text-stone-600">{selectedAngle.type}: {selectedAngle.hook.substring(0, 100)}…</p>
        </div>
      )}

      <div className="flex items-center gap-0 mb-6 border border-stone-200">
        <button
          onClick={() => onMediaModeChange("image")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium border-r border-stone-200 transition-colors ${
            mediaMode === "image" ? "bg-[#D4AF37] text-[#1C1C1C]" : "bg-white text-stone-500 hover:bg-stone-50"
          }`}
          data-testid="toggle-media-image"
        >
          <ImageIcon size={14} /> {t("adCreative.steps.grafikkExtra.image", "Bilde")}
        </button>
        <button
          onClick={() => onMediaModeChange("video")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors ${
            mediaMode === "video" ? "bg-[#D4AF37] text-[#1C1C1C]" : "bg-white text-stone-500 hover:bg-stone-50"
          }`}
          data-testid="toggle-media-video"
        >
          <Film size={14} /> {t("adCreative.steps.grafikkExtra.video", "Video")}
        </button>
      </div>

      {mediaMode === "image" && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-4">
            <div>
              <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">{t("adCreative.steps.grafikkExtra.imageStyle", "Bildestil")}</label>
              <div className="space-y-2">
                {IMAGE_STYLES.map((s) => (
                  <button
                    key={s.value}
                    onClick={() => onStyleChange(s.value)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 border text-left transition-colors ${
                      imageStyle === s.value ? "border-[#D4AF37] bg-stone-50" : "border-stone-200 bg-white hover:border-stone-300"
                    }`}
                    data-testid={`style-btn-${s.value}`}
                  >
                    <div>
                      <p className="text-xs font-medium text-stone-800">{s.label}</p>
                      <p className="text-[10px] text-stone-500">{s.desc}</p>
                    </div>
                    {imageStyle === s.value && <Check size={14} className="text-[#D4AF37]" />}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">{t("adCreative.steps.grafikkExtra.format", "Format")}</label>
              <div className="space-y-2">
                {IMAGE_FORMATS.map((f) => (
                  <button
                    key={f.value}
                    onClick={() => onFormatChange(f.value)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 border text-left transition-colors ${
                      imageFormat === f.value ? "border-[#D4AF37] bg-stone-50" : "border-stone-200 bg-white hover:border-stone-300"
                    }`}
                    data-testid={`format-btn-${f.value}`}
                  >
                    <div>
                      <p className="text-xs font-medium text-stone-800">{f.label}</p>
                      <p className="text-[10px] text-stone-500">{f.desc}</p>
                    </div>
                    {imageFormat === f.value && <Check size={14} className="text-[#D4AF37]" />}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            onClick={onGenerate}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 bg-[#D4AF37] text-[#1C1C1C] text-sm font-medium hover:bg-[#C4A030] disabled:opacity-50 transition-colors mb-6"
            data-testid="button-generate-images"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />}
            {loading ? t("adCreative.steps.grafikkExtra.generating", "Genererer 3 bilder…") : t("adCreative.steps.grafikkExtra.generate", "Generer 3 bilder")}
          </button>

          {error && <p className="text-xs text-stone-500 mb-4">{error}</p>}

          {loading && (
            <div className="flex items-center gap-2 p-4 bg-stone-50 border border-stone-200 mb-4">
              <Loader2 size={16} className="animate-spin text-stone-400" />
              <p className="text-xs text-stone-500">{t("adCreative.steps.grafikkExtra.generatingHint", "Genererer bilder med AI — dette kan ta 30–60 sekunder…")}</p>
            </div>
          )}

          {images.length > 0 && (
            <div className="mb-4">
              <p className="text-xs text-stone-500 mb-3">{t("adCreative.steps.grafikkExtra.clickToSelect", t("adCreativeStudioTabSteps:klikkPaaEtBildeFor"))}</p>
              <div className="grid grid-cols-3 gap-3">
                {images.map((img, i) => (
                  <div
                    key={i}
                    className={`relative border-2 overflow-hidden transition-all ${
                      selectedImage?.imageUrl === img.imageUrl
                        ? "border-[#D4AF37]"
                        : "border-transparent hover:border-stone-300"
                    }`}
                  >
                    <button
                      onClick={() => onSelectImage(img)}
                      className="w-full"
                      data-testid={`image-option-${i}`}
                    >
                      <img
                        src={img.imageUrl}
                        alt={`${t("adCreative.steps.grafikkExtra.alternative", "Alternativ")} ${i + 1}`}
                        className="w-full h-28 object-cover"
                      />
                    </button>
                    {selectedImage?.imageUrl === img.imageUrl && (
                      <div className="absolute top-1 right-1 w-5 h-5 bg-[#D4AF37] rounded-full flex items-center justify-center">
                        <Check size={10} className="text-white" />
                      </div>
                    )}
                    <div className="absolute bottom-1 right-1 flex gap-1">
                      <button
                        onClick={(e) => { e.stopPropagation(); openEditor(img); }}
                        className="p-1 bg-[#D4AF37]/90 text-[#1C1C1C] hover:bg-[#D4AF37] transition-colors"
                        title={t("adCreative.steps.grafikkExtra.editImage", "Rediger bilde")}
                        data-testid={`button-edit-image-${i}`}
                      >
                        <Pencil size={10} />
                      </button>
                      <a
                        href={img.imageUrl}
                        download={img.filename}
                        onClick={(e) => e.stopPropagation()}
                        className="p-1 bg-black/50 text-white hover:bg-black/70 transition-colors"
                        data-testid={`button-download-image-${i}`}
                      >
                        <Download size={10} />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedImage && (
            <div className="flex items-center gap-2 mb-4 p-3 bg-stone-50 border border-stone-200">
              <img src={selectedImage.imageUrl} alt={t("adCreative.steps.grafikkExtra.altSelected", "Valgt")} className="w-16 h-10 object-cover border border-stone-200" />
              <div className="flex-1">
                <p className="text-xs font-medium text-stone-700">{t("adCreative.steps.grafikkExtra.selectedImage", "Valgt bilde")}</p>
                <p className="text-[10px] text-stone-500">{selectedImage.filename}</p>
              </div>
              <button
                onClick={() => openEditor(selectedImage)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] text-[#1C1C1C] text-xs font-medium hover:bg-[#C4A030] transition-colors"
                data-testid="button-open-editor"
              >
                <Pencil size={12} /> {t("adCreative.steps.grafikkExtra.editImage", "Rediger bilde")}
              </button>
            </div>
          )}
        </>
      )}

      {mediaMode === "video" && (
        <>
          {!selectedImage && images.length === 0 && (
            <div className="p-4 bg-stone-50 border border-stone-200 mb-4">
              <p className="text-xs text-stone-600">{t("adCreative.steps.grafikkExtra.videoNeedsImage", t("adCreativeStudioTabSteps:genererEllerVelgEtBilde"))}</p>
            </div>
          )}

          {(selectedImage || images.length > 0) && (
            <>
              <div className="flex items-center gap-3 p-3 bg-stone-50 border border-stone-200 mb-4">
                <img
                  src={selectedImage?.imageUrl || images[0]?.imageUrl}
                  alt={t("adCreative.steps.grafikkExtra.baseImage", "Basebilde")}
                  className="w-16 h-10 object-cover border border-stone-200"
                />
                <div className="flex-1">
                  <p className="text-xs font-medium text-stone-700">{t("adCreative.steps.grafikkExtra.baseImageForVideo", "Basebilde for video")}</p>
                  <p className="text-[10px] text-stone-500">{t("adCreative.steps.grafikkExtra.baseImageHint", "Bildet brukes som bakgrunn i videoen")}</p>
                </div>
              </div>

              {selectedVariant && (
                <div className="p-3 bg-stone-50 border border-stone-200 mb-4">
                  <p className="text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.steps.grafikkExtra.textOverlay", "Tekst-overlay fra kopi")}</p>
                  <p className="text-xs text-stone-700"><span className="font-medium">{t("adCreative.steps.grafikkExtra.hookLabel", "Hook:")}</span> {selectedAngle?.hook?.substring(0, 80) || "—"}</p>
                  <p className="text-xs text-stone-700"><span className="font-medium">{t("adCreative.steps.grafikkExtra.headlineLabel", "Overskrift:")}</span> {selectedVariant.headline || "—"}</p>
                  <p className="text-xs text-stone-700"><span className="font-medium">{t("adCreative.steps.grafikkExtra.ctaLabel", "CTA:")}</span> {selectedVariant.callToAction || "—"}</p>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">{t("adCreative.steps.grafikkExtra.template", "Template")}</label>
                  <div className="space-y-2">
                    {VIDEO_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.value}
                        onClick={() => onVideoSettingsChange({ ...videoSettings, template: tpl.value })}
                        className={`w-full flex items-center justify-between px-3 py-2.5 border text-left transition-colors ${
                          videoSettings.template === tpl.value ? "border-[#D4AF37] bg-stone-50" : "border-stone-200 bg-white hover:border-stone-300"
                        }`}
                        data-testid={`video-template-${tpl.value}`}
                      >
                        <div>
                          <p className="text-xs font-medium text-stone-800">{tpl.label}</p>
                          <p className="text-[10px] text-stone-500">{tpl.desc}</p>
                        </div>
                        {videoSettings.template === tpl.value && <Check size={14} className="text-[#D4AF37]" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">{t("adCreative.steps.grafikkExtra.format", "Format")}</label>
                  <div className="space-y-2">
                    {VIDEO_FORMATS.map((f) => (
                      <button
                        key={f.value}
                        onClick={() => onVideoSettingsChange({ ...videoSettings, format: f.value })}
                        className={`w-full flex items-center justify-between px-3 py-2.5 border text-left transition-colors ${
                          videoSettings.format === f.value ? "border-[#D4AF37] bg-stone-50" : "border-stone-200 bg-white hover:border-stone-300"
                        }`}
                        data-testid={`video-format-${f.value}`}
                      >
                        <div>
                          <p className="text-xs font-medium text-stone-800">{f.label}</p>
                          <p className="text-[10px] text-stone-500">{f.desc}</p>
                        </div>
                        {videoSettings.format === f.value && <Check size={14} className="text-[#D4AF37]" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">{t("adCreative.steps.grafikkExtra.duration", "Varighet")}</label>
                  <div className="space-y-2">
                    {VIDEO_DURATIONS.map((d) => (
                      <button
                        key={d.value}
                        onClick={() => onVideoSettingsChange({ ...videoSettings, duration: d.value })}
                        className={`w-full flex items-center justify-between px-3 py-2.5 border text-left transition-colors ${
                          videoSettings.duration === d.value ? "border-[#D4AF37] bg-stone-50" : "border-stone-200 bg-white hover:border-stone-300"
                        }`}
                        data-testid={`video-duration-${d.value}`}
                      >
                        <p className="text-xs font-medium text-stone-800">{d.label}</p>
                        {videoSettings.duration === d.value && <Check size={14} className="text-[#D4AF37]" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                onClick={onGenerateVideo}
                disabled={videoLoading || (!selectedImage && images.length === 0)}
                className="flex items-center gap-2 px-4 py-2 bg-[#D4AF37] text-[#1C1C1C] text-sm font-medium hover:bg-[#C4A030] disabled:opacity-50 transition-colors mb-6"
                data-testid="button-generate-video"
              >
                {videoLoading ? <Loader2 size={14} className="animate-spin" /> : <Film size={14} />}
                {videoLoading ? t("adCreative.steps.grafikkExtra.generatingVideo", "Genererer video…") : t("adCreative.steps.grafikkExtra.generateVideo", "Generer video")}
              </button>

              {videoLoading && (
                <div className="flex items-center gap-2 p-4 bg-stone-50 border border-stone-200 mb-4">
                  <Loader2 size={16} className="animate-spin text-stone-400" />
                  <div>
                    <p className="text-xs text-stone-600 font-medium">{videoProgress || t("adCreative.steps.grafikkExtra.videoStarting", "Starter videorendering…")}</p>
                    <p className="text-[10px] text-stone-500">{t("adCreative.steps.grafikkExtra.videoProgressHint", "Dette kan ta 30–90 sekunder avhengig av varighet og format.")}</p>
                  </div>
                </div>
              )}

              {videoError && <p className="text-xs text-stone-500 mb-4">{videoError}</p>}

              {generatedVideo && (
                <div className="mb-4 p-3 bg-stone-50 border border-stone-200">
                  <div className="flex items-center gap-2 mb-2">
                    <Play size={14} className="text-[#D4AF37]" />
                    <p className="text-xs font-medium text-stone-700">{t("adCreative.steps.grafikkExtra.videoGenerated", "Video generert")}</p>
                  </div>
                  <video
                    src={generatedVideo.videoUrl}
                    controls
                    className="w-full max-w-md border border-stone-200"
                    style={{
                      aspectRatio: generatedVideo.format === "9:16" ? "9/16" :
                        generatedVideo.format === "1:1" ? "1/1" : "16/9",
                      maxHeight: "300px",
                    }}
                    data-testid="video-preview-step3"
                  />
                  <div className="flex items-center gap-3 mt-2 text-[10px] text-stone-500">
                    <span>{generatedVideo.template}</span>
                    <span>{generatedVideo.format}</span>
                    <span>{generatedVideo.duration}s</span>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      <div className="flex items-center justify-between mt-4">
        <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors" data-testid="button-back-step2">
          <ChevronLeft size={14} /> {t("adCreative.steps.grafikkExtra.back", "Tilbake")}
        </button>
        <button
          onClick={onNext}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 transition-colors"
          data-testid="button-next-step4"
        >
          {t("adCreative.steps.grafikkExtra.nextButton", "Neste: Preview")} <ChevronRight size={14} />
        </button>
      </div>

      {editorOpen && editingImage && (
        <Suspense fallback={
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80">
            <div className="flex items-center gap-3 text-white">
              <Loader2 size={20} className="animate-spin" />
              <span className="text-sm">{t("adCreative.steps.grafikkExtra.loadingEditor", "Laster bildeditor…")}</span>
            </div>
          </div>
        }>
          <ImageEditorModal
            imageUrl={editingImage.imageUrl}
            imagePath={editingImage.imagePath}
            onClose={() => { setEditorOpen(false); setEditingImage(null); }}
            onSave={handleEditorSave}
          />
        </Suspense>
      )}
    </div>
  );
}

export { Step4Preview } from "./AdCreativeStudioTab-preview";
