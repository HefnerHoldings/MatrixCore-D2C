import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Brain,
  TrendingUp,
  TrendingDown,
  Lightbulb,
  BookOpen,
  Play,
  Loader2,
  BarChart3,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Zap,
} from "lucide-react";

import { useTranslation } from "react-i18next";
interface PatternResult {
  pattern: string;
  score: number;
  occurrences: number;
}

interface DimensionPerformance {
  impressions: number;
  clicks: number;
  conversions: number;
  roas: number;
  ctr: number;
}

interface AnalysisResult {
  winningPatterns: PatternResult[];
  losingPatterns: PatternResult[];
  hookPerformance: Record<string, DimensionPerformance>;
  ctaPerformance: Record<string, DimensionPerformance>;
  visualPatternPerformance: Record<string, DimensionPerformance>;
  nextTestRecommendations: Array<{ recommendation: string; rationale: string; priority: string }>;
  summary: string;
  variantsAnalyzed: number;
}

interface Playbook {
  id: string;
  productSlug: string;
  productName: string;
  winningHooks: string[];
  winningTriggers: string[];
  winningCtas: string[];
  winningVisualPatterns: string[];
  losingPatterns: string[];
  doNotRepeat: string[];
  bestPerformingTone: string | null;
  avgWinningRoas: number | null;
  avgWinningCtr: number | null;
  totalAnalysisRuns: number;
  lastAnalysisAt: string | null;
}

interface OverviewData {
  analysis: AnalysisResult;
  playbooks: Playbook[];
  playbookCount: number;
}

interface AnalysisRun {
  id: string;
  type: string;
  campaignId: string | null;
  productSlug: string | null;
  status: string;
  summary: string | null;
  variantsAnalyzed: number;
  playbookUpdated: boolean;
  createdAt: string;
}

