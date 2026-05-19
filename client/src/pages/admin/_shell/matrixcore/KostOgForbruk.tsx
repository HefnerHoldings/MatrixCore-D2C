// Task #2489 — Drift-konsoll → Kost & forbruk.
//
// Viser per-tenant kost-summary med graf per modul, modell og over tid.
// Plattform-superadmin ser top-10 dyreste tenants på toppen.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, matrixcoreNav } from "../shared/_shell";

const accent = ACCENTS.amber;

interface CostSummary {
  tenantId: string | null;
  from: string;
  to: string;
  granularity: "day" | "week" | "month";
  totalCostUsd: number;
  totalEvents: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  byPeriod: { period: string; costUsd: number; events: number; inputTokens: number; outputTokens: number }[];
  byModule: { key: string; costUsd: number; events: number; inputTokens: number; outputTokens: number }[];
  byModel: { key: string; costUsd: number; events: number; inputTokens: number; outputTokens: number }[];
  byProvider: { key: string; costUsd: number; events: number }[];
}

interface TopTenants {
  from: string;
  to: string;
  top: Array<{ tenantId: string | null; tenantSlug: string | null; tenantName: string | null; costUsd: number; events: number }>;
}

function fmtUsd(v: number): string {
  return `$${v.toFixed(4)}`;
}
function fmtInt(v: number): string {
  return new Intl.NumberFormat("nb-NO").format(Math.round(v));
}

