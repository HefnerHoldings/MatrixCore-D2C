// Task #2967 — Agent-registry: viser tilgjengelige PM-agenter, hva de
// kan, snitt-kost/-tid + siste 10 kjøringer på tvers.
import { useQuery } from "@tanstack/react-query";
import { ACCENTS, NerveShell } from "../shared/_shell";
import { prosjekterNav } from "./_nav";
import { apiRequest } from "@/lib/queryClient";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

type Agent = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  category: string;
  enabled: boolean;
  stats: {
    run_count: number;
    avg_cost_ore: number | null;
    avg_duration_ms: number | null;
    success_count: number;
    failure_count: number;
  };
};

type RecentRun = {
  id: string;
  task_id: string;
  capability_slug: string;
  status: string;
  cost_ore: number | null;
  duration_ms: number | null;
  created_at: string;
  title: string;
};

type AgentsResponse = { agents: Agent[]; recent: RecentRun[] };

const accent = ACCENTS.amber;

function formatOre(ore: number | null): string {
  if (ore == null || ore === 0) return "0 øre";
  if (ore < 100) return `${ore} øre`;
  return `${(ore / 100).toFixed(2)} kr`;
}

function formatMs(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export default function Agenter() {
  const agentsQ = useQuery<AgentsResponse>({
    queryKey: ["/api/admin/pm-agent/agents"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/pm-agent/agents")).json(),
    staleTime: 30_000,
  });

  const byCategory = (agentsQ.data?.agents ?? []).reduce<Record<string, Agent[]>>((acc, a) => {
    (acc[a.category] = acc[a.category] ?? []).push(a);
    return acc;
  }, {});

  return (
    <NerveShell
      activeHub="prosjekter"
      brand="Hefner Holdings"
      productName="MATRIX"
      pageCrumbs={["Prosjekter", "Agenter"]}
      pageTitle="Agent-registry"
      pageSubtitle="Hva PM-agenten kan tildele underoppgaver til"
      nav={prosjekterNav({ id: "agenter" })}
      accent={accent}
    >
      <div className="space-y-6" data-testid="page-agenter">
        {agentsQ.isLoading && <p className="text-sm text-slate-500" data-testid="status-loading">Laster agenter…</p>}
        {agentsQ.isError && (
          <p className="text-sm text-rose-600" data-testid="status-error">
            Kunne ikke laste: {(agentsQ.error as Error).message}
          </p>
        )}

        {Object.entries(byCategory).map(([cat, agents]) => (
          <section key={cat} data-testid={`section-cat-${cat}`}>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{cat}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {agents.map((a) => (
                <Card key={a.id} className="p-4" data-testid={`card-agent-${a.slug}`}>
                  <div className="mb-2 flex items-center gap-2">
                    <span className="font-mono text-xs text-slate-400">{a.slug}</span>
                    {!a.enabled && <Badge variant="secondary">Av</Badge>}
                  </div>
                  <h3 className="font-medium text-slate-800">{a.name}</h3>
                  {a.description && <p className="mt-1 text-sm text-slate-600">{a.description}</p>}
                  <dl className="mt-3 grid grid-cols-4 gap-2 text-xs">
                    <div>
                      <dt className="text-slate-400">Kjøringer</dt>
                      <dd className="font-medium" data-testid={`stat-runs-${a.slug}`}>
                        {a.stats.run_count}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Snitt-kost</dt>
                      <dd className="font-medium">{formatOre(a.stats.avg_cost_ore)}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Snitt-tid</dt>
                      <dd className="font-medium">{formatMs(a.stats.avg_duration_ms)}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Suksess</dt>
                      <dd className="font-medium text-emerald-600">
                        {a.stats.success_count}/{a.stats.run_count || 0}
                      </dd>
                    </div>
                  </dl>
                </Card>
              ))}
            </div>
          </section>
        ))}

        <section data-testid="section-recent">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Siste 10 kjøringer
          </h2>
          <Card className="overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2 text-left">Når</th>
                  <th className="px-3 py-2 text-left">Agent</th>
                  <th className="px-3 py-2 text-left">Oppgave</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-right">Kost</th>
                  <th className="px-3 py-2 text-right">Tid</th>
                </tr>
              </thead>
              <tbody>
                {(agentsQ.data?.recent ?? []).map((r) => (
                  <tr key={r.id} className="border-t border-slate-100" data-testid={`row-run-${r.id}`}>
                    <td className="px-3 py-2 text-xs text-slate-500">
                      {new Date(r.created_at).toLocaleString("nb-NO")}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{r.capability_slug}</td>
                    <td className="px-3 py-2">{r.title}</td>
                    <td className="px-3 py-2">
                      <Badge
                        className={
                          r.status === "success"
                            ? "bg-emerald-100 text-emerald-700"
                            : r.status === "failure"
                            ? "bg-rose-100 text-rose-700"
                            : "bg-slate-100 text-slate-700"
                        }
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right text-xs">{formatOre(r.cost_ore)}</td>
                    <td className="px-3 py-2 text-right text-xs">{formatMs(r.duration_ms)}</td>
                  </tr>
                ))}
                {(agentsQ.data?.recent ?? []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-sm text-slate-500" data-testid="empty-runs">
                      Ingen kjøringer enda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </section>
      </div>
    </NerveShell>
  );
}
