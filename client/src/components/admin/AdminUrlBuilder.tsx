import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link2, Filter, Copy, Check, Code, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";

interface VariantData {
  id: string;
  variantLabel: string;
  utmContent: string;
  headline: string | null;
  trackingUrl: string | null;
  campaignId: string;
  adSetId: string | null;
  adFormat: string | null;
  bannerSize: string | null;
  placementType: string | null;
  status: string;
}

interface CampaignRef { id: string; name: string; }
interface AdSetRef { id: string; name: string; campaignId: string; }

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={handleCopy}
      className="text-stone-400 hover:text-[#D4AF37] transition-colors shrink-0"
      data-testid="button-copy-url"
    >
      {copied ? <Check size={14} className="text-stone-500" /> : <Copy size={14} />}
    </button>
  );
}

interface AdminUrlBuilderProps {
  filterByCampaignId?: string;
  compact?: boolean;
}

export function AdminUrlBuilder({ filterByCampaignId, compact }: AdminUrlBuilderProps) {
  const { t } = useTranslation();
  const [filterCampaign, setFilterCampaign] = useState<string>(filterByCampaignId || "all");
  const [filterAdSet, setFilterAdSet] = useState<string>("all");

  const { data, isLoading } = useQuery<{ variants: VariantData[]; campaigns: CampaignRef[]; adSets: AdSetRef[] }>({
    queryKey: ["admin-url-builder-variants"],
    queryFn: async () => {
      const res = await fetch("/api/admin/url-builder/variants", { credentials: "include" });
      if (!res.ok) return { variants: [], campaigns: [], adSets: [] };
      return res.json();
    },
  });

  if (isLoading) return <div className="text-stone-400 text-sm py-4">{t("adsManager.urlBuilder.loading", "Laster URL-data...")}</div>;

  const campaigns = data?.campaigns || [];
  const allAdSets = data?.adSets || [];
  const variants = data?.variants || [];

  const filteredAdSets = filterCampaign === "all" ? allAdSets : allAdSets.filter(s => s.campaignId === filterCampaign);
  const filtered = variants.filter(v => {
    if (filterCampaign !== "all" && v.campaignId !== filterCampaign) return false;
    if (filterAdSet !== "all" && v.adSetId !== filterAdSet) return false;
    return true;
  });

  const getCampaignName = (id: string) => campaigns.find(c => c.id === id)?.name || id;
  const getAdSetName = (id: string) => allAdSets.find(s => s.id === id)?.name || id;

  const generatePixel = (url: string) =>
    `<img src="${url}&event=impression" width="1" height="1" style="display:none" />`;

  return (
    <div className={compact ? "" : "space-y-4"} data-testid="panel-admin-url-builder">
      {!filterByCampaignId && (
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Link2 size={18} className="text-[#D4AF37]" />
            <h2 className="text-lg font-serif text-[#1C1C1C]">{t("adsManager.urlBuilder.title", "URL Builder")}</h2>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Filter size={12} className="text-stone-400" />
            <select
              value={filterCampaign}
              onChange={e => { setFilterCampaign(e.target.value); setFilterAdSet("all"); }}
              className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]"
              data-testid="select-filter-campaign"
            >
              <option value="all">{"{t(\"adsManager.urlBuilder.filterAllCampaigns\", \"Alle kampanjer\")}"}</option>
              {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select
              value={filterAdSet}
              onChange={e => setFilterAdSet(e.target.value)}
              className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]"
              data-testid="select-filter-adset"
            >
              <option value="all">{t("adsManager.urlBuilder.filterAllAdSets", "Alle adsets")}</option>
              {filteredAdSets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-stone-50 border border-stone-200 p-8 text-center">
          <Link2 size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-stone-500 text-sm">{t("adsManager.urlBuilder.empty", "Ingen sporings-URLer funnet")}</p>
          <p className="text-stone-400 text-xs mt-1">{t("adsManager.urlBuilder.emptyHelp", "Opprett annonse-varianter i kampanjer for å generere sporings-URLer")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(v => (
            <div key={v.id} className="bg-stone-50 border border-stone-200 p-4" data-testid={`url-variant-${v.id}`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 bg-[#D4AF37]/10 text-[#D4AF37] text-xs font-bold flex items-center justify-center">
                    {v.variantLabel}
                  </span>
                  <div>
                    <p className="text-sm font-medium text-[#1C1C1C]">{v.headline || `${t("adsManager.urlBuilder.variant", "Variant")} ${v.variantLabel}`}</p>
                    <p className="text-[10px] text-stone-500">
                      {getCampaignName(v.campaignId)}
                      {v.adSetId && ` / ${getAdSetName(v.adSetId)}`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {v.adFormat && (
                    <span className="px-1.5 py-0.5 bg-stone-200 text-[10px] text-stone-600 uppercase">{v.adFormat}</span>
                  )}
                  <span className={`px-1.5 py-0.5 text-[10px] uppercase ${
                    v.status === "active" ? "bg-stone-50 text-stone-700" : "bg-stone-200 text-stone-500"
                  }`}>
                    {v.status}
                  </span>
                </div>
              </div>

              {v.trackingUrl && (
                <div className="mb-3">
                  <p className="text-[10px] text-stone-500 mb-1 flex items-center gap-1">
                    <ExternalLink size={10} /> {t("adsManager.urlBuilder.trackingUrl", "Sporings-URL")}
                  </p>
                  <div className="bg-white border border-stone-200 p-2.5 flex items-start gap-2">
                    <code className="text-[11px] text-stone-700 font-mono break-all flex-1">{v.trackingUrl}</code>
                    <CopyButton text={v.trackingUrl} />
                  </div>
                </div>
              )}

              {v.trackingUrl && (
                <div>
                  <p className="text-[10px] text-stone-500 mb-1 flex items-center gap-1">
                    <Code size={10} /> {t("adsManager.urlBuilder.pixelHtml", "Piksel HTML")}
                  </p>
                  <div className="bg-white border border-stone-200 p-2.5 flex items-start gap-2">
                    <code className="text-[11px] text-stone-700 font-mono break-all flex-1">{generatePixel(v.trackingUrl)}</code>
                    <CopyButton text={generatePixel(v.trackingUrl)} />
                  </div>
                </div>
              )}

              {v.bannerSize && (
                <p className="text-[10px] text-stone-500 mt-2">{t("adsManager.urlBuilder.bannerSize", "Bannerstørrelse")}: <span className="text-stone-700">{v.bannerSize}</span></p>
              )}
              {v.placementType && (
                <p className="text-[10px] text-stone-500 mt-1">{t("adsManager.urlBuilder.placement", "Plassering")}: <span className="text-stone-700">{v.placementType}</span></p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
