// Task #937 + Task #2015 (SS-5) — Søke-analyse-dashbord.
//
// SS-5 redesign: faner Oversikt / Topp-spørringer / No-results /
// Frustrasjon / Konvertering / Synonymer & Redirects / Trender,
// fri datovelger, periode-sammenligning, multi-front-velger,
// CSV-eksport pr. fane og Autopilot-køen for hot no-results.
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { fetchJson, useFronts } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import SynonymsRedirectsTab from "./Sokeanalyse.SynonymsRedirects";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("sokeanalyse");

// ---------- typer ----------
interface TopQueryRow {
  queryNorm: string; queryText: string; searches: number; clicks: number;
  uniqueClickedProducts: number; ctr: number; lastSeen: string | null;
}
interface SearchAnalyticsResponse {
  rangeFrom: string; rangeTo: string;
  totals: { searches: number; clicks: number; uniqueQueries: number; ctr: number };
  topQueries: TopQueryRow[]; zeroClickQueries: TopQueryRow[];
}
interface QueryDrillDownResponse {
  queryNorm: string; queryText: string; rangeFrom: string; rangeTo: string;
  searches: number; clicks: number; ctr: number;
  products: { productSlug: string | null; productId: string | null; clicks: number; lastClickAt: string | null }[];
}
interface TimeseriesPoint { day: string; searches: number; clicks: number; noResults: number; ctr: number }
interface TimeseriesResponse {
  rangeFrom: string; rangeTo: string;
  series: TimeseriesPoint[];
  compare: { rangeFrom: string; rangeTo: string; series: TimeseriesPoint[] } | null;
}
interface FunnelResponse {
  rangeFrom: string; rangeTo: string;
  steps: { searches: number; clicks: number; productViews: number; orders: number };
  rates: { searchToClick: number; clickToProductView: number; productViewToOrder: number; searchToOrder: number };
  revenueOre: number; revenuePerSearchOre: number;
}
interface FrustrationResponse {
  rangeFrom: string; rangeTo: string;
  sessions: number; refinedSessions: number; abandonedSessions: number;
  refinedRate: number; abandonedRate: number;
  avgTookMs: number | null; typoCorrectionRate: number | null;
}
interface PositionBiasResponse {
  rangeFrom: string; rangeTo: string;
  positions: { position: number; clicks: number; impressions: number; ctr: number }[];
}
interface NoResultsTask {
  id: string; weekKey: string; frontId: string | null; queryNorm: string;
  queryText: string; searchCount: number; status: "open" | "done" | "dismissed";
  ackAt: string | null; ackBy: string | null; createdAt: string;
}
interface AutopilotSettings {
  enabled: boolean; minSearches: number; lookbackDays: number; maxTasksPerRun: number;
  updatedAt?: string; updatedBy?: string | null;
}

