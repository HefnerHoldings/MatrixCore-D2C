import { useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Sparkles, Check,
  Image as ImageIcon, Eye, Wand2, FileText,
  BarChart3,
} from "lucide-react";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import type { Platform, PlatformCopyData } from "./PlatformCopyEditor";
import type { PreviewPlatform, AdPreviewData } from "./AdPreviewMockup";
import type { Step, AngleFormState, AdAngle, GeneratedVariant, GeneratedImage, Campaign, AdCreativeStudioTabProps } from "./AdCreativeStudioTab-types";
import { Step1Vinklinger, Step2Kopi, Step3Grafikk, Step4Preview } from "./AdCreativeStudioTab-steps";
import { ProjectOverview } from "./AdCreativeStudioTab-projects";
import { StudioOverview } from "./AdCreativeStudioTab-overview";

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
