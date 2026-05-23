// Task #2967 — Agent-registry: viser tilgjengelige PM-agenter, hva de
// kan, snitt-kost/-tid + siste 10 kjøringer på tvers.
// Task #3102 — Pause/aktiver-handlinger, helse-prikk basert på siste
// heartbeat (siste kjøring), og logg-panel med siste 50 events.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
    last_run_at?: string | null;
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

type AgentRun = RecentRun & {
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
};

type AgentsResponse = { agents: Agent[]; recent: RecentRun[] };

const accent = ACCENTS.amber;

// Forventet kadence: agenten skal ha minst én kjøring siste 24t for å
// regnes som sunn. Inntil 7d = gult (degradert), eldre = rødt (stoppet).
const HEALTH_GREEN_MS = 24 * 60 * 60 * 1000;
const HEALTH_YELLOW_MS = 7 * 24 * 60 * 60 * 1000;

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

function healthFor(agent: Agent): { tone: "green" | "yellow" | "red" | "gray"; label: string; title: string } {
  if (!agent.enabled) return { tone: "gray", label: "Pauset", title: "Agenten er manuelt pauset" };
  const last = agent.stats.last_run_at ? new Date(agent.stats.last_run_at).getTime() : null;
  if (!last || Number.isNaN(last)) return { tone: "red", label: "Ingen heartbeat", title: "Ingen kjøringer registrert siste 30 dager" };
  const age = Date.now() - last;
  if (age <= HEALTH_GREEN_MS) return { tone: "green", label: "Sunn", title: `Sist kjørt for ${Math.round(age / 60000)} min siden` };
  if (age <= HEALTH_YELLOW_MS) return { tone: "yellow", label: "Degradert", title: `Sist kjørt for ${Math.round(age / 3600000)} t siden` };
  return { tone: "red", label: "Stoppet", title: `Sist kjørt for ${Math.round(age / 86400000)} d siden` };
}

function HealthDot({ tone, title }: { tone: "green" | "yellow" | "red" | "gray"; title: string }) {
  const cls = tone === "green" ? "bg-emerald-500" : tone === "yellow" ? "bg-amber-500" : tone === "red" ? "bg-rose-500" : "bg-slate-300";
  return <span className={`inline-block h-2.5 w-2.5 rounded-full ${cls}`} title={title} aria-label={title} />;
}

