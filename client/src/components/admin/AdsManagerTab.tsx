import { useState, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Plus, Megaphone, Target, TrendingUp, Copy, Check, Sparkles, 
  BarChart3, Trash2, Pause, Play, Archive, ChevronRight, ChevronLeft,
  Image, Upload, RefreshCw, Brain, Eye, DollarSign, MousePointerClick,
  ShoppingCart, Percent, Lightbulb, X, ExternalLink, Layers
} from "lucide-react";
import { InfoTooltip } from "@/components/ui/info-tooltip";

type View = "campaigns" | "campaign-detail" | "creative-detail" | "knowledge-base";

interface Campaign {
  id: string; name: string; objective: string; status: string;
  targetAudience: any; budget: number; budgetType: string;
  startDate: string; endDate: string; notes: string;
  totalSpend: number; totalConversions: number; totalRevenue: number;
  createdAt: string; updatedAt: string;
}

interface Creative {
  id: string; campaignId: string; name: string; copyFramework: string;
  primaryText: string; headline: string; description: string;
  callToAction: string; imageUrl: string; imagePath: string;
  landingPageUrl: string; status: string; aiGenerated: boolean;
  generationPrompt: string; generationContext: any;
  createdAt: string; updatedAt: string;
}

interface Variant {
  id: string; creativeId: string; campaignId: string; variantLabel: string;
  utmContent: string; primaryText: string; headline: string;
  description: string; callToAction: string; imageUrl: string;
  imagePath: string; trackingUrl: string; status: string;
  impressions: number; clicks: number; spend: number;
  conversions: number; revenue: number; cpa: number;
  roas: string; ctr: string; notes: string;
  createdAt: string; updatedAt: string;
}

const CTA_OPTIONS = [
  { value: "SHOP_NOW", label: "Kjøp nå" },
  { value: "LEARN_MORE", label: "Les mer" },
  { value: "SIGN_UP", label: "Registrer deg" },
  { value: "ORDER_NOW", label: "Bestill nå" },
  { value: "GET_OFFER", label: "Få tilbud" },
];

const FRAMEWORK_OPTIONS = [
  { value: "PAS", label: "PAS (Problem → Agitasjon → Løsning)" },
  { value: "AIDA", label: "AIDA (Oppmerksomhet → Interesse → Ønske → Handling)" },
  { value: "before_after", label: "Før/Etter (Transformasjon)" },
  { value: "social_proof", label: "Sosialt bevis (Anmeldelser & Resultater)" },
  { value: "ugc", label: "UGC-stil (Brukeropplevelse)" },
  { value: "benefit_focused", label: "Fordelsfokusert (Direkte fordeler)" },
];

const OBJECTIVE_OPTIONS = [
  { value: "conversions", label: "Konverteringer" },
  { value: "traffic", label: "Trafikk" },
  { value: "awareness", label: "Merkevarebevissthet" },
  { value: "engagement", label: "Engasjement" },
];

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  completed: "bg-blue-50 text-blue-700",
  archived: "bg-stone-100 text-stone-500",
  winner: "bg-emerald-50 text-emerald-700",
  loser: "bg-red-50 text-red-600",
};

function formatOre(ore: number): string {
  return (ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + " kr";
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);
  return (
    <button
      onClick={handleCopy}
      className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-[#D4AF37] transition-colors"
      data-testid={`button-copy-${label || 'text'}`}
    >
      {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
      {copied ? "Kopiert!" : (label || "Kopier")}
    </button>
  );
}

function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = {
    draft: "Utkast", active: "Aktiv", paused: "Pauset",
    completed: "Fullført", archived: "Arkivert", winner: "Vinner", loser: "Taper",
  };
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[status] || "bg-stone-100 text-stone-600"}`}>
      {labels[status] || status}
    </span>
  );
}

function KPICard({ icon: Icon, label, value, sub, color = "blue", tooltip }: { 
  icon: any; label: string; value: string; sub?: string; color?: string; tooltip?: string 
}) {
  const colorMap: Record<string, string> = {
    blue: "bg-blue-50 text-blue-600",
    emerald: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600",
    red: "bg-red-50 text-red-600",
    purple: "bg-purple-50 text-purple-600",
  };
  return (
    <div className="bg-white rounded-xl p-4 shadow-sm border border-stone-200" data-testid={`kpi-${label}`}>
      <div className="flex items-center justify-between mb-2">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${colorMap[color] || colorMap.blue}`}>
          <Icon size={16} />
        </div>
        {tooltip && <InfoTooltip text={tooltip} id={`ads-${label}`} />}
      </div>
      <p className="text-2xl font-bold text-[#1C1C1C]">{value}</p>
      <p className="text-xs text-stone-500 mt-1">{label}</p>
      {sub && <p className="text-[10px] text-stone-500 mt-0.5">{sub}</p>}
    </div>
  );
}

