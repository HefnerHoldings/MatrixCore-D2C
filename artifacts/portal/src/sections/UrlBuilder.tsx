import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Check, Link2, Filter, Code } from "lucide-react";

import { portalFetch } from "../lib/queryClient";
import type { PartnerInfo } from "../PartnerPortal";

interface VariantData {
  id: string; variantLabel: string; utmContent: string;
  headline: string; trackingUrl: string; campaignId: string;
  adSetId: string; adFormat: string; bannerSize: string;
  placementType: string; status: string;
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
      className="text-[var(--portal-text-muted)] hover:text-[var(--portal-accent)] transition-colors shrink-0"
      data-testid="button-copy"
    >
      {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
    </button>
  );
}

export function UrlBuilder({ partner }: { partner: PartnerInfo }) {
  const [filterCampaign, setFilterCampaign] = useState<string>("all");
  const [filterAdSet, setFilterAdSet] = useState<string>("all");

  const { data, isLoading } = useQuery<{ variants: VariantData[]; campaigns: CampaignRef[]; adSets: AdSetRef[] }>({
    queryKey: ["partner-all-variants"],
    queryFn: async () => {
      const res = await portalFetch("/api/partner/portal/all-variants");
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  if (isLoading) return <div className="text-[var(--portal-text-muted)] text-sm">Laster URLer...</div>;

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
    <div className="max-w-6xl" data-testid="section-url-builder">
      <div className="mb-4">
        <h2 className="text-lg font-bold text-[var(--portal-text)]">URL Builder</h2>
        <p className="text-xs text-[var(--portal-text-muted)] mt-0.5">Alle sporings-URLer og piksler samlet</p>
      </div>

      <div className="flex gap-3 mb-6 flex-wrap">
        <div className="flex items-center gap-2">
          <Filter size={14} className="text-[var(--portal-text-muted)]" />
          <select
            value={filterCampaign}
            onChange={e => { setFilterCampaign(e.target.value); setFilterAdSet("all"); }}
            className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded px-3 py-1.5 text-xs text-[var(--portal-text)] focus:outline-none focus:border-[var(--portal-accent)]"
            data-testid="filter-campaign"
          >
            <option value="all">Alle kampanjer</option>
            {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <select
          value={filterAdSet}
          onChange={e => setFilterAdSet(e.target.value)}
          className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded px-3 py-1.5 text-xs text-[var(--portal-text)] focus:outline-none focus:border-[var(--portal-accent)]"
          data-testid="filter-adset"
        >
          <option value="all">Alle adsets</option>
          {filteredAdSets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-8 text-center">
          <Link2 size={32} className="mx-auto text-[var(--portal-text-muted)] mb-3" />
          <p className="text-[var(--portal-text-muted)] text-sm">Ingen varianter funnet</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map(v => (
            <div key={v.id} className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4" data-testid={`url-variant-${v.id}`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded bg-[var(--portal-accent)]/10 text-[var(--portal-accent)] text-xs font-bold flex items-center justify-center">{v.variantLabel}</span>
                  <div>
                    <p className="text-sm font-medium text-[var(--portal-text)]">{v.headline || `Variant ${v.variantLabel}`}</p>
                    <p className="text-[10px] text-[var(--portal-text-muted)]">{getCampaignName(v.campaignId)} / {getAdSetName(v.adSetId)}</p>
                  </div>
                </div>
                {v.adFormat && <span className="px-1.5 py-0.5 bg-[var(--portal-border)]/40 rounded text-[10px] text-[var(--portal-text-muted)] uppercase">{v.adFormat}</span>}
              </div>

              {v.trackingUrl && (
                <div className="mb-3">
                  <p className="text-[10px] text-[var(--portal-text-muted)] mb-1 flex items-center gap-1"><Link2 size={10} /> Sporings-URL</p>
                  <div className="bg-[var(--portal-card-deep)] rounded p-2.5 flex items-start gap-2">
                    <code className="text-[11px] text-[var(--portal-text)] font-mono break-all flex-1">{v.trackingUrl}</code>
                    <CopyButton text={v.trackingUrl} />
                  </div>
                </div>
              )}

              {v.trackingUrl && (
                <div>
                  <p className="text-[10px] text-[var(--portal-text-muted)] mb-1 flex items-center gap-1"><Code size={10} /> Piksel HTML</p>
                  <div className="bg-[var(--portal-card-deep)] rounded p-2.5 flex items-start gap-2">
                    <code className="text-[11px] text-[var(--portal-text)] font-mono break-all flex-1">{generatePixel(v.trackingUrl)}</code>
                    <CopyButton text={generatePixel(v.trackingUrl)} />
                  </div>
                </div>
              )}

              {v.bannerSize && (
                <p className="text-[10px] text-[var(--portal-text-muted)] mt-2">Bannerstorrelse: <span className="text-[var(--portal-text)]">{v.bannerSize}</span></p>
              )}
              {v.placementType && (
                <p className="text-[10px] text-[var(--portal-text-muted)] mt-1">Plassering: <span className="text-[var(--portal-text)]">{v.placementType}</span></p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
