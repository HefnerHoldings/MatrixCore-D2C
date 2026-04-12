import { useState, useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Sparkles, ChevronRight, Check,
  Image as ImageIcon, Eye, Wand2, FileText, Loader2, Plus,
  BarChart3, MousePointerClick, ShoppingCart, TrendingUp, Target,
  DollarSign, ChevronDown, ArrowRight, Percent, Star, Play, PauseCircle,
  X, Upload, EyeOff, Calendar
} from "lucide-react";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import type { Platform, PlatformCopyData } from "./PlatformCopyEditor";
import type { PreviewPlatform, AdPreviewData } from "./AdPreviewMockup";
import type { Step, AngleFormState, AdAngle, GeneratedVariant, GeneratedImage, Campaign, AdCreativeStudioTabProps } from "./AdCreativeStudioTab-types";
import { Step1Vinklinger, Step2Kopi, Step3Grafikk, Step4Preview } from "./AdCreativeStudioTab-steps";
import { ProjectOverview } from "./AdCreativeStudioTab-projects";

const STEPS: { label: string; icon: React.ReactNode }[] = [
  { label: "Vinklinger", icon: <Sparkles size={14} /> },
  { label: "Kopi", icon: <FileText size={14} /> },
  { label: "Grafikk", icon: <ImageIcon size={14} /> },
  { label: "Preview", icon: <Eye size={14} /> },
];

