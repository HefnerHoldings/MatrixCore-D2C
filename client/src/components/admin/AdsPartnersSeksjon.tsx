import { useState, useEffect, useCallback } from "react";
import {
  Handshake, BarChart3, Users, Link2, TrendingUp, Sparkles,
  Plus, Edit2, X, Check, Copy, ChevronDown, ChevronRight,
  Target, DollarSign, ShoppingCart, Eye, MousePointerClick,
  RefreshCw, ArrowUpRight, ArrowDownRight, Minus, Filter,
  Layers, Image, FileText, Globe, ExternalLink, Zap
} from "lucide-react";

type AdsPartnersSection = "oversikt" | "partnere-kampanjer" | "url-builder" | "sporingsrapporter" | "ai-analyse";

const sectionMap: Record<string, AdsPartnersSection> = {
  oversikt: "oversikt",
  "partnere-kampanjer": "partnere-kampanjer",
  partnere: "partnere-kampanjer",
  "url-builder": "url-builder",
  sporingsrapporter: "sporingsrapporter",
  "ai-analyse": "ai-analyse",
};

interface AdsPartnersSeksjonProps {
  initialSection?: string;
}

const MOCK_PARTNERS = [
  { id: "p1", name: "VG Native", email: "native@vg.no", isActive: true, accessLevel: "write" as const, campaigns: ["c1", "c2"], revenue: 245000, conversions: 312, visitors: 18500 },
  { id: "p2", name: "Dagbladet Content", email: "content@db.no", isActive: true, accessLevel: "read" as const, campaigns: ["c3"], revenue: 178000, conversions: 198, visitors: 14200 },
  { id: "p3", name: "Nettavisen Display", email: "display@nettavisen.no", isActive: true, accessLevel: "write" as const, campaigns: ["c4", "c5"], revenue: 132000, conversions: 156, visitors: 22400 },
  { id: "p4", name: "Influencer Anna K", email: "anna@influencer.no", isActive: false, accessLevel: "read" as const, campaigns: ["c6"], revenue: 45000, conversions: 67, visitors: 5600 },
  { id: "p5", name: "Aller Media", email: "ads@aller.no", isActive: true, accessLevel: "write" as const, campaigns: ["c7"], revenue: 198000, conversions: 245, visitors: 16800 },
];

const MOCK_CAMPAIGNS = [
  { id: "c1", name: "Sommerkampanje 2026", partnerId: "p1", type: "native" as const, model: "CPC" as const, costPerUnit: 4.5, budget: 50000, spent: 32000, status: "active" as const,
    adsets: [
      { id: "as1", format: "native" as const, name: "Native artikler", ads: [
        { id: "ad1", name: "Variant A - Sommerglød", landingPage: "/produkter/solkrem-spf50", trackingUrl: "", impressions: 45000, clicks: 1800, conversions: 95, revenue: 78000 },
        { id: "ad2", name: "Variant B - Strandklar", landingPage: "/produkter/bronzing-olje", trackingUrl: "", impressions: 38000, clicks: 1520, conversions: 72, revenue: 54000 },
      ]},
    ]},
  { id: "c2", name: "Høstkolleksjon", partnerId: "p1", type: "content" as const, model: "CPA" as const, costPerUnit: 85, budget: 30000, spent: 18500, status: "active" as const,
    adsets: [
      { id: "as2", format: "content" as const, name: "Sponset innhold", placementTypes: ["artikkel", "guide"], ads: [
        { id: "ad3", name: "Hudpleie-guide", landingPage: "/guider/hudpleie-host", trackingUrl: "", impressions: 28000, clicks: 1120, conversions: 48, revenue: 42000 },
      ]},
    ]},
  { id: "c3", name: "Dagbladet Native Q2", partnerId: "p2", type: "native" as const, model: "CPM" as const, costPerUnit: 120, budget: 40000, spent: 28000, status: "active" as const,
    adsets: [
      { id: "as3", format: "native" as const, name: "Redaksjonelt native", ads: [
        { id: "ad4", name: "Anti-age fokus", landingPage: "/produkter/anti-age-serum", trackingUrl: "", impressions: 52000, clicks: 2080, conversions: 110, revenue: 98000 },
        { id: "ad5", name: "Dagrutine", landingPage: "/guider/morgenrutine", trackingUrl: "", impressions: 31000, clicks: 1240, conversions: 58, revenue: 45000 },
      ]},
    ]},
  { id: "c4", name: "Display Banner Kampanje", partnerId: "p3", type: "display" as const, model: "CPM" as const, costPerUnit: 85, budget: 25000, spent: 15000, status: "active" as const,
    adsets: [
      { id: "as4", format: "display" as const, name: "Bannere", bannerSizes: ["300x250", "728x90", "160x600"], ads: [
        { id: "ad6", name: "Produktbanner", landingPage: "/produkter", trackingUrl: "", impressions: 120000, clicks: 2400, conversions: 86, revenue: 72000 },
      ]},
    ]},
  { id: "c5", name: "Retargeting Display", partnerId: "p3", type: "display" as const, model: "CPC" as const, costPerUnit: 3.2, budget: 15000, spent: 8500, status: "paused" as const,
    adsets: [
      { id: "as5", format: "display" as const, name: "Retargeting", bannerSizes: ["300x250", "320x50"], ads: [
        { id: "ad7", name: "Forlatte handlekurver", landingPage: "/handlekurv", trackingUrl: "", impressions: 65000, clicks: 1950, conversions: 42, revenue: 38000 },
      ]},
    ]},
  { id: "c6", name: "Influencer Pakke", partnerId: "p4", type: "content" as const, model: "flat" as const, costPerUnit: 15000, budget: 15000, spent: 15000, status: "completed" as const,
    adsets: [
      { id: "as6", format: "content" as const, name: "Instagram + blogg", placementTypes: ["instagram", "blogg"], ads: [
        { id: "ad8", name: "Produktanmeldelse", landingPage: "/produkter/favoritter", trackingUrl: "", impressions: 18000, clicks: 900, conversions: 67, revenue: 45000 },
      ]},
    ]},
  { id: "c7", name: "Aller Premium Content", partnerId: "p5", type: "native" as const, model: "CPA" as const, costPerUnit: 95, budget: 45000, spent: 32000, status: "active" as const,
    adsets: [
      { id: "as7", format: "native" as const, name: "Premium native", ads: [
        { id: "ad9", name: "Luksus hudpleie", landingPage: "/produkter/premium-linje", trackingUrl: "", impressions: 42000, clicks: 2100, conversions: 145, revenue: 128000 },
        { id: "ad10", name: "Gavesett", landingPage: "/produkter/gavesett", trackingUrl: "", impressions: 28000, clicks: 1400, conversions: 100, revenue: 70000 },
      ]},
    ]},
];