// ---------- helpers ----------
function formatPct(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0,0 %";
  return `${(value * 100).toFixed(1).replace(".", ",")} %`;
}
function formatNok(ore: number): string {
  if (!Number.isFinite(ore)) return "—";
  return `${(ore / 100).toLocaleString("nb-NO", { maximumFractionDigits: 0 })} kr`;
}
function formatRelative(iso: string | null): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "—";
  const diffMs = Date.now() - t;
  const m = Math.round(diffMs / 60_000);
  if (m < 1) return "nå";
  if (m < 60) return `${m} min siden`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} t siden`;
  const d = Math.round(h / 24);
  return `${d} d siden`;
}
function isoDay(d: Date): string { return d.toISOString().slice(0, 10); }
function daysAgo(n: number): Date { return new Date(Date.now() - n * 24 * 60 * 60 * 1000); }
function buildQs(params: Record<string, string | null | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) u.set(k, v);
  const s = u.toString();
  return s ? `?${s}` : "";
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>
      {children}
    </div>
  );
}

// Mini SVG sparkline.
function Sparkline({ values, height = 36, width = 220, stroke = "#1e40af" }: {
  values: number[]; height?: number; width?: number; stroke?: string;
}) {
  if (values.length === 0) return <div className="text-[11px] text-slate-400">—</div>;
  const max = Math.max(1, ...values);
  const stepX = values.length > 1 ? width / (values.length - 1) : 0;
  const pts = values.map((v, i) => `${(i * stepX).toFixed(1)},${(height - (v / max) * height).toFixed(1)}`).join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <polyline fill="none" stroke={stroke} strokeWidth={1.5} points={pts} />
    </svg>
  );
}

// ---------- hovedkomponent ----------
type TabId = "oversikt" | "topp" | "no-results" | "frustrasjon" | "konvertering" | "trender" | "synonymer" | "ab-test" | "bots";

const TABS: { id: TabId; label: string }[] = [
  { id: "oversikt", label: "Oversikt" },
  { id: "topp", label: "Topp-spørringer" },
  { id: "no-results", label: "No-results" },
  { id: "frustrasjon", label: "Frustrasjon" },
  { id: "konvertering", label: "Konvertering" },
  { id: "trender", label: "Trender" },
  { id: "synonymer", label: "Synonymer & redirects" },
  // Task #2016 (SS-6) — AB-eksperimenter + bot-flagg.
  { id: "ab-test", label: "AB-test" },
  { id: "bots", label: "Bot-flagg" },
];

export default function Sokeanalyse() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<TabId>("oversikt");
  const [from, setFrom] = useState<string>(() => isoDay(daysAgo(30)));
  const [to, setTo] = useState<string>(() => isoDay(new Date()));
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [compareFrom, setCompareFrom] = useState<string>(() => isoDay(daysAgo(60)));
  const [compareTo, setCompareTo] = useState<string>(() => isoDay(daysAgo(30)));
  const [frontId, setFrontId] = useState<string>("");
  const frontsQ = useFronts();

  const baseQs = useMemo(() => buildQs({
    from: new Date(from).toISOString(),
    to: new Date(`${to}T23:59:59`).toISOString(),
    frontId: frontId || null,
  }), [from, to, frontId]);
  const tsQs = useMemo(() => buildQs({
    from: new Date(from).toISOString(),
    to: new Date(`${to}T23:59:59`).toISOString(),
    frontId: frontId || null,
    compareFrom: compareEnabled ? new Date(compareFrom).toISOString() : null,
    compareTo: compareEnabled ? new Date(`${compareTo}T23:59:59`).toISOString() : null,
  }), [from, to, frontId, compareEnabled, compareFrom, compareTo]);
  // Egen QS for KPI-deltaer i Oversikt: peker /overview-kallet på
  // sammenlignings-perioden i stedet for hovedperioden.
  const compareBaseQs = useMemo(() => compareEnabled ? buildQs({
    from: new Date(compareFrom).toISOString(),
    to: new Date(`${compareTo}T23:59:59`).toISOString(),
    frontId: frontId || null,
  }) : null, [compareEnabled, compareFrom, compareTo, frontId]);

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Søke-analyse"]}
      pageTitle={"Søke-analyse"}
      pageSubtitle={"Hva søker kunder på, hva klikker de — og hva konverterer?"}
      nav={nav}
      accent={accent}
    >
      <div data-testid="page-search-analytics">
        {/* Filter-bar */}
        <div className="flex flex-wrap items-end gap-3 mb-4" data-testid="filter-bar">
          <label className="text-[11px] text-slate-600">
            Fra
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="block mt-0.5 text-[12px] border border-slate-200 rounded px-2 py-1"
              data-testid="input-date-from"
            />
          </label>
          <label className="text-[11px] text-slate-600">
            Til
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="block mt-0.5 text-[12px] border border-slate-200 rounded px-2 py-1"
              data-testid="input-date-to"
            />
          </label>
          {(frontsQ.data?.length ?? 0) > 1 && (
            <label className="text-[11px] text-slate-600">
              Front
              <select
                value={frontId}
                onChange={(e) => setFrontId(e.target.value)}
                className="block mt-0.5 text-[12px] border border-slate-200 rounded px-2 py-1"
                data-testid="select-front"
              >
                <option value="">Alle</option>
                {frontsQ.data?.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </label>
          )}
          <label className="text-[11px] text-slate-600 inline-flex items-center gap-1.5 mt-4">
            <input
              type="checkbox"
              checked={compareEnabled}
              onChange={(e) => setCompareEnabled(e.target.checked)}
              data-testid="checkbox-compare"
            />
            Sammenlign m/ periode
          </label>
          {compareEnabled && (
            <>
              <label className="text-[11px] text-slate-600">
                Fra (sml.)
                <input type="date" value={compareFrom} onChange={(e) => setCompareFrom(e.target.value)}
                  className="block mt-0.5 text-[12px] border border-slate-200 rounded px-2 py-1"
                  data-testid="input-compare-from" />
              </label>
              <label className="text-[11px] text-slate-600">
                Til (sml.)
                <input type="date" value={compareTo} onChange={(e) => setCompareTo(e.target.value)}
                  className="block mt-0.5 text-[12px] border border-slate-200 rounded px-2 py-1"
                  data-testid="input-compare-to" />
              </label>
            </>
          )}
        </div>

        {/* Faner */}
        <div className="inline-flex flex-wrap border border-slate-200 rounded-md overflow-hidden text-[12px] mb-4" role="tablist">
          {TABS.map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setTab(tb.id)}
              className={`px-3 py-1.5 border-r last:border-r-0 border-slate-200 ${tab === tb.id ? "bg-slate-800 text-white" : "bg-white text-slate-700"}`}
              data-testid={`tab-button-${tb.id}`}
              role="tab"
              aria-selected={tab === tb.id}
            >
              {tb.label}
            </button>
          ))}
        </div>

        {tab === "oversikt" && <OversiktTab baseQs={baseQs} compareBaseQs={compareBaseQs} tsQs={tsQs} t={t} />}
        {tab === "topp" && <ToppTab baseQs={baseQs} />}
        {tab === "no-results" && <NoResultsTab baseQs={baseQs} frontId={frontId} />}
        {tab === "frustrasjon" && <FrustrasjonTab baseQs={baseQs} />}
        {tab === "konvertering" && <KonverteringTab baseQs={baseQs} />}
        {tab === "trender" && <TrenderTab tsQs={tsQs} baseQs={baseQs} />}
        {tab === "synonymer" && <SynonymsRedirectsTab />}
        {tab === "ab-test" && <AbTestTab baseQs={baseQs} />}
        {tab === "bots" && <BotFlagsTab />}
      </div>
    </NerveShell>
  );
}

// =====================================================================
// Faner
// =====================================================================

function OversiktTab({ baseQs, compareBaseQs, tsQs, t }: { baseQs: string; compareBaseQs: string | null; tsQs: string; t: (k: string, opts?: any) => string }) {
  const reportQ = useQuery<SearchAnalyticsResponse>({
    queryKey: ["/api/admin/reports/search-analytics", baseQs],
    queryFn: () => fetchJson<SearchAnalyticsResponse>(`/api/admin/reports/search-analytics${baseQs}`),
  });
  const compareReportQ = useQuery<SearchAnalyticsResponse>({
    queryKey: ["/api/admin/reports/search-analytics", "compare", compareBaseQs],
    queryFn: () => fetchJson<SearchAnalyticsResponse>(`/api/admin/reports/search-analytics${compareBaseQs}`),
    enabled: !!compareBaseQs,
  });
  const tsQ = useQuery<TimeseriesResponse>({
    queryKey: ["/api/admin/reports/search-analytics/timeseries", tsQs],
    queryFn: () => fetchJson<TimeseriesResponse>(`/api/admin/reports/search-analytics/timeseries${tsQs}`),
  });
  const funnelQ = useQuery<FunnelResponse>({
    queryKey: ["/api/admin/reports/search-analytics/funnel", baseQs],
    queryFn: () => fetchJson<FunnelResponse>(`/api/admin/reports/search-analytics/funnel${baseQs}`),
  });
  const data = reportQ.data;
  const cmp = compareReportQ.data;
  const series = tsQ.data?.series ?? [];

  // Δ vs sammenlignings-periode. null hvis compare ikke aktiv.
  function pctChange(curr: number | undefined, prev: number | undefined): { txt: string; tone: "up" | "down" | "neutral" } | null {
    if (!cmp || curr == null || prev == null) return null;
    if (prev === 0 && curr === 0) return { txt: "Δ 0 %", tone: "neutral" };
    if (prev === 0) return { txt: "Δ ny", tone: "up" };
    const ratio = (curr - prev) / prev;
    const sign = ratio >= 0 ? "+" : "";
    return { txt: `Δ ${sign}${(ratio * 100).toFixed(1)} %`, tone: ratio >= 0 ? "up" : "down" };
  }
  const dUnique = pctChange(data?.totals.uniqueQueries, cmp?.totals.uniqueQueries);
  const dSearches = pctChange(data?.totals.searches, cmp?.totals.searches);
  const dCtr = pctChange(data?.totals.ctr, cmp?.totals.ctr);

  return (
    <>
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="UNIKE SØK"
          value={data ? String(data.totals.uniqueQueries) : "—"}
          sub="distinkte spørringer"
          delta={dUnique ? dUnique.txt : `fra ${new Date(data?.rangeFrom ?? Date.now()).toLocaleDateString("nb-NO")}`}
          deltaTone={dUnique?.tone ?? "neutral"} icon="⌕"
          testId="kpi-unique-queries" />
        <KpiCard accent={accent} label="SØK TOTALT"
          value={data ? String(data.totals.searches) : "—"}
          sub="impressions"
          delta={dSearches ? dSearches.txt : (data ? `${data.totals.clicks} klikk` : "henter…")}
          deltaTone={dSearches?.tone ?? "neutral"} icon="≡"
          testId="kpi-searches" />
        <KpiCard accent={accent} label="KLIKK-RATE"
          value={data ? formatPct(data.totals.ctr) : "—"}
          sub="klikk / søk"
          delta={dCtr ? dCtr.txt : (data && data.totals.ctr >= 0.2 ? "sterk" : "vurder synonymer")}
          deltaTone={dCtr?.tone ?? (data && data.totals.ctr >= 0.2 ? "up" : "down")} icon="◐"
          testId="kpi-ctr" />
        <KpiCard accent={accent} label="ATTRIBUERT OMSETN."
          value={funnelQ.data ? formatNok(funnelQ.data.revenueOre) : "—"}
          sub="ordre med site_search-attribusjon"
          delta={funnelQ.data ? `${funnelQ.data.steps.orders} ordre` : "—"} deltaTone="up" icon="₍₎"
          testId="kpi-attributed-revenue" />
      </div>

      <div className="grid grid-cols-12 gap-4 mt-4">
        <Card title="Søk pr. dag" subtitle={`Periode: ${series.length} dager`} className="col-span-7">
          {tsQ.isLoading && <StateNote testId="state-overview-ts-loading">Henter…</StateNote>}
          {!tsQ.isLoading && series.length === 0 && (
            <StateNote testId="state-overview-ts-empty">Ingen data i valgt periode.</StateNote>
          )}
          {series.length > 0 && (
            <div data-testid="overview-sparkline">
              <Sparkline values={series.map((p) => p.searches)} width={420} height={48} />
              <div className="text-[11px] text-slate-500 mt-1">
                Min: {Math.min(...series.map((p) => p.searches))} · Max: {Math.max(...series.map((p) => p.searches))}
              </div>
            </div>
          )}
        </Card>

        <Card title="Trakt" subtitle="search → klikk → produkt → ordre" className="col-span-5"
          action={<a className="text-[12px] text-blue-700 hover:underline"
            href={`/api/admin/reports/search-analytics/export.csv${baseQs}&tab=funnel`}
            data-testid="link-export-overview-funnel">CSV</a>}>
          {funnelQ.isLoading && <StateNote testId="state-overview-funnel-loading">Henter…</StateNote>}
          {funnelQ.data && (
            <FunnelBar data={funnelQ.data} />
          )}
        </Card>
      </div>
    </>
  );
}

function FunnelBar({ data }: { data: FunnelResponse }) {
  const { searches, clicks, productViews, orders } = data.steps;
  const max = Math.max(1, searches, clicks, productViews, orders);
  const rows = [
    { label: "Søk", value: searches, rate: 1 },
    { label: "Klikk", value: clicks, rate: data.rates.searchToClick },
    { label: "Produkt-visninger", value: productViews, rate: data.rates.searchToClick * data.rates.clickToProductView },
    { label: "Ordre", value: orders, rate: data.rates.searchToOrder },
  ];
  return (
    <div className="space-y-2" data-testid="funnel-bar">
      {rows.map((r) => (
        <div key={r.label} data-testid={`funnel-row-${r.label}`}>
          <div className="flex items-center justify-between text-[11px] text-slate-600 mb-0.5">
            <span>{r.label}</span>
            <span className="tabular-nums">{r.value} <span className="text-slate-400">({formatPct(r.rate)})</span></span>
          </div>
          <div className="h-3 bg-slate-100 rounded">
            <div className="h-3 bg-blue-600 rounded" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
      <div className="text-[11px] text-slate-500 mt-2">
        Omsetning: <span className="font-semibold text-slate-800">{formatNok(data.revenueOre)}</span>
        {" · "}per søk: {formatNok(data.revenuePerSearchOre)}
      </div>
    </div>
  );
}

function ToppTab({ baseQs }: { baseQs: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const reportQ = useQuery<SearchAnalyticsResponse>({
    queryKey: ["/api/admin/reports/search-analytics", baseQs],
    queryFn: () => fetchJson<SearchAnalyticsResponse>(`/api/admin/reports/search-analytics${baseQs}`),
  });
  const drillQ = useQuery<QueryDrillDownResponse>({
    queryKey: ["/api/admin/reports/search-analytics/queries", selected, baseQs],
    queryFn: () => fetchJson<QueryDrillDownResponse>(
      `/api/admin/reports/search-analytics/queries/${encodeURIComponent(selected!)}${baseQs}`,
    ),
    enabled: !!selected,
  });
  const data = reportQ.data;

  return (
    <div className="grid grid-cols-12 gap-4">
      <Card title="Topp-spørringer" subtitle={data ? `${data.topQueries.length} spørringer` : "—"}
        className="col-span-7"
        action={<a className="text-[12px] text-blue-700 hover:underline"
          href={`/api/admin/reports/search-analytics/export.csv${baseQs}&tab=top`}
          data-testid="link-export-top">CSV</a>}>
        {reportQ.isLoading && <StateNote testId="state-search-loading">Henter…</StateNote>}
        {data && data.topQueries.length === 0 && (
          <StateNote testId="state-search-empty">Ingen søk i perioden.</StateNote>
        )}
        {data && data.topQueries.length > 0 && (
          <ul className="space-y-2" data-testid="list-top-queries">
            {data.topQueries.map((row) => (
              <QueryRow key={row.queryNorm} row={row} selected={selected === row.queryNorm}
                onSelect={() => setSelected(row.queryNorm)} showCtr />
            ))}
          </ul>
        )}
      </Card>

      <Card title={selected ? `Klikk for «${drillQ.data?.queryText ?? selected}»` : "Drill-down"}
        subtitle={selected ? "Hvilke produkter ble klikket?" : "Velg en spørring for å se klikkede produkter"}
        className="col-span-5">
        {!selected && <StateNote testId="state-drill-empty">Klikk en spørring i listen.</StateNote>}
        {selected && drillQ.isLoading && <StateNote testId="state-drill-loading">Henter…</StateNote>}
        {selected && drillQ.data && (
          <div data-testid="drill-down-content">
            <div className="text-[12px] text-slate-600 mb-3">
              {drillQ.data.searches} søk · {drillQ.data.clicks} klikk · CTR {formatPct(drillQ.data.ctr)}
            </div>
            {drillQ.data.products.length === 0 ? (
              <StateNote testId="state-drill-no-clicks">Ingen klikk for denne spørringen.</StateNote>
            ) : (
              <ul className="space-y-2" data-testid="list-drill-products">
                {drillQ.data.products.map((p, i) => (
                  <li key={`${p.productSlug ?? "u"}-${i}`}
                    className="border border-slate-100 rounded-md px-3 py-2 bg-white flex items-center justify-between gap-3"
                    data-testid={`row-drill-product-${p.productSlug ?? "unknown"}`}>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-slate-800 truncate font-mono">
                        {p.productSlug ?? "(ingen slug)"}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Sist klikket {formatRelative(p.lastClickAt)}
                      </div>
                    </div>
                    <div className="text-[12px] tabular-nums font-semibold text-slate-800 shrink-0">
                      {p.clicks} klikk
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

function QueryRow({ row, selected, onSelect, showCtr }: {
  row: TopQueryRow; selected: boolean; onSelect: () => void; showCtr: boolean;
}) {
  return (
    <li>
      <button type="button" onClick={onSelect}
        className={`w-full text-left border rounded-md px-3 py-2 transition ${selected ? "border-slate-300 bg-slate-50" : "border-slate-100 hover:border-slate-200 bg-white"}`}
        data-testid={`row-search-query-${row.queryNorm}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-slate-800 truncate" data-testid={`text-query-${row.queryNorm}`}>
              «{row.queryText}»
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Sist sett {formatRelative(row.lastSeen)} · {row.uniqueClickedProducts} unike produkter
            </div>
          </div>
          <div className="flex items-center gap-4 text-[12px] tabular-nums shrink-0">
            <span data-testid={`text-searches-${row.queryNorm}`}>
              <span className="text-slate-500">Søk:</span> <span className="font-semibold text-slate-800">{row.searches}</span>
            </span>
            <span data-testid={`text-clicks-${row.queryNorm}`}>
              <span className="text-slate-500">Klikk:</span> <span className="font-semibold text-slate-800">{row.clicks}</span>
            </span>
            {showCtr && (
              <span className={`font-semibold ${row.ctr === 0 ? "text-rose-600" : row.ctr >= 0.2 ? "text-emerald-700" : "text-slate-800"}`}
                data-testid={`text-ctr-${row.queryNorm}`}>
                {formatPct(row.ctr)}
              </span>
            )}
          </div>
        </div>
      </button>
    </li>
  );
}

