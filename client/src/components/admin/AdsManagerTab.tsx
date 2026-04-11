import { useState, useCallback, useRef, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Plus, Megaphone, Target, TrendingUp, Copy, Check, Sparkles,
  BarChart3, Trash2, ChevronRight, ChevronLeft,
  RefreshCw, Brain, Eye, DollarSign, MousePointerClick,
  ShoppingCart, Lightbulb, X, Send, MessageSquare,
  ChevronDown, ChevronUp, Users, MapPin, Tag, Percent, Wand2
} from "lucide-react";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";

type View = "campaigns" | "builder" | "adset-detail" | "knowledge-base";

interface Campaign {
  id: string; name: string; objective: string; status: string;
  targetAudience: any; budget: number; budgetType: string;
  startDate: string; endDate: string; notes: string;
  totalSpend: number; totalConversions: number; totalRevenue: number;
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

interface FormState {
  campaign: {
    name: string; objective: string; budget: string;
    budgetType: string; notes: string; startDate: string; endDate: string;
  };
  targeting: {
    ageMin: number; ageMax: number; gender: string;
    locations: string[]; interests: string[]; customAudience: string;
  };
  variants: Array<{
    variantLabel: string; primaryText: string; headline: string;
    description: string; callToAction: string;
  }>;
  copyFramework: string;
  tone: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const CTA_OPTIONS = [
  { value: "SHOP_NOW", label: "Kjøp nå" },
  { value: "LEARN_MORE", label: "Les mer" },
  { value: "SIGN_UP", label: "Registrer deg" },
  { value: "ORDER_NOW", label: "Bestill nå" },
  { value: "GET_OFFER", label: "Få tilbud" },
];

const FRAMEWORK_OPTIONS = [
  { value: "PAS", label: "PAS (Problem → Løsning)" },
  { value: "AIDA", label: "AIDA (Oppmerksomhet → Handling)" },
  { value: "before_after", label: "Før/Etter" },
  { value: "social_proof", label: "Sosialt bevis" },
  { value: "ugc", label: "UGC-stil" },
  { value: "benefit_focused", label: "Fordelsfokusert" },
];

const OBJECTIVE_OPTIONS = [
  { value: "conversions", label: "Konverteringer" },
  { value: "traffic", label: "Trafikk" },
  { value: "awareness", label: "Merkevarebevissthet" },
  { value: "engagement", label: "Engasjement" },
];

const TONE_OPTIONS = [
  { value: "casual", label: "Avslappet" },
  { value: "professional", label: "Profesjonell" },
  { value: "urgent", label: "Hastepreget" },
  { value: "luxurious", label: "Luksuriøst" },
  { value: "playful", label: "Leken" },
];

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  completed: "bg-stone-100 text-stone-700",
  archived: "bg-stone-100 text-stone-500",
  winner: "bg-emerald-50 text-emerald-700",
  loser: "bg-red-50 text-red-600",
};

function formatKr(value: number): string {
  return value.toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + " kr";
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
    <span className={`px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[status] || "bg-stone-100 text-stone-600"}`}>
      {labels[status] || status}
    </span>
  );
}

