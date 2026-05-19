// Task #2489 — Drift-konsoll → Performance-budsjett.
//
// Sett LCP/CLS/INP-budsjett per front, se brudd-statistikk siste 24 t.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, matrixcoreNav } from "../shared/_shell";

const accent = ACCENTS.amber;

interface Budget {
  id: string;
  tenantId: string;
  frontId: string;
  metric: string;
  budgetValue: number;
  violationRate: number;
  windowHours: number;
  alertEnabled: boolean;
}

interface ViolationStat {
  frontId: string;
  metric: string;
  violations: number;
  avgObserved: number;
  budgetValue: number;
}

interface ViolationRow {
  id: string;
  tenantId: string | null;
  frontId: string;
  metric: string;
  observedValue: number;
  budgetValue: number;
  pageUrl: string | null;
  createdAt: string;
}

const METRICS = ["lcp", "cls", "fid", "inp", "ttfb"] as const;

export default function PerformanceBudsjett() {
  const qc = useQueryClient();
  const [tenantId, setTenantId] = useState<string>("");
  const [frontId, setFrontId] = useState<string>("");
  const [metric, setMetric] = useState<string>("lcp");
  const [budgetValue, setBudgetValue] = useState<string>("2500");

  const budgetsQ = useQuery<{ budgets: Budget[]; violations: ViolationStat[]; defaults: Record<string, number> }>({
    queryKey: ["observability-budgets", tenantId],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (tenantId) params.set("tenantId", tenantId);
      const r = await fetch(`/api/admin/observability/performance-budgets?${params}`, { credentials: "include" });
      if (!r.ok) throw new Error("Budsjett-liste feilet");
      return r.json();
    },
    enabled: Boolean(tenantId),
  });

  const rawViolationsQ = useQuery<{ violations: ViolationRow[] }>({
    queryKey: ["observability-violations-raw", tenantId],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (tenantId) params.set("tenantId", tenantId);
      const r = await fetch(`/api/admin/observability/performance-violations?${params}`, { credentials: "include" });
      if (!r.ok) throw new Error("Brudd-liste feilet");
      return r.json();
    },
    enabled: Boolean(tenantId),
  });

  const upsertMut = useMutation({
    mutationFn: async (body: { frontId: string; metric: string; budgetValue: number }) => {
      const r = await fetch(`/api/admin/observability/performance-budgets${tenantId ? `?tenantId=${tenantId}` : ""}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error("Lagring feilet");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["observability-budgets"] }),
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Performance-budsjett"]}
      pageTitle="Performance-budsjett"
      pageSubtitle="Sett Web Vitals-grenser per front og se brudd fra storefront-rapportering."
      nav={matrixcoreNav("perf-budsjett")}
      accent={accent}
      activeHub="matrixcore"
    >
      <Card title="Filter">
        <label className="text-sm">
          <span className="block text-xs opacity-70">Tenant-ID</span>
          <input
            data-testid="input-tenant-id"
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
            placeholder="(velg tenant)"
            className="border rounded px-2 py-1 text-sm w-72"
          />
        </label>
      </Card>

      <div className="mt-4">
        <Card title="Nytt / oppdater budsjett" subtitle="Krever tenant + front-ID. Eksisterende rad oppdateres på (front, metric).">
          <div className="flex flex-wrap gap-3 items-end">
            <label className="text-sm">
              <span className="block text-xs opacity-70">Front-ID</span>
              <input data-testid="input-front-id" value={frontId} onChange={(e) => setFrontId(e.target.value)} className="border rounded px-2 py-1 text-sm w-72" />
            </label>
            <label className="text-sm">
              <span className="block text-xs opacity-70">Metrikk</span>
              <select data-testid="select-metric" value={metric} onChange={(e) => setMetric(e.target.value)} className="border rounded px-2 py-1 text-sm">
                {METRICS.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
              </select>
            </label>
            <label className="text-sm">
              <span className="block text-xs opacity-70">Budsjett-verdi</span>
              <input data-testid="input-budget-value" type="number" step="any" value={budgetValue} onChange={(e) => setBudgetValue(e.target.value)} className="border rounded px-2 py-1 text-sm w-32" />
            </label>
            <button
              data-testid="button-save-budget"
              disabled={!tenantId || !frontId}
              className="px-3 py-1.5 text-sm border rounded disabled:opacity-50"
              onClick={() => upsertMut.mutate({ frontId, metric, budgetValue: Number(budgetValue) })}
            >Lagre</button>
          </div>
        </Card>
      </div>

      <div className="mt-4">
        <Card title={`Aktive budsjetter (${budgetsQ.data?.budgets.length ?? 0})`}>
          {!tenantId && <div className="text-sm opacity-60">Velg en tenant.</div>}
          {tenantId && budgetsQ.data && budgetsQ.data.budgets.length === 0 && (
            <div className="text-sm opacity-60">Ingen budsjetter satt — Web Vitals "good"-defaults brukes ({Object.entries(budgetsQ.data.defaults).map(([k, v]) => `${k.toUpperCase()}=${v}`).join(", ")}).</div>
          )}
          {tenantId && budgetsQ.data && budgetsQ.data.budgets.length > 0 && (
            <table className="w-full text-sm">
              <thead><tr className="text-left opacity-60"><th>Metrikk</th><th>Front</th><th>Budsjett</th><th>Brudd-rate</th><th>Vindu</th><th>Varsel</th></tr></thead>
              <tbody>
                {budgetsQ.data.budgets.map((b) => (
                  <tr key={b.id} data-testid={`row-budget-${b.id}`}>
                    <td className="font-mono">{b.metric.toUpperCase()}</td>
                    <td className="font-mono text-xs">{b.frontId}</td>
                    <td className="text-right tabular-nums">{b.budgetValue}</td>
                    <td className="text-right tabular-nums">{(b.violationRate * 100).toFixed(0)} %</td>
                    <td className="text-right tabular-nums">{b.windowHours} t</td>
                    <td>{b.alertEnabled ? "på" : "av"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <div className="mt-4">
        <Card title="Brudd siste 24 timer (per front × metric)">
          {!tenantId && <div className="text-sm opacity-60">Velg en tenant.</div>}
          {tenantId && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {(budgetsQ.data?.violations ?? []).map((s) => (
                <div key={`${s.frontId}-${s.metric}`} className="border rounded p-2" data-testid={`stat-violation-${s.frontId}-${s.metric}`}>
                  <div className="text-xs opacity-60">{s.metric.toUpperCase()} · {s.frontId}</div>
                  <div className="text-sm font-semibold">{s.violations} brudd</div>
                  <div className="text-xs opacity-70">snitt {s.avgObserved.toFixed(0)} (mål {s.budgetValue})</div>
                </div>
              ))}
              {(budgetsQ.data?.violations.length ?? 0) === 0 && (
                <div className="text-sm opacity-60 col-span-full">Ingen brudd i vinduet.</div>
              )}
            </div>
          )}
        </Card>
      </div>

      <div className="mt-4">
        <Card title="Råe brudd-rader (siste 7 dager, maks 100)">
          {!tenantId && <div className="text-sm opacity-60">Velg en tenant.</div>}
          {tenantId && (
            <table className="w-full text-sm">
              <thead><tr className="text-left opacity-60"><th>Når</th><th>Metrikk</th><th>Front</th><th>Observert</th><th>Budsjett</th><th>Side</th></tr></thead>
              <tbody>
                {(rawViolationsQ.data?.violations ?? []).slice(0, 100).map((v) => (
                  <tr key={v.id} data-testid={`row-violation-${v.id}`}>
                    <td className="font-mono text-xs">{new Date(v.createdAt).toLocaleString("nb-NO")}</td>
                    <td className="font-mono">{v.metric.toUpperCase()}</td>
                    <td className="font-mono text-xs">{v.frontId}</td>
                    <td className="text-right tabular-nums">{v.observedValue.toFixed(0)}</td>
                    <td className="text-right tabular-nums">{v.budgetValue.toFixed(0)}</td>
                    <td className="font-mono text-xs truncate max-w-xs">{v.pageUrl ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
