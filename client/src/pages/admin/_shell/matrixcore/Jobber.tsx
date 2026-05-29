// Drift-konsoll → Jobber. Manuell trigger av scheduler-jobber. Hver rad
// viser siste status, varighet, beskrivelse og en "Kjør nå"-knapp. Ved
// kjøring poller vi siste runs-endepunkt slik at output dukker opp uten
// at admin må refreshe.
import { useState } from "react";
import { Link, useSearch } from "wouter";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "../shared/_shell";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.amber;

interface JobRow {
  id: string;
  key: string;
  label: string;
  description: string | null;
  schedule: string | null;
  category: string;
  isEnabled: boolean;
  lastRunAt: string | null;
  lastStatus: string;
  lastDurationMs: number | null;
  lastError: string | null;
  lastOutput: string | null;
}

interface JobRun {
  id: string;
  jobKey: string;
  status: string;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  output: string | null;
  error: string | null;
  triggeredBy: string;
  triggeredByUser: string | null;
}

const STATUS_TONE: Record<string, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  ok: "ok",
  failed: "crit",
  running: "info",
  idle: "neutral",
};
const STATUS_LABEL: Record<string, string> = { ok: "OK", failed: "Feilet", running: "Kjører", idle: "Aldri kjørt" };

function formatDuration(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("nb-NO");
}

