// Task #3016 — AI-helpdesk-agent dashboard.
// Task #3024 — Utvidet med CSAT-delta (agent vs menneske), kost-per-sak
// fra `helpdesk_agent_runs.cost_ore` aggregert pr. ticket, budsjett-brudd-
// indikator og budsjett-skjema (terskel + vindu + min-tickets).
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.amber;

interface Dashboard {
  enabled: boolean;
  windowDays: number;
  totalRuns: number;
  deflectedRuns: number;
  deflectionRate: number;
  averageCostOre: number;
  averageLatencyMs: number;
  totalCostOre: number;
  costPerDeflectedOre: number | null;
  decisions: Array<{ decision: string; count: number }>;
  hitlPending: number;
  hitlApprovedLast7d: number;
  hitlRejectedLast7d: number;
  topKbGaps: Array<{ query: string; occurrences: number; lastSeenAt: string }>;
  csatAfterAgentAverage: number | null;
  csatAfterAgentResponses: number;
  csatAfterHumanAverage: number | null;
  csatAfterHumanResponses: number;
  csatDelta: number | null;
  averageCostPerTicketOre: number;
  ticketsHandled: number;
  budget: {
    enabled: boolean;
    costPerTicketThresholdOre: number;
    windowDays: number;
    minTicketsForAlert: number;
    breached: boolean;
    overspendOre: number;
  } | null;
}

interface Budget {
  enabled: boolean;
  costPerTicketThresholdOre: number;
  windowDays: number;
  minTicketsForAlert: number;
  updatedAt: string | null;
}

function formatOre(ore: number | null | undefined): string {
  if (ore == null) return "—";
  return `${(ore / 100).toFixed(2)} kr`;
}

function formatPercent(v: number): string {
  return `${(v * 100).toFixed(1)} %`;
}

