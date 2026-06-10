import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Check, Loader2, Plus, X, Upload,
} from "lucide-react";
import type {
  ParsedVariant, SchibstedValidation,
} from "./AdCreativeStudioTab-types";
import {
  OVERVIEW_PLATFORMS,
} from "./AdCreativeStudioTab-types";

export function parseVariantsFromUrlFormat(raw: string): ParsedVariant[] {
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

export function validateImageDimensions(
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
      errors.push( t("adCreativeStudioTabHelpers.filstoerrelseKbMaksKb", { sizeKb: sizeKb.toFixed(0), maxSizeKb: maxSizeKb }));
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
          errors.push( t("adCreativeStudioTabHelpers.bildetHaRatioKvadratisk", { imgwidth: img.width, imgheight: img.height }));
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

export function VGNativePreview({ imageUrl, headline }: { imageUrl?: string | null; headline?: string | null }) {
  const { t } = useTranslation();
  return (
    <div style={{ width: 280, background: "#fff", border: "1px solid #d1c7bc", fontFamily: "sans-serif", boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}>
      <div style={{ width: "100%", aspectRatio: "16/10", background: "#e8e0d4", overflow: "hidden", position: "relative" }}>
        {imageUrl ? (
          <img src={imageUrl} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} alt={t("adCreative.helpers.vgPreview.altAd", "Annonse")} />
        ) : (
          <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, color: "#a09080" }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
            <span style={{ fontSize: 10 }}>{t("adCreative.helpers.vgPreview.addImage", "Legg til bilde")}</span>
          </div>
        )}
      </div>
      <div style={{ padding: "14px 16px 18px" }}>
        <span style={{ background: "#F8E8D4", color: "#5a4a38", fontSize: 11.5, padding: "4px 10px", display: "inline-block", marginBottom: 10, borderRadius: 3 }}>
          Advert from Ditt Produkt
        </span>
        <p style={{ margin: "0 0 18px", fontSize: 17, fontWeight: 700, color: "#111", lineHeight: 1.28, letterSpacing: "-0.01em" }}>
          {headline || <span style={{ color: "#aaa" }}>{t("adCreative.helpers.vgPreview.headlinePlaceholder", "Overskrift vises her")}</span>}
        </p>
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "flex-end" }}>
          <div style={{ textAlign: "right" }}>
            <p style={{ margin: 0, fontSize: 9.5, fontWeight: 700, letterSpacing: "0.1em", color: "#1a1a1a", textTransform: "uppercase" }}>Ditt Produkt™</p>
            <p style={{ margin: 0, fontSize: 7.5, color: "#999", letterSpacing: "0.03em" }}>For a Deep, Golden Tan</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ImageUploader({ value, onChange, compact = false, schibstedValidation = false, imageType = "main" }: {
  value: string;
  onChange: (url: string) => void;
  compact?: boolean;
  schibstedValidation?: boolean;
  imageType?: "main" | "logo";
}) {
  const { t } = useTranslation();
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
      setUploadError(t("adCreative.helpers.uploader.uploadFailed", "Opplasting feilet – lim inn URL manuelt nedenfor."));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      {schibstedValidation && (
        <div className="text-[10px] text-stone-500 bg-stone-50 border border-stone-200 px-2 py-1.5 rounded-sm flex flex-col gap-0.5">
          <span className="font-medium text-stone-600">{t("adCreative.helpers.uploader.schibstedReq", "Schibsted krav")} ({imageType === "logo" ? t("adCreative.helpers.uploader.logo", "logo") : t("adCreative.helpers.uploader.mainImage", "hovedbilde")}):</span>
          {imageType === "main" ? (
            <>
              <span>{t("adCreative.helpers.uploader.dimMain", "• Dimensjoner: 1200×627 px")}</span>
              <span>{t("adCreative.helpers.uploader.sizeMain", "• Maks filstørrelse: 100 KB")}</span>
            </>
          ) : (
            <>
              <span>{t("adCreative.helpers.uploader.dimLogo", "• Dimensjoner: 150×150 px (1:1-ratio)")}</span>
              <span>{t("adCreative.helpers.uploader.sizeLogo", "• Maks filstørrelse: 50 KB")}</span>
            </>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        {value && (
          <div className="relative shrink-0">
            <img src={value} className="h-10 w-16 object-cover border border-stone-200" alt={t("adCreative.helpers.uploader.preview", "Forhåndsvisning")} />
            <button onClick={() => { onChange(""); setValidation({ status: "idle" }); }} className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-stone-500 text-white flex items-center justify-center hover:bg-stone-500" title={t("adCreative.helpers.uploader.removeImage", "Fjern bilde")}>
              <X size={7} />
            </button>
          </div>
        )}
        <label
          className={`cursor-pointer flex items-center gap-1 ${compact ? "text-[10px] px-2 py-1" : "text-[10px] px-2.5 py-1.5"} border text-stone-600 hover:border-stone-400 bg-white transition-colors ${
            validation.status === "valid" ? "border-[#D4AF37]" :
            validation.status === "invalid" ? "border-stone-400" :
            "border-stone-200"
          }`}
          data-testid="label-image-uploader"
        >
          <input type="file" accept="image/*" className="hidden"
            onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
          {uploading ? <Loader2 size={10} className="animate-spin" /> : <Upload size={10} />}
          <span>{uploading ? t("adCreative.helpers.uploader.uploading", "Laster opp…") : value ? t("adCreative.helpers.uploader.replaceImage", "Bytt bilde") : t("adCreative.helpers.uploader.uploadImage", "Last opp bilde")}</span>
        </label>
        {validation.status === "valid" && (
          <span className="text-[10px] text-[#D4AF37] flex items-center gap-0.5" data-testid="status-image-valid">
            <Check size={10} /> {t("adCreative.helpers.uploader.approved", "Godkjent")}
          </span>
        )}
      </div>
      {validation.status === "invalid" && (
        <div className="text-[10px] text-stone-500 bg-stone-50 border border-stone-200 px-2 py-1 rounded-sm flex flex-col gap-0.5" data-testid="status-image-invalid">
          <span className="font-medium">{t("adCreative.helpers.uploader.notMeetingReq", "Bildet oppfyller ikke kravene:")}</span>
          {validation.errors.map((e, i) => <span key={i}>• {e}</span>)}
        </div>
      )}
      <input
        type="text"
        placeholder={t("adCreative.helpers.uploader.urlPlaceholder", "eller lim inn bilde-URL")}
        value={value}
        onChange={e => onChange(e.target.value)}
        className="text-[10px] border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300 bg-white font-mono w-full"
        data-testid="input-image-url-manual"
      />
      {uploadError && <p className="text-[10px] text-stone-500">{uploadError}</p>}
    </div>
  );
}

export function LogoUploader({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-medium text-stone-600">{t("adCreative.helpers.logo.label", "Logo (Schibsted)")}</span>
      <ImageUploader value={value} onChange={onChange} schibstedValidation imageType="logo" />
    </div>
  );
}

export interface NewCampaignPanelProps {
  newCampaignName: string;
  setNewCampaignName: (v: string) => void;
  newCampaignPlatform: string;
  setNewCampaignPlatform: (v: string) => void;
  pasteText: string;
  handlePasteChange: (v: string) => void;
  parsedVariants: ParsedVariant[];
  setParsedVariants: React.Dispatch<React.SetStateAction<ParsedVariant[]>>;
  utmSource: string;
  setUtmSource: (v: string) => void;
  utmMedium: string;
  setUtmMedium: (v: string) => void;
  utmCampaign: string;
  setUtmCampaign: (v: string) => void;
  saveStatus: "idle" | "saving" | "saved" | "error";
  saveError: string;
  onClose: () => void;
  onSave: () => void;
}

export function NewCampaignPanel(props: NewCampaignPanelProps) {
  const { t } = useTranslation();
  const {
    newCampaignName, setNewCampaignName, newCampaignPlatform, setNewCampaignPlatform,
    pasteText, handlePasteChange, parsedVariants, setParsedVariants,
    utmSource, setUtmSource, utmMedium, setUtmMedium, utmCampaign, setUtmCampaign,
    saveStatus, saveError, onClose, onSave,
  } = props;

  return (
    <div className="border border-stone-200 bg-white p-5 mb-5" data-testid="new-campaign-panel">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-stone-800">{t("adCreative.helpers.newCampaign.title", "Ny kampanje")}</h3>
        <button onClick={onClose} className="text-stone-400 hover:text-stone-600 transition-colors" data-testid="button-close-new-campaign">
          <X size={14} />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.helpers.newCampaign.name", "Kampanjenavn")}</label>
          <input
            type="text"
            value={newCampaignName}
            onChange={e => setNewCampaignName(e.target.value)}
            placeholder={t("adCreative.helpers.newCampaign.namePlaceholder", "f.eks. April – Sommer 2025")}
            className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
            data-testid="input-new-campaign-name"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.helpers.newCampaign.platform", "Plattform")}</label>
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
        <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adCreative.helpers.newCampaign.pasteVariants", "Lim inn varianter")}</label>
        <p className="text-[10px] text-stone-400 mb-2">{t("adCreative.helpers.newCampaign.pasteHint", "Format: overskrift på linje 1, URL på linje 2, tom linje mellom varianter. UTM-parametere trekkes ut automatisk.")}</p>
        <textarea
          value={pasteText}
          onChange={e => handlePasteChange(e.target.value)}
          rows={6}
          placeholder={t("adCreativeStudio.helpers.pasteVariantsPlaceholder", "Start nå: Rask sommerfarge, sterkere hår og negler\\nhttps://betakaroten.plus/?utm_source=vg&utm_medium=native&utm_campaign=april&utm_id=split&utm_content=start\\n\\nRaskt dyp farge med 20mg betakaroten + vitaminer\\nhttps://betakaroten.plus/?utm_source=vg&utm_medium=native&utm_campaign=april&utm_id=lab&utm_content=20mg")}
          className="w-full text-xs font-mono border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
          data-testid="textarea-paste-variants"
        />
      </div>

      {parsedVariants.length > 0 && (
        <div className="mb-4">
          <p className="text-[10px] font-medium text-stone-600 mb-2">{parsedVariants.length} {parsedVariants.length !== 1 ? t("adCreative.helpers.newCampaign.variantsRecognized", "varianter gjenkjent:") : t("adCreative.helpers.newCampaign.variantRecognized", "variant gjenkjent:")}</p>
          <div className="space-y-2">
            {parsedVariants.map((v, vi) => (
              <div key={v.label} className="bg-stone-50 border border-stone-100 px-3 py-2" data-testid={`parsed-variant-${v.label}`}>
                <div className="flex items-start gap-2 mb-1.5">
                  <span className="font-semibold text-[10px] text-stone-800 shrink-0 mt-0.5">{t("adCreative.helpers.newCampaign.varAbbrev", "Var.")} {v.label}</span>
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

      {saveError && <p className="text-xs text-stone-500 mb-3">{saveError}</p>}

      <div className="flex items-center gap-3">
        <button
          onClick={onSave}
          disabled={saveStatus === "saving" || !newCampaignName.trim()}
          className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-stone-800 text-white hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-save-campaign"
        >
          {saveStatus === "saving" ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
          {saveStatus === "saving" ? t("adCreative.helpers.newCampaign.saving", "Lagrer…") : `${t("adCreative.helpers.newCampaign.saveCampaign", "Lagre kampanje")}${parsedVariants.length > 0 ? ` (${parsedVariants.length} ${t("adCreative.helpers.newCampaign.variantsSuffix", "varianter")})` : ""}`}
        </button>
        <button
          onClick={onClose}
          className="text-xs text-stone-400 hover:text-stone-600 transition-colors"
          data-testid="button-cancel-new-campaign"
        >
          {t("adCreative.helpers.newCampaign.cancel", "Avbryt")}
        </button>
      </div>
    </div>
  );
}

export function AddVariantInline({ campaignId, existingCount, onDone }: { campaignId: string; existingCount: number; onDone: () => void }) {
  const { t } = useTranslation();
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
      setError(t("adCreative.helpers.addVariant.fillBoth", "Fyll inn både overskrift og URL."));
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
      setError(e instanceof Error ? e.message : t("adCreative.helpers.addVariant.saveFailed", "Lagring feilet"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border-t border-stone-100 px-4 py-3 bg-stone-50" data-testid="add-variant-inline">
      <p className="text-[10px] font-semibold text-stone-600 uppercase tracking-wide mb-2">{t("adCreative.helpers.addVariant.title", "Legg til variant")}</p>
      <div className="flex flex-col gap-2">
        <input
          type="text"
          placeholder={t("adCreative.helpers.addVariant.headlinePlaceholder", "Overskrift (annonsekopi)")}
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
          <p className="text-[10px] text-stone-400 mb-1">{t("adCreative.helpers.addVariant.adImage", "Annonsebilde (Schibsted native)")}</p>
          <ImageUploader value={imageUrl} onChange={setImageUrl} schibstedValidation />
        </div>
        <LogoUploader value={logoUrl} onChange={setLogoUrl} />
        {(imageUrl || headline.trim()) && (
          <div className="mt-1">
            <p className="text-[10px] text-stone-400 mb-2">{t("adCreative.helpers.addVariant.preview", "Forhåndsvisning — VG Native")}</p>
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
        {error && <p className="text-[10px] text-stone-500">{error}</p>}
        <div className="flex items-center gap-2">
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50 transition-colors"
            data-testid="button-save-add-variant"
          >
            {saving ? <Loader2 size={10} className="animate-spin" /> : <Plus size={10} />}
            {saving ? t("adCreative.helpers.addVariant.saving", "Lagrer…") : t("adCreative.helpers.addVariant.saveVariant", "Lagre variant")}
          </button>
          <button
            onClick={onDone}
            className="text-[10px] text-stone-400 hover:text-stone-600 transition-colors"
            data-testid="button-cancel-add-variant"
          >
            {t("adCreative.helpers.addVariant.cancel", "Avbryt")}
          </button>
        </div>
      </div>
    </div>
  );
}