const LANDING_PAGES = [
  { path: "/produkter/solkrem-spf50", name: "Solkrem SPF50", convRate: 5.3, bounce: 32, avgTime: "2:45" },
  { path: "/produkter/bronzing-olje", name: "Bronzing Olje", convRate: 4.7, bounce: 38, avgTime: "2:12" },
  { path: "/guider/hudpleie-host", name: "Hudpleie Guide", convRate: 4.3, bounce: 28, avgTime: "3:50" },
  { path: "/produkter/anti-age-serum", name: "Anti-Age Serum", convRate: 5.6, bounce: 30, avgTime: "2:30" },
  { path: "/guider/morgenrutine", name: "Morgenrutine", convRate: 4.1, bounce: 35, avgTime: "4:10" },
  { path: "/produkter", name: "Produktoversikt", convRate: 3.2, bounce: 42, avgTime: "1:55" },
  { path: "/handlekurv", name: "Handlekurv", convRate: 2.2, bounce: 55, avgTime: "1:20" },
  { path: "/produkter/favoritter", name: "Favoritter", convRate: 7.4, bounce: 22, avgTime: "3:05" },
  { path: "/produkter/premium-linje", name: "Premium Linje", convRate: 6.1, bounce: 25, avgTime: "2:55" },
  { path: "/produkter/gavesett", name: "Gavesett", convRate: 5.8, bounce: 27, avgTime: "2:40" },
];

function formatKr(value: number): string {
  return value.toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + " kr";
}

function generateTrackingUrl(campaignId: string, adsetId: string, adId: string, landingPage: string): string {
  return `${window.location.origin}${landingPage}?utm_source=partner&utm_medium=paid&utm_campaign=${campaignId}&utm_content=${adId}&adset=${adsetId}`;
}

function generatePixelSnippet(campaignId: string, adId: string): string {
  return `<img src="${window.location.origin}/api/track/impression?cid=${campaignId}&aid=${adId}" width="1" height="1" style="display:none" />`;
}

function CopyBtn({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);
  return (
    <button onClick={handleCopy} className="inline-flex items-center gap-1 text-[10px] text-stone-400 hover:text-[#D4AF37] transition-colors" data-testid={`button-copy-${label || "text"}`}>
      {copied ? <Check size={10} className="text-emerald-500" /> : <Copy size={10} />}
      {copied ? "Kopiert!" : "Kopier"}
    </button>
  );
}

