import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  ImageIcon,
  Pen,
  Mail,
  RefreshCw,
  XCircle,
  RotateCcw,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Ban,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
interface Job {
  id: string;
  type: string;
  description: string;
  status: "pending" | "processing" | "completed" | "failed" | "cancelled";
  progress: number;
  progressMessage: string;
  retryCount: number;
  maxRetries: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  // Phase / ETA visibility (Task #430)
  phaseLabel?: string | null;
  etaMs?: number | null;
  itemsDone?: number | null;
  itemsTotal?: number | null;
  itemsUnit?: string | null;
}

const TYPE_ICONS: Record<string, React.ReactNode> = {
  "image-generation": <ImageIcon size={14} />,
  "ai-writing": <Pen size={14} />,
  "email-send": <Mail size={14} />,
  "sync-woocommerce": <RefreshCw size={14} />,
};

const STATUS_CONFIG: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  pending: { icon: <Clock size={14} />, color: "text-stone-500", label: "Venter" },
  processing: { icon: <Loader2 size={14} className="animate-spin" />, color: "text-[#D4AF37]", label: t("jobsPanel:kjoerer") },
  completed: { icon: <CheckCircle2 size={14} />, color: "text-[#D4AF37]", label: t("jobsPanel:fullfoert") },
  failed: { icon: <AlertTriangle size={14} />, color: "text-stone-500", label: "Feilet" },
  cancelled: { icon: <Ban size={14} />, color: "text-stone-400", label: "Avbrutt" },
};