export default function AdCreativeStudioTab({ onBack }: AdCreativeStudioTabProps) {
  const [mode, setMode] = useState<"oversikt" | "studio" | "prosjekter">("oversikt");
  const [step, setStep] = useState<Step>(1);

  const [angleForm, setAngleForm] = useState<AngleFormState>({
    productContext: "Royal Tan er et norsk premium betakarotentilskudd med betakaroten (20mg), kollagen (300mg), vitamin C, E, sink og biotin. Gir naturlig gyllen glød innenfra.",
    targetAudience: "Norske kvinner 25–55 år som ønsker naturlig solbrun glød uten sol/solarium",
    seasonOrSituation: "",
    campaignGoal: "Øke salg og merkevarebevissthet",
  });
  const [angles, setAngles] = useState<AdAngle[]>([]);
  const [selectedAngle, setSelectedAngle] = useState<AdAngle | null>(null);
  const [anglesLoading, setAnglesLoading] = useState(false);
  const [anglesError, setAnglesError] = useState("");

  const [selectedPlatform, setSelectedPlatform] = useState<Platform>("facebook");
  const [copyObjective, setCopyObjective] = useState("Øke salg av Royal Tan");
  const [copyVariants, setCopyVariants] = useState<GeneratedVariant[]>([]);
  const [selectedVariant, setSelectedVariant] = useState<PlatformCopyData | null>(null);
  const [copyLoading, setCopyLoading] = useState(false);
  const [copyError, setCopyError] = useState("");

  const [selectedStyle, setSelectedStyle] = useState("product");
  const [selectedFormat, setSelectedFormat] = useState("horizontal");
  const [generatedImages, setGeneratedImages] = useState<GeneratedImage[]>([]);
  const [selectedImage, setSelectedImage] = useState<GeneratedImage | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState("");

  const [previewPlatform, setPreviewPlatform] = useState<PreviewPlatform>("facebook");

  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [selectedCampaignId, setSelectedCampaignId] = useState("");

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const generateAngles = useCallback(async () => {
    setAnglesLoading(true);
    setAnglesError("");
    try {
      const res = await apiRequest<{ angles: AdAngle[] }>("/api/admin/ads/generate-angles", {
        method: "POST",
        body: JSON.stringify(angleForm),
        headers: { "Content-Type": "application/json" },
      });
      setAngles(res.angles || []);
    } catch (e) {
      setAnglesError(e instanceof Error ? e.message : "Kunne ikke generere vinklinger");
    } finally {
      setAnglesLoading(false);
    }
  }, [angleForm]);

  const generateCopy = useCallback(async () => {
    if (!selectedAngle) return;
    setCopyLoading(true);
    setCopyError("");
    try {
      const angleContext = `Vinklingstype: ${selectedAngle.type}\nHook: ${selectedAngle.hook}\nAnbefalt CTA: ${selectedAngle.recommendedCTA}`;
      const res = await apiRequest<{ variants: GeneratedVariant[] }>("/api/admin/ads/generate-copy-platform", {
        method: "POST",
        body: JSON.stringify({
          campaignObjective: copyObjective,
          platform: selectedPlatform,
          copyFramework: "benefit_focused",
          numVariants: 3,
          angleContext,
        }),
        headers: { "Content-Type": "application/json" },
      });
      setCopyVariants(res.variants || []);
      if (res.variants?.length > 0) {
        setSelectedVariant(res.variants[0]);
      }
    } catch (e) {
      setCopyError(e instanceof Error ? e.message : "Kunne ikke generere kopi");
    } finally {
      setCopyLoading(false);
    }
  }, [selectedAngle, selectedPlatform, copyObjective]);

  const generateImages = useCallback(async () => {
    if (!selectedAngle) return;
    setImageLoading(true);
    setImageError("");
    setGeneratedImages([]);
    try {
      const results = await Promise.allSettled([
        apiRequest<{ imageUrl: string; imagePath: string; filename: string }>("/api/admin/ads/generate-image", {
          method: "POST",
          body: JSON.stringify({ imageStyle: selectedStyle, imageFormat: selectedFormat, hook: selectedAngle.hook, angleType: selectedAngle.type }),
          headers: { "Content-Type": "application/json" },
        }),
        apiRequest<{ imageUrl: string; imagePath: string; filename: string }>("/api/admin/ads/generate-image", {
          method: "POST",
          body: JSON.stringify({ imageStyle: selectedStyle, imageFormat: selectedFormat, hook: selectedAngle.hook, angleType: selectedAngle.type }),
          headers: { "Content-Type": "application/json" },
        }),
        apiRequest<{ imageUrl: string; imagePath: string; filename: string }>("/api/admin/ads/generate-image", {
          method: "POST",
          body: JSON.stringify({ imageStyle: selectedStyle, imageFormat: selectedFormat, hook: selectedAngle.hook, angleType: selectedAngle.type }),
          headers: { "Content-Type": "application/json" },
        }),
      ]);

      type ImageResult = { imageUrl: string; imagePath: string; filename: string };
      const imgs: GeneratedImage[] = results
        .filter((r): r is PromiseFulfilledResult<ImageResult> => r.status === "fulfilled")
        .map((r) => ({ ...r.value, style: selectedStyle, format: selectedFormat }));
      setGeneratedImages(imgs);
      if (imgs.length > 0) setSelectedImage(imgs[0]);
    } catch (e) {
      setImageError(e instanceof Error ? e.message : "Kunne ikke generere bilder");
    } finally {
      setImageLoading(false);
    }
  }, [selectedAngle, selectedStyle, selectedFormat]);

  const saveToCampaign = useCallback(async () => {
    if (!selectedCampaignId || !selectedVariant) return;
    setSaveStatus("saving");
    try {
      const creative = await apiRequest<{ id: string; [key: string]: unknown }>("/api/admin/ads/creatives", {
        method: "POST",
        body: JSON.stringify({
          campaignId: selectedCampaignId,
          name: `Annonsestudio — ${selectedAngle?.type || "kreativ"}`,
          primaryText: selectedVariant.primaryText,
          headline: selectedVariant.headline,
          description: selectedVariant.description,
          callToAction: selectedVariant.callToAction || "SHOP_NOW",
          imageUrl: selectedImage?.imageUrl || null,
          imagePath: selectedImage?.imagePath || null,
          aiGenerated: true,
          generationContext: { angle: selectedAngle, platform: selectedPlatform },
        }),
        headers: { "Content-Type": "application/json" },
      });
      if (creative?.id) {
        await apiRequest("/api/admin/ads/variants", {
          method: "POST",
          body: JSON.stringify({
            creativeId: creative.id,
            campaignId: selectedCampaignId,
            variantLabel: "Studio-A",
            primaryText: selectedVariant.primaryText,
            headline: selectedVariant.headline,
            description: selectedVariant.description,
            callToAction: selectedVariant.callToAction || "SHOP_NOW",
            imageUrl: selectedImage?.imageUrl || null,
            imagePath: selectedImage?.imagePath || null,
          }),
          headers: { "Content-Type": "application/json" },
        });
      }
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 3000);
    } catch {
      setSaveStatus("error");
      setTimeout(() => setSaveStatus("idle"), 3000);
    }
  }, [selectedCampaignId, selectedVariant, selectedImage, selectedAngle, selectedPlatform]);

  const previewData: AdPreviewData = {
    headline: selectedVariant?.headline || "",
    primaryText: selectedVariant?.primaryText || "",
    description: selectedVariant?.description || "",
    imageUrl: selectedImage?.imageUrl || "",
    callToAction: selectedVariant?.callToAction,
  };

  const canGoToStep2 = !!selectedAngle;
  const canGoToStep3 = !!selectedVariant;

  return (
    <div data-testid="panel-ad-creative-studio">
      <FullScreenHeader
        title="Annonsestudio"
        icon={<Wand2 size={16} />}
        onBack={onBack}
      />

      <div className="flex items-center gap-1 mb-5">
        <button
          onClick={() => setMode("oversikt")}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border transition-colors ${mode === "oversikt" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"}`}
          data-testid="button-mode-oversikt"
        >
          <BarChart3 size={12} /> Oversikt
        </button>
        <button
          onClick={() => setMode("prosjekter")}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border transition-colors ${mode === "prosjekter" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"}`}
          data-testid="button-mode-prosjekter"
        >
          <FileText size={12} /> Prosjekter
        </button>
        <button
          onClick={() => setMode("studio")}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border transition-colors ${mode === "studio" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"}`}
          data-testid="button-mode-studio"
        >
          <Wand2 size={12} /> Studio
        </button>
      </div>

      {mode === "oversikt" && <StudioOverview />}
      {mode === "prosjekter" && <ProjectOverview />}

      {mode === "studio" && (
        <>
          <div className="flex items-center gap-0 mb-6 border border-stone-200">
            {STEPS.map((s, i) => {
              const stepNum = (i + 1) as Step;
              const isActive = step === stepNum;
              const isDone = step > stepNum;
              return (
                <button
                  key={stepNum}
                  onClick={() => {
                    if (stepNum === 1 || (stepNum === 2 && canGoToStep2) || (stepNum === 3 && canGoToStep3) || stepNum === 4) {
                      setStep(stepNum);
                    }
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
            <Step1Vinklinger
              form={angleForm}
              setForm={setAngleForm}
              angles={angles}
              selectedAngle={selectedAngle}
              onSelectAngle={setSelectedAngle}
              loading={anglesLoading}
              error={anglesError}
              onGenerate={generateAngles}
              onNext={() => canGoToStep2 && setStep(2)}
            />
          )}

          {step === 2 && (
            <Step2Kopi
              selectedAngle={selectedAngle}
              platform={selectedPlatform}
              onPlatformChange={setSelectedPlatform}
              objective={copyObjective}
              onObjectiveChange={setCopyObjective}
              variants={copyVariants}
              selectedVariant={selectedVariant}
              onSelectVariant={setSelectedVariant}
              loading={copyLoading}
              error={copyError}
              onGenerate={generateCopy}
              onNext={() => canGoToStep3 && setStep(3)}
              onBack={() => setStep(1)}
            />
          )}

          {step === 3 && (
            <Step3Grafikk
              selectedAngle={selectedAngle}
              imageStyle={selectedStyle}
              onStyleChange={setSelectedStyle}
              imageFormat={selectedFormat}
              onFormatChange={setSelectedFormat}
              images={generatedImages}
              selectedImage={selectedImage}
              onSelectImage={setSelectedImage}
              loading={imageLoading}
              error={imageError}
              onGenerate={generateImages}
              onNext={() => setStep(4)}
              onBack={() => setStep(2)}
            />
          )}

          {step === 4 && (
            <Step4Preview
              previewPlatform={previewPlatform}
              onPreviewPlatformChange={setPreviewPlatform}
              previewData={previewData}
              campaigns={campaigns}
              selectedCampaignId={selectedCampaignId}
              onCampaignChange={setSelectedCampaignId}
              onSave={saveToCampaign}
              saveStatus={saveStatus}
              onBack={() => setStep(3)}
            />
          )}
        </>
      )}
    </div>
  );
}

interface FullCampaign {
  id: string;
  name: string;
  platform: string;
  status: string;
  totalSpend: number;
  totalRevenue: number;
  totalConversions: number;
  goalType: string | null;
  goalValue: number | null;
  startDate: string | null;
  endDate: string | null;
}

interface VariantData {
  id: string;
  campaignId: string;
  variantLabel: string;
  utmId: string | null;
  utmContent: string;
  headline: string | null;
  imageUrl: string | null;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  spend: number;
  status: string;
}

interface FunnelStat {
  campaignId: string;
  landing: number;
  productView: number;
  checkoutStart: number;
  formSubmitted: number;
  checkoutComplete: number;
  ordersCount: number;
  ordersRevenue: number;
}

const PLATFORM_BADGE: Record<string, string> = {
  vg: "VG", facebook: "FB", google: "GGL", instagram: "IG", tiktok: "TT",
};
const STATUS_DOT: Record<string, string> = {
  active: "bg-green-500", paused: "bg-stone-400", draft: "bg-yellow-400", completed: "bg-blue-400", scaling: "bg-[#D4AF37]",
};

interface ParsedVariant {
  label: string;
  headline: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmId: string;
  utmContent: string;
  landingPageUrl: string;
  imageUrl: string;
}

function parseVariantsFromUrlFormat(raw: string): ParsedVariant[] {
  const labels = "ABCDEFGHIJ";
  const variants: ParsedVariant[] = [];

  const blocks = raw
    .split(/\n{2,}/)
    .map(b => b.trim())
    .filter(b => b.length > 0);

  for (const block of blocks) {
    const lines = block.split("\n").map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length < 2) continue;

    const headline = lines[0];
    const urlLine = lines.find(l => l.startsWith("http"));
    if (!urlLine) continue;

    let utmSource = "";
    let utmMedium = "";
    let utmCampaign = "";
    let utmId = "";
    let utmContent = "";
    let landingPageUrl = urlLine;

    try {
      const url = new URL(urlLine);
      utmSource = url.searchParams.get("utm_source") || "";
      utmMedium = url.searchParams.get("utm_medium") || "";
      utmCampaign = url.searchParams.get("utm_campaign") || "";
      utmId = url.searchParams.get("utm_id") || "";
      utmContent = url.searchParams.get("utm_content") || "";
      landingPageUrl = `${url.origin}${url.pathname}`;
    } catch {
    }

    const label = labels[variants.length] || String(variants.length + 1);
    variants.push({ label, headline, utmSource, utmMedium, utmCampaign, utmId, utmContent, landingPageUrl, imageUrl: "" });
  }

  return variants;
}

const OVERVIEW_PLATFORMS = [
  { value: "vg", label: "VG Native" },
  { value: "facebook", label: "Facebook" },
  { value: "google", label: "Google" },
  { value: "tiktok", label: "TikTok" },
  { value: "custom", label: "Egendefinert" },
];

function VGNativePreview({ imageUrl, headline }: { imageUrl?: string | null; headline?: string | null }) {
  return (
    <div style={{ width: 280, background: "#fff", border: "1px solid #d1c7bc", fontFamily: "sans-serif", boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}>
      <div style={{ width: "100%", aspectRatio: "16/10", background: "#e8e0d4", overflow: "hidden", position: "relative" }}>
        {imageUrl ? (
          <img src={imageUrl} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} alt="Annonse" />
        ) : (
          <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, color: "#a09080" }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
            <span style={{ fontSize: 10 }}>Legg til bilde</span>
          </div>
        )}
      </div>
      <div style={{ padding: "14px 16px 18px" }}>
        <span style={{ background: "#F8E8D4", color: "#5a4a38", fontSize: 11.5, padding: "4px 10px", display: "inline-block", marginBottom: 10, borderRadius: 3 }}>
          Advert from Royal Tan
        </span>
        <p style={{ margin: "0 0 18px", fontSize: 17, fontWeight: 700, color: "#111", lineHeight: 1.28, letterSpacing: "-0.01em" }}>
          {headline || <span style={{ color: "#aaa" }}>Overskrift vises her</span>}
        </p>
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "flex-end" }}>
          <div style={{ textAlign: "right" }}>
            <p style={{ margin: 0, fontSize: 9.5, fontWeight: 700, letterSpacing: "0.1em", color: "#1a1a1a", textTransform: "uppercase" }}>ROYAL TAN™</p>
            <p style={{ margin: 0, fontSize: 7.5, color: "#999", letterSpacing: "0.03em" }}>For a Deep, Golden Tan</p>
          </div>
        </div>
      </div>
    </div>
  );
}

type SchibstedValidation =
  | { status: "idle" }
  | { status: "valid" }
  | { status: "invalid"; errors: string[] };

function validateImageDimensions(
  file: File,
  requiredWidth: number,
  requiredHeight: number,
  maxSizeKb: number,
  allowNonSquareRatio: boolean = true
): Promise<SchibstedValidation> {
  return new Promise((resolve) => {
    const errors: string[] = [];
    const sizeKb = file.size / 1024;
    if (sizeKb > maxSizeKb) {
      errors.push(`Filstørrelse er ${sizeKb.toFixed(0)} KB — maks er ${maxSizeKb} KB`);
    }
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (img.width !== requiredWidth || img.height !== requiredHeight) {
        errors.push(`Dimensjoner er ${img.width}×${img.height}px — krever ${requiredWidth}×${requiredHeight}px`);
      }
      if (!allowNonSquareRatio) {
        if (img.width !== img.height) {
          errors.push(`Bildet må ha 1:1-ratio (kvadratisk) — er ${img.width}×${img.height}px`);
        }
      }
      resolve(errors.length === 0 ? { status: "valid" } : { status: "invalid", errors });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ status: "invalid", errors: ["Kunne ikke lese bildet"] });
    };
    img.src = url;
  });
}

