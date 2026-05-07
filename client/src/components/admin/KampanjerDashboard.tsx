import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  DollarSign,
  ShoppingCart,
  TrendingUp,
  Target,
  Megaphone,
  UsersRound,
  FlaskConical,
  Brain,
  Wand2,
  BarChart3,
  Zap,
  Loader2,
  Copy,
  Check,
  X,
  AlertTriangle,
  AlertCircle,
  Info,
  ArrowUpRight,
  Sparkles,
  Newspaper,
  RefreshCw,
  CheckCircle2,
  Eye,
  MousePointerClick,
  Upload,
  FileSpreadsheet,
  Download,
  Package,
} from "lucide-react";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { MiniKPIStripe } from "@/components/admin/shared/MiniKPIStripe";
import { fmtCompact } from "@/components/admin/shared/formatters";
import { formatKr, apiRequest } from "@/lib/admin-utils";
import { CampaignPackGenerator } from "./CampaignPackGenerator";

type ExpandedView = "kampanjebygger" | "malgrupper" | "ab-testing" | "senter" | "annonsestudio" | "kampanjeanalyse" | null;

interface KampanjerDashboardProps {
  onExpand: (view: ExpandedView) => void;
}

interface Campaign {
  id: string;
  name: string;
  objective: string;
  status: string;
  totalSpend: number;
  totalConversions: number;
  totalRevenue: number;
  source?: string;
  articleId?: string;
  suggestedAngles?: Array<{ type: string; hook: string; platform: string }>;
  notes?: string;
}

interface AbTest {
  id: string;
  name: string;
  page: string;
  element: string;
  status: string;
}

interface Segment {
  id: string;
  name: string;
  estimatedSize: number;
  isActive: boolean;
  segmentType: string;
}

interface AiPerformanceAnalysis {
  summary: string;
  winners: string[];
  losers: string[];
  recommendations: string[];
  nextSteps: string[];
  patternInsights: string[];
}

interface Alert {
  type: string;
  severity: "warning" | "danger" | "info";
  message: string;
  variantId?: string;
  campaignId?: string;
}

interface QuickLaunchResult {
  campaign: { id: string; name: string };
  variants: Array<{
    id: string;
    variantLabel: string;
    headline: string;
    primaryText: string;
    callToAction: string;
    trackingUrl: string;
    angle: string;
  }>;
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Utkast",
  active: "Aktiv",
  paused: "Pauset",
  completed: t("kampanjerDashboard:fullfoert"),
  running: "Aktiv",
};

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  active: "bg-stone-50 text-stone-700",
  paused: "bg-stone-50 text-stone-600",
  completed: "bg-stone-100 text-stone-700",
  running: "bg-stone-50 text-stone-700",
};

const PLATFORM_OPTIONS = [
  { value: "vg", label: "VG Native" },
  { value: "facebook", label: "Facebook" },
  { value: "google", label: "Google" },
  { value: "tiktok", label: "TikTok" },
  { value: "custom", label: "Egendefinert" },
];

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
      {copied ? <Check size={12} className="text-[#D4AF37]" /> : <Copy size={12} />}
      {copied ? "Kopiert!" : (label || "Kopier")}
    </button>
  );
}

const ALERT_ICONS: Record<string, React.ReactNode> = {
  danger: <AlertCircle size={14} className="text-stone-500 shrink-0" />,
  warning: <AlertTriangle size={14} className="text-stone-400 shrink-0" />,
  info: <Info size={14} className="text-stone-500 shrink-0" />,
};

const ALERT_COLORS: Record<string, string> = {
  danger: "border-stone-200 bg-stone-50",
  warning: "border-stone-200 bg-stone-50",
  info: "border-stone-200 bg-stone-50",
};

interface VgSyncStatus {
  latest?: {
    id: string;
    status: string;
    campaignsFound: number;
    campaignsMatched: number;
    snapshotsCreated: number;
    errorMessage: string | null;
    createdAt: string;
  };
  history: Array<{
    id: string;
    status: string;
    createdAt: string;
  }>;
}

interface VgPerformance {
  summary: {
    totalImpressions: number;
    totalClicks: number;
    totalSpend: number;
    avgCtr: string;
    snapshotCount: number;
  };
}