function formatDuration(start: string | null, end: string | null): string {
  if (!start) return "—";
  const s = new Date(start).getTime();
  const e = end ? new Date(end).getTime() : Date.now();
  const diffMs = e - s;
  if (diffMs < 1000) return "<1s";
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Formatter for ETA — short, human, Norwegian. Mirrors the spec
 * "1 m 42 s · ~30 s igjen" by returning just the "~30 s igjen" suffix.
 * Returns null when no ETA can be shown (unknown or already done).
 */
function formatEta(etaMs: number | null | undefined): string | null {
  if (etaMs === null || etaMs === undefined) return null;
  if (etaMs <= 0) return null;
  const seconds = Math.round(etaMs / 1000);
  if (seconds < 60) return `~${seconds} s igjen`;
  const minutes = Math.floor(seconds / 60);
  const remSeconds = seconds % 60;
  if (minutes < 60) {
    return remSeconds === 0
      ? `~${minutes} m igjen`
      : `~${minutes} m ${remSeconds} s igjen`;
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return remMinutes === 0
    ? `~${hours} t igjen`
    : `~${hours} t ${remMinutes} m igjen`;
}

/**
 * "264 av 412 produkter" when both counts are present, otherwise null.
 */
function formatItemCount(job: Pick<Job, "itemsDone" | "itemsTotal" | "itemsUnit">): string | null {
  const { itemsDone, itemsTotal, itemsUnit } = job;
  if (
    itemsDone === null || itemsDone === undefined ||
    itemsTotal === null || itemsTotal === undefined ||
    itemsTotal <= 0
  ) {
    return null;
  }
  const done = itemsDone.toLocaleString("nb-NO");
  const total = itemsTotal.toLocaleString("nb-NO");
  const unit = itemsUnit ? ` ${itemsUnit}` : "";
  return `${done} av ${total}${unit}`;
}

export function JobsPanel() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: jobs = [], isLoading } = useQuery<Job[]>({
    queryKey: ["admin-jobs"],
    queryFn: () => apiRequest<Job[]>("/api/admin/jobs"),
    refetchInterval: (query) => {
      const data = query.state.data as Job[] | undefined;
      const hasActive = data?.some((j) => j.status === "pending" || j.status === "processing");
      return hasActive ? 3000 : false;
    },
    staleTime: 2000,
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/jobs/${id}/cancel`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-jobs"] });
      toast({ title: "Jobb avbrutt" });
    },
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/jobs/${id}/retry`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-jobs"] });
      toast({ title: t("jobsPanel:jobbStartetPaaNytt") });
    },
  });

  const activeJobs = jobs.filter((j) => j.status === "pending" || j.status === "processing");
  const completedJobs = jobs.filter((j) => j.status !== "pending" && j.status !== "processing");

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-stone-500 py-8 justify-center" data-testid="jobs-loading">
        <Loader2 size={16} className="animate-spin" />
        <span>Laster jobber...</span>
      </div>
    );
  }

  return (
    <div data-testid="jobs-panel">
      {activeJobs.length > 0 && (
        <div className="mb-6">
          <h3 className="text-sm font-medium text-stone-600 mb-3">Aktive jobber ({activeJobs.length})</h3>
          <div className="space-y-2">
            {activeJobs.map((job) => {
              const statusCfg = STATUS_CONFIG[job.status];
              const etaLabel = job.status === "processing" ? formatEta(job.etaMs) : null;
              const itemCount = formatItemCount(job);
              const phaseLine = job.phaseLabel || job.progressMessage;
              return (
                <div
                  key={job.id}
                  className="border border-stone-200 bg-white p-3"
                  data-testid={`job-active-${job.id}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-stone-400">{TYPE_ICONS[job.type] || <RefreshCw size={14} />}</span>
                      <span className="text-sm font-medium text-stone-800">{job.description}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`flex items-center gap-1 text-xs ${statusCfg.color}`}>
                        {statusCfg.icon}
                        {statusCfg.label}
                      </span>
                      <button
                        onClick={() => cancelMutation.mutate(job.id)}
                        className="text-stone-400 hover:text-stone-500 transition-colors"
                        title={t("jobsPanel:avbryt")}
                        data-testid={`job-cancel-${job.id}`}
                      >
                        <XCircle size={14} />
                      </button>
                    </div>
                  </div>
                  <div
                    className="relative h-2 bg-stone-100 overflow-hidden"
                    role="progressbar"
                    aria-valuenow={job.progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    data-testid={`job-progress-${job.id}`}
                  >
                    <div
                      className="absolute inset-y-0 left-0 bg-[#D4AF37] transition-all duration-300"
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between mt-1 gap-2">
                    <span className="text-xs text-stone-500 truncate flex items-center gap-2">
                      <span className="truncate">{phaseLine}</span>
                      {itemCount && (
                        <span
                          className="text-stone-400 tabular-nums shrink-0"
                          data-testid={`job-items-${job.id}`}
                        >
                          · {itemCount}
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-stone-400 tabular-nums shrink-0 flex items-center gap-1">
                      {job.retryCount > 0 && (
                        <span>{t("jobsPanel:forsok", { count: job.retryCount, max: job.maxRetries })} ·</span>
                      )}
                      <span>{formatDuration(job.startedAt, null)}</span>
                      {etaLabel && (
                        <span
                          className="text-[#8B7330]"
                          data-testid={`job-eta-${job.id}`}
                        >
                          · {etaLabel}
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {completedJobs.length > 0 && (
        <div>
          <h3 className="text-sm font-medium text-stone-600 mb-3">Historikk ({completedJobs.length})</h3>
          <div className="space-y-1">
            {completedJobs.slice(0, 20).map((job) => {
              const statusCfg = STATUS_CONFIG[job.status];
              return (
                <div
                  key={job.id}
                  className="flex items-center justify-between py-2 px-3 border border-stone-100 bg-white"
                  data-testid={`job-history-${job.id}`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="text-stone-400 shrink-0">{TYPE_ICONS[job.type] || <RefreshCw size={14} />}</span>
                    <span className="text-sm text-stone-700 truncate">{job.description}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 ml-3">
                    <span className={`flex items-center gap-1 text-xs ${statusCfg.color}`}>
                      {statusCfg.icon}
                      {statusCfg.label}
                    </span>
                    <span className="text-xs text-stone-400">
                      {formatDuration(job.startedAt, job.completedAt)}
                    </span>
                    <span className="text-xs text-stone-400">
                      {formatTime(job.createdAt)}
                    </span>
                    {job.status === "failed" && (
                      <button
                        onClick={() => retryMutation.mutate(job.id)}
                        className="text-stone-400 hover:text-[#D4AF37] transition-colors"
                        title={t("jobsPanel:proevIgjen")}
                        data-testid={`job-retry-${job.id}`}
                      >
                        <RotateCcw size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {jobs.length === 0 && (
        <div className="text-center py-8 text-stone-400" data-testid="jobs-empty">
          <Clock size={24} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm">Ingen bakgrunnsjobber</p>
        </div>
      )}
    </div>
  );
}
