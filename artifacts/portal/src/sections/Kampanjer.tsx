import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight, ChevronLeft, Megaphone, Layers, Eye,
  MousePointerClick, ShoppingCart, DollarSign, Link2, Globe
} from "lucide-react";

import type { PartnerInfo } from "../PartnerPortal";

interface Campaign {
  id: string; name: string; status: string; platform: string;
  pricingModel: string; budget: number; totalSpend: number;
  totalConversions: number; totalRevenue: number;
  startDate: string; endDate: string; utmSource: string; utmMedium: string;
  accessLevel: string;
}

interface AdSetInfo {
  id: string; campaignId: string; name: string; format: string;
  bannerSizes: string[]; placementTypes: string[]; status: string;
}

interface VariantInfo {
  id: string; variantLabel: string; utmContent: string;
  headline: string; primaryText: string; imageUrl: string;
  trackingUrl: string; impressions: number; clicks: number;
  conversions: number; revenue: number; spend: number;
  ctr: string; roas: string; adFormat: string; bannerSize: string;
  placementType: string; landingPageId: string; status: string;
}

interface LandingPage { id: string; url: string; label: string; }

type View = "list" | "campaign" | "adset";

import { formatKr } from "../lib/format";

function fmt(n: number): string { return (n || 0).toLocaleString("nb-NO"); }

