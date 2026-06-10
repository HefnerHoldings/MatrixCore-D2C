import { useState, useCallback, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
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
import type {
  Step, AngleFormState, AdAngle, GeneratedVariant, GeneratedImage, Campaign, AdCreativeStudioTabProps,
  MediaMode, VideoSettings, GeneratedVideo,
} from "./AdCreativeStudioTab-types";
import { Step1Vinklinger, Step2Kopi, Step3Grafikk, Step4Preview } from "./AdCreativeStudioTab-steps";
import { ProjectOverview } from "./AdCreativeStudioTab-projects";
import { StudioOverview } from "./AdCreativeStudioTab-overview";

const STEPS: { label: string; key: string; icon: React.ReactNode }[] = [
  { label: "Vinklinger", key: "step1", icon: <Sparkles size={14} /> },
  { label: "Kopi", key: "step2", icon: <FileText size={14} /> },
  { label: "Grafikk", key: "step3", icon: <ImageIcon size={14} /> },
  { label: "Preview", key: "step4", icon: <Eye size={14} /> },
];

export default function AdCreativeStudioTab({ onBack }: AdCreativeStudioTabProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"oversikt" | "studio" | "prosjekter">("oversikt");
  const [step, setStep] = useState<Step>(1);

  const [angleForm, setAngleForm] = useState<AngleFormState>({
    productContext: "Ditt Produkt er et norsk premium betakarotentilskudd med betakaroten (20mg), kollagen (300mg), vitamin C, E, sink og biotin. Gir naturlig gyllen glød innenfra.",
    targetAudience: "Norske kvinner 25–55 år som ønsker naturlig solbrun glød uten sol/solarium",
    seasonOrSituation: "",
    campaignGoal: "Øke salg og merkevarebevissthet",
  });
  const [angles, setAngles] = useState<AdAngle[]>([]);
  const [selectedAngle, setSelectedAngle] = useState<AdAngle | null>(null);
  const [anglesLoading, setAnglesLoading] = useState(false);
  const [anglesError, setAnglesError] = useState("");

  const [selectedPlatform, setSelectedPlatform] = useState<Platform>("facebook");
  const [copyObjective, setCopyObjective] = useState("Øke salg av Ditt Produkt");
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

  const [mediaMode, setMediaMode] = useState<MediaMode>("image");
  const [videoSettings, setVideoSettings] = useState<VideoSettings>({
    template: "ken-burns",
    format: "9:16",
    duration: 6,
  });
  const [generatedVideo, setGeneratedVideo] = useState<GeneratedVideo | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState("");
  const [videoProgress, setVideoProgress] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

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

  const generateVideo = useCallback(async () => {
    const imageUrl = selectedImage?.imageUrl || generatedImages[0]?.imageUrl;
    if (!imageUrl) return;
    setVideoLoading(true);
    setVideoError("");
    setVideoProgress("Starter videorendering…");
    setGeneratedVideo(null);

    try {
      const templateIdMap: Record<VideoSettings["template"], "product-hero" | "story-ad"> = {
        "ken-burns": "product-hero",
        "story-ad": "story-ad",
        "product-hero": "product-hero",
      };

      const zoomDirection = videoSettings.template === "ken-burns" ? "in" as const : "out" as const;

      const res = await apiRequest<{ jobId: string; status: string }>("/api/admin/studio/render-video", {
        method: "POST",
        body: JSON.stringify({
          templateId: templateIdMap[videoSettings.template],
          format: videoSettings.format,
          durationSec: videoSettings.duration,
          props: {
            imageUrl,
            headline: (selectedVariant as GeneratedVariant | null)?.headline || "",
            hookText: selectedAngle?.hook || "",
            ctaText: (selectedVariant as GeneratedVariant | null)?.callToAction || "",
            zoomDirection,
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      if (!res.jobId) throw new Error("Ingen jobb-ID mottatt");

      setVideoProgress("Rendrer video…");

      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try {
          const status = await apiRequest<{
            id: string; status: string; outputUrl?: string | null; outputPath?: string | null; error?: string | null;
          }>(`/api/admin/studio/render-status/${res.jobId}`, { method: "GET" });

          if (status.status === "completed" && status.outputUrl) {
            if (pollRef.current) clearInterval(pollRef.current);
            setGeneratedVideo({
              videoUrl: status.outputUrl,
              videoPath: status.outputPath || "",
              jobId: res.jobId,
              template: videoSettings.template,
              format: videoSettings.format,
              duration: videoSettings.duration,
            });
            setVideoLoading(false);
            setVideoProgress("");
          } else if (status.status === "failed") {
            if (pollRef.current) clearInterval(pollRef.current);
            setVideoError(status.error || "Videorenderingen feilet");
            setVideoLoading(false);
            setVideoProgress("");
          } else {
            setVideoProgress("Rendrer video…");
          }
        } catch {
          if (pollRef.current) clearInterval(pollRef.current);
          setVideoError("Kunne ikke sjekke render-status");
          setVideoLoading(false);
          setVideoProgress("");
        }
      }, 3000);
    } catch (e) {
      setVideoError(e instanceof Error ? e.message : "Kunne ikke starte videogenerering");
      setVideoLoading(false);
      setVideoProgress("");
    }
  }, [selectedImage, generatedImages, selectedAngle, selectedVariant, videoSettings]);

  const saveToCampaign = useCallback(async () => {
    if (!selectedCampaignId || !selectedVariant) return;
    setSaveStatus("saving");
    const isVideo = mediaMode === "video" && generatedVideo;
    try {
      const creative = await apiRequest<{ id: string; [key: string]: unknown }>("/api/admin/ads/creatives", {
        method: "POST",
        body: JSON.stringify({
          campaignId: selectedCampaignId,
          name: `Annonsestudio — ${selectedAngle?.type || "kreativ"}${isVideo ? " (Video)" : ""}`,
          primaryText: selectedVariant.primaryText,
          headline: selectedVariant.headline,
          description: selectedVariant.description,
          callToAction: selectedVariant.callToAction || "SHOP_NOW",
          imageUrl: isVideo ? generatedVideo.videoUrl : (selectedImage?.imageUrl || null),
          imagePath: isVideo ? generatedVideo.videoPath : (selectedImage?.imagePath || null),
          aiGenerated: true,
          generationContext: {
            angle: selectedAngle,
            platform: selectedPlatform,
            ...(isVideo ? {
              mediaType: "video",
              videoTemplate: generatedVideo.template,
              videoFormat: generatedVideo.format,
              videoDuration: generatedVideo.duration,
            } : {}),
          },
        }),
        headers: { "Content-Type": "application/json" },
      });
      if (creative?.id) {
        await apiRequest("/api/admin/ads/variants", {
          method: "POST",
          body: JSON.stringify({
            creativeId: creative.id,
            campaignId: selectedCampaignId,
            variantLabel: isVideo ? "Studio-Video-A" : "Studio-A",
            primaryText: selectedVariant.primaryText,
            headline: selectedVariant.headline,
            description: selectedVariant.description,
            callToAction: selectedVariant.callToAction || "SHOP_NOW",
            imageUrl: isVideo ? generatedVideo.videoUrl : (selectedImage?.imageUrl || null),
            imagePath: isVideo ? generatedVideo.videoPath : (selectedImage?.imagePath || null),
            adFormat: isVideo ? "video" : "image",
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
  }, [selectedCampaignId, selectedVariant, selectedImage, selectedAngle, selectedPlatform, mediaMode, generatedVideo]);

  const previewData: AdPreviewData = {
    headline: selectedVariant?.headline || "",
    primaryText: selectedVariant?.primaryText || "",
    description: selectedVariant?.description || "",
    imageUrl: selectedImage?.imageUrl || "",
    videoUrl: generatedVideo?.videoUrl || "",
    callToAction: selectedVariant?.callToAction,
  };

  const canGoToStep2 = !!selectedAngle;
  const canGoToStep3 = !!selectedVariant;

  return (
    <div data-testid="panel-ad-creative-studio">
      <FullScreenHeader
        title={t("adCreative.title", "Annonsestudio")}
        icon={<Wand2 size={16} />}
        onBack={onBack}
      />

      <div className="flex items-center gap-1 mb-5">
        <button
          onClick={() => setMode("oversikt")}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border transition-colors ${mode === "oversikt" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"}`}
          data-testid="button-mode-oversikt"
        >
          <BarChart3 size={12} /> {t("adCreative.modes.overview", "Oversikt")}
        </button>
        <button
          onClick={() => setMode("prosjekter")}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border transition-colors ${mode === "prosjekter" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"}`}
          data-testid="button-mode-prosjekter"
        >
          <FileText size={12} /> {t("adCreative.modes.projects", "Prosjekter")}
        </button>
        <button
          onClick={() => setMode("studio")}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border transition-colors ${mode === "studio" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"}`}
          data-testid="button-mode-studio"
        >
          <Wand2 size={12} /> {t("adCreative.modes.studio", "Studio")}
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
                  {isDone ? <Check size={12} className="text-[#D4AF37]" /> : s.icon}
                  <span className="hidden sm:inline">{t(`adCreative.steps.${s.key}.label`, s.label)}</span>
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
              mediaMode={mediaMode}
              onMediaModeChange={setMediaMode}
              videoSettings={videoSettings}
              onVideoSettingsChange={setVideoSettings}
              generatedVideo={generatedVideo}
              videoLoading={videoLoading}
              videoError={videoError}
              videoProgress={videoProgress}
              onGenerateVideo={generateVideo}
              selectedVariant={selectedVariant as GeneratedVariant | null}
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
              mediaMode={mediaMode}
              generatedVideo={generatedVideo}
            />
          )}
        </>
      )}
    </div>
  );
}
