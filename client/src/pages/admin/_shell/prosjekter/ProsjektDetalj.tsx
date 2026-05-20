// Task #2965 — Prosjekt-detalj-stub. Viser oppgavene i prosjektet som en
// flat liste + "kommer i neste task"-banner. Full kanban/matrix/gantt-
// renderer kommer i påfølgende team-prosjekter-task.
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ACCENTS, NerveShell } from "../shared/_shell";
import { prosjekterNav } from "./_nav";
import { apiRequest } from "@/lib/queryClient";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type ProjectDetail = {
  project: { id: string; name: string; description: string | null; status: string; ownerUserId: string };
  members: { id: string; userId: string; role: string }[];
  tasks: { id: string; title: string; status: string; dueAt: string | null }[];
};

const accent = ACCENTS.amber;

function useProjectIdFromQuery(): string | null {
  if (typeof window === "undefined") return null;
  const p = new URLSearchParams(window.location.search).get("p");
  return p && p.length > 0 ? p : null;
}

export default function ProsjektDetalj() {
  const [, setLocation] = useLocation();
  const projectId = useProjectIdFromQuery();
  const q = useQuery<ProjectDetail>({
    queryKey: ["/api/admin/projects", projectId],
    enabled: !!projectId,
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/admin/projects/${projectId}`);
      return res.json();
    },
  });

  if (!projectId) {
    return (
      <NerveShell
        activeHub="prosjekter"
        brand="Hefner Holdings"
        productName="MATRIX"
        pageCrumbs={["Prosjekter", "Detalj"]}
        pageTitle="Prosjekt"
        pageSubtitle="Mangler prosjekt-id"
        nav={prosjekterNav({ id: "start" })}
        accent={accent}
      >
        <Card className="p-6" data-testid="empty-project-id">
          <p className="text-sm text-slate-600">
            Ingen prosjekt valgt. Gå tilbake til{" "}
            <button
              className="text-amber-700 underline"
              onClick={() => setLocation("/admin/prosjekter")}
              data-testid="button-back-to-list"
            >
              prosjekt-listen
            </button>
            .
          </p>
        </Card>
      </NerveShell>
    );
  }

  const project = q.data?.project;
  const tasks = q.data?.tasks ?? [];

  return (
    <NerveShell
      activeHub="prosjekter"
      brand="Hefner Holdings"
      productName="MATRIX"
      pageCrumbs={["Prosjekter", project?.name ?? "Detalj"]}
      pageTitle={project?.name ?? "Prosjekt"}
      pageSubtitle={project?.description ?? "Prosjekt-detalj (stub)"}
      nav={prosjekterNav({ id: "start" })}
      accent={accent}
      headerActions={
        <Button variant="outline" onClick={() => setLocation("/admin/prosjekter")} data-testid="button-back">
          Tilbake
        </Button>
      }
    >
      <div className="space-y-4" data-testid="page-prosjekt-detalj">
        <Card className="border-amber-200 bg-amber-50 p-4">
          <p className="text-sm text-amber-800">
            <strong>Stub:</strong> Full prosjekt-flate (kanban, matrise, Gantt, kommentarer, vedlegg, dependencies) kommer i påfølgende task.
          </p>
        </Card>

        {q.isLoading && (
          <p className="text-sm text-slate-500" data-testid="status-loading">Laster prosjekt…</p>
        )}
        {q.isError && (
          <p className="text-sm text-rose-600" data-testid="status-error">
            Kunne ikke laste: {(q.error as Error).message}
          </p>
        )}

        {project && (
          <Card className="p-4">
            <h2 className="mb-2 text-sm font-semibold text-slate-700">Oppgaver i prosjektet</h2>
            {tasks.length === 0 ? (
              <p className="text-sm text-slate-500" data-testid="empty-project-tasks">
                Ingen oppgaver enda.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {tasks.map((t) => (
                  <li key={t.id} className="flex items-center justify-between py-2" data-testid={`row-detail-task-${t.id}`}>
                    <span className={`text-sm ${t.status === "done" ? "text-slate-400 line-through" : "text-slate-800"}`}>
                      {t.title}
                    </span>
                    <div className="flex items-center gap-3">
                      {t.dueAt && (
                        <span className="text-xs text-slate-400">
                          {new Date(t.dueAt).toLocaleDateString("nb-NO")}
                        </span>
                      )}
                      <Badge variant="secondary" className="text-[10px]">{t.status}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </NerveShell>
  );
}
