import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";
import {
  FlaskConical,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Lightbulb,
  BookOpen,
  Clock,
  Loader2,
  Eye,
  Zap,
  ArrowLeft,
  Bot,
  Link2,
  Copy,
  ChevronDown,
  ArrowUpRight,
  Trophy,
} from "lucide-react";
import type { ExperimentData, ExperimentDetailData, UtmLinksData } from "./types";
import { fmt, fmtCurrency, crColor, goalMetricLabel } from "./utils";

function statusBadge(status: string) {
  const config: Record<string, { label: string; bg: string; text: string }> = {
    planned: { label: "Planlagt", bg: "bg-stone-100", text: "text-stone-600" },
    active: { label: "Aktiv", bg: "bg-emerald-50", text: "text-emerald-700" },
    completed: { label: "Fullført", bg: "bg-blue-50", text: "text-blue-700" },
    archived: { label: "Arkivert", bg: "bg-stone-100", text: "text-stone-500" },
  };
  const c = config[status] || { label: status, bg: "bg-stone-100", text: "text-stone-600" };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold ${c.bg} ${c.text}`} data-testid={`badge-status-${status}`}>
      {status === "active" && <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />}
      {c.label}
    </span>
  );
}

function insightTypeBadge(type: string) {
  const config: Record<string, { label: string; bg: string; text: string; icon: any }> = {
    winner: { label: "Vinner", bg: "bg-emerald-50", text: "text-emerald-700", icon: CheckCircle2 },
    loser: { label: "Taper", bg: "bg-red-50", text: "text-red-600", icon: XCircle },
    anomaly: { label: "Anomali", bg: "bg-amber-50", text: "text-amber-700", icon: AlertTriangle },
    opportunity: { label: "Mulighet", bg: "bg-blue-50", text: "text-blue-700", icon: Lightbulb },
    learning: { label: "Læring", bg: "bg-purple-50", text: "text-purple-700", icon: BookOpen },
  };
  const c = config[type] || { label: type, bg: "bg-stone-100", text: "text-stone-600", icon: Zap };
  const Icon = c.icon;
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${c.bg} ${c.text}`}>
      <Icon size={10} />
      {c.label}
    </span>
  );
}