function KPICard({ icon: Icon, label, value, sub, tooltip }: {
  icon: any; label: string; value: string; sub?: string; color?: string; tooltip?: string
}) {
  return (
    <div className="bg-white p-4 border border-stone-200" data-testid={`kpi-${label}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="w-8 h-8 flex items-center justify-center text-stone-500">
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

function getEmptyFormState(): FormState {
  return {
    campaign: { name: "", objective: "conversions", budget: "", budgetType: "daily", notes: "", startDate: "", endDate: "" },
    targeting: { ageMin: 25, ageMax: 55, gender: "female", locations: ["Norge"], interests: [], customAudience: "" },
    variants: [],
    copyFramework: "benefit_focused",
    tone: "casual",
  };
}

interface AdsManagerTabProps {
  onBack?: () => void;
}

export default function AdsManagerTab({ onBack }: AdsManagerTabProps = {}) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>("campaigns");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormState>(getEmptyFormState());
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const syncMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ads/sync-performance", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/ads"] }),
  });

  const openBuilder = async (campaign?: Campaign) => {
    if (campaign) {
      setEditingCampaignId(campaign.id);
      const t = campaign.targetAudience || {};
      let existingVariants: Array<{ variantLabel: string; primaryText: string; headline: string; description: string; callToAction: string }> = [];
      try {
        const v = await apiRequest<any[]>(`/api/admin/ads/variants?campaignId=${campaign.id}`);
        existingVariants = (v || []).map((variant: any) => ({
          variantLabel: variant.variantLabel || "A",
          primaryText: variant.primaryText || "",
          headline: variant.headline || "",
          description: variant.description || "",
          callToAction: variant.callToAction || "SHOP_NOW",
        }));
      } catch (e) { /* no variants yet */ }
      setFormState({
        campaign: {
          name: campaign.name, objective: campaign.objective,
          budget: campaign.budget ? String(campaign.budget) : "",
          budgetType: campaign.budgetType || "daily",
          notes: campaign.notes || "", startDate: campaign.startDate || "", endDate: campaign.endDate || "",
        },
        targeting: {
          ageMin: t.ageMin || 25, ageMax: t.ageMax || 55,
          gender: t.gender || "female", locations: t.locations || ["Norge"],
          interests: t.interests || [], customAudience: t.customAudience || "",
        },
        variants: existingVariants,
        copyFramework: "benefit_focused",
        tone: "casual",
      });
    } else {
      setEditingCampaignId(null);
      setFormState(getEmptyFormState());
    }
    setView("builder");
  };

  const openDetail = (id: string) => {
    setSelectedCampaignId(id);
    setView("adset-detail");
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {onBack && (
        <FullScreenHeader
          title="Annonsehåndtering"
          icon={<Megaphone size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          {view !== "campaigns" && (
            <button
              onClick={() => { setView("campaigns"); setSelectedCampaignId(null); setEditingCampaignId(null); }}
              className="p-2 rounded-lg hover:bg-stone-200 transition-colors"
              data-testid="button-back"
            >
              <ChevronLeft size={20} />
            </button>
          )}
          <div>
            <h2 className="text-2xl font-serif text-[#1C1C1C]">
              {view === "campaigns" && "Annonsehåndtering"}
              {view === "builder" && (editingCampaignId ? "Rediger kampanje" : "Ny kampanje")}
              {view === "adset-detail" && campaigns.find(c => c.id === selectedCampaignId)?.name}
              {view === "knowledge-base" && "Kunnskapsbase"}
            </h2>
            <p className="text-sm text-stone-500">
              {view === "campaigns" && "Opprett, test og optimaliser Facebook-annonser"}
              {view === "builder" && "Bygg kampanjen med skjema og AI-chat"}
              {view === "adset-detail" && "Varianter, sporing og resultater"}
              {view === "knowledge-base" && "Innsikt fra historiske annonseresultater"}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {view === "campaigns" && (
            <>
              <button onClick={() => setView("knowledge-base")} className="flex items-center gap-2 px-3 py-2 text-sm bg-white border border-stone-200 rounded-lg hover:bg-stone-50 transition-colors" data-testid="button-knowledge-base">
                <Brain size={16} /> Kunnskapsbase
              </button>
              <button onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending} className="flex items-center gap-2 px-3 py-2 text-sm bg-white border border-stone-200 rounded-lg hover:bg-stone-50 transition-colors" data-testid="button-sync">
                <RefreshCw size={16} className={syncMutation.isPending ? "animate-spin" : ""} /> Synk
              </button>
              <button onClick={() => openBuilder()} className="flex items-center gap-2 px-4 py-2 text-sm bg-[#D4AF37] text-[#1C1C1C] rounded-lg hover:bg-[#C4A030] font-medium transition-colors" data-testid="button-new-campaign">
                <Plus size={16} /> Ny kampanje
              </button>
            </>
          )}
        </div>
      </div>

      {view === "campaigns" && <CampaignListView campaigns={campaigns} onSelect={openDetail} />}
      {view === "builder" && (
        <AdBuilder
          formState={formState}
          setFormState={setFormState}
          editingCampaignId={editingCampaignId}
          onSaved={(id) => { openDetail(id); queryClient.invalidateQueries({ queryKey: ["/api/admin/ads"] }); }}
          onCancel={() => setView("campaigns")}
        />
      )}
      {view === "adset-detail" && selectedCampaignId && (
        <AdSetDetailView
          campaignId={selectedCampaignId}
          campaigns={campaigns}
          onEdit={(c) => openBuilder(c)}
        />
      )}
      {view === "knowledge-base" && <KnowledgeBaseView />}
    </motion.div>
  );
}

function CampaignListView({ campaigns, onSelect }: { campaigns: Campaign[]; onSelect: (id: string) => void }) {
  if (campaigns.length === 0) {
    return (
      <div className="bg-white border border-stone-200 p-12 text-center">
        <Megaphone size={48} className="mx-auto text-stone-300 mb-4" />
        <h3 className="text-lg font-medium text-[#1C1C1C] mb-2">Ingen kampanjer ennå</h3>
        <p className="text-sm text-stone-500 mb-4">Opprett din første kampanje — bruk AI-chatten for å bygge annonser raskt, eller fyll ut skjemaet manuelt.</p>
      </div>
    );
  }

  const totalSpend = campaigns.reduce((s, c) => s + (c.totalSpend || 0), 0);
  const totalConv = campaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
  const totalRev = campaigns.reduce((s, c) => s + (c.totalRevenue || 0), 0);
  const avgCpa = totalConv > 0 ? Math.round(totalSpend / totalConv) : 0;

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-stone-200 border border-stone-200 mb-6">
        <KPICard icon={DollarSign} label="Total forbruk" value={formatKr(totalSpend)} color="red" tooltip="Samlet annonseforbruk" />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={String(totalConv)} color="emerald" tooltip="Totalt antall konverteringer" />
        <KPICard icon={TrendingUp} label="Omsetning" value={formatKr(totalRev)} color="blue" tooltip="Total omsetning fra annonser" />
        <KPICard icon={Target} label="Snitt CPA" value={avgCpa > 0 ? formatKr(avgCpa) : "–"} color="amber" tooltip="Gjennomsnittlig kostnad per konvertering" />
      </div>
      <div className="space-y-3">
        {campaigns.map(campaign => {
          const cpa = campaign.totalConversions > 0 ? Math.round(campaign.totalSpend / campaign.totalConversions) : 0;
          const roas = campaign.totalSpend > 0 ? (campaign.totalRevenue / campaign.totalSpend).toFixed(1) : "0";
          return (
            <button key={campaign.id} onClick={() => onSelect(campaign.id)} className="w-full bg-white border border-stone-200 p-5 hover:border-[#D4AF37]/30 transition-all text-left group" data-testid={`card-campaign-${campaign.id}`}>
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-1">
                    <h3 className="text-lg font-medium text-[#1C1C1C] group-hover:text-[#D4AF37] transition-colors">{campaign.name}</h3>
                    <StatusBadge status={campaign.status} />
                    <span className="px-2 py-0.5 text-xs bg-stone-100 text-stone-600">
                      {OBJECTIVE_OPTIONS.find(o => o.value === campaign.objective)?.label || campaign.objective}
                    </span>
                  </div>
                  {campaign.notes && <p className="text-sm text-stone-500 mt-1 line-clamp-1">{campaign.notes}</p>}
                </div>
                <div className="flex items-center gap-6 text-right">
                  <div><p className="text-sm font-medium text-[#1C1C1C]">{formatKr(campaign.totalSpend || 0)}</p><p className="text-[10px] text-stone-500">Forbruk</p></div>
                  <div><p className="text-sm font-medium text-[#1C1C1C]">{campaign.totalConversions || 0}</p><p className="text-[10px] text-stone-500">Konv.</p></div>
                  <div><p className="text-sm font-medium text-[#1C1C1C]">{cpa > 0 ? formatKr(cpa) : "–"}</p><p className="text-[10px] text-stone-500">CPA</p></div>
                  <div><p className="text-sm font-medium text-[#1C1C1C]">{roas}x</p><p className="text-[10px] text-stone-500">ROAS</p></div>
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

function AdBuilder({ formState, setFormState, editingCampaignId, onSaved, onCancel }: {
  formState: FormState; setFormState: React.Dispatch<React.SetStateAction<FormState>>;
  editingCampaignId: string | null;
  onSaved: (id: string) => void; onCancel: () => void;
}) {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    { role: "assistant", content: "Hei! La oss bygge en annonsekampanje for Royal Tan. Beskriv hva du vil oppnå, eller fyll ut skjemaet til venstre — jeg hjelper deg underveis. Du kan også be meg generere annonsetekster, foreslå målgrupper, eller optimalisere for lavere CPA." },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    campaign: true, budget: false, targeting: true, creatives: true,
  });
  const [highlightedFields, setHighlightedFields] = useState<Set<string>>(new Set());
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, isAiLoading]);

  const toggleSection = (key: string) => {
    setExpandedSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const highlightField = (field: string) => {
    setHighlightedFields(prev => new Set(prev).add(field));
    setTimeout(() => {
      setHighlightedFields(prev => {
        const next = new Set(prev);
        next.delete(field);
        return next;
      });
    }, 2000);
  };

  const applyUpdates = (updates: any) => {
    if (!updates) return;
    setFormState((prev: FormState) => {
      const next = { ...prev };
      if (updates.campaign) {
        next.campaign = { ...prev.campaign };
        if (updates.campaign.name) { next.campaign.name = updates.campaign.name; highlightField("campaign.name"); }
        if (updates.campaign.objective) { next.campaign.objective = updates.campaign.objective; highlightField("campaign.objective"); }
        if (updates.campaign.budget !== undefined) { next.campaign.budget = String(updates.campaign.budget); highlightField("campaign.budget"); }
        if (updates.campaign.budgetType) { next.campaign.budgetType = updates.campaign.budgetType; }
        if (updates.campaign.notes) { next.campaign.notes = updates.campaign.notes; highlightField("campaign.notes"); }
      }
      if (updates.targeting) {
        next.targeting = { ...prev.targeting };
        if (updates.targeting.ageMin !== undefined) { next.targeting.ageMin = updates.targeting.ageMin; highlightField("targeting.age"); }
        if (updates.targeting.ageMax !== undefined) { next.targeting.ageMax = updates.targeting.ageMax; highlightField("targeting.age"); }
        if (updates.targeting.gender) { next.targeting.gender = updates.targeting.gender; highlightField("targeting.gender"); }
        if (updates.targeting.locations) { next.targeting.locations = updates.targeting.locations; highlightField("targeting.locations"); }
        if (updates.targeting.interests) { next.targeting.interests = updates.targeting.interests; highlightField("targeting.interests"); }
        if (updates.targeting.customAudience) { next.targeting.customAudience = updates.targeting.customAudience; }
      }
      if (updates.variants) {
        next.variants = updates.variants;
        highlightField("variants");
        if (!expandedSections.creatives) {
          setExpandedSections(p => ({ ...p, creatives: true }));
        }
      }
      if (updates.copyFramework) { next.copyFramework = updates.copyFramework; highlightField("copyFramework"); }
      if (updates.tone) { next.tone = updates.tone; highlightField("tone"); }
      return next;
    });
  };

  const sendMessage = async () => {
    const msg = chatInput.trim();
    if (!msg || isAiLoading) return;

    const userMsg: ChatMessage = { role: "user", content: msg };
    const newMessages = [...chatMessages, userMsg];
    setChatMessages(newMessages);
    setChatInput("");
    setIsAiLoading(true);

    try {
      const result = await apiRequest<{ reply: string; updates?: any }>("/api/admin/ads/chat", {
        method: "POST",
        body: JSON.stringify({ messages: newMessages, formState }),
        headers: { "Content-Type": "application/json" },
      });

      setChatMessages(prev => [...prev, { role: "assistant", content: result.reply }]);
      if (result.updates) {
        applyUpdates(result.updates);
      }
    } catch (e) {
      setChatMessages(prev => [...prev, { role: "assistant", content: "Beklager, noe gikk galt. Prøv igjen." }]);
    } finally {
      setIsAiLoading(false);
    }
  };

  const sendQuickAction = (text: string) => {
    setChatInput(text);
    setTimeout(() => {
      setChatInput(text);
      const textarea = chatInputRef.current;
      if (textarea) {
        textarea.focus();
      }
    }, 50);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        editingCampaignId,
        campaign: {
          ...formState.campaign,
          budget: formState.campaign.budget ? parseInt(formState.campaign.budget) : null,
        },
        targeting: formState.targeting,
        variants: formState.variants,
        copyFramework: formState.copyFramework,
        tone: formState.tone,
      };
      return apiRequest<{ campaign: { id: string } }>("/api/admin/ads/builder/save", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: (data) => {
      onSaved(data.campaign.id);
    },
  });

  const updateVariant = (index: number, field: string, value: string) => {
    setFormState((prev: FormState) => {
      const variants = [...prev.variants];
      variants[index] = { ...variants[index], [field]: value };
      return { ...prev, variants };
    });
  };

  const addVariant = () => {
    const labels = "ABCDEFGHIJ";
    const nextLabel = labels[formState.variants.length] || String(formState.variants.length + 1);
    setFormState((prev: FormState) => ({
      ...prev,
      variants: [...prev.variants, { variantLabel: nextLabel, primaryText: "", headline: "", description: "", callToAction: "SHOP_NOW" }],
    }));
  };

  const removeVariant = (index: number) => {
    setFormState((prev: FormState) => ({
      ...prev,
      variants: prev.variants.filter((_, i) => i !== index),
    }));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const fieldHighlight = (field: string) =>
    highlightedFields.has(field) ? "ring-2 ring-[#D4AF37] ring-offset-1 transition-all duration-500" : "transition-all";

  const canSave = formState.campaign.name.trim() && formState.variants.length > 0;

  return (
    <div className="flex gap-4 h-[calc(100vh-200px)] min-h-[600px]" data-testid="ad-builder">
      <div className="w-[58%] overflow-y-auto pr-2 space-y-3">
        <SectionPanel title="Kampanjeinformasjon" icon={Megaphone} sectionKey="campaign" expanded={expandedSections.campaign} onToggle={toggleSection}>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">Kampanjenavn *</label>
              <input value={formState.campaign.name} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, name: e.target.value } })} placeholder="F.eks. Sommerkampanje Q2 2026" className={`w-full px-3 py-2 border border-stone-300 rounded-lg text-sm ${fieldHighlight("campaign.name")}`} data-testid="input-campaign-name" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Mål</label>
                <select value={formState.campaign.objective} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, objective: e.target.value } })} className={`w-full px-3 py-2 border border-stone-300 rounded-lg text-sm ${fieldHighlight("campaign.objective")}`} data-testid="select-objective">
                  {OBJECTIVE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Status</label>
                <select value="draft" className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm bg-stone-50" disabled>
                  <option value="draft">Utkast</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">Beskrivelse</label>
              <textarea value={formState.campaign.notes} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, notes: e.target.value } })} rows={2} placeholder="Kampanjens mål og strategi..." className={`w-full px-3 py-2 border border-stone-300 rounded-lg text-sm ${fieldHighlight("campaign.notes")}`} data-testid="input-notes" />
            </div>
          </div>
        </SectionPanel>

        <SectionPanel title="Budsjett & Tidsplan" icon={DollarSign} sectionKey="budget" expanded={expandedSections.budget} onToggle={toggleSection}>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Budsjett (kr)</label>
                <input type="number" value={formState.campaign.budget} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, budget: e.target.value } })} placeholder="500" className={`w-full px-3 py-2 border border-stone-300 rounded-lg text-sm ${fieldHighlight("campaign.budget")}`} data-testid="input-budget" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Type</label>
                <select value={formState.campaign.budgetType} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, budgetType: e.target.value } })} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm">
                  <option value="daily">Daglig</option>
                  <option value="lifetime">Total</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Startdato</label>
                <input type="date" value={formState.campaign.startDate} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, startDate: e.target.value } })} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Sluttdato</label>
                <input type="date" value={formState.campaign.endDate} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, endDate: e.target.value } })} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" />
              </div>
            </div>
          </div>
        </SectionPanel>

        <SectionPanel title="Målgruppe" icon={Users} sectionKey="targeting" expanded={expandedSections.targeting} onToggle={toggleSection}>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Alder fra</label>
                <input type="number" value={formState.targeting.ageMin} onChange={e => setFormState({ ...formState, targeting: { ...formState.targeting, ageMin: parseInt(e.target.value) || 18 } })} min={18} max={65} className={`w-full px-3 py-2 border border-stone-300 rounded-lg text-sm ${fieldHighlight("targeting.age")}`} />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Alder til</label>
                <input type="number" value={formState.targeting.ageMax} onChange={e => setFormState({ ...formState, targeting: { ...formState.targeting, ageMax: parseInt(e.target.value) || 65 } })} min={18} max={65} className={`w-full px-3 py-2 border border-stone-300 rounded-lg text-sm ${fieldHighlight("targeting.age")}`} />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Kjønn</label>
                <select value={formState.targeting.gender} onChange={e => setFormState({ ...formState, targeting: { ...formState.targeting, gender: e.target.value } })} className={`w-full px-3 py-2 border border-stone-300 rounded-lg text-sm ${fieldHighlight("targeting.gender")}`}>
                  <option value="all">Alle</option>
                  <option value="female">Kvinner</option>
                  <option value="male">Menn</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">Steder</label>
              <TagInput value={formState.targeting.locations} onChange={locations => setFormState({ ...formState, targeting: { ...formState.targeting, locations } })} placeholder="Legg til sted..." highlight={highlightedFields.has("targeting.locations")} data-testid="input-locations" />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">Interesser</label>
              <TagInput value={formState.targeting.interests} onChange={interests => setFormState({ ...formState, targeting: { ...formState.targeting, interests } })} placeholder="Legg til interesse..." highlight={highlightedFields.has("targeting.interests")} data-testid="input-interests" />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">Egendefinert målgruppe / Lookalike</label>
              <input value={formState.targeting.customAudience} onChange={e => setFormState({ ...formState, targeting: { ...formState.targeting, customAudience: e.target.value } })} placeholder="F.eks. Lookalike 1% basert på kjøpere" className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm" />
            </div>
          </div>
        </SectionPanel>

        <SectionPanel title="Annonseinnhold" icon={Sparkles} sectionKey="creatives" expanded={expandedSections.creatives} onToggle={toggleSection} badge={formState.variants.length > 0 ? `${formState.variants.length} varianter` : undefined}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Tekstrammeverk</label>
                <select value={formState.copyFramework} onChange={e => setFormState({ ...formState, copyFramework: e.target.value })} className={`w-full px-3 py-2 border border-stone-300 rounded-lg text-sm ${fieldHighlight("copyFramework")}`} data-testid="select-framework">
                  {FRAMEWORK_OPTIONS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Tone</label>
                <select value={formState.tone} onChange={e => setFormState({ ...formState, tone: e.target.value })} className={`w-full px-3 py-2 border border-stone-300 rounded-lg text-sm ${fieldHighlight("tone")}`} data-testid="select-tone">
                  {TONE_OPTIONS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
            </div>

            <AnimatePresence>
              {formState.variants.map((variant, idx) => (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className={`border p-4 ${highlightedFields.has("variants") ? "border-[#D4AF37] ring-1 ring-[#D4AF37]/30" : "border-stone-200"} transition-all`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="w-7 h-7 rounded-lg bg-[#D4AF37]/10 text-[#D4AF37] flex items-center justify-center text-xs font-bold">{variant.variantLabel}</span>
                      <span className="text-sm font-medium text-[#1C1C1C]">Variant {variant.variantLabel}</span>
                    </div>
                    <button onClick={() => removeVariant(idx)} className="p-1 rounded hover:bg-red-50 text-stone-400 hover:text-red-500 transition-colors" data-testid={`button-delete-variant-${idx}`}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="space-y-2">
                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Primærtekst</label>
                        <span className={`text-[10px] ${variant.primaryText.length > 125 ? "text-amber-600" : "text-stone-400"}`}>{variant.primaryText.length} tegn (125 synlige)</span>
                      </div>
                      <textarea value={variant.primaryText} onChange={e => updateVariant(idx, "primaryText", e.target.value)} rows={2} placeholder="Hovedteksten i annonsen..." className="w-full px-3 py-1.5 border border-stone-200 rounded-lg text-sm" data-testid={`input-primary-text-${idx}`} />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Overskrift</label>
                        <span className={`text-[10px] ${variant.headline.length > 40 ? "text-red-500 font-medium" : "text-stone-400"}`}>{variant.headline.length}/40</span>
                      </div>
                      <input value={variant.headline} onChange={e => updateVariant(idx, "headline", e.target.value)} placeholder="Kort, catchy overskrift" className="w-full px-3 py-1.5 border border-stone-200 rounded-lg text-sm" data-testid={`input-headline-${idx}`} />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Beskrivelse</label>
                        <span className={`text-[10px] ${variant.description.length > 30 ? "text-red-500 font-medium" : "text-stone-400"}`}>{variant.description.length}/30</span>
                      </div>
                      <input value={variant.description} onChange={e => updateVariant(idx, "description", e.target.value)} placeholder="Kort beskrivelse" className="w-full px-3 py-1.5 border border-stone-200 rounded-lg text-sm" data-testid={`input-description-${idx}`} />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-0.5 block">CTA-knapp</label>
                      <select value={variant.callToAction} onChange={e => updateVariant(idx, "callToAction", e.target.value)} className="w-full px-3 py-1.5 border border-stone-200 rounded-lg text-sm" data-testid={`select-cta-${idx}`}>
                        {CTA_OPTIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>

            <button onClick={addVariant} className="w-full py-2 border border-dashed border-stone-300 text-sm text-stone-500 hover:border-[#D4AF37] hover:text-[#D4AF37] transition-colors" data-testid="button-add-variant">
              <Plus size={14} className="inline mr-1" /> Legg til variant
            </button>
          </div>
        </SectionPanel>

        <div className="sticky bottom-0 bg-stone-50 border-t border-stone-200 p-4 -mx-2">
          <button
            onClick={() => saveMutation.mutate()}
            disabled={!canSave || saveMutation.isPending}
            className="w-full py-3 bg-[#D4AF37] text-[#1C1C1C] font-medium text-sm hover:bg-[#C4A030] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            data-testid="button-save-campaign"
          >
            {saveMutation.isPending ? "Lagrer kampanje..." : "Lagre kampanje"}
          </button>
          {!canSave && (
            <p className="text-[10px] text-stone-500 text-center mt-1.5">
              {!formState.campaign.name.trim() ? "Legg til kampanjenavn" : "Legg til minst én variant"}
            </p>
          )}
        </div>
      </div>

      <div className="w-[42%] flex flex-col bg-white border border-stone-200 overflow-hidden" data-testid="ad-chat">
        <div className="px-4 py-3 border-b border-stone-200 bg-stone-50 flex items-center gap-2">
          <MessageSquare size={16} className="text-[#D4AF37]" />
          <span className="text-sm font-medium text-[#1C1C1C]">AI-assistent</span>
          <span className="text-[10px] text-stone-500 ml-auto">Chat eller bruk skjema — eller begge</span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3" data-testid="chat-messages">
          {chatMessages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] px-3.5 py-2.5 text-sm leading-relaxed border ${
                msg.role === "user"
                  ? "bg-[#D4AF37]/5 text-[#1C1C1C] border-[#D4AF37]/20"
                  : "bg-stone-50 text-[#1C1C1C] border-stone-200"
              }`}>
                <p className="whitespace-pre-wrap">{msg.content}</p>
              </div>
            </div>
          ))}
          {isAiLoading && (
            <div className="flex justify-start">
              <div className="bg-stone-50 px-4 py-3 border border-stone-200">
                <div className="flex gap-1.5">
                  <span className="w-2 h-2 bg-stone-400 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                  <span className="w-2 h-2 bg-stone-400 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                  <span className="w-2 h-2 bg-stone-400 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
                </div>
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <div className="px-3 py-2 border-t border-stone-100">
          <div className="flex flex-wrap gap-1.5 mb-2">
            {["Generer annonsetekster", "Foreslå målgruppe", "Optimaliser CPA", "Endre tone"].map(chip => (
              <button key={chip} onClick={() => sendQuickAction(chip)} className="px-2.5 py-1 text-[11px] bg-stone-100 text-stone-600 hover:bg-[#D4AF37]/10 hover:text-[#D4AF37] transition-colors" data-testid={`chip-${chip}`}>
                {chip}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <textarea
              ref={chatInputRef}
              value={chatInput}
              onChange={e => setChatInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Skriv til AI-assistenten..."
              rows={1}
              className="flex-1 px-3 py-2 border border-stone-200 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-[#D4AF37]/50"
              data-testid="input-chat"
            />
            <button
              onClick={sendMessage}
              disabled={!chatInput.trim() || isAiLoading}
              className="px-3 py-2 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-40 transition-colors"
              data-testid="button-send-chat"
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionPanel({ title, icon: Icon, sectionKey, expanded, onToggle, badge, children }: {
  title: string; icon: any; sectionKey: string; expanded: boolean; onToggle: (key: string) => void; badge?: string; children: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-stone-200 overflow-hidden">
      <button onClick={() => onToggle(sectionKey)} className="w-full flex items-center justify-between px-4 py-3 hover:bg-stone-50 transition-colors" data-testid={`section-toggle-${sectionKey}`}>
        <div className="flex items-center gap-2">
          <Icon size={16} className="text-[#D4AF37]" />
          <span className="text-sm font-medium text-[#1C1C1C]">{title}</span>
          {badge && <span className="px-2 py-0.5 text-[10px] bg-[#D4AF37]/10 text-[#D4AF37] font-medium">{badge}</span>}
        </div>
        {expanded ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
      </button>
      <AnimatePresence>
        {expanded && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
            <div className="px-4 pb-4">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function TagInput({ value, onChange, placeholder, highlight, ...props }: {
  value: string[]; onChange: (v: string[]) => void; placeholder: string; highlight?: boolean; [key: string]: any;
}) {
  const [input, setInput] = useState("");
  const addTag = () => {
    const tag = input.trim();
    if (tag && !value.includes(tag)) {
      onChange([...value, tag]);
      setInput("");
    }
  };
  const removeTag = (tag: string) => onChange(value.filter(t => t !== tag));
  return (
    <div className={`border rounded-lg p-2 ${highlight ? "border-[#D4AF37] ring-1 ring-[#D4AF37]/30" : "border-stone-300"} transition-all`}>
      <div className="flex flex-wrap gap-1.5 mb-1.5">
        {value.map(tag => (
          <span key={tag} className="inline-flex items-center gap-1 px-2 py-0.5 bg-stone-100 text-stone-700 rounded-md text-xs">
            {tag}
            <button onClick={() => removeTag(tag)} className="text-stone-400 hover:text-red-500"><X size={10} /></button>
          </span>
        ))}
      </div>
      <input
        value={input}
        onChange={e => setInput(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }}
        placeholder={placeholder}
        className="w-full text-sm outline-none bg-transparent"
        {...props}
      />
    </div>
  );
}

function AdSetDetailView({ campaignId, campaigns, onEdit }: {
  campaignId: string; campaigns: Campaign[]; onEdit: (c: Campaign) => void;
}) {
  const queryClient = useQueryClient();
  const campaign = campaigns.find(c => c.id === campaignId);

  const { data: variants = [] } = useQuery<Variant[]>({
    queryKey: ["/api/admin/ads/variants", { campaignId }],
    queryFn: () => apiRequest(`/api/admin/ads/variants?campaignId=${campaignId}`),
  });

  const { data: creatives = [] } = useQuery<Array<{ id: string; studioProjectId?: string | null }>>({
    queryKey: ["/api/admin/ads/creatives", { campaignId }],
    queryFn: () => apiRequest(`/api/admin/ads/creatives?campaignId=${campaignId}`),
  });

  const studioCreativeIds = new Set(
    creatives.filter(c => c.studioProjectId).map(c => c.id)
  );

  const syncMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ads/sync-performance", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/ads"] }),
  });

  if (!campaign) return null;

  const targeting = campaign.targetAudience as any;
  const cpa = campaign.totalConversions > 0 ? Math.round(campaign.totalSpend / campaign.totalConversions) : 0;
  const roas = campaign.totalSpend > 0 ? (campaign.totalRevenue / campaign.totalSpend).toFixed(1) : "0";

  const copyAllForFacebook = (variant: Variant) => {
    const text = `--- Variant ${variant.variantLabel} ---\n\nPrimærtekst:\n${variant.primaryText}\n\nOverskrift:\n${variant.headline}\n\nBeskrivelse:\n${variant.description}\n\nCTA: ${CTA_OPTIONS.find(c => c.value === variant.callToAction)?.label || variant.callToAction}\n\nSporingslenke:\n${variant.trackingUrl}`;
    navigator.clipboard.writeText(text);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-stone-200 p-5">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <StatusBadge status={campaign.status} />
              <span className="px-2 py-0.5 text-xs bg-stone-100 text-stone-600">
                {OBJECTIVE_OPTIONS.find(o => o.value === campaign.objective)?.label || campaign.objective}
              </span>
              {campaign.budget && (
                <span className="text-xs text-stone-500">{formatKr(campaign.budget)} {campaign.budgetType === "daily" ? "/ dag" : "totalt"}</span>
              )}
            </div>
            {campaign.notes && <p className="text-sm text-stone-500">{campaign.notes}</p>}
          </div>
          <div className="flex gap-2">
            <button onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending} className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-white border border-stone-200 rounded-lg hover:bg-stone-50" data-testid="button-sync-detail">
              <RefreshCw size={12} className={syncMutation.isPending ? "animate-spin" : ""} /> Synk
            </button>
            <button onClick={() => onEdit(campaign)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#D4AF37] text-[#1C1C1C] rounded-lg hover:bg-[#C4A030] font-medium" data-testid="button-edit-campaign">
              <Sparkles size={12} /> Rediger i builder
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-px bg-stone-200 border border-stone-200">
        <KPICard icon={DollarSign} label="Forbruk" value={formatKr(campaign.totalSpend || 0)} color="red" />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={String(campaign.totalConversions || 0)} color="emerald" />
        <KPICard icon={Target} label="CPA" value={cpa > 0 ? formatKr(cpa) : "–"} color="amber" />
        <KPICard icon={TrendingUp} label="ROAS" value={`${roas}x`} color="blue" />
      </div>

      {targeting && (
        <div className="bg-white border border-stone-200 p-5">
          <h3 className="text-sm font-semibold text-[#1C1C1C] mb-3 flex items-center gap-2"><Users size={14} className="text-[#D4AF37]" /> Målgruppe</h3>
          <div className="grid grid-cols-2 gap-4 text-sm">
            {(targeting.ageMin || targeting.ageMax) && (
              <div><span className="text-stone-500 text-xs">Alder:</span> <span className="text-[#1C1C1C]">{targeting.ageMin || 18}–{targeting.ageMax || 65} år</span></div>
            )}
            {targeting.gender && (
              <div><span className="text-stone-500 text-xs">Kjønn:</span> <span className="text-[#1C1C1C]">{targeting.gender === "female" ? "Kvinner" : targeting.gender === "male" ? "Menn" : "Alle"}</span></div>
            )}
            {targeting.locations && targeting.locations.length > 0 && (
              <div className="col-span-2">
                <span className="text-stone-500 text-xs block mb-1">Steder:</span>
                <div className="flex flex-wrap gap-1">{targeting.locations.map((l: string) => <span key={l} className="px-2 py-0.5 bg-stone-100 rounded text-xs text-stone-600">{l}</span>)}</div>
              </div>
            )}
            {targeting.interests && targeting.interests.length > 0 && (
              <div className="col-span-2">
                <span className="text-stone-500 text-xs block mb-1">Interesser:</span>
                <div className="flex flex-wrap gap-1">{targeting.interests.map((i: string) => <span key={i} className="px-2 py-0.5 bg-stone-100 text-stone-700 text-xs">{i}</span>)}</div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-[#1C1C1C]">Varianter ({variants.length})</h3>
        {variants.length === 0 ? (
          <div className="bg-white border border-stone-200 p-8 text-center">
            <p className="text-sm text-stone-500">Ingen varianter registrert ennå.</p>
          </div>
        ) : (
          variants.map(variant => (
            <div key={variant.id} className="bg-white border border-stone-200 p-5" data-testid={`variant-card-${variant.id}`}>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-lg bg-[#D4AF37]/10 text-[#D4AF37] flex items-center justify-center text-sm font-bold">{variant.variantLabel}</span>
                  <StatusBadge status={variant.status} />
                  {studioCreativeIds.has(variant.creativeId) && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium bg-purple-50 text-purple-700 border border-purple-200" data-testid={`badge-studio-${variant.id}`}>
                      <Wand2 size={10} /> Kreativt Verksted
                    </span>
                  )}
                </div>
                <CopyAllButton onClick={() => copyAllForFacebook(variant)} />
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Primærtekst</span>
                    <CopyButton text={variant.primaryText} label="primary" />
                  </div>
                  <p className="text-sm text-[#1C1C1C] mt-0.5 leading-relaxed">{variant.primaryText || "–"}</p>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Overskrift</span>
                    <CopyButton text={variant.headline} label="headline" />
                  </div>
                  <p className="text-sm font-semibold text-[#1C1C1C] mt-0.5">{variant.headline || "–"}</p>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Beskrivelse</span>
                    <CopyButton text={variant.description} label="description" />
                  </div>
                  <p className="text-xs text-stone-600 mt-0.5">{variant.description || "–"}</p>
                </div>
                <div className="flex items-center gap-4">
                  <div>
                    <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">CTA</span>
                    <p className="text-xs text-[#1C1C1C] mt-0.5">{CTA_OPTIONS.find(c => c.value === variant.callToAction)?.label || variant.callToAction}</p>
                  </div>
                </div>

                {variant.trackingUrl && (
                  <div className="bg-stone-50 border border-stone-200 p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Sporingslenke</span>
                      <CopyButton text={variant.trackingUrl} label="url" />
                    </div>
                    <p className="text-xs text-stone-600 font-mono break-all">{variant.trackingUrl}</p>
                  </div>
                )}

                {(variant.impressions > 0 || variant.conversions > 0) && (
                  <div className="grid grid-cols-3 md:grid-cols-6 gap-2 pt-2 border-t border-stone-100">
                    <MiniStat label="Visninger" value={String(variant.impressions)} />
                    <MiniStat label="Klikk" value={String(variant.clicks)} />
                    <MiniStat label="CTR" value={variant.ctr && parseFloat(variant.ctr) > 0 ? parseFloat(variant.ctr).toFixed(2) + "%" : "–"} />
                    <MiniStat label="Forbruk" value={variant.spend > 0 ? formatKr(variant.spend) : "–"} />
                    <MiniStat label="Konv." value={String(variant.conversions)} />
                    <MiniStat label="CPA" value={variant.cpa > 0 ? formatKr(variant.cpa) : "–"} />
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-center">
      <p className="text-xs font-medium text-[#1C1C1C]">{value}</p>
      <p className="text-[10px] text-stone-500">{label}</p>
    </div>
  );
}

function CopyAllButton({ onClick }: { onClick: () => void }) {
  const [copied, setCopied] = useState(false);
  const handleClick = () => {
    onClick();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button onClick={handleClick} className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#D4AF37]/10 text-[#D4AF37] rounded-lg hover:bg-[#D4AF37]/20 font-medium transition-colors" data-testid="button-copy-all">
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? "Kopiert!" : "Kopier for Facebook"}
    </button>
  );
}

function KnowledgeBaseView() {
  const { data: knowledgeBase } = useQuery<any>({
    queryKey: ["/api/admin/ads/knowledge-base"],
  });

  const [aiAnalysis, setAiAnalysis] = useState<any>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const topVariants = knowledgeBase?.topVariants || [];
  const frameworkPerf = knowledgeBase?.frameworkPerformance || [];

  const runAnalysis = async () => {
    if (topVariants.length === 0) return;
    setIsAnalyzing(true);
    try {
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

  return (
    <div className="space-y-4">
      <div className="bg-white border border-stone-200 p-5">
        <h3 className="text-sm font-semibold text-[#1C1C1C] mb-4">Ytelse per rammeverk</h3>
        {frameworkPerf.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {frameworkPerf.map((fp: any) => (
              <div key={fp.framework} className="border border-stone-200 p-3">
                <p className="text-sm font-medium text-[#1C1C1C] mb-2">{FRAMEWORK_OPTIONS.find(f => f.value === fp.framework)?.label || fp.framework}</p>
                <div className="grid grid-cols-2 gap-2">
                  <div><p className="text-xs font-medium text-[#1C1C1C]">{fp.variantCount}</p><p className="text-[10px] text-stone-500">Varianter</p></div>
                  <div><p className="text-xs font-medium text-[#1C1C1C]">{fp.avgCpa ? formatKr(fp.avgCpa) : "–"}</p><p className="text-[10px] text-stone-500">Snitt CPA</p></div>
                </div>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-stone-500">Ingen data ennå.</p>}
      </div>

      <div className="bg-white border border-stone-200 p-5">
        <h3 className="text-sm font-semibold text-[#1C1C1C] mb-4">Topp varianter</h3>
        {topVariants.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-stone-200">
                <th className="text-left py-2 px-3 text-xs text-stone-500 font-medium">Variant</th>
                <th className="text-left py-2 px-3 text-xs text-stone-500 font-medium">Overskrift</th>
                <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">Konv.</th>
                <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">CPA</th>
                <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">ROAS</th>
              </tr></thead>
              <tbody>
                {topVariants.map((v: any, i: number) => (
                  <tr key={v.id} className={i % 2 === 0 ? "" : "bg-stone-50/50"}>
                    <td className="py-2 px-3 font-medium text-[#1C1C1C]">{v.variantLabel}</td>
                    <td className="py-2 px-3 text-stone-600 truncate max-w-[200px]">{v.headline || "–"}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.conversions || 0}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.cpa > 0 ? formatKr(v.cpa) : "–"}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.roas && parseFloat(v.roas) > 0 ? parseFloat(v.roas).toFixed(1) + "x" : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-stone-500">Ingen varianter med data ennå.</p>}
      </div>

      <div className="bg-white border border-stone-200 p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-[#1C1C1C]">AI-analyse & Anbefalinger</h3>
          <button onClick={runAnalysis} disabled={isAnalyzing || topVariants.length === 0} className="flex items-center gap-2 px-3 py-1.5 text-sm bg-[#D4AF37] text-[#1C1C1C] rounded-lg hover:bg-[#C4A030] font-medium disabled:opacity-50" data-testid="button-run-analysis">
            <Brain size={14} className={isAnalyzing ? "animate-spin" : ""} />
            {isAnalyzing ? "Analyserer..." : "Kjør analyse"}
          </button>
        </div>
        {aiAnalysis ? (
          <div className="space-y-4">
            {aiAnalysis.summary && <div className="p-4 bg-stone-50 border border-stone-200"><p className="text-sm text-[#1C1C1C] leading-relaxed">{aiAnalysis.summary}</p></div>}
            {aiAnalysis.recommendations?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">Anbefalinger</p>
                <ul className="space-y-2">{aiAnalysis.recommendations.map((rec: string, i: number) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-[#1C1C1C]"><Lightbulb size={14} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />{rec}</li>
                ))}</ul>
              </div>
            )}
            {aiAnalysis.nextSteps?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">Neste steg</p>
                <ul className="space-y-1">{aiAnalysis.nextSteps.map((step: string, i: number) => (
                  <li key={i} className="text-sm text-stone-600">• {step}</li>
                ))}</ul>
              </div>
            )}
          </div>
        ) : <p className="text-sm text-stone-500">Klikk "Kjør analyse" for AI-baserte anbefalinger.</p>}
      </div>
    </div>
  );
}