function KPICard({ icon: Icon, label, value, sub, trend }: { icon: any; label: string; value: string; sub?: string; trend?: number }) {
  return (
    <div className="bg-[#1C1C1C] border border-stone-700/50 p-4" data-testid={`kpi-${label.toLowerCase().replace(/\s/g, "-")}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="w-7 h-7 flex items-center justify-center text-stone-500"><Icon size={14} /></div>
        {trend !== undefined && (
          <span className={`flex items-center gap-0.5 text-[10px] font-medium ${trend > 0 ? "text-emerald-400" : trend < 0 ? "text-red-400" : "text-stone-500"}`}>
            {trend > 0 ? <ArrowUpRight size={10} /> : trend < 0 ? <ArrowDownRight size={10} /> : <Minus size={10} />}
            {Math.abs(trend)}%
          </span>
        )}
      </div>
      <p className="text-xl font-bold text-white">{value}</p>
      <p className="text-[10px] text-stone-400 mt-1">{label}</p>
      {sub && <p className="text-[9px] text-stone-500 mt-0.5">{sub}</p>}
    </div>
  );
}

export function AdsPartnersSeksjon({ initialSection }: AdsPartnersSeksjonProps) {
  const resolveSection = (s?: string): AdsPartnersSection => {
    if (!s) return "oversikt";
    return sectionMap[s] ?? "oversikt";
  };

  const [activeSection, setActiveSection] = useState<AdsPartnersSection>(resolveSection(initialSection));

  useEffect(() => {
    setActiveSection(resolveSection(initialSection));
  }, [initialSection]);

  return (
    <div data-testid="panel-ads-partners-seksjon">
      {activeSection === "oversikt" && <OversiktDashboard />}
      {activeSection === "partnere-kampanjer" && <PartnereKampanjer />}
      {activeSection === "url-builder" && <URLBuilder />}
      {activeSection === "sporingsrapporter" && <Sporingsrapporter />}
      {activeSection === "ai-analyse" && <AIAnalyse />}
    </div>
  );
}

function OversiktDashboard() {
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

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-px bg-stone-800">
        <KPICard icon={Eye} label="Totale besøkende" value={totalVisitors.toLocaleString("nb-NO")} trend={12} />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={totalConversions.toLocaleString("nb-NO")} trend={8} />
        <KPICard icon={DollarSign} label="Inntekt" value={formatKr(totalRevenue)} trend={15} />
        <KPICard icon={Target} label="ROAS" value={`${roas}x`} trend={5} />
        <KPICard icon={Layers} label="Aktive kampanjer" value={String(activeCampaigns)} />
        <KPICard icon={Users} label="Aktive partnere" value={String(MOCK_PARTNERS.filter(p => p.isActive).length)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#1C1C1C] border border-stone-700/50 p-5">
          <h3 className="text-sm font-bold text-white mb-4">Topp 5 partnere etter inntekt</h3>
          <div className="space-y-3">
            {topPartners.map((p, i) => (
              <div key={p.id} className="flex items-center gap-3" data-testid={`top-partner-${p.id}`}>
                <span className="text-[10px] font-bold text-[#D4AF37] w-4">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-white truncate">{p.name}</span>
                    <span className={`text-[8px] px-1 py-0.5 ${p.isActive ? "bg-emerald-900/50 text-emerald-400" : "bg-stone-800 text-stone-500"}`}>
                      {p.isActive ? "Aktiv" : "Inaktiv"}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-[10px] text-stone-400">
                    <span>{p.visitors.toLocaleString("nb-NO")} besøk</span>
                    <span>{p.conversions} konv.</span>
                  </div>
                </div>
                <span className="text-sm font-bold text-white">{formatKr(p.revenue)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#1C1C1C] border border-stone-700/50 p-5">
          <h3 className="text-sm font-bold text-white mb-4">Ytelse per kampanjetype</h3>
          <div className="space-y-4">
            {[
              { label: "Native", revenue: nativeRevenue, icon: FileText, count: MOCK_CAMPAIGNS.filter(c => c.type === "native").length },
              { label: "Display", revenue: displayRevenue, icon: Image, count: MOCK_CAMPAIGNS.filter(c => c.type === "display").length },
              { label: "Content", revenue: contentRevenue, icon: Globe, count: MOCK_CAMPAIGNS.filter(c => c.type === "content").length },
            ].map(t => (
              <div key={t.label} data-testid={`type-perf-${t.label.toLowerCase()}`}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <t.icon size={12} className="text-stone-500" />
                    <span className="text-xs text-white font-medium">{t.label}</span>
                    <span className="text-[9px] text-stone-500">{t.count} kampanjer</span>
                  </div>
                  <span className="text-xs font-bold text-white">{formatKr(t.revenue)}</span>
                </div>
                <div className="h-1.5 bg-stone-800 overflow-hidden">
                  <div className="h-full bg-[#D4AF37]" style={{ width: `${maxTypeRevenue > 0 ? (t.revenue / maxTypeRevenue) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6">
            <h4 className="text-xs font-bold text-white mb-3">Aktive kampanjer</h4>
            <div className="space-y-2">
              {MOCK_CAMPAIGNS.filter(c => c.status === "active").map(c => {
                const partner = MOCK_PARTNERS.find(p => p.id === c.partnerId);
                return (
                  <div key={c.id} className="flex items-center justify-between py-1.5 border-b border-stone-800 last:border-0" data-testid={`active-campaign-${c.id}`}>
                    <div>
                      <span className="text-xs text-white">{c.name}</span>
                      <span className="text-[9px] text-stone-500 ml-2">{partner?.name}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[10px] text-stone-400">
                      <span className="uppercase text-[8px] px-1 py-0.5 bg-stone-800 text-stone-400">{c.type}</span>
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

function PartnereKampanjer() {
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
                {"bannerSizes" in adset && (adset as any).bannerSizes && (
                  <span className="text-[8px] text-stone-400">{(adset as any).bannerSizes.join(", ")}</span>
                )}
                {"placementTypes" in adset && (adset as any).placementTypes && (
                  <span className="text-[8px] text-stone-400">{(adset as any).placementTypes.join(", ")}</span>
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

function URLBuilder() {
  const [filterCampaign, setFilterCampaign] = useState<string>("all");
  const [copiedAll, setCopiedAll] = useState<string | null>(null);

  const filteredCampaigns = filterCampaign === "all" ? MOCK_CAMPAIGNS : MOCK_CAMPAIGNS.filter(c => c.id === filterCampaign);

  const copyAllForAdset = (campaignId: string, adsetId: string, ads: any[]) => {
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

                      {adset.format === "display" && "bannerSizes" in adset && (adset as any).bannerSizes && (
                        <div className="p-2 bg-stone-50 border border-stone-100">
                          <span className="text-[9px] font-medium text-stone-500 block mb-1">Per-størrelse URLs</span>
                          {(adset as any).bannerSizes.map((size: string) => (
                            <div key={size} className="flex items-center justify-between py-1 border-b border-stone-100 last:border-0">
                              <span className="text-[9px] font-mono text-stone-500">{size}</span>
                              <CopyBtn text={`${trackingUrl}&size=${size}`} label={`size-${ad.id}-${size}`} />
                            </div>
                          ))}
                        </div>
                      )}

                      {adset.format === "content" && "placementTypes" in adset && (adset as any).placementTypes && (
                        <div className="p-2 bg-stone-50 border border-stone-100">
                          <span className="text-[9px] font-medium text-stone-500 block mb-1">Per-plassering URLs</span>
                          {(adset as any).placementTypes.map((placement: string) => (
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

function Sporingsrapporter() {
  const [filterPartner, setFilterPartner] = useState("all");
  const [filterCampaign, setFilterCampaign] = useState("all");
  const [filterPeriod, setFilterPeriod] = useState("30");

  const allAds = MOCK_CAMPAIGNS.flatMap(c =>
    c.adsets.flatMap(as =>
      as.ads.map(ad => ({
        ...ad,
        campaignId: c.id,
        campaignName: c.name,
        partnerId: c.partnerId,
        partnerName: MOCK_PARTNERS.find(p => p.id === c.partnerId)?.name || "",
        type: c.type,
        adsetName: as.name,
        format: as.format,
      }))
    )
  ).filter(ad => {
    if (filterPartner !== "all" && ad.partnerId !== filterPartner) return false;
    if (filterCampaign !== "all" && ad.campaignId !== filterCampaign) return false;
    return true;
  });

  const totalImpressions = allAds.reduce((s, a) => s + a.impressions, 0);
  const totalClicks = allAds.reduce((s, a) => s + a.clicks, 0);
  const totalConversions = allAds.reduce((s, a) => s + a.conversions, 0);
  const totalRevenue = allAds.reduce((s, a) => s + a.revenue, 0);
  const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";
  const convRate = totalClicks > 0 ? ((totalConversions / totalClicks) * 100).toFixed(1) : "0";
  const totalSpent = MOCK_CAMPAIGNS.filter(c => filterPartner === "all" || c.partnerId === filterPartner).filter(c => filterCampaign === "all" || c.id === filterCampaign).reduce((s, c) => s + c.spent, 0);
  const roas = totalSpent > 0 ? (totalRevenue / totalSpent).toFixed(1) : "0";

  const dailyData = Array.from({ length: 7 }, (_, i) => ({
    day: ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"][i],
    visitors: Math.round(totalImpressions / 7 * (0.7 + Math.random() * 0.6)),
    conversions: Math.round(totalConversions / 7 * (0.6 + Math.random() * 0.8)),
    revenue: Math.round(totalRevenue / 7 * (0.5 + Math.random() * 1.0)),
  }));
  const maxDailyVisitors = Math.max(...dailyData.map(d => d.visitors));

  const funnelSteps = [
    { label: "Visninger", value: totalImpressions, pct: 100 },
    { label: "Klikk", value: totalClicks, pct: totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0 },
    { label: "Landingsside", value: Math.round(totalClicks * 0.85), pct: totalImpressions > 0 ? (totalClicks * 0.85 / totalImpressions) * 100 : 0 },
    { label: "Handlekurv", value: Math.round(totalConversions * 1.4), pct: totalImpressions > 0 ? (totalConversions * 1.4 / totalImpressions) * 100 : 0 },
    { label: "Konvertering", value: totalConversions, pct: totalImpressions > 0 ? (totalConversions / totalImpressions) * 100 : 0 },
  ];

  return (
    <div className="space-y-4" data-testid="panel-ads-partners-sporingsrapporter">
      <div className="flex items-center gap-2 mb-2">
        <TrendingUp size={18} className="text-[#D4AF37]" />
        <h2 className="text-lg font-serif text-[#1C1C1C]">Sporingsrapporter</h2>
      </div>

      <div className="flex items-center gap-3 bg-white border border-stone-200 p-3" data-testid="filter-bar">
        <Filter size={12} className="text-stone-400" />
        <select value={filterPartner} onChange={(e) => setFilterPartner(e.target.value)} className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]" data-testid="select-filter-partner">
          <option value="all">Alle partnere</option>
          {MOCK_PARTNERS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={filterCampaign} onChange={(e) => setFilterCampaign(e.target.value)} className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]" data-testid="select-filter-campaign">
          <option value="all">Alle kampanjer</option>
          {MOCK_CAMPAIGNS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterPeriod} onChange={(e) => setFilterPeriod(e.target.value)} className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]" data-testid="select-filter-period">
          <option value="7">Siste 7 dager</option>
          <option value="30">Siste 30 dager</option>
          <option value="90">Siste 90 dager</option>
        </select>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-px bg-stone-800">
        <KPICard icon={Eye} label="Besøkende" value={totalImpressions.toLocaleString("nb-NO")} />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={totalConversions.toLocaleString("nb-NO")} />
        <KPICard icon={DollarSign} label="Inntekt" value={formatKr(totalRevenue)} />
        <KPICard icon={MousePointerClick} label="CTR" value={`${ctr}%`} />
        <KPICard icon={Target} label="ROAS" value={`${roas}x`} />
        <KPICard icon={TrendingUp} label="Konv.rate" value={`${convRate}%`} />
      </div>

      <div className="bg-white border border-stone-200 overflow-x-auto" data-testid="table-variant-breakdown">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-stone-50 border-b border-stone-200">
              <th className="text-left px-3 py-2 font-medium text-stone-500">Variant</th>
              <th className="text-left px-3 py-2 font-medium text-stone-500">Kampanje</th>
              <th className="text-left px-3 py-2 font-medium text-stone-500">Partner</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Visninger</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Klikk</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">CTR</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Konv.</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Konv.rate</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Inntekt</th>
            </tr>
          </thead>
          <tbody>
            {allAds.map(ad => {
              const adCtr = ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(2) : "0";
              const adConvRate = ad.clicks > 0 ? ((ad.conversions / ad.clicks) * 100).toFixed(1) : "0";
              return (
                <tr key={ad.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-variant-${ad.id}`}>
                  <td className="px-3 py-2 font-medium text-stone-800">{ad.name}</td>
                  <td className="px-3 py-2 text-stone-500">{ad.campaignName}</td>
                  <td className="px-3 py-2 text-stone-500">{ad.partnerName}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{ad.impressions.toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{ad.clicks.toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{adCtr}%</td>
                  <td className="px-3 py-2 text-right text-stone-600">{ad.conversions}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{adConvRate}%</td>
                  <td className="px-3 py-2 text-right font-medium text-stone-800">{formatKr(ad.revenue)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-stone-200 p-4" data-testid="panel-landing-comparison">
          <h3 className="text-xs font-bold text-stone-700 mb-3">Landingsside-sammenligning</h3>
          <div className="space-y-2">
            {LANDING_PAGES.slice(0, 6).map(lp => (
              <div key={lp.path} className="flex items-center justify-between py-1.5 border-b border-stone-100 last:border-0" data-testid={`lp-row-${lp.path}`}>
                <div>
                  <span className="text-xs text-stone-700">{lp.name}</span>
                  <span className="text-[9px] text-stone-400 font-mono ml-2">{lp.path}</span>
                </div>
                <div className="flex items-center gap-4 text-[10px] text-stone-500">
                  <span>{lp.convRate}% konv.</span>
                  <span>{lp.bounce}% bounce</span>
                  <span>{lp.avgTime} tid</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#1C1C1C] border border-stone-700/50 p-4" data-testid="panel-daily-trend">
          <h3 className="text-xs font-bold text-white mb-3">Daglig trend</h3>
          <div className="flex items-end gap-1 h-32">
            {dailyData.map((d, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                <div className="w-full flex flex-col items-center gap-0.5" style={{ height: "100px" }}>
                  <div
                    className="w-full bg-[#D4AF37] min-h-[2px]"
                    style={{ height: `${maxDailyVisitors > 0 ? (d.visitors / maxDailyVisitors) * 100 : 0}%`, marginTop: "auto" }}
                  />
                </div>
                <span className="text-[9px] text-stone-500">{d.day}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-4 mt-3 text-[9px] text-stone-400">
            <span>Snitt: {Math.round(dailyData.reduce((s, d) => s + d.visitors, 0) / 7).toLocaleString("nb-NO")} vis/dag</span>
            <span>{Math.round(dailyData.reduce((s, d) => s + d.conversions, 0) / 7)} konv/dag</span>
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 p-4" data-testid="panel-conversion-funnel">
        <h3 className="text-xs font-bold text-stone-700 mb-4">Konverteringstrakt</h3>
        <div className="space-y-2">
          {funnelSteps.map((step, i) => (
            <div key={step.label} className="flex items-center gap-3" data-testid={`funnel-step-${i}`}>
              <span className="text-[10px] text-stone-500 w-20">{step.label}</span>
              <div className="flex-1 h-6 bg-stone-100 overflow-hidden">
                <div
                  className="h-full bg-[#D4AF37] flex items-center px-2"
                  style={{ width: `${Math.max(step.pct, 2)}%` }}
                >
                  <span className="text-[9px] font-medium text-black whitespace-nowrap">{step.value.toLocaleString("nb-NO")}</span>
                </div>
              </div>
              <span className="text-[10px] text-stone-400 w-12 text-right">{step.pct.toFixed(1)}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AIAnalyse() {
  const [scope, setScope] = useState<{ type: "all" | "partner" | "campaign"; id?: string }>({ type: "all" });
  const [isRefreshing, setIsRefreshing] = useState(false);

  const scopedCampaigns = scope.type === "partner"
    ? MOCK_CAMPAIGNS.filter(c => c.partnerId === scope.id)
    : scope.type === "campaign"
    ? MOCK_CAMPAIGNS.filter(c => c.id === scope.id)
    : MOCK_CAMPAIGNS;

  const scoringData = scopedCampaigns.map(c => {
    const totalRev = c.adsets.flatMap(a => a.ads).reduce((s, ad) => s + ad.revenue, 0);
    const totalConv = c.adsets.flatMap(a => a.ads).reduce((s, ad) => s + ad.conversions, 0);
    const totalClicks = c.adsets.flatMap(a => a.ads).reduce((s, ad) => s + ad.clicks, 0);
    const totalImpr = c.adsets.flatMap(a => a.ads).reduce((s, ad) => s + ad.impressions, 0);
    const roas = c.spent > 0 ? totalRev / c.spent : 0;
    const score = Math.min(100, Math.round(roas * 15 + (totalConv > 100 ? 20 : totalConv * 0.2) + (totalClicks / Math.max(totalImpr, 1) * 100 * 5)));
    return {
      id: c.id, name: c.name, partnerId: c.partnerId,
      partnerName: MOCK_PARTNERS.find(p => p.id === c.partnerId)?.name || "",
      type: c.type, score, roas, conversions: totalConv, revenue: totalRev, spent: c.spent,
      recommendation: score >= 70 ? "increase" as const : score >= 40 ? "observe" as const : "pause" as const,
    };
  }).sort((a, b) => b.score - a.score);

  const adsetScoring = scopedCampaigns.flatMap(c =>
    c.adsets.map(as => {
      const totalRev = as.ads.reduce((s, ad) => s + ad.revenue, 0);
      const totalConv = as.ads.reduce((s, ad) => s + ad.conversions, 0);
      const totalClicks = as.ads.reduce((s, ad) => s + ad.clicks, 0);
      const totalImpr = as.ads.reduce((s, ad) => s + ad.impressions, 0);
      const ctr = totalImpr > 0 ? (totalClicks / totalImpr) * 100 : 0;
      const score = Math.min(100, Math.round(ctr * 8 + (totalConv > 50 ? 30 : totalConv * 0.6)));
      return { id: as.id, name: as.name, campaignName: c.name, format: as.format, score, conversions: totalConv, revenue: totalRev,
        recommendation: score >= 70 ? "increase" as const : score >= 40 ? "observe" as const : "pause" as const };
    })
  ).sort((a, b) => b.score - a.score);

  const variantScoring = scopedCampaigns.flatMap(c =>
    c.adsets.flatMap(as =>
      as.ads.map(ad => {
        const ctr = ad.impressions > 0 ? (ad.clicks / ad.impressions) * 100 : 0;
        const convRate = ad.clicks > 0 ? (ad.conversions / ad.clicks) * 100 : 0;
        const score = Math.min(100, Math.round(ctr * 5 + convRate * 4 + (ad.revenue > 50000 ? 20 : ad.revenue / 2500)));
        return { id: ad.id, name: ad.name, campaignName: c.name, adsetName: as.name, score, revenue: ad.revenue, conversions: ad.conversions,
          recommendation: score >= 70 ? "increase" as const : score >= 40 ? "observe" as const : "pause" as const };
      })
    )
  ).sort((a, b) => b.score - a.score);

  const recColors = { increase: "bg-emerald-900/30 text-emerald-400 border-emerald-700/30", observe: "bg-amber-900/30 text-amber-400 border-amber-700/30", pause: "bg-red-900/30 text-red-400 border-red-700/30" };
  const recLabels = { increase: "Øk budsjett", observe: "Observer", pause: "Pause" };
  const recIcons = { increase: ArrowUpRight, observe: Eye, pause: X };

  const nativeScore = Math.round(scoringData.filter(s => s.type === "native").reduce((sum, s) => sum + s.score, 0) / Math.max(scoringData.filter(s => s.type === "native").length, 1));
  const displayScore = Math.round(scoringData.filter(s => s.type === "display").reduce((sum, s) => sum + s.score, 0) / Math.max(scoringData.filter(s => s.type === "display").length, 1));
  const contentScore = Math.round(scoringData.filter(s => s.type === "content").reduce((sum, s) => sum + s.score, 0) / Math.max(scoringData.filter(s => s.type === "content").length, 1));

  const actionItems = [
    { priority: "high", text: "Øk budsjett for \"Anti-age fokus\" varianten — høyest ROAS i porteføljen", type: "increase" as const },
    { priority: "high", text: "Flytt budsjett fra display retargeting til native kampanjer — bedre konverteringsrate", type: "increase" as const },
    { priority: "medium", text: "Test nye landingssider for \"Strandklar\" varianten — bounce rate over 38%", type: "observe" as const },
    { priority: "medium", text: "Vurder å reaktivere Influencer Anna K med oppdatert innhold", type: "observe" as const },
    { priority: "low", text: "Pause \"Forlatte handlekurver\" retargeting — lav konverteringsrate vs kostnad", type: "pause" as const },
  ];

  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => setIsRefreshing(false), 2000);
  };

  return (
    <div className="space-y-4" data-testid="panel-ads-partners-ai-analyse">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <Sparkles size={18} className="text-[#D4AF37]" />
          <h2 className="text-lg font-serif text-[#1C1C1C]">AI Analyse</h2>
        </div>
        <button
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="flex items-center gap-1 text-xs bg-[#D4AF37] hover:bg-[#C4A030] text-black px-3 py-1.5 font-medium disabled:opacity-50"
          data-testid="button-refresh-analysis"
        >
          <RefreshCw size={12} className={isRefreshing ? "animate-spin" : ""} />
          {isRefreshing ? "Oppdaterer..." : "Oppdater analyse"}
        </button>
      </div>

      <div className="flex items-center gap-3 bg-white border border-stone-200 p-3" data-testid="scope-selector">
        <span className="text-[10px] font-medium text-stone-500">Scope:</span>
        <button onClick={() => setScope({ type: "all" })} className={`text-xs px-2 py-1 ${scope.type === "all" ? "bg-[#D4AF37] text-black font-medium" : "bg-stone-100 text-stone-500 hover:bg-stone-200"}`} data-testid="button-scope-all">Alle</button>
        {MOCK_PARTNERS.filter(p => p.isActive).map(p => (
          <button key={p.id} onClick={() => setScope({ type: "partner", id: p.id })} className={`text-xs px-2 py-1 ${scope.type === "partner" && scope.id === p.id ? "bg-[#D4AF37] text-black font-medium" : "bg-stone-100 text-stone-500 hover:bg-stone-200"}`} data-testid={`button-scope-partner-${p.id}`}>{p.name}</button>
        ))}
      </div>

      <div className="bg-[#1C1C1C] border border-stone-700/50 p-5" data-testid="scoring-table-campaigns">
        <h3 className="text-sm font-bold text-white mb-4">Kampanje-scoring (0–100)</h3>
        <div className="space-y-2">
          {scoringData.map((item, i) => {
            const RecIcon = recIcons[item.recommendation];
            return (
              <div key={item.id} className="flex items-center gap-3 py-2 border-b border-stone-800 last:border-0" data-testid={`scoring-campaign-${item.id}`}>
                <span className="text-[10px] font-bold text-[#D4AF37] w-4">{i + 1}</span>
                <div className="w-10 h-10 flex items-center justify-center">
                  <div className={`w-9 h-9 flex items-center justify-center text-sm font-bold ${
                    item.score >= 70 ? "bg-emerald-900/30 text-emerald-400" : item.score >= 40 ? "bg-amber-900/30 text-amber-400" : "bg-red-900/30 text-red-400"
                  }`}>
                    {item.score}
                  </div>
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-xs text-white font-medium">{item.name}</span>
                  <span className="text-[9px] text-stone-500 ml-2">{item.partnerName}</span>
                </div>
                <div className="flex items-center gap-3 text-[10px] text-stone-400">
                  <span>{item.roas.toFixed(1)}x ROAS</span>
                  <span>{formatKr(item.revenue)}</span>
                </div>
                <span className={`flex items-center gap-1 text-[9px] px-2 py-0.5 border ${recColors[item.recommendation]}`}>
                  <RecIcon size={10} /> {recLabels[item.recommendation]}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#1C1C1C] border border-stone-700/50 p-5" data-testid="scoring-table-adsets">
          <h3 className="text-sm font-bold text-white mb-3">AdSet-scoring</h3>
          <div className="space-y-2">
            {adsetScoring.map(item => {
              const RecIcon = recIcons[item.recommendation];
              return (
                <div key={item.id} className="flex items-center gap-2 py-1.5 border-b border-stone-800 last:border-0" data-testid={`scoring-adset-${item.id}`}>
                  <div className={`w-7 h-7 flex items-center justify-center text-[10px] font-bold ${
                    item.score >= 70 ? "bg-emerald-900/30 text-emerald-400" : item.score >= 40 ? "bg-amber-900/30 text-amber-400" : "bg-red-900/30 text-red-400"
                  }`}>{item.score}</div>
                  <div className="flex-1 min-w-0">
                    <span className="text-[10px] text-white">{item.name}</span>
                    <span className="text-[8px] text-stone-500 ml-1">{item.campaignName}</span>
                  </div>
                  <span className={`flex items-center gap-0.5 text-[8px] px-1.5 py-0.5 border ${recColors[item.recommendation]}`}>
                    <RecIcon size={8} /> {recLabels[item.recommendation]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-[#1C1C1C] border border-stone-700/50 p-5" data-testid="scoring-table-variants">
          <h3 className="text-sm font-bold text-white mb-3">Variant-scoring</h3>
          <div className="space-y-2">
            {variantScoring.map(item => {
              const RecIcon = recIcons[item.recommendation];
              return (
                <div key={item.id} className="flex items-center gap-2 py-1.5 border-b border-stone-800 last:border-0" data-testid={`scoring-variant-${item.id}`}>
                  <div className={`w-7 h-7 flex items-center justify-center text-[10px] font-bold ${
                    item.score >= 70 ? "bg-emerald-900/30 text-emerald-400" : item.score >= 40 ? "bg-amber-900/30 text-amber-400" : "bg-red-900/30 text-red-400"
                  }`}>{item.score}</div>
                  <div className="flex-1 min-w-0">
                    <span className="text-[10px] text-white">{item.name}</span>
                    <span className="text-[8px] text-stone-500 ml-1">{item.adsetName}</span>
                  </div>
                  <span className="text-[9px] text-stone-400">{formatKr(item.revenue)}</span>
                  <span className={`flex items-center gap-0.5 text-[8px] px-1.5 py-0.5 border ${recColors[item.recommendation]}`}>
                    <RecIcon size={8} /> {recLabels[item.recommendation]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 p-4" data-testid="panel-lp-ai-comparison">
        <h3 className="text-xs font-bold text-stone-700 mb-3">Landingsside-sammenligning (AI)</h3>
        <div className="space-y-2">
          {LANDING_PAGES.sort((a, b) => b.convRate - a.convRate).slice(0, 5).map(lp => (
            <div key={lp.path} className="flex items-center gap-3 py-1.5 border-b border-stone-100 last:border-0">
              <div className={`w-7 h-7 flex items-center justify-center text-[10px] font-bold ${
                lp.convRate >= 5 ? "bg-emerald-50 text-emerald-700" : lp.convRate >= 3 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-600"
              }`}>{lp.convRate}%</div>
              <div className="flex-1 min-w-0">
                <span className="text-xs text-stone-700">{lp.name}</span>
                <span className="text-[9px] text-stone-400 font-mono ml-2">{lp.path}</span>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-stone-500">
                <span>{lp.bounce}% bounce</span>
                <span>{lp.avgTime} tid</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-[#1C1C1C] border border-stone-700/50 p-5" data-testid="panel-type-comparison">
        <h3 className="text-sm font-bold text-white mb-4">Type-sammenligning</h3>
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: "Native", score: nativeScore, icon: FileText },
            { label: "Display", score: displayScore, icon: Image },
            { label: "Content", score: contentScore, icon: Globe },
          ].map(t => (
            <div key={t.label} className="text-center" data-testid={`type-score-${t.label.toLowerCase()}`}>
              <div className={`w-16 h-16 mx-auto flex items-center justify-center text-xl font-bold mb-2 ${
                t.score >= 70 ? "bg-emerald-900/30 text-emerald-400" : t.score >= 40 ? "bg-amber-900/30 text-amber-400" : "bg-red-900/30 text-red-400"
              }`}>{t.score}</div>
              <div className="flex items-center justify-center gap-1">
                <t.icon size={12} className="text-stone-500" />
                <span className="text-xs text-white">{t.label}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-stone-200 p-4" data-testid="panel-action-items">
        <h3 className="text-xs font-bold text-stone-700 mb-3">Handlingspunkter</h3>
        <div className="space-y-2">
          {actionItems.map((item, i) => {
            const RecIcon = recIcons[item.type];
            const colors = {
              increase: "border-l-emerald-500 bg-emerald-50",
              observe: "border-l-amber-500 bg-amber-50",
              pause: "border-l-red-500 bg-red-50",
            };
            return (
              <div key={i} className={`flex items-start gap-2 p-2 border-l-2 ${colors[item.type]}`} data-testid={`action-item-${i}`}>
                <RecIcon size={12} className={`mt-0.5 ${item.type === "increase" ? "text-emerald-600" : item.type === "observe" ? "text-amber-600" : "text-red-600"}`} />
                <div>
                  <span className="text-[10px] font-medium text-stone-700">{item.text}</span>
                  <span className={`text-[8px] ml-2 px-1 py-0.5 ${item.priority === "high" ? "bg-red-100 text-red-600" : item.priority === "medium" ? "bg-amber-100 text-amber-600" : "bg-stone-100 text-stone-500"}`}>
                    {item.priority === "high" ? "Høy" : item.priority === "medium" ? "Medium" : "Lav"} prioritet
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
