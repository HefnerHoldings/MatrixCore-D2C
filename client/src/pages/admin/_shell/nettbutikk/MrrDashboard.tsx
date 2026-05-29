// Task #3142 — MRR-dashboard med Activation/Expansion/Contraction.
// Task #3147 — Plan-drilldown: klikk på plan-rad åpner tidsserieview.
// Task #3157 — Sammenlign to planer side om side i drilldown-viewet.
//
// Standardisert SaaS MRR-view med fire buckets:
//   Existing   — uendret MRR fra forrige periode
//   Activation — nye abonnement
//   Expansion  — oppgraderinger / pris-økning
//   Contraction— nedgraderinger / pauser
//   Churn      — tap fra avsluttede abonnementer
//
// KPI-cards: Total MRR, Vekstrate, ARR, Aktive, Churn Rate, Snitt MRR/kunde, Estimert LTV.
// Stablet søylediagram (Recharts) + drilldown-tabell per plan med CSV-eksport.

import { useState, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  NerveShell,
  nettbutikkNav,
  KpiCard,
  Card,
  ACCENTS,
} from "../shared/_shell";
import { HubTabs, ABO_HUB_TABS } from "../shared/HubTabs";
import {
  useMrrDashboard,
  useMrrPlanDetail,
  useMrrBackfill,
  formatOreAsKr,
  type MrrSeriesRow,
  type MrrPlanRow,
  type MrrBackfillProgress,
  type MrrDataCompleteness,
} from "@/hooks/useAdminApi";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("abo");

const MRR_COLORS = {
  existing:    "#6366F1", // indigo
  activation:  "#10B981", // emerald
  expansion:   "#3B82F6", // blue
  contraction: "#F59E0B", // amber
  churn:       "#EF4444", // red
} as const;

// ---------------------------------------------------------------
// Time-selector (3/6/12 måneder)
// ---------------------------------------------------------------
const TIME_OPTIONS = [
  { label: "3 mnd", value: 3 },
  { label: "6 mnd", value: 6 },
  { label: "12 mnd", value: 12 },
];

