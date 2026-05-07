// Task #484 — Run-historikk for workflows.
//
// Viser siste 100 kjøringer på tvers av alle workflows. Klikk på en rad
// åpner en drilldown-drawer som viser per-node input/output/feilmelding.

import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, Card, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { ErrorBanner, LoadingPanel, AdminEmptyState, describeError } from "./_states";
import type { WorkflowRun, WorkflowNodeRun } from "@shared/schema";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet ?? ACCENTS.cyan;

type RunWithName = WorkflowRun & { workflowName?: string | null };

interface RunsResponse { runs: RunWithName[] }
interface RunDetailResponse { run: WorkflowRun; nodeRuns: WorkflowNodeRun[] }

function statusTone(s: string): "ok" | "warn" | "crit" | "info" | "neutral" {
  if (s === "completed" || s === "succeeded" || s === "ok") return "ok";
  if (s === "failed" || s === "error") return "crit";
  if (s === "running") return "info";
  if (s === "skipped") return "neutral";
  return "warn";
}

function statusLabel(s: string): string {
  if (s === "completed") return "OK";
  if (s === "failed") return "Feilet";
  if (s === "running") return t("workflowKjoringer:kjoerer");
  if (s === "skipped") return "Hoppet over";
  return s;
}

function formatTime(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("nb-NO", { hour12: false });
}

