import { useState, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Plus, BarChart3, Target, TrendingUp, Eye, MousePointerClick,
  ShoppingCart, Copy, Check, ChevronRight, ChevronLeft,
  Link2, ArrowLeft, Globe, ExternalLink, Star, ImageIcon,
  DollarSign, Percent, Clipboard, PenLine, AlertCircle,
  RefreshCw, CheckCircle2, Newspaper,
} from "lucide-react";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";

interface Campaign {
  id: string;
  name: string;
  status: string;
  platform: string;
  objective: string;
  budget: number | null;
  startDate: string | null;
  endDate: string | null;
  goalType: string;
  goalValue: number | null;
  totalSpend: number;
  totalConversions: number;
  totalRevenue: number;
  shareToken: string | null;
  createdAt: string;
}

interface Variant {
  id: string;
  campaignId: string;
  variantLabel: string;
  utmId: string | null;
  utmContent: string;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToAction: string | null;
  imageUrl: string | null;
  trackingUrl: string | null;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  revenue: number;
  cpa: number;
  roas: string;
  ctr: string;
  status: string;
}

type WizardStep = 1 | 2 | 3;

interface CampaignForm {
  name: string;
  platform: string;
  startDate: string;
  endDate: string;
  budget: string;
  objective: string;
  goalType: string;
  goalValue: string;
  variants: VariantForm[];
}

interface VariantForm {
  label: string;
  headline: string;
  primaryText: string;
  utmId: string;
  utmContent: string;
  imageUrl: string;
  landingPageUrl: string;
}

const PLATFORM_OPTIONS = [
  { value: "vg", label: "VG Native" },
  { value: "facebook", label: "Facebook" },
  { value: "google", label: "Google" },
  { value: "tiktok", label: "TikTok" },
  { value: "custom", label: "Egendefinert" },
];

const GOAL_TYPE_OPTIONS = [
  { value: "klikk", label: "Klikk" },
  { value: "konverteringer", label: "Konverteringer" },
  { value: "omsetning", label: "Omsetning (kr)" },
  { value: "cpa", label: "Maks CPA (kr)" },
];

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  completed: "bg-stone-100 text-stone-700",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Utkast",
  active: "Aktiv",
  paused: "Pauset",
  completed: "Fullført",
};

function buildUtmUrl(baseUrl: string, platform: string, utmId: string, utmContent: string, campaignSlug: string): string {
  try {
    const url = new URL(baseUrl.startsWith("http") ? baseUrl : `https://${baseUrl}`);
    const slug = campaignSlug.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
    switch (platform) {
      case "vg":
        url.searchParams.set("utm_source", "vg");
        url.searchParams.set("utm_medium", "native");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      case "facebook":
        url.searchParams.set("utm_source", "facebook");
        url.searchParams.set("utm_medium", "paid_social");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      case "google":
        url.searchParams.set("utm_source", "google");
        url.searchParams.set("utm_medium", "cpc");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      case "tiktok":
        url.searchParams.set("utm_source", "tiktok");
        url.searchParams.set("utm_medium", "paid_social");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      default:
        url.searchParams.set("utm_source", platform || "custom");
        url.searchParams.set("utm_medium", "paid");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
    }
    return url.toString();
  } catch {
    return baseUrl;
  }
}

function parseVariantsFromText(raw: string): VariantForm[] {
  const labels = "ABCDEFGHIJ";
  const variants: VariantForm[] = [];

  const blocks = raw
    .split(/\n{2,}|(?=\bVariant\s+[A-J]\b)/i)
    .map(b => b.trim())
    .filter(b => b.length > 0);

  const extract = (block: string, keys: string[]): string => {
    for (const key of keys) {
      const re = new RegExp(`(?:^|\\n)\\s*${key}\\s*[:\\-]?\\s*(.+)`, "i");
      const m = block.match(re);
      if (m) return m[1].trim();
    }
    return "";
  };

  for (const block of blocks) {
    const lines = block.split("\n").map(l => l.trim()).filter(l => l.length > 0);
    const urlLine = lines.find(l => l.startsWith("http"));

    if (urlLine) {
      const headlineLine = lines.find(l => l !== urlLine && !l.startsWith("http")) || "";
      let utmId = "";
      let utmContent = "";
      let landingPageUrl = urlLine;
      try {
        const url = new URL(urlLine);
        utmId = url.searchParams.get("utm_id") || "";
        utmContent = url.searchParams.get("utm_content") || "";
        landingPageUrl = `${url.origin}${url.pathname}`;
      } catch {
      }
      if (headlineLine || utmId || utmContent) {
        const label = labels[variants.length] || String(variants.length + 1);
        variants.push({ label, headline: headlineLine, primaryText: "", utmId, utmContent, imageUrl: "", landingPageUrl });
      }
    } else {
      const headline = extract(block, ["overskrift", "headline", "tittel", "title"]);
      const primaryText = extract(block, ["tekst", "annonsetekst", "primærtekst", "primary.?text", "body", "body.?text", "description"]);
      const utmId = extract(block, ["utm_id", "utm-id", "utmid", "bildekode", "bilde.?id", "bilde.?kode", "creative.?id"]);
      const utmContent = extract(block, ["utm_content", "utm-content", "utmcontent", "tekstkode", "tekst.?id", "tekst.?kode", "ad.?id"]);
      const imageUrl = extract(block, ["bilde.?url", "image.?url", "bilde", "image", "img", "src"]);
      const landingPageUrl = extract(block, ["landingsside", "landing.?page", "url", "link"]) || "https://betakaroten.plus";

      if (headline || utmId || utmContent) {
        const label = labels[variants.length] || String(variants.length + 1);
        variants.push({ label, headline, primaryText, utmId, utmContent, imageUrl, landingPageUrl });
      }
    }
  }

  return variants.length > 0 ? variants : [];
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
      data-testid={`button-copy-${label || "text"}`}
    >
      {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
      {copied ? "Kopiert!" : (label || "Kopier")}
    </button>
  );
}

