import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Handshake, Users, Link2,
  Plus, Edit2, X, Check, ChevronDown, ChevronRight,
  Target, DollarSign, ShoppingCart, Eye,
  Layers, FileText, Globe, Loader2
} from "lucide-react";
import {
  CopyBtn, KPICard
} from "./AdsPartnersSeksjon-types";
import { formatKr } from "@/lib/admin-utils";

interface PartnerData {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  campaigns: string[];
  revenue: number;
  conversions: number;
  visitors: number;
}

interface AdSetRef {
  id: string;
  name: string;
  campaignId: string;
  format: string | null;
}

interface CampaignData {
  id: string;
  name: string;
  status: string;
  platform: string | null;
  pricingModel: string | null;
  budget: number;
  spent: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  partnerId: string | null;
  adSets: AdSetRef[];
  variantCount: number;
  activeVariants: number;
}

interface OverviewData {
  partners: PartnerData[];
  campaigns: CampaignData[];
}

function useAdsPartnersOverview() {
  return useQuery<OverviewData>({
    queryKey: ["admin-ads-partners-overview"],
    queryFn: async () => {
      const res = await fetch("/api/admin/ads-partners/overview", { credentials: "include" });
      if (!res.ok) return { partners: [], campaigns: [] };
      return res.json();
    },
  });
}