function StatusBadge({ status }: { status: string }) {
  const cls = status === "active" ? "bg-emerald-500/10 text-emerald-400" :
    status === "paused" ? "bg-amber-500/10 text-amber-400" :
    status === "draft" ? "bg-stone-700/50 text-[var(--portal-text-muted)]" :
    "bg-stone-700/50 text-[var(--portal-text-muted)]";
  return <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${cls}`}>{status}</span>;
}

function CampaignList({ campaigns, onSelect }: { campaigns: Campaign[]; onSelect: (id: string) => void }) {
  return (
    <div className="space-y-3" data-testid="campaign-list">
      {campaigns.length === 0 ? (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-8 text-center">
          <Megaphone size={32} className="mx-auto text-[var(--portal-text-muted)] mb-3" />
          <p className="text-[var(--portal-text-muted)] text-sm">Ingen kampanjer tildelt enna</p>
        </div>
      ) : campaigns.map(c => (
        <button
          key={c.id}
          onClick={() => onSelect(c.id)}
          className="w-full bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4 text-left hover:border-[var(--portal-accent)]/30 transition-colors group"
          data-testid={`campaign-card-${c.id}`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-[var(--portal-text)]">{c.name}</h3>
              <StatusBadge status={c.status} />
            </div>
            <ChevronRight size={16} className="text-[var(--portal-text-muted)] group-hover:text-[var(--portal-accent)] transition-colors" />
          </div>
          <div className="flex items-center gap-4 text-xs text-[var(--portal-text-muted)] mb-3">
            <span className="uppercase">{c.pricingModel || "cpm"}</span>
            <span>{c.platform || "custom"}</span>
            <span className="px-1.5 py-0.5 bg-stone-700/30 rounded text-[10px]">
              {c.accessLevel === "write" ? "Les/Skriv" : "Les"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <span className="text-[10px] text-[var(--portal-text-muted)] block">Konverteringer</span>
              <span className="text-sm font-medium text-[var(--portal-text)]">{fmt(c.totalConversions)}</span>
            </div>
            <div>
              <span className="text-[10px] text-[var(--portal-text-muted)] block">Inntekt</span>
              <span className="text-sm font-medium text-[var(--portal-accent)]">{formatKr(c.totalRevenue)}</span>
            </div>
            <div>
              <span className="text-[10px] text-[var(--portal-text-muted)] block">Kostnad</span>
              <span className="text-sm font-medium text-[var(--portal-text)]">{formatKr(c.totalSpend)}</span>
            </div>
          </div>
        </button>
      ))}
    </div>
  );
}

function CampaignDetail({ campaignId, onBack, onSelectAdSet }: {
  campaignId: string; onBack: () => void; onSelectAdSet: (id: string) => void;
}) {
  const { data, isLoading } = useQuery<{ campaign: Campaign; adSets: AdSetInfo[]; landingPages: LandingPage[]; accessLevel: string }>({
    queryKey: ["partner-campaign-detail", campaignId],
    queryFn: async () => {
      const res = await fetch(`/api/partner/portal/campaigns/${campaignId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  if (isLoading) return <div className="text-[var(--portal-text-muted)] text-sm">Laster...</div>;
  if (!data) return null;

  const { campaign: c, adSets } = data;

  return (
    <div className="space-y-4" data-testid="campaign-detail">
      <button onClick={onBack} className="flex items-center gap-1 text-xs text-[var(--portal-text-muted)] hover:text-[var(--portal-accent)] transition-colors" data-testid="button-back-campaigns">
        <ChevronLeft size={14} /> Tilbake til kampanjer
      </button>

      <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-bold text-[var(--portal-text)]">{c.name}</h2>
            <div className="flex items-center gap-3 mt-1 text-xs text-[var(--portal-text-muted)]">
              <StatusBadge status={c.status} />
              <span className="uppercase">{c.pricingModel}</span>
              <span>{c.platform}</span>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-[var(--portal-card-deep)] rounded-lg p-3">
            <span className="text-[10px] text-[var(--portal-text-muted)] flex items-center gap-1"><DollarSign size={10} /> Kostnad</span>
            <span className="text-sm font-bold text-[var(--portal-text)]">{formatKr(c.totalSpend)}</span>
          </div>
          <div className="bg-[var(--portal-card-deep)] rounded-lg p-3">
            <span className="text-[10px] text-[var(--portal-text-muted)] flex items-center gap-1"><ShoppingCart size={10} /> Konv.</span>
            <span className="text-sm font-bold text-[var(--portal-text)]">{fmt(c.totalConversions)}</span>
          </div>
          <div className="bg-[var(--portal-card-deep)] rounded-lg p-3">
            <span className="text-[10px] text-[var(--portal-text-muted)] flex items-center gap-1"><DollarSign size={10} /> Inntekt</span>
            <span className="text-sm font-bold text-[var(--portal-accent)]">{formatKr(c.totalRevenue)}</span>
          </div>
          <div className="bg-[var(--portal-card-deep)] rounded-lg p-3">
            <span className="text-[10px] text-[var(--portal-text-muted)] flex items-center gap-1"><Globe size={10} /> UTM</span>
            <span className="text-sm font-bold text-[var(--portal-text)]">{c.utmSource || "-"}</span>
          </div>
        </div>
      </div>

      <h3 className="text-sm font-bold text-[var(--portal-text)] flex items-center gap-2">
        <Layers size={16} className="text-[var(--portal-accent)]" /> Adsets ({adSets.length})
      </h3>

      {adSets.length === 0 ? (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-6 text-center">
          <p className="text-[var(--portal-text-muted)] text-sm">Ingen adsets opprettet enna</p>
        </div>
      ) : adSets.map(s => (
        <button
          key={s.id}
          onClick={() => onSelectAdSet(s.id)}
          className="w-full bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4 text-left hover:border-[var(--portal-accent)]/30 transition-colors group"
          data-testid={`adset-card-${s.id}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-medium text-[var(--portal-text)]">{s.name}</h4>
              <StatusBadge status={s.status} />
              <span className="px-1.5 py-0.5 bg-stone-700/30 rounded text-[10px] text-[var(--portal-text-muted)] uppercase">{s.format}</span>
            </div>
            <ChevronRight size={16} className="text-[var(--portal-text-muted)] group-hover:text-[var(--portal-accent)] transition-colors" />
          </div>
          {s.bannerSizes && s.bannerSizes.length > 0 && (
            <p className="text-[10px] text-[var(--portal-text-muted)] mt-1">Storrelser: {s.bannerSizes.join(", ")}</p>
          )}
        </button>
      ))}
    </div>
  );
}

function AdSetDetail({ adSetId, onBack }: { adSetId: string; onBack: () => void }) {
  const { data, isLoading } = useQuery<{ adSet: AdSetInfo; variants: VariantInfo[]; landingPages: LandingPage[] }>({
    queryKey: ["partner-adset-detail", adSetId],
    queryFn: async () => {
      const res = await fetch(`/api/partner/portal/adsets/${adSetId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  if (isLoading) return <div className="text-[var(--portal-text-muted)] text-sm">Laster...</div>;
  if (!data) return null;

  const { adSet, variants, landingPages } = data;

  return (
    <div className="space-y-4" data-testid="adset-detail">
      <button onClick={onBack} className="flex items-center gap-1 text-xs text-[var(--portal-text-muted)] hover:text-[var(--portal-accent)] transition-colors" data-testid="button-back-adsets">
        <ChevronLeft size={14} /> Tilbake til kampanje
      </button>

      <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5">
        <div className="flex items-center gap-2 mb-3">
          <h2 className="text-lg font-bold text-[var(--portal-text)]">{adSet.name}</h2>
          <StatusBadge status={adSet.status} />
          <span className="px-1.5 py-0.5 bg-stone-700/30 rounded text-[10px] text-[var(--portal-text-muted)] uppercase">{adSet.format}</span>
        </div>
      </div>

      <h3 className="text-sm font-bold text-[var(--portal-text)]">Varianter ({variants.length})</h3>

      {variants.length === 0 ? (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-6 text-center">
          <p className="text-[var(--portal-text-muted)] text-sm">Ingen varianter opprettet enna</p>
        </div>
      ) : (
        <div className="space-y-3">
          {variants.map(v => {
            const lp = landingPages.find(l => l.id === v.landingPageId);
            return (
              <div key={v.id} className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4" data-testid={`variant-card-${v.id}`}>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded bg-[var(--portal-accent)]/10 text-[var(--portal-accent)] text-xs font-bold flex items-center justify-center">{v.variantLabel}</span>
                    <div>
                      <p className="text-sm font-medium text-[var(--portal-text)]">{v.headline || "Variant " + v.variantLabel}</p>
                      <StatusBadge status={v.status} />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-3">
                  <div>
                    <span className="text-[10px] text-[var(--portal-text-muted)] block">Visninger</span>
                    <span className="text-sm font-medium text-[var(--portal-text)]">{fmt(v.impressions)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--portal-text-muted)] block">Klikk</span>
                    <span className="text-sm font-medium text-[var(--portal-text)]">{fmt(v.clicks)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--portal-text-muted)] block">CTR</span>
                    <span className="text-sm font-medium text-[var(--portal-text)]">{v.ctr || "0"}%</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--portal-text-muted)] block">Konv.</span>
                    <span className="text-sm font-medium text-emerald-400">{fmt(v.conversions)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--portal-text-muted)] block">Inntekt</span>
                    <span className="text-sm font-medium text-[var(--portal-accent)]">{formatKr(v.revenue)}</span>
                  </div>
                </div>

                {v.trackingUrl && (
                  <div className="bg-[var(--portal-card-deep)] rounded p-2 mt-2">
                    <span className="text-[10px] text-[var(--portal-text-muted)] flex items-center gap-1 mb-1"><Link2 size={10} /> Sporings-URL</span>
                    <p className="text-[11px] text-[var(--portal-text)] font-mono break-all">{v.trackingUrl}</p>
                  </div>
                )}

                {lp && (
                  <div className="mt-2">
                    <span className="text-[10px] text-[var(--portal-text-muted)]">Landingsside:</span>
                    <span className="text-[11px] text-[var(--portal-text)] ml-1">{lp.label || lp.url}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Kampanjer({ partner }: { partner: PartnerInfo }) {
  const [view, setView] = useState<View>("list");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [selectedAdSetId, setSelectedAdSetId] = useState<string | null>(null);

  const { data: campaigns, isLoading } = useQuery<Campaign[]>({
    queryKey: ["partner-portal-campaigns"],
    queryFn: async () => {
      const res = await fetch("/api/partner/portal/campaigns", { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  if (isLoading) return <div className="text-[var(--portal-text-muted)] text-sm">Laster kampanjer...</div>;

  if (view === "adset" && selectedAdSetId) {
    return (
      <AdSetDetail
        adSetId={selectedAdSetId}
        onBack={() => { setView("campaign"); setSelectedAdSetId(null); }}
      />
    );
  }

  if (view === "campaign" && selectedCampaignId) {
    return (
      <CampaignDetail
        campaignId={selectedCampaignId}
        onBack={() => { setView("list"); setSelectedCampaignId(null); }}
        onSelectAdSet={(id) => { setSelectedAdSetId(id); setView("adset"); }}
      />
    );
  }

  return (
    <div className="max-w-6xl" data-testid="section-kampanjer">
      <div className="mb-4">
        <h2 className="text-lg font-bold text-[var(--portal-text)]">Dine kampanjer</h2>
        <p className="text-xs text-[var(--portal-text-muted)] mt-0.5">{(campaigns || []).length} kampanjer tildelt</p>
      </div>
      <CampaignList
        campaigns={campaigns || []}
        onSelect={(id) => { setSelectedCampaignId(id); setView("campaign"); }}
      />
    </div>
  );
}