export default function AdsManagerTab() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>("campaigns");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [selectedCreativeId, setSelectedCreativeId] = useState<string | null>(null);
  const [showNewCampaign, setShowNewCampaign] = useState(false);
  const [showGenerateDialog, setShowGenerateDialog] = useState(false);
  const [showNewCreative, setShowNewCreative] = useState(false);

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const { data: creatives = [] } = useQuery<Creative[]>({
    queryKey: ["/api/admin/ads/creatives", selectedCampaignId],
    queryFn: () => apiRequest(`/api/admin/ads/creatives?campaignId=${selectedCampaignId}`),
    enabled: !!selectedCampaignId,
  });

  const { data: variants = [] } = useQuery<Variant[]>({
    queryKey: ["/api/admin/ads/variants", selectedCreativeId],
    queryFn: () => apiRequest(`/api/admin/ads/variants?creativeId=${selectedCreativeId}`),
    enabled: !!selectedCreativeId,
  });

  const { data: knowledgeBase } = useQuery({
    queryKey: ["/api/admin/ads/knowledge-base"],
    enabled: view === "knowledge-base",
  });

  const selectedCampaign = campaigns.find(c => c.id === selectedCampaignId);
  const selectedCreative = creatives.find(c => c.id === selectedCreativeId);

  const syncMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ads/sync-performance", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads"] });
    },
  });

  const navigateToCampaign = (id: string) => {
    setSelectedCampaignId(id);
    setView("campaign-detail");
  };

  const navigateToCreative = (id: string) => {
    setSelectedCreativeId(id);
    setView("creative-detail");
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          {view !== "campaigns" && (
            <button
              onClick={() => {
                if (view === "creative-detail") setView("campaign-detail");
                else { setView("campaigns"); setSelectedCampaignId(null); }
              }}
              className="p-2 rounded-lg hover:bg-stone-200 transition-colors"
              data-testid="button-back"
            >
              <ChevronLeft size={20} />
            </button>
          )}
          <div>
            <h2 className="text-2xl font-serif text-[#1C1C1C]">
              {view === "campaigns" && "Annonsehåndtering"}
              {view === "campaign-detail" && selectedCampaign?.name}
              {view === "creative-detail" && selectedCreative?.name}
              {view === "knowledge-base" && "Kunnskapsbase"}
            </h2>
            <p className="text-sm text-stone-500">
              {view === "campaigns" && "Opprett, test og optimaliser Facebook-annonser"}
              {view === "campaign-detail" && "Annonseinnhold og varianter"}
              {view === "creative-detail" && "Sammenlign varianter og resultater"}
              {view === "knowledge-base" && "Innsikt fra historiske annonseresultater"}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {view === "campaigns" && (
            <>
              <button
                onClick={() => setView("knowledge-base")}
                className="flex items-center gap-2 px-3 py-2 text-sm bg-white border border-stone-200 rounded-lg hover:bg-stone-50 transition-colors"
                data-testid="button-knowledge-base"
              >
                <Brain size={16} /> Kunnskapsbase
              </button>
              <button
                onClick={() => syncMutation.mutate()}
                disabled={syncMutation.isPending}
                className="flex items-center gap-2 px-3 py-2 text-sm bg-white border border-stone-200 rounded-lg hover:bg-stone-50 transition-colors"
                data-testid="button-sync"
              >
                <RefreshCw size={16} className={syncMutation.isPending ? "animate-spin" : ""} />
                Synk resultater
              </button>
              <button
                onClick={() => setShowNewCampaign(true)}
                className="flex items-center gap-2 px-4 py-2 text-sm bg-[#D4AF37] text-[#1C1C1C] rounded-lg hover:bg-[#C4A030] font-medium shadow-sm transition-colors"
                data-testid="button-new-campaign"
              >
                <Plus size={16} /> Ny kampanje
              </button>
            </>
          )}
          {view === "campaign-detail" && (
            <>
              <button
                onClick={() => setShowGenerateDialog(true)}
                className="flex items-center gap-2 px-4 py-2 text-sm bg-[#D4AF37] text-[#1C1C1C] rounded-lg hover:bg-[#C4A030] font-medium shadow-sm transition-colors"
                data-testid="button-generate-ads"
              >
                <Sparkles size={16} /> Generer annonser
              </button>
              <button
                onClick={() => setShowNewCreative(true)}
                className="flex items-center gap-2 px-3 py-2 text-sm bg-white border border-stone-200 rounded-lg hover:bg-stone-50 transition-colors"
                data-testid="button-new-creative"
              >
                <Plus size={16} /> Manuell annonse
              </button>
            </>
          )}
        </div>
      </div>

      {view === "campaigns" && <CampaignListView campaigns={campaigns} onSelect={navigateToCampaign} />}
      {view === "campaign-detail" && selectedCampaign && (
        <CampaignDetailView 
          campaign={selectedCampaign} 
          creatives={creatives} 
          onSelectCreative={navigateToCreative}
        />
      )}
      {view === "creative-detail" && selectedCreative && (
        <CreativeDetailView creative={selectedCreative} variants={variants} />
      )}
      {view === "knowledge-base" && <KnowledgeBaseView data={knowledgeBase} />}

      {showNewCampaign && (
        <NewCampaignDialog onClose={() => setShowNewCampaign(false)} />
      )}
      {showGenerateDialog && selectedCampaignId && (
        <GenerateAdsDialog campaignId={selectedCampaignId} onClose={() => setShowGenerateDialog(false)} />
      )}
      {showNewCreative && selectedCampaignId && (
        <NewCreativeDialog campaignId={selectedCampaignId} onClose={() => setShowNewCreative(false)} />
      )}
    </motion.div>
  );
}

