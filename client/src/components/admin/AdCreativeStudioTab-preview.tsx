import { useState } from "react";
import {
  ChevronLeft, Check, Download, Loader2, Plus, Film,
} from "lucide-react";
import { AdPreviewMockup } from "./AdPreviewMockup";
import type { PreviewPlatform, AdPreviewData } from "./AdPreviewMockup";
import type { Campaign, MediaMode, GeneratedVideo, VideoFormat } from "./AdCreativeStudioTab-types";

const PREVIEW_PLATFORMS: { value: PreviewPlatform; label: string }[] = [
  { value: "vg", label: "VG.no" },
  { value: "facebook", label: "Facebook Feed" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
];

function CopyTextButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-stone-200 bg-white hover:border-[#D4AF37] hover:text-[#D4AF37] transition-colors"
      data-testid={`button-copy-${label}`}
    >
      {copied ? <Check size={12} className="text-[#D4AF37]" /> : <Download size={12} />}
      {copied ? "Kopiert!" : `Kopier for ${label}`}
    </button>
  );
}

function VideoPreviewMockup({ platform, videoUrl, format, data }: {
  platform: PreviewPlatform;
  videoUrl: string;
  format: VideoFormat;
  data: AdPreviewData;
}) {
  const videoAspect = format === "9:16" ? "9/16" : format === "1:1" ? "1/1" : "16/9";
  const isVertical = format === "9:16";
  const aspectRatio = videoAspect;
  const maxWidth = isVertical ? "210px" : "360px";
  const maxHeight = isVertical ? "380px" : "240px";

  const platformStyles: Record<string, { bg: string; label: string; accent: string }> = {
    vg: { bg: "bg-[#f5f0e8]", label: "VG", accent: "bg-stone-600" },
    facebook: { bg: "bg-white", label: "Facebook", accent: "bg-stone-100" },
    instagram: { bg: "bg-black", label: "Instagram", accent: "bg-white" },
    tiktok: { bg: "bg-black", label: "TikTok", accent: "bg-[#FE2C55]" },
  };

  const style = platformStyles[platform] || platformStyles.facebook;

  return (
    <div className="flex flex-col items-center" data-testid="video-preview-mockup">
      <div className={`${style.bg} border border-stone-200 overflow-hidden relative`} style={{ maxWidth, width: "100%" }}>
        {(platform === "instagram" || platform === "tiktok") && (
          <div className="absolute top-2 left-2 right-2 z-10 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <div className="w-5 h-5 rounded-full bg-stone-400 flex items-center justify-center">
                <span className="text-[7px] font-bold text-white">RT</span>
              </div>
              <span className="text-white text-[9px] font-semibold">
                {platform === "tiktok" ? "@royaltan.no" : "royaltan.norge"}
              </span>
            </div>
            <span className="text-white/60 text-[9px]">Sponset</span>
          </div>
        )}

        {(platform === "vg" || platform === "facebook") && (
          <div className="flex items-center gap-2 px-3 py-2 border-b border-stone-200">
            <div className="w-6 h-6 rounded-full bg-stone-300 flex items-center justify-center">
              <span className="text-[7px] font-bold text-white">RT</span>
            </div>
            <div>
              <p className="text-[10px] font-semibold text-stone-800">Royal Tan Norge</p>
              <p className="text-[8px] text-stone-400">Sponset</p>
            </div>
          </div>
        )}

        <video
          src={videoUrl}
          controls
          autoPlay
          muted
          loop
          playsInline
          className="w-full"
          style={{ aspectRatio, maxHeight }}
          data-testid="video-player-preview"
        />

        {(platform === "instagram" || platform === "tiktok") && (
          <div className="absolute bottom-0 left-0 right-0 p-2 bg-gradient-to-t from-black/80 to-transparent">
            {data.headline && (
              <p className="text-white text-[9px] leading-tight mb-1">{data.headline}</p>
            )}
            <button className={`w-full py-1 ${style.accent} ${platform === "tiktok" ? "text-white" : "text-black"} text-[9px] font-bold`}>
              {data.callToAction || "Handle nå"}
            </button>
          </div>
        )}

        {(platform === "vg" || platform === "facebook") && (
          <div className="px-3 py-2 border-t border-stone-200">
            <p className="text-xs font-semibold text-stone-800 leading-tight">{data.headline || "Overskrift"}</p>
            {data.description && <p className="text-[10px] text-stone-500 mt-0.5">{data.description}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

export function Step4Preview({
  previewPlatform, onPreviewPlatformChange, previewData,
  campaigns, selectedCampaignId, onCampaignChange,
  onSave, saveStatus, onBack,
  mediaMode, generatedVideo,
}: {
  previewPlatform: PreviewPlatform; onPreviewPlatformChange: (p: PreviewPlatform) => void;
  previewData: AdPreviewData; campaigns: Campaign[];
  selectedCampaignId: string; onCampaignChange: (id: string) => void;
  onSave: () => void; saveStatus: "idle" | "saving" | "saved" | "error"; onBack: () => void;
  mediaMode: MediaMode; generatedVideo: GeneratedVideo | null;
}) {
  const showVideo = mediaMode === "video" && generatedVideo;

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

          {showVideo ? (
            <VideoPreviewMockup
              platform={previewPlatform}
              videoUrl={generatedVideo.videoUrl}
              format={generatedVideo.format}
              data={previewData}
            />
          ) : (
            <AdPreviewMockup platform={previewPlatform} data={previewData} />
          )}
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
              <p className="text-xs text-[#D4AF37] mt-2 text-center">Lagret med UTM-tracking og sporingslenke!</p>
            )}
            {saveStatus === "error" && (
              <p className="text-xs text-stone-500 mt-2 text-center">Lagring feilet. Prøv igjen.</p>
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
              {showVideo && (
                <div>
                  <span className="text-stone-500">Mediatype:</span>
                  <div className="flex items-center gap-2 mt-1">
                    <Film size={12} className="text-[#D4AF37]" />
                    <span className="text-stone-800 font-medium">Video</span>
                    <span className="text-stone-500">({generatedVideo.format}, {generatedVideo.duration}s, {generatedVideo.template})</span>
                  </div>
                </div>
              )}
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
              {showVideo && (
                <div>
                  <span className="text-stone-500">Video:</span>
                  <div className="flex items-center gap-2 mt-1">
                    <a href={generatedVideo.videoUrl} download className="text-[10px] text-stone-500 hover:text-stone-700 flex items-center gap-1">
                      <Download size={10} /> Last ned video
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
