import { useState } from "react";
import {
  Handshake, BarChart3, Users, Link2, TrendingUp, Sparkles,
  Plus, Edit2, X, Check, Copy, ChevronDown, ChevronRight,
  Target, DollarSign, ShoppingCart, Eye, MousePointerClick,
  RefreshCw, Filter,
  Layers, Image, FileText, Globe, ExternalLink, Zap
} from "lucide-react";
import {
  MOCK_PARTNERS, MOCK_CAMPAIGNS, LANDING_PAGES,
  formatKr, generateTrackingUrl, generatePixelSnippet,
  CopyBtn, KPICard
} from "./AdsPartnersSeksjon-types";

export function OversiktDashboard() {
  const totalVisitors = MOCK_PARTNERS.reduce((s, p) => s + p.visitors, 0);
  const totalConversions = MOCK_PARTNERS.reduce((s, p) => s + p.conversions, 0);
  const totalRevenue = MOCK_PARTNERS.reduce((s, p) => s + p.revenue, 0);
  const totalSpent = MOCK_CAMPAIGNS.reduce((s, c) => s + c.spent, 0);
  const roas = totalSpent > 0 ? (totalRevenue / totalSpent).toFixed(1) : "0";
  const activeCampaigns = MOCK_CAMPAIGNS.filter(c => c.status === "active").length;

  const topPartners = [...MOCK_PARTNERS].sort((a, b) => b.revenue - a.revenue).slice(0, 5);

  const nativeRevenue = MOCK_CAMPAIGNS.filter(c => c.type === "native").reduce((s, c) => s + c.adsets.flatMap(a => a.ads).reduce((as, ad) => as + ad.revenue, 0), 0);
  const displayRevenue = MOCK_CAMPAIGNS.filter(c => c.type === "display").reduce((s, c) => s + c.adsets.flatMap(a => a.ads).reduce((as, ad) => as + ad.revenue, 0), 0);
  const contentRevenue = MOCK_CAMPAIGNS.filter(c => c.type === "content").reduce((s, c) => s + c.adsets.flatMap(a => a.ads).reduce((as, ad) => as + ad.revenue, 0), 0);
  const maxTypeRevenue = Math.max(nativeRevenue, displayRevenue, contentRevenue);

  return (
    <div className="space-y-6" data-testid="panel-ads-partners-oversikt">
      <div className="flex items-center gap-2 mb-2">
        <Handshake size={18} className="text-[#D4AF37]" />
        <h2 className="text-lg font-serif text-[#1C1C1C]">Ads Partners — Oversikt</h2>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <KPICard icon={Eye} label="Totale besøkende" value={totalVisitors.toLocaleString("nb-NO")} trend={12} />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={totalConversions.toLocaleString("nb-NO")} trend={8} />
        <KPICard icon={DollarSign} label="Inntekt" value={formatKr(totalRevenue)} trend={15} />
        <KPICard icon={Target} label="ROAS" value={`${roas}x`} trend={5} />
        <KPICard icon={Layers} label="Aktive kampanjer" value={String(activeCampaigns)} />
        <KPICard icon={Users} label="Aktive partnere" value={String(MOCK_PARTNERS.filter(p => p.isActive).length)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-stone-200 p-5">
          <h3 className="text-sm font-bold text-stone-800 mb-4">Topp 5 partnere etter inntekt</h3>
          <div className="space-y-3">
            {topPartners.map((p, i) => (
              <div key={p.id} className="flex items-center gap-3" data-testid={`top-partner-${p.id}`}>
                <span className="text-[10px] font-bold text-[#D4AF37] w-4">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-stone-800 truncate">{p.name}</span>
                    <span className={`text-[8px] px-1 py-0.5 ${p.isActive ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"}`}>
                      {p.isActive ? "Aktiv" : "Inaktiv"}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-[10px] text-stone-500">
                    <span>{p.visitors.toLocaleString("nb-NO")} besøk</span>
                    <span>{p.conversions} konv.</span>
                  </div>
                </div>
                <span className="text-sm font-bold text-stone-800">{formatKr(p.revenue)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-stone-200 p-5">
          <h3 className="text-sm font-bold text-stone-800 mb-4">Ytelse per kampanjetype</h3>
          <div className="space-y-4">
            {[
              { label: "Native", revenue: nativeRevenue, icon: FileText, count: MOCK_CAMPAIGNS.filter(c => c.type === "native").length },
              { label: "Display", revenue: displayRevenue, icon: Image, count: MOCK_CAMPAIGNS.filter(c => c.type === "display").length },
              { label: "Content", revenue: contentRevenue, icon: Globe, count: MOCK_CAMPAIGNS.filter(c => c.type === "content").length },
            ].map(t => (
              <div key={t.label} data-testid={`type-perf-${t.label.toLowerCase()}`}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <t.icon size={12} className="text-stone-400" />
                    <span className="text-xs text-stone-800 font-medium">{t.label}</span>
                    <span className="text-[9px] text-stone-400">{t.count} kampanjer</span>
                  </div>
                  <span className="text-xs font-bold text-stone-800">{formatKr(t.revenue)}</span>
                </div>
                <div className="h-1.5 bg-stone-200 overflow-hidden">
                  <div className="h-full bg-[#D4AF37]" style={{ width: `${maxTypeRevenue > 0 ? (t.revenue / maxTypeRevenue) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6">
            <h4 className="text-xs font-bold text-stone-800 mb-3">Aktive kampanjer</h4>
            <div className="space-y-2">
              {MOCK_CAMPAIGNS.filter(c => c.status === "active").map(c => {
                const partner = MOCK_PARTNERS.find(p => p.id === c.partnerId);
                return (
                  <div key={c.id} className="flex items-center justify-between py-1.5 border-b border-stone-100 last:border-0" data-testid={`active-campaign-${c.id}`}>
                    <div>
                      <span className="text-xs text-stone-800">{c.name}</span>
                      <span className="text-[9px] text-stone-400 ml-2">{partner?.name}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[10px] text-stone-500">
                      <span className="uppercase text-[8px] px-1 py-0.5 bg-stone-100 text-stone-500">{c.type}</span>
                      <span>{formatKr(c.spent)} / {formatKr(c.budget)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PartnereKampanjer() {
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [expandedCampaign, setExpandedCampaign] = useState<string | null>(null);
  const [expandedAdset, setExpandedAdset] = useState<string | null>(null);
  const [showPartnerForm, setShowPartnerForm] = useState(false);
  const [editingPartner, setEditingPartner] = useState<typeof MOCK_PARTNERS[0] | null>(null);

  const selectedPartner = MOCK_PARTNERS.find(p => p.id === selectedPartnerId);
  const partnerCampaigns = selectedPartnerId ? MOCK_CAMPAIGNS.filter(c => c.partnerId === selectedPartnerId) : MOCK_CAMPAIGNS;

  return (
    <div className="space-y-4" data-testid="panel-ads-partners-partnere-kampanjer">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <Users size={18} className="text-[#D4AF37]" />
          <h2 className="text-lg font-serif text-[#1C1C1C]">Partnere & Kampanjer</h2>
        </div>
        <button
          onClick={() => { setShowPartnerForm(true); setEditingPartner(null); }}
          className="flex items-center gap-1 text-xs bg-[#D4AF37] hover:bg-[#C4A030] text-black px-3 py-1.5 font-medium"
          data-testid="button-add-partner"
        >
          <Plus size={14} /> Ny partner
        </button>
      </div>

      {showPartnerForm && (
        <PartnerFormPanel
          partner={editingPartner}
          onClose={() => { setShowPartnerForm(false); setEditingPartner(null); }}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 space-y-2">
          <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2">Partnere</h3>
          {MOCK_PARTNERS.map(p => (
            <button
              key={p.id}
              onClick={() => setSelectedPartnerId(selectedPartnerId === p.id ? null : p.id)}
              className={`w-full text-left p-3 border transition-all ${
                selectedPartnerId === p.id
                  ? "bg-[#1C1C1C] border-[#D4AF37]/30 text-white"
                  : "bg-white border-stone-200 hover:border-stone-300"
              }`}
              data-testid={`partner-item-${p.id}`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-medium ${selectedPartnerId === p.id ? "text-white" : "text-stone-800"}`}>{p.name}</span>
                    <span className={`text-[8px] px-1 py-0.5 ${p.isActive ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"}`}>
                      {p.isActive ? "Aktiv" : "Inaktiv"}
                    </span>
                    <span className={`text-[8px] px-1 py-0.5 ${p.accessLevel === "write" ? "bg-[#D4AF37]/10 text-[#B8941F]" : "bg-stone-100 text-stone-500"}`}>
                      {p.accessLevel}
                    </span>
                  </div>
                  <p className={`text-[10px] mt-0.5 ${selectedPartnerId === p.id ? "text-stone-400" : "text-stone-400"}`}>{p.email}</p>
                </div>
                <div className="text-right">
                  <p className={`text-xs font-bold ${selectedPartnerId === p.id ? "text-white" : "text-stone-700"}`}>{formatKr(p.revenue)}</p>
                  <p className={`text-[9px] ${selectedPartnerId === p.id ? "text-stone-400" : "text-stone-400"}`}>{p.campaigns.length} kampanjer</p>
                </div>
              </div>
              <div className="flex items-center gap-2 mt-2">
                <button
                  onClick={(e) => { e.stopPropagation(); setEditingPartner(p); setShowPartnerForm(true); }}
                  className={`text-[9px] px-1.5 py-0.5 ${selectedPartnerId === p.id ? "text-stone-400 hover:text-[#D4AF37]" : "text-stone-400 hover:text-stone-600"}`}
                  data-testid={`button-edit-partner-${p.id}`}
                >
                  <Edit2 size={10} className="inline mr-0.5" /> Rediger
                </button>
              </div>
            </button>
          ))}
        </div>

        <div className="lg:col-span-8 space-y-3">
          <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2">
            {selectedPartner ? `Kampanjer — ${selectedPartner.name}` : "Alle kampanjer"}
          </h3>
          {partnerCampaigns.map(campaign => (
            <CampaignHierarchyCard
              key={campaign.id}
              campaign={campaign}
              expanded={expandedCampaign === campaign.id}
              expandedAdset={expandedAdset}
              onToggle={() => setExpandedCampaign(expandedCampaign === campaign.id ? null : campaign.id)}
              onToggleAdset={(id) => setExpandedAdset(expandedAdset === id ? null : id)}
            />
          ))}
          {partnerCampaigns.length === 0 && (
            <div className="bg-white border border-stone-200 p-8 text-center">
              <Layers size={32} className="mx-auto text-stone-300 mb-2" />
              <p className="text-sm text-stone-500">Ingen kampanjer for denne partneren</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PartnerFormPanel({ partner, onClose }: { partner: typeof MOCK_PARTNERS[0] | null; onClose: () => void }) {
  return (
    <div className="bg-white border border-stone-200 p-4 space-y-3" data-testid="form-partner">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-stone-700">{partner ? "Rediger partner" : "Opprett ny partner"}</h3>
        <button onClick={onClose} className="text-stone-400 hover:text-stone-600" data-testid="button-close-partner-form"><X size={14} /></button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-[10px] font-medium text-stone-500 mb-1">Navn</label>
          <input type="text" defaultValue={partner?.name || ""} className="w-full border border-stone-200 px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]" placeholder="Partner navn" data-testid="input-partner-name" />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-stone-500 mb-1">E-post</label>
          <input type="email" defaultValue={partner?.email || ""} className="w-full border border-stone-200 px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]" placeholder="partner@firma.no" data-testid="input-partner-email" />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-stone-500 mb-1">Tilgangsnivå</label>
          <select defaultValue={partner?.accessLevel || "read"} className="w-full border border-stone-200 px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]" data-testid="select-partner-access">
            <option value="read">Read</option>
            <option value="write">Write</option>
          </select>
        </div>
      </div>
      <div className="flex items-center gap-2 pt-1">
        <button className="flex items-center gap-1 text-xs bg-[#D4AF37] hover:bg-[#C4A030] text-black px-4 py-1.5 font-medium" data-testid="button-save-partner">
          <Check size={12} /> {partner ? "Oppdater" : "Opprett"}
        </button>
        <button onClick={onClose} className="text-xs text-stone-500 hover:text-stone-700 px-3 py-1.5" data-testid="button-cancel-partner">Avbryt</button>
      </div>
    </div>
  );
}

function CampaignHierarchyCard({ campaign, expanded, expandedAdset, onToggle, onToggleAdset }: {
  campaign: typeof MOCK_CAMPAIGNS[0]; expanded: boolean; expandedAdset: string | null;
  onToggle: () => void; onToggleAdset: (id: string) => void;
}) {
  const partner = MOCK_PARTNERS.find(p => p.id === campaign.partnerId);
  const totalImpressions = campaign.adsets.flatMap(a => a.ads).reduce((s, ad) => s + ad.impressions, 0);
  const totalClicks = campaign.adsets.flatMap(a => a.ads).reduce((s, ad) => s + ad.clicks, 0);
  const totalConversions = campaign.adsets.flatMap(a => a.ads).reduce((s, ad) => s + ad.conversions, 0);
  const totalRevenue = campaign.adsets.flatMap(a => a.ads).reduce((s, ad) => s + ad.revenue, 0);
  const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";

  const statusColors: Record<string, string> = {
    active: "bg-emerald-50 text-emerald-700",
    paused: "bg-amber-50 text-amber-700",
    completed: "bg-stone-100 text-stone-600",
    draft: "bg-stone-100 text-stone-500",
  };
  const statusLabels: Record<string, string> = { active: "Aktiv", paused: "Pauset", completed: "Fullført", draft: "Utkast" };
  const typeLabels: Record<string, string> = { native: "Native", display: "Display", content: "Content" };
  const modelLabels: Record<string, string> = { CPM: "CPM", CPC: "CPC", CPA: "CPA", flat: "Flat" };

  return (
    <div className="bg-white border border-stone-200" data-testid={`campaign-card-${campaign.id}`}>
      <button onClick={onToggle} className="w-full text-left p-4 flex items-center justify-between hover:bg-stone-50 transition-colors" data-testid={`button-toggle-campaign-${campaign.id}`}>
        <div className="flex items-center gap-3 flex-1">
          {expanded ? <ChevronDown size={14} className="text-stone-400" /> : <ChevronRight size={14} className="text-stone-400" />}
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-stone-800">{campaign.name}</span>
              <span className={`text-[8px] px-1.5 py-0.5 ${statusColors[campaign.status] || "bg-stone-100 text-stone-500"}`}>{statusLabels[campaign.status] || campaign.status}</span>
              <span className="text-[8px] px-1.5 py-0.5 bg-stone-100 text-stone-500 uppercase">{typeLabels[campaign.type]}</span>
              <span className="text-[8px] px-1.5 py-0.5 bg-[#D4AF37]/10 text-[#B8941F]">{modelLabels[campaign.model]} {campaign.costPerUnit}</span>
            </div>
            <p className="text-[10px] text-stone-400 mt-0.5">{partner?.name} · Budsjett: {formatKr(campaign.budget)} · Brukt: {formatKr(campaign.spent)}</p>
          </div>
        </div>
        <div className="flex items-center gap-4 text-right text-[10px] text-stone-500">
          <div><span className="block text-xs font-medium text-stone-700">{totalImpressions.toLocaleString("nb-NO")}</span>Visninger</div>
          <div><span className="block text-xs font-medium text-stone-700">{ctr}%</span>CTR</div>
          <div><span className="block text-xs font-medium text-stone-700">{totalConversions}</span>Konv.</div>
          <div><span className="block text-xs font-bold text-stone-800">{formatKr(totalRevenue)}</span>Inntekt</div>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-stone-100 px-4 pb-4">
          {campaign.adsets.map(adset => (
            <div key={adset.id} className="mt-3" data-testid={`adset-${adset.id}`}>
              <button onClick={() => onToggleAdset(adset.id)} className="w-full text-left flex items-center gap-2 py-2 px-3 bg-stone-50 hover:bg-stone-100 transition-colors" data-testid={`button-toggle-adset-${adset.id}`}>
                {expandedAdset === adset.id ? <ChevronDown size={12} className="text-stone-400" /> : <ChevronRight size={12} className="text-stone-400" />}
                <Layers size={12} className="text-[#D4AF37]" />
                <span className="text-xs font-medium text-stone-700">{adset.name}</span>
                <span className="text-[8px] px-1 py-0.5 bg-stone-200 text-stone-500 uppercase">{adset.format}</span>
                {adset.bannerSizes && (
                  <span className="text-[8px] text-stone-400">{adset.bannerSizes.join(", ")}</span>
                )}
                {adset.placementTypes && (
                  <span className="text-[8px] text-stone-400">{adset.placementTypes.join(", ")}</span>
                )}
                <span className="text-[9px] text-stone-400 ml-auto">{adset.ads.length} varianter</span>
              </button>

              {expandedAdset === adset.id && (
                <div className="ml-6 mt-2 space-y-2">
                  {adset.ads.map(ad => {
                    const trackingUrl = generateTrackingUrl(campaign.id, adset.id, ad.id, ad.landingPage);
                    const convRate = ad.clicks > 0 ? ((ad.conversions / ad.clicks) * 100).toFixed(1) : "0";
                    return (
                      <div key={ad.id} className="border border-stone-200 p-3 bg-white" data-testid={`ad-variant-${ad.id}`}>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-medium text-stone-800">{ad.name}</span>
                          <div className="flex items-center gap-3 text-[10px] text-stone-500">
                            <span>{ad.impressions.toLocaleString("nb-NO")} vis.</span>
                            <span>{ad.clicks.toLocaleString("nb-NO")} klikk</span>
                            <span>{ad.conversions} konv.</span>
                            <span className="font-medium text-stone-700">{formatKr(ad.revenue)}</span>
                            <span>{convRate}% konv.rate</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-stone-400">
                          <span>Landingsside: <span className="text-stone-600 font-mono">{ad.landingPage}</span></span>
                        </div>
                        <div className="mt-2 p-2 bg-stone-50 border border-stone-100">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-medium text-stone-500">Sporings-URL</span>
                            <CopyBtn text={trackingUrl} label={`tracking-${ad.id}`} />
                          </div>
                          <p className="text-[9px] text-stone-400 font-mono break-all mt-1">{trackingUrl}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function URLBuilder() {
  const [filterCampaign, setFilterCampaign] = useState<string>("all");
  const [copiedAll, setCopiedAll] = useState<string | null>(null);

  const filteredCampaigns = filterCampaign === "all" ? MOCK_CAMPAIGNS : MOCK_CAMPAIGNS.filter(c => c.id === filterCampaign);

  const copyAllForAdset = (campaignId: string, adsetId: string, ads: Array<{ id: string; name: string; landingPage: string }>) => {
    const allUrls = ads.map(ad => {
      const url = generateTrackingUrl(campaignId, adsetId, ad.id, ad.landingPage);
      const pixel = generatePixelSnippet(campaignId, ad.id);
      return `${ad.name}\nURL: ${url}\nPiksel: ${pixel}`;
    }).join("\n\n");
    navigator.clipboard.writeText(allUrls);
    setCopiedAll(adsetId);
    setTimeout(() => setCopiedAll(null), 2000);
  };

  return (
    <div className="space-y-4" data-testid="panel-ads-partners-url-builder">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <Link2 size={18} className="text-[#D4AF37]" />
          <h2 className="text-lg font-serif text-[#1C1C1C]">URL Builder</h2>
        </div>
        <div className="flex items-center gap-2">
          <Filter size={12} className="text-stone-400" />
          <select
            value={filterCampaign}
            onChange={(e) => setFilterCampaign(e.target.value)}
            className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]"
            data-testid="select-filter-campaign"
          >
            <option value="all">Alle kampanjer</option>
            {MOCK_CAMPAIGNS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {filteredCampaigns.map(campaign => (
        <div key={campaign.id} className="bg-white border border-stone-200" data-testid={`url-campaign-${campaign.id}`}>
          <div className="p-3 border-b border-stone-100 bg-stone-50">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-stone-700">{campaign.name}</span>
              <span className="text-[8px] px-1 py-0.5 bg-stone-200 text-stone-500 uppercase">{campaign.type}</span>
              <span className="text-[9px] text-stone-400">{MOCK_PARTNERS.find(p => p.id === campaign.partnerId)?.name}</span>
            </div>
          </div>

          {campaign.adsets.map(adset => (
            <div key={adset.id} className="p-3 border-b border-stone-100 last:border-0" data-testid={`url-adset-${adset.id}`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Layers size={12} className="text-[#D4AF37]" />
                  <span className="text-xs font-medium text-stone-700">{adset.name}</span>
                  <span className="text-[8px] px-1 py-0.5 bg-stone-100 text-stone-500 uppercase">{adset.format}</span>
                </div>
                <button
                  onClick={() => copyAllForAdset(campaign.id, adset.id, adset.ads)}
                  className="flex items-center gap-1 text-[10px] text-stone-400 hover:text-[#D4AF37] transition-colors"
                  data-testid={`button-copy-all-${adset.id}`}
                >
                  {copiedAll === adset.id ? <Check size={10} className="text-emerald-500" /> : <Copy size={10} />}
                  {copiedAll === adset.id ? "Kopiert alle!" : "Kopier alle for dette adsettet"}
                </button>
              </div>

              {adset.ads.map(ad => {
                const trackingUrl = generateTrackingUrl(campaign.id, adset.id, ad.id, ad.landingPage);
                const pixelSnippet = generatePixelSnippet(campaign.id, ad.id);

                return (
                  <div key={ad.id} className="mb-3 last:mb-0 border border-stone-100 p-3" data-testid={`url-ad-${ad.id}`}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-stone-800">{ad.name}</span>
                      <span className="text-[9px] text-stone-400 font-mono">{ad.landingPage}</span>
                    </div>

                    <div className="space-y-2">
                      <div className="p-2 bg-stone-50 border border-stone-100">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[9px] font-medium text-stone-500">Tracking-URL</span>
                          <CopyBtn text={trackingUrl} label={`url-${ad.id}`} />
                        </div>
                        <p className="text-[9px] text-stone-400 font-mono break-all">{trackingUrl}</p>
                      </div>

                      <div className="p-2 bg-stone-50 border border-stone-100">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[9px] font-medium text-stone-500">Visningspiksel (HTML)</span>
                          <CopyBtn text={pixelSnippet} label={`pixel-${ad.id}`} />
                        </div>
                        <p className="text-[9px] text-stone-400 font-mono break-all">{pixelSnippet}</p>
                      </div>

                      {adset.format === "display" && adset.bannerSizes && (
                        <div className="p-2 bg-stone-50 border border-stone-100">
                          <span className="text-[9px] font-medium text-stone-500 block mb-1">Per-størrelse URLs</span>
                          {adset.bannerSizes.map((size: string) => (
                            <div key={size} className="flex items-center justify-between py-1 border-b border-stone-100 last:border-0">
                              <span className="text-[9px] font-mono text-stone-500">{size}</span>
                              <CopyBtn text={`${trackingUrl}&size=${size}`} label={`size-${ad.id}-${size}`} />
                            </div>
                          ))}
                        </div>
                      )}

                      {adset.format === "content" && adset.placementTypes && (
                        <div className="p-2 bg-stone-50 border border-stone-100">
                          <span className="text-[9px] font-medium text-stone-500 block mb-1">Per-plassering URLs</span>
                          {adset.placementTypes.map((placement: string) => (
                            <div key={placement} className="flex items-center justify-between py-1 border-b border-stone-100 last:border-0">
                              <span className="text-[9px] text-stone-500">{placement}</span>
                              <CopyBtn text={`${trackingUrl}&placement=${placement}`} label={`placement-${ad.id}-${placement}`} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export { Sporingsrapporter, AIAnalyse } from "./AdsPartnersSeksjon-analytics";