export default function KostOgForbruk() {
  const [granularity, setGranularity] = useState<"day" | "week" | "month">("day");
  const [days, setDays] = useState<number>(30);
  const [tenantId, setTenantId] = useState<string>("");

  const range = useMemo(() => {
    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
    return { from: from.toISOString(), to: to.toISOString() };
  }, [days]);

  const summaryQ = useQuery<CostSummary>({
    queryKey: ["observability-cost", tenantId, range.from, range.to, granularity],
    queryFn: async () => {
      const params = new URLSearchParams({ from: range.from, to: range.to, granularity });
      if (tenantId) params.set("tenantId", tenantId);
      const r = await fetch(`/api/admin/observability/cost-summary?${params}`, { credentials: "include" });
      if (!r.ok) throw new Error("Kostnads-summary feilet");
      return r.json();
    },
  });

  const schemaQ = useQuery<{ audit: string; aiCost: string }>({
    queryKey: ["observability-audit-schema-versions"],
    queryFn: async () => {
      const r = await fetch(`/api/admin/observability/audit-export/schema-versions`, { credentials: "include" });
      if (!r.ok) throw new Error("Skjema-versjon feilet");
      return r.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const topQ = useQuery<TopTenants>({
    queryKey: ["observability-top", range.from, range.to],
    queryFn: async () => {
      const r = await fetch(`/api/admin/observability/cost-top-tenants?from=${range.from}&to=${range.to}&limit=10`, { credentials: "include" });
      if (!r.ok) throw new Error("Top-tenants feilet");
      return r.json();
    },
    retry: false,
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Kost & forbruk"]}
      pageTitle="Kost & forbruk"
      pageSubtitle="AI-bruk og kost per tenant, modul og modell. Datagrunnlag for SaaS-faktura."
      nav={matrixcoreNav("kost-forbruk")}
      accent={accent}
      activeHub="matrixcore"
    >
      <Card title="Filter">
        <div className="flex flex-wrap gap-3 items-end">
          <label className="text-sm">
            <span className="block text-xs opacity-70">Tenant-ID</span>
            <input
              data-testid="input-tenant-id"
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              placeholder="(min tenant)"
              className="border rounded px-2 py-1 text-sm w-72"
            />
          </label>
          <label className="text-sm">
            <span className="block text-xs opacity-70">Vindu</span>
            <select
              data-testid="select-window"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="border rounded px-2 py-1 text-sm"
            >
              <option value={7}>Siste 7 dager</option>
              <option value={30}>Siste 30 dager</option>
              <option value={90}>Siste 90 dager</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs opacity-70">Granularitet</span>
            <select
              data-testid="select-granularity"
              value={granularity}
              onChange={(e) => setGranularity(e.target.value as "day" | "week" | "month")}
              className="border rounded px-2 py-1 text-sm"
            >
              <option value="day">Dag</option>
              <option value="week">Uke</option>
              <option value="month">Måned</option>
            </select>
          </label>
        </div>
      </Card>

      <div className="mt-4">
        <Card title="Sammendrag">
          {summaryQ.isLoading && <div className="text-sm opacity-70">Laster…</div>}
          {summaryQ.isError && <div className="text-sm text-red-600">{String(summaryQ.error)}</div>}
          {summaryQ.data && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Stat label="Total kost (USD)" value={fmtUsd(summaryQ.data.totalCostUsd)} testId="stat-total-cost" />
              <Stat label="Antall AI-kall"   value={fmtInt(summaryQ.data.totalEvents)}    testId="stat-total-events" />
              <Stat label="Input-tokens"     value={fmtInt(summaryQ.data.totalInputTokens)} testId="stat-input-tokens" />
              <Stat label="Output-tokens"    value={fmtInt(summaryQ.data.totalOutputTokens)} testId="stat-output-tokens" />
            </div>
          )}
        </Card>
      </div>

      <div className="grid md:grid-cols-2 gap-4 mt-4">
        <Card title="Per modul">
          <BarList rows={summaryQ.data?.byModule ?? []} testId="list-by-module" />
        </Card>
        <Card title="Per modell">
          <BarList rows={summaryQ.data?.byModel ?? []} testId="list-by-model" />
        </Card>
      </div>

      <div className="mt-4">
        <Card title={`Over tid (${granularity})`}>
          <PeriodTable rows={summaryQ.data?.byPeriod ?? []} />
        </Card>
      </div>

      {topQ.data && (
        <div className="mt-4">
          <Card title="Top 10 dyreste tenants (cross-tenant)" subtitle="Kun synlig for plattform-superadmin.">
            <table className="w-full text-sm">
              <thead><tr className="text-left opacity-60"><th>Tenant</th><th>Slug</th><th>Kost (USD)</th><th>Kall</th></tr></thead>
              <tbody>
                {topQ.data.top.map((t, i) => (
                  <tr key={t.tenantId ?? `_${i}`} data-testid={`row-top-tenant-${i}`}>
                    <td>{t.tenantName ?? <em className="opacity-50">(ukjent)</em>}</td>
                    <td className="font-mono text-xs">{t.tenantSlug ?? "—"}</td>
                    <td className="text-right">{fmtUsd(t.costUsd)}</td>
                    <td className="text-right">{fmtInt(t.events)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      <div className="mt-4">
        <Card title="Audit-eksport (DPA)">
          <p className="text-sm opacity-80 mb-2">
            Last ned audit-logg eller AI-kost-events. Filtrert på tenant + valgt periode.
          </p>
          <p className="text-xs opacity-60 mb-3">
            CSV passer for regneark og rask gjennomgang. Parquet er kolonnar-format for datavarehus
            (BigQuery, Snowflake, Databricks) og bevarer typer + skjema-versjon.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <a
              data-testid="link-export-audit"
              className="px-3 py-1.5 rounded border text-sm"
              href={`/api/admin/observability/audit-export?kind=audit&format=csv&from=${range.from}&to=${range.to}${tenantId ? `&tenantId=${tenantId}` : ""}`}
            >Last ned audit-CSV</a>
            <a
              data-testid="link-export-audit-parquet"
              className="px-3 py-1.5 rounded border text-sm"
              href={`/api/admin/observability/audit-export?kind=audit&format=parquet&from=${range.from}&to=${range.to}${tenantId ? `&tenantId=${tenantId}` : ""}`}
            >Last ned audit-Parquet</a>
            {schemaQ.data?.audit && (
              <span
                data-testid="text-schema-version-audit"
                className="text-xs opacity-70 font-mono"
                title="Parquet-skjema-versjon for audit-eksport"
              >audit-skjema v{schemaQ.data.audit}</span>
            )}
            <a
              data-testid="link-export-cost"
              className="px-3 py-1.5 rounded border text-sm"
              href={`/api/admin/observability/audit-export?kind=ai_cost&format=csv&from=${range.from}&to=${range.to}${tenantId ? `&tenantId=${tenantId}` : ""}`}
            >Last ned kost-CSV</a>
            <a
              data-testid="link-export-cost-parquet"
              className="px-3 py-1.5 rounded border text-sm"
              href={`/api/admin/observability/audit-export?kind=ai_cost&format=parquet&from=${range.from}&to=${range.to}${tenantId ? `&tenantId=${tenantId}` : ""}`}
            >Last ned kost-Parquet</a>
            {schemaQ.data?.aiCost && (
              <span
                data-testid="text-schema-version-ai-cost"
                className="text-xs opacity-70 font-mono"
                title="Parquet-skjema-versjon for AI-kost-eksport"
              >ai_cost-skjema v{schemaQ.data.aiCost}</span>
            )}
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="border rounded p-3" data-testid={testId}>
      <div className="text-xs opacity-60">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function BarList({ rows, testId }: { rows: { key: string; costUsd: number; events: number }[]; testId?: string }) {
  if (!rows.length) return <div className="text-sm opacity-60">Ingen data.</div>;
  const max = Math.max(...rows.map((r) => r.costUsd), 0.0001);
  return (
    <ul className="space-y-1.5" data-testid={testId}>
      {rows.map((r) => (
        <li key={r.key} className="text-sm" data-testid={`bar-${r.key}`}>
          <div className="flex justify-between">
            <span className="truncate">{r.key}</span>
            <span className="tabular-nums">{fmtUsd(r.costUsd)} · {fmtInt(r.events)}</span>
          </div>
          <div className="h-1.5 rounded bg-zinc-200 overflow-hidden">
            <div className="h-full bg-amber-500" style={{ width: `${Math.max(2, (r.costUsd / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function PeriodTable({ rows }: { rows: { period: string; costUsd: number; events: number; inputTokens: number; outputTokens: number }[] }) {
  if (!rows.length) return <div className="text-sm opacity-60">Ingen data.</div>;
  return (
    <table className="w-full text-sm">
      <thead><tr className="text-left opacity-60"><th>Periode</th><th>Kost</th><th>Kall</th><th>Input</th><th>Output</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.period}>
            <td className="font-mono text-xs">{new Date(r.period).toISOString().slice(0, 10)}</td>
            <td className="text-right tabular-nums">{fmtUsd(r.costUsd)}</td>
            <td className="text-right tabular-nums">{fmtInt(r.events)}</td>
            <td className="text-right tabular-nums">{fmtInt(r.inputTokens)}</td>
            <td className="text-right tabular-nums">{fmtInt(r.outputTokens)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
