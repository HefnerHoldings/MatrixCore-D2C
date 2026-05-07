// Task #1090 — Felles oversikt over butikk-import-jobber på tvers av
// fronter. Erstatter behovet for å åpne provisjonerings-wizarden per
// front når en re-import feiler dagen etter. Lever under matrixCORE →
// Drift-konsoll, og er låst til superadmin via /api/admin/store-import/
// jobs/all (som returnerer 403 for andre roller).
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "./_shell";
import { fetchJson, useFronts } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type {
  StoreImportJob,
  StoreImportProgress,
  StoreImportPlatform,
  StoreImportStatus,
} from "@shared/schema";

import { useTranslation } from "react-i18next";
type SortField = "updatedAt" | "status" | "progress" | "frontName" | "sourceUrl" | "createdAt";
type SortDir = "asc" | "desc";
interface JobsAllResponse {
  rows: StoreImportJob[];
  total: number;
}
const PAGE_SIZE = 25;

const accent = ACCENTS.amber;

const STATUS_OPTIONS: { id: "all" | StoreImportStatus; label: string }[] = [
  { id: "all",       label: t("storeImports:alle") },
  { id: "pending",   label: "Pending" },
  { id: "running",   label: t("storeImports:kjoerer") },
  { id: "succeeded", label: "OK" },
  { id: "failed",    label: "Feilet" },
  { id: "cancelled", label: "Avbrutt" },
];

const STATUS_TONE: Record<StoreImportStatus, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  pending: "warn",
  running: "info",
  succeeded: "ok",
  failed: "crit",
  cancelled: "neutral",
};

const STATUS_LABEL: Record<StoreImportStatus, string> = {
  pending: t("storeImports:iKoe"),
  running: t("storeImports:kjoerer"),
  succeeded: "OK",
  failed: "Feilet",
  cancelled: "Avbrutt",
};

const PLATFORM_LABEL: Record<StoreImportPlatform, string> = {
  woocommerce: "WooCommerce",
  shopify: "Shopify",
};

function formatTime(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("nb-NO");
}

