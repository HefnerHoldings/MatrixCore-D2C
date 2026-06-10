// Task #484 — Workflow-list (iPaaS-motor).
//
// Listevisning over alle visuelle workflows. Klikk på en rad åpner bygger-en.
// «Ny workflow»-knapp lager en tom graf og navigerer til bygger-en.

import { useMemo } from "react";
import { HubTabs, AUTOMATISERING_HUB_TABS } from "../shared/HubTabs";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, Card, StatusPill, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { ErrorBanner, LoadingPanel, AdminEmptyState, describeError } from "../shared/_states";
import { apiRequest } from "@/lib/queryClient";
import type { Workflow } from "@shared/schema";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet ?? ACCENTS.cyan;

interface ListResponse { workflows: Workflow[] }

function relTime(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return "—";
  const diff = Date.now() - d.getTime();
  const s = Math.round(diff / 1000);
  if (s < 60) return `${s}s siden`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m siden`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}t siden`;
  return `${Math.round(h / 24)}d siden`;
}

export default function Workflows() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const qc = useQueryClient();

  const list = useQuery<ListResponse>({
    queryKey: ["/api/admin/workflows"],
  });

  const createEmpty = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/workflows", {
        name: t("workflows.nyWorkflow", { newDatetoLocaleDateS: new Date().toLocaleDateString("nb-NO") }),
        description: null,
        graph: {
          nodes: [
            {
              id: "trigger-1",
              type: "trigger",
              position: { x: 80, y: 120 },
              data: { label: "Manuell trigger", subtype: "manual" },
            },
          ],
          edges: [],
        },
      });
      return (await res.json()) as { workflow: Workflow };
    },
    onSuccess: ({ workflow }) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/workflows"] });
      setLocation(`/admin/matrixcore/workflows-bygger?id=${workflow.id}`);
    },
  });

  const rows = list.data?.workflows ?? [];
  const stats = useMemo(() => {
    const total = rows.length;
    const active = rows.filter((r) => r.isActive).length;
    return { total, active, paused: total - active };
  }, [rows]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Workflows"]}
      pageTitle="Workflows"
      pageSubtitle={"Visuell workflow-builder (iPaaS-motor) — bygg automatiseringer på tvers av connectorer."}
      nav={matrixcoreNav("workflows")}
      accent={accent}
    >
      <HubTabs activeId="workflows" tabs={AUTOMATISERING_HUB_TABS} />
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-[12px] text-stone-600">
            <span data-testid="text-workflow-stats">
              <strong className="text-stone-900">{stats.total}</strong> totalt ·{" "}
              <span className="text-emerald-700">{stats.active} aktive</span> ·{" "}
              <span className="text-stone-500">{stats.paused} pauset</span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLocation("/admin/matrixcore/workflows-kjoringer")}
              className="text-[12px] border border-stone-300 px-3 py-1.5 hover:bg-stone-50"
              data-testid="btn-open-runs"
            >
              {"Kjøre-historikk"}
            </button>
            <button
              type="button"
              onClick={() => createEmpty.mutate()}
              disabled={createEmpty.isPending}
              className="text-[12px] bg-stone-900 text-white px-3 py-1.5 hover:bg-stone-800 disabled:opacity-50"
              data-testid="btn-new-workflow"
            >
              {createEmpty.isPending ? "Oppretter…" : "+ Ny workflow"}
            </button>
          </div>
        </div>

        <Card title="Workflows">
          {list.isLoading ? (
            <LoadingPanel label={"Laster workflows…"} />
          ) : list.error ? (
            <ErrorBanner detail={describeError(list.error)} onRetry={() => list.refetch()} />
          ) : rows.length === 0 ? (
            <AdminEmptyState />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-stone-500 border-b border-stone-200">
                    <th className="py-2 pr-3 font-normal">Navn</th>
                    <th className="py-2 pr-3 font-normal">Status</th>
                    <th className="py-2 pr-3 font-normal">Versjon</th>
                    <th className="py-2 pr-3 font-normal">Noder</th>
                    <th className="py-2 pr-3 font-normal">Sist endret</th>
                    <th className="py-2 pr-3 font-normal text-right">Handling</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((wf) => {
                    const nodeCount = Array.isArray((wf.graph as { nodes?: unknown[] })?.nodes)
                      ? ((wf.graph as { nodes: unknown[] }).nodes.length)
                      : 0;
                    return (
                      <tr
                        key={wf.id}
                        className="border-b border-stone-100 hover:bg-stone-50 cursor-pointer"
                        onClick={() => setLocation(`/admin/matrixcore/workflows-bygger?id=${wf.id}`)}
                        data-testid={`row-workflow-${wf.id}`}
                      >
                        <td className="py-2 pr-3">
                          <div className="font-medium text-stone-900" data-testid={`text-workflow-name-${wf.id}`}>{wf.name}</div>
                          {wf.description && (
                            <div className="text-stone-500 text-[11px] mt-0.5">{wf.description}</div>
                          )}
                        </td>
                        <td className="py-2 pr-3">
                          <StatusPill tone={wf.isActive ? "ok" : "neutral"}>
                            {wf.isActive ? "Aktiv" : "Pauset"}
                          </StatusPill>
                        </td>
                        <td className="py-2 pr-3 text-stone-600">v{wf.version}</td>
                        <td className="py-2 pr-3 text-stone-600">{nodeCount}</td>
                        <td className="py-2 pr-3 text-stone-500">{relTime(wf.updatedAt)}</td>
                        <td className="py-2 pr-3 text-right">
                          <button
                            type="button"
                            className="text-[11px] border border-stone-300 px-2 py-1 hover:bg-white"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setLocation(`/admin/matrixcore/workflows-bygger?id=${wf.id}`);
                            }}
                            data-testid={`btn-edit-${wf.id}`}
                          >
                            {"Rediger"}
                          </button>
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
    </NerveShell>
  );
}