function NoResultsTab({ baseQs, frontId }: { baseQs: string; frontId: string }) {
  const qc = useQueryClient();
  const reportQ = useQuery<SearchAnalyticsResponse>({
    queryKey: ["/api/admin/reports/search-analytics", baseQs],
    queryFn: () => fetchJson<SearchAnalyticsResponse>(`/api/admin/reports/search-analytics${baseQs}`),
  });
  const tasksQs = buildQs({ status: "open", frontId: frontId || null });
  const tasksQ = useQuery<{ tasks: NoResultsTask[] }>({
    queryKey: ["/api/admin/reports/search-analytics/no-results-tasks", tasksQs],
    queryFn: () => fetchJson(`/api/admin/reports/search-analytics/no-results-tasks${tasksQs}`),
  });
  const settingsQ = useQuery<AutopilotSettings>({
    queryKey: ["/api/admin/reports/search-analytics/autopilot-no-results-settings"],
    queryFn: () => fetchJson("/api/admin/reports/search-analytics/autopilot-no-results-settings"),
  });
  const updateSettings = useMutation({
    mutationFn: async (patch: Partial<AutopilotSettings>) => {
      const r = await apiRequest("PUT", "/api/admin/reports/search-analytics/autopilot-no-results-settings", patch);
      return (await r.json()) as AutopilotSettings;
    },
    onSuccess: (next) => qc.setQueryData(["/api/admin/reports/search-analytics/autopilot-no-results-settings"], next),
  });
  const triggerRun = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", "/api/admin/reports/search-analytics/autopilot-no-results-run");
      return await r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/reports/search-analytics/no-results-tasks", tasksQs] }),
  });
  const ackTask = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "done" | "dismissed" | "open" }) => {
      const r = await apiRequest("PATCH", `/api/admin/reports/search-analytics/no-results-tasks/${id}`, { status });
      return await r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/reports/search-analytics/no-results-tasks", tasksQs] }),
  });

  const data = reportQ.data;
  return (
    <div className="grid grid-cols-12 gap-4">
      <Card title="Autopilot-køen — hot no-results"
        subtitle="Søk uten klikk over terskel siste 7 dg, ukentlig"
        className="col-span-7"
        action={<a className="text-[12px] text-blue-700 hover:underline"
          href={`/api/admin/reports/search-analytics/export.csv?tab=tasks${frontId ? `&frontId=${frontId}` : ""}`}
          data-testid="link-export-tasks">CSV</a>}>
        {tasksQ.isLoading && <StateNote testId="state-tasks-loading">Henter…</StateNote>}
        {tasksQ.data && tasksQ.data.tasks.length === 0 && (
          <StateNote testId="state-tasks-empty">Ingen åpne autopilot-tasks. Bra jobbet!</StateNote>
        )}
        {tasksQ.data && tasksQ.data.tasks.length > 0 && (
          <ul className="space-y-2" data-testid="list-no-results-tasks">
            {tasksQ.data.tasks.map((tk) => (
              <li key={tk.id} className="border border-amber-100 bg-amber-50/40 rounded-md px-3 py-2"
                data-testid={`row-task-${tk.queryNorm}`}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-slate-800 truncate font-mono">«{tk.queryText}»</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {tk.searchCount} søk · uke {tk.weekKey} · {tk.frontId ? `front ${tk.frontId.slice(0, 8)}` : "alle fronter"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => ackTask.mutate({ id: tk.id, status: "done" })}
                      className="text-[11px] px-2 py-1 border border-emerald-300 text-emerald-700 rounded"
                      data-testid={`button-task-done-${tk.queryNorm}`}>Løst</button>
                    <button type="button" onClick={() => ackTask.mutate({ id: tk.id, status: "dismissed" })}
                      className="text-[11px] px-2 py-1 border border-slate-300 text-slate-700 rounded"
                      data-testid={`button-task-dismiss-${tk.queryNorm}`}>Forkast</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Autopilot-konfig" subtitle="Nattlig loop pr. ISO-uke" className="col-span-5">
        {settingsQ.data && (
          <div className="space-y-2 text-[12px]" data-testid="autopilot-settings">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={settingsQ.data.enabled}
                onChange={(e) => updateSettings.mutate({ enabled: e.target.checked })}
                data-testid="checkbox-autopilot-enabled" />
              Aktiver autopilot-loop
            </label>
            <label className="block">
              Min. søk for kandidater
              <input type="number" min={1} max={10000} value={settingsQ.data.minSearches}
                onChange={(e) => updateSettings.mutate({ minSearches: Number(e.target.value) })}
                className="block mt-0.5 text-[12px] border border-slate-200 rounded px-2 py-1 w-32"
                data-testid="input-autopilot-min" />
            </label>
            <label className="block">
              Lookback (dager)
              <input type="number" min={1} max={90} value={settingsQ.data.lookbackDays}
                onChange={(e) => updateSettings.mutate({ lookbackDays: Number(e.target.value) })}
                className="block mt-0.5 text-[12px] border border-slate-200 rounded px-2 py-1 w-32"
                data-testid="input-autopilot-lookback" />
            </label>
            <button type="button" onClick={() => triggerRun.mutate()} disabled={triggerRun.isPending}
              className="mt-2 text-[12px] px-3 py-1.5 bg-slate-800 text-white rounded disabled:opacity-50"
              data-testid="button-autopilot-trigger">
              {triggerRun.isPending ? "Kjører…" : "Kjør nå"}
            </button>
          </div>
        )}
      </Card>

      <Card title="Søk uten klikk i perioden"
        subtitle={data ? `${data.zeroClickQueries.length} kandidater` : "—"}
        className="col-span-12"
        action={<a className="text-[12px] text-blue-700 hover:underline"
          href={`/api/admin/reports/search-analytics/export.csv${baseQs}&tab=no-results`}
          data-testid="link-export-no-results">CSV</a>}>
        {data && data.zeroClickQueries.length === 0 && (
          <StateNote testId="state-zero-empty">Alle søk fikk minst ett klikk.</StateNote>
        )}
        {data && data.zeroClickQueries.length > 0 && (
          <ul className="space-y-2" data-testid="list-zero-click-queries">
            {data.zeroClickQueries.map((row) => (
              <QueryRow key={`zc-${row.queryNorm}`} row={row} selected={false} onSelect={() => {}} showCtr={false} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

interface FrustrationQueriesResponse {
  rangeFrom: string;
  rangeTo: string;
  queries: Array<{
    queryNorm: string; queryText: string; searches: number;
    refinedFrom: number; abandonedSessions: number; totalSessions: number; abandonRate: number;
  }>;
}

function FrustrasjonTab({ baseQs }: { baseQs: string }) {
  const fQ = useQuery<FrustrationResponse>({
    queryKey: ["/api/admin/reports/search-analytics/frustration", baseQs],
    queryFn: () => fetchJson<FrustrationResponse>(`/api/admin/reports/search-analytics/frustration${baseQs}`),
  });
  const fqQ = useQuery<FrustrationQueriesResponse>({
    queryKey: ["/api/admin/reports/search-analytics/frustration-queries", baseQs],
    queryFn: () => fetchJson<FrustrationQueriesResponse>(`/api/admin/reports/search-analytics/frustration-queries${baseQs}`),
  });
  const pQ = useQuery<PositionBiasResponse>({
    queryKey: ["/api/admin/reports/search-analytics/position-bias", baseQs],
    queryFn: () => fetchJson<PositionBiasResponse>(`/api/admin/reports/search-analytics/position-bias${baseQs}`),
  });
  const d = fQ.data;
  const queries = fqQ.data?.queries ?? [];
  return (
    <>
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SESJONER" value={d ? String(d.sessions) : "—"} sub="med søk i periode" delta="—" deltaTone="neutral" icon="◎" />
        <KpiCard accent={accent} label="OMFORMULERT >2"
          value={d ? `${d.refinedSessions}` : "—"}
          sub={d ? formatPct(d.refinedRate) + " av sesjonene" : "—"}
          delta={d && d.refinedRate > 0.1 ? "høy" : "ok"}
          deltaTone={d && d.refinedRate > 0.1 ? "down" : "up"} icon="↻" />
        <KpiCard accent={accent} label="FORLATT SØK"
          value={d ? `${d.abandonedSessions}` : "—"}
          sub={d ? formatPct(d.abandonedRate) + " uten klikk" : "—"}
          delta={d && d.abandonedRate > 0.3 ? "vurder synonymer" : "ok"}
          deltaTone={d && d.abandonedRate > 0.3 ? "down" : "up"} icon="⌫" />
        <KpiCard accent={accent} label="SØKE-LATENS"
          value={d?.avgTookMs != null ? `${Math.round(d.avgTookMs)} ms` : "—"}
          sub="snitt server-respons"
          delta={d?.typoCorrectionRate != null ? `typo-rate ${formatPct(d.typoCorrectionRate)}` : "—"} deltaTone="neutral" icon="⏱" />
      </div>

      <Card title="Spørringer som driver frustrasjon"
        subtitle="høy abandon-rate eller mange omformuleringer FRA spørringen"
        className="mt-4">
        {fqQ.isLoading && <StateNote testId="state-frustration-queries-loading">Henter…</StateNote>}
        {!fqQ.isLoading && queries.length === 0 && (
          <StateNote testId="state-frustration-queries-empty">Ingen frustrasjons-drivere i perioden.</StateNote>
        )}
        {queries.length > 0 && (
          <table className="w-full text-[12px]" data-testid="table-frustration-queries">
            <thead>
              <tr className="text-slate-500 text-left">
                <th className="pb-1">Spørring</th>
                <th className="pb-1">Søk</th>
                <th className="pb-1">Omformulert FRA</th>
                <th className="pb-1">Forlatt</th>
                <th className="pb-1">Abandon-rate</th>
              </tr>
            </thead>
            <tbody>
              {queries.slice(0, 25).map((q) => (
                <tr key={q.queryNorm} className="border-t border-slate-100"
                  data-testid={`row-frustration-${q.queryNorm}`}>
                  <td className="py-1">{q.queryText}</td>
                  <td className="py-1 tabular-nums">{q.searches}</td>
                  <td className="py-1 tabular-nums">{q.refinedFrom}</td>
                  <td className="py-1 tabular-nums">{q.abandonedSessions} / {q.totalSessions}</td>
                  <td className="py-1 tabular-nums">{formatPct(q.abandonRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Klikk pr. resultat-posisjon" subtitle="position-bias — bruk dette til re-ranking (posisjon vist 1-basert; lagret 0-basert)" className="mt-4"
        action={<div className="flex gap-3 text-[12px]">
          <a className="text-blue-700 hover:underline"
            href={`/api/admin/reports/search-analytics/export.csv${baseQs}&tab=frustration`}
            data-testid="link-export-frustration">CSV (sesjoner)</a>
          <a className="text-blue-700 hover:underline"
            href={`/api/admin/reports/search-analytics/export.csv${baseQs}&tab=position-bias`}
            data-testid="link-export-position-bias">CSV (posisjon)</a>
        </div>}>
        {pQ.isLoading && <StateNote testId="state-pos-loading">Henter…</StateNote>}
        {pQ.data && pQ.data.positions.length === 0 && (
          <StateNote testId="state-pos-empty">Ingen posisjons-data.</StateNote>
        )}
        {pQ.data && pQ.data.positions.length > 0 && (
          <table className="w-full text-[12px]" data-testid="table-position-bias">
            <thead>
              <tr className="text-slate-500 text-left">
                <th className="pb-1">Pos</th><th className="pb-1">Visninger</th><th className="pb-1">Klikk</th><th className="pb-1">CTR</th>
              </tr>
            </thead>
            <tbody>
              {pQ.data.positions.map((p) => (
                <tr key={p.position} className="border-t border-slate-100" data-testid={`row-position-${p.position}`}>
                  <td className="py-1 tabular-nums">{p.position + 1}</td>
                  <td className="py-1 tabular-nums">{p.impressions}</td>
                  <td className="py-1 tabular-nums">{p.clicks}</td>
                  <td className="py-1 tabular-nums">{formatPct(p.ctr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

function KonverteringTab({ baseQs }: { baseQs: string }) {
  const fQ = useQuery<FunnelResponse>({
    queryKey: ["/api/admin/reports/search-analytics/funnel", baseQs],
    queryFn: () => fetchJson<FunnelResponse>(`/api/admin/reports/search-analytics/funnel${baseQs}`),
  });
  return (
    <Card title="Konverterings-trakt" subtitle="search → klikk → produkt-visning → ordre (via SS-4 attribusjon)"
      action={<a className="text-[12px] text-blue-700 hover:underline"
        href={`/api/admin/reports/search-analytics/export.csv${baseQs}&tab=funnel`}
        data-testid="link-export-konvertering">CSV</a>}>
      {fQ.isLoading && <StateNote testId="state-funnel-loading">Henter…</StateNote>}
      {fQ.data && <FunnelBar data={fQ.data} />}
    </Card>
  );
}

function TrenderTab({ tsQs, baseQs }: { tsQs: string; baseQs: string }) {
  const tsQ = useQuery<TimeseriesResponse>({
    queryKey: ["/api/admin/reports/search-analytics/timeseries", tsQs],
    queryFn: () => fetchJson<TimeseriesResponse>(`/api/admin/reports/search-analytics/timeseries${tsQs}`),
  });
  const series = tsQ.data?.series ?? [];
  const compareSeries = tsQ.data?.compare?.series ?? [];
  return (
    <>
      <Card title="Søk pr. dag (UTC)" subtitle={`${series.length} dager`}
        action={<a className="text-[12px] text-blue-700 hover:underline"
          href={`/api/admin/reports/search-analytics/export.csv${baseQs}&tab=timeseries`}
          data-testid="link-export-timeseries">CSV</a>}>
        {tsQ.isLoading && <StateNote testId="state-trend-loading">Henter…</StateNote>}
        {!tsQ.isLoading && series.length === 0 && (
          <StateNote testId="state-trend-empty">Ingen data i perioden.</StateNote>
        )}
        {series.length > 0 && (
          <div data-testid="trend-content">
            <div className="text-[11px] text-slate-500 mb-1">Søk</div>
            <Sparkline values={series.map((p) => p.searches)} width={520} height={56} stroke="#1d4ed8" />
            <div className="text-[11px] text-slate-500 mb-1 mt-3">Klikk</div>
            <Sparkline values={series.map((p) => p.clicks)} width={520} height={56} stroke="#059669" />
            <div className="text-[11px] text-slate-500 mb-1 mt-3">No-results-spørringer</div>
            <Sparkline values={series.map((p) => p.noResults)} width={520} height={56} stroke="#dc2626" />
            {compareSeries.length > 0 && (
              <div className="mt-4">
                <div className="text-[11px] text-slate-500 mb-1">Søk (sml.-periode)</div>
                <Sparkline values={compareSeries.map((p) => p.searches)} width={520} height={56} stroke="#94a3b8" />
              </div>
            )}
          </div>
        )}
      </Card>
      <Card title="Detaljer" subtitle="dag-for-dag" className="mt-4">
        {series.length > 0 && (
          <table className="w-full text-[12px]" data-testid="table-trender">
            <thead>
              <tr className="text-slate-500 text-left">
                <th className="pb-1">Dag</th><th className="pb-1">Søk</th><th className="pb-1">Klikk</th><th className="pb-1">CTR</th><th className="pb-1">No-results</th>
              </tr>
            </thead>
            <tbody>
              {series.map((p) => (
                <tr key={p.day} className="border-t border-slate-100" data-testid={`row-trend-${p.day}`}>
                  <td className="py-1 tabular-nums">{p.day}</td>
                  <td className="py-1 tabular-nums">{p.searches}</td>
                  <td className="py-1 tabular-nums">{p.clicks}</td>
                  <td className="py-1 tabular-nums">{formatPct(p.ctr)}</td>
                  <td className="py-1 tabular-nums">{p.noResults}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------
// Task #2016 (SS-6) — AB-test og bot-flagg-faner.
// ---------------------------------------------------------------------
function AbTestTab({ baseQs }: { baseQs: string }) {
  const expsQ = useQuery({
    queryKey: ["search-ab-experiments"],
    queryFn: async () => {
      const r = await fetch(`/api/admin/search-ab-experiments`, { credentials: "include" });
      if (!r.ok) throw new Error("kunne ikke laste AB-eksperimenter");
      return r.json() as Promise<{ experiments: Array<{ id: string; name: string; status: string; trafficSplit: number; variants: Array<{ key: string; label: string }> }> }>;
    },
  });
  const reportQ = useQuery({
    queryKey: ["search-ab-report", baseQs],
    queryFn: async () => {
      const r = await fetch(`/api/admin/reports/search-ab${baseQs}`, { credentials: "include" });
      if (!r.ok) throw new Error("kunne ikke laste AB-rapport");
      return r.json() as Promise<{ variants: Array<{ tag: string; experimentId: string; variantKey: string; searches: number; clicks: number; ctr: number }> }>;
    },
  });
  const exps = expsQ.data?.experiments ?? [];
  const variants = reportQ.data?.variants ?? [];
  return (
    <>
      <Card title="Aktive eksperimenter" subtitle="re-rank-varianter for søke-resultater">
        {exps.length === 0 ? (
          <div className="text-[12px] text-slate-500" data-testid="empty-ab">Ingen eksperimenter opprettet ennå.</div>
        ) : (
          <table className="w-full text-[12px]" data-testid="table-ab-experiments">
            <thead><tr className="text-slate-500 text-left">
              <th className="pb-1">Navn</th><th className="pb-1">Status</th><th className="pb-1">Trafikk %</th><th className="pb-1">Varianter</th>
            </tr></thead>
            <tbody>
              {exps.map((e) => (
                <tr key={e.id} className="border-t border-slate-100" data-testid={`row-ab-${e.id}`}>
                  <td className="py-1">{e.name}</td>
                  <td className="py-1">{e.status}</td>
                  <td className="py-1 tabular-nums">{e.trafficSplit}</td>
                  <td className="py-1">{e.variants.map((v) => v.key).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card title="Variant-resultater" subtitle="CTR og klikk per variant" className="mt-4">
        {variants.length === 0 ? (
          <div className="text-[12px] text-slate-500" data-testid="empty-ab-report">Ingen AB-events i perioden.</div>
        ) : (
          <table className="w-full text-[12px]" data-testid="table-ab-report">
            <thead><tr className="text-slate-500 text-left">
              <th className="pb-1">Variant</th><th className="pb-1">Søk</th><th className="pb-1">Klikk</th><th className="pb-1">CTR</th>
            </tr></thead>
            <tbody>
              {variants.map((v) => (
                <tr key={v.tag} className="border-t border-slate-100" data-testid={`row-ab-variant-${v.tag}`}>
                  <td className="py-1">{v.variantKey}</td>
                  <td className="py-1 tabular-nums">{v.searches}</td>
                  <td className="py-1 tabular-nums">{v.clicks}</td>
                  <td className="py-1 tabular-nums">{formatPct(v.ctr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

function BotFlagsTab() {
  const flagsQ = useQuery({
    queryKey: ["search-bot-flags"],
    queryFn: async () => {
      const r = await fetch(`/api/admin/search-bot-flags`, { credentials: "include" });
      if (!r.ok) throw new Error("kunne ikke laste bot-flagg");
      return r.json() as Promise<{ flags: Array<{ id: string; visitorHash: string; uniqueQueryCount: number; reason: string; lastSeenAt: string }> }>;
    },
  });
  const flags = flagsQ.data?.flags ?? [];
  const remove = async (id: string) => {
    if (!confirm("Fjerne dette bot-flagget?")) return;
    await fetch(`/api/admin/search-bot-flags/${id}`, { method: "DELETE", credentials: "include" });
    flagsQ.refetch();
  };
  return (
    <Card title="Visitor-flagg" subtitle={`Visitorer som overskred terskel — ${flags.length} aktive`}>
      {flags.length === 0 ? (
        <div className="text-[12px] text-slate-500" data-testid="empty-bots">Ingen visitorer er flagget.</div>
      ) : (
        <table className="w-full text-[12px]" data-testid="table-bot-flags">
          <thead><tr className="text-slate-500 text-left">
            <th className="pb-1">Visitor</th><th className="pb-1">Unike spørringer</th><th className="pb-1">Årsak</th><th className="pb-1">Sist sett</th><th />
          </tr></thead>
          <tbody>
            {flags.map((f) => (
              <tr key={f.id} className="border-t border-slate-100" data-testid={`row-bot-${f.id}`}>
                <td className="py-1 font-mono text-[11px]">{f.visitorHash.slice(0, 12)}…</td>
                <td className="py-1 tabular-nums">{f.uniqueQueryCount}</td>
                <td className="py-1">{f.reason}</td>
                <td className="py-1">{new Date(f.lastSeenAt).toLocaleString("nb-NO")}</td>
                <td className="py-1 text-right">
                  <button onClick={() => remove(f.id)} className="text-[11px] text-red-600 hover:underline" data-testid={`button-bot-remove-${f.id}`}>Fjern</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