export default function Jobber() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const rawSearch = useSearch();
  const kindFromUrl = new URLSearchParams(rawSearch).get("kind") ?? "";
  const [search, setSearch] = useState(kindFromUrl);

  const jobsQ = useQuery({
    queryKey: ["/api/admin/drift-jobs"],
    queryFn: () => fetchJson<{ rows: JobRow[] }>("/api/admin/drift-jobs"),
    refetchInterval: 15_000,
  });

  // Task #1100 — antall butikk-import-jobber i status=failed siste 24t.
  // Drives badge på "store-import.process-pending"-raden slik at superadmin
  // ser feilede import-jobber uten å åpne /admin/matrixcore/store-imports.
  // Telleren går naturlig ned når jobber retries (failed→pending) eller
  // cancelles (failed→cancelled), så den fungerer som "kvittering".
  // Endepunktet er superadmin-only — gating mot rolle hindrer at front-
  // bundne admins får repeterende 403-er i query-cachen.
  const { user } = useAdminMe();
  const isSuperadmin = user?.role === "superadmin" && !user?.frontId;
  const failedImportCountQ = useQuery({
    queryKey: ["/api/admin/store-import/failed-count"],
    queryFn: () =>
      fetchJson<{ count: number; hours: number }>(
        "/api/admin/store-import/failed-count?hours=24",
      ),
    refetchInterval: 30_000,
    enabled: isSuperadmin,
  });
  const failedImportCount = failedImportCountQ.data?.count ?? 0;

  const rows = (jobsQ.data?.rows ?? []).filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return r.label.toLowerCase().includes(q) || r.key.toLowerCase().includes(q) || r.category.toLowerCase().includes(q);
  });

  const grouped = rows.reduce<Record<string, JobRow[]>>((acc, r) => {
    (acc[r.category] ||= []).push(r);
    return acc;
  }, {});

  const runMutation = useMutation({
    mutationFn: async (key: string) => {
      const res = await apiRequest("POST", `/api/admin/drift-jobs/${key}/run`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/drift-jobs"] }),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ key, isEnabled }: { key: string; isEnabled: boolean }) => {
      const res = await apiRequest("PATCH", `/api/admin/drift-jobs/${key}`, { isEnabled });
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/drift-jobs"] }),
  });

  const failedCount = rows.filter((r) => r.lastStatus === "failed").length;
  const runningCount = rows.filter((r) => r.lastStatus === "running").length;
  const okCount = rows.filter((r) => r.lastStatus === "ok").length;

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Jobber"]}
      pageTitle="Jobber"
      pageSubtitle="Trigg scheduler-jobber manuelt og se siste-status. Bruk «Detaljer» for full output."
      nav={matrixcoreNav("jobber")}
      accent={accent}
      activeHub="matrixcore"
      headerActions={
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={"Søk jobber"} className="text-sm border border-slate-200 rounded-md px-3 py-1.5" data-testid="input-search" />
      }
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title={"OK siste kjøring"} className="col-span-3"><div className="text-3xl font-semibold tabular-nums text-emerald-700" data-testid="kpi-ok">{okCount}</div></Card>
        <Card title={"Kjører nå"} className="col-span-3"><div className="text-3xl font-semibold tabular-nums text-blue-700" data-testid="kpi-running">{runningCount}</div></Card>
        <Card title="Feilet" className="col-span-3"><div className="text-3xl font-semibold tabular-nums text-rose-700" data-testid="kpi-failed">{failedCount}</div></Card>
        <Card title="Totalt" className="col-span-3"><div className="text-3xl font-semibold tabular-nums" data-testid="kpi-total">{rows.length}</div></Card>
      </div>

      <div className="mt-5 space-y-4">
        {jobsQ.isLoading && <div className="text-sm text-slate-500" data-testid="text-loading">Laster jobber …</div>}
        {Object.entries(grouped).sort((a, b) => a[0].localeCompare(b[0], "nb")).map(([cat, list]) => (
          <Card key={cat} title={cat.toUpperCase()} subtitle={`${list.length} jobb(er) i denne kategorien`}>
            <div className="overflow-x-auto -mx-4">
              <table className="w-full text-sm">
                <thead className="text-[11px] tracking-wider text-slate-500 uppercase">
                  <tr className="border-b border-slate-200">
                    <th className="text-left px-4 py-2">Navn</th>
                    <th className="text-left px-4 py-2">Plan</th>
                    <th className="text-left px-4 py-2">Status</th>
                    <th className="text-right px-4 py-2">Varighet</th>
                    <th className="text-right px-4 py-2">{"Sist kjørt"}</th>
                    <th className="text-right px-4 py-2">Handlinger</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.key} className="border-b border-slate-100 last:border-0" data-testid={`row-job-${r.key}`}>
                      <td className="px-4 py-2">
                        <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                          <span>{r.label}</span>
                          {r.key === "store-import.process-pending" && failedImportCount > 0 && (
                            <span
                              title={ t("jobber.feiletButikk", { failedImportCount: failedImportCount })}
                              className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[11px] font-semibold rounded-full bg-rose-600 text-white"
                              data-testid={`badge-failed-imports-${r.key}`}
                            >{failedImportCount}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">{r.key}</div>
                      </td>
                      <td className="px-4 py-2 text-[12px] text-slate-600">{r.schedule ?? "—"}</td>
                      <td className="px-4 py-2"><StatusPill tone={STATUS_TONE[r.lastStatus] ?? "neutral"}>{STATUS_LABEL[r.lastStatus] ?? r.lastStatus}</StatusPill></td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatDuration(r.lastDurationMs)}</td>
                      <td className="px-4 py-2 text-right text-[12px] text-slate-600">{formatTime(r.lastRunAt)}</td>
                      <td className="px-4 py-2 text-right">
                        <button
                          onClick={() => runMutation.mutate(r.key)}
                          disabled={!r.isEnabled || runMutation.isPending || r.lastStatus === "running"}
                          className="text-[12px] bg-amber-600 text-white px-2 py-1 rounded hover:bg-amber-700 disabled:opacity-50 mr-2"
                          data-testid={`btn-run-${r.key}`}
                        >{"Kjør nå"}</button>
                        <button
                          onClick={() => setOpenKey(r.key)}
                          className="text-[12px] text-blue-600 hover:underline mr-2"
                          data-testid={`btn-detail-${r.key}`}
                        >Detaljer</button>
                        {r.key === "store-import.process-pending" && (
                          <Link
                            href="/admin/matrixcore/store-imports"
                            className="text-[12px] text-blue-600 hover:underline mr-2"
                            data-testid={`btn-store-imports-${r.key}`}
                          >Se alle import-jobber</Link>
                        )}
                        <button
                          onClick={() => toggleMutation.mutate({ key: r.key, isEnabled: !r.isEnabled })}
                          className={`text-[12px] hover:underline ${r.isEnabled ? "text-rose-600" : "text-emerald-600"}`}
                          data-testid={`btn-toggle-${r.key}`}
                        >{r.isEnabled ? "Slå av" : "Slå på"}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </div>

      {openKey && <JobDetailModal jobKey={openKey} onClose={() => setOpenKey(null)} />}
    </NerveShell>
  );
}

function JobDetailModal({ jobKey, onClose }: { jobKey: string; onClose: () => void }) {
  const runsQ = useQuery({
    queryKey: [`/api/admin/drift-jobs/${jobKey}/runs`],
    queryFn: () => fetchJson<{ rows: JobRun[] }>(`/api/admin/drift-jobs/${jobKey}/runs?limit=20`),
    refetchInterval: 5_000,
  });
  const runs = runsQ.data?.rows ?? [];
  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-6" data-testid={`modal-job-${jobKey}`}>
      <div className="bg-white rounded-lg shadow-2xl w-full max-w-3xl border border-slate-200">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
          <div>
            <div className="text-base font-semibold text-slate-900">Jobb-historikk</div>
            <div className="text-[12px] text-slate-500 font-mono">{jobKey}</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800" data-testid="btn-lukk-modal">Lukk</button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-auto">
          {runs.length === 0 && <div className="text-sm text-slate-500">{"Ingen kjøringer logget."}</div>}
          <div className="space-y-3">
            {runs.map((r) => (
              <div key={r.id} className="border border-slate-200 rounded-md p-3" data-testid={`run-${r.id}`}>
                <div className="flex items-center justify-between">
                  <div className="text-[12px] text-slate-500">{formatTime(r.startedAt)} · {r.triggeredBy}{r.triggeredByUser ? ` (${r.triggeredByUser})` : ""}</div>
                  <StatusPill tone={STATUS_TONE[r.status] ?? "neutral"}>{STATUS_LABEL[r.status] ?? r.status}</StatusPill>
                </div>
                <div className="text-[12px] text-slate-600 mt-1 tabular-nums">Varighet: {formatDuration(r.durationMs)}</div>
                {r.output && <pre className="mt-2 text-[11px] bg-slate-50 border border-slate-100 rounded p-2 whitespace-pre-wrap">{r.output}</pre>}
                {r.error && <pre className="mt-2 text-[11px] bg-rose-50 border border-rose-100 text-rose-700 rounded p-2 whitespace-pre-wrap">{r.error}</pre>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
