import React from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronRight, ChevronLeft, Check, Download,
  Image as ImageIcon, Wand2, Loader2, Plus,
  X, RefreshCw, ThumbsUp, ThumbsDown, Play,
  Film, Camera, Pencil, Package,
} from "lucide-react";
import { AdPreviewMockup, type AdPreviewData } from "./AdPreviewMockup";
import {
  type VariantContent, type ProductionAsset,
  type VariantReview, type Campaign,
  PREVIEW_PLATFORM_MAP,
} from "./KreativtVerkstedTab-types";

export function Step4Produksjon({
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
  const { t } = useTranslation();

  const mediaLabel =
    mediaType === "video" ? t("kreativtVerksted.production.mediaVideo", "video") :
    mediaType === "both" ? t("kreativtVerksted.production.mediaBoth", "bilder og video") :
    t("kreativtVerksted.production.mediaImages", "bilder");

  return (
    <div data-testid="step-produksjon">
      {assets.length === 0 && (
        <div className="text-center py-12 border border-stone-200 bg-white mb-4">
          <Camera size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm font-medium text-stone-700 mb-2">
            {t("kreativtVerksted.production.readyTitle", "Klar til å produsere")}
          </p>
          <p className="text-xs text-stone-400 mb-4">
            {t("kreativtVerksted.production.readyDesc", "AI genererer {{media}} for {{count}} variant(er)", {
              media: mediaLabel,
              count: variantContents.length,
            })}
          </p>
          <button
            onClick={onStart}
            className="flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] text-[#1C1C1C] text-sm font-medium hover:bg-[#C4A030] transition-colors mx-auto"
            data-testid="button-start-production"
          >
            <Wand2 size={14} /> {t("kreativtVerksted.production.startBtn", "Start produksjon")}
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
                    <span className="text-xs font-semibold text-stone-700">
                      {t("kreativtVerksted.common.variant", "Variant")} {String.fromCharCode(65 + vi)}
                    </span>
                    <span className="text-[10px] text-stone-400 ml-2">{vc.angleName.substring(0, 50)}</span>
                  </div>
                  {variantAssets.every(a => a.status === "done") && (
                    <span className="text-[10px] text-[#D4AF37] flex items-center gap-1">
                      <Check size={10} /> {t("kreativtVerksted.production.done", "Ferdig")}
                    </span>
                  )}
                </div>
                <div className="p-4">
                  {variantAssets.map((asset, ai) => (
                    <div key={ai} className="mb-3 last:mb-0">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] font-medium text-stone-600 uppercase tracking-wide">
                          {asset.type === "image"
                            ? t("kreativtVerksted.production.image", "Bilde")
                            : t("kreativtVerksted.production.video", "Video")}
                        </span>
                        <span className="text-[10px] text-stone-400">
                          {asset.status === "generating"
                            ? `${asset.progress}%`
                            : asset.status === "done"
                              ? t("kreativtVerksted.production.done", "Ferdig")
                              : asset.status}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-stone-100 mb-3">
                        <div
                          className={`h-full transition-all duration-500 ${
                            asset.status === "done" ? "bg-[#D4AF37]" : asset.status === "error" ? "bg-stone-500" : "bg-[#D4AF37]"
                          }`}
                          style={{ width: `${asset.progress}%` }}
                        />
                      </div>

                      {asset.type === "image" && (
                        <div className="flex items-center gap-2">
                          {[
                            { label: t("kreativtVerksted.production.scene", "Scene"), url: asset.sceneUrl },
                            { label: t("kreativtVerksted.production.composite", "Kompositt"), url: asset.compositeUrl },
                            { label: t("kreativtVerksted.production.done", "Ferdig"), url: asset.finalUrl },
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
                                <Pencil size={9} /> {t("kreativtVerksted.production.edit", "Rediger")}
                              </button>
                              <button
                                className="flex items-center gap-1 px-2 py-1 text-[10px] text-stone-500 hover:text-stone-700 border border-stone-200 hover:border-stone-300 transition-colors"
                                data-testid={`button-regenerate-${vi}-${ai}`}
                              >
                                <RefreshCw size={9} /> {t("kreativtVerksted.production.regenerate", "Regenerér")}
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
                            <p className="text-[10px] text-stone-500">
                              {t("kreativtVerksted.production.template", "Mal")}: {asset.videoTemplateId}
                            </p>
                            <p className="text-[10px] text-stone-400">
                              {asset.status === "done"
                                ? t("kreativtVerksted.production.readyForPreview", "Klar for forhåndsvisning")
                                : t("kreativtVerksted.production.generating", "Genererer…")}
                            </p>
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
        <div className="flex items-center gap-2 p-3 bg-stone-50 border border-stone-200 text-xs text-stone-600 mb-4">
          <Loader2 size={14} className="animate-spin" />
          {t("kreativtVerksted.production.running", "Produksjon pågår — vennligst vent…")}
        </div>
      )}

      <div className="flex items-center justify-between mt-4">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors"
          data-testid="button-back-step3"
        >
          <ChevronLeft size={14} /> {t("kreativtVerksted.common.back", "Tilbake")}
        </button>
        <button
          onClick={onNext}
          disabled={running || !assets.some(a => a.status === "done")}
          className="flex items-center gap-2 px-4 py-2 bg-stone-800 text-white text-sm font-medium hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-next-step5"
        >
          {t("kreativtVerksted.production.nextStep", "Neste: Review")} <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

export function Step5Review({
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
  const { t } = useTranslation();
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
          <label className="text-[11px] font-medium text-stone-600 uppercase tracking-wide">
            {t("kreativtVerksted.review.platformMockup", "Plattform-mockup:")}
          </label>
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
            <Download size={12} /> {t("kreativtVerksted.review.downloadAll", "Last ned alle (ZIP)")}
          </button>
          <button
            onClick={() => setSaveCampaignOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
            data-testid="button-save-to-campaign"
          >
            <Package size={12} /> {t("kreativtVerksted.review.saveToCampaign", "Lagre til kampanje")}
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
                review?.status === "approved" ? "border-stone-300 ring-1 ring-stone-200" :
                review?.status === "rejected" ? "border-stone-300 ring-1 ring-stone-100 opacity-60" :
                "border-stone-200"
              }`}
              data-testid={`review-variant-${vi}`}
            >
              <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between">
                <span className="text-xs font-semibold text-stone-700">
                  {t("kreativtVerksted.common.variant", "Variant")} {String.fromCharCode(65 + vi)}
                </span>
                {review?.status === "approved" && (
                  <span className="text-[10px] text-[#D4AF37] flex items-center gap-1">
                    <ThumbsUp size={10} /> {t("kreativtVerksted.review.approved", "Godkjent")}
                  </span>
                )}
                {review?.status === "rejected" && (
                  <span className="text-[10px] text-stone-500 flex items-center gap-1">
                    <ThumbsDown size={10} /> {t("kreativtVerksted.review.rejected", "Avvist")}
                  </span>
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
                        ? "bg-stone-50 text-stone-700 border-stone-300"
                        : "bg-white text-stone-500 border-stone-200 hover:border-stone-300 hover:text-[#D4AF37]"
                    }`}
                    data-testid={`button-approve-${vi}`}
                  >
                    <ThumbsUp size={10} /> {t("kreativtVerksted.review.approve", "Godkjenn")}
                  </button>
                  <button
                    onClick={() => setVariantReviews(prev =>
                      prev.map(r => r.variantIndex === vi ? { ...r, status: "rejected" } : r)
                    )}
                    className={`flex items-center gap-1 px-3 py-1.5 text-[10px] font-medium border transition-colors ${
                      review?.status === "rejected"
                        ? "bg-stone-50 text-stone-500 border-stone-300"
                        : "bg-white text-stone-500 border-stone-200 hover:border-stone-300 hover:text-stone-500"
                    }`}
                    data-testid={`button-reject-${vi}`}
                  >
                    <ThumbsDown size={10} /> {t("kreativtVerksted.review.reject", "Avvis")}
                  </button>
                  <button
                    className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-medium text-stone-500 border border-stone-200 hover:border-stone-300 transition-colors"
                    data-testid={`button-regenerate-review-${vi}`}
                  >
                    <RefreshCw size={10} /> {t("kreativtVerksted.review.regenerate", "Regenerér")}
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
            <h3 className="text-sm font-semibold text-stone-800">
              {t("kreativtVerksted.review.saveToCampaignTitle", "Lagre til kampanje")}
            </h3>
            <button
              onClick={() => setSaveCampaignOpen(false)}
              className="text-stone-400 hover:text-stone-600 transition-colors"
              data-testid="button-close-save-dialog"
            >
              <X size={14} />
            </button>
          </div>
          <div className="mb-3">
            <label className="block text-[11px] text-stone-500 mb-1">
              {t("kreativtVerksted.review.selectCampaign", "Velg kampanje")}
            </label>
            {campaigns.length === 0 ? (
              <p className="text-xs text-stone-400">
                {t("kreativtVerksted.review.noCampaigns", "Ingen kampanjer opprettet — lagring oppretter en ny")}
              </p>
            ) : (
              <select
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
                data-testid="select-campaign"
              >
                <option value="">{t("kreativtVerksted.review.chooseCampaign", "Velg kampanje…")}</option>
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
            {saveStatus === "saving"
              ? t("kreativtVerksted.review.saving", "Lagrer…")
              : t("kreativtVerksted.review.saveBtn", "Lagre til kampanje")}
          </button>
          {saveStatus === "saved" && (
            <p className="text-xs text-[#D4AF37] mt-2 text-center">
              {t("kreativtVerksted.review.saveDone", "Lagret!")}
            </p>
          )}
          {saveStatus === "error" && (
            <p className="text-xs text-stone-500 mt-2 text-center">
              {t("kreativtVerksted.review.saveFailed", "Lagring feilet. Prøv igjen.")}
            </p>
          )}
        </div>
      )}

      <div className="flex items-center justify-start mt-4">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 transition-colors"
          data-testid="button-back-step4"
        >
          <ChevronLeft size={14} /> {t("kreativtVerksted.common.back", "Tilbake")}
        </button>
      </div>
    </div>
  );
}
