import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ContentPlanTab } from "@/components/admin/ContentPlanTab";
import { ContentSettingsTab } from "@/components/admin/ContentSettingsTab";
import { AiMemoryTab } from "@/components/admin/AiMemoryTab";
import { PipelineKanbanBoard, PipelineQueueView, PipelineCalendarView } from "@/components/admin/PipelineKanbanBoard";
import { PipelineResultsTab } from "@/components/admin/PipelineResultsTab";
import { AutomationWizard, type AutomationWizardInitial, type WizardMode } from "@/components/admin/AutomationWizard";
import {
  Zap,
  Search,
  Settings,
  BarChart3,
  CheckCircle2,
  Clock,
  Loader2,
  AlertTriangle,
  FileText,
  ArrowRight,
  Columns3,
  Calendar,
  Beaker,
  Brain,
  List,
  Sparkles,
  FlaskConical,
  XCircle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Filter,
  X,
} from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type AutopilotSection = "oversikt" | "sokeord" | "innstillinger" | "resultater";

const sectionMap: Record<string, AutopilotSection> = {
  oversikt: "oversikt",
  pipeline: "oversikt",
  ko: "oversikt",
  queue: "oversikt",
  sokeord: "sokeord",
  plans: "sokeord",
  planer: "sokeord",
  innstillinger: "innstillinger",
  strategy: "innstillinger",
  "ai-minne": "innstillinger",
  "ai-memory": "innstillinger",
  resultater: "resultater",
  results: "resultater",
};


interface AutopilotSeksjonProps {
  initialSection?: string;
  onEditArticle?: (article: Record<string, unknown>) => void;
  onNewArticle?: () => void;
  onReviewArticle?: (articleId: string) => void;
}

interface PipelineStats {
  planned: number;
  approved: number;
  generating: number;
  generated: number;
  published: number;
  failed: number;
  total: number;
}

interface UnifiedItem {
  id: string;
  source: "proposal" | "planItem";
  title: string;
  keyword: string;
  column: string;
  status: string;
}

interface UnifiedStatus {
  columns: { planned: number; ready: number; inProgress: number; review: number; published: number };
  items: UnifiedItem[];
  weekSummary: { planned: number; inProgress: number; review: number; published: number; totalVolume: number };
}

