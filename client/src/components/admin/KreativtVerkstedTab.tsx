import { useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/admin-utils";
import { Check, Palette } from "lucide-react";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import {
  type Step, type BriefData, type AngleData, type VariantContent,
  type ProductionAsset, type VariantReview, type Campaign,
  type KreativtVerkstedTabProps,
  STEPS, CHAR_LIMITS,
} from "./KreativtVerkstedTab-types";
import {
  Step1Brief, Step2Vinkler, Step3Innhold, Step4Produksjon, Step5Review,
} from "./KreativtVerkstedTab-steps";

const HOOK_CATEGORY_EMOJI: Record<string, string> = {
  education: "🔬",
  social_proof: "👥",
  problem_solution: "💡",
  fear_of_missing_out: "⏰",
  ugc: "📱",
  emotional: "❤️",
  aspiration: "✨",
  news: "📢",
};

export default function KreativtVerkstedTab({ onBack, briefData }: KreativtVerkstedTabProps) {
  const { t } = useTranslation();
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
      preferredEngine: "auto",
      qualityGateEnabled: true,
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
      const res = await apiRequest<{ angles: Array<{
        id: string; title: string; hook: string; hookCategory: string;
        trigger: string; summary: string; recommendedPlatform: string;
        score: number; audienceMatch: string;
      }> }>("/api/admin/creative-intelligence/angles", {
        method: "POST",
        body: JSON.stringify({
          objective: brief.campaignName,
          targetAudience: brief.targetAudience,
          message: brief.message,
          tone: brief.tone,
          platforms: brief.platforms,
        }),
        headers: { "Content-Type": "application/json" },
      });
      const mapped: AngleData[] = (res.angles || []).map((a) => ({
        id: a.id,
        hook: a.hook,
        description: `${a.summary} — Score: ${a.score}/10`,
        emoji: HOOK_CATEGORY_EMOJI[a.hookCategory] || "✨",
        recommendedPlatforms: [a.recommendedPlatform],
        title: a.title,
        hookCategory: a.hookCategory,
        trigger: a.trigger,
        summary: a.summary,
        score: a.score,
        audienceMatch: a.audienceMatch,
      }));
      setAngles(mapped);
      setSelectedAngleIds(new Set());
    } catch (e) {
      setAnglesError(e instanceof Error ? e.message : t("kreativtVerksted.errors.couldNotGenerateAngles", "Kunne ikke generere vinkler"));
    } finally {
      setAnglesLoading(false);
    }
  }, [brief, t]);

  const generateContent = useCallback(async () => {
    setContentLoading(true);
    const selectedAngles = angles.filter(a => selectedAngleIds.has(a.id));

    try {
      const contents: VariantContent[] = [];

      for (const angle of selectedAngles) {
        try {
          const res = await apiRequest<{ copySet: {
            angleId: string; angleName: string;
            platformCopies: Array<{ platform: string; fields: Record<string, string> }>;
          } }>("/api/admin/creative-intelligence/copy", {
            method: "POST",
            body: JSON.stringify({
              angle: {
                id: angle.id,
                title: angle.title || angle.hook.substring(0, 40),
                hook: angle.hook,
                hookCategory: angle.hookCategory || "education",
                trigger: angle.trigger || "",
                summary: angle.summary || angle.description,
                recommendedPlatform: angle.recommendedPlatforms[0] || "Meta",
                score: angle.score || 5,
                audienceMatch: angle.audienceMatch || "",
              },
              platforms: brief.platforms,
              tone: brief.tone,
              funnelStage: ["education", "news"].includes(angle.hookCategory || "") ? "cold" :
                           ["social_proof", "aspiration", "ugc"].includes(angle.hookCategory || "") ? "warm" : "hot",
            }),
            headers: { "Content-Type": "application/json" },
          });

          const platformTexts = brief.platforms.map(p => {
            const pc = res.copySet.platformCopies.find(c => c.platform === p);
            const combinedText = pc ? Object.values(pc.fields).join('\n\n') : '';
            return {
              platform: p,
              text: combinedText || `${angle.hook}\n\nPerfekt for ${brief.targetAudience}. ${brief.message}`,
              charLimit: CHAR_LIMITS[p] || 125,
            };
          });

          contents.push({
            angleId: angle.id,
            angleName: angle.title || angle.hook,
            platformTexts,
            visualDirection: {
              imageStyle: "product",
              sceneDescription: "",
              productAngle: "front",
            },
          });
        } catch {
          contents.push({
            angleId: angle.id,
            angleName: angle.title || angle.hook,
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
          });
        }
      }

      setVariantContents(contents);
      setActiveVariantTab(0);
      setActivePlatformTab(0);
    } catch {
      const contents: VariantContent[] = selectedAngles.map((angle) => ({
        angleId: angle.id,
        angleName: angle.title || angle.hook,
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
    } finally {
      setContentLoading(false);
    }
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
            runReviewChecks();
          }
        }, (si + 1) * 1200 + idx * 800);
      });
    });

    setVariantReviews(variantContents.map((_, vi) => ({ variantIndex: vi, status: "pending" })));
  }, [variantContents, brief.mediaType]);

  const runReviewChecks = useCallback(async () => {
    const updatedReviews: VariantReview[] = [];

    for (let vi = 0; vi < variantContents.length; vi++) {
      const vc = variantContents[vi];
      const angle = angles.find(a => a.id === vc.angleId);
      const texts: Record<string, string> = {};
      for (const pt of vc.platformTexts) {
        texts[pt.platform] = pt.text;
      }

      let complianceResult: VariantReview['complianceResult'] = undefined;
      let criticResult: VariantReview['criticResult'] = undefined;
      let creativeDna: VariantReview['creativeDna'] = undefined;

      try {
        const compRes = await apiRequest<{ compliance: VariantReview['complianceResult'] }>("/api/admin/creative-intelligence/compliance", {
          method: "POST",
          body: JSON.stringify({ texts, platform: brief.platforms[0] || "meta" }),
          headers: { "Content-Type": "application/json" },
        });
        complianceResult = compRes.compliance;
      } catch {
        complianceResult = undefined;
      }

      try {
        const critRes = await apiRequest<{ critic: VariantReview['criticResult'] }>("/api/admin/creative-intelligence/critic", {
          method: "POST",
          body: JSON.stringify({
            texts,
            angle: {
              hookCategory: angle?.hookCategory || "education",
              trigger: angle?.trigger || "",
              title: angle?.title || vc.angleName,
            },
            funnelStage: ["education", "news"].includes(angle?.hookCategory || "") ? "cold" :
                         ["social_proof", "aspiration", "ugc"].includes(angle?.hookCategory || "") ? "warm" : "hot",
            platform: brief.platforms[0] || "meta",
          }),
          headers: { "Content-Type": "application/json" },
        });
        criticResult = critRes.critic;
      } catch {
        criticResult = undefined;
      }

      if (complianceResult && criticResult) {
        const funnelStage = ["education", "news"].includes(angle?.hookCategory || "") ? "cold" :
                            ["social_proof", "aspiration", "ugc"].includes(angle?.hookCategory || "") ? "warm" : "hot";

        creativeDna = {
          hookCategory: angle?.hookCategory || "education",
          trigger: angle?.trigger || "",
          format: brief.mediaType === "video" ? "video" : "image",
          tone: brief.tone,
          funnelStage,
          ctaType: /kjøp|bestill|siste sjanse|nå/i.test(Object.values(texts).join(' ')) ? "hard" as const : "soft" as const,
          platform: brief.platforms[0] || "meta",
          angleId: vc.angleId,
          complianceScore: complianceResult.complianceScore,
          criticScore: criticResult.overallScore,
        };
      }

      updatedReviews.push({
        variantIndex: vi,
        status: "pending",
        complianceResult,
        criticResult,
        creativeDna,
      });
    }

    setVariantReviews(updatedReviews);
  }, [variantContents, angles, brief]);

  const handleSaveToCampaign = useCallback(async () => {
    if (!selectedCampaignId) return;

    const nonRejected = variantReviews.filter(vr => vr.status !== "rejected");
    const missingDna = nonRejected.some(vr => !vr.creativeDna);
    const missingCompliance = nonRejected.some(vr => !vr.complianceResult);
    const missingCritic = nonRejected.some(vr => !vr.criticResult);
    if (missingDna || missingCompliance || missingCritic) {
      setSaveStatus("error");
      setTimeout(() => setSaveStatus("idle"), 3000);
      return;
    }

    const hasBlockedCompliance = nonRejected.some(
      vr => vr.complianceResult && !vr.complianceResult.passed
    );
    if (hasBlockedCompliance) {
      setSaveStatus("error");
      setTimeout(() => setSaveStatus("idle"), 3000);
      return;
    }

    setSaveStatus("saving");
    try {
      for (let i = 0; i < variantContents.length; i++) {
        const vc = variantContents[i];
        const review = variantReviews[i];
        if (review?.status === "rejected") continue;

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
            generationContext: {
              brief,
              angle: vc.angleId,
              creativeDna: review?.creativeDna,
              complianceScore: review?.complianceResult?.complianceScore,
              criticScore: review?.criticResult?.overallScore,
            },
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
  }, [selectedCampaignId, variantContents, variantReviews, brief]);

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
        title={t("kreativtVerksted.title", "Kreativt Verksted")}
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
              {isDone ? <Check size={12} className="text-[#D4AF37]" /> : s.icon}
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