export function IntelligenceDashboard() {
  const [expandedPlaybook, setExpandedPlaybook] = useState<string | null>(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState("");

  const { data: overview, isLoading, refetch } = useQuery<OverviewData>({
    queryKey: ["intelligence-overview"],
    queryFn: () => apiRequest<OverviewData>("/api/admin/intelligence/overview"),
    staleTime: 60000,
  });

  const { data: campaigns } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["ad-campaigns-list"],
    queryFn: () => apiRequest("/api/admin/ads/campaigns"),
    staleTime: 120000,
  });

  const { data: history } = useQuery<AnalysisRun[]>({
    queryKey: ["analysis-history"],
    queryFn: () => apiRequest<AnalysisRun[]>("/api/admin/intelligence/analysis-history"),
    staleTime: 60000,
  });

  const analyzeCampaign = useMutation({
    mutationFn: (campaignId: string) =>
      apiRequest("/api/admin/intelligence/analyze-campaign", {
        method: "POST",
        body: JSON.stringify({ campaignId }),
        headers: { "Content-Type": "application/json" },
      }),
    onSuccess: () => refetch(),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20" data-testid="intelligence-loading">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
        <span className="ml-2 text-stone-500 text-sm">Laster intelligensdata...</span>
      </div>
    );
  }

  const analysis = overview?.analysis;
  const playbooks = overview?.playbooks || [];

  return (
    <div className="space-y-6" data-testid="intelligence-dashboard">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900 flex items-center gap-2" data-testid="text-intelligence-title">
            <Brain className="w-5 h-5" />
            Creative Intelligence
          </h2>
          <p className="text-sm text-stone-500 mt-1">
            {t("intelligenceDashboard:analyseLaeringsloopOgPlaybookOppdatering")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="border border-stone-300 text-sm px-3 py-1.5 bg-white text-stone-700"
            value={selectedCampaignId}
            onChange={(e) => setSelectedCampaignId(e.target.value)}
            data-testid="select-campaign-analysis"
          >
            <option value="">{t("intelligenceDashboard:velgKampanje")}</option>
            {campaigns?.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button
            className="bg-stone-900 text-white px-4 py-1.5 text-sm font-medium hover:bg-stone-800 disabled:opacity-50 flex items-center gap-1.5"
            onClick={() => selectedCampaignId && analyzeCampaign.mutate(selectedCampaignId)}
            disabled={!selectedCampaignId || analyzeCampaign.isPending}
            data-testid="button-run-analysis"
          >
            {analyzeCampaign.isPending ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            {t("intelligenceDashboard:kjoerAnalyse")}
          </button>
        </div>
      </div>

      {analysis && (
        <div className="border border-stone-200 bg-stone-50 p-4" data-testid="analysis-summary">
          <p className="text-sm text-stone-700">{analysis.summary}</p>
          <div className="flex gap-6 mt-3 text-xs text-stone-500">
            <span>{t("intelligenceDashboard:varianterAnalysert", { count: analysis.variantsAnalyzed })}</span>
            <span>{t("intelligenceDashboard:vinnendeMonster", { count: analysis.winningPatterns.length })}</span>
            <span>{t("intelligenceDashboard:tapendeMonster", { count: analysis.losingPatterns.length })}</span>
            <span>{playbooks.length} playbooks</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <PatternCard
          title={t("intelligenceDashboard:vinnendeMoenstre")}
          icon={<TrendingUp className="w-4 h-4 text-[#D4AF37]" />}
          patterns={analysis?.winningPatterns || []}
          emptyText=t("intelligenceDashboard:ingenVinnendeMoenstreFunnetEnnaa")
          colorClass="text-stone-700 bg-stone-50"
        />
        <PatternCard
          title={t("intelligenceDashboard:tapendeMoenstre")}
          icon={<TrendingDown className="w-4 h-4 text-stone-500" />}
          patterns={analysis?.losingPatterns || []}
          emptyText=t("intelligenceDashboard:ingenTapendeMoenstreOppdaget")
          colorClass="text-stone-600 bg-stone-50"
        />
      </div>

      {analysis && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <PerformanceTable
            title="Hook-ytelse"
            data={analysis.hookPerformance}
          />
          <PerformanceTable
            title="CTA-ytelse"
            data={analysis.ctaPerformance}
          />
          <PerformanceTable
            title={t("intelligenceDashboard:visueltMoenster")}
            data={analysis.visualPatternPerformance}
          />
        </div>
      )}

      {analysis && analysis.nextTestRecommendations.length > 0 && (
        <div className="border border-stone-200 p-4" data-testid="next-test-recommendations">
          <h3 className="text-sm font-semibold text-stone-800 flex items-center gap-2 mb-3">
            <Lightbulb className="w-4 h-4 text-stone-400" />
            {t("intelligenceDashboard:nesteTesterAaKjoere")}
          </h3>
          <div className="space-y-2">
            {analysis.nextTestRecommendations.map((rec, i) => (
              <div
                key={i}
                className="flex items-start gap-3 p-3 bg-white border border-stone-100"
                data-testid={`recommendation-${i}`}
              >
                <PriorityBadge priority={rec.priority} />
                <div className="flex-1">
                  <p className="text-sm text-stone-800 font-medium">{rec.recommendation}</p>
                  <p className="text-xs text-stone-500 mt-0.5">{rec.rationale}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {playbooks.length > 0 && (
        <div className="border border-stone-200 p-4" data-testid="playbooks-section">
          <h3 className="text-sm font-semibold text-stone-800 flex items-center gap-2 mb-3">
            <BookOpen className="w-4 h-4 text-stone-600" />
            Produktplaybooks ({playbooks.length})
          </h3>
          <div className="space-y-2">
            {playbooks.map((pb) => (
              <PlaybookCard
                key={pb.id}
                playbook={pb}
                expanded={expandedPlaybook === pb.id}
                onToggle={() => setExpandedPlaybook(expandedPlaybook === pb.id ? null : pb.id)}
              />
            ))}
          </div>
        </div>
      )}

      {history && history.length > 0 && (
        <div className="border border-stone-200 p-4" data-testid="analysis-history">
          <h3 className="text-sm font-semibold text-stone-800 flex items-center gap-2 mb-3">
            <BarChart3 className="w-4 h-4 text-stone-600" />
            Analysehistorikk
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-left text-stone-500 text-xs">
                  <th className="py-2 pr-4">Dato</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Varianter</th>
                  <th className="py-2 pr-4">Playbook</th>
                </tr>
              </thead>
              <tbody>
                {history.slice(0, 10).map((run) => (
                  <tr key={run.id} className="border-b border-stone-100" data-testid={`history-row-${run.id}`}>
                    <td className="py-2 pr-4 text-stone-600">
                      {new Date(run.createdAt).toLocaleDateString("nb-NO")}
                    </td>
                    <td className="py-2 pr-4 text-stone-700 capitalize">{run.type}</td>
                    <td className="py-2 pr-4">
                      <StatusBadge status={run.status} />
                    </td>
                    <td className="py-2 pr-4 text-stone-600">{run.variantsAnalyzed}</td>
                    <td className="py-2 pr-4">
                      {run.playbookUpdated ? (
                        <span className="text-[#D4AF37] text-xs">Oppdatert</span>
                      ) : (
                        <span className="text-stone-400 text-xs">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function PatternCard({
  title,
  icon,
  patterns,
  emptyText,
  colorClass,
}: {
  title: string;
  icon: React.ReactNode;
  patterns: PatternResult[];
  emptyText: string;
  colorClass: string;
}) {
  return (
    <div className="border border-stone-200 p-4" data-testid={`pattern-card-${title.toLowerCase().replace(/\s/g, "-")}`}>
      <h3 className="text-sm font-semibold text-stone-800 flex items-center gap-2 mb-3">
        {icon}
        {title}
      </h3>
      {patterns.length === 0 ? (
        <p className="text-xs text-stone-400">{emptyText}</p>
      ) : (
        <div className="space-y-1.5">
          {patterns.slice(0, 8).map((p, i) => (
            <div key={i} className="flex items-center justify-between py-1 border-b border-stone-50">
              <span className="text-xs text-stone-700 truncate max-w-[60%]">{p.pattern}</span>
              <div className="flex items-center gap-2">
                <span className={`text-xs px-1.5 py-0.5 ${colorClass}`}>
                  Score: {p.score}
                </span>
                <span className="text-xs text-stone-400">{p.occurrences}x</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PerformanceTable({
  title,
  data,
}: {
  title: string;
  data: Record<string, DimensionPerformance>;
}) {
  const entries = Object.entries(data).sort((a, b) => b[1].roas - a[1].roas);

  return (
    <div className="border border-stone-200 p-4" data-testid={`perf-table-${title.toLowerCase().replace(/\s/g, "-")}`}>
      <h3 className="text-sm font-semibold text-stone-800 mb-3">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-xs text-stone-400">Ingen data</p>
      ) : (
        <div className="space-y-1">
          {entries.slice(0, 8).map(([key, perf], i) => (
            <div key={i} className="flex items-center justify-between py-1.5 border-b border-stone-50 text-xs">
              <span className="text-stone-700 truncate max-w-[40%]">{key}</span>
              <div className="flex items-center gap-3 text-stone-500">
                <span>ROAS {perf.roas}x</span>
                <span>CTR {perf.ctr}%</span>
                <span>{perf.conversions} konv.</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PlaybookCard({
  playbook,
  expanded,
  onToggle,
}: {
  playbook: Playbook;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="border border-stone-200 bg-white" data-testid={`playbook-${playbook.productSlug}`}>
      <button
        className="w-full flex items-center justify-between p-3 text-left hover:bg-stone-50"
        onClick={onToggle}
        data-testid={`button-toggle-playbook-${playbook.productSlug}`}
      >
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-stone-600" />
          <span className="text-sm font-medium text-stone-800">{playbook.productName}</span>
          <span className="text-xs text-stone-400">({playbook.totalAnalysisRuns} analyser)</span>
        </div>
        <div className="flex items-center gap-3">
          {playbook.avgWinningRoas && (
            <span className="text-xs text-[#D4AF37]">ROAS {playbook.avgWinningRoas.toFixed(1)}x</span>
          )}
          {expanded ? <ChevronUp className="w-4 h-4 text-stone-400" /> : <ChevronDown className="w-4 h-4 text-stone-400" />}
        </div>
      </button>
      {expanded && (
        <div className="border-t border-stone-100 p-3 space-y-3 text-xs">
          {playbook.winningHooks.length > 0 && (
            <div>
              <span className="text-stone-500 font-medium">Vinnende hooks:</span>
              <div className="flex flex-wrap gap-1 mt-1">
                {playbook.winningHooks.map((h, i) => (
                  <span key={i} className="bg-stone-50 text-stone-700 px-2 py-0.5">{h}</span>
                ))}
              </div>
            </div>
          )}
          {playbook.winningCtas.length > 0 && (
            <div>
              <span className="text-stone-500 font-medium">Vinnende CTAer:</span>
              <div className="flex flex-wrap gap-1 mt-1">
                {playbook.winningCtas.map((c, i) => (
                  <span key={i} className="bg-stone-50 text-stone-700 px-2 py-0.5">{c}</span>
                ))}
              </div>
            </div>
          )}
          {playbook.doNotRepeat.length > 0 && (
            <div>
              <span className="text-stone-500 font-medium">Ikke gjenta:</span>
              <div className="flex flex-wrap gap-1 mt-1">
                {playbook.doNotRepeat.map((d, i) => (
                  <span key={i} className="bg-stone-50 text-stone-600 px-2 py-0.5">{d}</span>
                ))}
              </div>
            </div>
          )}
          {playbook.lastAnalysisAt && (
            <p className="text-stone-400">
              Sist analysert: {new Date(playbook.lastAnalysisAt).toLocaleDateString("nb-NO")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function PriorityBadge({ priority }: { priority: string }) {
  const styles: Record<string, string> = {
    high: "bg-stone-50 text-stone-600",
    medium: "bg-stone-50 text-stone-600",
    low: "bg-stone-100 text-stone-600",
  };

  const icons: Record<string, React.ReactNode> = {
    high: <Zap className="w-3 h-3" />,
    medium: <AlertTriangle className="w-3 h-3" />,
    low: <Lightbulb className="w-3 h-3" />,
  };

  return (
    <span className={`flex items-center gap-1 text-xs px-2 py-0.5 ${styles[priority] || styles.low}`}>
      {icons[priority] || icons.low}
      {priority === "high" ? t("intelligenceDashboard:hoey") : priority === "medium" ? "Middels" : "Lav"}
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === "completed") {
    return <span className="text-[#D4AF37] text-xs flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> {t("intelligenceDashboard:fullfoert")}</span>;
  }
  if (status === "running") {
    return <span className="text-stone-600 text-xs flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> {t("intelligenceDashboard:kjoerer")}</span>;
  }
  if (status === "failed") {
    return <span className="text-stone-500 text-xs flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Feilet</span>;
  }
  return <span className="text-stone-400 text-xs">{status}</span>;
}