export default function HelpdeskAgent() {
  const { data, isLoading } = useQuery<Dashboard>({
    queryKey: ["/api/admin/helpdesk-agent/dashboard"],
    queryFn: () => fetchJson<Dashboard>("/api/admin/helpdesk-agent/dashboard?days=7"),
    refetchInterval: 30_000,
  });

  return (
    <NerveShell accent={accent} nav={nettbutikkNav} title="AI-helpdesk-agent" subtitle="Deflection, kost og KB-gap">
      <div className="space-y-4">
        {isLoading && <Card><div className="p-4 text-sm text-zinc-400">Laster …</div></Card>}
        {data && !data.enabled && (
          <Card>
            <div className="p-4 text-sm text-amber-300" data-testid="text-agent-disabled">
              AI-helpdesk-agenten er ikke skrudd på for denne tenanten. Aktiver via funksjons-brytere → `helpdesk_agent`.
            </div>
          </Card>
        )}
        {data && (
          <>
            {data.budget?.breached && (
              <Card>
                <div className="p-4 text-sm text-red-300 border border-red-900/60 bg-red-950/30 rounded"
                     data-testid="alert-budget-breached">
                  Budsjett-brudd: snitt-kost {formatOre(data.averageCostPerTicketOre)} / sak
                  overskrider terskel {formatOre(data.budget.costPerTicketThresholdOre)}
                  (over med {formatOre(data.budget.overspendOre)} / sak).
                </div>
              </Card>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Stat label="Deflection-rate" value={formatPercent(data.deflectionRate)} testId="stat-deflection" />
              <Stat label="Saker (vindu)" value={String(data.totalRuns)} testId="stat-runs" />
              <Stat label="Kost / sak" value={formatOre(data.averageCostPerTicketOre)} testId="stat-cost-per-ticket" />
              <Stat label="Snitt latency" value={`${data.averageLatencyMs} ms`} testId="stat-latency" />
              <Stat label="HITL pending" value={String(data.hitlPending)} testId="stat-hitl-pending" />
              <Stat label="HITL godkjent (7d)" value={String(data.hitlApprovedLast7d)} testId="stat-hitl-ok" />
              <Stat label="HITL avvist (7d)" value={String(data.hitlRejectedLast7d)} testId="stat-hitl-no" />
              <Stat
                label={`CSAT agent (${data.csatAfterAgentResponses})`}
                value={data.csatAfterAgentAverage != null ? data.csatAfterAgentAverage.toFixed(2) : "—"}
                testId="stat-csat-agent"
              />
              <Stat
                label={`CSAT menneske (${data.csatAfterHumanResponses})`}
                value={data.csatAfterHumanAverage != null ? data.csatAfterHumanAverage.toFixed(2) : "—"}
                testId="stat-csat-human"
              />
              <Stat
                label="CSAT-delta"
                value={data.csatDelta != null ? data.csatDelta.toFixed(2) : "—"}
                testId="stat-csat-delta"
              />
              <Stat label="Tickets håndtert" value={String(data.ticketsHandled)} testId="stat-tickets-handled" />
              <Stat label="Total LLM-kost" value={formatOre(data.totalCostOre)} testId="stat-cost-total" />
            </div>

            <BudgetForm />

            <Card>
              <div className="p-4">
                <h2 className="text-sm font-semibold text-zinc-200 mb-2">Beslutninger</h2>
                <table className="w-full text-sm">
                  <thead className="text-xs text-zinc-400">
                    <tr><th className="text-left py-1">Type</th><th className="text-right">Antall</th></tr>
                  </thead>
                  <tbody>
                    {data.decisions.map((d) => (
                      <tr key={d.decision} className="border-t border-zinc-800">
                        <td className="py-1" data-testid={`row-decision-${d.decision}`}>{d.decision}</td>
                        <td className="text-right">{d.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card>
              <div className="p-4">
                <h2 className="text-sm font-semibold text-zinc-200 mb-2">KB-gap (mest etterspurte spørsmål uten svar)</h2>
                {data.topKbGaps.length === 0 ? (
                  <div className="text-sm text-zinc-500">Ingen KB-gap registrert i denne perioden.</div>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {data.topKbGaps.map((g) => (
                      <li key={g.query} className="flex justify-between border-b border-zinc-800 py-1"
                          data-testid={`row-kbgap-${g.query.slice(0, 20)}`}>
                        <span className="text-zinc-200">{g.query}</span>
                        <span className="text-zinc-400">{g.occurrences} forekomster</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          </>
        )}
      </div>
    </NerveShell>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <Card>
      <div className="p-3">
        <div className="text-xs text-zinc-400">{label}</div>
        <div className="text-xl font-semibold text-zinc-100" data-testid={testId}>{value}</div>
      </div>
    </Card>
  );
}

// Task #3024 — Budsjett-skjema. Tenant-admin setter terskel for kost-per-
// sak (i kr), vindu (dager) og min-tickets før Driftsko-alarm utløses.
function BudgetForm() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading } = useQuery<Budget>({
    queryKey: ["/api/admin/helpdesk-agent/budget"],
    queryFn: () => fetchJson<Budget>("/api/admin/helpdesk-agent/budget"),
  });
  const [form, setForm] = useState<{ enabled: boolean; thresholdKr: string; windowDays: string; minTickets: string }>({
    enabled: true, thresholdKr: "5.00", windowDays: "7", minTickets: "20",
  });
  useEffect(() => {
    if (data) {
      setForm({
        enabled: data.enabled,
        thresholdKr: (data.costPerTicketThresholdOre / 100).toFixed(2),
        windowDays: String(data.windowDays),
        minTickets: String(data.minTicketsForAlert),
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: async () => {
      const ore = Math.round(parseFloat(form.thresholdKr.replace(",", ".")) * 100);
      return fetchJson<Budget>("/api/admin/helpdesk-agent/budget", {
        method: "PUT",
        body: JSON.stringify({
          enabled: form.enabled,
          costPerTicketThresholdOre: Number.isFinite(ore) ? ore : 500,
          windowDays: parseInt(form.windowDays, 10) || 7,
          minTicketsForAlert: parseInt(form.minTickets, 10) || 20,
        }),
      });
    },
    onSuccess: () => {
      toast({ title: "Budsjett lagret" });
      qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk-agent/budget"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk-agent/dashboard"] });
    },
    onError: (err) => toast({ title: "Kunne ikke lagre", description: String(err), variant: "destructive" }),
  });

  return (
    <Card>
      <div className="p-4 space-y-3">
        <h2 className="text-sm font-semibold text-zinc-200">Kost-budsjett</h2>
        <p className="text-xs text-zinc-500">
          Driftsko varsler hvis snitt-kost / sak overskrider terskelen over rullerende vindu — forutsatt minst N saker.
        </p>
        {isLoading ? (
          <div className="text-sm text-zinc-400">Laster …</div>
        ) : (
          <form
            className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
            onSubmit={(e) => { e.preventDefault(); save.mutate(); }}
          >
            <label className="flex items-center gap-2 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
                data-testid="checkbox-budget-enabled"
              />
              Aktiv
            </label>
            <Field label="Terskel (kr / sak)">
              <input
                type="number" step="0.01" min="0"
                value={form.thresholdKr}
                onChange={(e) => setForm((f) => ({ ...f, thresholdKr: e.target.value }))}
                className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100"
                data-testid="input-budget-threshold"
              />
            </Field>
            <Field label="Vindu (dager)">
              <input
                type="number" min="1" max="90"
                value={form.windowDays}
                onChange={(e) => setForm((f) => ({ ...f, windowDays: e.target.value }))}
                className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100"
                data-testid="input-budget-window"
              />
            </Field>
            <Field label="Min saker før alarm">
              <input
                type="number" min="1"
                value={form.minTickets}
                onChange={(e) => setForm((f) => ({ ...f, minTickets: e.target.value }))}
                className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100"
                data-testid="input-budget-min-tickets"
              />
            </Field>
            <div className="md:col-span-4">
              <button
                type="submit"
                disabled={save.isPending}
                className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 text-sm font-medium disabled:opacity-50"
                data-testid="button-save-budget"
              >
                {save.isPending ? "Lagrer …" : "Lagre budsjett"}
              </button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-zinc-400 mb-1">{label}</div>
      {children}
    </div>
  );
}