function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function safeStringify(v: unknown): string {
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

export default function WorkflowKjoringer() {
  const [location, setLocation] = useLocation();
  const [openRunId, setOpenRunId] = useState<string | null>(null);

  // Les `?run=...` ved første render (drift-konsoll-lenker).
  useEffect(() => {
    const sp = new URLSearchParams(location.split("?")[1] ?? "");
    const r = sp.get("run");
    if (r) setOpenRunId(r);
  }, [location]);

  const list = useQuery<RunsResponse>({
    queryKey: ["/api/admin/workflow-runs"],
    refetchInterval: 15_000,
  });

  const detail = useQuery<RunDetailResponse>({
    queryKey: ["/api/admin/workflow-runs", openRunId],
    enabled: !!openRunId,
  });

  const rows = list.data?.runs ?? [];
  const counts = useMemo(() => ({
    total: rows.length,
    ok: rows.filter((r) => r.status === "completed").length,
    failed: rows.filter((r) => r.status === "failed").length,
  }), [rows]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Workflows", t("workflowKjoringer:kjoeringer")]}
      pageTitle={t("workflowKjoringer:workflowKjoeringer")}
      pageSubtitle={t("workflowKjoringer:historikkOverAlleWorkflowKjoeringer")}
      nav={matrixcoreNav("workflows-kjoringer")}
      accent={accent}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-[12px] text-stone-600" data-testid="text-run-stats">
            <strong className="text-stone-900t("workflowKjoringer:countsTotalStrongKjoeringer") "}
            <span className="text-emerald-700">{counts.ok} OK</span> ·{" "}
            <span className="text-rose-700">{counts.failed} feilet</span>
          </div>
          <button
            type="button"
            onClick={() => setLocation("/admin/matrixcore/workflows")}
            className="text-[12px] border border-stone-300 px-3 py-1.5 hover:bg-stone-50"
            data-testid="btn-back-to-workflows"
          >
            {t("workflowKjoringer:tilbakeTilWorkflows")}
          </button>
        </div>

        <Card title={t("workflowKjoringer:kjoeringer")}>
          {list.isLoading ? (
            <LoadingPanel label={t("workflowKjoringer:lasterKjoeringer")} />
          ) : list.error ? (
            <ErrorBanner detail={describeError(list.error)} onRetry={() => list.refetch()} />
          ) : rows.length === 0 ? (
            <AdminEmptyState pageKey="Workflows" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-stone-500 border-b border-stone-200">
                    <th className="py-2 pr-3 font-normal">Tidspunkt</th>
                    <th className="py-2 pr-3 font-normal">Workflow</th>
                    <th className="py-2 pr-3 font-normal">Status</th>
                    <th className="py-2 pr-3 font-normal">Trigger</th>
                    <th className="py-2 pr-3 font-normal">Noder</th>
                    <th className="py-2 pr-3 font-normal">Varighet</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.id}
                      className="border-b border-stone-100 hover:bg-stone-50 cursor-pointer"
                      onClick={() => setOpenRunId(r.id)}
                      data-testid={`row-run-${r.id}`}
                    >
                      <td className="py-2 pr-3 text-stone-700">{formatTime(r.startedAt)}</td>
                      <td className="py-2 pr-3 text-stone-900">{r.workflowName ?? r.workflowId}</td>
                      <td className="py-2 pr-3">
                        <StatusPill tone={statusTone(r.status)}>{statusLabel(r.status)}</StatusPill>
                      </td>
                      <td className="py-2 pr-3 text-stone-600">{r.triggerSource}</td>
                      <td className="py-2 pr-3 text-stone-600">{r.nodeCount ?? 0}</td>
                      <td className="py-2 pr-3 text-stone-600">{formatDuration(r.durationMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {openRunId && (
        <div
          className="fixed inset-0 z-50 bg-black/30 flex justify-end"
          onClick={() => setOpenRunId(null)}
          data-testid="overlay-run-detail"
        >
          <div
            className="w-full max-w-3xl bg-white border-l border-stone-300 h-full overflow-y-auto p-5"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={t("workflowKjoringer:kjoeringsDetaljer")}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-stone-900">{t("workflowKjoringer:kjoeringsDetaljer")}</h2>
              <button
                type="button"
                onClick={() => setOpenRunId(null)}
                className="text-[12px] border border-stone-300 px-2 py-1 hover:bg-stone-50"
                data-testid="btn-close-run-detail"
              >
                Lukk
              </button>
            </div>

            {detail.isLoading ? (
              <LoadingPanel label={t("workflowKjoringer:lasterDetaljer")} />
            ) : detail.error ? (
              <ErrorBanner detail={describeError(detail.error)} />
            ) : detail.data ? (
              <div className="space-y-4">
                <div className="text-[12px] text-stone-600">
                  <div>Run-ID: <code data-testid="text-run-id">{detail.data.run.id}</code></div>
                  <div>Status: <StatusPill tone={statusTone(detail.data.run.status)}>{statusLabel(detail.data.run.status)}</StatusPill></div>
                  <div>Trigger: {detail.data.run.triggerSource}</div>
                  <div>Varighet: {formatDuration(detail.data.run.durationMs)}</div>
                  {detail.data.run.errorMessage && (
                    <div className="mt-2 p-2 border border-rose-200 bg-rose-50 text-rose-800 font-mono text-[11px] whitespace-pre-wrap">
                      {detail.data.run.errorMessage}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wide text-stone-500 mb-2">
                    Trigger-payload
                  </div>
                  <pre className="text-[11px] font-mono bg-stone-50 border border-stone-200 p-2 max-h-40 overflow-auto whitespace-pre-wrap">
                    {safeStringify(detail.data.run.triggerPayload)}
                  </pre>
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wide text-stone-500 mb-2">
                    Noder ({detail.data.nodeRuns.length})
                  </div>
                  <div className="space-y-2">
                    {detail.data.nodeRuns.map((nr) => (
                      <details
                        key={nr.id}
                        className="border border-stone-200 bg-white"
                        data-testid={`node-run-${nr.nodeId}`}
                      >
                        <summary className="flex items-center justify-between px-3 py-2 cursor-pointer text-[12px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <StatusPill tone={statusTone(nr.status)}>{statusLabel(nr.status)}</StatusPill>
                            <span className="font-medium text-stone-900 truncate">
                              {nr.nodeLabel ?? nr.nodeId}
                            </span>
                            <span className="text-stone-500 text-[11px]">({nr.nodeType})</span>
                          </div>
                          <span className="text-stone-500 text-[11px]">{formatDuration(nr.durationMs)}</span>
                        </summary>
                        <div className="px-3 pb-3 space-y-2">
                          {nr.error && (
                            <div className="p-2 border border-rose-200 bg-rose-50 text-rose-800 font-mono text-[11px] whitespace-pre-wrap">
                              {nr.error}
                            </div>
                          )}
                          <div>
                            <div className="text-[10px] uppercase text-stone-500 mb-1">Inn</div>
                            <pre className="text-[11px] font-mono bg-stone-50 border border-stone-200 p-2 max-h-40 overflow-auto whitespace-pre-wrap">
                              {safeStringify(nr.input)}
                            </pre>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase text-stone-500 mb-1">Ut</div>
                            <pre className="text-[11px] font-mono bg-stone-50 border border-stone-200 p-2 max-h-40 overflow-auto whitespace-pre-wrap">
                              {safeStringify(nr.output)}
                            </pre>
                          </div>
                        </div>
                      </details>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </NerveShell>
  );
}
