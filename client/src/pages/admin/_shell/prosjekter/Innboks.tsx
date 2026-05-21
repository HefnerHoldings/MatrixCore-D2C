// Task #2967 — Innboks: auto-genererte tasks ventende på godkjenning.
// Liste med kilde-filter, godkjenn (evt. flytt til prosjekt) og avvis.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell } from "../shared/_shell";
import { prosjekterNav } from "./_nav";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

type InboxTask = {
  id: string;
  title: string;
  description: string | null;
  sourceKind: string;
  sourceRef: string | null;
  sourceMeta: Record<string, unknown> | null;
  priorityUrgent: boolean;
  priorityImportant: boolean;
  createdAt: string;
  labels: string[];
};

type InboxResponse = { tasks: InboxTask[] };
type ProjectsResponse = { projects: Array<{ id: string; name: string }> };

const accent = ACCENTS.amber;

const SOURCE_LABELS: Record<string, string> = {
  helpdesk_sla_breach: "Helpdesk SLA",
  email_action_required: "E-post",
  low_stock: "Lager",
  connector_health: "Koblinger",
  autopilot_review: "Autopilot",
  trending_product: "Trending",
  fraud_alert: "Svindel",
  pm_agent_error: "PM-agent feilet",
  meeting_notes: "Møte",
};

export default function Innboks() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [filter, setFilter] = useState<string>("");

  const inboxQ = useQuery<InboxResponse>({
    queryKey: ["/api/admin/pm-agent/inbox", filter],
    queryFn: async () => {
      const url = filter ? `/api/admin/pm-agent/inbox?source=${encodeURIComponent(filter)}` : "/api/admin/pm-agent/inbox";
      const res = await apiRequest("GET", url);
      return res.json();
    },
    staleTime: 10_000,
  });

  const projectsQ = useQuery<ProjectsResponse>({
    queryKey: ["/api/admin/projects"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/projects")).json(),
    staleTime: 60_000,
  });

  const approveMut = useMutation({
    mutationFn: async (vars: { id: string; projectId: string | null }) => {
      const res = await apiRequest("POST", `/api/admin/pm-agent/inbox/${vars.id}/approve`, {
        projectId: vars.projectId,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/pm-agent/inbox"] });
      toast({ title: "Godkjent" });
    },
    onError: (err: Error) => toast({ title: "Feilet", description: err.message, variant: "destructive" }),
  });

  const rejectMut = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/pm-agent/inbox/${id}/reject`);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/pm-agent/inbox"] });
      toast({ title: "Avvist" });
    },
    onError: (err: Error) => toast({ title: "Feilet", description: err.message, variant: "destructive" }),
  });

  const runSignalsMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/pm-agent/run-signals");
      return res.json();
    },
    onSuccess: (data: { totalCreated: number; totalScanned: number }) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/pm-agent/inbox"] });
      toast({ title: `Signaler kjørt`, description: `${data.totalCreated} nye av ${data.totalScanned} skannet.` });
    },
    onError: (err: Error) => toast({ title: "Feilet", description: err.message, variant: "destructive" }),
  });

  const planMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/pm-agent/plan", { scope: "all" });
      return res.json();
    },
    onSuccess: (data: { plan?: { summary?: string } }) => {
      toast({ title: "Plan klar", description: data.plan?.summary ?? "" });
    },
    onError: (err: Error) => toast({ title: "Plan feilet", description: err.message, variant: "destructive" }),
  });

  const sources = useMemo(() => {
    const set = new Set<string>();
    for (const t of inboxQ.data?.tasks ?? []) set.add(t.sourceKind);
    return Array.from(set).sort();
  }, [inboxQ.data]);

  return (
    <NerveShell
      activeHub="prosjekter"
      brand="Hefner Holdings"
      productName="MATRIX"
      pageCrumbs={["Prosjekter", "Innboks"]}
      pageTitle="Innboks"
      pageSubtitle="Auto-genererte oppgaver fra signaler"
      nav={prosjekterNav({ id: "innboks" })}
      accent={accent}
    >
      <div className="space-y-4" data-testid="page-innboks">
        <Card className="flex flex-wrap items-center gap-3 p-4">
          <Button
            onClick={() => runSignalsMut.mutate()}
            disabled={runSignalsMut.isPending}
            data-testid="button-run-signals"
          >
            Kjør signal-skann
          </Button>
          <Button
            variant="secondary"
            onClick={() => planMut.mutate()}
            disabled={planMut.isPending}
            data-testid="button-plan-week"
          >
            Planlegg uka
          </Button>
          <div className="ml-auto flex items-center gap-2">
            <span className="text-xs text-slate-500">Filtrer kilde:</span>
            <select
              className="rounded border border-slate-300 px-2 py-1 text-sm"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              data-testid="select-source-filter"
            >
              <option value="">Alle</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABELS[s] ?? s}
                </option>
              ))}
            </select>
          </div>
        </Card>

        {inboxQ.isLoading && <p className="text-sm text-slate-500" data-testid="status-loading">Laster innboks…</p>}
        {inboxQ.isError && (
          <p className="text-sm text-rose-600" data-testid="status-error">
            Kunne ikke laste innboks: {(inboxQ.error as Error).message}
          </p>
        )}

        {!inboxQ.isLoading && (inboxQ.data?.tasks ?? []).length === 0 && (
          <Card className="p-8 text-center text-sm text-slate-500" data-testid="empty-inbox">
            Innboksen er tom. Kjør signal-skann eller vent på neste auto-kjøring (hvert 15. minutt).
          </Card>
        )}

        <ul className="space-y-2">
          {(inboxQ.data?.tasks ?? []).map((t) => (
            <li key={t.id} data-testid={`row-inbox-${t.id}`}>
              <Card className="p-4">
                <div className="flex items-start gap-3">
                  <div className="flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" data-testid={`badge-source-${t.id}`}>
                        {SOURCE_LABELS[t.sourceKind] ?? t.sourceKind}
                      </Badge>
                      {t.priorityUrgent && <Badge className="bg-rose-100 text-rose-700">Haster</Badge>}
                      {t.priorityImportant && <Badge className="bg-indigo-100 text-indigo-700">Viktig</Badge>}
                      <span className="text-xs text-slate-400">
                        {new Date(t.createdAt).toLocaleString("nb-NO")}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-slate-800" data-testid={`text-title-${t.id}`}>
                      {t.title}
                    </p>
                    {t.description && (
                      <p className="mt-1 text-sm text-slate-600">{t.description.slice(0, 300)}</p>
                    )}
                    {t.sourceRef && (
                      <p className="mt-1 font-mono text-[10px] text-slate-400" data-testid={`text-ref-${t.id}`}>
                        ref: {t.sourceRef}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <select
                      defaultValue=""
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                      onChange={(e) => {
                        const projectId = e.target.value || null;
                        approveMut.mutate({ id: t.id, projectId });
                      }}
                      data-testid={`select-project-${t.id}`}
                    >
                      <option value="">Godkjenn (mine oppgaver)</option>
                      {(projectsQ.data?.projects ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          → {p.name}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => rejectMut.mutate(t.id)}
                      data-testid={`button-reject-${t.id}`}
                    >
                      Avvis
                    </Button>
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </div>
    </NerveShell>
  );
}