function ImageUploader({ value, onChange, compact = false, schibstedValidation = false, imageType = "main" }: {
  value: string;
  onChange: (url: string) => void;
  compact?: boolean;
  schibstedValidation?: boolean;
  imageType?: "main" | "logo";
}) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [validation, setValidation] = useState<SchibstedValidation>({ status: "idle" });

  const requiredWidth = imageType === "logo" ? 150 : 1200;
  const requiredHeight = imageType === "logo" ? 150 : 627;
  const maxSizeKb = imageType === "logo" ? 50 : 100;
  const requireSquare = imageType === "logo";

  const handleFile = async (file: File) => {
    setUploadError("");
    setValidation({ status: "idle" });

    if (schibstedValidation) {
      const result = await validateImageDimensions(file, requiredWidth, requiredHeight, maxSizeKb, !requireSquare);
      setValidation(result);
      if (result.status === "invalid") return;
    }

    setUploading(true);
    try {
      const { uploadURL, imageUrl } = await apiRequest<{ uploadURL: string; imageUrl: string }>("/api/admin/ads/upload-image", { method: "POST" });
      const resp = await fetch(uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!resp.ok) throw new Error("PUT feilet");
      onChange(imageUrl);
    } catch {
      setUploadError("Opplasting feilet – lim inn URL manuelt nedenfor.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      {schibstedValidation && (
        <div className="text-[10px] text-stone-500 bg-stone-50 border border-stone-200 px-2 py-1.5 rounded-sm flex flex-col gap-0.5">
          <span className="font-medium text-stone-600">Schibsted krav ({imageType === "logo" ? "logo" : "hovedbilde"}):</span>
          {imageType === "main" ? (
            <>
              <span>• Dimensjoner: 1200×627 px</span>
              <span>• Maks filstørrelse: 100 KB</span>
            </>
          ) : (
            <>
              <span>• Dimensjoner: 150×150 px (1:1-ratio)</span>
              <span>• Maks filstørrelse: 50 KB</span>
            </>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        {value && (
          <div className="relative shrink-0">
            <img src={value} className="h-10 w-16 object-cover border border-stone-200" alt="Forhåndsvisning" />
            <button onClick={() => { onChange(""); setValidation({ status: "idle" }); }} className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-stone-500 text-white flex items-center justify-center hover:bg-red-500" title="Fjern bilde">
              <X size={7} />
            </button>
          </div>
        )}
        <label
          className={`cursor-pointer flex items-center gap-1 ${compact ? "text-[10px] px-2 py-1" : "text-[10px] px-2.5 py-1.5"} border text-stone-600 hover:border-stone-400 bg-white transition-colors ${
            validation.status === "valid" ? "border-emerald-400" :
            validation.status === "invalid" ? "border-red-400" :
            "border-stone-200"
          }`}
          data-testid="label-image-uploader"
        >
          <input type="file" accept="image/*" className="hidden"
            onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
          {uploading ? <Loader2 size={10} className="animate-spin" /> : <Upload size={10} />}
          <span>{uploading ? "Laster opp…" : value ? "Bytt bilde" : "Last opp bilde"}</span>
        </label>
        {validation.status === "valid" && (
          <span className="text-[10px] text-emerald-600 flex items-center gap-0.5" data-testid="status-image-valid">
            <Check size={10} /> Godkjent
          </span>
        )}
      </div>
      {validation.status === "invalid" && (
        <div className="text-[10px] text-red-600 bg-red-50 border border-red-200 px-2 py-1 rounded-sm flex flex-col gap-0.5" data-testid="status-image-invalid">
          <span className="font-medium">Bildet oppfyller ikke kravene:</span>
          {validation.errors.map((e, i) => <span key={i}>• {e}</span>)}
        </div>
      )}
      <input
        type="text"
        placeholder="eller lim inn bilde-URL"
        value={value}
        onChange={e => onChange(e.target.value)}
        className="text-[10px] border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300 bg-white font-mono w-full"
        data-testid="input-image-url-manual"
      />
      {uploadError && <p className="text-[10px] text-red-500">{uploadError}</p>}
    </div>
  );
}

function LogoUploader({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-medium text-stone-600">Logo (Schibsted)</span>
      <ImageUploader value={value} onChange={onChange} schibstedValidation imageType="logo" />
    </div>
  );
}

function AddVariantInline({ campaignId, existingCount, onDone }: { campaignId: string; existingCount: number; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [headline, setHeadline] = useState("");
  const [urlText, setUrlText] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [parsedUtm, setParsedUtm] = useState<{ utmId: string; utmContent: string; utmSource: string; utmMedium: string; utmCampaign: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleUrlChange = (text: string) => {
    setUrlText(text);
    if (text.startsWith("http")) {
      try {
        const url = new URL(text);
        setParsedUtm({
          utmId: url.searchParams.get("utm_id") || "",
          utmContent: url.searchParams.get("utm_content") || "",
          utmSource: url.searchParams.get("utm_source") || "",
          utmMedium: url.searchParams.get("utm_medium") || "",
          utmCampaign: url.searchParams.get("utm_campaign") || "",
        });
      } catch {
        setParsedUtm(null);
      }
    } else {
      setParsedUtm(null);
    }
  };

  const handleSave = async () => {
    if (!headline.trim() || !urlText.trim()) {
      setError("Fyll inn både overskrift og URL.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const parsed = parseVariantsFromUrlFormat(`${headline}\n${urlText}`);
      const v = parsed[0] || { headline: headline.trim(), utmSource: "", utmMedium: "", utmCampaign: "", utmId: "", utmContent: "", landingPageUrl: urlText.trim(), imageUrl: "" };
      const labels = "ABCDEFGHIJ";
      const variantLabel = labels[existingCount] || String(existingCount + 1);

      await apiRequest("/api/admin/ads/variants", {
        method: "POST",
        body: JSON.stringify({
          campaignId,
          variantLabel,
          headline: v.headline,
          utmId: v.utmId || undefined,
          utmContent: v.utmContent || undefined,
          utmSource: v.utmSource || undefined,
          utmMedium: v.utmMedium || undefined,
          utmCampaign: v.utmCampaign || undefined,
          landingPageUrl: v.landingPageUrl || urlText.trim(),
          imageUrl: imageUrl.trim() || undefined,
          logoUrl: logoUrl.trim() || undefined,
          status: "draft",
        }),
        headers: { "Content-Type": "application/json" },
      });

      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants"] });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lagring feilet");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border-t border-stone-100 px-4 py-3 bg-stone-50" data-testid="add-variant-inline">
      <p className="text-[10px] font-semibold text-stone-600 uppercase tracking-wide mb-2">Legg til variant</p>
      <div className="flex flex-col gap-2">
        <input
          type="text"
          placeholder="Overskrift (annonsekopi)"
          value={headline}
          onChange={e => setHeadline(e.target.value)}
          className="text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-stone-300 bg-white"
          data-testid="input-add-variant-headline"
        />
        <input
          type="text"
          placeholder="https://betakaroten.plus/?utm_source=vg&utm_medium=native&utm_campaign=april&utm_id=…&utm_content=…"
          value={urlText}
          onChange={e => handleUrlChange(e.target.value)}
          className="text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-stone-300 font-mono bg-white"
          data-testid="input-add-variant-url"
        />
        <div>
          <p className="text-[10px] text-stone-400 mb-1">Annonsebilde (Schibsted native)</p>
          <ImageUploader value={imageUrl} onChange={setImageUrl} schibstedValidation />
        </div>
        <LogoUploader value={logoUrl} onChange={setLogoUrl} />
        {(imageUrl || headline.trim()) && (
          <div className="mt-1">
            <p className="text-[10px] text-stone-400 mb-2">Forhåndsvisning — VG Native</p>
            <VGNativePreview imageUrl={imageUrl || undefined} headline={headline || undefined} />
          </div>
        )}
        {parsedUtm && (parsedUtm.utmId || parsedUtm.utmContent) && (
          <div className="flex flex-wrap gap-2 text-[9px] text-stone-500 font-mono bg-stone-100 px-2 py-1.5 border border-stone-200">
            {parsedUtm.utmSource && <span>src:<b className="text-stone-700">{parsedUtm.utmSource}</b></span>}
            {parsedUtm.utmMedium && <span>med:<b className="text-stone-700">{parsedUtm.utmMedium}</b></span>}
            {parsedUtm.utmCampaign && <span>cmp:<b className="text-stone-700">{parsedUtm.utmCampaign}</b></span>}
            {parsedUtm.utmId && <span>id:<b className="text-stone-700">{parsedUtm.utmId}</b></span>}
            {parsedUtm.utmContent && <span>ct:<b className="text-stone-700">{parsedUtm.utmContent}</b></span>}
          </div>
        )}
        {error && <p className="text-[10px] text-red-500">{error}</p>}
        <div className="flex items-center gap-2">
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50 transition-colors"
            data-testid="button-save-add-variant"
          >
            {saving ? <Loader2 size={10} className="animate-spin" /> : <Plus size={10} />}
            {saving ? "Lagrer…" : "Lagre variant"}
          </button>
          <button
            onClick={onDone}
            className="text-[10px] text-stone-400 hover:text-stone-600 transition-colors"
            data-testid="button-cancel-add-variant"
          >
            Avbryt
          </button>
        </div>
      </div>
    </div>
  );
}

function StudioOverview() {
  const queryClient = useQueryClient();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [updatingVariant, setUpdatingVariant] = useState<string | null>(null);
  const [showNewCampaign, setShowNewCampaign] = useState(false);
  const [addingVariantCampaignId, setAddingVariantCampaignId] = useState<string | null>(null);
  const [previewVariantId, setPreviewVariantId] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [newCampaignName, setNewCampaignName] = useState("");
  const [newCampaignPlatform, setNewCampaignPlatform] = useState("vg");
  const [pasteText, setPasteText] = useState("");
  const [parsedVariants, setParsedVariants] = useState<ParsedVariant[]>([]);
  const [utmSource, setUtmSource] = useState("");
  const [utmMedium, setUtmMedium] = useState("");
  const [utmCampaign, setUtmCampaign] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState("");
  const [syncStatus, setSyncStatus] = useState<"idle" | "syncing" | "done" | "error">("idle");
  const [syncMessage, setSyncMessage] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const { data: fullCampaigns = [] } = useQuery<FullCampaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const { data: allVariants = [] } = useQuery<VariantData[]>({
    queryKey: ["/api/admin/ads/variants"],
    queryFn: () => apiRequest("/api/admin/ads/variants"),
  });

  const { data: funnelStats = [] } = useQuery<FunnelStat[]>({
    queryKey: ["/api/admin/ads/funnel-stats", dateFrom, dateTo],
    queryFn: () => {
      const params = new URLSearchParams();
      if (dateFrom) params.set("from", dateFrom);
      if (dateTo) params.set("to", dateTo);
      const qs = params.toString();
      return apiRequest(`/api/admin/ads/funnel-stats${qs ? `?${qs}` : ""}`);
    },
  });

  const updateVariantStatus = async (variantId: string, status: string) => {
    setUpdatingVariant(variantId);
    try {
      await apiRequest(`/api/admin/ads/variants/${variantId}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
        headers: { "Content-Type": "application/json" },
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants"] });
    } finally {
      setUpdatingVariant(null);
    }
  };

  const runSync = async (silent = false) => {
    if (!silent) setSyncStatus("syncing");
    try {
      const result = await apiRequest<{ synced?: number }>("/api/admin/ads/sync-performance", { method: "POST" });
      setLastSyncedAt(new Date());
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants"] });
      if (!silent) {
        setSyncMessage(`Ferdig – ${result.synced ?? 0} kampanjer oppdatert`);
        setSyncStatus("done");
        setTimeout(() => setSyncStatus("idle"), 4000);
      }
    } catch {
      if (!silent) {
        setSyncMessage("Synk feilet");
        setSyncStatus("error");
        setTimeout(() => setSyncStatus("idle"), 4000);
      }
    }
  };

  const didAutoSync = useRef(false);
  useEffect(() => {
    if (!didAutoSync.current) {
      didAutoSync.current = true;
      runSync(true);
    }
  }, []);

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handlePasteChange = (text: string) => {
    setPasteText(text);
    if (text.trim()) {
      const variants = parseVariantsFromUrlFormat(text);
      setParsedVariants(variants);
      if (variants.length > 0) {
        const first = variants[0];
        if (first.utmSource) setUtmSource(first.utmSource);
        if (first.utmMedium) setUtmMedium(first.utmMedium);
        if (first.utmCampaign) setUtmCampaign(first.utmCampaign);
      }
    } else {
      setParsedVariants([]);
    }
  };

  const handleSaveCampaign = async () => {
    if (!newCampaignName.trim()) {
      setSaveError("Kampanjenavn er påkrevd.");
      return;
    }
    setSaveStatus("saving");
    setSaveError("");
    try {
      const campaign = await apiRequest<{ id: string; [key: string]: unknown }>("/api/admin/ads/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: newCampaignName.trim(),
          platform: newCampaignPlatform,
          objective: "conversions",
          status: "draft",
          utmSource: utmSource || undefined,
          utmMedium: utmMedium || undefined,
        }),
        headers: { "Content-Type": "application/json" },
      });

      for (const v of parsedVariants) {
        await apiRequest("/api/admin/ads/variants", {
          method: "POST",
          body: JSON.stringify({
            campaignId: campaign.id,
            variantLabel: v.label,
            headline: v.headline,
            imageUrl: v.imageUrl.trim() || undefined,
            utmId: v.utmId,
            utmContent: v.utmContent || undefined,
            utmSource: utmSource || v.utmSource || undefined,
            utmMedium: utmMedium || v.utmMedium || undefined,
            utmCampaign: utmCampaign || v.utmCampaign || undefined,
            landingPageUrl: v.landingPageUrl,
            status: "draft",
          }),
          headers: { "Content-Type": "application/json" },
        });
      }

      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants"] });

      setShowNewCampaign(false);
      setNewCampaignName("");
      setNewCampaignPlatform("vg");
      setPasteText("");
      setParsedVariants([]);
      setUtmSource("");
      setUtmMedium("");
      setUtmCampaign("");
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 3000);
    } catch (e) {
      setSaveStatus("error");
      setSaveError(e instanceof Error ? e.message : "Lagring feilet. Prøv igjen.");
    }
  };

  const totalClicks = fullCampaigns.reduce((s, c) => s + (allVariants.filter(v => v.campaignId === c.id).reduce((a, v) => a + (v.clicks || 0), 0)), 0);
  const totalCheckoutStarts = funnelStats.reduce((s, f) => s + f.checkoutStart, 0);
  const totalPurchases = fullCampaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
  const totalRevenue = fullCampaigns.reduce((s, c) => s + (c.totalRevenue || 0), 0);
  const totalSpend = fullCampaigns.reduce((s, c) => s + (c.totalSpend || 0), 0);
  const globalCPA = totalPurchases > 0 ? Math.round(totalSpend / totalPurchases) : 0;

  return (
    <div data-testid="studio-overview">
      <div className="flex items-start justify-between mb-4 gap-3 flex-wrap">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Calendar size={12} className="text-stone-400 shrink-0" />
            <input
              type="date"
              value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
              className="text-[10px] border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300 bg-white"
              data-testid="input-date-from"
            />
            <span className="text-[10px] text-stone-400">–</span>
            <input
              type="date"
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              className="text-[10px] border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300 bg-white"
              data-testid="input-date-to"
            />
            {(dateFrom || dateTo) && (
              <button
                onClick={() => { setDateFrom(""); setDateTo(""); }}
                className="flex items-center gap-1 text-[10px] text-stone-400 hover:text-stone-700 border border-stone-200 px-2 py-1 transition-colors"
                data-testid="button-clear-dates"
                title="Fjern datofilter"
              >
                <X size={9} /> Alle datoer
              </button>
            )}
            {(dateFrom || dateTo) && (
              <span className="text-[9px] text-[#D4AF37] font-medium tracking-wide">FILTRERT</span>
            )}
          </div>
          <div className="flex items-center gap-1 flex-wrap pl-5">
            {(() => {
              const fmt = (d: Date) => d.toISOString().slice(0, 10);
              const today = new Date();
              const d = (n: number) => { const x = new Date(today); x.setDate(today.getDate() - n); return x; };
              const presets = [
                { label: "I dag", from: fmt(today), to: fmt(today) },
                { label: "I går", from: fmt(d(1)), to: fmt(d(1)) },
                { label: "Denne uken", from: fmt((() => { const x = new Date(today); x.setDate(today.getDate() - ((today.getDay() + 6) % 7)); return x; })()), to: fmt(today) },
                { label: "Denne mnd.", from: fmt(new Date(today.getFullYear(), today.getMonth(), 1)), to: fmt(today) },
                { label: "7 dager", from: fmt(d(6)), to: fmt(today) },
                { label: "14 dager", from: fmt(d(13)), to: fmt(today) },
                { label: "30 dager", from: fmt(d(29)), to: fmt(today) },
              ];
              return presets.map(p => {
                const active = dateFrom === p.from && dateTo === p.to;
                return (
                  <button
                    key={p.label}
                    onClick={() => { setDateFrom(p.from); setDateTo(p.to); }}
                    className={`text-[9px] px-2 py-0.5 border transition-colors ${active ? "bg-stone-800 text-white border-stone-800" : "border-stone-200 text-stone-500 hover:border-stone-400 hover:text-stone-700 bg-white"}`}
                    data-testid={`button-preset-${p.label}`}
                  >
                    {p.label}
                  </button>
                );
              });
            })()}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => runSync(false)}
            disabled={syncStatus === "syncing"}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-stone-100 text-stone-700 hover:bg-stone-200 disabled:opacity-50 transition-colors border border-stone-200"
            data-testid="button-sync-performance"
          >
            {syncStatus === "syncing" ? (
              <><Loader2 size={12} className="animate-spin" /> Synkroniserer…</>
            ) : syncStatus === "done" ? (
              <><Check size={12} className="text-emerald-600" /> {syncMessage}</>
            ) : syncStatus === "error" ? (
              <><X size={12} className="text-red-500" /> {syncMessage}</>
            ) : (
              <><TrendingUp size={12} /> Synk salgsdata</>
            )}
          </button>
          <button
            onClick={() => setShowNewCampaign(v => !v)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
            data-testid="button-new-campaign-overview"
          >
            <Plus size={13} /> Ny kampanje
          </button>
        </div>
      </div>

      {showNewCampaign && (
        <div className="border border-stone-200 bg-white p-5 mb-5" data-testid="new-campaign-panel">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-stone-800">Ny kampanje</h3>
            <button onClick={() => setShowNewCampaign(false)} className="text-stone-400 hover:text-stone-600 transition-colors" data-testid="button-close-new-campaign">
              <X size={14} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Kampanjenavn</label>
              <input
                type="text"
                value={newCampaignName}
                onChange={e => setNewCampaignName(e.target.value)}
                placeholder="f.eks. April – Sommer 2025"
                className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
                data-testid="input-new-campaign-name"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Plattform</label>
              <div className="flex flex-wrap gap-1.5">
                {OVERVIEW_PLATFORMS.map(p => (
                  <button
                    key={p.value}
                    onClick={() => setNewCampaignPlatform(p.value)}
                    className={`px-3 py-1.5 text-xs font-medium border transition-colors ${newCampaignPlatform === p.value ? "bg-[#D4AF37] text-[#1C1C1C] border-[#D4AF37]" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"}`}
                    data-testid={`button-platform-${p.value}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mb-4">
            <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Lim inn varianter</label>
            <p className="text-[10px] text-stone-400 mb-2">Format: overskrift på linje 1, URL på linje 2, tom linje mellom varianter. UTM-parametere trekkes ut automatisk.</p>
            <textarea
              value={pasteText}
              onChange={e => handlePasteChange(e.target.value)}
              rows={6}
              placeholder={`Start nå: Rask sommerfarge, sterkere hår og negler\nhttps://betakaroten.plus/?utm_source=vg&utm_medium=native&utm_campaign=april&utm_id=split&utm_content=start\n\nRaskt dyp farge med 20mg betakaroten + vitaminer\nhttps://betakaroten.plus/?utm_source=vg&utm_medium=native&utm_campaign=april&utm_id=lab&utm_content=20mg`}
              className="w-full text-xs font-mono border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
              data-testid="textarea-paste-variants"
            />
          </div>

          {parsedVariants.length > 0 && (
            <div className="mb-4">
              <p className="text-[10px] font-medium text-stone-600 mb-2">{parsedVariants.length} variant{parsedVariants.length !== 1 ? "er" : ""} gjenkjent:</p>
              <div className="space-y-2">
                {parsedVariants.map((v, vi) => (
                  <div key={v.label} className="bg-stone-50 border border-stone-100 px-3 py-2" data-testid={`parsed-variant-${v.label}`}>
                    <div className="flex items-start gap-2 mb-1.5">
                      <span className="font-semibold text-[10px] text-stone-800 shrink-0 mt-0.5">Var. {v.label}</span>
                      <span className="text-[10px] text-stone-600 flex-1 leading-snug">{v.headline}</span>
                      <div className="flex gap-1.5 shrink-0">
                        {v.utmId && <span className="font-mono text-[9px] text-stone-400 bg-stone-100 px-1 py-0.5">id:{v.utmId}</span>}
                        {v.utmContent && <span className="font-mono text-[9px] text-stone-400 bg-stone-100 px-1 py-0.5">ct:{v.utmContent}</span>}
                      </div>
                    </div>
                    <ImageUploader
                      value={v.imageUrl}
                      onChange={url => setParsedVariants(prev => prev.map((p, i) => i === vi ? { ...p, imageUrl: url } : p))}
                      compact
                      schibstedValidation
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-3 mt-3">
                <div>
                  <label className="block text-[10px] text-stone-500 mb-1">utm_source</label>
                  <input
                    type="text"
                    value={utmSource}
                    onChange={e => setUtmSource(e.target.value)}
                    className="w-full text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300"
                    data-testid="input-utm-source"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-stone-500 mb-1">utm_medium</label>
                  <input
                    type="text"
                    value={utmMedium}
                    onChange={e => setUtmMedium(e.target.value)}
                    className="w-full text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300"
                    data-testid="input-utm-medium"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-stone-500 mb-1">utm_campaign</label>
                  <input
                    type="text"
                    value={utmCampaign}
                    onChange={e => setUtmCampaign(e.target.value)}
                    className="w-full text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300"
                    data-testid="input-utm-campaign"
                  />
                </div>
              </div>
            </div>
          )}

          {saveError && <p className="text-xs text-red-500 mb-3">{saveError}</p>}

          <div className="flex items-center gap-3">
            <button
              onClick={handleSaveCampaign}
              disabled={saveStatus === "saving" || !newCampaignName.trim()}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-stone-800 text-white hover:bg-stone-700 disabled:opacity-50 transition-colors"
              data-testid="button-save-campaign"
            >
              {saveStatus === "saving" ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
              {saveStatus === "saving" ? "Lagrer…" : `Lagre kampanje${parsedVariants.length > 0 ? ` (${parsedVariants.length} varianter)` : ""}`}
            </button>
            <button
              onClick={() => setShowNewCampaign(false)}
              className="text-xs text-stone-400 hover:text-stone-600 transition-colors"
              data-testid="button-cancel-new-campaign"
            >
              Avbryt
            </button>
          </div>
        </div>
      )}

      {saveStatus === "saved" && (
        <div className="flex items-center gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs mb-4" data-testid="save-success-banner">
          <Check size={12} /> Kampanje lagret!
        </div>
      )}

      <div className="grid grid-cols-3 md:grid-cols-6 gap-px bg-stone-200 border border-stone-200 mb-6">
        {[
          { label: "Kampanjer", value: String(fullCampaigns.length), icon: <BarChart3 size={13} /> },
          { label: "Klikk", value: totalClicks.toLocaleString("nb-NO"), icon: <MousePointerClick size={13} /> },
          { label: "Legg i kurv", value: totalCheckoutStarts.toLocaleString("nb-NO"), icon: <ShoppingCart size={13} /> },
          { label: "Kjøp", value: String(totalPurchases), icon: <Target size={13} /> },
          { label: "Omsetning", value: totalRevenue > 0 ? `${totalRevenue.toLocaleString("nb-NO")} kr` : "–", icon: <TrendingUp size={13} /> },
          { label: "CPA", value: globalCPA > 0 ? `${globalCPA} kr` : "–", icon: <DollarSign size={13} /> },
        ].map(kpi => (
          <div key={kpi.label} className="bg-white p-3" data-testid={`kpi-overview-${kpi.label}`}>
            <div className="flex items-center gap-1.5 text-stone-400 mb-1">{kpi.icon}<span className="text-[10px]">{kpi.label}</span></div>
            <p className="text-base font-bold text-stone-900">{kpi.value}</p>
          </div>
        ))}
      </div>

      {lastSyncedAt && (
        <p className="text-[10px] text-stone-400 mb-4 -mt-3" data-testid="text-last-synced">
          Siste synkronisert: kl. {lastSyncedAt.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
        </p>
      )}

      {fullCampaigns.length === 0 ? (
        <div className="border border-stone-200 bg-white p-10 text-center">
          <BarChart3 size={36} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm font-medium text-stone-700 mb-1">Ingen kampanjer ennå</p>
          <p className="text-xs text-stone-400 mb-4">Opprett en kampanje direkte her for å starte tracking</p>
          <button
            onClick={() => setShowNewCampaign(true)}
            className="text-xs px-3 py-2 bg-[#D4AF37] text-[#1C1C1C] font-medium hover:bg-[#C4A030] transition-colors"
            data-testid="button-create-first-campaign-overview"
          >
            <Plus size={12} className="inline mr-1" />Opprett første kampanje
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {fullCampaigns.map(c => {
            const funnel = funnelStats.find(f => f.campaignId === c.id);
            const variants = allVariants.filter(v => v.campaignId === c.id);
            const totalClicks = variants.reduce((s, v) => s + (v.clicks || 0), 0);
            const totalImpressions = variants.reduce((s, v) => s + (v.impressions || 0), 0);
            const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(1) : "0";
            const cpa = c.totalConversions > 0 ? Math.round(c.totalSpend / c.totalConversions) : 0;
            const isExpanded = expandedIds.has(c.id);
            const checkoutStart = funnel?.checkoutStart || 0;
            const purchases = funnel?.checkoutComplete || c.totalConversions || 0;
            const funnelMax = Math.max(totalImpressions, totalClicks, checkoutStart, purchases, 1);
            const isAddingVariant = addingVariantCampaignId === c.id;

            return (
              <div key={c.id} className="bg-white border border-stone-200" data-testid={`overview-campaign-${c.id}`}>
                <div className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex items-center gap-1.5 pt-0.5 shrink-0">
                      <span className={`inline-block w-2 h-2 ${STATUS_DOT[c.status] || "bg-stone-300"}`} />
                      <span className="text-[10px] text-stone-500">{PLATFORM_BADGE[c.platform] || c.platform}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-stone-800 truncate">{c.name}</p>
                      <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                        {[
                          { icon: <Eye size={10} />, val: totalImpressions > 0 ? totalImpressions.toLocaleString("nb-NO") : "–", tip: "Imp." },
                          { icon: <MousePointerClick size={10} />, val: totalClicks > 0 ? totalClicks.toLocaleString("nb-NO") : "–", tip: "Klikk" },
                          { icon: <Percent size={10} />, val: `${ctr}%`, tip: "CTR" },
                          { icon: <ShoppingCart size={10} />, val: checkoutStart > 0 ? String(checkoutStart) : "–", tip: "Kurv" },
                          { icon: <Target size={10} />, val: purchases > 0 ? String(purchases) : "–", tip: "Kjøp" },
                          { icon: <TrendingUp size={10} />, val: c.totalRevenue > 0 ? `${c.totalRevenue.toLocaleString("nb-NO")} kr` : "–", tip: "Omsetn." },
                          { icon: <DollarSign size={10} />, val: cpa > 0 ? `${cpa} kr` : "–", tip: "CPA" },
                        ].map(m => (
                          <span key={m.tip} className="flex items-center gap-1 text-[10px] text-stone-500">
                            {m.icon}
                            <span className="text-stone-400">{m.tip}</span>
                            <span className="font-medium text-stone-700">{m.val}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      onClick={() => toggleExpand(c.id)}
                      className="shrink-0 p-1 hover:bg-stone-100 transition-colors"
                      data-testid={`button-expand-${c.id}`}
                    >
                      <ChevronDown size={14} className={`text-stone-400 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center gap-1">
                    {[
                      { label: "Imp.", val: totalImpressions, color: "bg-stone-300" },
                      { label: "Klikk", val: totalClicks, color: "bg-stone-500" },
                      { label: "Kurv", val: checkoutStart, color: "bg-[#D4AF37]" },
                      { label: "Kjøp", val: purchases, color: "bg-green-500" },
                    ].map((f, fi, arr) => (
                      <div key={f.label} className="flex items-center gap-1">
                        <div className="relative h-2 overflow-hidden" style={{ width: `${Math.max(12, Math.round((f.val / funnelMax) * 80))}px` }}>
                          <div className={`h-full w-full ${f.color}`} />
                        </div>
                        <span className="text-[9px] text-stone-400">{f.label}</span>
                        {fi < arr.length - 1 && <ArrowRight size={8} className="text-stone-300" />}
                      </div>
                    ))}
                  </div>
                </div>

                {isExpanded && (
                  <>
                    {variants.length > 0 && (
                      <div className="border-t border-stone-100">
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-stone-50 border-b border-stone-100">
                                <th className="text-left text-[9px] font-medium text-stone-500 px-4 py-2 w-16">Bilde</th>
                                <th className="text-left text-[9px] font-medium text-stone-500 py-2">Variant</th>
                                <th className="text-left text-[9px] font-medium text-stone-500 py-2">utm_id</th>
                                <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Imp.</th>
                                <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Klikk</th>
                                <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">CTR</th>
                                <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Konv.</th>
                                <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Omsetn.</th>
                                <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Status</th>
                                <th className="py-2 pr-4" />
                              </tr>
                            </thead>
                            <tbody>
                              {[...variants].sort((a, b) => (b.conversions || 0) - (a.conversions || 0)).flatMap((v, vi) => {
                                const vCtr = v.impressions > 0 ? ((v.clicks / v.impressions) * 100).toFixed(1) : "0";
                                const isWinner = vi === 0 && v.conversions > 0;
                                const isLoading = updatingVariant === v.id;
                                const isPreviewing = previewVariantId === v.id;
                                const rows = [
                                  <tr key={v.id} className={`border-b border-stone-50 ${isWinner ? "bg-[#D4AF37]/5" : ""}`}>
                                    <td className="px-4 py-1.5 w-16">
                                      {v.imageUrl
                                        ? <img src={v.imageUrl} className="h-10 w-16 object-cover border border-stone-200" alt="" />
                                        : <div className="h-10 w-16 bg-stone-100 border border-stone-200 flex items-center justify-center"><span className="text-[8px] text-stone-300">–</span></div>
                                      }
                                    </td>
                                    <td className="py-2 pr-3">
                                      <div className="flex items-center gap-1">
                                        <span className="font-semibold text-stone-700">Var. {v.variantLabel}</span>
                                        {isWinner && <Star size={9} fill="#D4AF37" className="text-[#D4AF37]" />}
                                      </div>
                                      {v.headline && <p className="text-[9px] text-stone-400 truncate max-w-[130px]">{v.headline}</p>}
                                    </td>
                                    <td className="py-2 pr-3">
                                      <span className="font-mono text-[9px] text-stone-500">{v.utmId || "–"}</span>
                                    </td>
                                    <td className="text-right py-2 pr-3 text-stone-600">{v.impressions > 0 ? v.impressions.toLocaleString("nb-NO") : "–"}</td>
                                    <td className="text-right py-2 pr-3 text-stone-600">{v.clicks > 0 ? v.clicks.toLocaleString("nb-NO") : "–"}</td>
                                    <td className="text-right py-2 pr-3 text-stone-500">{vCtr}%</td>
                                    <td className="text-right py-2 pr-3 text-stone-600">{v.conversions || "–"}</td>
                                    <td className="text-right py-2 pr-3 text-stone-600">{v.revenue > 0 ? `${v.revenue.toLocaleString("nb-NO")} kr` : "–"}</td>
                                    <td className="text-right py-2 pr-3">
                                      <span className={`text-[9px] px-1.5 py-0.5 ${v.status === "active" ? "bg-green-50 text-green-700" : v.status === "paused" ? "bg-stone-100 text-stone-500" : v.status === "scaling" ? "bg-[#D4AF37]/10 text-[#C4A030]" : "bg-stone-50 text-stone-400"}`}>
                                        {v.status === "active" ? "Aktiv" : v.status === "paused" ? "Pauset" : v.status === "scaling" ? "↑ Eskaler" : v.status}
                                      </span>
                                    </td>
                                    <td className="py-2 pr-4">
                                      <div className="flex items-center gap-1 justify-end">
                                        <button
                                          onClick={() => setPreviewVariantId(isPreviewing ? null : v.id)}
                                          className={`text-[9px] px-1.5 py-0.5 border transition-colors ${isPreviewing ? "border-stone-400 bg-stone-100 text-stone-700" : "border-stone-200 text-stone-400 hover:border-stone-400 hover:text-stone-600"}`}
                                          title="Vis VG native forhåndsvisning"
                                          data-testid={`button-preview-${v.id}`}
                                        >
                                          {isPreviewing ? <EyeOff size={8} className="inline" /> : <Eye size={8} className="inline" />}
                                        </button>
                                        {v.status === "paused" ? (
                                          <button onClick={() => updateVariantStatus(v.id, "active")} disabled={isLoading} className="text-[9px] px-1.5 py-0.5 bg-stone-800 text-white disabled:opacity-40">
                                            {isLoading ? "…" : <Play size={8} className="inline" />}
                                          </button>
                                        ) : (
                                          <button onClick={() => updateVariantStatus(v.id, "paused")} disabled={isLoading} className="text-[9px] px-1.5 py-0.5 border border-stone-200 text-stone-500 hover:border-red-200 hover:text-red-500 disabled:opacity-40">
                                            {isLoading ? "…" : <PauseCircle size={8} className="inline" />}
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                ];
                                if (isPreviewing) {
                                  rows.push(
                                    <tr key={`${v.id}-preview`}>
                                      <td colSpan={10} className="px-4 py-4 bg-stone-50 border-b border-stone-100">
                                        <div className="flex items-start gap-6">
                                          <VGNativePreview imageUrl={v.imageUrl} headline={v.headline} />
                                          <div className="flex-1 min-w-0 pt-1">
                                            <p className="text-[10px] font-semibold text-stone-600 uppercase tracking-wide mb-2">VG Native — Forhåndsvisning</p>
                                            <p className="text-[10px] text-stone-400 mb-3">Slik vil annonsen se ut i Schibsted sitt native-nettverk.</p>
                                            {!v.imageUrl && (
                                              <p className="text-[10px] text-amber-600 bg-amber-50 px-2 py-1.5 border border-amber-200">
                                                Ingen bilde tilknyttet — legg til bilde via «Legg til variant»-skjemaet.
                                              </p>
                                            )}
                                          </div>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                }
                                return rows;
                              })}
                            </tbody>
                          </table>
                        </div>
                        <div className="px-4 py-2 border-t border-stone-50">
                          {isAddingVariant ? (
                            <AddVariantInline
                              campaignId={c.id}
                              existingCount={variants.length}
                              onDone={() => setAddingVariantCampaignId(null)}
                            />
                          ) : (
                            <button
                              onClick={() => setAddingVariantCampaignId(c.id)}
                              className="flex items-center gap-1 text-[10px] text-stone-500 hover:text-stone-800 transition-colors py-1"
                              data-testid={`button-add-variant-${c.id}`}
                            >
                              <Plus size={11} /> Legg til variant
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {variants.length === 0 && (
                      <div className="border-t border-stone-100">
                        {isAddingVariant ? (
                          <AddVariantInline
                            campaignId={c.id}
                            existingCount={0}
                            onDone={() => setAddingVariantCampaignId(null)}
                          />
                        ) : (
                          <div className="px-4 py-3 flex items-center justify-between">
                            <p className="text-[10px] text-stone-400">Ingen varianter ennå</p>
                            <button
                              onClick={() => setAddingVariantCampaignId(c.id)}
                              className="flex items-center gap-1 text-[10px] text-[#D4AF37] hover:text-[#C4A030] transition-colors"
                              data-testid={`button-add-variant-empty-${c.id}`}
                            >
                              <Plus size={11} /> Legg til variant
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