function CampaignListView({ campaigns, onSelect }: { campaigns: Campaign[]; onSelect: (id: string) => void }) {
  if (campaigns.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-stone-200 p-12 text-center">
        <Megaphone size={48} className="mx-auto text-stone-300 mb-4" />
        <h3 className="text-lg font-medium text-[#1C1C1C] mb-2">Ingen kampanjer ennå</h3>
        <p className="text-sm text-stone-500">Opprett din første kampanje for å begynne å generere og teste annonser.</p>
      </div>
    );
  }

  const totalSpend = campaigns.reduce((s, c) => s + (c.totalSpend || 0), 0);
  const totalConv = campaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
  const totalRev = campaigns.reduce((s, c) => s + (c.totalRevenue || 0), 0);
  const avgCpa = totalConv > 0 ? Math.round(totalSpend / totalConv) : 0;

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <KPICard icon={DollarSign} label="Total forbruk" value={formatOre(totalSpend)} color="red" tooltip="Samlet annonseforbruk på tvers av alle kampanjer" />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={String(totalConv)} color="emerald" tooltip="Totalt antall konverteringer fra annonser" />
        <KPICard icon={TrendingUp} label="Omsetning" value={formatOre(totalRev)} color="blue" tooltip="Total omsetning generert fra annonseklikk" />
        <KPICard icon={Target} label="Snitt CPA" value={avgCpa > 0 ? formatOre(avgCpa) : "–"} color="amber" tooltip="Gjennomsnittlig kostnad per konvertering" />
      </div>

      <div className="space-y-3">
        {campaigns.map(campaign => {
          const cpa = campaign.totalConversions > 0 ? Math.round(campaign.totalSpend / campaign.totalConversions) : 0;
          const roas = campaign.totalSpend > 0 ? (campaign.totalRevenue / campaign.totalSpend).toFixed(1) : "0";
          return (
            <button
              key={campaign.id}
              onClick={() => onSelect(campaign.id)}
              className="w-full bg-white rounded-xl border border-stone-200 p-5 hover:border-[#D4AF37]/30 hover:shadow-md transition-all text-left group"
              data-testid={`card-campaign-${campaign.id}`}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-1">
                    <h3 className="text-lg font-medium text-[#1C1C1C] group-hover:text-[#D4AF37] transition-colors">{campaign.name}</h3>
                    <StatusBadge status={campaign.status} />
                    <span className="px-2 py-0.5 rounded-full text-xs bg-stone-100 text-stone-600">
                      {OBJECTIVE_OPTIONS.find(o => o.value === campaign.objective)?.label || campaign.objective}
                    </span>
                  </div>
                  {campaign.notes && <p className="text-sm text-stone-500 mt-1 line-clamp-1">{campaign.notes}</p>}
                </div>
                <div className="flex items-center gap-6 text-right">
                  <div>
                    <p className="text-sm font-medium text-[#1C1C1C]">{formatOre(campaign.totalSpend || 0)}</p>
                    <p className="text-[10px] text-stone-500">Forbruk</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#1C1C1C]">{campaign.totalConversions || 0}</p>
                    <p className="text-[10px] text-stone-500">Konv.</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#1C1C1C]">{cpa > 0 ? formatOre(cpa) : "–"}</p>
                    <p className="text-[10px] text-stone-500">CPA</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#1C1C1C]">{roas}x</p>
                    <p className="text-[10px] text-stone-500">ROAS</p>
                  </div>
                  <ChevronRight size={20} className="text-stone-300 group-hover:text-[#D4AF37] transition-colors" />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}

function CampaignDetailView({ campaign, creatives, onSelectCreative }: { 
  campaign: Campaign; creatives: Creative[]; onSelectCreative: (id: string) => void 
}) {
  const queryClient = useQueryClient();

  const updateMutation = useMutation({
    mutationFn: (data: any) => apiRequest(`/api/admin/ads/campaigns/${campaign.id}`, { method: "PUT", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] }),
  });

  const targeting = campaign.targetAudience as any;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <KPICard icon={DollarSign} label="Forbruk" value={formatOre(campaign.totalSpend || 0)} color="red" />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={String(campaign.totalConversions || 0)} color="emerald" />
        <KPICard icon={TrendingUp} label="Omsetning" value={formatOre(campaign.totalRevenue || 0)} color="blue" />
        <KPICard icon={Target} label="CPA" value={campaign.totalConversions > 0 ? formatOre(Math.round(campaign.totalSpend / campaign.totalConversions)) : "–"} color="amber" />
        <KPICard icon={Percent} label="ROAS" value={campaign.totalSpend > 0 ? (campaign.totalRevenue / campaign.totalSpend).toFixed(1) + "x" : "–"} color="purple" />
      </div>

      <div className="flex gap-2">
        {campaign.status !== "active" && (
          <button onClick={() => updateMutation.mutate({ status: "active" })} className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-emerald-50 text-emerald-700 rounded-lg hover:bg-emerald-100" data-testid="button-activate">
            <Play size={14} /> Aktiver
          </button>
        )}
        {campaign.status === "active" && (
          <button onClick={() => updateMutation.mutate({ status: "paused" })} className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-amber-50 text-amber-700 rounded-lg hover:bg-amber-100" data-testid="button-pause">
            <Pause size={14} /> Pause
          </button>
        )}
        <button onClick={() => updateMutation.mutate({ status: "archived" })} className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-stone-100 text-stone-600 rounded-lg hover:bg-stone-200" data-testid="button-archive">
          <Archive size={14} /> Arkiver
        </button>
      </div>

      {targeting && (
        <div className="bg-white rounded-xl border border-stone-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-[#1C1C1C]">Målgruppe & Targeting</h3>
            <CopyButton text={JSON.stringify(targeting, null, 2)} label="targeting" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
            {targeting.ageRange && (
              <div><p className="text-xs text-stone-500">Alder</p><p className="text-[#1C1C1C]">{targeting.ageRange}</p></div>
            )}
            {targeting.gender && (
              <div><p className="text-xs text-stone-500">Kjønn</p><p className="text-[#1C1C1C]">{targeting.gender}</p></div>
            )}
            {targeting.locations && (
              <div><p className="text-xs text-stone-500">Lokasjon</p><p className="text-[#1C1C1C]">{Array.isArray(targeting.locations) ? targeting.locations.join(", ") : targeting.locations}</p></div>
            )}
            {targeting.interests && (
              <div className="col-span-2">
                <p className="text-xs text-stone-500 mb-1">Interesser</p>
                <div className="flex flex-wrap gap-1">
                  {(Array.isArray(targeting.interests) ? targeting.interests : []).map((i: string, idx: number) => (
                    <span key={idx} className="px-2 py-0.5 bg-stone-100 rounded text-xs text-stone-600">{i}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div>
        <h3 className="text-sm font-semibold text-[#1C1C1C] mb-3">Annonseinnhold ({creatives.length})</h3>
        {creatives.length === 0 ? (
          <div className="bg-white rounded-xl border border-stone-200 p-8 text-center">
            <Layers size={32} className="mx-auto text-stone-300 mb-3" />
            <p className="text-sm text-stone-500">Ingen annonser ennå. Bruk "Generer annonser" for å lage AI-genererte varianter.</p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {creatives.map(creative => (
              <button
                key={creative.id}
                onClick={() => onSelectCreative(creative.id)}
                className="bg-white rounded-xl border border-stone-200 p-4 hover:border-[#D4AF37]/30 hover:shadow-md transition-all text-left group"
                data-testid={`card-creative-${creative.id}`}
              >
                {creative.imageUrl && (
                  <div className="w-full h-32 rounded-lg bg-stone-100 mb-3 overflow-hidden">
                    <img src={creative.imageUrl} alt="" className="w-full h-full object-cover" />
                  </div>
                )}
                <div className="flex items-center gap-2 mb-2">
                  <StatusBadge status={creative.status} />
                  {creative.aiGenerated && <span className="text-xs text-[#D4AF37]"><Sparkles size={12} className="inline" /> AI</span>}
                  <span className="text-[10px] text-stone-500">{FRAMEWORK_OPTIONS.find(f => f.value === creative.copyFramework)?.label?.split(" ")[0] || creative.copyFramework}</span>
                </div>
                <h4 className="text-sm font-medium text-[#1C1C1C] group-hover:text-[#D4AF37] transition-colors mb-1">{creative.name}</h4>
                {creative.headline && <p className="text-xs text-stone-600 line-clamp-1 mb-1">🔤 {creative.headline}</p>}
                {creative.primaryText && <p className="text-xs text-stone-500 line-clamp-2">{creative.primaryText}</p>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CreativeDetailView({ creative, variants }: { creative: Creative; variants: Variant[] }) {
  const queryClient = useQueryClient();

  const updateVariantMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => 
      apiRequest(`/api/admin/ads/variants/${id}`, { method: "PUT", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants"] }),
  });

  const copyAllForFB = (variant: Variant) => {
    const text = [
      `📝 PRIMÆRTEKST:`,
      variant.primaryText || "",
      "",
      `🔤 OVERSKRIFT: ${variant.headline || ""}`,
      `📋 BESKRIVELSE: ${variant.description || ""}`,
      `🔗 CTA: ${CTA_OPTIONS.find(c => c.value === variant.callToAction)?.label || variant.callToAction}`,
      "",
      `🔗 TRACKING URL:`,
      variant.trackingUrl || "",
    ].join("\n");
    navigator.clipboard.writeText(text);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-stone-200 p-5">
        <div className="flex items-center gap-3 mb-2">
          <StatusBadge status={creative.status} />
          {creative.aiGenerated && <span className="text-xs text-[#D4AF37]"><Sparkles size={12} className="inline" /> AI-generert</span>}
          <span className="text-xs text-stone-500">{FRAMEWORK_OPTIONS.find(f => f.value === creative.copyFramework)?.label || creative.copyFramework}</span>
        </div>
        {creative.imageUrl && (
          <div className="w-full max-w-md h-48 rounded-lg bg-stone-100 mb-4 overflow-hidden">
            <img src={creative.imageUrl} alt="" className="w-full h-full object-cover" />
          </div>
        )}
      </div>

      <h3 className="text-sm font-semibold text-[#1C1C1C]">Varianter ({variants.length})</h3>
      
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {variants.map(variant => {
          const isWinner = variant.status === "winner";
          return (
            <div
              key={variant.id}
              className={`bg-white rounded-xl border ${isWinner ? "border-emerald-300 ring-1 ring-emerald-200" : "border-stone-200"} p-5 space-y-4`}
              data-testid={`card-variant-${variant.id}`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-lg bg-[#D4AF37]/10 text-[#D4AF37] flex items-center justify-center text-sm font-bold">
                    {variant.variantLabel}
                  </span>
                  <StatusBadge status={variant.status} />
                </div>
                <div className="flex gap-1">
                  {variant.status !== "winner" && (
                    <button onClick={() => updateVariantMutation.mutate({ id: variant.id, data: { status: "winner" } })} className="p-1.5 rounded hover:bg-emerald-50 text-stone-500 hover:text-emerald-600" title="Merk som vinner">
                      <TrendingUp size={14} />
                    </button>
                  )}
                  {variant.status === "active" && (
                    <button onClick={() => updateVariantMutation.mutate({ id: variant.id, data: { status: "paused" } })} className="p-1.5 rounded hover:bg-amber-50 text-stone-500 hover:text-amber-600" title="Pause">
                      <Pause size={14} />
                    </button>
                  )}
                  {variant.status === "paused" && (
                    <button onClick={() => updateVariantMutation.mutate({ id: variant.id, data: { status: "active" } })} className="p-1.5 rounded hover:bg-emerald-50 text-stone-500 hover:text-emerald-600" title="Aktiver">
                      <Play size={14} />
                    </button>
                  )}
                </div>
              </div>

              {variant.imageUrl && (
                <div className="w-full h-32 rounded-lg bg-stone-100 overflow-hidden">
                  <img src={variant.imageUrl} alt="" className="w-full h-full object-cover" />
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-[10px] font-medium text-stone-500 uppercase">Primærtekst</p>
                    <CopyButton text={variant.primaryText || ""} label={`primary-${variant.id}`} />
                  </div>
                  <p className="text-sm text-[#1C1C1C] leading-relaxed">{variant.primaryText || "–"}</p>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-[10px] font-medium text-stone-500 uppercase">Overskrift</p>
                    <CopyButton text={variant.headline || ""} label={`headline-${variant.id}`} />
                  </div>
                  <p className="text-sm font-semibold text-[#1C1C1C]">{variant.headline || "–"}</p>
                  <p className="text-[10px] text-stone-500">{(variant.headline || "").length}/40 tegn</p>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-[10px] font-medium text-stone-500 uppercase">Beskrivelse</p>
                    <CopyButton text={variant.description || ""} label={`desc-${variant.id}`} />
                  </div>
                  <p className="text-xs text-stone-600">{variant.description || "–"}</p>
                </div>
                <div>
                  <p className="text-[10px] font-medium text-stone-500 uppercase mb-1">CTA</p>
                  <span className="px-2 py-0.5 bg-[#D4AF37]/10 text-[#D4AF37] rounded text-xs font-medium">
                    {CTA_OPTIONS.find(c => c.value === variant.callToAction)?.label || variant.callToAction}
                  </span>
                </div>
              </div>

              <div className="border-t border-stone-100 pt-3">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] font-medium text-stone-500 uppercase">Tracking URL</p>
                  <CopyButton text={variant.trackingUrl || ""} label={`url-${variant.id}`} />
                </div>
                <p className="text-[10px] text-stone-500 break-all bg-stone-50 rounded p-2 font-mono">{variant.trackingUrl || "–"}</p>
              </div>

              <div className="border-t border-stone-100 pt-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-sm font-bold text-[#1C1C1C]">{variant.conversions || 0}</p>
                    <p className="text-[10px] text-stone-500">Konv.</p>
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#1C1C1C]">{variant.cpa > 0 ? formatOre(variant.cpa) : "–"}</p>
                    <p className="text-[10px] text-stone-500">CPA</p>
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#1C1C1C]">{variant.roas && parseFloat(variant.roas) > 0 ? parseFloat(variant.roas).toFixed(1) + "x" : "–"}</p>
                    <p className="text-[10px] text-stone-500">ROAS</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center mt-2">
                  <div>
                    <p className="text-xs text-stone-600">{variant.impressions || 0}</p>
                    <p className="text-[10px] text-stone-500">Visninger</p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-600">{variant.clicks || 0}</p>
                    <p className="text-[10px] text-stone-500">Klikk</p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-600">{variant.ctr && parseFloat(variant.ctr) > 0 ? parseFloat(variant.ctr).toFixed(2) + "%" : "–"}</p>
                    <p className="text-[10px] text-stone-500">CTR</p>
                  </div>
                </div>
              </div>

              <button
                onClick={() => copyAllForFB(variant)}
                className="w-full flex items-center justify-center gap-2 py-2 bg-blue-50 text-blue-700 rounded-lg text-xs font-medium hover:bg-blue-100 transition-colors"
                data-testid={`button-copy-all-${variant.id}`}
              >
                <Copy size={14} /> Kopier alt for Facebook
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function KnowledgeBaseView({ data }: { data: any }) {
  const queryClient = useQueryClient();
  const [aiAnalysis, setAiAnalysis] = useState<any>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const runAnalysis = async () => {
    setIsAnalyzing(true);
    try {
      const topVariants = data?.topVariants || [];
      const result = await apiRequest("/api/admin/ads/analyze-performance", {
        method: "POST",
        body: JSON.stringify({ variants: topVariants }),
        headers: { "Content-Type": "application/json" },
      });
      setAiAnalysis(result);
    } catch (e) {
      console.error(e);
    } finally {
      setIsAnalyzing(false);
    }
  };

  if (!data) {
    return (
      <div className="bg-white rounded-xl border border-stone-200 p-12 text-center">
        <Brain size={48} className="mx-auto text-stone-300 mb-4" />
        <p className="text-sm text-stone-500">Kunnskapsbasen bygges opp etter hvert som du kjører annonser og samler data.</p>
      </div>
    );
  }

  const { totalSpend = 0, totalConversions = 0, totalRevenue = 0, avgCpa = 0, avgRoas = "0", topVariants = [], frameworkPerformance = [] } = data;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KPICard icon={DollarSign} label="Total forbruk" value={formatOre(totalSpend)} color="red" />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={String(totalConversions)} color="emerald" />
        <KPICard icon={Target} label="Snitt CPA" value={avgCpa > 0 ? formatOre(avgCpa) : "–"} color="amber" />
        <KPICard icon={TrendingUp} label="Snitt ROAS" value={parseFloat(avgRoas) > 0 ? parseFloat(avgRoas).toFixed(1) + "x" : "–"} color="blue" />
      </div>

      <div className="bg-white rounded-xl border border-stone-200 p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-[#1C1C1C]">Ytelse per tekstramme</h3>
          <InfoTooltip text="Sammenligner gjennomsnittlig CPA og CTR for hver annonsetekst-ramme (PAS, AIDA, osv.)" id="framework-perf" />
        </div>
        {frameworkPerformance.length > 0 ? (
          <div className="space-y-3">
            {frameworkPerformance.map((fp: any) => (
              <div key={fp.framework} className="flex items-center justify-between p-3 bg-stone-50 rounded-lg">
                <div>
                  <p className="text-sm font-medium text-[#1C1C1C]">{FRAMEWORK_OPTIONS.find(f => f.value === fp.framework)?.label?.split(" ")[0] || fp.framework}</p>
                  <p className="text-xs text-stone-500">{fp.count} annonser</p>
                </div>
                <div className="flex gap-6 text-right">
                  <div>
                    <p className="text-sm font-medium text-[#1C1C1C]">{fp.avgCpa > 0 ? formatOre(fp.avgCpa) : "–"}</p>
                    <p className="text-[10px] text-stone-500">Snitt CPA</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#1C1C1C]">{fp.avgCtr && parseFloat(fp.avgCtr) > 0 ? parseFloat(fp.avgCtr).toFixed(2) + "%" : "–"}</p>
                    <p className="text-[10px] text-stone-500">Snitt CTR</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-stone-500">Ingen data ennå.</p>
        )}
      </div>

      <div className="bg-white rounded-xl border border-stone-200 p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-[#1C1C1C]">Topp varianter</h3>
        </div>
        {topVariants.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 px-3 text-xs text-stone-500 font-medium">Variant</th>
                  <th className="text-left py-2 px-3 text-xs text-stone-500 font-medium">Overskrift</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">Konv.</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">CPA</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">ROAS</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">CTR</th>
                </tr>
              </thead>
              <tbody>
                {topVariants.map((v: any, i: number) => (
                  <tr key={v.id} className={i % 2 === 0 ? "" : "bg-stone-50/50"}>
                    <td className="py-2 px-3 font-medium text-[#1C1C1C]">{v.variantLabel}</td>
                    <td className="py-2 px-3 text-stone-600 truncate max-w-[200px]">{v.headline || "–"}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.conversions || 0}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.cpa > 0 ? formatOre(v.cpa) : "–"}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.roas && parseFloat(v.roas) > 0 ? parseFloat(v.roas).toFixed(1) + "x" : "–"}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.ctr && parseFloat(v.ctr) > 0 ? parseFloat(v.ctr).toFixed(2) + "%" : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-stone-500">Ingen varianter med data ennå.</p>
        )}
      </div>

      <div className="bg-white rounded-xl border border-stone-200 p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-[#1C1C1C]">AI-analyse & Anbefalinger</h3>
          <button
            onClick={runAnalysis}
            disabled={isAnalyzing || topVariants.length === 0}
            className="flex items-center gap-2 px-3 py-1.5 text-sm bg-[#D4AF37] text-[#1C1C1C] rounded-lg hover:bg-[#C4A030] font-medium disabled:opacity-50"
            data-testid="button-run-analysis"
          >
            <Brain size={14} className={isAnalyzing ? "animate-spin" : ""} />
            {isAnalyzing ? "Analyserer..." : "Kjør analyse"}
          </button>
        </div>
        {aiAnalysis ? (
          <div className="space-y-4">
            {aiAnalysis.summary && (
              <div className="p-4 bg-stone-50 rounded-lg">
                <p className="text-sm text-[#1C1C1C] leading-relaxed">{aiAnalysis.summary}</p>
              </div>
            )}
            {aiAnalysis.recommendations && aiAnalysis.recommendations.length > 0 && (
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">Anbefalinger</p>
                <ul className="space-y-2">
                  {aiAnalysis.recommendations.map((rec: string, i: number) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-[#1C1C1C]">
                      <Lightbulb size={14} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />
                      {rec}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {aiAnalysis.nextSteps && aiAnalysis.nextSteps.length > 0 && (
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">Neste steg</p>
                <ul className="space-y-1">
                  {aiAnalysis.nextSteps.map((step: string, i: number) => (
                    <li key={i} className="text-sm text-stone-600">• {step}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-stone-500">Klikk "Kjør analyse" for å få AI-baserte anbefalinger basert på dine annonseresultater.</p>
        )}
      </div>
    </div>
  );
}

function NewCampaignDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [objective, setObjective] = useState("conversions");
  const [budget, setBudget] = useState("");
  const [budgetType, setBudgetType] = useState("daily");
  const [notes, setNotes] = useState("");
  const [isGeneratingTargeting, setIsGeneratingTargeting] = useState(false);
  const [targetingSuggestions, setTargetingSuggestions] = useState<any[]>([]);
  const [selectedTargeting, setSelectedTargeting] = useState<any>(null);

  const createMutation = useMutation({
    mutationFn: (data: any) => apiRequest("/api/admin/ads/campaigns", { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      onClose();
    },
  });

  const generateTargeting = async () => {
    setIsGeneratingTargeting(true);
    try {
      const result = await apiRequest("/api/admin/ads/generate-targeting", {
        method: "POST",
        body: JSON.stringify({
          campaignObjective: objective,
          productInfo: "Royal Tan Betakaroten+ - premium betakarotentilskudd for naturlig solbrun hud og hudpleie, norsk marked",
        }),
        headers: { "Content-Type": "application/json" },
      });
      setTargetingSuggestions(result.suggestions || []);
    } catch (e) {
      console.error(e);
    } finally {
      setIsGeneratingTargeting(false);
    }
  };

  const handleSubmit = () => {
    if (!name.trim()) return;
    createMutation.mutate({
      name: name.trim(),
      objective,
      budget: budget ? parseInt(budget) * 100 : null,
      budgetType,
      notes: notes.trim() || null,
      targetAudience: selectedTargeting,
    });
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="p-6 border-b border-stone-200">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-serif text-[#1C1C1C]">Ny kampanje</h2>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-stone-100"><X size={20} /></button>
          </div>
        </div>
        <div className="p-6 space-y-5">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Kampanjenavn *</label>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="F.eks. Sommerannonser Q2 2026" className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="input-campaign-name" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Mål</label>
              <select value={objective} onChange={e => setObjective(e.target.value)} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="select-objective">
                {OBJECTIVE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Budsjett (kr)</label>
              <div className="flex gap-2">
                <input type="number" value={budget} onChange={e => setBudget(e.target.value)} placeholder="500" className="flex-1 px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="input-budget" />
                <select value={budgetType} onChange={e => setBudgetType(e.target.value)} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="select-budget-type">
                  <option value="daily">Daglig</option>
                  <option value="lifetime">Total</option>
                </select>
              </div>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Notater</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Kampanjebeskrivelse, mål, etc." className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="input-notes" />
          </div>

          <div className="border-t border-stone-200 pt-4">
            <div className="flex items-center justify-between mb-3">
              <label className="text-sm font-medium text-stone-700">Målgruppe (AI-generert)</label>
              <button
                onClick={generateTargeting}
                disabled={isGeneratingTargeting}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#D4AF37]/10 text-[#D4AF37] rounded-lg hover:bg-[#D4AF37]/20 font-medium"
                data-testid="button-generate-targeting"
              >
                <Sparkles size={12} className={isGeneratingTargeting ? "animate-spin" : ""} />
                {isGeneratingTargeting ? "Genererer..." : "Generer forslag"}
              </button>
            </div>
            {targetingSuggestions.length > 0 && (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {targetingSuggestions.map((suggestion: any, idx: number) => (
                  <button
                    key={idx}
                    onClick={() => setSelectedTargeting(suggestion)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      selectedTargeting === suggestion ? "border-[#D4AF37] bg-[#D4AF37]/5" : "border-stone-200 hover:border-stone-300"
                    }`}
                  >
                    <p className="text-sm font-medium text-[#1C1C1C]">{suggestion.name || `Forslag ${idx + 1}`}</p>
                    {suggestion.reasoning && <p className="text-xs text-stone-500 mt-1">{suggestion.reasoning}</p>}
                    {suggestion.interests && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {suggestion.interests.slice(0, 5).map((i: string, j: number) => (
                          <span key={j} className="px-1.5 py-0.5 bg-stone-100 rounded text-[10px] text-stone-600">{i}</span>
                        ))}
                        {suggestion.interests.length > 5 && <span className="text-[10px] text-stone-500">+{suggestion.interests.length - 5} til</span>}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="p-6 border-t border-stone-200 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-sm text-stone-600 hover:bg-stone-100 rounded-lg" data-testid="button-cancel">Avbryt</button>
          <button
            onClick={handleSubmit}
            disabled={!name.trim() || createMutation.isPending}
            className="px-4 py-2 text-sm bg-[#D4AF37] text-[#1C1C1C] rounded-lg hover:bg-[#C4A030] font-medium disabled:opacity-50"
            data-testid="button-create-campaign"
          >
            {createMutation.isPending ? "Oppretter..." : "Opprett kampanje"}
          </button>
        </div>
      </div>
    </div>
  );
}

function GenerateAdsDialog({ campaignId, onClose }: { campaignId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [framework, setFramework] = useState("benefit_focused");
  const [numVariants, setNumVariants] = useState(3);
  const [angle, setAngle] = useState("");
  const [tone, setTone] = useState("casual");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedVariants, setGeneratedVariants] = useState<any[]>([]);
  const [creativeName, setCreativeName] = useState("");

  const generateCopy = async () => {
    setIsGenerating(true);
    try {
      const result = await apiRequest("/api/admin/ads/generate-copy", {
        method: "POST",
        body: JSON.stringify({
          campaignObjective: "conversions",
          productInfo: "Royal Tan Betakaroten+ - premium betakarotentilskudd for naturlig solbrun hud og hudpleie i Norge",
          copyFramework: framework,
          numVariants,
          tone,
          ...(angle ? { customAngle: angle } : {}),
        }),
        headers: { "Content-Type": "application/json" },
      });
      setGeneratedVariants(result.variants || []);
      if (!creativeName) {
        setCreativeName(`${FRAMEWORK_OPTIONS.find(f => f.value === framework)?.label?.split(" ")[0] || framework} - ${new Date().toLocaleDateString("nb-NO")}`);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsGenerating(false);
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const creative = await apiRequest("/api/admin/ads/creatives", {
        method: "POST",
        body: JSON.stringify({
          campaignId,
          name: creativeName || `AI-generert ${framework}`,
          copyFramework: framework,
          primaryText: generatedVariants[0]?.primaryText || "",
          headline: generatedVariants[0]?.headline || "",
          description: generatedVariants[0]?.description || "",
          callToAction: generatedVariants[0]?.callToAction || "SHOP_NOW",
          aiGenerated: true,
          generationContext: { framework, tone, angle, numVariants },
        }),
        headers: { "Content-Type": "application/json" },
      });

      const labels = "ABCDEFGHIJ".split("");
      for (let i = 0; i < generatedVariants.length; i++) {
        const v = generatedVariants[i];
        await apiRequest("/api/admin/ads/variants", {
          method: "POST",
          body: JSON.stringify({
            creativeId: creative.id,
            campaignId,
            variantLabel: labels[i] || String(i + 1),
            primaryText: v.primaryText,
            headline: v.headline,
            description: v.description,
            callToAction: v.callToAction || "SHOP_NOW",
          }),
          headers: { "Content-Type": "application/json" },
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads"] });
      onClose();
    },
  });

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="p-6 border-b border-stone-200">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-serif text-[#1C1C1C]">Generer annonseinnhold</h2>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-stone-100"><X size={20} /></button>
          </div>
          <p className="text-sm text-stone-500 mt-1">AI genererer annonsetekster optimalisert for Facebook-annonser</p>
        </div>
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Tekst-rammeverk</label>
              <select value={framework} onChange={e => setFramework(e.target.value)} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="select-framework">
                {FRAMEWORK_OPTIONS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Antall varianter</label>
              <select value={numVariants} onChange={e => setNumVariants(parseInt(e.target.value))} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="select-num-variants">
                {[2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n} varianter</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Vinkel / produktfokus (valgfritt)</label>
            <input value={angle} onChange={e => setAngle(e.target.value)} placeholder="F.eks. 'solkrem-alternativ', 'hudpleie innenfra', 'sommerklar'" className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="input-angle" />
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Tone</label>
            <select value={tone} onChange={e => setTone(e.target.value)} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="select-tone">
              <option value="casual">Avslappet og vennlig</option>
              <option value="professional">Profesjonell</option>
              <option value="urgent">Hastepreget</option>
              <option value="luxurious">Luksuriøst</option>
              <option value="playful">Leken og humoristisk</option>
            </select>
          </div>

          {generatedVariants.length === 0 && (
            <button
              onClick={generateCopy}
              disabled={isGenerating}
              className="w-full flex items-center justify-center gap-2 py-3 bg-[#D4AF37] text-[#1C1C1C] rounded-lg hover:bg-[#C4A030] font-medium disabled:opacity-50 transition-colors"
              data-testid="button-generate-copy"
            >
              <Sparkles size={16} className={isGenerating ? "animate-spin" : ""} />
              {isGenerating ? "AI genererer annonser..." : "Generer annonsetekster"}
            </button>
          )}

          {generatedVariants.length > 0 && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Navn på annonsegruppe</label>
                <input value={creativeName} onChange={e => setCreativeName(e.target.value)} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="input-creative-name" />
              </div>
              <h3 className="text-sm font-semibold text-[#1C1C1C]">Forhåndsvisning ({generatedVariants.length} varianter)</h3>
              <div className="space-y-3">
                {"ABCDEFGHIJ".split("").slice(0, generatedVariants.length).map((label, i) => {
                  const v = generatedVariants[i];
                  return (
                    <div key={i} className="border border-stone-200 rounded-xl p-4">
                      <div className="flex items-center gap-2 mb-3">
                        <span className="w-6 h-6 rounded bg-[#D4AF37]/10 text-[#D4AF37] flex items-center justify-center text-xs font-bold">{label}</span>
                        <span className="text-xs text-stone-500">{CTA_OPTIONS.find(c => c.value === v.callToAction)?.label || v.callToAction}</span>
                      </div>
                      <p className="text-sm text-[#1C1C1C] mb-2">{v.primaryText}</p>
                      <p className="text-sm font-semibold text-[#1C1C1C]">🔤 {v.headline}</p>
                      <p className="text-xs text-stone-600 mt-1">📋 {v.description}</p>
                    </div>
                  );
                })}
              </div>

              <div className="flex gap-3 pt-2">
                <button onClick={generateCopy} disabled={isGenerating} className="flex-1 py-2.5 border border-stone-300 rounded-lg text-sm hover:bg-stone-50 transition-colors" data-testid="button-regenerate">
                  {isGenerating ? "Regenererer..." : "Generer på nytt"}
                </button>
                <button
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending}
                  className="flex-1 py-2.5 bg-[#D4AF37] text-[#1C1C1C] rounded-lg text-sm font-medium hover:bg-[#C4A030] disabled:opacity-50 transition-colors"
                  data-testid="button-save-ads"
                >
                  {saveMutation.isPending ? "Lagrer..." : "Lagre alle varianter"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function NewCreativeDialog({ campaignId, onClose }: { campaignId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [framework, setFramework] = useState("benefit_focused");
  const [primaryText, setPrimaryText] = useState("");
  const [headline, setHeadline] = useState("");
  const [description, setDescription] = useState("");
  const [cta, setCta] = useState("SHOP_NOW");

  const createMutation = useMutation({
    mutationFn: async () => {
      const creative = await apiRequest("/api/admin/ads/creatives", {
        method: "POST",
        body: JSON.stringify({
          campaignId,
          name: name.trim() || "Manuell annonse",
          copyFramework: framework,
          primaryText: primaryText.trim(),
          headline: headline.trim(),
          description: description.trim(),
          callToAction: cta,
          aiGenerated: false,
        }),
        headers: { "Content-Type": "application/json" },
      });
      await apiRequest("/api/admin/ads/variants", {
        method: "POST",
        body: JSON.stringify({
          creativeId: creative.id,
          campaignId,
          variantLabel: "A",
          primaryText: primaryText.trim(),
          headline: headline.trim(),
          description: description.trim(),
          callToAction: cta,
        }),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads"] });
      onClose();
    },
  });

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="p-6 border-b border-stone-200">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-serif text-[#1C1C1C]">Ny manuell annonse</h2>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-stone-100"><X size={20} /></button>
          </div>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Navn</label>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Annonsens navn" className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="input-creative-name" />
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Rammeverk</label>
            <select value={framework} onChange={e => setFramework(e.target.value)} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm">
              {FRAMEWORK_OPTIONS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Primærtekst</label>
            <textarea value={primaryText} onChange={e => setPrimaryText(e.target.value)} rows={3} placeholder="Hovedteksten i annonsen..." className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="input-primary-text" />
            <p className="text-[10px] text-stone-500 mt-1">{primaryText.length} tegn (125 synlige)</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Overskrift</label>
            <input value={headline} onChange={e => setHeadline(e.target.value)} placeholder="Kort, catchy overskrift" className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="input-headline" />
            <p className="text-[10px] text-stone-500 mt-1">{headline.length}/40 tegn</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Beskrivelse</label>
            <input value={description} onChange={e => setDescription(e.target.value)} placeholder="Kort beskrivelse" className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" data-testid="input-description" />
            <p className="text-[10px] text-stone-500 mt-1">{description.length}/30 tegn</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">CTA-knapp</label>
            <select value={cta} onChange={e => setCta(e.target.value)} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm">
              {CTA_OPTIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
        </div>
        <div className="p-6 border-t border-stone-200 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-sm text-stone-600 hover:bg-stone-100 rounded-lg">Avbryt</button>
          <button
            onClick={() => createMutation.mutate()}
            disabled={createMutation.isPending || !primaryText.trim()}
            className="px-4 py-2 text-sm bg-[#D4AF37] text-[#1C1C1C] rounded-lg hover:bg-[#C4A030] font-medium disabled:opacity-50"
            data-testid="button-create-creative"
          >
            {createMutation.isPending ? "Lagrer..." : "Opprett annonse"}
          </button>
        </div>
      </div>
    </div>
  );
}