interface CampaignAnalysisTabProps {
  onBack?: () => void;
}

export default function CampaignAnalysisTab({ onBack }: CampaignAnalysisTabProps) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<"list" | "wizard" | "detail">("list");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);

  const { data: campaigns = [], isLoading } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const goToDetail = (id: string) => {
    setSelectedCampaignId(id);
    setView("detail");
  };

  const goToList = () => {
    setView("list");
    setSelectedCampaignId(null);
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {onBack && view === "list" && (
        <FullScreenHeader
          title="Kampanjeanalyse"
          icon={<BarChart3 size={16} />}
          onBack={onBack}
        />
      )}

      {view === "list" && (
        <CampaignList
          campaigns={campaigns}
          isLoading={isLoading}
          onSelect={goToDetail}
          onCreate={() => setView("wizard")}
        />
      )}

      {view === "wizard" && (
        <CampaignWizard
          onBack={goToList}
          onSaved={(id) => {
            queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
            goToDetail(id);
          }}
        />
      )}

      {view === "detail" && selectedCampaignId && (
        <CampaignDetail
          campaignId={selectedCampaignId}
          campaigns={campaigns}
          onBack={goToList}
        />
      )}
    </motion.div>
  );
}

function CampaignList({
  campaigns, isLoading, onSelect, onCreate,
}: {
  campaigns: Campaign[];
  isLoading: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}) {
  const totalImpressions = campaigns.reduce((s, c) => s + (c.totalConversions || 0) * 25, 0);
  const totalConv = campaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
  const totalRev = campaigns.reduce((s, c) => s + (c.totalRevenue || 0), 0);
  const totalSpend = campaigns.reduce((s, c) => s + (c.totalSpend || 0), 0);

  return (
    <div data-testid="campaign-analysis-list">
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-xl font-bold text-stone-900 tracking-tight flex items-center gap-2">
            <BarChart3 size={18} className="text-[#D4AF37]" />
            Kampanjeanalyse
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">UTM-tracking, A/B-resultater og delbare rapporter per kampanje</p>
        </div>
        <button
          onClick={onCreate}
          className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
          data-testid="button-new-analysis-campaign"
        >
          <Plus size={14} /> Ny kampanje
        </button>
      </div>

      <div className="grid grid-cols-4 gap-px bg-stone-200 border border-stone-200 mb-5">
        {[
          { label: "Kampanjer", value: String(campaigns.length), icon: <BarChart3 size={14} /> },
          { label: "Konv.", value: String(totalConv), icon: <ShoppingCart size={14} /> },
          { label: "Omsetning", value: totalRev > 0 ? `${totalRev.toLocaleString("nb-NO")} kr` : "–", icon: <TrendingUp size={14} /> },
          { label: "Forbruk", value: totalSpend > 0 ? `${totalSpend.toLocaleString("nb-NO")} kr` : "–", icon: <DollarSign size={14} /> },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white p-3" data-testid={`kpi-analysis-${kpi.label}`}>
            <div className="flex items-center gap-1.5 text-stone-400 mb-1">{kpi.icon}<span className="text-[10px]">{kpi.label}</span></div>
            <p className="text-lg font-bold text-stone-900">{kpi.value}</p>
          </div>
        ))}
      </div>

      {isLoading ? (
        <p className="text-xs text-stone-400">Laster kampanjer...</p>
      ) : campaigns.length === 0 ? (
        <div className="border border-stone-200 bg-white p-10 text-center">
          <BarChart3 size={40} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm font-medium text-stone-700 mb-1">Ingen kampanjer ennå</p>
          <p className="text-xs text-stone-400 mb-4">Opprett en kampanje for å starte UTM-tracking og A/B-analyse</p>
          <button
            onClick={onCreate}
            className="text-xs px-3 py-2 bg-[#D4AF37] text-[#1C1C1C] font-medium hover:bg-[#C4A030] transition-colors"
            data-testid="button-create-first-campaign"
          >
            <Plus size={12} className="inline mr-1" />Opprett første kampanje
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {campaigns.map((c) => {
            const cpa = c.totalConversions > 0 ? Math.round(c.totalSpend / c.totalConversions) : 0;
            const platform = PLATFORM_OPTIONS.find((p) => p.value === c.platform)?.label || c.platform || "Custom";
            return (
              <button
                key={c.id}
                onClick={() => onSelect(c.id)}
                className="w-full bg-white border border-stone-200 p-4 hover:border-[#D4AF37]/30 transition-colors text-left flex items-center justify-between group"
                data-testid={`row-analysis-campaign-${c.id}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 shrink-0 ${STATUS_COLORS[c.status] || "bg-stone-100 text-stone-600"}`}>
                    {STATUS_LABELS[c.status] || c.status}
                  </span>
                  <span className="text-xs px-1.5 py-0.5 bg-stone-100 text-stone-600 shrink-0">{platform}</span>
                  <span className="text-sm font-medium text-stone-800 truncate">{c.name}</span>
                </div>
                <div className="flex items-center gap-5 text-[11px] text-stone-500 shrink-0">
                  <span><span className="font-medium text-stone-700">{c.totalConversions || 0}</span> konv.</span>
                  <span><span className="font-medium text-stone-700">{cpa > 0 ? `${cpa} kr` : "–"}</span> CPA</span>
                  <span><span className="font-medium text-stone-700">{c.totalRevenue > 0 ? `${c.totalRevenue.toLocaleString("nb-NO")} kr` : "–"}</span> omsetning</span>
                  <ChevronRight size={16} className="text-stone-300 group-hover:text-[#D4AF37] transition-colors" />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CampaignWizard({ onBack, onSaved }: { onBack: () => void; onSaved: (id: string) => void }) {
  const [step, setStep] = useState<WizardStep>(1);
  const [form, setForm] = useState<CampaignForm>({
    name: "",
    platform: "vg",
    startDate: "",
    endDate: "",
    budget: "",
    objective: "conversions",
    goalType: "konverteringer",
    goalValue: "",
    variants: [{ label: "A", headline: "", primaryText: "", utmId: "", utmContent: "", imageUrl: "", landingPageUrl: "https://betakaroten.plus" }],
  });
  const [error, setError] = useState<string | null>(null);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);

  const applyPaste = () => {
    setPasteError(null);
    const parsed = parseVariantsFromText(pasteText);
    if (parsed.length === 0) {
      setPasteError("Kunne ikke gjenkjenne noen varianter. Støttede formater: (1) overskrift + URL per variant, adskilt med tom linje, eller (2) label:verdi-par med overskrift/utm_id per variant.");
      return;
    }
    setForm(f => ({ ...f, variants: parsed }));
    setPasteMode(false);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const campaign = await apiRequest<{ id: string; [key: string]: unknown }>("/api/admin/ads/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          platform: form.platform,
          objective: form.objective,
          budget: form.budget ? parseInt(form.budget) : null,
          startDate: form.startDate ? new Date(form.startDate) : null,
          endDate: form.endDate ? new Date(form.endDate) : null,
          goalType: form.goalType,
          goalValue: form.goalValue ? parseInt(form.goalValue) : null,
          status: "draft",
        }),
        headers: { "Content-Type": "application/json" },
      });

      const creative = await apiRequest<{ id: string }>("/api/admin/ads/creatives", {
        method: "POST",
        body: JSON.stringify({
          campaignId: campaign.id,
          name: `${form.name} — Varianter`,
          headline: form.variants[0]?.headline || "",
          primaryText: form.variants[0]?.primaryText || "",
          landingPageUrl: "https://betakaroten.plus",
          status: "active",
        }),
        headers: { "Content-Type": "application/json" },
      });

      const campaignSlug = form.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
      for (const v of form.variants) {
        const utmContent = v.utmContent.trim() || `rt-${v.label.toLowerCase()}-${crypto.randomUUID().substring(0, 8)}`;
        const trackingUrl = buildUtmUrl(v.landingPageUrl || "https://betakaroten.plus", form.platform, v.utmId, utmContent, campaignSlug);
        await apiRequest("/api/admin/ads/variants", {
          method: "POST",
          body: JSON.stringify({
            creativeId: creative.id,
            campaignId: campaign.id,
            variantLabel: v.label,
            headline: v.headline,
            primaryText: v.primaryText,
            utmId: v.utmId,
            utmContent,
            trackingUrl,
            imageUrl: v.imageUrl || null,
            status: "active",
          }),
          headers: { "Content-Type": "application/json" },
        });
      }

      return campaign;
    },
    onSuccess: (campaign: { id: string; [key: string]: unknown }) => {
      onSaved(campaign.id as string);
    },
    onError: (err: Error) => {
      setError(err?.message || "Noe gikk galt");
    },
  });

  const addVariant = () => {
    const labels = "ABCDEFGHIJ";
    const label = labels[form.variants.length] || String(form.variants.length + 1);
    setForm(f => ({
      ...f,
      variants: [...f.variants, { label, headline: "", primaryText: "", utmId: "", utmContent: "", imageUrl: "", landingPageUrl: "https://betakaroten.plus" }],
    }));
  };

  const updateVariant = (i: number, field: keyof VariantForm, value: string) => {
    setForm(f => {
      const variants = [...f.variants];
      variants[i] = { ...variants[i], [field]: value };
      return { ...f, variants };
    });
  };

  const removeVariant = (i: number) => {
    if (form.variants.length <= 1) return;
    setForm(f => ({ ...f, variants: f.variants.filter((_, idx) => idx !== i) }));
  };

  const canNext = () => {
    if (step === 1) return form.name.trim().length > 0;
    if (step === 2) return form.goalType.length > 0;
    if (step === 3) return form.variants.every(v => v.headline.trim().length > 0);
    return false;
  };

  return (
    <div data-testid="campaign-wizard">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={onBack} className="p-1.5 hover:bg-stone-100 transition-colors" data-testid="button-wizard-back">
          <ArrowLeft size={16} />
        </button>
        <div>
          <h2 className="text-base font-bold text-stone-900">Ny kampanje</h2>
          <p className="text-xs text-stone-400">Steg {step} av 3</p>
        </div>
      </div>

      <div className="flex items-center gap-2 mb-6">
        {[1, 2, 3].map((s) => (
          <div key={s} className="flex items-center gap-2">
            <div className={`w-6 h-6 flex items-center justify-center text-[11px] font-bold border transition-colors ${step >= s ? "bg-[#D4AF37] border-[#D4AF37] text-[#1C1C1C]" : "bg-white border-stone-200 text-stone-400"}`}>
              {s}
            </div>
            {s < 3 && <div className={`h-px w-8 transition-colors ${step > s ? "bg-[#D4AF37]" : "bg-stone-200"}`} />}
          </div>
        ))}
        <span className="ml-2 text-xs text-stone-500">
          {step === 1 && "Kampanjeinfo"}
          {step === 2 && "Mål"}
          {step === 3 && "Annonsvarianter"}
        </span>
      </div>

      <div className="bg-white border border-stone-200 p-5 mb-4">
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Kampanjenavn *</label>
              <input
                type="text"
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="F.eks. VG Native — Mai 2025"
                className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-campaign-name"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Plattform</label>
              <div className="flex flex-wrap gap-2">
                {PLATFORM_OPTIONS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setForm(f => ({ ...f, platform: p.value }))}
                    className={`px-3 py-1.5 text-xs border transition-colors ${form.platform === p.value ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium" : "border-stone-200 text-stone-600 hover:border-stone-300"}`}
                    data-testid={`button-platform-${p.value}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Startdato</label>
                <input type="date" value={form.startDate} onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))} className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]" data-testid="input-start-date" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Sluttdato</label>
                <input type="date" value={form.endDate} onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))} className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]" data-testid="input-end-date" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Budsjett (kr)</label>
              <input type="number" value={form.budget} onChange={e => setForm(f => ({ ...f, budget: e.target.value }))} placeholder="F.eks. 50000" className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]" data-testid="input-budget" />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-2">Kampanjemål</label>
              <div className="flex flex-wrap gap-2">
                {GOAL_TYPE_OPTIONS.map((g) => (
                  <button
                    key={g.value}
                    type="button"
                    onClick={() => setForm(f => ({ ...f, goalType: g.value }))}
                    className={`px-3 py-1.5 text-xs border transition-colors ${form.goalType === g.value ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium" : "border-stone-200 text-stone-600 hover:border-stone-300"}`}
                    data-testid={`button-goal-${g.value}`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Målverdi</label>
              <input
                type="number"
                value={form.goalValue}
                onChange={e => setForm(f => ({ ...f, goalValue: e.target.value }))}
                placeholder={form.goalType === "omsetning" || form.goalType === "cpa" ? "kr" : "antall"}
                className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-goal-value"
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-stone-500">Legg til annonsevarianter med UTM-koder, overskrifter og tekster.</p>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => { setPasteMode(false); setPasteError(null); }}
                  className={`flex items-center gap-1 px-2 py-1 text-[10px] border transition-colors ${!pasteMode ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium" : "border-stone-200 text-stone-500 hover:border-stone-300"}`}
                  data-testid="button-mode-manual"
                >
                  <PenLine size={10} /> Manuell
                </button>
                <button
                  type="button"
                  onClick={() => { setPasteMode(true); setPasteError(null); }}
                  className={`flex items-center gap-1 px-2 py-1 text-[10px] border transition-colors ${pasteMode ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium" : "border-stone-200 text-stone-500 hover:border-stone-300"}`}
                  data-testid="button-mode-paste"
                >
                  <Clipboard size={10} /> Lim inn fra dokument
                </button>
              </div>
            </div>

            {pasteMode ? (
              <div className="space-y-3">
                <div className="bg-stone-50 border border-stone-200 p-3 text-[10px] text-stone-500 space-y-1">
                  <p className="font-medium text-stone-700">Format — lim inn ett avsnitt per variant:</p>
                  <pre className="whitespace-pre-wrap font-mono text-[10px] text-stone-500">{`Overskrift: Få naturlig gyllen hud fra innsiden
utm_id: bilde1-vg
utm_content: tekst1-royaltan
Tekst: Royal Tan betakaroten gir deg...
Bilde: https://...

Overskrift: Din sommer-hemmelighet
utm_id: bilde2-vg
utm_content: tekst2-royaltan
Tekst: 8 uker til et nytt skinn...`}</pre>
                  <p className="text-stone-400">Nøkkelord som støttes: Overskrift, Tekst, utm_id, utm_content, Bilde, Landingsside</p>
                </div>
                <textarea
                  value={pasteText}
                  onChange={e => { setPasteText(e.target.value); setPasteError(null); }}
                  placeholder="Lim inn tekst fra Word-dokument her..."
                  rows={14}
                  className="w-full border border-stone-200 px-3 py-2 text-xs font-mono focus:outline-none focus:border-[#D4AF37] resize-none"
                  data-testid="textarea-paste-variants"
                />
                {pasteError && (
                  <div className="flex items-start gap-2 text-xs text-red-600 bg-red-50 border border-red-200 p-3">
                    <AlertCircle size={14} className="shrink-0 mt-0.5" />
                    {pasteError}
                  </div>
                )}
                <button
                  type="button"
                  onClick={applyPaste}
                  disabled={!pasteText.trim()}
                  className="flex items-center gap-1.5 text-xs font-medium px-4 py-2 bg-stone-800 text-white hover:bg-stone-700 transition-colors disabled:opacity-40"
                  data-testid="button-parse-paste"
                >
                  <Clipboard size={12} /> Analyser og fyll inn varianter
                </button>
              </div>
            ) : (
              <>
            {form.variants.map((v, i) => (
              <div key={i} className="border border-stone-200 p-4 bg-stone-50" data-testid={`variant-form-${i}`}>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold text-stone-700">Variant {v.label}</span>
                  {form.variants.length > 1 && (
                    <button onClick={() => removeVariant(i)} className="text-xs text-stone-400 hover:text-red-500 transition-colors" data-testid={`button-remove-variant-${i}`}>Fjern</button>
                  )}
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="block text-[10px] font-medium text-stone-600 mb-1">Overskrift *</label>
                    <input
                      type="text"
                      value={v.headline}
                      onChange={e => updateVariant(i, "headline", e.target.value)}
                      placeholder="F.eks. Få naturlig gyllen hud fra innsiden"
                      className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                      data-testid={`input-variant-headline-${i}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-stone-600 mb-1">Annonsetekst</label>
                    <textarea
                      value={v.primaryText}
                      onChange={e => updateVariant(i, "primaryText", e.target.value)}
                      placeholder="Kort beskrivelse av annonsen..."
                      rows={2}
                      className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37] resize-none"
                      data-testid={`input-variant-text-${i}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-medium text-stone-600 mb-1">utm_id (bildekode)</label>
                      <input
                        type="text"
                        value={v.utmId}
                        onChange={e => updateVariant(i, "utmId", e.target.value)}
                        placeholder="F.eks. img-solklar-v1"
                        className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                        data-testid={`input-variant-utmid-${i}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-stone-600 mb-1">utm_content (tekstkode)</label>
                      <input
                        type="text"
                        value={v.utmContent}
                        onChange={e => updateVariant(i, "utmContent", e.target.value)}
                        placeholder="F.eks. txt-bronse-v1"
                        className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                        data-testid={`input-variant-utmcontent-${i}`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-stone-600 mb-1">Landingsside-URL</label>
                    <input
                      type="text"
                      value={v.landingPageUrl}
                      onChange={e => updateVariant(i, "landingPageUrl", e.target.value)}
                      className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                      data-testid={`input-variant-landing-${i}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-stone-600 mb-1">Bilde-URL (valgfritt)</label>
                    <input
                      type="text"
                      value={v.imageUrl}
                      onChange={e => updateVariant(i, "imageUrl", e.target.value)}
                      placeholder="https://..."
                      className="w-full border border-stone-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#D4AF37]"
                      data-testid={`input-variant-image-${i}`}
                    />
                  </div>
                  {v.headline && (v.utmId || v.utmContent) && (
                    <div className="mt-2 p-2 bg-white border border-stone-200">
                      <p className="text-[10px] text-stone-400 mb-1">UTM-URL (forhåndsvisning):</p>
                      <p className="text-[10px] text-stone-600 font-mono break-all">
                        {buildUtmUrl(v.landingPageUrl || "https://betakaroten.plus", form.platform, v.utmId, v.utmContent || `rt-${v.label.toLowerCase()}-preview`, form.name)}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ))}
            <button
              onClick={addVariant}
              className="flex items-center gap-1.5 text-xs text-stone-500 hover:text-[#D4AF37] transition-colors border border-dashed border-stone-200 px-3 py-2 w-full justify-center hover:border-[#D4AF37]/50"
              data-testid="button-add-variant"
            >
              <Plus size={12} /> Legg til variant
            </button>
              </>
            )}
          </div>
        )}
      </div>

      {error && <p className="text-xs text-red-500 mb-3" data-testid="text-wizard-error">{error}</p>}

      <div className="flex items-center justify-between">
        <button
          onClick={() => step > 1 ? setStep((s) => (s - 1) as WizardStep) : onBack()}
          className="flex items-center gap-1.5 text-xs text-stone-500 hover:text-stone-700 transition-colors px-3 py-2 border border-stone-200"
          data-testid="button-wizard-prev"
        >
          <ChevronLeft size={14} /> Tilbake
        </button>
        <button
          onClick={() => {
            if (step < 3) {
              setStep((s) => (s + 1) as WizardStep);
            } else {
              saveMutation.mutate();
            }
          }}
          disabled={!canNext() || saveMutation.isPending}
          className="flex items-center gap-1.5 text-xs font-medium px-4 py-2 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          data-testid="button-wizard-next"
        >
          {step < 3 ? "Neste" : (saveMutation.isPending ? "Lagrer..." : "Opprett kampanje")}
          {step < 3 && <ChevronRight size={14} />}
        </button>
      </div>
    </div>
  );
}

function CampaignDetail({ campaignId, campaigns, onBack }: {
  campaignId: string;
  campaigns: Campaign[];
  onBack: () => void;
}) {
  const queryClient = useQueryClient();
  const campaign = campaigns.find(c => c.id === campaignId);

  const { data: variants = [] } = useQuery<Variant[]>({
    queryKey: ["/api/admin/ads/variants", campaignId],
    queryFn: () => apiRequest(`/api/admin/ads/variants?campaignId=${campaignId}`),
  });

  const [shareUrl, setShareUrl] = useState<string | null>(campaign?.shareToken ? `${window.location.origin}/rapport/${campaign.shareToken}` : null);
  const [generatingShare, setGeneratingShare] = useState(false);
  const [updatingVariant, setUpdatingVariant] = useState<string | null>(null);

  const isVgCampaign = campaign?.platform === "vg";

  const { data: vgSyncStatus } = useQuery<{ latest?: { createdAt: string; status: string; errorMessage: string | null; campaignsMatched: number } }>({
    queryKey: ["/api/admin/ads/admarket-sync-status"],
    queryFn: () => apiRequest("/api/admin/ads/admarket-sync-status"),
    enabled: isVgCampaign,
  });

  const syncVgMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ads/sync-admarket", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/admarket-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants", campaignId] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
    },
  });

  const updateVariantStatus = async (variantId: string, status: string) => {
    setUpdatingVariant(variantId);
    try {
      await apiRequest(`/api/admin/ads/variants/${variantId}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
        headers: { "Content-Type": "application/json" },
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants", campaignId] });
    } finally {
      setUpdatingVariant(null);
    }
  };

  const generateShareToken = async () => {
    setGeneratingShare(true);
    try {
      const res = await apiRequest<{ shareToken: string }>(`/api/admin/ads/campaigns/${campaignId}/generate-share-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const url = `${window.location.origin}/rapport/${res.shareToken}`;
      setShareUrl(url);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
    } catch (err) {
      console.error("Failed to generate share token", err);
    } finally {
      setGeneratingShare(false);
    }
  };

  if (!campaign) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-stone-400">Kampanje ikke funnet</p>
        <button onClick={onBack} className="mt-3 text-xs text-[#D4AF37]">← Tilbake</button>
      </div>
    );
  }

  const totalImpressions = variants.reduce((s, v) => s + (v.impressions || 0), 0);
  const totalClicks = variants.reduce((s, v) => s + (v.clicks || 0), 0);
  const totalConversions = variants.reduce((s, v) => s + (v.conversions || 0), 0);
  const totalRevenue = variants.reduce((s, v) => s + (v.revenue || 0), 0);
  const totalSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);
  const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";
  const cpa = totalConversions > 0 ? Math.round(totalSpend / totalConversions) : 0;
  const platform = PLATFORM_OPTIONS.find(p => p.value === campaign.platform)?.label || campaign.platform || "Custom";

  const goalCurrent = campaign.goalType === "klikk"
    ? totalClicks
    : campaign.goalType === "omsetning"
    ? totalRevenue
    : campaign.goalType === "cpa"
    ? cpa
    : totalConversions;

  const goalProgress = campaign.goalValue
    ? campaign.goalType === "cpa"
      // For CPA: progress is how close current CPA is to target (lower = better); 100% = at or below target
      ? cpa > 0
        ? Math.min(100, Math.round((campaign.goalValue / cpa) * 100))
        : 0
      : Math.min(100, Math.round((goalCurrent / campaign.goalValue) * 100))
    : null;

  const campaignSlug = campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);

  const sortedByConversions = [...variants].sort((a, b) => (b.conversions || 0) - (a.conversions || 0));
  const winnerId = sortedByConversions[0]?.conversions > 0 ? sortedByConversions[0].id : null;

  return (
    <div data-testid="campaign-detail">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={onBack} className="p-1.5 hover:bg-stone-100 transition-colors" data-testid="button-detail-back">
          <ArrowLeft size={16} />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-stone-900 truncate">{campaign.name}</h2>
            <span className={`text-[10px] font-medium px-1.5 py-0.5 shrink-0 ${STATUS_COLORS[campaign.status] || "bg-stone-100 text-stone-600"}`}>
              {STATUS_LABELS[campaign.status] || campaign.status}
            </span>
            <span className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-600 shrink-0">{platform}</span>
          </div>
          <p className="text-xs text-stone-500">
            {campaign.startDate && new Date(campaign.startDate).toLocaleDateString("nb-NO")}
            {campaign.startDate && campaign.endDate && " – "}
            {campaign.endDate && new Date(campaign.endDate).toLocaleDateString("nb-NO")}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 md:grid-cols-6 gap-px bg-stone-200 border border-stone-200 mb-5">
        {[
          { label: "Imp.", value: totalImpressions.toLocaleString("nb-NO"), icon: <Eye size={12} /> },
          { label: "Klikk", value: totalClicks.toLocaleString("nb-NO"), icon: <MousePointerClick size={12} /> },
          { label: "CTR", value: `${ctr}%`, icon: <Percent size={12} /> },
          { label: "Konv.", value: String(totalConversions), icon: <ShoppingCart size={12} /> },
          { label: "Omsetn.", value: totalRevenue > 0 ? `${totalRevenue.toLocaleString("nb-NO")} kr` : "–", icon: <TrendingUp size={12} /> },
          { label: "CPA", value: cpa > 0 ? `${cpa} kr` : "–", icon: <Target size={12} /> },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white p-3" data-testid={`kpi-detail-${kpi.label}`}>
            <div className="flex items-center gap-1 text-stone-400 mb-1">{kpi.icon}<span className="text-[9px]">{kpi.label}</span></div>
            <p className="text-sm font-bold text-stone-900">{kpi.value}</p>
          </div>
        ))}
      </div>

      {isVgCampaign && (
        <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="vg-sync-section">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Newspaper size={14} className="text-[#D4AF37]" />
              <span className="text-xs font-medium text-stone-700">VG Native — Admarket-data</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => syncVgMutation.mutate()}
                disabled={syncVgMutation.isPending}
                className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
                data-testid="button-detail-sync-vg"
              >
                <RefreshCw size={10} className={syncVgMutation.isPending ? "animate-spin" : ""} />
                {syncVgMutation.isPending ? "Henter..." : "Hent VG-data"}
              </button>
              {syncVgMutation.isSuccess && (
                <span className="flex items-center gap-1 text-[10px] text-emerald-600">
                  <CheckCircle2 size={10} /> OK
                </span>
              )}
              {syncVgMutation.isError && (
                <span className="flex items-center gap-1 text-[10px] text-red-500">
                  <AlertCircle size={10} /> Feilet
                </span>
              )}
            </div>
          </div>
          {vgSyncStatus?.latest && (
            <p className="text-[10px] text-stone-400">
              Siste synk: {new Date(vgSyncStatus.latest.createdAt).toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              {vgSyncStatus.latest.status === "completed" && ` — ${vgSyncStatus.latest.campaignsMatched} kampanje(r) matchet`}
              {vgSyncStatus.latest.status === "failed" && (
                <span className="text-red-400"> — {vgSyncStatus.latest.errorMessage || "ukjent feil"}</span>
              )}
            </p>
          )}
          <p className="text-[10px] text-stone-400 mt-1">
            Automatisk synk kjøres daglig kl. 08:00. Data hentes fra admarket.no via Puppeteer.
          </p>
        </div>
      )}

      {goalProgress !== null && campaign.goalValue && (
        <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="campaign-goal-progress">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-stone-700">
              Fremdrift mot mål — {GOAL_TYPE_OPTIONS.find(g => g.value === campaign.goalType)?.label || campaign.goalType}
            </p>
            <p className="text-xs text-stone-500">
              {campaign.goalType === "cpa"
                ? `Nåværende: ${cpa > 0 ? `${cpa} kr` : "–"} / mål: maks ${campaign.goalValue.toLocaleString("nb-NO")} kr`
                : `${goalCurrent.toLocaleString("nb-NO")} / ${campaign.goalValue.toLocaleString("nb-NO")}`}
            </p>
          </div>
          <div className="h-2 bg-stone-100 overflow-hidden">
            <div
              className="h-full bg-[#D4AF37] transition-all"
              style={{ width: `${goalProgress}%` }}
              data-testid="goal-progress-bar"
            />
          </div>
          <p className="text-[10px] text-stone-400 mt-1">{goalProgress}% av målet nådd</p>
        </div>
      )}

      {variants.length > 0 && (() => {
        const goalType = campaign.goalType || "konverteringer";
        const isCpa = goalType === "cpa";
        const metricOf = (v: Variant): number => {
          if (goalType === "omsetning") return v.revenue || 0;
          if (goalType === "klikk") return v.clicks || 0;
          if (goalType === "rekkevidde") return v.impressions || 0;
          if (goalType === "cpa") return v.spend > 0 && v.conversions > 0 ? Math.round(v.spend / v.conversions) : 0;
          return v.conversions || 0;
        };
        const labelOf = (v: Variant): string => {
          const m = metricOf(v);
          if (goalType === "omsetning") return m > 0 ? `${m.toLocaleString("nb-NO")} kr` : "–";
          if (goalType === "cpa") return m > 0 ? `${m} kr CPA` : "–";
          if (goalType === "klikk") return `${m} klikk`;
          if (goalType === "rekkevidde") return m > 0 ? `${m.toLocaleString("nb-NO")} imp.` : "–";
          return `${m} konv.`;
        };
        const ranked = [...variants].sort((a, b) => isCpa
          ? (metricOf(a) === 0 ? 1 : metricOf(b) === 0 ? -1 : metricOf(a) - metricOf(b))
          : metricOf(b) - metricOf(a)
        );
        const best = metricOf(ranked[0]);
        const hasData = best > 0;
        const GOAL_LABELS: Record<string, string> = { konverteringer: "konv.", omsetning: "omsetning", klikk: "klikk", cpa: "CPA", rekkevidde: "rekkevidde" };
        const STATUS_VARIANT_COLORS: Record<string, string> = {
          active: "bg-green-50 text-green-700 border border-green-200",
          paused: "bg-stone-100 text-stone-500 border border-stone-200",
          scaling: "bg-[#D4AF37]/10 text-[#C4A030] border border-[#D4AF37]/30",
          draft: "bg-yellow-50 text-yellow-700 border border-yellow-200",
        };
        const STATUS_VARIANT_LABELS: Record<string, string> = {
          active: "Aktiv", paused: "Pauset", scaling: "Eskaleres", draft: "Utkast",
        };
        return (
          <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="optimization-panel">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xs font-bold text-stone-700 flex items-center gap-1.5">
                <TrendingUp size={14} className="text-[#D4AF37]" /> Hurtigoptimering
              </h3>
              <span className="text-[10px] text-stone-400">Rangert etter {GOAL_LABELS[goalType] || goalType}</span>
            </div>
            <div className="space-y-2">
              {ranked.map((v, i) => {
                const isFirst = i === 0;
                const isLast = i === ranked.length - 1 && ranked.length > 1;
                const metric = metricOf(v);
                const bar = hasData && !isCpa ? Math.max(4, Math.round((metric / best) * 100))
                  : hasData && isCpa ? (metric > 0 ? Math.max(4, Math.round((best / metric) * 100)) : 4)
                  : 4;
                const isPaused = v.status === "paused";
                const isScaling = v.status === "scaling";
                const isLoading = updatingVariant === v.id;
                return (
                  <div
                    key={v.id}
                    className={`flex items-center gap-3 p-3 border-l-2 transition-colors ${
                      isFirst && hasData ? "border-l-[#D4AF37] bg-[#D4AF37]/5"
                      : isLast && hasData ? "border-l-red-300 bg-red-50/50"
                      : "border-l-stone-200 bg-stone-50"
                    }`}
                    data-testid={`opt-variant-${v.id}`}
                  >
                    <span className={`text-sm font-bold w-5 shrink-0 ${isFirst && hasData ? "text-[#D4AF37]" : isLast && hasData ? "text-red-400" : "text-stone-300"}`}>
                      #{i + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="text-xs font-medium text-stone-800">Variant {v.variantLabel}</span>
                        {isFirst && hasData && <span className="text-[10px] text-[#D4AF37] font-semibold">★ Vinner</span>}
                        {isLast && hasData && ranked.length > 1 && <span className="text-[10px] text-red-500 font-medium">Svakest</span>}
                        <span className={`text-[9px] px-1.5 py-0.5 ${STATUS_VARIANT_COLORS[v.status] || "bg-stone-100 text-stone-600"}`}>
                          {STATUS_VARIANT_LABELS[v.status] || v.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-stone-200 overflow-hidden">
                          <div
                            className={`h-full transition-all ${isFirst && hasData ? "bg-[#D4AF37]" : isLast && hasData ? "bg-red-300" : "bg-stone-400"}`}
                            style={{ width: `${bar}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-stone-600 font-medium shrink-0 w-24 text-right">
                          {hasData ? labelOf(v) : "Ingen data ennå"}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {isPaused ? (
                        <button
                          onClick={() => updateVariantStatus(v.id, "active")}
                          disabled={isLoading}
                          className="text-[10px] px-2 py-1 bg-stone-800 text-white hover:bg-stone-700 transition-colors disabled:opacity-40"
                          data-testid={`button-activate-${v.id}`}
                        >
                          {isLoading ? "…" : "▶ Aktiver"}
                        </button>
                      ) : isScaling ? (
                        <button
                          onClick={() => updateVariantStatus(v.id, "active")}
                          disabled={isLoading}
                          className="text-[10px] px-2 py-1 border border-[#D4AF37] text-[#C4A030] hover:bg-[#D4AF37]/10 transition-colors disabled:opacity-40"
                          data-testid={`button-normalize-${v.id}`}
                        >
                          {isLoading ? "…" : "Normal"}
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => updateVariantStatus(v.id, "paused")}
                            disabled={isLoading}
                            className="text-[10px] px-2 py-1 border border-red-200 text-red-600 hover:bg-red-50 transition-colors disabled:opacity-40"
                            data-testid={`button-pause-${v.id}`}
                          >
                            {isLoading ? "…" : "⏸ Pause"}
                          </button>
                          {isFirst && (
                            <button
                              onClick={() => updateVariantStatus(v.id, "scaling")}
                              disabled={isLoading}
                              className="text-[10px] px-2 py-1 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-40 font-medium"
                              data-testid={`button-scale-${v.id}`}
                            >
                              {isLoading ? "…" : "⬆ Eskaler"}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {!hasData && (
              <p className="text-[10px] text-stone-400 mt-3">Ingen ytelsesdata ennå — UTM-tracking aktiveres når annonser er live og pikselet er installert.</p>
            )}
          </div>
        );
      })()}

      <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="creative-gallery">
        <h3 className="text-xs font-bold text-stone-700 mb-3 flex items-center gap-1.5"><ImageIcon size={14} /> Kreativt galleri</h3>
        {variants.length === 0 ? (
          <p className="text-xs text-stone-400">Ingen varianter ennå</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {variants.map((v) => {
              const utmUrl = v.trackingUrl || buildUtmUrl(
                "https://betakaroten.plus",
                campaign.platform,
                v.utmId || v.variantLabel,
                v.utmContent,
                campaignSlug
              );
              const pixelTag = `<img src="${window.location.origin}/api/pixel/${v.id}.gif" width="1" height="1" style="display:none" alt="" />`;
              const isWinner = v.id === winnerId;
              return (
                <div key={v.id} className={`border p-3 ${isWinner ? "border-[#D4AF37] bg-[#D4AF37]/5" : "border-stone-200 bg-stone-50"}`} data-testid={`variant-card-${v.id}`}>
                  <div className="flex items-start gap-3">
                    {v.imageUrl ? (
                      <img src={v.imageUrl} alt={v.headline || ""} className="w-16 h-16 object-cover border border-stone-200 shrink-0" />
                    ) : (
                      <div className="w-16 h-16 bg-stone-200 flex items-center justify-center shrink-0">
                        <ImageIcon size={20} className="text-stone-400" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="text-xs font-bold text-stone-700">Variant {v.variantLabel}</span>
                        {isWinner && <span className="flex items-center gap-0.5 text-[10px] text-[#D4AF37] font-medium"><Star size={10} fill="currentColor" /> Vinner</span>}
                      </div>
                      <p className="text-xs font-medium text-stone-800 truncate">{v.headline || "–"}</p>
                      {v.utmId && <p className="text-[10px] text-stone-400">utm_id: {v.utmId}</p>}
                    </div>
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] text-stone-500 font-mono truncate flex-1 mr-2">{utmUrl.substring(0, 60)}...</p>
                      <CopyButton text={utmUrl} label="UTM-URL" />
                    </div>
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] text-stone-500 font-mono truncate flex-1 mr-2">{pixelTag.substring(0, 50)}...</p>
                      <CopyButton text={pixelTag} label="piksel" />
                    </div>
                    <div className="pt-1.5 border-t border-stone-100">
                      <CopyButton
                        text={[
                          `Variant ${v.variantLabel}`,
                          `Overskrift: ${v.headline || "–"}`,
                          `Tekst: ${v.primaryText || "–"}`,
                          `CTA: ${v.callToAction || "SHOP_NOW"}`,
                          `Tracking-URL: ${utmUrl}`,
                        ].join("\n")}
                        label={`kopier-alt-${v.variantLabel}`}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="ab-result-table">
        <h3 className="text-xs font-bold text-stone-700 mb-3 flex items-center gap-1.5"><BarChart3 size={14} /> A/B-resultater</h3>
        {variants.length === 0 ? (
          <p className="text-xs text-stone-400">Ingen varianter å sammenligne</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left text-[10px] font-medium text-stone-500 py-2 pr-4">Variant</th>
                  <th className="text-left text-[10px] font-medium text-stone-500 py-2 pr-4">utm_id</th>
                  <th className="text-left text-[10px] font-medium text-stone-500 py-2 pr-4">utm_content</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Imp.</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Klikk</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">CTR</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Ordrer</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Omsetn.</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2">CPA</th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v) => {
                  const vCtr = v.impressions ? ((v.clicks || 0) / v.impressions * 100).toFixed(2) : "0";
                  const vCpa = v.conversions ? Math.round((v.spend || 0) / v.conversions) : 0;
                  const isWinner = v.id === winnerId;
                  return (
                    <tr key={v.id} className={`border-b border-stone-50 ${isWinner ? "bg-[#D4AF37]/5" : ""}`} data-testid={`ab-row-${v.id}`}>
                      <td className="py-2 pr-4">
                        <span className="font-medium text-stone-800">{v.variantLabel}</span>
                        {isWinner && <Star size={10} className="inline ml-1 text-[#D4AF37]" fill="currentColor" />}
                      </td>
                      <td className="py-2 pr-4 text-stone-500 font-mono text-[10px]">{v.utmId || "–"}</td>
                      <td className="py-2 pr-4 text-stone-500 font-mono text-[10px] max-w-[100px] truncate">{v.utmContent || "–"}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{(v.impressions || 0).toLocaleString("nb-NO")}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{(v.clicks || 0).toLocaleString("nb-NO")}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{vCtr}%</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{v.conversions || 0}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{v.revenue ? `${v.revenue.toLocaleString("nb-NO")} kr` : "–"}</td>
                      <td className="py-2 text-right text-stone-700">{vCpa > 0 ? `${vCpa} kr` : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-white border border-stone-200 p-4" data-testid="share-link-section">
        <h3 className="text-xs font-bold text-stone-700 mb-3 flex items-center gap-1.5"><Link2 size={14} /> Delelenke for byrå/VG</h3>
        {shareUrl ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 p-2 bg-stone-50 border border-stone-200">
              <Globe size={12} className="text-stone-400 shrink-0" />
              <span className="text-xs font-mono text-stone-700 truncate flex-1">{shareUrl}</span>
              <CopyButton text={shareUrl} label="lenke" />
              <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="text-stone-400 hover:text-[#D4AF37] transition-colors" data-testid="link-open-rapport">
                <ExternalLink size={12} />
              </a>
            </div>
            <p className="text-[10px] text-stone-400">Offentlig rapport oppdateres hvert 5. minutt. Ingen innlogging nødvendig.</p>
          </div>
        ) : (
          <div>
            <p className="text-xs text-stone-500 mb-3">Generer en unik lenke til en offentlig rapport som oppdateres automatisk.</p>
            <button
              onClick={generateShareToken}
              disabled={generatingShare}
              className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 bg-stone-900 text-white hover:bg-stone-700 transition-colors disabled:opacity-50"
              data-testid="button-generate-share-link"
            >
              <Link2 size={12} /> {generatingShare ? "Genererer..." : "Generer delelenke"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