export function OversiktDashboard() {
  const { data, isLoading } = useAdsPartnersOverview();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 size={24} className="animate-spin text-stone-400" />
      </div>
    );
  }

  const partners = data?.partners || [];
  const campaigns = data?.campaigns || [];

  const totalVisitors = partners.reduce((s, p) => s + p.visitors, 0);
  const totalConversions = partners.reduce((s, p) => s + p.conversions, 0);
  const totalRevenue = partners.reduce((s, p) => s + p.revenue, 0);
  const totalSpent = campaigns.reduce((s, c) => s + c.spent, 0);
  const roas = totalSpent > 0 ? (totalRevenue / totalSpent).toFixed(1) : "0";
  const activeCampaigns = campaigns.filter(c => c.status === "active").length;
  const topPartners = [...partners].sort((a, b) => b.revenue - a.revenue).slice(0, 5);

  const platformGroups = campaigns.reduce((acc, c) => {
    const key = c.platform || "other";
    if (!acc[key]) acc[key] = { revenue: 0, count: 0 };
    acc[key].revenue += c.revenue;
    acc[key].count += 1;
    return acc;
  }, {} as Record<string, { revenue: number; count: number }>);

  const platformLabels: Record<string, { label: string; icon: typeof FileText }> = {
    vg: { label: "VG / Native", icon: FileText },
    facebook: { label: "Meta / Social", icon: Globe },
    google: { label: "Google / Display", icon: Target },
    other: { label: "Andre", icon: Layers },
  };
  const platformEntries = Object.entries(platformGroups).map(([key, val]) => ({
    key,
    label: platformLabels[key]?.label || key,
    icon: platformLabels[key]?.icon || Layers,
    ...val,
  }));
  const maxPlatformRevenue = Math.max(...platformEntries.map(e => e.revenue), 1);

  return (
    <div className="space-y-6" data-testid="panel-ads-partners-oversikt">
      <div className="flex items-center gap-2 mb-2">
        <Handshake size={18} className="text-[#D4AF37]" />
        <h2 className="text-lg font-serif text-[#1C1C1C]">Ads Partners — Oversikt</h2>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <KPICard icon={Eye} label="Totale visninger" value={totalVisitors.toLocaleString("nb-NO")} />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={totalConversions.toLocaleString("nb-NO")} />
        <KPICard icon={DollarSign} label="Inntekt" value={formatKr(totalRevenue)} />
        <KPICard icon={Target} label="ROAS" value={`${roas}x`} />
        <KPICard icon={Layers} label="Aktive kampanjer" value={String(activeCampaigns)} />
        <KPICard icon={Users} label="Aktive partnere" value={String(partners.filter(p => p.isActive).length)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-stone-200 p-5">
          <h3 className="text-sm font-bold text-stone-800 mb-4">Topp partnere etter inntekt</h3>
          {topPartners.length === 0 ? (
            <p className="text-xs text-stone-400 py-4 text-center">Ingen partnere registrert</p>
          ) : (
            <div className="space-y-3">
              {topPartners.map((p, i) => (
                <div key={p.id} className="flex items-center gap-3" data-testid={`top-partner-${p.id}`}>
                  <span className="text-[10px] font-bold text-[#D4AF37] w-4">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-stone-800 truncate">{p.name}</span>
                      <span className={`text-[8px] px-1 py-0.5 ${p.isActive ? "bg-[#D4AF37]/10 text-[#B8941F]" : "bg-stone-100 text-stone-500"}`}>
                        {p.isActive ? "Aktiv" : "Inaktiv"}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-[10px] text-stone-500">
                      <span>{p.visitors.toLocaleString("nb-NO")} visn.</span>
                      <span>{p.conversions} konv.</span>
                    </div>
                  </div>
                  <span className="text-sm font-bold text-stone-800">{formatKr(p.revenue)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-stone-200 p-5">
          <h3 className="text-sm font-bold text-stone-800 mb-4">Ytelse per plattform</h3>
          {platformEntries.length === 0 ? (
            <p className="text-xs text-stone-400 py-4 text-center">Ingen kampanjer registrert</p>
          ) : (
            <div className="space-y-4">
              {platformEntries.map(t => (
                <div key={t.key} data-testid={`type-perf-${t.key}`}>
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <t.icon size={12} className="text-stone-400" />
                      <span className="text-xs text-stone-800 font-medium">{t.label}</span>
                      <span className="text-[9px] text-stone-400">{t.count} kampanjer</span>
                    </div>
                    <span className="text-xs font-bold text-stone-800">{formatKr(t.revenue)}</span>
                  </div>
                  <div className="h-1.5 bg-stone-200 overflow-hidden">
                    <div className="h-full bg-[#D4AF37]" style={{ width: `${(t.revenue / maxPlatformRevenue) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-6">
            <h4 className="text-xs font-bold text-stone-800 mb-3">Aktive kampanjer</h4>
            {campaigns.filter(c => c.status === "active").length === 0 ? (
              <p className="text-xs text-stone-400 text-center py-2">Ingen aktive kampanjer</p>
            ) : (
              <div className="space-y-2">
                {campaigns.filter(c => c.status === "active").map(c => {
                  const partner = partners.find(p => p.campaigns.includes(c.id));
                  return (
                    <div key={c.id} className="flex items-center justify-between py-1.5 border-b border-stone-100 last:border-0" data-testid={`active-campaign-${c.id}`}>
                      <div>
                        <span className="text-xs text-stone-800">{c.name}</span>
                        {partner && <span className="text-[9px] text-stone-400 ml-2">{partner.name}</span>}
                      </div>
                      <div className="flex items-center gap-3 text-[10px] text-stone-500">
                        {c.platform && <span className="uppercase text-[8px] px-1 py-0.5 bg-stone-100 text-stone-500">{c.platform}</span>}
                        <span>{formatKr(c.spent)} / {formatKr(c.budget)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PartnereKampanjer() {
  const { data, isLoading } = useAdsPartnersOverview();
  const queryClient = useQueryClient();
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [expandedCampaign, setExpandedCampaign] = useState<string | null>(null);
  const [showPartnerForm, setShowPartnerForm] = useState(false);
  const [editingPartner, setEditingPartner] = useState<PartnerData | null>(null);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 size={24} className="animate-spin text-stone-400" />
      </div>
    );
  }

  const partners = data?.partners || [];
  const campaigns = data?.campaigns || [];

  const selectedPartner = partners.find(p => p.id === selectedPartnerId);
  const partnerCampaigns = selectedPartnerId
    ? campaigns.filter(c => c.partnerId === selectedPartnerId)
    : campaigns;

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
          onSaved={() => {
            setShowPartnerForm(false);
            setEditingPartner(null);
            queryClient.invalidateQueries({ queryKey: ["admin-ads-partners-overview"] });
          }}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 space-y-2">
          <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2">Partnere</h3>
          {partners.length === 0 ? (
            <div className="bg-white border border-stone-200 p-6 text-center">
              <Users size={24} className="mx-auto text-stone-300 mb-2" />
              <p className="text-xs text-stone-400">Ingen partnere registrert</p>
            </div>
          ) : partners.map(p => (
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
                    <span className={`text-[8px] px-1 py-0.5 ${p.isActive ? "bg-[#D4AF37]/10 text-[#B8941F]" : "bg-stone-100 text-stone-500"}`}>
                      {p.isActive ? "Aktiv" : "Inaktiv"}
                    </span>
                  </div>
                  <p className="text-[10px] mt-0.5 text-stone-400">{p.email}</p>
                </div>
                <div className="text-right">
                  <p className={`text-xs font-bold ${selectedPartnerId === p.id ? "text-white" : "text-stone-700"}`}>{formatKr(p.revenue)}</p>
                  <p className="text-[9px] text-stone-400">{p.campaigns.length} kampanjer</p>
                </div>
              </div>
              <div className="flex items-center gap-2 mt-2">
                <button
                  onClick={(e) => { e.stopPropagation(); setEditingPartner(p); setShowPartnerForm(true); }}
                  className="text-[9px] px-1.5 py-0.5 text-stone-400 hover:text-[#D4AF37]"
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
            <CampaignCard
              key={campaign.id}
              campaign={campaign}
              partners={partners}
              expanded={expandedCampaign === campaign.id}
              onToggle={() => setExpandedCampaign(expandedCampaign === campaign.id ? null : campaign.id)}
            />
          ))}
          {partnerCampaigns.length === 0 && (
            <div className="bg-white border border-stone-200 p-8 text-center">
              <Layers size={32} className="mx-auto text-stone-300 mb-2" />
              <p className="text-sm text-stone-500">
                {selectedPartner ? "Ingen kampanjer for denne partneren" : "Ingen kampanjer registrert"}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PartnerFormPanel({ partner, onClose, onSaved }: {
  partner: PartnerData | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(partner?.name || "");
  const [email, setEmail] = useState(partner?.email || "");
  const [password, setPassword] = useState("");

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, string> = { name, email };
      if (!partner) body.password = password;
      const url = partner ? `/api/admin/partners/${partner.id}` : "/api/admin/partners";
      const res = await fetch(url, {
        method: partner ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Feil ved lagring");
      }
      return res.json();
    },
    onSuccess: () => onSaved(),
  });

  return (
    <div className="bg-white border border-stone-200 p-4 space-y-3" data-testid="form-partner">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-stone-700">{partner ? "Rediger partner" : "Opprett ny partner"}</h3>
        <button onClick={onClose} className="text-stone-400 hover:text-stone-600" data-testid="button-close-partner-form"><X size={14} /></button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-[10px] font-medium text-stone-500 mb-1">Navn</label>
          <input type="text" value={name} onChange={e => setName(e.target.value)} className="w-full border border-stone-200 px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]" placeholder="Partner navn" data-testid="input-partner-name" />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-stone-500 mb-1">E-post</label>
          <input type="email" value={email} onChange={e => setEmail(e.target.value)} className="w-full border border-stone-200 px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]" placeholder="partner@firma.no" data-testid="input-partner-email" />
        </div>
        {!partner && (
          <div>
            <label className="block text-[10px] font-medium text-stone-500 mb-1">Passord</label>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} className="w-full border border-stone-200 px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]" placeholder="Minst 6 tegn" data-testid="input-partner-password" />
          </div>
        )}
      </div>
      {saveMutation.error && (
        <p className="text-xs text-stone-500">{(saveMutation.error as Error).message}</p>
      )}
      <div className="flex items-center gap-2 pt-1">
        <button
          onClick={() => saveMutation.mutate()}
          disabled={saveMutation.isPending || !name || !email || (!partner && password.length < 6)}
          className="flex items-center gap-1 text-xs bg-[#D4AF37] hover:bg-[#C4A030] text-black px-4 py-1.5 font-medium disabled:opacity-50"
          data-testid="button-save-partner"
        >
          {saveMutation.isPending ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
          {partner ? "Oppdater" : "Opprett"}
        </button>
        <button onClick={onClose} className="text-xs text-stone-500 hover:text-stone-700 px-3 py-1.5" data-testid="button-cancel-partner">Avbryt</button>
      </div>
    </div>
  );
}

const statusColors: Record<string, string> = {
  active: "bg-[#D4AF37]/10 text-[#B8941F]",
  paused: "bg-stone-200 text-stone-600",
  completed: "bg-stone-100 text-stone-600",
  draft: "bg-stone-100 text-stone-500",
};
const statusLabels: Record<string, string> = { active: "Aktiv", paused: "Pauset", completed: "Fullført", draft: "Utkast" };

function CampaignCard({ campaign, partners, expanded, onToggle }: {
  campaign: CampaignData;
  partners: PartnerData[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const partner = partners.find(p => p.campaigns.includes(campaign.id));
  const ctr = campaign.impressions > 0 ? ((campaign.clicks / campaign.impressions) * 100).toFixed(2) : "0";

  return (
    <div className="bg-white border border-stone-200" data-testid={`campaign-card-${campaign.id}`}>
      <button onClick={onToggle} className="w-full text-left p-4 flex items-center justify-between hover:bg-stone-50 transition-colors" data-testid={`button-toggle-campaign-${campaign.id}`}>
        <div className="flex items-center gap-3 flex-1">
          {expanded ? <ChevronDown size={14} className="text-stone-400" /> : <ChevronRight size={14} className="text-stone-400" />}
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-stone-800">{campaign.name}</span>
              <span className={`text-[8px] px-1.5 py-0.5 ${statusColors[campaign.status] || "bg-stone-100 text-stone-500"}`}>
                {statusLabels[campaign.status] || campaign.status}
              </span>
              {campaign.platform && (
                <span className="text-[8px] px-1.5 py-0.5 bg-stone-100 text-stone-500 uppercase">{campaign.platform}</span>
              )}
              {campaign.pricingModel && (
                <span className="text-[8px] px-1.5 py-0.5 bg-[#D4AF37]/10 text-[#B8941F]">{campaign.pricingModel}</span>
              )}
            </div>
            <p className="text-[10px] text-stone-400 mt-0.5">
              {partner?.name || "Ingen partner"} · Budsjett: {formatKr(campaign.budget)} · Brukt: {formatKr(campaign.spent)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4 text-right text-[10px] text-stone-500">
          <div><span className="block text-xs font-medium text-stone-700">{campaign.impressions.toLocaleString("nb-NO")}</span>Visninger</div>
          <div><span className="block text-xs font-medium text-stone-700">{ctr}%</span>CTR</div>
          <div><span className="block text-xs font-medium text-stone-700">{campaign.conversions}</span>Konv.</div>
          <div><span className="block text-xs font-bold text-stone-800">{formatKr(campaign.revenue)}</span>Inntekt</div>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-stone-100 px-4 pb-4">
          <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3 text-[10px]">
            <div className="bg-stone-50 p-2">
              <span className="text-stone-500">Varianter</span>
              <p className="text-sm font-bold text-stone-800">{campaign.variantCount}</p>
              <span className="text-stone-400">{campaign.activeVariants} aktive</span>
            </div>
            <div className="bg-stone-50 p-2">
              <span className="text-stone-500">Adsets</span>
              <p className="text-sm font-bold text-stone-800">{campaign.adSets.length}</p>
              <span className="text-stone-400">{campaign.adSets.map(s => s.format).filter(Boolean).join(", ") || "—"}</span>
            </div>
            <div className="bg-stone-50 p-2">
              <span className="text-stone-500">Totale klikk</span>
              <p className="text-sm font-bold text-stone-800">{campaign.clicks.toLocaleString("nb-NO")}</p>
            </div>
            <div className="bg-stone-50 p-2">
              <span className="text-stone-500">ROAS</span>
              <p className="text-sm font-bold text-stone-800">{campaign.spent > 0 ? (campaign.revenue / campaign.spent).toFixed(1) : "—"}x</p>
            </div>
          </div>

          {campaign.adSets.length > 0 && (
            <div className="mt-3 space-y-1">
              <h4 className="text-[10px] font-bold text-stone-500 uppercase">Adsets</h4>
              {campaign.adSets.map(adset => (
                <div key={adset.id} className="flex items-center gap-2 py-1.5 px-3 bg-stone-50" data-testid={`adset-${adset.id}`}>
                  <Layers size={12} className="text-[#D4AF37]" />
                  <span className="text-xs text-stone-700">{adset.name}</span>
                  {adset.format && <span className="text-[8px] px-1 py-0.5 bg-stone-200 text-stone-500 uppercase">{adset.format}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export { AdminUrlBuilder as URLBuilder } from "./AdminUrlBuilder";

export { Sporingsrapporter, AIAnalyse } from "./AdsPartnersSeksjon-analytics";
