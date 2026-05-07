import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ACCENTS,
  Card,
  KpiCard,
  NerveShell,
  StatusPill,
  markedNav,
  useEscClose,
  type NerveAccent,
} from "./_shell";
import { useToast } from "@/hooks/use-toast";
import {
  formatRelative,
  useAdCampaigns,
  useCancelRenderJob,
  useDeleteRenderJob,
  useRenderJobs,
  useRenderQueue,
  useRetryRenderJob,
  type RenderJobRow,
  type RenderJobStatus,
  type AdCampaign,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const DEFAULT_ACCENT: NerveAccent = ACCENTS.pink;

const STATUS_LABELS: Record<RenderJobStatus, { label: string; tone: "ok" | "warn" | "crit" | "info" | "neutral" }> = {
  pending: { label: "Venter", tone: "info" },
  processing: { label: t("studioRenderKo:kjoerer"), tone: "warn" },
  completed: { label: t("studioRenderKo:fullfoert"), tone: "ok" },
  failed: { label: "Feilet", tone: "crit" },
  cancelled: { label: "Avbrutt", tone: "neutral" },
};

const STATUS_OPTIONS: { value: RenderJobStatus; label: string }[] = [
  { value: "pending", label: "Venter" },
  { value: "processing", label: t("studioRenderKo:kjoerer") },
  { value: "completed", label: t("studioRenderKo:fullfoert") },
  { value: "failed", label: "Feilet" },
  { value: "cancelled", label: "Avbrutt" },
];

function shortId(id: string): string {
  return id.length > 8 ? id.slice(-8) : id;
}

function formatDuration(start: string, end: string): string {
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  const rest = sec % 60;
  return rest > 0 ? `${min} min ${rest} s` : `${min} min`;
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
}

/**
 * Inner content for "Studio render-kø" — alle filter, KPI-strip, jobb-tabell,
 * detalj-skuff og forhåndsvisning, uten NerveShell-wrapping. Eksporteres slik at
 * MatrixCore Driftskø-fanen "Video" kan gjenbruke nøyaktig samme implementasjon
 * (Task #429) og slik at den fortsatt brukes av selve `/admin/marked/studio-ko`.
 */
export function StudioRenderKoContent({
  accent = DEFAULT_ACCENT,
  showHeader = true,
}: { accent?: NerveAccent; showHeader?: boolean } = {}) {
  const { toast } = useToast();
  const queue = useRenderQueue();
  const campaignsQ = useAdCampaigns();

  const [statusFilter, setStatusFilter] = useState<Set<RenderJobStatus>>(() => new Set());
  const [templateFilter, setTemplateFilter] = useState<string>("all");
  const [campaignFilter, setCampaignFilter] = useState<string>("");
  const [openJob, setOpenJob] = useState<RenderJobRow | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // For datatabellen henter vi alltid hele settet og filtrerer i frontend
  // (gir umiddelbart respons på multi-select og søk).
  const jobsQ = useRenderJobs({ limit: 200 });

  const campaignById = useMemo(() => {
    const m = new Map<string, AdCampaign>();
    (campaignsQ.data ?? []).forEach((c) => m.set(c.id, c));
    return m;
  }, [campaignsQ.data]);

  const allJobs = jobsQ.data ?? [];

  const templateOptions = useMemo(() => {
    const set = new Set<string>();
    allJobs.forEach((j) => set.add(j.templateId));
    return Array.from(set).sort();
  }, [allJobs]);

  const filteredJobs = useMemo(() => {
    const search = campaignFilter.trim().toLowerCase();
    return allJobs.filter((j) => {
      if (statusFilter.size > 0 && !statusFilter.has(j.status as RenderJobStatus)) return false;
      if (templateFilter !== "all" && j.templateId !== templateFilter) return false;
      if (search) {
        const camp = j.campaignId ? campaignById.get(j.campaignId) : null;
        const haystack = `${camp?.name ?? ""} ${j.campaignId ?? ""}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });
  }, [allJobs, statusFilter, templateFilter, campaignFilter, campaignById]);

  const retryMutation = useRetryRenderJob();
  const cancelMutation = useCancelRenderJob();
  const deleteMutation = useDeleteRenderJob();

  const toggleStatus = (status: RenderJobStatus) => {
    setStatusFilter((prev) => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });
  };

  const handleRetry = (job: RenderJobRow) => {
    retryMutation.mutate(
      { id: job.id },
      {
        onSuccess: () => {
          toast({ title: t("studioRenderKo:renderJobbStartetPaaNytt"), description: t("studioRenderKo:jobbShortidjobidErLagtI", { shortIdjobid: shortId(job.id) }) });
          if (openJob?.id === job.id) setOpenJob(null);
        },
        onError: (err) => toast({ title: "Retry feilet", description: err.message, variant: "destructive" }),
      },
    );
  };

  const handleCancel = (job: RenderJobRow) => {
    cancelMutation.mutate(
      { id: job.id },
      {
        onSuccess: () => {
          toast({ title: "Jobb avbrutt", description: `Jobb ${shortId(job.id)} er flagget som avbrutt.` });
        },
        onError: (err) => toast({ title: t("studioRenderKo:avbrytFeilet"), description: err.message, variant: "destructive" }),
      },
    );
  };

  const handleDelete = (job: RenderJobRow) => {
    deleteMutation.mutate(
      { id: job.id },
      {
        onSuccess: () => {
          toast({ title: "Jobb slettet", description: `Jobb ${shortId(job.id)} fjernet fra historikken.` });
          if (openJob?.id === job.id) setOpenJob(null);
        },
        onError: (err) => toast({ title: "Sletting feilet", description: err.message, variant: "destructive" }),
      },
    );
  };

  const isLoading = jobsQ.isLoading || queue.isLoading;
  const isError = jobsQ.isError || queue.isError;
  const queueData = queue.data;

  return (
    <>
      <div className="space-y-5">
        {showHeader && (
        <div>
          <div className="text-[22px] font-semibold text-slate-900">{t("studioRenderKo:renderKoe")}</div>
          <div className="text-sm text-slate-500 mt-0.5" data-testid="text-render-queue-summary">
            {isLoading && "Henter render-jobber …"}
            {isError && "Kunne ikke hente render-status."}
            {!isLoading && !isError && queueData && (
              <>
                {t("studioRenderKo:queueDataStatusSummary", { active: queueData.active, pending: queueData.pending, completed: queueData.completed24h, failed: queueData.failed24h })}
              </>
            )}
          </div>
        </div>
        )}

        <div className="grid grid-cols-4 gap-4">
          <KpiCard
            accent={accent}
            label={t("studioRenderKo:aKTIVENaa")}
            value={queueData ? String(queueData.active) : isError ? "—" : "…"}
            sub={queueData ? t("studioRenderKo:processingKjoererIBakgrunn", { count: queueData.processing }) : t("studioRenderKo:henter")}
            delta={queueData && queueData.active > 0 ? "live" : "rolig"}
            deltaTone={queueData && queueData.active > 0 ? "up" : "neutral"}
            icon="↻"
          />
          <KpiCard
            accent={accent}
            label="VENTER"
            value={queueData ? String(queueData.pending) : isError ? "—" : "…"}
            sub={queueData ? t("studioRenderKo:queueDepthIInternKoe", { count: queueData.queueDepth }) : t("studioRenderKo:henter")}
            delta={queueData && queueData.pending > 0 ? t("studioRenderKo:iKoe") : "tom"}
            deltaTone="neutral"
            icon="⌛"
          />
          <KpiCard
            accent={accent}
            label={t("studioRenderKo:fULLFoeRT24T")}
            value={queueData ? String(queueData.completed24h) : isError ? "—" : "…"}
            sub="siste 24 timer"
            delta="ok"
            deltaTone="up"
            icon="✓"
          />
          <KpiCard
            accent={{
              ...accent,
              hex: queueData && queueData.failed24h > 0 ? "#DC2626" : accent.hex,
              text: queueData && queueData.failed24h > 0 ? "text-rose-600" : accent.text,
              bg: queueData && queueData.failed24h > 0 ? "bg-rose-600" : accent.bg,
              soft: queueData && queueData.failed24h > 0 ? "bg-rose-50" : accent.soft,
              ring: queueData && queueData.failed24h > 0 ? "ring-rose-500" : accent.ring,
            }}
            label={t("studioRenderKo:fEILET24T")}
            value={queueData ? String(queueData.failed24h) : isError ? "—" : "…"}
            sub="siste 24 timer"
            delta={queueData && queueData.failed24h > 0 ? "advarsel" : "ok"}
            deltaTone={queueData && queueData.failed24h > 0 ? "down" : "up"}
            icon="!"
          />
        </div>

        <Card title="Filter" subtitle={t("studioRenderKo:begrensListenTilStatusMal")}>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex-1 min-w-[260px]">
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1.5">Status</label>
              <div className="flex flex-wrap gap-1.5">
                {STATUS_OPTIONS.map((opt) => {
                  const aktiv = statusFilter.has(opt.value);
                  return (
                    <button
                      key={opt.value}
                      onClick={() => toggleStatus(opt.value)}
                      className={`text-[11px] px-2.5 py-1 rounded border transition ${
                        aktiv
                          ? `${accent.bg} text-white border-transparent`
                          : "border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                      data-testid={`btn-filter-status-${opt.value}`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
                {statusFilter.size > 0 && (
                  <button
                    onClick={() => setStatusFilter(new Set())}
                    className="text-[11px] px-2 py-1 text-slate-500 hover:text-slate-800"
                    data-testid="btn-filter-status-clear"
                  >
                    Nullstill
                  </button>
                )}
              </div>
            </div>
            <div className="min-w-[180px]">
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1.5">Mal-type</label>
              <select
                value={templateFilter}
                onChange={(e) => setTemplateFilter(e.target.value)}
                className="w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-pink-500"
                data-testid="select-filter-template"
              >
                <option value="all">Alle maler</option>
                {templateOptions.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="min-w-[220px]">
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1.5">{t("studioRenderKo:kampanje")}</label>
              <input
                value={campaignFilter}
                onChange={(e) => setCampaignFilter(e.target.value)}
                placeholder={t("studioRenderKo:soekEtterKampanjeNavn")}
                className="w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-pink-500"
                data-testid="input-filter-campaign"
              />
            </div>
          </div>
        </Card>

        <Card
          title="Render-jobber"
          subtitle={`${filteredJobs.length} av ${allJobs.length} viste`}
          action={
            <span className="text-[10px] text-slate-500" data-testid="text-render-poll-status">
              {queueData && (queueData.pending > 0 || queueData.processing > 0 || queueData.active > 0)
                ? "Live · oppdateres hvert 5. sek"
                : "Stille — polling pauset"}
            </span>
          }
        >
          {jobsQ.isLoading && (
            <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-render-jobs-loading">
              Henter render-jobber …
            </div>
          )}
          {jobsQ.isError && (
            <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-render-jobs-error">
              Kunne ikke hente render-jobber.
            </div>
          )}
          {jobsQ.isSuccess && filteredJobs.length === 0 && (
            <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-render-jobs-empty">
              {allJobs.length === 0
                ? t("studioRenderKo:ingenRenderJobberRegistrertEnnaa")
                : "Ingen jobber matcher filtrene."}
            </div>
          )}
          {jobsQ.isSuccess && filteredJobs.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                    <th className="py-2 pr-3 font-medium">Jobb-ID</th>
                    <th className="py-2 pr-3 font-medium">Mal</th>
                    <th className="py-2 pr-3 font-medium">Format</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">{t("studioRenderKo:kampanje")}</th>
                    <th className="py-2 pr-3 font-medium">Opprettet</th>
                    <th className="py-2 pr-3 font-medium">Varighet</th>
                    <th className="py-2 pr-0 font-medium text-right">Handlinger</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredJobs.map((job, idx) => {
                    const status = STATUS_LABELS[job.status as RenderJobStatus] ?? { label: job.status, tone: "neutral" as const };
                    const camp = job.campaignId ? campaignById.get(job.campaignId) : null;
                    const canRetry = job.status === "failed" || job.status === "cancelled";
                    const canCancel = job.status === "pending" || job.status === "processing";
                    const canDelete = job.status === "completed" || job.status === "failed" || job.status === "cancelled";
                    const canPreview = !!job.outputUrl && job.status === "completed";
                    return (
                      <tr
                        key={job.id}
                        className="hover:bg-slate-50/60 cursor-pointer"
                        onClick={() => setOpenJob(job)}
                        data-testid={`row-render-job-${idx}`}
                      >
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700">{shortId(job.id)}</td>
                        <td className="py-2.5 pr-3 text-slate-800">{job.templateId}</td>
                        <td className="py-2.5 pr-3 text-slate-600 tabular-nums">{job.format}</td>
                        <td className="py-2.5 pr-3"><StatusPill tone={status.tone}>{status.label}</StatusPill></td>
                        <td className="py-2.5 pr-3 text-slate-700">
                          {camp ? (
                            <a
                              href={`/admin/marked/kamp?campaign=${encodeURIComponent(camp.id)}`}
                              className={`${accent.text} hover:underline`}
                              onClick={(e) => e.stopPropagation()}
                              data-testid={`link-campaign-${idx}`}
                            >
                              {camp.name}
                            </a>
                          ) : job.campaignId ? (
                            <span className="text-slate-500 font-mono text-[11px]">{shortId(job.campaignId)}</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-500 tabular-nums">{formatRelative(job.createdAt)}</td>
                        <td className="py-2.5 pr-3 text-slate-500 tabular-nums">
                          {job.status === "completed" ? formatDuration(job.createdAt, job.updatedAt) : "—"}
                        </td>
                        <td className="py-2.5 pr-0 text-right">
                          <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => canPreview && job.outputUrl && setPreviewUrl(job.outputUrl)}
                              disabled={!canPreview}
                              className={`text-[11px] px-2 py-1 rounded border ${
                                canPreview
                                  ? "border-slate-200 text-slate-700 hover:bg-slate-50"
                                  : "border-slate-100 text-slate-300 cursor-not-allowed"
                              }`}
                              data-testid={`btn-preview-${idx}`}
                            >
                              {t("studioRenderKo:forhaandsvis")}
                            </button>
                            <button
                              onClick={() => canRetry && handleRetry(job)}
                              disabled={!canRetry || retryMutation.isPending}
                              className={`text-[11px] px-2 py-1 rounded border ${
                                canRetry
                                  ? "border-slate-200 text-slate-700 hover:bg-slate-50"
                                  : "border-slate-100 text-slate-300 cursor-not-allowed"
                              }`}
                              data-testid={`btn-retry-${idx}`}
                            >
                              {t("studioRenderKo:startPaaNytt")}
                            </button>
                            <button
                              onClick={() => canCancel && handleCancel(job)}
                              disabled={!canCancel || cancelMutation.isPending}
                              className={`text-[11px] px-2 py-1 rounded border ${
                                canCancel
                                  ? "border-amber-200 text-amber-700 hover:bg-amber-50"
                                  : "border-slate-100 text-slate-300 cursor-not-allowed"
                              }`}
                              data-testid={`btn-cancel-${idx}`}
                            >
                              {t("studioRenderKo:avbryt")}
                            </button>
                            <button
                              onClick={() => canDelete && handleDelete(job)}
                              disabled={!canDelete || deleteMutation.isPending}
                              className={`text-[11px] px-2 py-1 rounded border ${
                                canDelete
                                  ? "border-rose-200 text-rose-700 hover:bg-rose-50"
                                  : "border-slate-100 text-slate-300 cursor-not-allowed"
                              }`}
                              data-testid={`btn-delete-${idx}`}
                            >
                              {t("studioRenderKo:slett")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {openJob && (
        <JobDetailDrawer
          job={openJob}
          campaign={openJob.campaignId ? campaignById.get(openJob.campaignId) ?? null : null}
          onClose={() => setOpenJob(null)}
          onPreview={(url) => setPreviewUrl(url)}
          onRetry={handleRetry}
          onCancel={handleCancel}
          onDelete={handleDelete}
          retrying={retryMutation.isPending}
          cancelling={cancelMutation.isPending}
          deleting={deleteMutation.isPending}
          accent={accent}
        />
      )}

      {previewUrl && (
        <PreviewModal url={previewUrl} onClose={() => setPreviewUrl(null)} />
      )}
    </>
  );
}

/**
 * Default route-level page for `/admin/marked/studio-ko`.
 * Wrapper rundt `StudioRenderKoContent` med NerveShell og oppdater-knapp.
 */
export default function StudioRenderKo() {
  const queryClient = useQueryClient();
  return (
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={[t("studioRenderKo:markedsfoering"), t("studioRenderKo:studioRenderKoe")]}
      pageTitle={t("studioRenderKo:studioRenderKoe")}
      pageSubtitle={t("studioRenderKo:liveOversiktOverAlleVideo")}
      nav={markedNav("studio-ko")}
      accent={DEFAULT_ACCENT}
      headerActions={
        <button
          className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
          onClick={() => {
            queryClient.invalidateQueries({ queryKey: ["/api/admin/studio/render-jobs"] });
            queryClient.invalidateQueries({ queryKey: ["/api/admin/studio/render-queue"] });
          }}
          data-testid="btn-refresh-render-queue"
        >
          ↻ Oppdater
        </button>
      }
    >
      <StudioRenderKoContent />
    </NerveShell>
  );
}

function JobDetailDrawer({
  job,
  campaign,
  onClose,
  onPreview,
  onRetry,
  onCancel,
  onDelete,
  retrying,
  cancelling,
  deleting,
  accent,
}: {
  job: RenderJobRow;
  campaign: AdCampaign | null;
  onClose: () => void;
  onPreview: (url: string) => void;
  onRetry: (job: RenderJobRow) => void;
  onCancel: (job: RenderJobRow) => void;
  onDelete: (job: RenderJobRow) => void;
  retrying: boolean;
  cancelling: boolean;
  deleting: boolean;
  accent: NerveAccent;
}) {
  useEscClose(onClose);
  const status = STATUS_LABELS[job.status as RenderJobStatus] ?? { label: job.status, tone: "neutral" as const };
  const canRetry = job.status === "failed" || job.status === "cancelled";
  const canCancel = job.status === "pending" || job.status === "processing";
  const canDelete = job.status === "completed" || job.status === "failed" || job.status === "cancelled";
  const canPreview = !!job.outputUrl && job.status === "completed";
  const propsJson = useMemo(() => {
    try {
      return JSON.stringify(job.props ?? {}, null, 2);
    } catch {
      return String(job.props ?? "");
    }
  }, [job.props]);

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-render-job-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-render-job-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[600px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-render-job-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <StatusPill tone={status.tone}>{status.label}</StatusPill>
              <span className="text-base font-semibold text-slate-900" data-testid="text-job-template">{job.templateId}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono" data-testid="text-job-id">ID: {job.id}</div>
          </div>
          <button
            onClick={onClose}
            className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
            data-testid="btn-close-job-drawer"
          >
            Lukk
          </button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section className="grid grid-cols-2 gap-4 text-[12px]">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">Format</div>
              <div className="text-slate-800 tabular-nums">{job.format}</div>
            </div>
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">Lengde</div>
              <div className="text-slate-800 tabular-nums">{job.durationSec} s</div>
            </div>
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">Opprettet</div>
              <div className="text-slate-800">{formatTimestamp(job.createdAt)}</div>
            </div>
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">Sist oppdatert</div>
              <div className="text-slate-800">{formatTimestamp(job.updatedAt)}</div>
            </div>
            <div className="col-span-2">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">{t("studioRenderKo:kampanje")}</div>
              {campaign ? (
                <a
                  href={`/admin/marked/kamp?campaign=${encodeURIComponent(campaign.id)}`}
                  className={`${accent.text} hover:underline`}
                  data-testid="link-job-campaign"
                >
                  {campaign.name}
                </a>
              ) : job.campaignId ? (
                <span className="text-slate-500 font-mono text-[11px]">{job.campaignId}</span>
              ) : (
                <span className="text-slate-400">{t("studioRenderKo:ikkeKnyttetTilKampanje")}</span>
              )}
            </div>
          </section>

          {job.error && (
            <section>
              <div className="text-[10px] tracking-wider text-rose-600 uppercase mb-1">Feilmelding</div>
              <pre className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded p-3 whitespace-pre-wrap" data-testid="text-job-error">
                {job.error}
              </pre>
            </section>
          )}

          {job.outputUrl && (
            <section>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Output</div>
              <a
                href={job.outputUrl}
                target="_blank"
                rel="noreferrer"
                className={`text-[12px] ${accent.text} hover:underline break-all`}
                data-testid="link-job-output"
              >
                {job.outputUrl}
              </a>
            </section>
          )}

          <section>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Props</div>
            <pre className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded p-3 overflow-x-auto" data-testid="text-job-props">
              {propsJson}
            </pre>
          </section>
        </div>

        <div className="px-6 py-3 border-t border-slate-200 flex flex-wrap gap-2 justify-end">
          {canPreview && job.outputUrl && (
            <button
              onClick={() => onPreview(job.outputUrl!)}
              className="text-[12px] px-3 py-1.5 rounded border border-slate-200 hover:bg-slate-50 text-slate-700"
              data-testid="btn-drawer-preview"
            >
              {t("studioRenderKo:forhaandsvis")}
            </button>
          )}
          {canRetry && (
            <button
              onClick={() => onRetry(job)}
              disabled={retrying}
              className={`text-[12px] px-3 py-1.5 rounded ${accent.bg} text-white disabled:opacity-50`}
              data-testid="btn-drawer-retry"
            >
              {retrying ? "Starter …" : t("studioRenderKo:startPaaNytt")}
            </button>
          )}
          {canCancel && (
            <button
              onClick={() => onCancel(job)}
              disabled={cancelling}
              className="text-[12px] px-3 py-1.5 rounded border border-amber-200 text-amber-700 hover:bg-amber-50 disabled:opacity-50"
              data-testid="btn-drawer-cancel"
            >
              {cancelling ? t("studioRenderKo:avbryter") : t("studioRenderKo:avbryt")}
            </button>
          )}
          {canDelete && (
            <button
              onClick={() => onDelete(job)}
              disabled={deleting}
              className="text-[12px] px-3 py-1.5 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-50"
              data-testid="btn-drawer-delete"
            >
              {deleting ? t("studioRenderKo:sletter") : t("studioRenderKo:slett")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function PreviewModal({ url, onClose }: { url: string; onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center" data-testid="overlay-render-preview">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} data-testid="backdrop-render-preview" />
      <div className="relative bg-black rounded-lg shadow-2xl max-w-3xl w-[92vw] max-h-[90vh] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2 bg-slate-900 text-slate-200">
          <span className="text-[12px] font-mono truncate">{t("studioRenderKo:forhaandsvisning")}</span>
          <button
            onClick={onClose}
            className="text-[12px] px-2 py-0.5 rounded hover:bg-slate-700"
            data-testid="btn-close-preview"
          >
            Lukk
          </button>
        </div>
        <video
          src={url}
          controls
          autoPlay
          className="w-full max-h-[80vh] bg-black"
          data-testid="video-render-preview"
        />
      </div>
    </div>
  );
}
