import { useState, lazy, Suspense } from "react";
import type { Dispatch, SetStateAction } from "react";
import {
  Sparkles, ChevronRight, ChevronLeft, Check, Download,
  Image as ImageIcon, Eye, Loader2, Plus, Pencil, FileText
} from "lucide-react";
import { PlatformCopyEditor } from "./PlatformCopyEditor";
import type { Platform, PlatformCopyData } from "./PlatformCopyEditor";
import { AdPreviewMockup } from "./AdPreviewMockup";
import type { PreviewPlatform, AdPreviewData } from "./AdPreviewMockup";
import type { AngleFormState, AdAngle, GeneratedVariant, GeneratedImage, Campaign } from "./AdCreativeStudioTab-types";

const ImageEditorModal = lazy(() => import("./ImageEditorModal"));

export const ANGLE_TYPE_COLORS: Record<string, string> = {
  "Vitenskaplig": "bg-blue-50 text-blue-700 border-blue-200",
  "Sosial bevis": "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Problem-løsning": "bg-amber-50 text-amber-700 border-amber-200",
  "Tidspress": "bg-red-50 text-red-700 border-red-200",
  "UGC": "bg-purple-50 text-purple-700 border-purple-200",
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
  { value: "lifestyle", label: "Livsstil", desc: "Person/natur, naturlig glød" },
  { value: "minimalist", label: "Minimalist", desc: "Tekst + farge, flat design" },
  { value: "ugc", label: "UGC-look", desc: "Rå selfie-stil, autentisk" },
];