function formatRelative(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const ms = Date.now() - d.getTime();
  if (!Number.isFinite(ms) || ms < 0) return t("storeImports:akkuratNaa");
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec} s siden`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min siden`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} t siden`;
  return `${Math.floor(h / 24)} d siden`;
}

function totalImported(p: StoreImportProgress | null | undefined): number {
  if (!p) return 0;
  return (p.productsImported ?? 0) + (p.customersImported ?? 0) + (p.ordersImported ?? 0) + (p.categoriesImported ?? 0);
}

function totalFailed(p: StoreImportProgress | null | undefined): number {
  if (!p) return 0;
  return (p.productsFailed ?? 0) + (p.customersFailed ?? 0) + (p.ordersFailed ?? 0) + (p.categoriesFailed ?? 0);
}

function expectedTotal(job: StoreImportJob): number | null {
  const snap = job.previewSnapshot;
  if (!snap) return null;
  const scope = job.scope;
  let n = 0;
  if (scope.products) n += snap.products ?? 0;
  if (scope.customers) n += snap.customers ?? 0;
  if (scope.orders) n += snap.orders ?? 0;
  if (scope.categories) n += snap.categories ?? 0;
  return n;
}

function progressLabel(job: StoreImportJob): string {
  const done = totalImported(job.progress);
  const expected = expectedTotal(job);
  if (job.status === "succeeded") return `${done} importert`;
  if (job.status === "failed" || job.status === "cancelled") return `${done} importert`;
  if (expected && expected > 0) {
    const pct = Math.min(100, Math.round((done / expected) * 100));
    return `${done} / ${expected} (${pct}%)`;
  }
  return `${done} importert`;
}

export default function StoreImports() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"all" | StoreImportStatus>("all");
  const [frontFilter, setFrontFilter] = useState<string>("all");
  const [openJob, setOpenJob] = useState<StoreImportJob | null>(null);
  const [searchInput, setSearchInput] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [sortBy, setSortBy] = useState<SortField>("updatedAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState<number>(0);

  // Debounce søkefelt slik at vi ikke fyrer en query per tastetrykk.
  // 300 ms balanserer responsivitet mot last på server-siden.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const toggleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir(field === "updatedAt" || field === "createdAt" || field === "progress" ? "desc" : "asc");
    }
    setPage(0);
  };

  const frontsQ = useFronts();
  const fronts = frontsQ.data ?? [];
  const frontById = useMemo(() => {
    const m = new Map<string, { name: string; slug: string }>();
    for (const f of fronts) m.set(f.id, { name: f.name, slug: f.slug });
    return m;
  }, [fronts]);

  const queryKey = useMemo(
    () => [
      "/api/admin/store-import/jobs/all",
      statusFilter, frontFilter, search, sortBy, sortDir, page,
    ] as const,
    [statusFilter, frontFilter, search, sortBy, sortDir, page],
  );

  const jobsQ = useQuery<JobsAllResponse>({
    queryKey,
    queryFn: () => {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (frontFilter !== "all") params.set("frontId", frontFilter);
      if (search) params.set("search", search);
      params.set("sortBy", sortBy);
      params.set("sortDir", sortDir);
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(page * PAGE_SIZE));
      return fetchJson<JobsAllResponse>(
        `/api/admin/store-import/jobs/all?${params.toString()}`,
      );
    },
    refetchInterval: (q) => {
      const data = q.state.data as JobsAllResponse | undefined;
      const live = (data?.rows ?? []).some((j) => j.status === "running" || j.status === "pending");
      return live ? 5_000 : false;
    },
  });

  const rows = jobsQ.data?.rows ?? [];
  const total = jobsQ.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const fromIdx = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const toIdx = Math.min(total, page * PAGE_SIZE + rows.length);

  const counts = useMemo(() => ({
    pending: rows.filter((r) => r.status === "pending").length,
    running: rows.filter((r) => r.status === "running").length,
    failed: rows.filter((r) => r.status === "failed").length,
    succeeded: rows.filter((r) => r.status === "succeeded").length,
  }), [rows]);

  const retryMutation = useMutation({
    mutationFn: async (id: string) => {
      const r = await apiRequest("POST", `/api/admin/store-import/jobs/${id}/retry`, {});
      return r.json() as Promise<StoreImportJob>;
    },
    onSuccess: (job) => {
      toast({ title: t("storeImports:importenErLagtIKoe"), description: shortFront(job, frontById) });
      qc.invalidateQueries({ queryKey: ["/api/admin/store-import/jobs/all"], exact: false });
    },
    onError: (err) => toast({
      title: "Retry feilet",
      description: err instanceof Error ? err.message : String(err),
      variant: "destructive",
    }),
  });

  const cancelMutation = useMutation({
    mutationFn: async (id: string) => {
      const r = await apiRequest("POST", `/api/admin/store-import/jobs/${id}/cancel`, {});
      return r.json() as Promise<StoreImportJob>;
    },
    onSuccess: (job) => {
      toast({ title: "Import avbrutt", description: shortFront(job, frontById) });
      qc.invalidateQueries({ queryKey: ["/api/admin/store-import/jobs/all"], exact: false });
      setOpenJob((cur) => (cur && cur.id === job.id ? job : cur));
    },
    onError: (err) => toast({
      title: t("storeImports:avbrytFeilet"),
      description: err instanceof Error ? err.message : String(err),
      variant: "destructive",
    }),
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Butikk-importer"]}
      pageTitle="Butikk-importer"
      pageSubtitle={t("storeImports:allePaagaaendeOgHistoriskeImport")}
      nav={matrixcoreNav("store-imports")}
      accent={accent}
      activeHub="matrixcore"
      headerActions={
        <button
          type="button"
          onClick={() => jobsQ.refetch()}
          className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
          data-testid="btn-refresh"
        >
          Oppdater
        </button>
      }
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title={t("storeImports:kjoererNaa")} className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums text-blue-700" data-testid="kpi-running">{counts.running}</div>
        </Card>
        <Card title={t("storeImports:iKoe")} className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums text-amber-700" data-testid="kpi-pending">{counts.pending}</div>
        </Card>
        <Card title="Feilet" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums text-rose-700" data-testid="kpi-failed">{counts.failed}</div>
        </Card>
        <Card title="OK siste" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums text-emerald-700" data-testid="kpi-succeeded">{counts.succeeded}</div>
        </Card>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Statusfilter">
          {STATUS_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => { setStatusFilter(o.id); setPage(0); }}
              className={`text-[12px] px-3 py-1.5 rounded border ${
                statusFilter === o.id
                  ? "bg-amber-600 text-white border-amber-600"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
              data-testid={`filter-status-${o.id}`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t("storeImports:soekPaaKildeUrlEller")}
            className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 w-64"
            data-testid="input-search"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput("")}
              className="text-[11px] text-slate-500 hover:text-slate-800"
              data-testid="btn-clear-search"
            >
              Nullstill
            </button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label htmlFor="filter-front" className="text-[12px] text-slate-500">Front:</label>
          <select
            id="filter-front"
            value={frontFilter}
            onChange={(e) => { setFrontFilter(e.target.value); setPage(0); }}
            className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
            data-testid="filter-front"
          >
            <option value="all">Alle fronter</option>
            {fronts.map((f) => (
              <option key={f.id} value={f.id} data-testid={`filter-front-option-${f.slug}`}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4">
        <Card title="Import-jobber" subtitle={t("storeImports:totalJobbErTotaltEtter", { total: total, fromIdx: fromIdx, toIdx: toIdx })}>
          <div className="overflow-x-auto -mx-4">
            <table className="w-full text-sm">
              <thead className="text-[11px] tracking-wider text-slate-500 uppercase">
                <tr className="border-b border-slate-200">
                  <SortableTh label="Front" field="frontName" sortBy={sortBy} sortDir={sortDir} onClick={toggleSort} />
                  <th className="text-left px-4 py-2">Plattform / kilde</th>
                  <SortableTh label="Status" field="status" sortBy={sortBy} sortDir={sortDir} onClick={toggleSort} />
                  <SortableTh label="Framdrift" field="progress" sortBy={sortBy} sortDir={sortDir} onClick={toggleSort} />
                  <th className="text-right px-4 py-2">Feilede rader</th>
                  <SortableTh label="Sist oppdatert" field="updatedAt" sortBy={sortBy} sortDir={sortDir} onClick={toggleSort} align="right" />
                  <th className="text-right px-4 py-2">Handlinger</th>
                </tr>
              </thead>
              <tbody>
                {jobsQ.isLoading && (
                  <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500" data-testid="text-loading">Laster import-jobber …</td></tr>
                )}
                {!jobsQ.isLoading && jobsQ.isError && (
                  <tr><td colSpan={7} className="px-4 py-6 text-center text-rose-700" data-testid="text-error">
                    {((jobsQ.error as Error)?.message ?? "").includes("403")
                      ? "Tilgang nektet — denne siden krever superadmin uten front-binding."
                      : `Kunne ikke laste import-jobber: ${(jobsQ.error as Error)?.message ?? "ukjent feil"}`}
                  </td></tr>
                )}
                {!jobsQ.isLoading && !jobsQ.isError && rows.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500" data-testid="text-empty">Ingen import-jobber matcher filteret.</td></tr>
                )}
                {rows.map((job) => {
                  const front = frontById.get(job.frontId);
                  const status = job.status as StoreImportStatus;
                  const failed = totalFailed(job.progress);
                  const canRetry = status === "failed";
                  const canCancel = status === "pending" || status === "failed";
                  return (
                    <tr key={job.id} className="border-b border-slate-100 last:border-0" data-testid={`row-job-${job.id}`}>
                      <td className="px-4 py-2">
                        <div className="text-sm font-semibold text-slate-900" data-testid={`text-front-${job.id}`}>
                          {front?.name ?? job.frontId}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">{front?.slug ?? job.frontId}</div>
                      </td>
                      <td className="px-4 py-2 text-[12px] text-slate-700">
                        {PLATFORM_LABEL[job.platform as StoreImportPlatform] ?? job.platform}
                        <div className="text-[10px] text-slate-400 truncate max-w-[200px]" title={job.sourceUrl}>{job.sourceUrl}</div>
                      </td>
                      <td className="px-4 py-2">
                        <span data-testid={`status-${job.id}`}>
                          <StatusPill tone={STATUS_TONE[status] ?? "neutral"}>
                            {STATUS_LABEL[status] ?? status}
                          </StatusPill>
                        </span>
                        {job.errorMessage && (
                          <div className="text-[11px] text-rose-700 mt-1 truncate max-w-[260px]" title={job.errorMessage}>
                            {job.errorMessage}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2 text-[12px] tabular-nums text-slate-700" data-testid={`text-progress-${job.id}`}>
                        {progressLabel(job)}
                        {job.progress?.currentStage && (
                          <div className="text-[10px] text-slate-400 capitalize">{job.progress.currentStage}</div>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums" data-testid={`text-failed-${job.id}`}>
                        {failed > 0
                          ? <span className="text-rose-700 font-semibold">{failed}</span>
                          : <span className="text-slate-400">0</span>}
                      </td>
                      <td className="px-4 py-2 text-right text-[12px] text-slate-600" title={formatTime(job.updatedAt)}>
                        {formatRelative(job.updatedAt)}
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setOpenJob(job)}
                          className="text-[12px] text-blue-600 hover:underline mr-2"
                          data-testid={`btn-detail-${job.id}`}
                        >
                          Detaljer
                        </button>
                        <button
                          type="button"
                          onClick={() => retryMutation.mutate(job.id)}
                          disabled={!canRetry || retryMutation.isPending}
                          className="text-[12px] bg-amber-600 text-white px-2 py-1 rounded hover:bg-amber-700 disabled:opacity-40 mr-2"
                          data-testid={`btn-retry-${job.id}`}
                        >
                          {t("storeImports:proevPaaNytt")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm("Avbryt denne import-jobben? Den kan ikke gjenopptas, men du kan starte en ny import fra wizarden.")) {
                              cancelMutation.mutate(job.id);
                            }
                          }}
                          disabled={!canCancel || cancelMutation.isPending}
                          className="text-[12px] text-rose-700 hover:bg-rose-50 px-2 py-1 rounded disabled:opacity-40"
                          data-testid={`btn-cancel-${job.id}`}
                        >
                          {t("storeImports:avbryt")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between text-[12px] text-slate-600">
            <div data-testid="text-pagination-summary">
              {total === 0 ? "Ingen treff" : `Viser ${fromIdx}–${toIdx} av ${total}`}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0 || jobsQ.isLoading}
                className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40"
                data-testid="btn-page-prev"
              >
                ← Forrige
              </button>
              <span className="tabular-nums" data-testid="text-page-indicator">
                Side {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={page + 1 >= totalPages || jobsQ.isLoading}
                className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40"
                data-testid="btn-page-next"
              >
                Neste →
              </button>
            </div>
          </div>
        </Card>
      </div>

      {openJob && (
        <JobDetailDrawer
          job={openJob}
          frontName={frontById.get(openJob.frontId)?.name ?? openJob.frontId}
          onClose={() => setOpenJob(null)}
        />
      )}
    </NerveShell>
  );
}

function shortFront(job: StoreImportJob, frontById: Map<string, { name: string }>): string {
  return frontById.get(job.frontId)?.name ?? job.frontId;
}

function SortableTh({
  label,
  field,
  sortBy,
  sortDir,
  onClick,
  align = "left",
}: {
  label: string;
  field: SortField;
  sortBy: SortField;
  sortDir: SortDir;
  onClick: (f: SortField) => void;
  align?: "left" | "right";
}) {
  const active = sortBy === field;
  const arrow = !active ? "↕" : sortDir === "asc" ? "↑" : "↓";
  return (
    <th className={`px-4 py-2 ${align === "right" ? "text-right" : "text-left"}`}>
      <button
        type="button"
        onClick={() => onClick(field)}
        className={`inline-flex items-center gap-1 hover:text-slate-800 ${active ? "text-slate-800" : "text-slate-500"}`}
        data-testid={`sort-${field}`}
        aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
      >
        <span>{label}</span>
        <span className={active ? "text-amber-600" : "text-slate-400"}>{arrow}</span>
      </button>
    </th>
  );
}

function JobDetailDrawer({
  job,
  frontName,
  onClose,
}: {
  job: StoreImportJob;
  frontName: string;
  onClose: () => void;
}) {
  const samples = job.failedRowSamples ?? [];
  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-6"
      onClick={onClose}
      data-testid={`modal-job-${job.id}`}
    >
      <div
        className="bg-white rounded-lg shadow-2xl w-full max-w-3xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
          <div>
            <div className="text-base font-semibold text-slate-900">
              {frontName} · {PLATFORM_LABEL[job.platform as StoreImportPlatform] ?? job.platform}
            </div>
            <div className="text-[12px] text-slate-500 font-mono">{job.id}</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800" data-testid="btn-lukk-modal">Lukk</button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-auto space-y-4">
          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <KV label="Status" value={STATUS_LABEL[job.status as StoreImportStatus] ?? job.status} />
            <KV label={t("storeImports:forsoek")} value={String(job.attempts)} />
            <KV label="Startet" value={formatTime(job.startedAt)} />
            <KV label="Ferdig" value={formatTime(job.finishedAt)} />
            <KV label="Opprettet" value={formatTime(job.createdAt)} />
            <KV label="Oppdatert" value={formatTime(job.updatedAt)} />
            <KV label="Kilde" value={job.sourceUrl} />
            <KV label="Scope" value={Object.entries(job.scope).filter(([, v]) => v).map(([k]) => k).join(", ") || "—"} />
          </div>
          {job.summary && (
            <div className="bg-emerald-50 border border-emerald-100 text-emerald-800 rounded p-3 text-[12px]">
              {job.summary}
            </div>
          )}
          {job.errorMessage && (
            <div className="bg-rose-50 border border-rose-100 text-rose-800 rounded p-3 text-[12px] whitespace-pre-wrap">
              {job.errorMessage}
            </div>
          )}
          <ProgressTable progress={job.progress} />
          {samples.length > 0 && (
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-2">
                Feilede rader (eksempel · {samples.length})
              </div>
              <div className="border border-slate-200 rounded divide-y divide-slate-100 max-h-64 overflow-auto">
                {samples.map((s, i) => (
                  <div key={`${s.entity}-${s.externalId}-${i}`} className="px-3 py-2 text-[12px]" data-testid={`row-failed-${i}`}>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded">{s.entity}</span>
                      <span className="font-mono text-[11px] text-slate-600">{s.externalId}</span>
                    </div>
                    <div className="text-rose-700 mt-1">{s.error}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-slate-800 break-all">{value}</div>
    </div>
  );
}

function ProgressTable({ progress }: { progress: StoreImportProgress | null | undefined }) {
  const p = progress ?? null;
  if (!p) return null;
  const rows = [
    { label: t("storeImports:produkter"), ok: p.productsImported, fail: p.productsFailed },
    { label: t("storeImports:kunder"), ok: p.customersImported, fail: p.customersFailed },
    { label: "Ordrer", ok: p.ordersImported, fail: p.ordersFailed },
    { label: "Kategorier", ok: p.categoriesImported, fail: p.categoriesFailed },
  ];
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-2">Framdrift</div>
      <table className="w-full text-[12px] border border-slate-200 rounded">
        <thead className="text-[10px] uppercase tracking-wider text-slate-500 bg-slate-50">
          <tr>
            <th className="text-left px-3 py-1.5">Entitet</th>
            <th className="text-right px-3 py-1.5">Importert</th>
            <th className="text-right px-3 py-1.5">Feilet</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-slate-100">
              <td className="px-3 py-1.5 text-slate-700">{r.label}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{r.ok}</td>
              <td className={`px-3 py-1.5 text-right tabular-nums ${r.fail > 0 ? "text-rose-700 font-semibold" : "text-slate-400"}`}>{r.fail}</td>
            </tr>
          ))}
          {(p.retriesAttempted ?? 0) > 0 && (
            <tr className="border-t border-slate-200 bg-slate-50">
              <td className="px-3 py-1.5 text-slate-600">{t("storeImports:retryForsoek")}</td>
              <td className="px-3 py-1.5 text-right tabular-nums" colSpan={2}>
                {t("storeImports:bergetAvForsoek", { recovered: p.retriesRecovered ?? 0, attempted: p.retriesAttempted ?? 0 })}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
