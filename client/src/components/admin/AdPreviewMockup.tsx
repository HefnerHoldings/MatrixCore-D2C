import { useRef, useCallback } from "react";
import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";

export type PreviewPlatform = "vg" | "facebook" | "instagram" | "tiktok";

export interface AdPreviewData {
  headline?: string;
  primaryText?: string;
  description?: string;
  imageUrl?: string;
  videoUrl?: string;
  callToAction?: string;
}

interface AdPreviewMockupProps {
  platform: PreviewPlatform;
  data: AdPreviewData;
}

function useCtaLabels() {
  const { t } = useTranslation();
  const CTA_LABELS: Record<string, string> = {
    SHOP_NOW: t("adsManager.preview.cta.shopNow", t("adPreviewMockup:kjoepNaa")),
    LEARN_MORE: t("adsManager.preview.cta.learnMore", "Les mer"),
    SIGN_UP: t("adsManager.preview.cta.signUp", "Registrer deg"),
    ORDER_NOW: t("adsManager.preview.cta.orderNow", t("adPreviewMockup:bestillNaa")),
    GET_OFFER: t("adsManager.preview.cta.getOffer", t("adPreviewMockup:faaTilbud")),
  };
  return CTA_LABELS;
}

function VGPreview({ data }: { data: AdPreviewData }) {
  const { t } = useTranslation();
  return (
    <div className="bg-[#f5f0e8] border border-stone-300 w-full max-w-sm mx-auto font-serif">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-stone-300 bg-[#eee8d8]">
        <span className="text-[9px] font-sans text-stone-500 uppercase tracking-widest">{t("adsManager.preview.ad", "Annonse")}</span>
        <span className="text-[13px] font-bold text-stone-500 tracking-tight">VG</span>
      </div>
      {data.imageUrl ? (
        <img src={data.imageUrl} alt={t("adsManager.preview.ad", "Annonse")} className="w-full h-40 object-cover" />
      ) : (
        <div className="w-full h-40 bg-gradient-to-br from-stone-100 to-stone-200 flex items-center justify-center">
          <span className="text-xs text-stone-400">{t("adsManager.preview.imageHere", "Bilde vises her")}</span>
        </div>
      )}
      <div className="p-3">
        <h3 className="text-base font-bold text-stone-900 leading-snug mb-1">
          {data.headline || t("adsManager.preview.headlinePlaceholder", "Overskriften din her")}
        </h3>
        <p className="text-xs text-stone-600 leading-relaxed mb-3">
          {data.primaryText || t("adsManager.preview.primaryTextPlaceholder", "Ingressteksten din vises her. Hold den kortfattet og fengende.")}
        </p>
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-stone-400">betakaroten.plus</span>
          <button className="px-3 py-1 bg-stone-600 text-white text-xs font-sans font-medium">
            {data.description || t("adsManager.preview.readMore", "Les mer")}
          </button>
        </div>
      </div>
    </div>
  );
}

function FacebookPreview({ data }: { data: AdPreviewData }) {
  const { t } = useTranslation();
  const CTA_LABELS = useCtaLabels();
  return (
    <div className="bg-white border border-stone-200 w-full max-w-sm mx-auto font-sans">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <div className="w-8 h-8 rounded-full bg-stone-300 flex items-center justify-center">
          <span className="text-xs font-bold text-white">RT</span>
        </div>
        <div>
          <p className="text-xs font-semibold text-stone-900">Royal Tan Norge</p>
          <p className="text-[10px] text-stone-400">{t("adsManager.preview.sponsored", "Sponset")} · <span className="text-stone-400">🌐</span></p>
        </div>
      </div>
      <p className="px-3 pb-2 text-xs text-stone-700 leading-relaxed">
        {data.primaryText || t("adsManager.preview.primaryTextDefault", t("adPreviewMockup:primaertekstVisesHer"))}
      </p>
      {data.imageUrl ? (
        <img src={data.imageUrl} alt={t("adsManager.preview.ad", "Annonse")} className="w-full h-48 object-cover" />
      ) : (
        <div className="w-full h-48 bg-gradient-to-br from-stone-100 to-stone-200 flex items-center justify-center">
          <span className="text-xs text-stone-400">{t("adsManager.preview.imageHere", "Bilde vises her")}</span>
        </div>
      )}
      <div className="border-t border-stone-100 px-3 py-2.5 flex items-center justify-between bg-stone-50">
        <div>
          <p className="text-[10px] text-stone-400 uppercase">BETAKAROTEN.PLUS</p>
          <p className="text-xs font-semibold text-stone-800 leading-tight">{data.headline || t("adsManager.preview.headlineFallback", "Overskrift her")}</p>
          <p className="text-[10px] text-stone-500">{data.description || t("adsManager.preview.descFallback", "Beskrivelse")}</p>
        </div>
        <button className="px-3 py-1.5 bg-stone-100 text-stone-700 text-xs font-semibold whitespace-nowrap border border-stone-200">
          {CTA_LABELS[data.callToAction || ""] || data.callToAction || t("adsManager.preview.buy", t("adPreviewMockup:kjoepNaa"))}
        </button>
      </div>
    </div>
  );
}

function InstagramPreview({ data }: { data: AdPreviewData }) {
  const { t } = useTranslation();
  const CTA_LABELS = useCtaLabels();
  return (
    <div
      className="bg-black w-full max-w-[210px] mx-auto relative overflow-hidden font-sans"
      style={{ aspectRatio: "9/16", maxHeight: "380px" }}
    >
      {data.imageUrl ? (
        <img src={data.imageUrl} alt={t("adsManager.preview.ad", "Annonse")} className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-stone-700 to-stone-800 flex items-center justify-center">
          <span className="text-xs text-white/50">{t("adsManager.preview.imageHere", "Bilde vises her")}</span>
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40" />
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-stone-400 to-stone-500 flex items-center justify-center border border-white/30">
            <span className="text-[8px] font-bold text-white">RT</span>
          </div>
          <div>
            <p className="text-white text-[10px] font-semibold leading-tight">royaltan.norge</p>
            <p className="text-white/60 text-[8px]">{t("adsManager.preview.sponsored", "Sponset")}</p>
          </div>
        </div>
        <span className="text-white/60 text-lg leading-none">···</span>
      </div>
      <div className="absolute top-3 right-3 flex flex-col gap-1" style={{ top: "auto", bottom: "80px", right: "8px" }}>
        <div className="flex flex-col items-center gap-3">
          <span className="text-white text-xl">♥</span>
          <span className="text-white text-xl">💬</span>
          <span className="text-white text-xl">↗</span>
        </div>
      </div>
      <div className="absolute bottom-0 left-0 right-0 p-3">
        {data.primaryText && (
          <p className="text-white text-[10px] leading-relaxed mb-2 line-clamp-3">
            {data.primaryText}
          </p>
        )}
        {data.description && (
          <p className="text-white/70 text-[9px] mb-2">{data.description}</p>
        )}
        <button className="w-full py-2 bg-white text-black text-[10px] font-bold flex items-center justify-center gap-1">
          {CTA_LABELS[data.callToAction || ""] || t("adsManager.preview.shopNow", t("adPreviewMockup:handleNaa"))}
          <span className="text-[8px]">↑</span>
        </button>
        <p className="text-white/40 text-[8px] text-center mt-1">{t("adsManager.preview.swipeUp", "Sveip opp")}</p>
      </div>
    </div>
  );
}

function TikTokPreview({ data }: { data: AdPreviewData }) {
  const { t } = useTranslation();
  const CTA_LABELS = useCtaLabels();
  return (
    <div className="bg-black w-full max-w-[200px] mx-auto relative overflow-hidden" style={{ aspectRatio: "9/16", maxHeight: "360px" }}>
      {data.imageUrl ? (
        <img src={data.imageUrl} alt={t("adsManager.preview.ad", "Annonse")} className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-stone-800 to-stone-900 flex items-center justify-center">
          <span className="text-xs text-stone-400">{t("adsManager.preview.imageHere", "Bilde vises her")}</span>
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20" />
      <div className="absolute top-2 left-2 right-2 flex items-center justify-between">
        <span className="text-white text-[9px] font-medium">{t("adsManager.preview.sponsored", "Sponset")}</span>
        <span className="text-white text-[11px] font-bold">TikTok</span>
      </div>
      <div className="absolute bottom-0 left-0 right-0 p-2">
        <div className="flex items-center gap-1.5 mb-1">
          <div className="w-5 h-5 rounded-full bg-stone-300 flex items-center justify-center">
            <span className="text-[7px] font-bold text-white">RT</span>
          </div>
          <span className="text-white text-[9px] font-semibold">@royaltan.no</span>
        </div>
        {data.headline && (
          <p className="text-white text-[9px] leading-tight mb-1">{data.headline}</p>
        )}
        <p className="text-white text-[9px] leading-tight mb-1.5">
          {data.primaryText || t("adsManager.preview.textOverlay", "Tekst-overlay her")}
        </p>
        <button className="w-full py-1 bg-[#FE2C55] text-white text-[9px] font-bold">
          {CTA_LABELS[data.callToAction || ""] || t("adsManager.preview.shopNow", t("adPreviewMockup:handleNaa"))}
        </button>
      </div>
    </div>
  );
}

export function AdPreviewMockup({ platform, data }: AdPreviewMockupProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);

  const exportPng = useCallback(async () => {
    if (!containerRef.current) return;
    try {
      const { default: html2canvas } = await import("html2canvas");
      const canvas = await html2canvas(containerRef.current, { useCORS: true, scale: 2 });
      const link = document.createElement("a");
      link.download = `ad-preview-${platform}-${Date.now()}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch (e) {
      console.error("Export failed:", e);
    }
  }, [platform]);

  return (
    <div>
      <div ref={containerRef} className="py-4">
        {platform === "vg" && <VGPreview data={data} />}
        {platform === "facebook" && <FacebookPreview data={data} />}
        {platform === "instagram" && <InstagramPreview data={data} />}
        {platform === "tiktok" && <TikTokPreview data={data} />}
      </div>
      <div className="flex justify-center mt-2">
        <button
          onClick={exportPng}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 hover:border-stone-300 bg-white transition-colors"
          data-testid="button-export-preview"
        >
          <Download size={12} />
          {t("adsManager.preview.exportPng", "Eksporter som PNG")}
        </button>
      </div>
    </div>
  );
}