const IMAGE_FORMATS: { value: string; label: string; desc: string }[] = [
  { value: "horizontal", label: "Horisontal 1200×627", desc: "VG / Facebook" },
  { value: "square", label: "Kvadrat 1:1", desc: "Feed" },
  { value: "vertical", label: "Vertikal 9:16", desc: "Stories / TikTok" },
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
  return (
    <div data-testid="step-vinklinger">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Produktkontekst</label>
          <textarea
            value={form.productContext}
            onChange={(e) => setForm((p) => ({ ...p, productContext: e.target.value }))}
            rows={3}
            className="w-full text-sm border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-product-context"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Målgruppe</label>
          <textarea
            value={form.targetAudience}
            onChange={(e) => setForm((p) => ({ ...p, targetAudience: e.target.value }))}
            rows={3}
            className="w-full text-sm border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-target-audience"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Sesong / situasjon</label>
          <input
            type="text"
            value={form.seasonOrSituation}
            onChange={(e) => setForm((p) => ({ ...p, seasonOrSituation: e.target.value }))}
            placeholder="f.eks. Sommer, Black Friday, Vinter"
            className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-season"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Kampanjemål</label>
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
        {loading ? "Genererer vinklinger…" : "Generer vinklinger"}
      </button>

      {error && <p className="text-xs text-red-500 mb-4">{error}</p>}

      {angles.length > 0 && (
        <div>
          <p className="text-xs text-stone-500 mb-3">Klikk på en vinkling for å velge den og gå videre til kopigenerering.</p>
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
                      ? "border-[#D4AF37] bg-amber-50 ring-1 ring-[#D4AF37]/30"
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
                      <span className="font-medium">Plattform:</span> {angle.recommendedPlatform}
                    </p>
                    <p className="text-[10px] text-stone-500">
                      <span className="font-medium">CTA:</span> {angle.recommendedCTA}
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
            Neste: Kopi <ChevronRight size={14} />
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
  return (
    <div data-testid="step-kopi">
      {selectedAngle && (
        <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 mb-4">
          <Sparkles size={14} className="text-amber-600 mt-0.5 shrink-0" />
          <div>
            <p className="text-xs font-medium text-amber-800">{selectedAngle.type}</p>
            <p className="text-xs text-amber-700">{selectedAngle.hook}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Kampanjemål</label>
          <input
            type="text"
            value={objective}
            onChange={(e) => onObjectiveChange(e.target.value)}
            className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-copy-objective"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Plattform</label>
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
        {loading ? "Genererer kopi…" : "Generer 3 kopivarianter"}
      </button>

      {error && <p className="text-xs text-red-500 mb-4">{error}</p>}

      {variants.length > 0 && (
        <div className="space-y-3 mb-4">
          {variants.map((v, i) => {
            const isSelected = selectedVariant?.headline === v.headline && selectedVariant?.primaryText === v.primaryText;
            return (
              <div
                key={i}
                className={`border p-4 cursor-pointer transition-all ${
                  isSelected ? "border-[#D4AF37] bg-amber-50" : "border-stone-200 bg-white hover:border-stone-300"
                }`}
                onClick={() => onSelectVariant(v)}
                data-testid={`copy-variant-${i}`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-stone-600">Variant {String.fromCharCode(65 + i)}</span>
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
          <p className="text-xs font-medium text-stone-600 mb-2">Rediger valgt variant:</p>
          <PlatformCopyEditor
            platform={platform}
            data={selectedVariant}
            onChange={onSelectVariant}
          />
        </div>
      )}

      <div className="flex items-center justify-between mt-4">
        <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors" data-testid="button-back-step1">
          <ChevronLeft size={14} /> Tilbake
        </button>
        <button
          onClick={onNext}
          disabled={!selectedVariant}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-next-step3"
        >
          Neste: Grafikk <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

export function Step3Grafikk({
  selectedAngle, imageStyle, onStyleChange, imageFormat, onFormatChange,
  images, selectedImage, onSelectImage, loading, error, onGenerate, onNext, onBack,
}: {
  selectedAngle: AdAngle | null; imageStyle: string; onStyleChange: (s: string) => void;
  imageFormat: string; onFormatChange: (f: string) => void;
  images: GeneratedImage[]; selectedImage: GeneratedImage | null;
  onSelectImage: (img: GeneratedImage) => void; loading: boolean; error: string;
  onGenerate: () => void; onNext: () => void; onBack: () => void;
}) {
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
        <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 mb-4">
          <Sparkles size={14} className="text-amber-600 mt-0.5 shrink-0" />
          <p className="text-xs text-amber-700">{selectedAngle.type}: {selectedAngle.hook.substring(0, 100)}…</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-4">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">Bildestil</label>
          <div className="space-y-2">
            {IMAGE_STYLES.map((s) => (
              <button
                key={s.value}
                onClick={() => onStyleChange(s.value)}
                className={`w-full flex items-center justify-between px-3 py-2.5 border text-left transition-colors ${
                  imageStyle === s.value ? "border-[#D4AF37] bg-amber-50" : "border-stone-200 bg-white hover:border-stone-300"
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
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">Format</label>
          <div className="space-y-2">
            {IMAGE_FORMATS.map((f) => (
              <button
                key={f.value}
                onClick={() => onFormatChange(f.value)}
                className={`w-full flex items-center justify-between px-3 py-2.5 border text-left transition-colors ${
                  imageFormat === f.value ? "border-[#D4AF37] bg-amber-50" : "border-stone-200 bg-white hover:border-stone-300"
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
        {loading ? "Genererer 3 bilder…" : "Generer 3 bilder"}
      </button>

      {error && <p className="text-xs text-red-500 mb-4">{error}</p>}

      {loading && (
        <div className="flex items-center gap-2 p-4 bg-stone-50 border border-stone-200 mb-4">
          <Loader2 size={16} className="animate-spin text-stone-400" />
          <p className="text-xs text-stone-500">Genererer bilder med AI — dette kan ta 30–60 sekunder…</p>
        </div>
      )}

      {images.length > 0 && (
        <div className="mb-4">
          <p className="text-xs text-stone-500 mb-3">Klikk på et bilde for å velge det, eller trykk «Rediger» for å åpne bildeditoren.</p>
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
                    alt={`Alternativ ${i + 1}`}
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
                    title="Rediger bilde"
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
          <img src={selectedImage.imageUrl} alt="Valgt" className="w-16 h-10 object-cover border border-stone-200" />
          <div className="flex-1">
            <p className="text-xs font-medium text-stone-700">Valgt bilde</p>
            <p className="text-[10px] text-stone-500">{selectedImage.filename}</p>
          </div>
          <button
            onClick={() => openEditor(selectedImage)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] text-[#1C1C1C] text-xs font-medium hover:bg-[#C4A030] transition-colors"
            data-testid="button-open-editor"
          >
            <Pencil size={12} /> Rediger bilde
          </button>
        </div>
      )}

      <div className="flex items-center justify-between mt-4">
        <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors" data-testid="button-back-step2">
          <ChevronLeft size={14} /> Tilbake
        </button>
        <button
          onClick={onNext}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 transition-colors"
          data-testid="button-next-step4"
        >
          Neste: Preview <ChevronRight size={14} />
        </button>
      </div>

      {editorOpen && editingImage && (
        <Suspense fallback={
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80">
            <div className="flex items-center gap-3 text-white">
              <Loader2 size={20} className="animate-spin" />
              <span className="text-sm">Laster bildeditor…</span>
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

function CopyTextButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-stone-200 bg-white hover:border-[#D4AF37] hover:text-[#D4AF37] transition-colors"
      data-testid={`button-copy-${label}`}
    >
      {copied ? <Check size={12} className="text-emerald-500" /> : <Download size={12} />}
      {copied ? "Kopiert!" : `Kopier for ${label}`}
    </button>
  );
}

export function Step4Preview({
  previewPlatform, onPreviewPlatformChange, previewData,
  campaigns, selectedCampaignId, onCampaignChange,
  onSave, saveStatus, onBack,
}: {
  previewPlatform: PreviewPlatform; onPreviewPlatformChange: (p: PreviewPlatform) => void;
  previewData: AdPreviewData; campaigns: Campaign[];
  selectedCampaignId: string; onCampaignChange: (id: string) => void;
  onSave: () => void; saveStatus: "idle" | "saving" | "saved" | "error"; onBack: () => void;
}) {
  const buildCopyText = (platformLabel: string) => {
    const parts: string[] = [];
    parts.push(`--- ${platformLabel} ---`);
    if (previewData.primaryText) parts.push(`\nTekst:\n${previewData.primaryText}`);
    if (previewData.headline) parts.push(`\nOverskrift:\n${previewData.headline}`);
    if (previewData.description) parts.push(`\nBeskrivelse:\n${previewData.description}`);
    if (previewData.callToAction) parts.push(`\nCTA: ${previewData.callToAction}`);
    return parts.join("\n");
  };

  return (
    <div data-testid="step-preview">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">Velg platform-preview</label>
          <div className="flex flex-wrap gap-1.5 mb-4">
            {PREVIEW_PLATFORMS.map((p) => (
              <button
                key={p.value}
                onClick={() => onPreviewPlatformChange(p.value)}
                className={`px-3 py-1.5 text-xs font-medium border transition-colors ${
                  previewPlatform === p.value
                    ? "bg-[#D4AF37] text-[#1C1C1C] border-[#D4AF37]"
                    : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                }`}
                data-testid={`preview-platform-${p.value}`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <AdPreviewMockup platform={previewPlatform} data={previewData} />
        </div>

        <div>
          <div className="border border-stone-200 p-4 mb-4">
            <h3 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-3">Legg til i kampanje</h3>
            <div className="mb-3">
              <label className="block text-[11px] text-stone-500 mb-1">Velg kampanje</label>
              {campaigns.length === 0 ? (
                <p className="text-xs text-stone-400">Ingen kampanjer opprettet</p>
              ) : (
                <select
                  value={selectedCampaignId}
                  onChange={(e) => onCampaignChange(e.target.value)}
                  className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
                  data-testid="select-campaign"
                >
                  <option value="">Velg kampanje…</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              )}
            </div>
            <button
              onClick={onSave}
              disabled={!selectedCampaignId || saveStatus === "saving"}
              className="w-full flex items-center justify-center gap-2 py-2 bg-[#D4AF37] text-[#1C1C1C] text-sm font-medium hover:bg-[#C4A030] disabled:opacity-50 transition-colors"
              data-testid="button-save-to-campaign"
            >
              {saveStatus === "saving" ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              {saveStatus === "saving" ? "Lagrer…" : "Legg til i kampanje"}
            </button>
            {saveStatus === "saved" && (
              <p className="text-xs text-emerald-600 mt-2 text-center">Lagret med UTM-tracking og sporingslenke!</p>
            )}
            {saveStatus === "error" && (
              <p className="text-xs text-red-500 mt-2 text-center">Lagring feilet. Prøv igjen.</p>
            )}
          </div>

          <div className="border border-stone-200 p-4 mb-4">
            <h3 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-3">Kopier annonsetekst</h3>
            <div className="flex flex-wrap gap-2">
              <CopyTextButton text={buildCopyText("Facebook")} label="Facebook" />
              <CopyTextButton text={buildCopyText("VG")} label="VG" />
              <CopyTextButton text={buildCopyText("Google")} label="Google" />
              <CopyTextButton text={buildCopyText("TikTok")} label="TikTok" />
            </div>
          </div>

          <div className="border border-stone-200 p-4">
            <h3 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-3">Annonsesummary</h3>
            <div className="space-y-2 text-xs">
              {previewData.headline && (
                <div>
                  <span className="text-stone-500">Overskrift:</span>
                  <p className="text-stone-800 font-medium">{previewData.headline}</p>
                </div>
              )}
              {previewData.primaryText && (
                <div>
                  <span className="text-stone-500">Tekst:</span>
                  <p className="text-stone-800">{previewData.primaryText}</p>
                </div>
              )}
              {previewData.imageUrl && (
                <div>
                  <span className="text-stone-500">Bilde:</span>
                  <div className="flex items-center gap-2 mt-1">
                    <img src={previewData.imageUrl} alt="Valgt bilde" className="w-12 h-8 object-cover border border-stone-200" />
                    <a href={previewData.imageUrl} download className="text-[10px] text-stone-500 hover:text-stone-700 flex items-center gap-1">
                      <Download size={10} /> Last ned
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-start mt-6">
            <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors" data-testid="button-back-step3">
              <ChevronLeft size={14} /> Tilbake
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