export function KampanjerDashboard({ onExpand }: KampanjerDashboardProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const [showQuickLaunch, setShowQuickLaunch] = useState(false);
  const [showPackGenerator, setShowPackGenerator] = useState(false);
  const [qlDescription, setQlDescription] = useState("");
  const [qlPlatform, setQlPlatform] = useState("facebook");
  const [qlResult, setQlResult] = useState<QuickLaunchResult | null>(null);

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const { data: tests = [] } = useQuery<AbTest[]>({
    queryKey: ["/api/admin/ab-tests"],
  });

  const { data: segments = [] } = useQuery<Segment[]>({
    queryKey: ["segments"],
    queryFn: () => apiRequest<Segment[]>("/api/admin/segments"),
    retry: 1,
  });

  const { data: aiPanel, isLoading: aiPanelLoading } = useQuery<AiPerformanceAnalysis>({
    queryKey: ["/api/admin/ads/ai-performance-panel"],
    retry: 1,
    staleTime: 15 * 60 * 1000,
  });

  const { data: alerts = [] } = useQuery<Alert[]>({
    queryKey: ["/api/admin/ads/alerts"],
    retry: 1,
    staleTime: 5 * 60 * 1000,
  });

  const { data: vgSyncStatus } = useQuery<VgSyncStatus>({
    queryKey: ["/api/admin/ads/admarket-sync-status"],
    queryFn: () => apiRequest<VgSyncStatus>("/api/admin/ads/admarket-sync-status"),
    retry: 1,
    refetchInterval: 30000,
  });

  const { data: vgPerformance } = useQuery<VgPerformance>({
    queryKey: ["/api/admin/ads/vg-performance"],
    queryFn: () => apiRequest<VgPerformance>("/api/admin/ads/vg-performance"),
    retry: 1,
  });

  const quickLaunchMutation = useMutation({
    mutationFn: async () => {
      return apiRequest<QuickLaunchResult>("/api/admin/ads/quick-launch", {
        method: "POST",
        body: JSON.stringify({ description: qlDescription, platform: qlPlatform }),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: (data) => {
      setQlResult(data);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
    },
  });

  const syncAdmarketMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ads/sync-admarket", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/admarket-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/vg-performance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
    },
  });

  const { data: suggestedCampaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/suggested-campaigns"],
    refetchInterval: 60000,
  });

  const approveMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/admin/ads/campaigns/${id}/approve`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/suggested-campaigns"] });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/admin/ads/campaigns/${id}/reject`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/suggested-campaigns"] });
    },
  });

  const [csvImportResult, setCsvImportResult] = useState<{ rowsParsed: number; campaignsMatched: number; snapshotsCreated: number } | null>(null);

  const importCsvMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/admin/ads/import-vg-csv", {
        method: "POST",
        body: formData,
        credentials: "include",
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({ error: "Ukjent feil" }));
        throw new Error(err.error || "Import feilet");
      }
      return response.json();
    },
    onSuccess: (data) => {
      setCsvImportResult({ rowsParsed: data.rowsParsed, campaignsMatched: data.campaignsMatched, snapshotsCreated: data.snapshotsCreated });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/admarket-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/vg-performance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      setTimeout(() => setCsvImportResult(null), 8000);
    },
  });

  const handleCsvUpload = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".csv,.tsv,.txt";
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) importCsvMutation.mutate(file);
    };
    input.click();
  }, [importCsvMutation]);

  const totalSpend = campaigns.reduce((s, c) => s + (c.totalSpend || 0), 0);
  const totalConv = campaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
  const totalRev = campaigns.reduce((s, c) => s + (c.totalRevenue || 0), 0);
  const avgCpa = totalConv > 0 ? Math.round(totalSpend / totalConv) : 0;
  const roas = totalSpend > 0 ? (totalRev / totalSpend).toFixed(1) : "0.0";

  const activeCampaigns = campaigns.filter(c => c.status === "active" || c.status === "running");
  const runningTests = tests.filter(t => t.status === "running");
  const activeSegments = segments.filter(s => s.isActive);

  const closeQuickLaunch = () => {
    setShowQuickLaunch(false);
    setQlDescription("");
    setQlPlatform("facebook");
    setQlResult(null);
    quickLaunchMutation.reset();
  };

  return (
    <div data-testid="panel-kampanjer-dashboard">
      <div className="mb-5">
        <div className="flex items-center gap-2.5 mb-1">
          <Megaphone size={20} className="text-[#D4AF37]" />
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">{t("kampanjeHub.dashboard.title", "Kampanjer")}</h2>
        </div>
        <p className="text-xs text-stone-500 mb-4">{t("kampanjeHub.dashboard.subtitle", t("kampanjerDashboard:annonsekampanjerMaalgrupperABTester"))}</p>
        <div className="flex items-center gap-1 flex-wrap">
          <button
            onClick={() => window.open('/api/admin/export/report-pdf?type=campaigns&period=30', '_blank')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-stone-500 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37]/40 bg-white transition-colors"
            data-testid="button-export-campaigns-pdf"
          >
            <Download size={12} />
            Eksporter PDF
          </button>
          <button
            onClick={() => setShowPackGenerator(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-[#1C1C1C] bg-[#D4AF37] hover:bg-[#C4A030] transition-colors"
            data-testid="button-campaign-pack"
          >
            <Package size={12} />
            Kampanjepakke
          </button>
          <button
            onClick={() => setShowQuickLaunch(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-stone-500 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37]/40 bg-white transition-colors"
            data-testid="button-quick-launch"
          >
            <Zap size={12} />
            Hurtigtest
          </button>
          {[
            { label: "Annonsestudio", icon: <Wand2 size={12} />, view: "annonsestudio" as ExpandedView },
            { label: "Kampanjebygger", icon: <Megaphone size={12} />, view: "kampanjebygger" as ExpandedView },
            { label: "Kampanjeanalyse", icon: <BarChart3 size={12} />, view: "kampanjeanalyse" as ExpandedView },
            { label: t("kampanjerDashboard:maalgrupper"), icon: <UsersRound size={12} />, view: "malgrupper" as ExpandedView },
            { label: "A/B-testing", icon: <FlaskConical size={12} />, view: "ab-testing" as ExpandedView },
            { label: t("kampanjerDashboard:markedsfoeringsSenter"), icon: <Brain size={12} />, view: "senter" as ExpandedView },
          ].map(link => (
            <button
              key={link.view}
              onClick={() => onExpand(link.view)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-stone-500 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37]/40 bg-white transition-colors"
              data-testid={`quicklink-${link.view}`}
            >
              {link.icon}
              {link.label}
            </button>
          ))}
        </div>
      </div>

      {alerts.length > 0 && (
        <div className="mb-4 space-y-1.5" data-testid="alerts-panel">
          {alerts.slice(0, 3).map((alert, i) => (
            <div
              key={i}
              className={`flex items-start gap-2 px-3 py-2 border text-xs ${ALERT_COLORS[alert.severity] || "border-stone-200 bg-stone-50"}`}
              data-testid={`alert-${alert.type}-${i}`}
            >
              {ALERT_ICONS[alert.severity]}
              <span className="text-stone-700 leading-relaxed">{alert.message}</span>
            </div>
          ))}
        </div>
      )}

      {aiPanel && (
        <div className="mb-4 border border-stone-200 bg-white p-4" data-testid="ai-performance-panel">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles size={14} className="text-[#D4AF37]" />
            <h3 className="text-xs font-bold text-stone-700">AI-innsikt — siste 7 dager</h3>
            {aiPanelLoading && <Loader2 size={12} className="animate-spin text-stone-400" />}
          </div>
          <p className="text-xs text-stone-600 mb-3 leading-relaxed">{aiPanel.summary}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
            {aiPanel.winners.length > 0 && (
              <div className="flex items-start gap-2 p-2 bg-stone-50 border border-stone-100" data-testid="ai-top-variant">
                <ArrowUpRight size={12} className="text-[#D4AF37] mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-medium text-stone-700">Toppvarianter</p>
                  {aiPanel.winners.map((w, i) => (
                    <p key={i} className="text-[10px] text-[#D4AF37]">{w}</p>
                  ))}
                </div>
              </div>
            )}
            {aiPanel.losers.length > 0 && (
              <div className="flex items-start gap-2 p-2 bg-stone-50 border border-stone-100" data-testid="ai-bottom-variant">
                <AlertTriangle size={12} className="text-stone-500 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-medium text-stone-600">Svakeste</p>
                  {aiPanel.losers.map((l, i) => (
                    <p key={i} className="text-[10px] text-stone-500">{l}</p>
                  ))}
                </div>
              </div>
            )}
          </div>
          {aiPanel.recommendations.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-medium text-stone-700">Anbefalinger:</p>
              {aiPanel.recommendations.map((r, i) => (
                <p key={i} className="text-[10px] text-stone-500 pl-2">• {r}</p>
              ))}
            </div>
          )}
        </div>
      )}

      {suggestedCampaigns.length > 0 && (
        <div className="mb-4 space-y-2" data-testid="suggested-campaigns-panel">
          <div className="flex items-center gap-2 mb-2">
            <Sparkles size={14} className="text-[#D4AF37]" />
            <h3 className="text-xs font-bold text-stone-700">{t("kampanjerDashboard:foreslaatteKampanjeutkast")}</h3>
            <span className="text-[10px] font-medium px-1.5 py-0.5 bg-[#D4AF37]/10 text-[#C4A030] border border-[#D4AF37]/20" data-testid="badge-suggested-count">
              {suggestedCampaigns.length} forslag
            </span>
          </div>
          {suggestedCampaigns.map(sc => (
            <div key={sc.id} className="border border-[#D4AF37]/30 bg-[#D4AF37]/5 p-3" data-testid={`suggested-campaign-${sc.id}`}>
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[10px] font-medium px-1.5 py-0.5 bg-[#D4AF37]/20 text-[#C4A030]" data-testid={`badge-suggested-${sc.id}`}>
                    {t("kampanjerDashboard:foreslaatt")}
                  </span>
                  <span className="text-xs font-medium text-stone-800 truncate" data-testid={`text-suggested-name-${sc.id}`}>{sc.name}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => approveMutation.mutate(sc.id)}
                    disabled={approveMutation.isPending}
                    className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
                    data-testid={`button-approve-campaign-${sc.id}`}
                  >
                    <Check size={10} /> Godkjenn
                  </button>
                  <button
                    onClick={() => onExpand("kampanjebygger")}
                    className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-stone-600 border border-stone-200 hover:border-stone-300 transition-colors"
                    data-testid={`button-edit-campaign-${sc.id}`}
                  >
                    {t("kampanjerDashboard:rediger")}
                  </button>
                  <button
                    onClick={() => rejectMutation.mutate(sc.id)}
                    disabled={rejectMutation.isPending}
                    className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-stone-400 hover:text-stone-600 transition-colors disabled:opacity-50"
                    data-testid={`button-reject-campaign-${sc.id}`}
                  >
                    <X size={10} /> Forkast
                  </button>
                </div>
              </div>
              {sc.notes && (
                <p className="text-[11px] text-stone-500 mb-2" data-testid={`text-suggested-notes-${sc.id}`}>{sc.notes}</p>
              )}
              {sc.suggestedAngles && sc.suggestedAngles.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {sc.suggestedAngles.map((angle, i) => (
                    <span key={i} className="text-[9px] px-1.5 py-0.5 bg-white border border-stone-200 text-stone-500">
                      {angle.type} · {angle.platform}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <MiniKPIStripe
        items={[
          { label: "Forbruk", value: formatKr(totalSpend), icon: <DollarSign size={12} /> },
          { label: "Konverteringer", value: fmtCompact(totalConv), icon: <ShoppingCart size={12} /> },
          { label: "ROAS", value: `${roas}x`, icon: <TrendingUp size={12} /> },
          { label: "Snitt CPA", value: avgCpa > 0 ? `${formatKr(avgCpa)}` : "–", icon: <Target size={12} /> },
        ]}
      />

      <DashboardSection
        title={t("kampanjerDashboard:aktiveKampanjer")}
        description="Annonsekampanjer med forbruk, konverteringer og ROAS"
        icon={<Megaphone size={16} />}
        onExpand={() => onExpand("kampanjebygger")}
        badge={activeCampaigns.length}
        delay={0.05}
        testId="section-active-campaigns"
      >
        {campaigns.length === 0 ? (
          <p className="text-xs text-stone-400" data-testid="text-no-campaigns">{t("kampanjerDashboard:ingenKampanjerOpprettetEnnaa")}</p>
        ) : (
          <div className="space-y-2">
            {campaigns.slice(0, 5).map(c => {
              const cpa = c.totalConversions > 0 ? Math.round(c.totalSpend / c.totalConversions) : 0;
              const cRoas = c.totalSpend > 0 ? (c.totalRevenue / c.totalSpend).toFixed(1) : "0";
              return (
                <button
                  key={c.id}
                  onClick={() => navigate(`/admin/markedsforing/kampanjer/${c.id}`)}
                  className="w-full flex items-center justify-between py-1.5 border-b border-stone-50 last:border-0 text-left hover:bg-stone-50 transition-colors -mx-1 px-1"
                  data-testid={`row-campaign-${c.id}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`text-[10px] font-medium px-1.5 py-0.5 ${STATUS_COLORS[c.status] || "bg-stone-100 text-stone-600"}`}>
                      {STATUS_LABELS[c.status] || c.status}
                    </span>
                    {c.source === "auto_article" && c.status === "draft" && (
                      <span className="text-[9px] font-medium px-1 py-0.5 bg-[#D4AF37]/10 text-[#C4A030] border border-[#D4AF37]/20" data-testid={`badge-auto-${c.id}`}>
                        {t("kampanjerDashboard:foreslaatt")}
                      </span>
                    )}
                    <span className="text-xs font-medium text-stone-800 truncate">{c.name}</span>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] text-stone-500 shrink-0">
                    <span>{formatKr(c.totalSpend || 0)}</span>
                    <span>{c.totalConversions || 0} konv.</span>
                    <span>{cRoas}x</span>
                    <ArrowUpRight size={11} className="text-stone-300" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </DashboardSection>

      <DashboardSection
        title={t("kampanjerDashboard:maalgrupper")}
        description="Segmenter for retargeting og lookalike-audiences"
        icon={<UsersRound size={16} />}
        onExpand={() => onExpand("malgrupper")}
        badge={activeSegments.length}
        delay={0.1}
        testId="section-audiences"
      >
        {segments.length === 0 ? (
          <p className="text-xs text-stone-400" data-testid="text-no-segments">{t("kampanjerDashboard:ingenSegmenterOpprettetEnnaa")}</p>
        ) : (
          <div className="space-y-2">
            {segments.slice(0, 5).map(seg => (
              <div key={seg.id} className="flex items-center justify-between py-1.5 border-b border-stone-50 last:border-0" data-testid={`row-segment-${seg.id}`}>
                <div className="flex items-center gap-2">
                  <span className={`w-1.5 h-1.5 rounded-full ${seg.isActive ? "bg-[#D4AF37]" : "bg-stone-300"}`} />
                  <span className="text-xs font-medium text-stone-800">{seg.name}</span>
                  <span className="text-[10px] text-stone-400">{seg.segmentType === "lookalike_seed" ? "Lookalike" : "Custom"}</span>
                </div>
                <span className="text-[11px] text-stone-500">{fmtCompact(seg.estimatedSize)} brukere</span>
              </div>
            ))}
          </div>
        )}
      </DashboardSection>

      <DashboardSection
        title="A/B-tester"
        description=t("kampanjerDashboard:paagaaendeOgFullfoerteEksperimenter")
        icon={<FlaskConical size={16} />}
        onExpand={() => onExpand("ab-testing")}
        badge={runningTests.length}
        delay={0.15}
        testId="section-ab-tests"
      >
        {tests.length === 0 ? (
          <p className="text-xs text-stone-400" data-testid="text-no-tests">{t("kampanjerDashboard:ingenABTesterOpprettet")}</p>
        ) : (
          <div className="space-y-2">
            {tests.slice(0, 5).map(t => (
              <div key={t.id} className="flex items-center justify-between py-1.5 border-b border-stone-50 last:border-0" data-testid={`row-test-${t.id}`}>
                <div className="flex items-center gap-2">
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 ${STATUS_COLORS[t.status] || "bg-stone-100 text-stone-600"}`}>
                    {STATUS_LABELS[t.status] || t.status}
                  </span>
                  <span className="text-xs font-medium text-stone-800">{t.name}</span>
                </div>
                <span className="text-[11px] text-stone-400">{t.page} · {t.element}</span>
              </div>
            ))}
          </div>
        )}
      </DashboardSection>

      <DashboardSection
        title="VG Native"
        description="Annonsedata fra admarket.no (Schibsted) — visninger, klikk, CTR og forbruk"
        icon={<Newspaper size={16} />}
        badge={vgPerformance?.summary?.snapshotCount || 0}
        delay={0.18}
        testId="section-vg-native"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                onClick={handleCsvUpload}
                disabled={importCsvMutation.isPending}
                className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
                data-testid="button-import-vg-csv"
              >
                <Upload size={12} />
                {importCsvMutation.isPending ? "Importerer..." : t("kampanjerDashboard:lastOppRapport")}
              </button>
              {csvImportResult && (
                <span className="flex items-center gap-1 text-[10px] text-[#D4AF37]" data-testid="text-csv-import-success">
                  <CheckCircle2 size={10} /> {csvImportResult.rowsParsed} rader — {csvImportResult.campaignsMatched} matchet
                </span>
              )}
              {importCsvMutation.isError && (
                <span className="flex items-center gap-1 text-[10px] text-stone-500" data-testid="text-csv-import-error">
                  <AlertCircle size={10} /> {(importCsvMutation.error as Error)?.message || "Import feilet"}
                </span>
              )}
            </div>
            {vgSyncStatus?.latest && (
              <span className="text-[10px] text-stone-400" data-testid="text-last-sync">
                Siste synk: {new Date(vgSyncStatus.latest.createdAt).toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                {vgSyncStatus.latest.status === "failed" && (
                  <span className="ml-1 text-stone-400">(feilet)</span>
                )}
              </span>
            )}
          </div>

          {vgPerformance?.summary && vgPerformance.summary.snapshotCount > 0 ? (
            <div className="grid grid-cols-4 gap-px bg-stone-200 border border-stone-200">
              {[
                { label: "Visninger", value: fmtCompact(vgPerformance.summary.totalImpressions), icon: <Eye size={11} /> },
                { label: "Klikk", value: fmtCompact(vgPerformance.summary.totalClicks), icon: <MousePointerClick size={11} /> },
                { label: "CTR", value: `${vgPerformance.summary.avgCtr}%`, icon: <Target size={11} /> },
                { label: "Forbruk", value: formatKr(vgPerformance.summary.totalSpend), icon: <DollarSign size={11} /> },
              ].map((kpi) => (
                <div key={kpi.label} className="bg-white p-2.5" data-testid={`kpi-vg-${kpi.label}`}>
                  <div className="flex items-center gap-1 text-stone-400 mb-0.5">{kpi.icon}<span className="text-[9px]">{kpi.label}</span></div>
                  <p className="text-sm font-bold text-stone-900">{kpi.value}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-1.5" data-testid="text-no-vg-data">
              <p className="text-[11px] text-stone-400">
                {t("kampanjerDashboard:ingenVgDataEnnaaLast")}
              </p>
              <div className="flex items-start gap-1.5 text-[10px] text-stone-400 bg-stone-50 border border-stone-200 p-2">
                <FileSpreadsheet size={12} className="text-stone-400 shrink-0 mt-0.5" />
                <span>{t("kampanjerDashboard:cSVFormatKampanjeVisningerKlikk")}</span>
              </div>
            </div>
          )}

          {vgSyncStatus?.latest?.status === "failed" && vgSyncStatus.latest.errorMessage && (
            <div className="flex items-start gap-2 text-[11px] text-stone-500 bg-stone-50 border border-stone-200 p-2.5" data-testid="text-vg-sync-error-detail">
              <AlertCircle size={12} className="shrink-0 mt-0.5" />
              <span>{vgSyncStatus.latest.errorMessage}</span>
            </div>
          )}
        </div>
      </DashboardSection>

      <DashboardSection
        title="Markedsinnsikt"
        description="AI-strategireviews, landingssider og kunnskapsbase"
        icon={<Brain size={16} />}
        onExpand={() => onExpand("senter")}
        delay={0.2}
        testId="section-market-insight"
        compact
      >
        <p className="text-xs text-stone-500">
          {t("kampanjerDashboard:strategireviewsLandingssiderEksperimente")}
        </p>
      </DashboardSection>

      {showPackGenerator && (
        <CampaignPackGenerator onClose={() => setShowPackGenerator(false)} />
      )}

      {showQuickLaunch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" data-testid="quick-launch-overlay">
          <div className="bg-white border border-stone-200 w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto" data-testid="quick-launch-dialog">
            <div className="flex items-center justify-between p-4 border-b border-stone-200">
              <div className="flex items-center gap-2">
                <Zap size={16} className="text-[#D4AF37]" />
                <h3 className="text-sm font-bold text-stone-900">Hurtigtest</h3>
              </div>
              <button onClick={closeQuickLaunch} className="p-1 hover:bg-stone-100 transition-colors" data-testid="button-close-quick-launch">
                <X size={16} className="text-stone-400" />
              </button>
            </div>

            {!qlResult ? (
              <div className="p-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Beskriv kampanjen eller ideen</label>
                  <textarea
                    value={qlDescription}
                    onChange={e => setQlDescription(e.target.value)}
                    placeholder={t("kampanjerDashboard:fEksSommerkampanjeMedFokus")}
                    rows={3}
                    className="w-full border border-stone-200 px-3 py-2 text-sm resize-none focus:outline-none focus:border-[#D4AF37]"
                    data-testid="input-quick-description"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Plattform</label>
                  <div className="flex flex-wrap gap-2">
                    {PLATFORM_OPTIONS.map(p => (
                      <button
                        key={p.value}
                        type="button"
                        onClick={() => setQlPlatform(p.value)}
                        className={`px-3 py-1.5 text-xs border transition-colors ${qlPlatform === p.value ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium" : "border-stone-200 text-stone-600 hover:border-stone-300"}`}
                        data-testid={`button-ql-platform-${p.value}`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                {quickLaunchMutation.isError && (
                  <p className="text-xs text-stone-500" data-testid="text-ql-error">
                    {(quickLaunchMutation.error as Error)?.message || "Noe gikk galt"}
                  </p>
                )}
                <button
                  onClick={() => quickLaunchMutation.mutate()}
                  disabled={!qlDescription.trim() || quickLaunchMutation.isPending}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
                  data-testid="button-generate-quick-launch"
                >
                  {quickLaunchMutation.isPending ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      AI genererer varianter...
                    </>
                  ) : (
                    <>
                      <Zap size={14} />
                      {t("kampanjerDashboard:genererKampanje")}
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="p-4 space-y-4">
                <div className="flex items-center gap-2 p-2 bg-stone-50 border border-stone-200">
                  <Check size={14} className="text-[#D4AF37]" />
                  <p className="text-xs font-medium text-stone-700">Kampanje opprettet: {qlResult.campaign.name}</p>
                </div>

                <div className="space-y-3">
                  {qlResult.variants.map((v, i) => (
                    <div key={v.id} className="border border-stone-200 p-3 bg-stone-50" data-testid={`ql-variant-${i}`}>
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-xs font-bold text-stone-700">Variant {v.variantLabel}</span>
                        <span className="text-[10px] px-1.5 py-0.5 bg-stone-200 text-stone-600">{v.angle}</span>
                      </div>
                      <p className="text-xs font-medium text-stone-800 mb-1">{v.headline}</p>
                      <p className="text-[11px] text-stone-600 mb-2">{v.primaryText}</p>
                      <p className="text-[10px] text-stone-500 mb-2">CTA: {v.callToAction}</p>
                      <div className="flex items-center justify-between gap-2 p-2 bg-white border border-stone-200">
                        <p className="text-[10px] text-stone-500 font-mono truncate flex-1">{v.trackingUrl}</p>
                        <CopyButton text={v.trackingUrl} label={`url-${v.variantLabel}`} />
                      </div>
                      <div className="mt-1.5">
                        <CopyButton
                          text={[
                            `Variant ${v.variantLabel} (${v.angle})`,
                            `Overskrift: ${v.headline}`,
                            `Tekst: ${v.primaryText}`,
                            `CTA: ${v.callToAction}`,
                            `Tracking-URL: ${v.trackingUrl}`,
                          ].join("\n")}
                          label={`Kopier alt ${v.variantLabel}`}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      closeQuickLaunch();
                      onExpand("kampanjeanalyse");
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-stone-900 text-white hover:bg-stone-700 transition-colors"
                    data-testid="button-ql-go-to-analysis"
                  >
                    <BarChart3 size={12} /> {t("kampanjerDashboard:gaaTilKampanjeanalyse")}
                  </button>
                  <button
                    onClick={closeQuickLaunch}
                    className="px-3 py-2 text-xs text-stone-500 border border-stone-200 hover:bg-stone-50 transition-colors"
                    data-testid="button-ql-close"
                  >
                    Lukk
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