function AgentLogModal({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const runsQ = useQuery<{ runs: AgentRun[] }>({
    queryKey: ["/api/admin/pm-agent/agents", slug, "runs"],
    queryFn: async () => (await apiRequest("GET", `/api/admin/pm-agent/agents/${slug}/runs?limit=50`)).json(),
  });
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
      data-testid={`modal-agent-log-${slug}`}
    >
      <div
        className="max-h-[85vh] w-full max-w-3xl overflow-hidden rounded-lg bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div>
            <div className="text-sm font-semibold text-slate-800">Aktivitetslogg — {name}</div>
            <div className="font-mono text-[11px] text-slate-400">{slug}</div>
          </div>
          <button
            className="rounded px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
            onClick={onClose}
            data-testid={`btn-close-log-${slug}`}
          >
            Lukk
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto">
          {runsQ.isLoading && <p className="px-4 py-6 text-sm text-slate-500">Henter logg…</p>}
          {runsQ.isError && (
            <p className="px-4 py-6 text-sm text-rose-600">
              Kunne ikke laste: {(runsQ.error as Error).message}
            </p>
          )}
          {runsQ.isSuccess && runsQ.data.runs.length === 0 && (
            <p className="px-4 py-6 text-sm text-slate-500" data-testid={`empty-log-${slug}`}>
              Ingen hendelser registrert for denne agenten ennå.
            </p>
          )}
          {runsQ.isSuccess && runsQ.data.runs.length > 0 && (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2 text-left">Når</th>
                  <th className="px-3 py-2 text-left">Oppgave</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-right">Tid</th>
                  <th className="px-3 py-2 text-right">Kost</th>
                </tr>
              </thead>
              <tbody>
                {runsQ.data.runs.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100 align-top" data-testid={`log-row-${r.id}`}>
                    <td className="px-3 py-2 text-xs text-slate-500">
                      {new Date(r.created_at).toLocaleString("nb-NO")}
                    </td>
                    <td className="px-3 py-2">
                      <div className="text-slate-800">{r.title}</div>
                      {r.error_message && (
                        <div className="mt-0.5 text-[11px] text-rose-600">{r.error_message}</div>
                      )}
                    </td>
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
                    <td className="px-3 py-2 text-right text-xs">{formatMs(r.duration_ms)}</td>
                    <td className="px-3 py-2 text-right text-xs">{formatOre(r.cost_ore)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Agenter() {
  const qc = useQueryClient();
  const [logFor, setLogFor] = useState<{ slug: string; name: string } | null>(null);

  const agentsQ = useQuery<AgentsResponse>({
    queryKey: ["/api/admin/pm-agent/agents"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/pm-agent/agents")).json(),
    staleTime: 30_000,
  });

  const toggleMut = useMutation({
    mutationFn: async ({ slug, enabled }: { slug: string; enabled: boolean }) =>
      (await apiRequest("PATCH", `/api/admin/pm-agent/agents/${slug}`, { enabled })).json(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/pm-agent/agents"] }),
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

        <div className="flex items-center gap-3 text-[11px] text-slate-500" data-testid="legend-health">
          <span className="font-medium uppercase tracking-wide">Helse:</span>
          <span className="inline-flex items-center gap-1.5"><HealthDot tone="green" title="" /> Sunn (heartbeat &lt; 24t)</span>
          <span className="inline-flex items-center gap-1.5"><HealthDot tone="yellow" title="" /> Degradert (&lt; 7d)</span>
          <span className="inline-flex items-center gap-1.5"><HealthDot tone="red" title="" /> Stoppet</span>
          <span className="inline-flex items-center gap-1.5"><HealthDot tone="gray" title="" /> Pauset</span>
        </div>

        {Object.entries(byCategory).map(([cat, agents]) => (
          <section key={cat} data-testid={`section-cat-${cat}`}>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{cat}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {agents.map((a) => {
                const health = healthFor(a);
                const isToggling = toggleMut.isPending && toggleMut.variables?.slug === a.slug;
                return (
                  <Card key={a.id} className="p-4" data-testid={`card-agent-${a.slug}`}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <HealthDot tone={health.tone} title={health.title} />
                        <span className="font-mono text-xs text-slate-400">{a.slug}</span>
                        <span className="text-[11px] text-slate-500" data-testid={`health-${a.slug}`}>{health.label}</span>
                        {!a.enabled && <Badge variant="secondary">Av</Badge>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => setLogFor({ slug: a.slug, name: a.name })}
                          className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                          data-testid={`btn-log-${a.slug}`}
                        >
                          Logg
                        </button>
                        <button
                          onClick={() => toggleMut.mutate({ slug: a.slug, enabled: !a.enabled })}
                          disabled={isToggling}
                          className={`rounded px-2 py-1 text-[11px] ${a.enabled ? "border border-amber-200 text-amber-700 hover:bg-amber-50" : "border border-emerald-200 text-emerald-700 hover:bg-emerald-50"} disabled:opacity-50`}
                          data-testid={`btn-toggle-${a.slug}`}
                        >
                          {isToggling ? "…" : a.enabled ? "Pause" : "Aktiver"}
                        </button>
                      </div>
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
                    <div className="mt-2 text-[11px] text-slate-400" data-testid={`last-run-${a.slug}`}>
                      Sist kjørt: {a.stats.last_run_at ? new Date(a.stats.last_run_at).toLocaleString("nb-NO") : "aldri"}
                    </div>
                  </Card>
                );
              })}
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

      {logFor && (
        <AgentLogModal slug={logFor.slug} name={logFor.name} onClose={() => setLogFor(null)} />
      )}
    </NerveShell>
  );
}
