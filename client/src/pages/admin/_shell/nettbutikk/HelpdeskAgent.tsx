// Task #3016 — AI-helpdesk-agent dashboard.
import { useQuery } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";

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
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Stat label="Deflection-rate" value={formatPercent(data.deflectionRate)} testId="stat-deflection" />
              <Stat label="Saker (vindu)" value={String(data.totalRuns)} testId="stat-runs" />
              <Stat label="Kost / sak" value={formatOre(data.averageCostOre)} testId="stat-cost" />
              <Stat label="Snitt latency" value={`${data.averageLatencyMs} ms`} testId="stat-latency" />
              <Stat label="HITL pending" value={String(data.hitlPending)} testId="stat-hitl-pending" />
              <Stat label="HITL godkjent (7d)" value={String(data.hitlApprovedLast7d)} testId="stat-hitl-ok" />
              <Stat label="HITL avvist (7d)" value={String(data.hitlRejectedLast7d)} testId="stat-hitl-no" />
              <Stat
                label="CSAT etter agent"
                value={data.csatAfterAgentAverage != null ? data.csatAfterAgentAverage.toFixed(2) : "—"}
                testId="stat-csat"
              />
            </div>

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