function TimeSelector({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex rounded-md border border-slate-200 overflow-hidden" data-testid="time-selector-mrr">
      {TIME_OPTIONS.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          data-testid={`btn-time-${o.value}`}
          className={`px-3 py-1.5 text-xs font-medium transition-colors ${
            value === o.value
              ? "bg-blue-600 text-white"
              : "bg-white text-slate-600 hover:bg-slate-50"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------
// Formatter-hjelp
// ---------------------------------------------------------------
function fmtKr(ore: number): string {
  const kr = Math.round(ore / 100);
  if (Math.abs(kr) >= 1_000_000) return `${(kr / 1_000_000).toFixed(1)} MNOK`;
  if (Math.abs(kr) >= 1_000) return `${(kr / 1_000).toFixed(1)}k`;
  return formatOreAsKr(ore);
}

function fmtPct(pct: number): string {
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

// ---------------------------------------------------------------
// Stablet søylediagram
// ---------------------------------------------------------------

// Custom tooltip — viser «Mangler data» for måneder uten snapshot.
function MrrChartTooltip({ active, payload, label }: {
  active?: boolean;
  payload?: Array<{ name: string; value: number; fill: string; payload: { _isMissing?: boolean } }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const isMissing = payload[0]?.payload?._isMissing;
  return (
    <div
      style={{ fontSize: 12, border: "1px solid #e2e8f0", borderRadius: 6, background: "#fff", padding: "8px 12px", boxShadow: "0 2px 8px rgba(0,0,0,.08)" }}
      data-testid="mrr-chart-tooltip"
    >
      <div style={{ fontWeight: 600, color: "#334155", marginBottom: 4 }}>{label}</div>
      {isMissing ? (
        <div style={{ color: "#94a3b8", fontStyle: "italic" }}>
          Mangler snapshot-data for denne måneden — ikke nødvendigvis null-aktivitet
        </div>
      ) : (
        payload.map((p) => (
          <div key={p.name} style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
            <span style={{ color: p.fill }}>{p.name}</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>
              {Math.abs(p.value).toLocaleString("nb-NO")} kr
            </span>
          </div>
        ))
      )}
    </div>
  );
}

// Tegner stiplet grå søyle med «?» for måneder uten data.
function MissingBarShape(props: {
  x?: number;
  y?: number;
  width?: number;
  payload?: { _isMissing?: boolean };
}) {
  const { x = 0, y = 0, width = 0, payload } = props;
  if (!payload?._isMissing || width <= 0) return null;
  const h = 38;
  const bx = x + 2;
  const by = y - h;
  const bw = Math.max(width - 4, 1);
  return (
    <g aria-label="Mangler data">
      <rect
        x={bx}
        y={by}
        width={bw}
        height={h}
        fill="#f8fafc"
        stroke="#94a3b8"
        strokeWidth={1.5}
        strokeDasharray="4 3"
        rx={3}
      />
      <text
        x={bx + bw / 2}
        y={by + h / 2}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={11}
        fill="#94a3b8"
        fontWeight="600"
      >
        ?
      </text>
    </g>
  );
}

function MrrStackedChart({ series, missingMonths }: { series: MrrSeriesRow[]; missingMonths?: string[] }) {
  const { t } = useTranslation();

  const existingKey = t("mrr.existing", "Eksisterende");
  const activationKey = t("mrr.activation", "Aktivering");
  const expansionKey = t("mrr.expansion", "Ekspansjon");
  const contractionKey = t("mrr.contraction", "Kontraksjon");
  const churnKey = t("mrr.churn", "Churn");

  // Slå sammen faktiske måneder og manglende, sorter kronologisk.
  const seriesMap = new Map(series.map((r) => [r.month, r]));
  const allMonthKeys = [
    ...new Set([...series.map((r) => r.month), ...(missingMonths ?? [])]),
  ].sort();

  const data = allMonthKeys.map((month) => {
    const r = seriesMap.get(month);
    return {
      month,
      _isMissing: !r,
      _marker: 0,
      [existingKey]: r ? Math.round(r.existingMrrOre / 100) : 0,
      [activationKey]: r ? Math.round(r.activationMrrOre / 100) : 0,
      [expansionKey]: r ? Math.round(r.expansionMrrOre / 100) : 0,
      [contractionKey]: r ? -Math.round(r.contractionMrrOre / 100) : 0,
      [churnKey]: r ? -Math.round(r.churnMrrOre / 100) : 0,
    };
  });

  return (
    <div data-testid="chart-mrr-stacked" className="w-full">
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data} stackOffset="sign" margin={{ top: 4, right: 8, left: 8, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="month" tick={{ fontSize: 11 }} tickLine={false} />
          <YAxis
            tickFormatter={(v) => `${Math.round(v / 1000)}k`}
            tick={{ fontSize: 11 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip content={<MrrChartTooltip />} />
          <Legend iconSize={10} wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey={existingKey} stackId="a" fill={MRR_COLORS.existing} radius={[0, 0, 0, 0]} />
          <Bar dataKey={activationKey} stackId="a" fill={MRR_COLORS.activation} />
          <Bar dataKey={expansionKey} stackId="a" fill={MRR_COLORS.expansion} />
          <Bar dataKey={contractionKey} stackId="a" fill={MRR_COLORS.contraction} />
          <Bar dataKey={churnKey} stackId="a" fill={MRR_COLORS.churn} radius={[0, 0, 0, 0]} />
          {/* Stiplet plassholder for måneder uten snapshot-data */}
          <Bar
            dataKey="_marker"
            stackId="missing"
            fill="transparent"
            shape={<MissingBarShape />}
            legendType="none"
            tooltipType="none"
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------
// CSV-eksport
// ---------------------------------------------------------------
function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function exportPlansCsv(plans: MrrPlanRow[], months: number) {
  const headers = ["Plan", "Aktive abo", "MRR (kr)", "Aktivering (kr)", "Ekspansjon (kr)", "Kontraksjon (kr)", "Churn (kr)", "Dato"];
  const rows = plans.map((p) => [
    p.planName,
    p.activeCount,
    Math.round(p.mrrOre / 100),
    Math.round(p.activationMrrOre / 100),
    Math.round(p.expansionMrrOre / 100),
    Math.round(p.contractionMrrOre / 100),
    Math.round(p.churnMrrOre / 100),
    p.date,
  ].map(csvEscape).join(","));
  const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `mrr-per-plan-${months}mnd-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportSeriesCsv(series: MrrSeriesRow[]) {
  const headers = ["Måned", "Eksisterende (kr)", "Aktivering (kr)", "Ekspansjon (kr)", "Kontraksjon (kr)", "Churn (kr)", "Netto (kr)", "Aktive abo"];
  const rows = series.map((r) => [
    r.month,
    Math.round(r.existingMrrOre / 100),
    Math.round(r.activationMrrOre / 100),
    Math.round(r.expansionMrrOre / 100),
    Math.round(r.contractionMrrOre / 100),
    Math.round(r.churnMrrOre / 100),
    Math.round(r.netMrrOre / 100),
    r.activeCount,
  ].map(csvEscape).join(","));
  const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `mrr-series-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportPlanDetailCsv(planName: string, series: MrrSeriesRow[]) {
  const headers = ["Måned", "Aktivering (kr)", "Ekspansjon (kr)", "Kontraksjon (kr)", "Churn (kr)", "Netto (kr)", "Aktive abo"];
  const rows = series.map((r) => [
    r.month,
    Math.round(r.activationMrrOre / 100),
    Math.round(r.expansionMrrOre / 100),
    Math.round(r.contractionMrrOre / 100),
    Math.round(r.churnMrrOre / 100),
    Math.round(r.netMrrOre / 100),
    r.activeCount,
  ].map(csvEscape).join(","));
  const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `mrr-plan-${planName.replace(/\s+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------
// Datadeknings-advarsel
// ---------------------------------------------------------------
function DataCompletenessWarning({
  completeness,
  onBackfill,
  isBackfilling,
}: {
  completeness: MrrDataCompleteness;
  onBackfill: () => void;
  isBackfilling: boolean;
}) {
  if (completeness.isComplete) return null;

  const { missingMonths, coveredMonths, requestedMonths } = completeness;
  const allMissing = coveredMonths === 0;

  return (
    <div
      data-testid="mrr-completeness-warning"
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${
        allMissing
          ? "border-red-200 bg-red-50 text-red-800"
          : "border-amber-200 bg-amber-50 text-amber-800"
      }`}
    >
      {/* Ikon */}
      <svg
        className={`mt-0.5 shrink-0 ${allMissing ? "text-red-500" : "text-amber-500"}`}
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM0 8a8 8 0 1116 0A8 8 0 010 8zm8-3.5a.75.75 0 01.75.75v3a.75.75 0 01-1.5 0v-3A.75.75 0 018 4.5zm0 6.5a1 1 0 110-2 1 1 0 010 2z"
          fill="currentColor"
        />
      </svg>

      {/* Tekst */}
      <div className="flex-1 min-w-0">
        {allMissing ? (
          <span className="font-medium">Ingen historiske data — dataene er ikke tilgjengelige.</span>
        ) : (
          <>
            <span className="font-medium">
              Ufullstendig historikk — {coveredMonths} av {requestedMonths} måneder har data.
            </span>
            {" "}
            <span>
              Manglende måneder:{" "}
              <span className="font-mono text-xs" data-testid="text-missing-months">
                {missingMonths.join(", ")}
              </span>
              . Tomme søyler betyr manglende snapshot, ikke nødvendigvis null-aktivitet.
            </span>
          </>
        )}
      </div>

      {/* Backfill-knapp */}
      <button
        onClick={onBackfill}
        disabled={isBackfilling}
        data-testid="btn-backfill-missing"
        className={`shrink-0 rounded px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
          allMissing
            ? "bg-red-100 hover:bg-red-200 text-red-800"
            : "bg-amber-100 hover:bg-amber-200 text-amber-800"
        }`}
      >
        {isBackfilling ? "Kjører…" : "Fyll inn manglende data"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------
// Empty-state komponent
// ---------------------------------------------------------------
function EmptyState({
  isFillingData,
  progress,
}: {
  isFillingData?: boolean;
  progress?: MrrBackfillProgress | null;
}) {
  if (isFillingData) {
    const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center" data-testid="mrr-filling-state">
        <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
        <div className="text-slate-700 font-medium mb-1">Fyller historiske data…</div>
        {progress ? (
          <>
            <div
              className="text-blue-600 text-sm font-semibold mb-3"
              data-testid="text-backfill-months-progress"
            >
              {progress.done} av {progress.total} måneder ferdig
            </div>
            <div className="w-56 h-2 bg-slate-100 rounded-full overflow-hidden" data-testid="progressbar-backfill">
              <div
                className="h-full bg-blue-500 rounded-full transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </>
        ) : (
          <div className="text-slate-500 text-sm max-w-sm">
            Bygger MRR-snapshot for de siste 12 månedene. Dette tar vanligvis noen sekunder.
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center" data-testid="mrr-empty-state">
      <div className="text-4xl mb-3">📊</div>
      <div className="text-slate-700 font-medium mb-1">Ingen MRR-data ennå</div>
      <div className="text-slate-500 text-sm max-w-sm">
        Daglig snapshot-jobben kjører automatisk og samler MRR-bevegelse fra aktive abonnementer.
        Data vil vises etter første kjøring.
      </div>
    </div>
  );
}

// ---------------------------------------------------------------
// Sammenlignings-linjediagram (Task #3157)
// Viser netto MRR for to planer i ulike farger.
// ---------------------------------------------------------------
const COMPARE_COLORS = ["#6366F1", "#F59E0B"] as const;

function CompareNetMrrChart({
  plan1Name,
  plan1Series,
  plan2Name,
  plan2Series,
}: {
  plan1Name: string;
  plan1Series: MrrSeriesRow[];
  plan2Name: string;
  plan2Series: MrrSeriesRow[];
}) {
  const allMonths = [...new Set([
    ...plan1Series.map((r) => r.month),
    ...plan2Series.map((r) => r.month),
  ])].sort();

  const map1 = new Map(plan1Series.map((r) => [r.month, r]));
  const map2 = new Map(plan2Series.map((r) => [r.month, r]));

  const chartData = allMonths.map((month) => ({
    month,
    [plan1Name]: map1.has(month) ? Math.round(map1.get(month)!.netMrrOre / 100) : null,
    [plan2Name]: map2.has(month) ? Math.round(map2.get(month)!.netMrrOre / 100) : null,
  }));

  return (
    <div data-testid="chart-compare-net-mrr" className="w-full">
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="month" tick={{ fontSize: 10 }} tickLine={false} />
          <YAxis
            tickFormatter={(v) => `${Math.round(v / 1000)}k`}
            tick={{ fontSize: 10 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            formatter={(value: number, name: string) => [
              `${value >= 0 ? "" : "−"}${Math.abs(value).toLocaleString("nb-NO")} kr`,
              name,
            ]}
            contentStyle={{ fontSize: 11, border: "1px solid #e2e8f0", borderRadius: 6 }}
          />
          <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
          <Line
            type="monotone"
            dataKey={plan1Name}
            stroke={COMPARE_COLORS[0]}
            strokeWidth={2}
            dot={{ r: 3 }}
            activeDot={{ r: 5 }}
            connectNulls
          />
          <Line
            type="monotone"
            dataKey={plan2Name}
            stroke={COMPARE_COLORS[1]}
            strokeWidth={2}
            dot={{ r: 3 }}
            activeDot={{ r: 5 }}
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------
// Breakdown-tabell for én plan (brukt i fane-visning)
// ---------------------------------------------------------------
function PlanBreakdownTable({
  series,
  testIdPrefix,
}: {
  series: MrrSeriesRow[];
  testIdPrefix: string;
}) {
  if (series.length === 0) {
    return (
      <div className="py-8 text-center text-slate-400 text-xs" data-testid={`${testIdPrefix}-empty`}>
        Ingen data tilgjengelig.
      </div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs" data-testid={`${testIdPrefix}-table`}>
        <thead>
          <tr className="border-b border-slate-100 text-slate-400">
            <th className="text-left py-2 font-medium">Måned</th>
            <th className="text-right py-2 font-medium text-emerald-600">Aktivering</th>
            <th className="text-right py-2 font-medium text-blue-600">Ekspansjon</th>
            <th className="text-right py-2 font-medium text-amber-600">Kontraksjon</th>
            <th className="text-right py-2 font-medium text-red-600">Churn</th>
            <th className="text-right py-2 font-medium">Netto</th>
            <th className="text-right py-2 font-medium">Aktive</th>
          </tr>
        </thead>
        <tbody>
          {series.map((r) => (
            <tr
              key={r.month}
              className="border-b border-slate-50 hover:bg-slate-50 transition-colors"
              data-testid={`${testIdPrefix}-row-${r.month}`}
            >
              <td className="py-2 font-medium text-slate-700">{r.month}</td>
              <td className="text-right py-2 tabular-nums text-emerald-700">
                {r.activationMrrOre > 0 ? `+${fmtKr(r.activationMrrOre)}` : "—"}
              </td>
              <td className="text-right py-2 tabular-nums text-blue-700">
                {r.expansionMrrOre > 0 ? `+${fmtKr(r.expansionMrrOre)}` : "—"}
              </td>
              <td className="text-right py-2 tabular-nums text-amber-700">
                {r.contractionMrrOre > 0 ? `−${fmtKr(r.contractionMrrOre)}` : "—"}
              </td>
              <td className="text-right py-2 tabular-nums text-red-700">
                {r.churnMrrOre > 0 ? `−${fmtKr(r.churnMrrOre)}` : "—"}
              </td>
              <td
                className={`text-right py-2 tabular-nums font-semibold ${r.netMrrOre >= 0 ? "text-emerald-700" : "text-red-700"}`}
                data-testid={`${testIdPrefix}-net-${r.month}`}
              >
                {r.netMrrOre >= 0 ? "+" : "−"}{fmtKr(Math.abs(r.netMrrOre))}
              </td>
              <td className="text-right py-2 tabular-nums text-slate-500">{r.activeCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------
// Plan-detail slideout (Task #3147 + #3157)
// ---------------------------------------------------------------
function PlanDetailSlideout({
  plan,
  allPlans,
  onClose,
}: {
  plan: MrrPlanRow;
  allPlans: MrrPlanRow[];
  onClose: () => void;
}) {
  const { data, isLoading, isError, error } = useMrrPlanDetail(plan.planId, 12);
  const series = data?.series ?? [];

  // Sammenlignings-state (Task #3157)
  const [compareMode, setCompareMode] = useState(false);
  const [comparePlanId, setComparePlanId] = useState<string | null>(null);
  const [compareTab, setCompareTab] = useState<"plan1" | "plan2">("plan1");

  const comparePlan = allPlans.find((p) => p.planId === comparePlanId) ?? null;
  const { data: compareData, isLoading: compareLoading } = useMrrPlanDetail(comparePlanId, 12);
  const compareSeries = compareData?.series ?? [];

  // Nullstill sammenlignings-plan når modus deaktiveres
  const handleToggleCompare = useCallback(() => {
    setCompareMode((prev) => {
      if (prev) {
        setComparePlanId(null);
        setCompareTab("plan1");
      }
      return !prev;
    });
  }, []);

  const otherPlans = allPlans.filter((p) => p.planId !== plan.planId);
  const isComparing = compareMode && comparePlanId !== null && compareSeries.length > 0;

  // Lukk med Escape-tast.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const chartData = series.map((r) => ({
    month: r.month,
    Aktivering: Math.round(r.activationMrrOre / 100),
    Ekspansjon: Math.round(r.expansionMrrOre / 100),
    Kontraksjon: -Math.round(r.contractionMrrOre / 100),
    Churn: -Math.round(r.churnMrrOre / 100),
    Netto: Math.round(r.netMrrOre / 100),
  }));

  const panelWidth = isComparing ? "max-w-3xl" : "max-w-2xl";

  return (
    <>
      {/* Bakgrunn-overlay */}
      <div
        className="fixed inset-0 bg-black/30 z-40 backdrop-blur-[1px]"
        onClick={onClose}
        data-testid="plan-detail-overlay"
        aria-hidden="true"
      />

      {/* Slideout-panel */}
      <div
        className={`fixed right-0 top-0 h-full w-full ${panelWidth} bg-white shadow-2xl z-50 flex flex-col overflow-hidden transition-all duration-200`}
        data-testid="plan-detail-slideout"
        role="dialog"
        aria-modal="true"
        aria-label={`MRR-utvikling: ${plan.planName}`}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-5 border-b border-slate-100 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-slate-400 uppercase tracking-wide mb-0.5">Plan-drilldown</div>
            {isComparing && comparePlan ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ background: COMPARE_COLORS[0] }}
                  />
                  <h2 className="text-base font-semibold text-slate-900" data-testid="plan-detail-title">
                    {plan.planName}
                  </h2>
                </span>
                <span className="text-slate-300 text-sm">vs.</span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ background: COMPARE_COLORS[1] }}
                  />
                  <span className="text-base font-semibold text-slate-900" data-testid="plan-compare-title">
                    {comparePlan.planName}
                  </span>
                </span>
              </div>
            ) : (
              <h2 className="text-lg font-semibold text-slate-900" data-testid="plan-detail-title">
                {plan.planName}
              </h2>
            )}
            {!isComparing && (
              <div className="flex gap-4 mt-1 text-sm text-slate-500">
                <span data-testid="plan-detail-active">{plan.activeCount} aktive abonnementer</span>
                <span>·</span>
                <span data-testid="plan-detail-mrr">MRR: <strong className="text-slate-800">{fmtKr(plan.mrrOre)}</strong></span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 mt-1 shrink-0 ml-3">
            {/* Sammenlign-toggle */}
            {otherPlans.length > 0 && (
              <button
                onClick={handleToggleCompare}
                data-testid="btn-plan-compare-toggle"
                className={`text-xs px-3 py-1.5 rounded border transition-colors ${
                  compareMode
                    ? "bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {compareMode ? "Avslutt sammenligning" : "Sammenlign"}
              </button>
            )}
            {!compareMode && (
              <button
                onClick={() => series.length > 0 && exportPlanDetailCsv(plan.planName, series)}
                disabled={series.length === 0}
                data-testid="btn-plan-detail-export-csv"
                className="text-xs px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Eksporter CSV
              </button>
            )}
            <button
              onClick={onClose}
              data-testid="btn-plan-detail-close"
              className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-colors"
              aria-label="Lukk"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M3 3l10 10M13 3L3 13" />
              </svg>
            </button>
          </div>
        </div>

        {/* Plan-velger for sammenligning */}
        {compareMode && !comparePlanId && (
          <div
            className="px-6 py-4 bg-indigo-50 border-b border-indigo-100 shrink-0"
            data-testid="compare-plan-picker"
          >
            <div className="text-xs font-medium text-indigo-700 mb-2">
              Velg en plan å sammenligne med:
            </div>
            <div className="flex flex-wrap gap-2">
              {otherPlans.map((p) => (
                <button
                  key={p.planId}
                  onClick={() => setComparePlanId(p.planId)}
                  data-testid={`btn-compare-pick-${p.planId}`}
                  className="text-xs px-3 py-1.5 rounded-full border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-100 hover:border-indigo-400 transition-colors font-medium"
                >
                  {p.planName}
                  <span className="ml-1.5 text-indigo-400 font-normal">
                    {fmtKr(p.mrrOre)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Laster sammenlignings-data */}
        {compareMode && comparePlanId && compareLoading && (
          <div
            className="px-6 py-3 bg-indigo-50 border-b border-indigo-100 text-xs text-indigo-500 shrink-0"
            data-testid="compare-loading"
          >
            Henter data for sammenligning…
          </div>
        )}

        {/* Innhold */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {isLoading && (
            <div className="py-12 text-center text-slate-400 text-sm" data-testid="plan-detail-loading">
              Henter data for {plan.planName}…
            </div>
          )}
          {isError && (
            <div className="py-8 text-center text-red-500 text-sm" data-testid="plan-detail-error">
              Feil: {(error as Error).message}
            </div>
          )}
          {!isLoading && !isError && series.length === 0 && (
            <div className="py-12 text-center text-slate-400 text-sm" data-testid="plan-detail-empty">
              Ingen tidsseriedata tilgjengelig for denne planen.
            </div>
          )}

          {!isLoading && !isError && series.length > 0 && (
            <>
              {/* --- SAMMENLIGNINGS-VISNING --- */}
              {isComparing && comparePlan ? (
                <>
                  {/* Sammenlign-nøkkeltall */}
                  <div
                    className="grid grid-cols-2 gap-3"
                    data-testid="compare-kpi-grid"
                  >
                    {[
                      { plan: plan, color: COMPARE_COLORS[0], tid: "compare-kpi-plan1" },
                      { plan: comparePlan, color: COMPARE_COLORS[1], tid: "compare-kpi-plan2" },
                    ].map(({ plan: p, color, tid }) => (
                      <div
                        key={p.planId}
                        className="rounded-lg border border-slate-100 bg-slate-50 px-4 py-3"
                        data-testid={tid}
                      >
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: color }} />
                          <span className="text-xs font-medium text-slate-700 truncate">{p.planName}</span>
                        </div>
                        <div className="text-lg font-bold text-slate-900 tabular-nums">{fmtKr(p.mrrOre)}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{p.activeCount} aktive abo</div>
                      </div>
                    ))}
                  </div>

                  {/* Kombinert netto-MRR linjediagram */}
                  <div>
                    <div className="text-sm font-medium text-slate-700 mb-3">
                      Netto MRR-utvikling — sammenligning
                    </div>
                    <CompareNetMrrChart
                      plan1Name={plan.planName}
                      plan1Series={series}
                      plan2Name={comparePlan.planName}
                      plan2Series={compareSeries}
                    />
                  </div>

                  {/* Breakdown-tabeller i faner */}
                  <div>
                    <div className="text-sm font-medium text-slate-700 mb-3">Månedlig fordeling</div>
                    {/* Faner */}
                    <div
                      className="flex gap-1 mb-4 border-b border-slate-100"
                      data-testid="compare-breakdown-tabs"
                    >
                      {[
                        { key: "plan1" as const, label: plan.planName, color: COMPARE_COLORS[0] },
                        { key: "plan2" as const, label: comparePlan.planName, color: COMPARE_COLORS[1] },
                      ].map(({ key, label, color }) => (
                        <button
                          key={key}
                          onClick={() => setCompareTab(key)}
                          data-testid={`tab-compare-${key}`}
                          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors ${
                            compareTab === key
                              ? "border-current text-slate-800"
                              : "border-transparent text-slate-400 hover:text-slate-600"
                          }`}
                          style={compareTab === key ? { color } : undefined}
                        >
                          <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: color }} />
                          {label}
                        </button>
                      ))}
                    </div>
                    {compareTab === "plan1" ? (
                      <PlanBreakdownTable
                        series={series}
                        testIdPrefix="plan-detail"
                      />
                    ) : (
                      <PlanBreakdownTable
                        series={compareSeries}
                        testIdPrefix="plan-compare"
                      />
                    )}
                  </div>
                </>
              ) : (
                <>
                  {/* --- ENKELT-PLAN-VISNING (original) --- */}
                  {/* Linjediagram */}
                  <div>
                    <div className="text-sm font-medium text-slate-700 mb-3">MRR-bevegelse siste 12 måneder</div>
                    <div data-testid="chart-plan-detail-line" className="w-full">
                      <ResponsiveContainer width="100%" height={220}>
                        <LineChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                          <XAxis dataKey="month" tick={{ fontSize: 10 }} tickLine={false} />
                          <YAxis
                            tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                            tick={{ fontSize: 10 }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            formatter={(value: number, name: string) => [
                              `${value >= 0 ? "" : "−"}${Math.abs(value).toLocaleString("nb-NO")} kr`,
                              name,
                            ]}
                            contentStyle={{ fontSize: 11, border: "1px solid #e2e8f0", borderRadius: 6 }}
                          />
                          <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
                          <Line type="monotone" dataKey="Netto" stroke="#6366F1" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                          <Line type="monotone" dataKey="Aktivering" stroke={MRR_COLORS.activation} strokeWidth={1.5} dot={false} strokeDasharray="4 2" />
                          <Line type="monotone" dataKey="Ekspansjon" stroke={MRR_COLORS.expansion} strokeWidth={1.5} dot={false} strokeDasharray="4 2" />
                          <Line type="monotone" dataKey="Kontraksjon" stroke={MRR_COLORS.contraction} strokeWidth={1.5} dot={false} strokeDasharray="4 2" />
                          <Line type="monotone" dataKey="Churn" stroke={MRR_COLORS.churn} strokeWidth={1.5} dot={false} strokeDasharray="4 2" />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Breakdown-tabell per måned */}
                  <div>
                    <div className="text-sm font-medium text-slate-700 mb-3">Månedlig fordeling</div>
                    <PlanBreakdownTable series={series} testIdPrefix="plan-detail" />
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------
// Sparkline — inline SVG, ingen axes/legend
// ---------------------------------------------------------------
function PlanSparkline({ data }: { data: number[] }) {
  if (!data || data.length < 2) {
    return <span className="text-slate-200 text-xs select-none">—</span>;
  }

  const W = 64;
  const H = 24;
  const PAD = 2;

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;

  const pts = data
    .map((v, i) => {
      const x = PAD + (i / (data.length - 1)) * (W - PAD * 2);
      const y = PAD + (1 - (v - min) / range) * (H - PAD * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const isPositive = data[data.length - 1] >= data[0];
  const color = isPositive ? "#10B981" : "#EF4444";

  return (
    <svg
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden="true"
      className="overflow-visible"
    >
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ---------------------------------------------------------------
// Drilldown-tabell per plan
// ---------------------------------------------------------------
function PlanTable({
  plans,
  months,
  onSelectPlan,
}: {
  plans: MrrPlanRow[];
  months: number;
  onSelectPlan: (plan: MrrPlanRow) => void;
}) {
  const { t } = useTranslation();

  if (plans.length === 0) {
    return (
      <div className="text-sm text-slate-400 py-6 text-center" data-testid="mrr-plan-table-empty">
        Ingen per-plan-data tilgjengelig. Snapshot-jobben trenger aktive abonnenter fordelt på planer.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="mrr-plan-table">
        <thead>
          <tr className="border-b border-slate-100 text-slate-500 text-xs">
            <th className="text-left py-2 font-medium">{t("mrr.plan", "Plan")}</th>
            <th className="text-right py-2 font-medium">{t("mrr.activeAbo", "Aktive")}</th>
            <th className="text-right py-2 font-medium">MRR</th>
            <th className="text-right py-2 font-medium text-emerald-600">{t("mrr.activation", "Aktivering")}</th>
            <th className="text-right py-2 font-medium text-blue-600">{t("mrr.expansion", "Ekspansjon")}</th>
            <th className="text-right py-2 font-medium text-amber-600">{t("mrr.contraction", "Kontraksjon")}</th>
            <th className="text-right py-2 font-medium text-red-600">{t("mrr.churn", "Churn")}</th>
            <th className="text-center py-2 font-medium text-slate-400" title="Netto MRR-trend siste 8 måneder">Trend</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {plans.map((p) => (
            <tr
              key={p.planId}
              className="border-b border-slate-50 hover:bg-blue-50 cursor-pointer transition-colors group"
              data-testid={`row-plan-${p.planId}`}
              onClick={() => onSelectPlan(p)}
            >
              <td className="py-2.5 font-medium text-slate-800 group-hover:text-blue-700" data-testid={`text-plan-name-${p.planId}`}>
                {p.planName}
              </td>
              <td className="text-right py-2.5 tabular-nums text-slate-600" data-testid={`text-plan-active-${p.planId}`}>{p.activeCount}</td>
              <td className="text-right py-2.5 tabular-nums font-semibold text-slate-800" data-testid={`text-plan-mrr-${p.planId}`}>{fmtKr(p.mrrOre)}</td>
              <td className="text-right py-2.5 tabular-nums text-emerald-700" data-testid={`text-plan-activation-${p.planId}`}>{p.activationMrrOre > 0 ? `+${fmtKr(p.activationMrrOre)}` : "—"}</td>
              <td className="text-right py-2.5 tabular-nums text-blue-700" data-testid={`text-plan-expansion-${p.planId}`}>{p.expansionMrrOre > 0 ? `+${fmtKr(p.expansionMrrOre)}` : "—"}</td>
              <td className="text-right py-2.5 tabular-nums text-amber-700" data-testid={`text-plan-contraction-${p.planId}`}>{p.contractionMrrOre > 0 ? `−${fmtKr(p.contractionMrrOre)}` : "—"}</td>
              <td className="text-right py-2.5 tabular-nums text-red-700" data-testid={`text-plan-churn-${p.planId}`}>{p.churnMrrOre > 0 ? `−${fmtKr(p.churnMrrOre)}` : "—"}</td>
              <td className="text-center py-2.5" data-testid={`sparkline-plan-${p.planId}`}>
                <PlanSparkline data={p.sparkline ?? []} />
              </td>
              <td className="pl-2 py-2.5 text-slate-300 group-hover:text-blue-400 text-xs" aria-hidden="true">→</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-between pt-3">
        <span className="text-xs text-slate-400">Klikk på en rad for å se tidsserieview</span>
        <button
          onClick={() => exportPlansCsv(plans, months)}
          data-testid="btn-export-plans-csv"
          className="text-xs text-blue-600 hover:text-blue-700 underline-offset-2 hover:underline"
        >
          Last ned per plan (CSV)
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------
// Månedlig serie-tabell (kompakt)
// ---------------------------------------------------------------
function SeriesTable({
  series,
  missingMonths,
}: {
  series: MrrSeriesRow[];
  missingMonths?: Set<string>;
}) {
  const { t } = useTranslation();

  // Bygg en komplett liste av alle måneder i visningen, inkl. manglende.
  const allMonths = missingMonths && missingMonths.size > 0
    ? (() => {
        const covered = series.map((r) => r.month);
        const missing = Array.from(missingMonths);
        return [...new Set([...covered, ...missing])].sort();
      })()
    : series.map((r) => r.month);

  const seriesMap = new Map(series.map((r) => [r.month, r]));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="mrr-series-table">
        <thead>
          <tr className="border-b border-slate-100 text-slate-500 text-xs">
            <th className="text-left py-2 font-medium">{t("mrr.month", "Måned")}</th>
            <th className="text-right py-2 font-medium text-indigo-600">{t("mrr.existing", "Eksisterende")}</th>
            <th className="text-right py-2 font-medium text-emerald-600">{t("mrr.activation", "Aktivering")}</th>
            <th className="text-right py-2 font-medium text-blue-600">{t("mrr.expansion", "Ekspansjon")}</th>
            <th className="text-right py-2 font-medium text-amber-600">{t("mrr.contraction", "Kontraksjon")}</th>
            <th className="text-right py-2 font-medium text-red-600">{t("mrr.churn", "Churn")}</th>
            <th className="text-right py-2 font-medium">{t("mrr.net", "Netto")}</th>
          </tr>
        </thead>
        <tbody>
          {allMonths.map((month) => {
            const r = seriesMap.get(month);
            const isMissing = !r;
            if (isMissing) {
              return (
                <tr
                  key={month}
                  className="border-b border-slate-50 bg-slate-50/80"
                  data-testid={`row-series-missing-${month}`}
                >
                  <td className="py-2 font-medium text-slate-400 flex items-center gap-1.5">
                    <span
                      className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-600 shrink-0"
                      title="Ingen snapshot-data for denne måneden"
                      aria-label="Mangler data"
                    >
                      <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
                        <circle cx="4" cy="4" r="3" stroke="currentColor" strokeWidth="1.2" />
                        <line x1="4" y1="2.2" x2="4" y2="4.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                        <circle cx="4" cy="5.8" r="0.5" fill="currentColor" />
                      </svg>
                    </span>
                    {month}
                  </td>
                  <td className="text-right py-2 text-slate-300 text-xs italic" colSpan={6} data-testid={`text-series-no-data-${month}`}>
                    Ingen data
                  </td>
                </tr>
              );
            }
            return (
              <tr key={r.month} className="border-b border-slate-50 hover:bg-slate-50 transition-colors" data-testid={`row-series-${r.month}`}>
                <td className="py-2 font-medium text-slate-700">{r.month}</td>
                <td className="text-right py-2 tabular-nums text-indigo-700">{r.existingMrrOre > 0 ? fmtKr(r.existingMrrOre) : "—"}</td>
                <td className="text-right py-2 tabular-nums text-emerald-700">{r.activationMrrOre > 0 ? `+${fmtKr(r.activationMrrOre)}` : "—"}</td>
                <td className="text-right py-2 tabular-nums text-blue-700">{r.expansionMrrOre > 0 ? `+${fmtKr(r.expansionMrrOre)}` : "—"}</td>
                <td className="text-right py-2 tabular-nums text-amber-700">{r.contractionMrrOre > 0 ? `−${fmtKr(r.contractionMrrOre)}` : "—"}</td>
                <td className="text-right py-2 tabular-nums text-red-700">{r.churnMrrOre > 0 ? `−${fmtKr(r.churnMrrOre)}` : "—"}</td>
                <td className={`text-right py-2 tabular-nums font-semibold ${r.netMrrOre >= 0 ? "text-emerald-700" : "text-red-700"}`} data-testid={`text-net-mrr-${r.month}`}>
                  {r.netMrrOre >= 0 ? "+" : "−"}{fmtKr(Math.abs(r.netMrrOre))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------
// Hoved-komponent
// ---------------------------------------------------------------
export default function MrrDashboard() {
  const { t } = useTranslation();
  const [months, setMonths] = useState(12);
  const [selectedPlan, setSelectedPlan] = useState<MrrPlanRow | null>(null);
  const [backfillMsg, setBackfillMsg] = useState<string | null>(null);

  const { data, isLoading, isError, error } = useMrrDashboard(months);
  const backfill = useMrrBackfill();

  // Task #3155 — Auto-backfill når dashboardet er tomt.
  // Kjøres én gang per mount (ref-guard) når data er ferdig lastet og tom.
  // Idempotent: serveren re-skriver eksisterende snapshots uten bieffekter.
  const autoBackfillFiredRef = useRef(false);
  useEffect(() => {
    if (autoBackfillFiredRef.current) return;
    if (isLoading || isError) return;
    const series = data?.series ?? [];
    if (series.length > 0) return;
    autoBackfillFiredRef.current = true;
    backfill.mutateAsync({ months }).catch(() => {
      // Feil logges stille — brukeren kan klikke "Kjør backfill" manuelt.
    });
  }, [isLoading, isError, data, months, backfill]);

  const handleExportSeries = useCallback(() => {
    if (data?.series) exportSeriesCsv(data.series);
  }, [data]);

  const handleBackfill = useCallback(async () => {
    setBackfillMsg(null);
    try {
      const result = await backfill.mutateAsync({ months });
      setBackfillMsg(
        result.snapshotsFailed === 0
          ? `${result.snapshotsWritten} snapshots skrevet`
          : `${result.snapshotsWritten} skrevet, ${result.snapshotsFailed} feilet`,
      );
    } catch (err) {
      setBackfillMsg(err instanceof Error ? err.message : "Backfill feilet");
    }
  }, [backfill, months]);

  // Fjern tilbakemelding etter 5 sekunder.
  useEffect(() => {
    if (!backfillMsg) return;
    const id = setTimeout(() => setBackfillMsg(null), 5000);
    return () => clearTimeout(id);
  }, [backfillMsg]);

  const kpis = data?.kpis;
  const series = data?.series ?? [];
  const plans = data?.plans ?? [];
  const hasData = series.length > 0;
  const completeness = data?.dataCompleteness;
  const missingMonthsSet = new Set(completeness?.missingMonths ?? []);

  return (
    <>
    <NerveShell
      brand="MatrixCORE"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Abonnementer", "MRR-dashboard"]}
      pageTitle="MRR-dashboard"
      pageSubtitle="Activation / Expansion / Contraction / Churn per måned"
      nav={nav}
      accent={accent}
      activeHub="nettbutikk"
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <TimeSelector value={months} onChange={setMonths} />
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleBackfill}
                disabled={backfill.isPending}
                data-testid="btn-mrr-backfill"
                className="text-xs px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                Kjør backfill
              </button>
              {backfill.isPending && (
                <span
                  data-testid="text-backfill-starting"
                  className="text-xs text-slate-400 truncate max-w-[160px]"
                >
                  {backfill.progress
                    ? `${backfill.progress.done}/${backfill.progress.total} mnd`
                    : "Starter…"}
                </span>
              )}
              {backfillMsg && !backfill.isPending && (
                <span
                  data-testid="text-backfill-result"
                  className={`text-xs truncate max-w-[160px] ${backfillMsg.includes("feilet") ? "text-red-600" : "text-emerald-600"}`}
                >
                  {backfillMsg}
                </span>
              )}
            </div>
            {backfill.isPending && (
              <div
                className="w-full min-w-[120px] h-1.5 bg-slate-100 rounded-full overflow-hidden"
                data-testid="progressbar-backfill-header"
              >
                <div
                  className="h-full bg-blue-500 rounded-full transition-all duration-300"
                  style={{
                    width:
                      backfill.progress && backfill.progress.total > 0
                        ? `${Math.round((backfill.progress.done / backfill.progress.total) * 100)}%`
                        : "5%",
                  }}
                />
              </div>
            )}
          </div>
          {hasData && (
            <button
              onClick={handleExportSeries}
              data-testid="btn-export-series-csv"
              className="text-xs px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Eksporter CSV
            </button>
          )}
        </div>
      }
    >
      <HubTabs activeId="abo-mrr" tabs={ABO_HUB_TABS} />

      {/* Datadeknings-advarsel */}
      {!isLoading && !isError && completeness && !completeness.isComplete && (
        <DataCompletenessWarning
          completeness={completeness}
          onBackfill={handleBackfill}
          isBackfilling={backfill.isPending}
        />
      )}

      {/* KPI-cards */}
      <div className="grid grid-cols-4 gap-4" data-testid="mrr-kpi-grid">
        <KpiCard
          accent={accent}
          label="Total MRR"
          value={kpis ? fmtKr(kpis.totalMrrOre) : "—"}
          sub={t("mrr.kpiMrrSub", "NOK månedlig (aktive)")}
          delta={kpis ? fmtPct(kpis.growthRatePct) + " vekst" : "henter…"}
          deltaTone={kpis && kpis.growthRatePct >= 0 ? "up" : "down"}
          icon="$"
          testId="kpi-total-mrr"
        />
        <KpiCard
          accent={accent}
          label="ARR"
          value={kpis ? fmtKr(kpis.arrOre) : "—"}
          sub={t("mrr.kpiArrSub", "Annualisert (MRR × 12)")}
          delta={kpis ? `${kpis.activeSubscribers} aktive abo` : "henter…"}
          deltaTone="up"
          icon="∑"
          testId="kpi-arr"
        />
        <KpiCard
          accent={accent}
          label={t("mrr.kpiChurnRate", "Churn Rate")}
          value={kpis ? `${kpis.churnRatePct.toFixed(1)}%` : "—"}
          sub={t("mrr.kpiChurnSub", "MRR-churn (siste periode)")}
          delta={kpis ? `${kpis.activeSubscribers} abonnenter` : "henter…"}
          deltaTone={kpis && kpis.churnRatePct > 5 ? "down" : "flat"}
          icon="↘"
          testId="kpi-churn-rate"
        />
        <KpiCard
          accent={accent}
          label={t("mrr.kpiLtv", "Estimert LTV")}
          value={kpis && kpis.estimatedLtvOre > 0 ? fmtKr(kpis.estimatedLtvOre) : "—"}
          sub={t("mrr.kpiLtvSub", "Snitt MRR / Churn Rate")}
          delta={kpis ? `Snitt ${fmtKr(kpis.avgMrrPerCustomerOre)} / kunde` : "henter…"}
          deltaTone="flat"
          icon="⟳"
          testId="kpi-ltv"
        />
      </div>

      {/* Ekstra KPIs rad 2 */}
      <div className="grid grid-cols-3 gap-4">
        <KpiCard
          accent={ACCENTS.emerald}
          label={t("mrr.kpiActive", "Aktive abonnenter")}
          value={kpis ? String(kpis.activeSubscribers) : "—"}
          sub={t("mrr.kpiActiveSub", "Betalende pr. i dag")}
          delta=""
          deltaTone="up"
          icon="◉"
          testId="kpi-active-subscribers"
        />
        <KpiCard
          accent={ACCENTS.blue}
          label={t("mrr.kpiAvgMrr", "Snitt MRR/kunde")}
          value={kpis ? fmtKr(kpis.avgMrrPerCustomerOre) : "—"}
          sub={t("mrr.kpiAvgMrrSub", "Gjennomsnittlig månedlig inntekt")}
          delta=""
          deltaTone="flat"
          icon="≈"
          testId="kpi-avg-mrr"
        />
        <KpiCard
          accent={ACCENTS.blue}
          label={t("mrr.kpiGrowth", "MRR Vekstrate")}
          value={kpis ? fmtPct(kpis.growthRatePct) : "—"}
          sub={t("mrr.kpiGrowthSub", "Endring fra forrige snapshot")}
          delta=""
          deltaTone={kpis && kpis.growthRatePct >= 0 ? "up" : "down"}
          icon="↑"
          testId="kpi-growth-rate"
        />
      </div>

      {/* Stablet søylediagram */}
      <Card
        title={t("mrr.chartTitle", "MRR-bevegelse per måned")}
        subtitle={t("mrr.chartSub", "Stablet: Eksisterende / Aktivering / Ekspansjon / Kontraksjon / Churn")}
        action={
          <div className="flex gap-3 text-[11px] flex-wrap">
            {Object.entries(MRR_COLORS).map(([key, color]) => (
              <span key={key} className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: color }} />
                <span className="text-slate-500 capitalize">
                  {key === "existing" ? "Eksisterende"
                    : key === "activation" ? "Aktivering"
                    : key === "expansion" ? "Ekspansjon"
                    : key === "contraction" ? "Kontraksjon"
                    : "Churn"}
                </span>
              </span>
            ))}
          </div>
        }
      >
        {isLoading && (
          <div className="py-10 text-center text-slate-400 text-sm" data-testid="mrr-chart-loading">
            Henter MRR-data…
          </div>
        )}
        {isError && (
          <div className="py-8 text-center text-red-500 text-sm" data-testid="mrr-chart-error">
            Feil: {(error as Error).message}
          </div>
        )}
        {!isLoading && !isError && !hasData && (
          <EmptyState isFillingData={backfill.isPending} progress={backfill.progress} />
        )}
        {!isLoading && !isError && hasData && (
          <MrrStackedChart series={series} missingMonths={completeness?.missingMonths} />
        )}
      </Card>

      {/* Månedlig tabell */}
      {hasData && (
        <Card
          title={t("mrr.seriesTableTitle", "Månedlig MRR-bevegelse")}
          subtitle={t("mrr.seriesTableSub", "Alle beløp i NOK")}
          action={
            <button
              onClick={handleExportSeries}
              data-testid="btn-export-series-csv-2"
              className="text-xs text-blue-600 hover:underline"
            >
              Last ned CSV
            </button>
          }
        >
          <SeriesTable series={series} missingMonths={missingMonthsSet} />
        </Card>
      )}

      {/* Drilldown per plan */}
      <Card
        title={t("mrr.plansTitle", "MRR per abo-plan")}
        subtitle={t("mrr.plansSub", "Klikk på en rad for å se tidsserieview for den planen")}
      >
        {isLoading && (
          <div className="py-6 text-center text-slate-400 text-sm" data-testid="mrr-plans-loading">
            Henter plan-data…
          </div>
        )}
        {!isLoading && (
          <PlanTable
            plans={plans}
            months={months}
            onSelectPlan={setSelectedPlan}
          />
        )}
      </Card>
    </NerveShell>

    {/* Plan-detail slideout */}
    {selectedPlan && (
      <PlanDetailSlideout
        plan={selectedPlan}
        allPlans={plans}
        onClose={() => setSelectedPlan(null)}
      />
    )}
    </>
  );
}