function ExperimentDetail({ experimentId, onBack }: { experimentId: string; onBack: () => void }) {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const { data: exp, isLoading } = useQuery<ExperimentDetailData>({
    queryKey: ["experiment-detail", experimentId],
    queryFn: () => apiRequest<ExperimentDetailData>(`/api/admin/experiments/${experimentId}`),
  });

  const { data: utmData } = useQuery<UtmLinksData>({
    queryKey: ["experiment-utm", experimentId],
    queryFn: () => apiRequest<UtmLinksData>(`/api/admin/experiments/${experimentId}/utm-links`),
  });

  const handleCopy = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(null), 2000);
  };

  if (isLoading || !exp) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  const totalVisits = exp.results.reduce((s, r) => s + (r.visits || 0), 0);
  const totalConversions = exp.results.reduce((s, r) => s + (r.conversions || 0), 0);
  const totalSpend = exp.results.reduce((s, r) => s + (r.spend || 0), 0);
  const totalRevenue = exp.results.reduce((s, r) => s + (r.revenue || 0), 0);
  const overallCR = totalVisits > 0 ? ((totalConversions / totalVisits) * 100).toFixed(2) : "0";
  const overallCPA = totalConversions > 0 ? Math.round(totalSpend / totalConversions) : 0;
  const overallROAS = totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(2) : "0";

  let goalProgress: number | null = null;
  if (exp.goalMetric && exp.goalTarget) {
    let actual = 0;
    if (exp.goalMetric === "conversion_rate") actual = parseFloat(overallCR) / 100;
    else if (exp.goalMetric === "cpa") actual = overallCPA;
    else if (exp.goalMetric === "roas") actual = parseFloat(overallROAS);
    else if (exp.goalMetric === "revenue") actual = totalRevenue;

    if (exp.goalMetric === "cpa") {
      goalProgress = exp.goalTarget > 0 ? Math.min(100, (exp.goalTarget / Math.max(actual, 1)) * 100) : 0;
    } else {
      goalProgress = exp.goalTarget > 0 ? Math.min(100, (actual / exp.goalTarget) * 100) : 0;
    }
  }

  const sortedResults = [...exp.results].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  return (
    <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="space-y-6" data-testid="experiment-detail">
      <div className="flex items-center gap-3">
        <button
          onClick={onBack}
          className="p-1.5 hover:bg-stone-100 rounded transition-colors"
          data-testid="button-back-experiments"
        >
          <ArrowLeft size={16} className="text-stone-500" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-stone-900 truncate" data-testid="text-exp-detail-name">{exp.name}</h3>
            {statusBadge(exp.status)}
          </div>
          {exp.description && <p className="text-xs text-stone-500 mt-0.5 truncate">{exp.description}</p>}
        </div>
      </div>

      <div className="flex items-center gap-4 text-[11px] text-stone-500 flex-wrap">
        {exp.startDate && (
          <span className="flex items-center gap-1">
            Startet {new Date(exp.startDate).toLocaleDateString("nb-NO")}
          </span>
        )}
        {exp.endDate && (
          <span className="flex items-center gap-1">
            Avsluttet {new Date(exp.endDate).toLocaleDateString("nb-NO")}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-px bg-stone-200 border border-stone-200" data-testid="panel-experiment-kpis">
        {[
          { label: "Besøk", value: fmt(totalVisits) },
          { label: "Konv.", value: fmt(totalConversions) },
          { label: "CR", value: `${overallCR}%` },
          { label: "Kostnad", value: `${fmtCurrency(totalSpend)} kr` },
          { label: "Omsetning", value: `${fmtCurrency(totalRevenue)} kr` },
          { label: "CPA", value: `${fmtCurrency(overallCPA)} kr` },
          { label: "ROAS", value: `${overallROAS}x` },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white p-3">
            <p className="text-lg font-bold text-stone-900 tabular-nums">{kpi.value}</p>
            <p className="text-[10px] text-stone-500 mt-0.5">{kpi.label}</p>
          </div>
        ))}
      </div>

      {goalProgress !== null && exp.goalMetric && exp.goalTarget && (
        <div className="bg-stone-50 border border-stone-200 p-4 rounded" data-testid="panel-goal-progress">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-stone-700">Mål: {exp.goalDescription || goalMetricLabel(exp.goalMetric)}</span>
            <span className="text-xs text-stone-500">{goalMetricLabel(exp.goalMetric)} {exp.goalTarget}</span>
          </div>
          <div className="w-full bg-stone-200 rounded-full h-2">
            <div
              className={`h-2 rounded-full transition-all ${goalProgress >= 100 ? "bg-emerald-500" : goalProgress >= 50 ? "bg-amber-500" : "bg-red-400"}`}
              style={{ width: `${Math.min(goalProgress, 100)}%` }}
              data-testid="progress-goal"
            />
          </div>
          <p className="text-[10px] text-stone-500 mt-1">{goalProgress.toFixed(0)}% av mål</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2 text-[11px]">
        {exp.platforms?.map((p) => (
          <span key={p} className="px-2 py-0.5 bg-stone-100 text-stone-600 rounded">{p}</span>
        ))}
        {exp.landingPages?.map((lp) => (
          <span key={lp} className="px-2 py-0.5 bg-blue-50 text-blue-600 rounded">{lp}</span>
        ))}
        {exp.adTypes?.map((at) => (
          <span key={at} className="px-2 py-0.5 bg-amber-50 text-amber-700 rounded">{at}</span>
        ))}
        {exp.weeklyBudget && <span className="px-2 py-0.5 bg-stone-100 text-stone-600 rounded">{fmtCurrency(exp.weeklyBudget)} kr/uke</span>}
        {exp.plannedDurationWeeks && <span className="px-2 py-0.5 bg-stone-100 text-stone-600 rounded">{exp.plannedDurationWeeks} uker</span>}
      </div>

      {sortedResults.length > 0 && (
        <div data-testid="panel-daily-results">
          <h4 className="text-xs font-semibold text-stone-700 mb-2">Daglig ytelse</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]" data-testid="table-daily-results">
              <thead>
                <tr className="border-b border-stone-200 text-stone-500">
                  <th className="text-left py-2 px-2 font-medium">Dato</th>
                  <th className="text-left py-2 px-2 font-medium">Landingsside</th>
                  <th className="text-left py-2 px-2 font-medium">Plattform</th>
                  <th className="text-left py-2 px-2 font-medium">Annonsetype</th>
                  <th className="text-right py-2 px-2 font-medium">Besøk</th>
                  <th className="text-right py-2 px-2 font-medium">Konv.</th>
                  <th className="text-right py-2 px-2 font-medium">CR</th>
                  <th className="text-right py-2 px-2 font-medium">Kostnad</th>
                  <th className="text-right py-2 px-2 font-medium">Omsetning</th>
                </tr>
              </thead>
              <tbody>
                {sortedResults.map((r, i) => (
                  <tr key={r.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-result-${i}`}>
                    <td className="py-2 px-2 text-stone-600">{new Date(r.date).toLocaleDateString("nb-NO")}</td>
                    <td className="py-2 px-2 text-stone-600 max-w-[120px] truncate">{r.landingPage || "—"}</td>
                    <td className="py-2 px-2 text-stone-600">{r.platform || "—"}</td>
                    <td className="py-2 px-2 text-stone-600">{r.adType || "—"}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-stone-600">{fmt(r.visits || 0)}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-stone-700 font-medium">{fmt(r.conversions || 0)}</td>
                    <td className="py-2 px-2 text-right">
                      {r.conversionRate != null ? (
                        <span className={`inline-block px-1 py-0.5 rounded text-[10px] font-semibold tabular-nums ${crColor(r.conversionRate)}`}>
                          {r.conversionRate.toFixed(2)}%
                        </span>
                      ) : "—"}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-stone-600">{r.spend ? formatCurrency(r.spend) : "—"}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-stone-700 font-medium">{r.revenue ? formatCurrency(r.revenue) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {utmData && utmData.links.length > 0 && (
        <div data-testid="panel-utm-links">
          <h4 className="text-xs font-semibold text-stone-700 mb-2 flex items-center gap-1">
            <Link2 size={12} />
            UTM-lenker
            <span className="text-[10px] text-stone-400 font-normal ml-1">utm_campaign: {utmData.utmCampaign}</span>
          </h4>
          <div className="space-y-1">
            {utmData.links.map((link, i) => (
              <div key={i} className="flex items-center gap-2 px-3 py-2 bg-stone-50 border border-stone-100 rounded text-[11px] group" data-testid={`row-utm-${i}`}>
                <span className="text-stone-500 min-w-[60px]">{link.platform}</span>
                <span className="text-stone-500 min-w-[80px]">{link.adType}</span>
                <span className="text-stone-400 min-w-[80px] truncate">{link.landingPage}</span>
                <span className="flex-1 text-stone-600 font-mono text-[10px] truncate">{link.url}</span>
                <button
                  onClick={() => handleCopy(link.url)}
                  className="opacity-0 group-hover:opacity-100 p-1 hover:bg-stone-200 rounded transition-all"
                  data-testid={`button-copy-utm-${i}`}
                >
                  {copiedUrl === link.url ? <CheckCircle2 size={12} className="text-emerald-500" /> : <Copy size={12} className="text-stone-400" />}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {exp.insights.length > 0 && (
        <div data-testid="panel-insights">
          <h4 className="text-xs font-semibold text-stone-700 mb-2 flex items-center gap-1">
            <Lightbulb size={12} />
            Innsikter ({exp.insights.length})
          </h4>
          <div className="space-y-2">
            {exp.insights.map((insight) => (
              <div key={insight.id} className="p-3 bg-stone-50 border border-stone-100 rounded" data-testid={`card-insight-${insight.id}`}>
                <div className="flex items-center gap-2 mb-1">
                  {insightTypeBadge(insight.insightType)}
                  <span className="text-xs font-medium text-stone-800">{insight.title}</span>
                  {insight.confidence != null && (
                    <span className="text-[10px] text-stone-400 ml-auto">{(insight.confidence * 100).toFixed(0)}% konfidens</span>
                  )}
                </div>
                {insight.description && <p className="text-[11px] text-stone-600 mt-1">{insight.description}</p>}
                {insight.actionRecommendation && (
                  <p className="text-[11px] text-blue-600 mt-1 flex items-center gap-1">
                    <Zap size={10} />
                    {insight.actionRecommendation}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}

export function ExperimentsSection() {
  const [selectedExperiment, setSelectedExperiment] = useState<string | null>(null);

  const { data: experiments, isLoading, error } = useQuery<ExperimentData[]>({
    queryKey: ["experiments-list"],
    queryFn: () => apiRequest<ExperimentData[]>("/api/admin/experiments"),
    refetchInterval: 60000,
  });

  if (selectedExperiment) {
    return <ExperimentDetail experimentId={selectedExperiment} onBack={() => setSelectedExperiment(null)} />;
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  if (error) {
    return <p className="text-sm text-red-500 text-center py-8">Kunne ikke laste eksperimenter</p>;
  }

  if (!experiments || experiments.length === 0) {
    return (
      <div className="text-center py-16" data-testid="empty-experiments">
        <FlaskConical size={24} className="text-stone-400 mx-auto mb-3" />
        <p className="text-sm text-stone-600 font-medium">Ingen eksperimenter opprettet ennå</p>
        <p className="text-xs text-stone-500 mt-1">Eksperimenter kan opprettes manuelt eller foreslås av AI-strategen. Aktivering skjer via Matrix.</p>
      </div>
    );
  }

  const statusOrder: Record<string, number> = { active: 0, planned: 1, completed: 2, archived: 3 };
  const sorted = [...experiments].sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const countByStatus = experiments.reduce((acc, e) => {
    acc[e.status] = (acc[e.status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div className="space-y-4" data-testid="mc-experiments">
      <div className="flex items-center gap-3 text-[11px] text-stone-500">
        {countByStatus.active && <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />{countByStatus.active} aktive</span>}
        {countByStatus.planned && <span>{countByStatus.planned} planlagt</span>}
        {countByStatus.completed && <span>{countByStatus.completed} fullført</span>}
        {countByStatus.archived && <span>{countByStatus.archived} arkivert</span>}
      </div>

      <div className="space-y-2">
        {sorted.map((exp) => (
          <motion.div
            key={exp.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center gap-3 px-4 py-3 bg-white border border-stone-200 rounded hover:border-stone-300 hover:shadow-sm transition-all cursor-pointer group"
            onClick={() => setSelectedExperiment(exp.id)}
            data-testid={`card-experiment-${exp.id}`}
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-0.5">
                <span className="text-sm font-medium text-stone-900 truncate" data-testid={`text-exp-name-${exp.id}`}>{exp.name}</span>
                {statusBadge(exp.status)}
                {exp.createdBy === "ai" && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-50 text-purple-600">
                    <Bot size={10} />
                    AI
                  </span>
                )}
                {exp.approvedBy && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-600">
                    <CheckCircle2 size={10} />
                    {exp.approvedBy === "matrix" ? "Matrix" : exp.approvedBy}
                  </span>
                )}
                {!exp.approvedBy && exp.status === "planned" && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-600">
                    <Clock size={10} />
                    Venter på Matrix
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-[10px] text-stone-500">
                {exp.description && <span className="truncate max-w-[300px]">{exp.description}</span>}
                {exp.platforms && exp.platforms.length > 0 && <span>{exp.platforms.join(", ")}</span>}
                {exp.goalMetric && <span>Mål: {goalMetricLabel(exp.goalMetric)}</span>}
                <span>{new Date(exp.createdAt).toLocaleDateString("nb-NO")}</span>
              </div>
            </div>
            <Eye size={14} className="text-stone-300 group-hover:text-stone-500 transition-colors flex-shrink-0" />
          </motion.div>
        ))}
      </div>
    </div>
  );
}