interface ContentExperiment {
  id: string;
  name: string;
  type: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface ActiveExperiment {
  id: string;
  name: string;
  type: string;
  startDate: string;
  endDate: string;
  status: string;
}

function ActiveExperimentBanner({ experiment }: { experiment: ActiveExperiment }) {
  const { t } = useTranslation();
  const startDate = new Date(experiment.startDate);
  const endDate = new Date(experiment.endDate);
  const now = new Date();
  const totalDays = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
  const elapsedDays = Math.min(totalDays, Math.ceil((now.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)));

  return (
    <div className="mb-4 bg-amber-50 border border-amber-200 px-4 py-2.5 flex items-center gap-3" data-testid="banner-active-experiment">
      <FlaskConical size={16} className="text-amber-600 flex-shrink-0" />
      <div className="flex-1 min-w-0">
        <span className="text-sm font-medium text-amber-800">
          {t("autopilotPipeline.experimentActive")} {experiment.name}
        </span>
        <span className="text-xs text-amber-600 ml-2">
          {t("autopilotPipeline.experimentDays", { elapsed: elapsedDays, total: totalDays })}
        </span>
      </div>
      <div className="w-20 bg-amber-100 h-1.5 flex-shrink-0">
        <div
          className="bg-amber-500 h-1.5 transition-all"
          style={{ width: `${Math.min(100, Math.round((elapsedDays / totalDays) * 100))}%` }}
        />
      </div>
    </div>
  );
}


function PipelineOverviewHeader({ stats }: { stats: PipelineStats }) {
  const { t } = useTranslation();
  const steps = [
    { label: t("autopilotPipeline.planned"), count: stats.planned, icon: Clock, color: "text-stone-500", bg: "bg-stone-100", border: "border-stone-200" },
    { label: t("autopilotPipeline.approved"), count: stats.approved, icon: CheckCircle2, color: "text-stone-500", bg: "bg-stone-50", border: "border-stone-200" },
    { label: t("autopilotPipeline.generating"), count: stats.generating, icon: Loader2, color: "text-stone-600", bg: "bg-stone-50", border: "border-stone-200" },
    { label: t("autopilotPipeline.generated"), count: stats.generated, icon: FileText, color: "text-[#D4AF37]", bg: "bg-stone-50", border: "border-stone-200" },
    { label: t("autopilotPipeline.published"), count: stats.published, icon: CheckCircle2, color: "text-stone-700", bg: "bg-stone-50", border: "border-stone-200" },
  ];

  return (
    <div className="mb-6" data-testid="pipeline-overview-header">
      <div className="flex items-center gap-3 mb-4">
        <h2 className="text-lg font-semibold text-stone-900">{t("autopilotPipeline.pipelineTitle")}</h2>
        {stats.failed > 0 && (
          <span className="flex items-center gap-1 text-xs text-stone-500 bg-stone-50 border border-stone-200 px-2 py-0.5">
            <AlertTriangle size={12} /> {t("autopilotPipeline.failedCount", { count: stats.failed })}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1" data-testid="pipeline-steps">
        {steps.map((step, i) => (
          <div key={step.label} className="flex items-center">
            <div className={`flex items-center gap-2 px-3 py-2 ${step.bg} border ${step.border} ${step.count > 0 ? 'opacity-100' : 'opacity-50'}`}>
              <step.icon size={14} className={`${step.color} ${step.label === 'Genereres' && step.count > 0 ? 'animate-spin' : ''}`} />
              <div>
                <div className={`text-xs font-medium ${step.color}`}>{step.label}</div>
                <div className="text-sm font-bold text-stone-900">{step.count}</div>
              </div>
            </div>
            {i < steps.length - 1 && (
              <ArrowRight size={14} className="text-stone-300 mx-0.5 flex-shrink-0" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function WeekSummary({ summary, onStartAutomation }: {
  summary: UnifiedStatus["weekSummary"];
  onStartAutomation: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div id="siste-kjoring" className="bg-stone-50 border border-stone-200 px-4 py-3 mb-4 flex items-center justify-between flex-wrap gap-3 scroll-mt-24" data-testid="week-summary">
      <div className="flex items-center gap-4 text-sm">
        <span className="font-medium text-stone-700">{t("autopilotPipeline.thisWeek")}</span>
        <span className="text-stone-600">{summary.planned} {t("autopilotPipeline.weekPlanned")}</span>
        <span className="text-stone-400">·</span>
        <span className="text-stone-600">{summary.inProgress} {t("autopilotPipeline.weekGenerating")}</span>
        <span className="text-stone-400">·</span>
        <span className="text-stone-600">{summary.review} {t("autopilotPipeline.weekReview")}</span>
        <span className="text-stone-400">·</span>
        <span className="text-stone-600">{summary.published} {t("autopilotPipeline.weekPublished")}</span>
        {summary.totalVolume > 0 && (
          <>
            <span className="text-stone-400">·</span>
            <span className="text-stone-500 text-xs">{t("autopilotPipeline.estimatedVolume", { volume: summary.totalVolume.toLocaleString("nb-NO") })}</span>
          </>
        )}
      </div>
      <Button
        size="sm"
        className="h-7 text-xs bg-stone-900 hover:bg-stone-800 text-white rounded-none"
        onClick={onStartAutomation}
        data-testid="button-start-automation"
      >
        <Sparkles size={12} className="mr-1.5" />
        {t("autopilotPipeline.startAutomation")}
      </Button>
    </div>
  );
}

function ExperimentBanner({ experiments }: { experiments: ContentExperiment[] }) {
  const { t } = useTranslation();
  const active = experiments.filter(e => e.status === "active");
  if (active.length === 0) return null;

  return (
    <div className="space-y-2 mb-4" data-testid="experiment-banner">
      {active.map(exp => {
        const now = new Date();
        const start = new Date(exp.startDate);
        const end = new Date(exp.endDate);
        const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        const elapsedDays = Math.min(totalDays, Math.ceil((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));

        return (
          <div key={exp.id} className="bg-blue-50 border border-blue-200 px-4 py-2.5 flex items-center gap-3" data-testid={`experiment-banner-${exp.id}`}>
            <Beaker size={14} className="text-blue-600 shrink-0" />
            <span className="text-sm text-blue-800">
              <span className="font-medium">{t("autopilotPipeline.experimentActive")}</span> {exp.name} {t("autopilotPipeline.experimentDays", { elapsed: elapsedDays, total: totalDays })}
            </span>
          </div>
        );
      })}
    </div>
  );
}

interface LatestScheduleRun {
  id: string;
  scheduleId: string | null;
  status: string;
  articleId: string | null;
  keyword: string | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt?: string | null;
  mode?: string | null;
  costEstimatedNok?: number | null;
  costActualNok?: number | null;
  qualityAvg?: number | null;
  imageQualityAvg?: number | null;
  manualEditsCount?: number | null;
  suggestionsGenerated?: Array<unknown> | null;
  suggestionsAccepted?: Array<unknown> | null;
}

interface ScheduleRunListItem extends LatestScheduleRun {
  articleTitle?: string | null;
  articleSlug?: string | null;
  articleStatus?: string | null;
}


function formatNok(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${Math.round(value).toLocaleString("nb-NO")} kr`;
}

function RecentRunsPanel({ onReviewArticle }: { onReviewArticle?: (articleId: string) => void }) {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const [historyOpen, setHistoryOpen] = useState(false);
  const { data: runs = [], isLoading } = useQuery<ScheduleRunListItem[]>({
    queryKey: ["schedule-runs", "recent", 10],
    queryFn: () => apiRequest<ScheduleRunListItem[]>("/api/admin/schedule-runs?limit=10"),
    refetchInterval: 30000,
  });

  if (isLoading) {
    return (
      <div className="border border-stone-200 bg-white px-4 py-3 mb-4" data-testid="recent-runs-panel-loading">
        <div className="flex items-center gap-2 text-sm text-stone-500">
          <Loader2 size={14} className="animate-spin" />
          {t("autopilotPipeline.loadingRuns")}
        </div>
      </div>
    );
  }

  if (runs.length === 0) {
    return (
      <>
        <div className="border border-stone-200 bg-white px-4 py-3 mb-4" data-testid="recent-runs-panel-empty">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2">
              <Clock size={14} className="text-stone-500" />
              <span className="text-sm font-medium text-stone-800">{t("autopilotPipeline.recentRuns")}</span>
            </div>
            <button
              onClick={() => setHistoryOpen(true)}
              className="text-[11px] text-stone-600 hover:text-stone-900 underline-offset-2 hover:underline"
              data-testid="button-open-runs-history-empty"
            >
              {t("autopilotPipeline.showHistory")}
            </button>
          </div>
          <p className="text-xs text-stone-500">{t("autopilotPipeline.noRunsYet")}</p>
        </div>
        <ScheduleRunsHistoryDialog
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          onReviewArticle={onReviewArticle}
        />
      </>
    );
  }

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

  const goToArticle = (articleId: string) => {
    if (onReviewArticle) onReviewArticle(articleId);
    else setLocation(`/admin/artikkel/${articleId}`);
  };

  return (
    <div className="border border-stone-200 bg-white mb-4" data-testid="recent-runs-panel">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-stone-200">
        <div className="flex items-center gap-2">
          <Clock size={14} className="text-stone-500" />
          <span className="text-sm font-medium text-stone-800">{t("autopilotPipeline.recentRuns")}</span>
          <span className="text-[10px] text-stone-500 bg-stone-100 px-1.5 py-0.5">{runs.length}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[11px] text-stone-400">{t("autopilotPipeline.refreshEvery30")}</span>
          <button
            onClick={() => setHistoryOpen(true)}
            className="inline-flex items-center gap-1 text-[11px] text-stone-700 hover:text-stone-900 underline-offset-2 hover:underline"
            data-testid="button-open-runs-history"
          >
            {t("autopilotPipeline.showHistory")} <ArrowRight size={11} />
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs" data-testid="recent-runs-table">
          <thead className="bg-stone-50 text-stone-500 uppercase tracking-wide text-[10px]">
            <tr>
              <th className="text-left font-medium px-3 py-2">{t("autopilotPipeline.colStatus")}</th>
              <th className="text-left font-medium px-3 py-2">{t("autopilotPipeline.colMode")}</th>
              <th className="text-left font-medium px-3 py-2">{t("autopilotPipeline.colStarted")}</th>
              <th className="text-left font-medium px-3 py-2">{t("autopilotPipeline.colKeyword")}</th>
              <th className="text-right font-medium px-3 py-2">{t("autopilotPipeline.colEstimated")}</th>
              <th className="text-right font-medium px-3 py-2">{t("autopilotPipeline.colActual")}</th>
              <th className="text-right font-medium px-3 py-2">{t("autopilotPipeline.colSuggestions")}</th>
              <th className="text-right font-medium px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {runs.map((run) => {
              const estimated = run.costEstimatedNok ?? null;
              const actual = run.costActualNok ?? null;
              const hasBoth = estimated != null && actual != null && estimated > 0;
              const diffPct = hasBoth ? ((actual! - estimated!) / estimated!) * 100 : null;
              const overrun = diffPct != null && diffPct > 15;
              const underrun = diffPct != null && diffPct < -15;
              const suggGen = run.suggestionsGenerated?.length ?? 0;
              const suggAcc = run.suggestionsAccepted?.length ?? 0;

              const statusIcon =
                run.status === "completed" ? (
                  <CheckCircle2 size={12} className="text-[#D4AF37]" />
                ) : run.status === "failed" ? (
                  <XCircle size={12} className="text-stone-500" />
                ) : run.status === "running" ? (
                  <RefreshCw size={12} className="text-stone-400 animate-spin" />
                ) : (
                  <Clock size={12} className="text-stone-400" />
                );

              return (
                <tr key={run.id} className="hover:bg-stone-50" data-testid={`recent-run-row-${run.id}`}>
                  <td className="px-3 py-2 align-top">
                    <span className="inline-flex items-center gap-1 text-stone-700" data-testid={`recent-run-status-${run.id}`}>
                      {statusIcon}
                      {t(`autopilotPipeline.status${run.status.charAt(0).toUpperCase() + run.status.slice(1)}` as const, run.status)}
                    </span>
                  </td>
                  <td className="px-3 py-2 align-top text-stone-700" data-testid={`recent-run-mode-${run.id}`}>
                    {run.mode ? t(`autopilotPipeline.runMode${run.mode.charAt(0).toUpperCase() + run.mode.slice(1)}` as const, run.mode) : "—"}
                  </td>
                  <td className="px-3 py-2 align-top text-stone-500 whitespace-nowrap" data-testid={`recent-run-started-${run.id}`}>
                    {formatTime(run.startedAt)}
                  </td>
                  <td className="px-3 py-2 align-top text-stone-700 max-w-[280px]">
                    <div className="truncate" title={run.articleTitle || run.keyword || ""}>
                      {run.articleTitle || run.keyword || <span className="text-stone-400">—</span>}
                    </div>
                    {run.status === "failed" && run.errorMessage && (
                      <div className="text-[11px] text-stone-500 mt-0.5 flex items-start gap-1">
                        <AlertTriangle size={10} className="mt-0.5 flex-shrink-0" />
                        <span className="line-clamp-2">{run.errorMessage}</span>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top text-right text-stone-700 whitespace-nowrap" data-testid={`recent-run-estimated-${run.id}`}>
                    {formatNok(estimated)}
                  </td>
                  <td
                    className={`px-3 py-2 align-top text-right whitespace-nowrap font-medium ${
                      overrun ? "text-red-600" : underrun ? "text-emerald-600" : "text-stone-700"
                    }`}
                    data-testid={`recent-run-actual-${run.id}`}
                  >
                    {formatNok(actual)}
                    {diffPct != null && (overrun || underrun) && (
                      <div
                        className={`text-[10px] font-normal ${overrun ? "text-red-500" : "text-emerald-500"}`}
                        data-testid={`recent-run-diff-${run.id}`}
                      >
                        {diffPct > 0 ? "+" : ""}
                        {diffPct.toFixed(0)}%
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top text-right text-stone-700 whitespace-nowrap" data-testid={`recent-run-suggestions-${run.id}`}>
                    {suggGen > 0 ? (
                      <span>
                        <strong className="text-stone-800">{suggAcc}</strong>
                        <span className="text-stone-400">/{suggGen}</span>
                      </span>
                    ) : (
                      <span className="text-stone-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top text-right whitespace-nowrap">
                    {run.articleId ? (
                      <button
                        onClick={() => goToArticle(run.articleId!)}
                        className="inline-flex items-center gap-1 text-stone-700 hover:text-stone-900 underline-offset-2 hover:underline"
                        data-testid={`button-open-article-${run.id}`}
                      >
                        {t("common.open", "Åpne")} <ArrowRight size={11} />
                      </button>
                    ) : (
                      <span className="text-stone-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ScheduleRunsHistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        onReviewArticle={onReviewArticle}
      />
    </div>
  );
}

interface ScheduleRunsResponse {
  items: ScheduleRunListItem[];
  total: number;
  limit: number;
  offset: number;
}

const HISTORY_PAGE_SIZE = 25;


function ScheduleRunsHistoryDialog({
  open,
  onOpenChange,
  onReviewArticle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReviewArticle?: (articleId: string) => void;
}) {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const [modeFilter, setModeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [searchInput, setSearchInput] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [page, setPage] = useState(0);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Reset page when filters change
  useEffect(() => {
    setPage(0);
  }, [modeFilter, statusFilter, dateFrom, dateTo]);

  // Reset state when reopened
  useEffect(() => {
    if (!open) return;
    // keep existing filters, but ensure pagination state is sane
    setPage(0);
  }, [open]);

  const queryParams = new URLSearchParams();
  queryParams.set("limit", String(HISTORY_PAGE_SIZE));
  queryParams.set("offset", String(page * HISTORY_PAGE_SIZE));
  queryParams.set("withTotal", "1");
  if (modeFilter !== "all") queryParams.set("mode", modeFilter);
  if (statusFilter !== "all") queryParams.set("status", statusFilter);
  if (search) queryParams.set("q", search);
  if (dateFrom) {
    const d = new Date(`${dateFrom}T00:00:00`);
    if (!Number.isNaN(d.getTime())) queryParams.set("dateFrom", d.toISOString());
  }
  if (dateTo) {
    const d = new Date(`${dateTo}T23:59:59.999`);
    if (!Number.isNaN(d.getTime())) queryParams.set("dateTo", d.toISOString());
  }

  const queryString = queryParams.toString();

  const { data, isLoading, isFetching } = useQuery<ScheduleRunsResponse>({
    queryKey: ["schedule-runs", "history", queryString],
    queryFn: () =>
      apiRequest<ScheduleRunsResponse>(`/api/admin/schedule-runs?${queryString}`),
    enabled: open,
    refetchInterval: open ? 30000 : false,
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));
  const hasFilters =
    modeFilter !== "all" ||
    statusFilter !== "all" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    search !== "";

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleString("nb-NO", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const goToArticle = (articleId: string) => {
    onOpenChange(false);
    if (onReviewArticle) onReviewArticle(articleId);
    else setLocation(`/admin/artikkel/${articleId}`);
  };

  const clearFilters = () => {
    setModeFilter("all");
    setStatusFilter("all");
    setDateFrom("");
    setDateTo("");
    setSearchInput("");
    setSearch("");
    setPage(0);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-6xl w-[95vw] max-h-[92vh] p-0 border-0 rounded-none overflow-hidden bg-white flex flex-col"
        data-testid="dialog-schedule-runs-history"
        aria-describedby={undefined}
      >
        <VisuallyHidden>
          <DialogTitle>{t("autopilotPipeline.historyDialogTitle")}</DialogTitle>
        </VisuallyHidden>

        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-stone-900 flex items-center justify-center">
              <Clock size={16} className="text-white" />
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-stone-500">
                Autopilot
              </div>
              <div className="text-sm font-medium text-stone-900">
                {t("autopilotPipeline.fullRunHistory")}
              </div>
            </div>
          </div>
          <div className="text-xs text-stone-500" data-testid="text-history-total">
            {t("autopilotPipeline.totalRuns", "{{count}} kjøringer totalt", { count: total.toLocaleString("nb-NO") })}
          </div>
        </div>

        {/* Filters */}
        <div className="px-6 py-3 border-b border-stone-200 bg-white">
          <div className="flex items-end gap-3 flex-wrap">
            <div className="flex flex-col gap-1 min-w-[180px] flex-1">
              <label className="text-[10px] uppercase tracking-wide text-stone-500">
                {t("autopilotPipeline.historySearchLabel", "Søk i søkeord eller artikkeltittel")}
              </label>
              <div className="relative">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400"
                />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={t("autopilotPipeline.historySearchPlaceholder", "Søk…")}
                  className="h-8 pl-7 text-xs"
                  data-testid="input-history-search"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1 min-w-[160px]">
              <label className="text-[10px] uppercase tracking-wide text-stone-500">
                {t("autopilotPipeline.colMode")}
              </label>
              <Select value={modeFilter} onValueChange={setModeFilter}>
                <SelectTrigger
                  className="h-8 text-xs"
                  data-testid="select-history-mode"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    { value: "all", label: t("autopilotPipeline.modeAll", "Alle modi") },
                    { value: "weekly", label: t("autopilotPipeline.runModeWeekly") },
                    { value: "single", label: t("autopilotPipeline.runModeSingle") },
                    { value: "campaign", label: t("autopilotPipeline.runModeCampaign") },
                    { value: "manual", label: t("autopilotPipeline.runModeManual") },
                    { value: "scheduled", label: t("autopilotPipeline.runModeScheduled") },
                  ].map((opt) => (
                    <SelectItem
                      key={opt.value}
                      value={opt.value}
                      className="text-xs"
                      data-testid={`option-history-mode-${opt.value}`}
                    >
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1 min-w-[150px]">
              <label className="text-[10px] uppercase tracking-wide text-stone-500">
                {t("autopilotPipeline.colStatus")}
              </label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger
                  className="h-8 text-xs"
                  data-testid="select-history-status"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    { value: "all", label: t("autopilotPipeline.statusAll", "Alle statuser") },
                    { value: "queued", label: t("autopilotPipeline.statusQueued") },
                    { value: "running", label: t("autopilotPipeline.statusRunning") },
                    { value: "completed", label: t("autopilotPipeline.statusCompleted") },
                    { value: "failed", label: t("autopilotPipeline.statusFailed") },
                    { value: "cancelled", label: t("autopilotPipeline.statusCancelled") },
                  ].map((opt) => (
                    <SelectItem
                      key={opt.value}
                      value={opt.value}
                      className="text-xs"
                      data-testid={`option-history-status-${opt.value}`}
                    >
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] uppercase tracking-wide text-stone-500">
                {t("autopilotPipeline.dateFrom", "Fra dato")}
              </label>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="h-8 text-xs"
                data-testid="input-history-date-from"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] uppercase tracking-wide text-stone-500">
                {t("autopilotPipeline.dateTo", "Til dato")}
              </label>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-8 text-xs"
                data-testid="input-history-date-to"
              />
            </div>
            {hasFilters && (
              <button
                onClick={clearFilters}
                className="h-8 inline-flex items-center gap-1 px-2 text-xs text-stone-600 border border-stone-200 hover:bg-stone-50"
                data-testid="button-clear-history-filters"
              >
                <X size={12} />
                {t("autopilotPipeline.resetFilters", "Nullstill")}
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto">
          {isLoading ? (
            <div
              className="flex items-center justify-center gap-2 text-sm text-stone-500 py-10"
              data-testid="schedule-runs-history-loading"
            >
              <Loader2 size={14} className="animate-spin" />
              {t("autopilotPipeline.loadingRuns")}
            </div>
          ) : items.length === 0 ? (
            <div
              className="flex flex-col items-center justify-center gap-2 text-sm text-stone-500 py-10"
              data-testid="schedule-runs-history-empty"
            >
              <Filter size={20} className="text-stone-300" />
              <p>{t("autopilotPipeline.noRunsMatchFilter", "Ingen kjøringer matcher filtrene.")}</p>
              {hasFilters && (
                <button
                  onClick={clearFilters}
                  className="text-xs text-stone-700 underline-offset-2 hover:underline"
                  data-testid="button-clear-filters-empty"
                >
                  {t("autopilotPipeline.resetFiltersLink", "Nullstill filtre")}
                </button>
              )}
            </div>
          ) : (
            <table
              className="w-full text-xs"
              data-testid="schedule-runs-history-table"
            >
              <thead className="bg-stone-50 text-stone-500 uppercase tracking-wide text-[10px] sticky top-0 z-10">
                <tr>
                  <th className="text-left font-medium px-3 py-2">{t("autopilotPipeline.colStatus")}</th>
                  <th className="text-left font-medium px-3 py-2">{t("autopilotPipeline.colMode")}</th>
                  <th className="text-left font-medium px-3 py-2">{t("autopilotPipeline.colStarted")}</th>
                  <th className="text-left font-medium px-3 py-2">
                    {t("autopilotPipeline.colKeyword")}
                  </th>
                  <th className="text-right font-medium px-3 py-2">{t("autopilotPipeline.colEstimated")}</th>
                  <th className="text-right font-medium px-3 py-2">{t("autopilotPipeline.colActual")}</th>
                  <th className="text-right font-medium px-3 py-2">{t("autopilotPipeline.colQuality", "Kvalitet")}</th>
                  <th className="text-right font-medium px-3 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {items.map((run) => {
                  const estimated = run.costEstimatedNok ?? null;
                  const actual = run.costActualNok ?? null;
                  const hasBoth =
                    estimated != null && actual != null && estimated > 0;
                  const diffPct = hasBoth
                    ? ((actual! - estimated!) / estimated!) * 100
                    : null;
                  const overrun = diffPct != null && diffPct > 15;
                  const underrun = diffPct != null && diffPct < -15;
                  const statusIcon =
                    run.status === "completed" ? (
                      <CheckCircle2 size={12} className="text-[#D4AF37]" />
                    ) : run.status === "failed" ? (
                      <XCircle size={12} className="text-stone-500" />
                    ) : run.status === "running" ? (
                      <RefreshCw
                        size={12}
                        className="text-stone-400 animate-spin"
                      />
                    ) : (
                      <Clock size={12} className="text-stone-400" />
                    );
                  return (
                    <tr
                      key={run.id}
                      className="hover:bg-stone-50"
                      data-testid={`history-run-row-${run.id}`}
                    >
                      <td className="px-3 py-2 align-top">
                        <span
                          className="inline-flex items-center gap-1 text-stone-700"
                          data-testid={`history-run-status-${run.id}`}
                        >
                          {statusIcon}
                          {t(`autopilotPipeline.status${run.status.charAt(0).toUpperCase() + run.status.slice(1)}` as const, run.status)}
                        </span>
                      </td>
                      <td
                        className="px-3 py-2 align-top text-stone-700"
                        data-testid={`history-run-mode-${run.id}`}
                      >
                        {run.mode
                          ? t(`autopilotPipeline.runMode${run.mode.charAt(0).toUpperCase() + run.mode.slice(1)}` as const, run.mode)
                          : "—"}
                      </td>
                      <td
                        className="px-3 py-2 align-top text-stone-500 whitespace-nowrap"
                        data-testid={`history-run-started-${run.id}`}
                      >
                        {formatTime(run.startedAt)}
                      </td>
                      <td className="px-3 py-2 align-top text-stone-700 max-w-[320px]">
                        <div
                          className="truncate"
                          title={run.articleTitle || run.keyword || ""}
                        >
                          {run.articleTitle ||
                            run.keyword || (
                              <span className="text-stone-400">—</span>
                            )}
                        </div>
                        {run.status === "failed" && run.errorMessage && (
                          <div className="text-[11px] text-stone-500 mt-0.5 flex items-start gap-1">
                            <AlertTriangle
                              size={10}
                              className="mt-0.5 flex-shrink-0"
                            />
                            <span className="line-clamp-2">
                              {run.errorMessage}
                            </span>
                          </div>
                        )}
                      </td>
                      <td
                        className="px-3 py-2 align-top text-right text-stone-700 whitespace-nowrap"
                        data-testid={`history-run-estimated-${run.id}`}
                      >
                        {formatNok(estimated)}
                      </td>
                      <td
                        className={`px-3 py-2 align-top text-right whitespace-nowrap font-medium ${
                          overrun
                            ? "text-red-600"
                            : underrun
                            ? "text-emerald-600"
                            : "text-stone-700"
                        }`}
                        data-testid={`history-run-actual-${run.id}`}
                      >
                        {formatNok(actual)}
                        {diffPct != null && (overrun || underrun) && (
                          <div
                            className={`text-[10px] font-normal ${
                              overrun ? "text-red-500" : "text-emerald-500"
                            }`}
                          >
                            {diffPct > 0 ? "+" : ""}
                            {diffPct.toFixed(0)}%
                          </div>
                        )}
                      </td>
                      <td
                        className="px-3 py-2 align-top text-right text-stone-700 whitespace-nowrap"
                        data-testid={`history-run-quality-${run.id}`}
                      >
                        {run.qualityAvg != null ? (
                          <strong className="text-stone-800">
                            {run.qualityAvg}
                          </strong>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 align-top text-right whitespace-nowrap">
                        {run.articleId ? (
                          <button
                            onClick={() => goToArticle(run.articleId!)}
                            className="inline-flex items-center gap-1 text-stone-700 hover:text-stone-900 underline-offset-2 hover:underline"
                            data-testid={`button-history-open-article-${run.id}`}
                          >
                            {t("common.open", "Åpne")} <ArrowRight size={11} />
                          </button>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination footer */}
        <div className="px-6 py-3 border-t border-stone-200 bg-stone-50 flex items-center justify-between">
          <div
            className="text-xs text-stone-500"
            data-testid="text-history-pagination-summary"
          >
            {total === 0
              ? "0 av 0"
              : `${(page * HISTORY_PAGE_SIZE + 1).toLocaleString("nb-NO")}–${Math.min(
                  (page + 1) * HISTORY_PAGE_SIZE,
                  total,
                ).toLocaleString("nb-NO")} av ${total.toLocaleString("nb-NO")}`}
            {isFetching && !isLoading && (
              <span className="ml-2 text-stone-400">(oppdaterer…)</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0 || isLoading}
              className="h-7 inline-flex items-center gap-1 px-2 text-xs text-stone-700 border border-stone-200 bg-white hover:bg-stone-100 disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="button-history-prev-page"
            >
              <ChevronLeft size={12} />
              {t("autopilotPipeline.prevPage", "Forrige")}
            </button>
            <span
              className="text-xs text-stone-600"
              data-testid="text-history-page-indicator"
            >
              {t("autopilotPipeline.pageIndicator", "Side {{page}} av {{total}}", { page: page + 1, total: totalPages })}
            </span>
            <button
              onClick={() =>
                setPage((p) => (p + 1 < totalPages ? p + 1 : p))
              }
              disabled={page + 1 >= totalPages || isLoading}
              className="h-7 inline-flex items-center gap-1 px-2 text-xs text-stone-700 border border-stone-200 bg-white hover:bg-stone-100 disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="button-history-next-page"
            >
              {t("autopilotPipeline.nextPage", "Neste")}
              <ChevronRight size={12} />
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LatestRunCard() {
  const { t } = useTranslation();
  const { data: latest, isLoading } = useQuery<LatestScheduleRun | null>({
    queryKey: ["schedule-runs", "latest"],
    queryFn: () => apiRequest<LatestScheduleRun | null>("/api/admin/schedule-runs/latest"),
    refetchInterval: 30000,
  });

  if (isLoading || !latest) return null;

  const cost = latest.costActualNok ?? latest.costEstimatedNok ?? null;
  const isEstimate = latest.costActualNok == null && latest.costEstimatedNok != null;
  const editsCount = latest.manualEditsCount ?? 0;
  const suggGen = latest.suggestionsGenerated?.length ?? 0;
  const suggAcc = latest.suggestionsAccepted?.length ?? 0;
  const startedAt = new Date(latest.startedAt);
  const completedAt = latest.completedAt ? new Date(latest.completedAt) : null;
  const formatTime = (d: Date) => d.toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="bg-white border border-stone-200 px-4 py-3 mb-4" data-testid="latest-run-card">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-2">
        <div className="flex items-center gap-2">
          {latest.status === "completed" && <CheckCircle2 size={14} className="text-[#D4AF37]" />}
          {latest.status === "failed" && <XCircle size={14} className="text-stone-500" />}
          {latest.status === "running" && <RefreshCw size={14} className="text-stone-400 animate-spin" />}
          <span className="text-sm font-medium text-stone-800">{t("autopilotPipeline.latestRun", "Siste kjøring")}</span>
          {latest.mode && (
            <span className="text-[10px] text-stone-600 bg-stone-100 px-1.5 py-0.5" data-testid="latest-run-mode">
              {t(`autopilotPipeline.runMode${latest.mode.charAt(0).toUpperCase() + latest.mode.slice(1)}` as const, latest.mode)}
            </span>
          )}
          {latest.status === "running" && (
            <span className="text-[10px] text-stone-500">{t("autopilotPipeline.runningNow", "Kjører nå…")}</span>
          )}
        </div>
        <span className="text-[11px] text-stone-500" data-testid="latest-run-started">
          {formatTime(startedAt)}{completedAt ? ` → ${formatTime(completedAt)}` : ""}
        </span>
      </div>

      {latest.keyword && (
        <p className="text-sm text-stone-700 mb-2 truncate" data-testid="latest-run-keyword">
          {latest.keyword}
        </p>
      )}

      <div className="flex items-center gap-4 flex-wrap text-xs text-stone-600">
        {latest.qualityAvg != null && (
          <span data-testid="latest-run-quality">
            {t("autopilotPipeline.quality", "Kvalitet")} <strong className="text-stone-800">{latest.qualityAvg}</strong>
          </span>
        )}
        {latest.imageQualityAvg != null && (
          <span data-testid="latest-run-image-quality">
            {t("autopilotPipeline.imageQuality", "Bilde")} <strong className="text-stone-800">{latest.imageQualityAvg}</strong>
          </span>
        )}
        {cost != null && (
          <span data-testid="latest-run-cost">
            {t("autopilotPipeline.cost", "Kost")} <strong className="text-stone-800">{cost} kr{isEstimate ? " (est.)" : ""}</strong>
          </span>
        )}
        {editsCount > 0 && (
          <span data-testid="latest-run-edits">
            {t("autopilotPipeline.edits", "Redigeringer")} <strong className="text-stone-800">{editsCount}</strong>
          </span>
        )}
        {suggGen > 0 && (
          <span data-testid="latest-run-suggestions">
            {t("autopilotPipeline.suggestions", "Forslag")} <strong className="text-stone-800">{suggAcc}/{suggGen}</strong> {t("autopilotPipeline.accepted", "akseptert")}
          </span>
        )}
        {latest.status === "failed" && latest.errorMessage && (
          <span className="text-stone-700" data-testid="latest-run-error">
            <AlertTriangle size={11} className="inline mr-1 text-stone-500" />
            {latest.errorMessage.slice(0, 120)}
          </span>
        )}
      </div>
    </div>
  );
}

type OversiktView = "kanban" | "calendar" | "queue";

function OversiktTab({ onReviewArticle }: { onReviewArticle?: (articleId: string) => void }) {
  const { t } = useTranslation();
  const [viewMode, setViewMode] = useState<OversiktView>("kanban");

  const { data: unifiedData } = useQuery<UnifiedStatus>({
    queryKey: ["unified-pipeline-status"],
    queryFn: () => apiRequest<UnifiedStatus>("/api/admin/pipeline/unified-status"),
    refetchInterval: 15000,
  });

  const { data: experiments = [] } = useQuery<ContentExperiment[]>({
    queryKey: ["content-experiments"],
    queryFn: () => apiRequest<ContentExperiment[]>("/api/admin/content-experiments"),
  });

  // Wizard state. Detect ?wizard=open&runDraftId=...&step=... from URL (e.g. roundtrip from BlueprintEditor)
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardInitial, setWizardInitial] = useState<AutomationWizardInitial>({ mode: "weekly" });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("wizard") === "open") {
      const runDraftId = params.get("runDraftId") || undefined;
      const stepStr = params.get("step");
      const modeStr = params.get("mode") as WizardMode | null;
      setWizardInitial({
        mode: modeStr || "weekly",
        runDraftId,
        step: stepStr ? parseInt(stepStr) : undefined,
      });
      setWizardOpen(true);
      // Strip params from URL
      const url = new URL(window.location.href);
      url.searchParams.delete("wizard");
      url.searchParams.delete("runDraftId");
      url.searchParams.delete("step");
      url.searchParams.delete("mode");
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  const openWizard = (mode: WizardMode = "weekly") => {
    setWizardInitial({ mode });
    setWizardOpen(true);
  };

  const weekSummary = unifiedData?.weekSummary || { planned: 0, inProgress: 0, review: 0, published: 0, totalVolume: 0 };

  return (
    <div data-testid="oversikt-tab">
      <ExperimentBanner experiments={experiments} />
      <LatestRunCard />
      <RecentRunsPanel onReviewArticle={onReviewArticle} />
      <WeekSummary
        summary={weekSummary}
        onStartAutomation={() => openWizard("weekly")}
      />
      <AutomationWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        initial={wizardInitial}
      />

      <div className="flex items-center justify-between mb-4">
        <div className="flex border border-stone-200 divide-x divide-stone-200">
          <button
            onClick={() => setViewMode("kanban")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "kanban" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
            }`}
            data-testid="button-view-kanban"
          >
            <Columns3 size={13} />
            {t("autopilotPipeline.viewKanban", "Kolonner")}
          </button>
          <button
            onClick={() => setViewMode("queue")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "queue" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
            }`}
            data-testid="button-view-queue"
          >
            <List size={13} />
            {t("autopilotPipeline.viewQueue", "Kø & Status")}
          </button>
          <button
            onClick={() => setViewMode("calendar")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "calendar" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
            }`}
            data-testid="button-view-calendar"
          >
            <Calendar size={13} />
            {t("autopilotPipeline.viewCalendar", "Kalender")}
          </button>
        </div>
      </div>

      {viewMode === "kanban" ? (
        <PipelineKanbanBoard />
      ) : viewMode === "queue" ? (
        <PipelineQueueView />
      ) : (
        <PipelineCalendarView />
      )}
    </div>
  );
}

interface PipelineSettingsData {
  defaultTone?: string;
  defaultLength?: string;
  defaultAudience?: string;
  articlesPerWeek?: number;
  brandMentionLevel?: string;
  imagePreference?: string;
  styleGuide?: string;
  autoPublish?: boolean;
}

interface AiFeedbackRule {
  id: string;
  type: string;
  content: string;
  isActive: boolean;
}

function ActiveInstructionPreview() {
  const { t } = useTranslation();
  const { data: settings } = useQuery<PipelineSettingsData>({
    queryKey: ["pipeline-settings"],
    queryFn: () => apiRequest<PipelineSettingsData>("/api/admin/pipeline-settings"),
  });

  const { data: rules = [] } = useQuery<AiFeedbackRule[]>({
    queryKey: ["ai-feedback-rules"],
    queryFn: () => apiRequest<AiFeedbackRule[]>("/api/admin/ai-feedback-rules"),
  });

  const activeRules = rules.filter(r => r.isActive);

  return (
    <div className="border border-stone-200 bg-stone-50 p-4 h-fit sticky top-4" data-testid="active-instruction-preview">
      <div className="flex items-center gap-2 mb-3">
        <FileText size={14} className="text-stone-600" />
        <span className="text-sm font-semibold text-stone-800">{t("autopilotPipeline.activeInstructions", "Aktive instruksjoner")}</span>
      </div>
      <div className="space-y-3 text-xs">
        {settings && (
          <>
            <div>
              <span className="font-medium text-stone-600">{t("autopilotPipeline.tone", "Tone")}:</span>{" "}
              <span className="text-stone-800">{settings.defaultTone || t("autopilotPipeline.toneDefault", "Informativ")}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">{t("autopilotPipeline.length", "Lengde")}:</span>{" "}
              <span className="text-stone-800">{settings.defaultLength || "Medium"}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">{t("autopilotPipeline.audience", "Målgruppe")}:</span>{" "}
              <span className="text-stone-800 line-clamp-2">{settings.defaultAudience || t("autopilotPipeline.audienceNotDefined", "Ikke definert")}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">{t("autopilotPipeline.articlesPerWeek", "Artikler/uke")}:</span>{" "}
              <span className="text-stone-800">{settings.articlesPerWeek ?? 3}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">{t("autopilotPipeline.brandMention", "Merkeomtale")}:</span>{" "}
              <span className="text-stone-800">{settings.brandMentionLevel || t("autopilotPipeline.brandMentionDefault", "Subtil")}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">{t("autopilotPipeline.images", "Bilder")}:</span>{" "}
              <span className="text-stone-800">{settings.imagePreference || "Stock"}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">{t("autopilotPipeline.autoPublish", "Auto-publiser")}:</span>{" "}
              <span className="text-stone-800">{settings.autoPublish ? t("common.yes", "Ja") : t("common.no", "Nei")}</span>
            </div>
          </>
        )}
        {activeRules.length > 0 && (
          <div className="pt-2 border-t border-stone-200">
            <span className="font-medium text-stone-600 block mb-1.5">{t("autopilotPipeline.aiRules", "AI-regler")} ({activeRules.length}):</span>
            <ul className="space-y-1">
              {activeRules.slice(0, 5).map(rule => (
                <li key={rule.id} className="text-stone-700 flex items-start gap-1">
                  <span className="text-stone-400 mt-0.5">•</span>
                  <span className="line-clamp-2">{rule.content}</span>
                </li>
              ))}
              {activeRules.length > 5 && (
                <li className="text-stone-400">+{activeRules.length - 5} {t("autopilotPipeline.moreRules", "flere regler")}</li>
              )}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function SettingsAndMemoryTab() {
  const { t } = useTranslation();
  const [activePanel, setActivePanel] = useState<"settings" | "memory">("settings");

  return (
    <div data-testid="settings-memory-tab">
      <div className="flex border border-stone-200 divide-x divide-stone-200 mb-6">
        <button
          onClick={() => setActivePanel("settings")}
          className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium transition-colors ${
            activePanel === "settings" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
          }`}
          data-testid="button-panel-settings"
        >
          <Settings size={14} />
          {t("autopilotPipeline.panelSettings", "Innstillinger")}
        </button>
        <button
          onClick={() => setActivePanel("memory")}
          className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium transition-colors ${
            activePanel === "memory" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
          }`}
          data-testid="button-panel-memory"
        >
          <Brain size={14} />
          {t("autopilotPipeline.panelMemory", "AI-minne & Regler")}
        </button>
      </div>

      <div className="grid grid-cols-[1fr_280px] gap-6">
        <div>
          {activePanel === "settings" ? (
            <ContentSettingsTab />
          ) : (
            <AiMemoryTab />
          )}
        </div>
        <ActiveInstructionPreview />
      </div>
    </div>
  );
}

export function AutopilotSeksjon({
  initialSection,
  onEditArticle,
  onNewArticle,
  onReviewArticle,
}: AutopilotSeksjonProps) {
  const { t } = useTranslation();
  const SUB_NAV_ITEMS = [
    { key: "oversikt", label: t("autopilotPipeline.overview"), icon: <Zap size={14} /> },
    { key: "sokeord", label: t("autopilotPipeline.keywords"), icon: <Search size={14} /> },
    { key: "innstillinger", label: t("autopilotPipeline.settings"), icon: <Settings size={14} /> },
    { key: "resultater", label: t("autopilotPipeline.results"), icon: <BarChart3 size={14} /> },
  ];
  const resolveSection = (s?: string): AutopilotSection => {
    if (!s) return "oversikt";
    return sectionMap[s] ?? "oversikt";
  };

  const [activeSection, setActiveSection] = useState<AutopilotSection>(resolveSection(initialSection));

  useEffect(() => {
    setActiveSection(resolveSection(initialSection));
  }, [initialSection]);

  const { data: statsData } = useQuery<PipelineStats>({
    queryKey: ["autopilot-stats"],
    queryFn: async () => {
      const items = await apiRequest<Array<{ status: string }>>("/api/admin/content-plan-items");
      const stats: PipelineStats = { planned: 0, approved: 0, generating: 0, generated: 0, published: 0, failed: 0, total: 0 };
      for (const item of items) {
        const s = item.status as keyof PipelineStats;
        if (s in stats) stats[s]++;
        stats.total++;
      }
      return stats;
    },
    refetchInterval: 30000,
  });

  const { data: activeExperiment } = useQuery<ActiveExperiment | null>({
    queryKey: ["active-experiment"],
    queryFn: () => apiRequest<ActiveExperiment | null>("/api/admin/content-experiments/active"),
    refetchInterval: 60000,
  });

  const stats = statsData ?? { planned: 0, approved: 0, generating: 0, generated: 0, published: 0, failed: 0, total: 0 };

  return (
    <div data-testid="panel-autopilot-seksjon">
      <SubNav
        items={SUB_NAV_ITEMS}
        activeKey={activeSection}
        onSelect={(key) => setActiveSection(key as AutopilotSection)}
      />

      {activeExperiment && activeSection === "oversikt" && (
        <ActiveExperimentBanner experiment={activeExperiment} />
      )}

      <PipelineOverviewHeader stats={stats} />

      {activeSection === "oversikt" && (
        <OversiktTab onReviewArticle={onReviewArticle} />
      )}

      {activeSection === "sokeord" && (
        <ContentPlanTab />
      )}

      {activeSection === "resultater" && (
        <PipelineResultsTab />
      )}

      {activeSection === "innstillinger" && (
        <SettingsAndMemoryTab />
      )}
    </div>
  );
}
