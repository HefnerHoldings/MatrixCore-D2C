// Task #937 + Task #2015 (SS-5) — Søke-analyse-dashbord.
//
// SS-5 redesign: faner Oversikt / Topp-spørringer / No-results /
// Frustrasjon / Konvertering / Synonymer & Redirects / Trender,
// fri datovelger, periode-sammenligning, multi-front-velger,
// CSV-eksport pr. fane og Autopilot-køen for hot no-results.
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
} from "recharts";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { fetchJson, useFronts } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import SynonymsRedirectsTab from "./Sokeanalyse.SynonymsRedirects";
import MerchandisingTab from "./Sokeanalyse.Merchandising";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("sokeanalyse");

// ---------- typer ----------
interface TopQueryRow {
  queryNorm: string; queryText: string; searches: number; clicks: number;
  uniqueClickedProducts: number; ctr: number; lastSeen: string | null;
  // Task #2076 — antall søk fra trending-widgetene (Home + modal-suggest).
  trendingSearches: number;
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
interface BySourceSegment {
  source: string; searches: number; clicks: number; ctr: number;
  orders: number; revenueOre: number; conversionRate: number; revenuePerSearchOre: number;
}
interface BySourceResponse {
  rangeFrom: string; rangeTo: string; segments: BySourceSegment[];
}
interface BySourceTimeseriesPoint {
  day: string; searches: number; clicks: number; orders: number;
  revenueOre: number; ctr: number; purchaseRate: number;
}
interface BySourceTimeseriesResponse {
  rangeFrom: string; rangeTo: string; days: string[];
  series: { source: string; points: BySourceTimeseriesPoint[] }[];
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
type TabId = "oversikt" | "topp" | "pr-kilde" | "no-results" | "frustrasjon" | "konvertering" | "trender" | "synonymer" | "merchandising" | "ab-test" | "rec-ab" | "bots";

const TABS: { id: TabId; label: string }[] = [
  { id: "oversikt", label: "Oversikt" },
  { id: "topp", label: "Topp-spørringer" },
  // Task #2071 — Pr. kilde: trending vs. organisk CTR + konvertering.
  { id: "pr-kilde", label: "Pr. kilde" },
  { id: "no-results", label: "No-results" },
  { id: "frustrasjon", label: "Frustrasjon" },
  { id: "konvertering", label: "Konvertering" },
  { id: "trender", label: "Trender" },
  { id: "synonymer", label: "Synonymer & redirects" },
  // Task #2499 — Merchandising-regler (pin/boost/bury) per søkeord.
  { id: "merchandising", label: "Merchandising" },
  // Task #2016 (SS-6) — AB-eksperimenter + bot-flagg.
  { id: "ab-test", label: "AB-test" },
  // Task #2517 — Lift-rapport for anbefalings-widgets per AB-variant.
  { id: "rec-ab", label: "Rec-AB" },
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
        {tab === "pr-kilde" && <PrKildeTab baseQs={baseQs} />}
        {tab === "no-results" && <NoResultsTab baseQs={baseQs} frontId={frontId} />}
        {tab === "frustrasjon" && <FrustrasjonTab baseQs={baseQs} />}
        {tab === "konvertering" && <KonverteringTab baseQs={baseQs} />}
        {tab === "trender" && <TrenderTab tsQs={tsQs} baseQs={baseQs} />}
        {tab === "synonymer" && <SynonymsRedirectsTab />}
        {tab === "merchandising" && <MerchandisingTab />}
        {tab === "ab-test" && <AbTestTab baseQs={baseQs} />}
        {tab === "rec-ab" && <RecAbTab baseQs={baseQs} />}
        {tab === "bots" && <BotFlagsTab />}
      </div>
    </NerveShell>
  );
}

// =====================================================================
// Faner
// =====================================================================

function OversiktTab({ baseQs, compareBaseQs, tsQs, t }: { baseQs: string; compareBaseQs: string | null; tsQs: string; t: (k: string, opts?: any) => string }) {
  // Task #2076 — la editor splitte tidsserien pr. kilde (trending vs.
  // direkte) uten å bytte fane. Når av: én linje (totalt søk pr. dag).
  const [splitBySource, setSplitBySource] = useState(false);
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
  const sourceTsQ = useQuery<BySourceTimeseriesResponse>({
    queryKey: ["/api/admin/reports/search-analytics/by-source-timeseries", baseQs],
    queryFn: () => fetchJson<BySourceTimeseriesResponse>(
      `/api/admin/reports/search-analytics/by-source-timeseries${baseQs}`,
    ),
    enabled: splitBySource,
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
        <Card
          title="Søk pr. dag"
          subtitle={`Periode: ${series.length} dager`}
          className="col-span-7"
          action={
            <label className="text-[11px] text-slate-600 inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={splitBySource}
                onChange={(e) => setSplitBySource(e.target.checked)}
                data-testid="checkbox-split-by-source"
              />
              Splitt per kilde
            </label>
          }
        >
          {!splitBySource && tsQ.isLoading && <StateNote testId="state-overview-ts-loading">Henter…</StateNote>}
          {!splitBySource && !tsQ.isLoading && series.length === 0 && (
            <StateNote testId="state-overview-ts-empty">Ingen data i valgt periode.</StateNote>
          )}
          {!splitBySource && series.length > 0 && (
            <div data-testid="overview-sparkline">
              <Sparkline values={series.map((p) => p.searches)} width={420} height={48} />
              <div className="text-[11px] text-slate-500 mt-1">
                Min: {Math.min(...series.map((p) => p.searches))} · Max: {Math.max(...series.map((p) => p.searches))}
              </div>
            </div>
          )}
          {splitBySource && (
            <OverviewSourceSplit state={sourceTsQ} />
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

// Task #2076 — Splitt-per-kilde-visning for Oversikt-grafen. Bruker
// samme by-source-timeseries-endepunkt som Pr. kilde-fanen, men her
// limited til søk-volum (en linje pr. kilde) for ikke å overlappe
// CTR-/kjøps-rate-grafene som allerede finnes på Pr. kilde-fanen.
function OverviewSourceSplit({ state }: { state: { isLoading: boolean; data?: BySourceTimeseriesResponse } }) {
  if (state.isLoading) return <StateNote testId="state-overview-ts-source-loading">Henter…</StateNote>;
  const series = state.data?.series ?? [];
  // Garanterer at trending-kildene + direct alltid er med (selv om de
  // faller utenfor topp-6 etter volum), siden hele poenget med splitten
  // er å sammenligne trending vs. direkte. Resten fylles på med de
  // mest aktive kildene opp til 6 totalt, og trending sorteres først.
  const PINNED = new Set(["trending", "trending_suggest", "direct"]);
  const pinned = series.filter((s) => PINNED.has(s.source));
  const rest = series.filter((s) => !PINNED.has(s.source));
  const topSeries = [...pinned, ...rest]
    .slice(0, 6)
    .sort((a, b) => {
      const ta = a.source.startsWith("trending") ? 0 : a.source === "direct" ? 1 : 2;
      const tb = b.source.startsWith("trending") ? 0 : b.source === "direct" ? 1 : 2;
      return ta - tb;
    });
  const palette = ["#1e40af", "#0ea5e9", "#16a34a", "#d97706", "#9333ea", "#dc2626"];
  const hasData = topSeries.some((s) => s.points.some((p) => p.searches > 0));
  if (!hasData) {
    return <StateNote testId="state-overview-ts-source-empty">Ingen data i valgt periode.</StateNote>;
  }
  return (
    <div data-testid="overview-sparkline-by-source" className="space-y-1.5">
      {topSeries.map((s, i) => {
        const values = s.points.map((p) => p.searches);
        const last = values.length > 0 ? values[values.length - 1] : 0;
        const total = values.reduce((acc, v) => acc + v, 0);
        const stroke = palette[i % palette.length];
        return (
          <div
            key={s.source}
            className="flex items-center gap-2"
            data-testid={`overview-sparkline-row-${s.source}`}
          >
            <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: stroke }} aria-hidden />
            <span className="text-[11px] text-slate-700 truncate min-w-[140px]">
              {sourceLabel(s.source)}
            </span>
            <Sparkline values={values} stroke={stroke} width={220} height={28} />
            <span className="text-[11px] text-slate-500 tabular-nums ml-auto">
              {total} søk · siste dag {last}
            </span>
          </div>
        );
      })}
      <p className="text-[11px] text-slate-500 mt-1">
        Viser opptil 6 kilder sortert med trending-trafikken først.
      </p>
    </div>
  );
}

// Task #2071 — Visnings-label for `source`-feltet. Klienten sender
// `trending` (Home-widget), `trending_suggest` (modal) og `recent_suggest`
// (nylige søk i modal). Ukjente kilder vises uendret.
function sourceLabel(source: string): string {
  switch (source) {
    case "trending": return "Trending (Home-widget)";
    case "trending_suggest": return "Trending (modal)";
    case "recent_suggest": return "Nylige søk";
    case "suggest": return "Suggest (skriving)";
    case "direct": return "Direkte søk";
    case "prefix": return "Prefiks-søk";
    default: return source;
  }
}

// Task #2068 — Trending-widget effekt-måling. Splitter søk/klikk/CTR
// pr. `source`-felt og viser konvertering fra søke-attribuerte ordre
// (siste 24t-jobb setter `attribution_meta.search_source`).
function BySourceCard({ baseQs }: { baseQs: string }) {
  const q = useQuery<BySourceResponse>({
    queryKey: ["/api/admin/reports/search-analytics/by-source", baseQs],
    queryFn: () => fetchJson<BySourceResponse>(`/api/admin/reports/search-analytics/by-source${baseQs}`),
  });
  const segments = q.data?.segments ?? [];
  const totalSearches = segments.reduce((acc, s) => acc + s.searches, 0);
  return (
    <Card
      title="Effekt pr. søke-kilde"
      subtitle="Trending-widget vs. organiske søk — CTR + konvertering"
      className="mt-4"
      action={
        <a
          className="text-[12px] text-blue-700 hover:underline"
          href={`/api/admin/reports/search-analytics/export.csv${baseQs}&tab=by-source`}
          data-testid="link-export-by-source"
        >CSV</a>
      }
    >
      {q.isLoading && <StateNote testId="state-by-source-loading">Henter…</StateNote>}
      {!q.isLoading && segments.length === 0 && (
        <StateNote testId="state-by-source-empty">Ingen søke-events i perioden.</StateNote>
      )}
      {segments.length > 0 && (
        <table className="w-full text-[12px]" data-testid="table-by-source">
          <thead className="text-[11px] text-slate-500">
            <tr className="border-b border-slate-100">
              <th className="text-left py-1.5 px-2">Kilde</th>
              <th className="text-right py-1.5 px-2">Søk</th>
              <th className="text-right py-1.5 px-2">Andel</th>
              <th className="text-right py-1.5 px-2">Klikk</th>
              <th className="text-right py-1.5 px-2">CTR</th>
              <th className="text-right py-1.5 px-2">Ordre</th>
              <th className="text-right py-1.5 px-2">Kjøps-rate (søk→ordre)</th>
              <th className="text-right py-1.5 px-2">Konv. (klikk→ordre)</th>
              <th className="text-right py-1.5 px-2">Inntekt</th>
              <th className="text-right py-1.5 px-2">Kr / søk</th>
            </tr>
          </thead>
          <tbody>
            {segments.map((s) => (
              <tr key={s.source} className="border-b border-slate-50" data-testid={`row-by-source-${s.source}`}>
                <td className="py-1.5 px-2 font-semibold text-slate-800">
                  {sourceLabel(s.source)}
                </td>
                <td className="py-1.5 px-2 text-right tabular-nums" data-testid={`cell-searches-${s.source}`}>{s.searches}</td>
                <td className="py-1.5 px-2 text-right tabular-nums text-slate-500">
                  {totalSearches > 0 ? formatPct(s.searches / totalSearches) : "—"}
                </td>
                <td className="py-1.5 px-2 text-right tabular-nums">{s.clicks}</td>
                <td className="py-1.5 px-2 text-right tabular-nums" data-testid={`cell-ctr-${s.source}`}>{formatPct(s.ctr)}</td>
                <td className="py-1.5 px-2 text-right tabular-nums">{s.orders}</td>
                <td className="py-1.5 px-2 text-right tabular-nums" data-testid={`cell-purchase-rate-${s.source}`}>
                  {formatPct(s.searches > 0 ? s.orders / s.searches : 0)}
                </td>
                <td className="py-1.5 px-2 text-right tabular-nums" data-testid={`cell-conv-${s.source}`}>{formatPct(s.conversionRate)}</td>
                <td className="py-1.5 px-2 text-right tabular-nums">{formatNok(s.revenueOre)}</td>
                <td className="py-1.5 px-2 text-right tabular-nums text-slate-500">{formatNok(s.revenuePerSearchOre)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-[11px] text-slate-500 mt-2">
        Konvertering måles via daglig søke-attribusjons-jobb som lagrer kilden i <code>attribution_meta.search_source</code>.
        Trending-trafikk attribueres når brukeren klikker et trending-forslag og deretter et resultat.
      </p>
    </Card>
  );
}

// Task #2071 — Pr. kilde-fane. Viser tabellen pr. kilde + tidsserier
// (siste 30 dager) for søk, CTR og kjøps-rate slik at admin kan se om
// trending-widget-ene faktisk konverterer over tid.
function PrKildeTab({ baseQs }: { baseQs: string }) {
  const tsQ = useQuery<BySourceTimeseriesResponse>({
    queryKey: ["/api/admin/reports/search-analytics/by-source-timeseries", baseQs],
    queryFn: () =>
      fetchJson<BySourceTimeseriesResponse>(
        `/api/admin/reports/search-analytics/by-source-timeseries${baseQs}`,
      ),
  });
  const series = tsQ.data?.series ?? [];
  // Begrens til topp 6 kilder for plot — resten kan inspiseres i tabellen.
  const topSeries = series.slice(0, 6);
  const palette = ["#1e40af", "#0ea5e9", "#16a34a", "#d97706", "#9333ea", "#dc2626"];

  return (
    <div data-testid="tab-pr-kilde">
      <BySourceCard baseQs={baseQs} />

      <div className="grid grid-cols-12 gap-4 mt-4">
        <SourceTrendCard
          title="Søk pr. dag pr. kilde"
          subtitle="Volum-trend siste periode"
          metric={(p) => p.searches}
          format={(v) => String(v)}
          series={topSeries}
          palette={palette}
          state={tsQ}
          testId="card-source-ts-searches"
          className="col-span-4"
        />
        <SourceTrendCard
          title="CTR pr. dag pr. kilde"
          subtitle="Klikk / søk"
          metric={(p) => p.ctr}
          format={formatPct}
          series={topSeries}
          palette={palette}
          state={tsQ}
          testId="card-source-ts-ctr"
          className="col-span-4"
        />
        <SourceTrendCard
          title="Kjøps-rate pr. dag pr. kilde"
          subtitle="Site-search-attribuerte ordre / søk"
          metric={(p) => p.purchaseRate}
          format={formatPct}
          series={topSeries}
          palette={palette}
          state={tsQ}
          testId="card-source-ts-purchase"
          className="col-span-4"
        />
      </div>

      <div className="flex items-center justify-between gap-3 mt-2">
        <p className="text-[11px] text-slate-500">
          Tidsserien viser de {topSeries.length} kildene med flest søk i perioden.
          Kjøps-raten oppdateres etter at den daglige søke-attribusjons-jobben har
          kjørt og merket ordre med <code>attribution_meta.search_source</code>.
        </p>
        <a
          className="text-[12px] text-blue-700 hover:underline shrink-0"
          href={`/api/admin/reports/search-analytics/export.csv${baseQs}&tab=by-source-timeseries`}
          data-testid="link-export-by-source-timeseries"
        >CSV (daglig)</a>
      </div>
    </div>
  );
}

function SourceTrendCard({
  title, subtitle, metric, format, series, palette, state, testId, className,
}: {
  title: string;
  subtitle: string;
  metric: (p: BySourceTimeseriesPoint) => number;
  format: (v: number) => string;
  series: { source: string; points: BySourceTimeseriesPoint[] }[];
  palette: string[];
  state: { isLoading: boolean };
  testId: string;
  className?: string;
}) {
  const hasData = series.some((s) => s.points.some((p) => metric(p) > 0));
  return (
    <Card title={title} subtitle={subtitle} className={className}>
      {state.isLoading && <StateNote testId={`${testId}-loading`}>Henter…</StateNote>}
      {!state.isLoading && !hasData && (
        <StateNote testId={`${testId}-empty`}>Ingen data i valgt periode.</StateNote>
      )}
      {hasData && (
        <div data-testid={testId} className="space-y-1.5">
          {series.map((s, i) => {
            const values = s.points.map(metric);
            const last = values.length > 0 ? values[values.length - 1] : 0;
            const stroke = palette[i % palette.length];
            return (
              <div
                key={s.source}
                className="flex items-center gap-2"
                data-testid={`${testId}-row-${s.source}`}
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: stroke }}
                  aria-hidden
                />
                <span className="text-[11px] text-slate-700 truncate min-w-[100px]">
                  {sourceLabel(s.source)}
                </span>
                <Sparkline values={values} stroke={stroke} width={140} height={22} />
                <span className="text-[11px] text-slate-500 tabular-nums ml-auto">
                  {format(last)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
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
  // Task #2076 — kilde-filter. Trigger ny spørring mot top-endepunktet
  // med `?source=`-param slik at editorer kan se kun trending-trafikk
  // (eller kun direkte) for å vurdere hvilke spørringer trending-
  // widget-ene faktisk leverer.
  const [sourceFilter, setSourceFilter] = useState<string>("");
  const filteredQs = useMemo(() => {
    if (!sourceFilter) return baseQs;
    return baseQs ? `${baseQs}&source=${encodeURIComponent(sourceFilter)}` : `?source=${encodeURIComponent(sourceFilter)}`;
  }, [baseQs, sourceFilter]);
  const reportQ = useQuery<SearchAnalyticsResponse>({
    queryKey: ["/api/admin/reports/search-analytics", filteredQs],
    queryFn: () => fetchJson<SearchAnalyticsResponse>(`/api/admin/reports/search-analytics${filteredQs}`),
  });
  // Drilldown speiler kilde-filteret slik at klikk-tallene matcher det
  // editor ser i listen (ellers blir trending-filtrerte rader joinet
  // med drilldown-data fra alle kilder, som forvirrer).
  const drillQ = useQuery<QueryDrillDownResponse>({
    queryKey: ["/api/admin/reports/search-analytics/queries", selected, filteredQs],
    queryFn: () => fetchJson<QueryDrillDownResponse>(
      `/api/admin/reports/search-analytics/queries/${encodeURIComponent(selected!)}${filteredQs}`,
    ),
    enabled: !!selected,
  });
  const data = reportQ.data;

  return (
    <div className="grid grid-cols-12 gap-4">
      <Card title="Topp-spørringer" subtitle={data ? `${data.topQueries.length} spørringer` : "—"}
        className="col-span-7"
        action={
          <div className="flex items-center gap-3">
            <label className="text-[11px] text-slate-600 inline-flex items-center gap-1.5">
              Kilde
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="text-[12px] border border-slate-200 rounded px-2 py-1"
                data-testid="select-top-source"
              >
                <option value="">Alle</option>
                <option value="trending">Trending (Home + modal)</option>
                <option value="trending_suggest">Trending (modal)</option>
                <option value="recent_suggest">Nylige søk</option>
                <option value="suggest">Suggest (skriving)</option>
                <option value="prefix">Prefiks-søk</option>
                <option value="direct">Direkte søk</option>
              </select>
            </label>
            <a className="text-[12px] text-blue-700 hover:underline"
              href={`/api/admin/reports/search-analytics/export.csv${filteredQs}&tab=top`}
              data-testid="link-export-top">CSV</a>
          </div>
        }>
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
            {/* Task #2076 — Trending-kolonne. Vises alltid (verdi 0 er
                også informativt: «trending-widgeten driver ingen trafikk
                hit»). */}
            <span data-testid={`text-trending-${row.queryNorm}`} title="Søk fra trending-widgetene (Home + modal-suggest)">
              <span className="text-slate-500">Trending:</span>{" "}
              <span className={`font-semibold ${row.trendingSearches > 0 ? "text-amber-700" : "text-slate-400"}`}>
                {row.trendingSearches}
              </span>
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
type AbVariant = {
  key: string;
  label: string;
  weights?: { fts?: number; trigram?: number; personalized?: number };
};
type AbExperiment = {
  id: string;
  name: string;
  description?: string | null;
  status: "draft" | "active" | "paused" | "ended";
  trafficSplit: number;
  variants: AbVariant[];
  // Task #2074 — opt-in auto-stopp ved klar signifikant vinner.
  autoStopOnWinner?: boolean;
  autoStopWinnerKey?: string | null;
  autoStopDecidedAt?: string | null;
  // Task #2173 — auto-rollout av vinner-variantens weights som ny baseline.
  autoRolloutWinner?: boolean;
  autoRolloutAppliedAt?: string | null;
};
const AB_STATUSES: AbExperiment["status"][] = ["draft", "active", "paused", "ended"];

function AbTestTab({ baseQs }: { baseQs: string }) {
  const qc = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<AbExperiment | null>(null);
  // Task #2063 — drill-down: hvilke produkter ble vist for valgt variant.
  const [selectedVariant, setSelectedVariant] = useState<{ experimentId: string; variantKey: string } | null>(null);
  const expsQ = useQuery({
    queryKey: ["search-ab-experiments"],
    queryFn: async () => {
      const r = await fetch(`/api/admin/search-ab-experiments`, { credentials: "include" });
      if (!r.ok) throw new Error("kunne ikke laste AB-eksperimenter");
      return r.json() as Promise<{ experiments: AbExperiment[] }>;
    },
  });
  const reportQ = useQuery({
    queryKey: ["search-ab-report", baseQs],
    queryFn: async () => {
      const r = await fetch(`/api/admin/reports/search-ab${baseQs}`, { credentials: "include" });
      if (!r.ok) throw new Error("kunne ikke laste AB-rapport");
      return r.json() as Promise<{
        variants: Array<{
          tag: string; experimentId: string; variantKey: string;
          searches: number; clicks: number; ctr: number;
          isControl: boolean; controlCtr: number | null;
          lift: number | null; pValue: number | null;
          confidenceLow: number | null; confidenceHigh: number | null;
          recommendation: "winner" | "loser" | "needs_more_data" | "control" | "inconclusive";
          minSamplePerVariant: number; significanceAlpha: number;
        }>;
        config: { minSamplePerVariant: number; significanceAlpha: number };
      }>;
    },
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["search-ab-experiments"] });
  const patchMut = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<AbExperiment> }) => {
      const r = await fetch(`/api/admin/search-ab-experiments/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "patch_failed");
      return r.json();
    },
    onSuccess: invalidate,
  });
  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/search-ab-experiments/${id}`, { method: "DELETE", credentials: "include" });
      if (!r.ok) throw new Error("delete_failed");
      return r.json();
    },
    onSuccess: invalidate,
  });
  const exps = expsQ.data?.experiments ?? [];
  const variants = reportQ.data?.variants ?? [];
  const openCreate = () => { setEditing(null); setEditorOpen(true); };
  const openEdit = (e: AbExperiment) => { setEditing(e); setEditorOpen(true); };
  const onDelete = (e: AbExperiment) => {
    if (!confirm(`Slette eksperiment "${e.name}"?`)) return;
    deleteMut.mutate(e.id);
  };
  return (
    <>
      <Card
        title="Aktive eksperimenter"
        subtitle="re-rank-varianter for søke-resultater"
        action={
          <button
            type="button"
            onClick={openCreate}
            className="text-[12px] px-3 py-1.5 bg-slate-800 text-white rounded hover:bg-slate-700"
            data-testid="button-ab-new"
          >
            Nytt eksperiment
          </button>
        }
      >
        {exps.length === 0 ? (
          <div className="text-[12px] text-slate-500" data-testid="empty-ab">Ingen eksperimenter opprettet ennå.</div>
        ) : (
          <table className="w-full text-[12px]" data-testid="table-ab-experiments">
            <thead><tr className="text-slate-500 text-left">
              <th className="pb-1">Navn</th><th className="pb-1">Status</th><th className="pb-1">Trafikk %</th><th className="pb-1">Varianter</th><th className="pb-1 text-right">Handlinger</th>
            </tr></thead>
            <tbody>
              {exps.map((e) => (
                <tr key={e.id} className="border-t border-slate-100 align-middle" data-testid={`row-ab-${e.id}`}>
                  <td className="py-1.5">{e.name}</td>
                  <td className="py-1.5">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] ${
                      e.status === "active" ? "bg-emerald-100 text-emerald-800" :
                      e.status === "paused" ? "bg-amber-100 text-amber-800" :
                      e.status === "ended" ? "bg-slate-200 text-slate-700" :
                      "bg-slate-100 text-slate-600"
                    }`} data-testid={`status-ab-${e.id}`}>{e.status}</span>
                  </td>
                  <td className="py-1.5 tabular-nums">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      defaultValue={e.trafficSplit}
                      onBlur={(ev) => {
                        const v = Math.max(0, Math.min(100, Math.round(Number(ev.target.value))));
                        if (v !== e.trafficSplit) patchMut.mutate({ id: e.id, patch: { trafficSplit: v } });
                      }}
                      className="w-16 px-1.5 py-0.5 border border-slate-300 rounded text-[12px] tabular-nums"
                      data-testid={`input-ab-traffic-${e.id}`}
                    />
                  </td>
                  <td className="py-1.5">
                    {e.variants.map((v) => v.key).join(", ")}
                    {e.autoStopOnWinner && !e.autoStopWinnerKey && (
                      <span
                        className="ml-2 inline-block px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px]"
                        title="Settes til ended automatisk når én variant vinner klart"
                        data-testid={`badge-ab-auto-stop-${e.id}`}
                      >
                        auto-stopp
                      </span>
                    )}
                    {e.autoStopWinnerKey && (
                      <span
                        className="ml-2 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px]"
                        title={
                          e.autoStopDecidedAt
                            ? `Auto-stoppet ${new Date(e.autoStopDecidedAt).toLocaleString("nb-NO")}`
                            : "Auto-stoppet"
                        }
                        data-testid={`badge-ab-winner-${e.id}`}
                      >
                        vinner: {e.autoStopWinnerKey}
                      </span>
                    )}
                    {e.autoRolloutAppliedAt && (
                      <span
                        className="ml-2 inline-block px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px]"
                        title={`Vinner-vektene ble rullet ut som ny baseline ${new Date(e.autoRolloutAppliedAt).toLocaleString("nb-NO")}`}
                        data-testid={`badge-ab-rolled-out-${e.id}`}
                      >
                        rullet ut
                      </span>
                    )}
                    {e.autoRolloutWinner && !e.autoRolloutAppliedAt && e.autoStopOnWinner && !e.autoStopWinnerKey && (
                      <span
                        className="ml-2 inline-block px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 text-[10px] border border-violet-200"
                        title="Vinner-vektene rulles ut automatisk når auto-stopp triggrer"
                        data-testid={`badge-ab-auto-rollout-${e.id}`}
                      >
                        auto-rollout
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      {e.status === "active" ? (
                        <button onClick={() => patchMut.mutate({ id: e.id, patch: { status: "paused" } })}
                          className="text-[11px] text-amber-700 hover:underline" data-testid={`button-ab-pause-${e.id}`}>Pause</button>
                      ) : (
                        <button onClick={() => patchMut.mutate({ id: e.id, patch: { status: "active" } })}
                          className="text-[11px] text-emerald-700 hover:underline" data-testid={`button-ab-activate-${e.id}`}>Aktiver</button>
                      )}
                      <button onClick={() => openEdit(e)} className="text-[11px] text-slate-700 hover:underline" data-testid={`button-ab-edit-${e.id}`}>Rediger</button>
                      <button onClick={() => onDelete(e)} className="text-[11px] text-red-600 hover:underline" data-testid={`button-ab-delete-${e.id}`}>Slett</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {patchMut.isError && <div className="mt-2 text-[11px] text-red-600" data-testid="error-ab-patch">Kunne ikke oppdatere eksperiment.</div>}
      </Card>
      {editorOpen && (
        <AbExperimentEditor
          initial={editing}
          onClose={() => setEditorOpen(false)}
          onSaved={() => { setEditorOpen(false); invalidate(); }}
        />
      )}
      <Card
        title="Variant-resultater"
        subtitle={
          reportQ.data?.config
            ? `CTR pr. variant · two-proportion z-test (α=${reportQ.data.config.significanceAlpha}, min ${reportQ.data.config.minSamplePerVariant} søk/variant) · klikk en rad for å se produkter`
            : "Klikk en rad for å se hvilke produkter ble vist"
        }
        className="mt-4"
      >
        {variants.length === 0 ? (
          <div className="text-[12px] text-slate-500" data-testid="empty-ab-report">Ingen AB-events i perioden.</div>
        ) : (
          <table className="w-full text-[12px]" data-testid="table-ab-report">
            <thead><tr className="text-slate-500 text-left">
              <th className="pb-1">Variant</th>
              <th className="pb-1">Søk</th>
              <th className="pb-1">Klikk</th>
              <th className="pb-1">CTR</th>
              <th className="pb-1">Lift vs kontroll</th>
              <th className="pb-1">95 % KI</th>
              <th className="pb-1">p-verdi</th>
              <th className="pb-1">Status</th>
              <th className="pb-1">Anbefaling</th>
              <th className="pb-1"></th>
            </tr></thead>
            <tbody>
              {variants.map((v) => {
                const isOpen = selectedVariant?.experimentId === v.experimentId && selectedVariant?.variantKey === v.variantKey;
                return (
                  <AbReportRow
                    key={v.tag}
                    v={v}
                    isOpen={isOpen}
                    onSelect={() => {
                      if (v.isControl) return;
                      setSelectedVariant(isOpen ? null : { experimentId: v.experimentId, variantKey: v.variantKey });
                    }}
                  />
                );
              })}
            </tbody>
          </table>
        )}
        {selectedVariant && (
          <AbVariantProductsPanel
            experimentId={selectedVariant.experimentId}
            variantKey={selectedVariant.variantKey}
            baseQs={baseQs}
            onClose={() => setSelectedVariant(null)}
          />
        )}
      </Card>
      <AbTimeseriesCard baseQs={baseQs} />
    </>
  );
}

// Task #2075 — daglig CTR-graf pr. variant. Henter
// /api/admin/reports/search-ab/timeseries og pivoterer punktene til én linje
// pr. variant-tag. Hjelper redaksjonen å se om vinneren holder seg over tid
// eller om effekten er en novelty-effekt som forsvinner.
interface AbTimeseriesPoint {
  day: string; experimentId: string; variantKey: string; tag: string;
  searches: number; clicks: number; ctr: number;
}
interface AbTimeseriesResponse {
  rangeFrom: string; rangeTo: string;
  points: AbTimeseriesPoint[];
}
const AB_LINE_COLORS = [
  "#0f172a", "#2563eb", "#16a34a", "#db2777", "#f59e0b",
  "#7c3aed", "#dc2626", "#0891b2", "#65a30d", "#9333ea",
];

function AbTimeseriesCard({ baseQs }: { baseQs: string }) {
  const q = useQuery({
    queryKey: ["search-ab-timeseries", baseQs],
    queryFn: async () => {
      const r = await fetch(`/api/admin/reports/search-ab/timeseries${baseQs}`, { credentials: "include" });
      if (!r.ok) throw new Error("kunne ikke laste AB-tidsserie");
      return r.json() as Promise<AbTimeseriesResponse>;
    },
  });
  const [experimentId, setExperimentId] = useState<string | "">("");
  const { experiments, chartData, lineKeys, activeExp } = useMemo(() => {
    const points = q.data?.points ?? [];
    const expSet = new Map<string, string>();
    for (const p of points) {
      if (p.experimentId && !expSet.has(p.experimentId)) expSet.set(p.experimentId, p.experimentId);
    }
    const experiments = Array.from(expSet.keys()).sort();
    // Hvis det manuelt valgte eksperimentet ikke lenger finnes i datasettet
    // (typisk etter periode/front-bytte), fall tilbake til første tilgjengelige
    // i stedet for å vise tom graf.
    const activeExp = experimentId && experiments.includes(experimentId)
      ? experimentId
      : experiments[0] ?? "";
    const filtered = points.filter((p) => p.experimentId === activeExp);
    const dayMap = new Map<string, Record<string, number | string>>();
    const variantSet = new Set<string>();
    for (const p of filtered) {
      variantSet.add(p.variantKey);
      const row = dayMap.get(p.day) ?? { day: p.day };
      row[p.variantKey] = Number((p.ctr * 100).toFixed(2));
      dayMap.set(p.day, row);
    }
    const chartData = Array.from(dayMap.values()).sort((a, b) => String(a.day).localeCompare(String(b.day)));
    const lineKeys = Array.from(variantSet).sort((a, b) => {
      if (a === "control") return -1;
      if (b === "control") return 1;
      return a.localeCompare(b);
    });
    return { experiments, chartData, lineKeys, activeExp };
  }, [q.data, experimentId]);
  return (
    <Card
      title="Daglig CTR pr. variant"
      subtitle="Følg om vinneren holder seg eller om effekten falmer over tid"
      className="mt-4"
      action={
        experiments.length > 1 ? (
          <select
            value={activeExp}
            onChange={(e) => setExperimentId(e.target.value)}
            className="text-[12px] border border-slate-300 rounded px-2 py-1"
            data-testid="select-ab-timeseries-experiment"
          >
            {experiments.map((id) => (
              <option key={id} value={id}>{id}</option>
            ))}
          </select>
        ) : null
      }
    >
      {q.isLoading && <div className="text-[12px] text-slate-500" data-testid="state-ab-timeseries-loading">Henter…</div>}
      {q.isError && <div className="text-[12px] text-red-600" data-testid="state-ab-timeseries-error">Kunne ikke laste tidsserie.</div>}
      {q.data && chartData.length === 0 && (
        <div className="text-[12px] text-slate-500" data-testid="empty-ab-timeseries">Ingen AB-events i perioden.</div>
      )}
      {q.data && chartData.length > 0 && (
        <div data-testid="chart-ab-timeseries" style={{ width: "100%", height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="day" tick={{ fontSize: 11 }} />
              <YAxis
                tick={{ fontSize: 11 }}
                tickFormatter={(v) => `${Number(v).toFixed(1)} %`}
                width={56}
              />
              <RTooltip
                formatter={(value: number | string) => [`${Number(value).toFixed(2)} %`, "CTR"]}
                labelFormatter={(label) => `Dag: ${label}`}
                contentStyle={{ fontSize: 11 }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {lineKeys.map((key, idx) => (
                <Line
                  key={key}
                  type="monotone"
                  dataKey={key}
                  name={key}
                  stroke={AB_LINE_COLORS[idx % AB_LINE_COLORS.length]}
                  strokeWidth={key === "control" ? 2.5 : 2}
                  strokeDasharray={key === "control" ? "4 2" : undefined}
                  dot={false}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

interface AbVariantProductsResponse {
  experimentId: string; variantKey: string;
  rangeFrom: string; rangeTo: string;
  variantTotals: { clicks: number };
  controlTotals: { clicks: number };
  products: Array<{
    productSlug: string;
    variant: { impressions: number; clicks: number; ctr: number; clickShare: number };
    control: { impressions: number; clicks: number; ctr: number; clickShare: number };
    diffClickShare: number;
    pValue: number | null;
    significant: boolean;
    minImpressions: number;
    significanceAlpha: number;
  }>;
  config?: { minImpressionsPerProduct: number; significanceAlpha: number };
}

function AbVariantProductsPanel({ experimentId, variantKey, baseQs, onClose }: {
  experimentId: string; variantKey: string; baseQs: string; onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ["search-ab-products", experimentId, variantKey, baseQs],
    queryFn: async () => {
      const sep = baseQs ? `${baseQs}&` : "?";
      const r = await fetch(
        `/api/admin/reports/search-ab/${encodeURIComponent(experimentId)}/products${sep}variantKey=${encodeURIComponent(variantKey)}`,
        { credentials: "include" },
      );
      if (!r.ok) throw new Error("kunne ikke laste produkter for variant");
      return r.json() as Promise<AbVariantProductsResponse>;
    },
  });
  return (
    <div className="mt-4 border border-slate-200 rounded-md bg-slate-50/50 p-3" data-testid={`panel-ab-products-${experimentId}-${variantKey}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="text-[12px] text-slate-700">
          Produkter vist i variant <span className="font-semibold">«{variantKey}»</span> vs control
          {q.data && (
            <span className="text-[11px] text-slate-500 ml-2">
              ({q.data.variantTotals.clicks} klikk · control {q.data.controlTotals.clicks} klikk)
              {q.data.config && (
                <> · signifikans testet på CTR (klikk/visninger), z-test α={q.data.config.significanceAlpha}, min {q.data.config.minImpressionsPerProduct} visn./produkt</>
              )}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <a
            className="text-[11px] text-blue-700 hover:underline"
            href={`/api/admin/reports/search-analytics/export.csv${baseQs ? `${baseQs}&` : "?"}tab=ab-products&experimentId=${encodeURIComponent(experimentId)}&variantKey=${encodeURIComponent(variantKey)}`}
            data-testid={`link-export-ab-products-${experimentId}-${variantKey}`}
          >CSV</a>
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] text-slate-500 hover:text-slate-800"
            data-testid="button-ab-products-close"
          >
            Lukk
          </button>
        </div>
      </div>
      {q.isLoading && <div className="text-[12px] text-slate-500" data-testid="state-ab-products-loading">Henter…</div>}
      {q.isError && <div className="text-[12px] text-red-600" data-testid="state-ab-products-error">Kunne ikke laste produkter.</div>}
      {q.data && q.data.products.length === 0 && (
        <div className="text-[12px] text-slate-500" data-testid="empty-ab-products">Ingen produkt-events for denne varianten i perioden.</div>
      )}
      {q.data && q.data.products.length > 0 && (
        <table className="w-full text-[11px]" data-testid="table-ab-products">
          <thead><tr className="text-slate-500 text-left">
            <th className="pb-1">Produkt</th>
            <th className="pb-1 text-right">Variant<br/>visn.</th>
            <th className="pb-1 text-right">Variant<br/>klikk</th>
            <th className="pb-1 text-right">Variant<br/>klikk-andel</th>
            <th className="pb-1 text-right">Control<br/>visn.</th>
            <th className="pb-1 text-right">Control<br/>klikk</th>
            <th className="pb-1 text-right">Control<br/>klikk-andel</th>
            <th className="pb-1 text-right">Δ klikk-andel</th>
            <th className="pb-1 text-right">p-verdi</th>
            <th className="pb-1">Signifikans</th>
          </tr></thead>
          <tbody>
            {q.data.products.map((p) => {
              const diffPct = p.diffClickShare * 100;
              const sign = diffPct >= 0 ? "+" : "";
              const tone = Math.abs(diffPct) < 0.05 ? "text-slate-500" : diffPct > 0 ? "text-emerald-700" : "text-red-700";
              const ctrDiff = p.variant.ctr - p.control.ctr;
              const sigBadge = (() => {
                if (p.pValue === null) {
                  return { label: "For lite data", cls: "bg-amber-100 text-amber-800" };
                }
                if (!p.significant) {
                  return { label: "Ikke signifikant", cls: "bg-slate-100 text-slate-600" };
                }
                return ctrDiff >= 0
                  ? { label: "Signifikant ↑", cls: "bg-emerald-100 text-emerald-800" }
                  : { label: "Signifikant ↓", cls: "bg-rose-100 text-rose-800" };
              })();
              return (
                <tr key={p.productSlug} className="border-t border-slate-100 align-top" data-testid={`row-ab-product-${p.productSlug}`}>
                  <td className="py-1 font-mono text-slate-800">{p.productSlug}</td>
                  <td className="py-1 text-right tabular-nums">{p.variant.impressions}</td>
                  <td className="py-1 text-right tabular-nums">{p.variant.clicks}</td>
                  <td className="py-1 text-right tabular-nums">{formatPct(p.variant.clickShare)}</td>
                  <td className="py-1 text-right tabular-nums text-slate-500">{p.control.impressions}</td>
                  <td className="py-1 text-right tabular-nums text-slate-500">{p.control.clicks}</td>
                  <td className="py-1 text-right tabular-nums text-slate-500">{formatPct(p.control.clickShare)}</td>
                  <td className={`py-1 text-right tabular-nums font-semibold ${tone}`} data-testid={`text-ab-diff-${p.productSlug}`}>
                    {sign}{diffPct.toFixed(1)} %
                  </td>
                  <td className="py-1 text-right tabular-nums text-slate-700" data-testid={`text-ab-product-pvalue-${p.productSlug}`}>
                    {formatPValue(p.pValue)}
                  </td>
                  <td className="py-1">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[10px] ${sigBadge.cls}`}
                      data-testid={`badge-ab-product-significance-${p.productSlug}`}
                    >
                      {sigBadge.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

type AbReportVariant = {
  tag: string; experimentId: string; variantKey: string;
  searches: number; clicks: number; ctr: number;
  isControl: boolean; controlCtr: number | null;
  lift: number | null; pValue: number | null;
  confidenceLow: number | null; confidenceHigh: number | null;
  recommendation: "winner" | "loser" | "needs_more_data" | "control" | "inconclusive";
  minSamplePerVariant: number; significanceAlpha: number;
};

function formatSignedPctPoints(diff: number | null): string {
  if (diff === null || !Number.isFinite(diff)) return "—";
  const pp = diff * 100;
  const sign = pp >= 0 ? "+" : "";
  return `${sign}${pp.toFixed(2).replace(".", ",")} pp`;
}
function formatPValue(p: number | null): string {
  if (p === null || !Number.isFinite(p)) return "—";
  if (p < 0.001) return "< 0,001";
  return p.toFixed(3).replace(".", ",");
}

function AbReportRow({ v, isOpen, onSelect }: {
  v: AbReportVariant;
  isOpen: boolean;
  onSelect: () => void;
}) {
  const badge = (() => {
    switch (v.recommendation) {
      case "control":
        return { label: "Kontroll", cls: "bg-slate-100 text-slate-700" };
      case "winner":
        return { label: "Vinner", cls: "bg-emerald-100 text-emerald-800" };
      case "loser":
        return { label: "Tapende", cls: "bg-rose-100 text-rose-800" };
      case "needs_more_data":
        return { label: "Trenger mer data", cls: "bg-amber-100 text-amber-800" };
      case "inconclusive":
      default:
        return { label: "Ikke signifikant", cls: "bg-slate-100 text-slate-600" };
    }
  })();
  const advice = (() => {
    if (v.recommendation === "control") return "—";
    if (v.recommendation === "winner") {
      return "Avslutt eksperimentet og rull ut variant til 100 %.";
    }
    if (v.recommendation === "loser") {
      return "Avslutt eksperimentet og forkast variant.";
    }
    if (v.recommendation === "needs_more_data") {
      const need = v.minSamplePerVariant;
      const have = v.searches;
      const remaining = Math.max(0, need - have);
      return `La kjøre videre — minst ${need} søk pr. variant kreves (mangler ${remaining}).`;
    }
    return "La kjøre videre — ingen signifikant forskjell ennå.";
  })();
  const ci = v.confidenceLow !== null && v.confidenceHigh !== null
    ? `${formatSignedPctPoints(v.confidenceLow)} … ${formatSignedPctPoints(v.confidenceHigh)}`
    : "—";
  return (
    <tr
      className={`border-t border-slate-100 align-top ${v.isControl ? "" : "cursor-pointer hover:bg-slate-50"} ${isOpen ? "bg-slate-50" : ""}`}
      onClick={onSelect}
      data-testid={`row-ab-variant-${v.tag}`}
    >
      <td className="py-1">
        <div className="font-medium text-slate-800">{v.variantKey}</div>
        {v.isControl && <div className="text-[10px] text-slate-500">kontroll</div>}
      </td>
      <td className="py-1 tabular-nums">{v.searches}</td>
      <td className="py-1 tabular-nums">{v.clicks}</td>
      <td className="py-1 tabular-nums">{formatPct(v.ctr)}</td>
      <td className="py-1 tabular-nums" data-testid={`text-ab-lift-${v.tag}`}>
        {v.isControl ? "—" : formatSignedPctPoints(v.lift)}
      </td>
      <td className="py-1 tabular-nums text-slate-600" data-testid={`text-ab-ci-${v.tag}`}>
        {v.isControl ? "—" : ci}
      </td>
      <td className="py-1 tabular-nums" data-testid={`text-ab-pvalue-${v.tag}`}>
        {v.isControl ? "—" : formatPValue(v.pValue)}
      </td>
      <td className="py-1">
        <span
          className={`inline-block px-1.5 py-0.5 rounded text-[11px] ${badge.cls}`}
          data-testid={`badge-ab-recommendation-${v.tag}`}
        >
          {badge.label}
        </span>
      </td>
      <td className="py-1 text-[11px] text-slate-700" data-testid={`text-ab-advice-${v.tag}`}>
        {advice}
      </td>
      <td className="py-1 text-right text-[11px] text-slate-500">
        {v.isControl ? "" : (isOpen ? "Skjul" : "Produkter ▸")}
      </td>
    </tr>
  );
}

function AbExperimentEditor({
  initial,
  onClose,
  onSaved,
}: {
  initial: AbExperiment | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!initial;
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState<AbExperiment["status"]>(initial?.status ?? "draft");
  const [trafficSplit, setTrafficSplit] = useState<number>(initial?.trafficSplit ?? 100);
  // Task #2074 — opt-in auto-stopp ved klar signifikant vinner.
  const [autoStopOnWinner, setAutoStopOnWinner] = useState<boolean>(initial?.autoStopOnWinner ?? false);
  // Task #2173 — opt-in auto-rollout av vinner-vekter som ny baseline.
  const [autoRolloutWinner, setAutoRolloutWinner] = useState<boolean>(initial?.autoRolloutWinner ?? false);
  const [variants, setVariants] = useState<AbVariant[]>(
    initial?.variants && initial.variants.length > 0
      ? initial.variants
      : [
          { key: "control", label: "Kontroll" },
          { key: "variant_a", label: "Variant A", weights: { personalized: 1.1 } },
        ],
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const updateVariant = (idx: number, patch: Partial<AbVariant>) => {
    setVariants((prev) => prev.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
  };
  const updatePersonalizedWeight = (idx: number, value: number | null) => {
    setVariants((prev) =>
      prev.map((v, i) => {
        if (i !== idx) return v;
        if (value === null) {
          const { weights, ...rest } = v;
          if (!weights) return v;
          const next = { ...weights };
          delete next.personalized;
          if (Object.keys(next).length === 0) return rest as AbVariant;
          return { ...v, weights: next };
        }
        return { ...v, weights: { ...(v.weights ?? {}), personalized: value } };
      }),
    );
  };
  const addVariant = () => {
    const used = new Set(variants.map((v) => v.key));
    let i = variants.length;
    let key = `variant_${String.fromCharCode(96 + i)}`;
    while (used.has(key)) { i += 1; key = `variant_${i}`; }
    setVariants((prev) => [...prev, { key, label: `Variant ${variants.length}` }]);
  };
  const removeVariant = (idx: number) => {
    setVariants((prev) => prev.filter((_, i) => i !== idx));
  };

  const validate = (): string | null => {
    if (!name.trim()) return "Navn er påkrevd";
    if (trafficSplit < 0 || trafficSplit > 100) return "Trafikk-split må være mellom 0 og 100";
    if (variants.length < 2) return "Minst to varianter er påkrevd";
    if (variants.length > 8) return "Maks åtte varianter";
    if (!variants.some((v) => v.key === "control")) return "Minst én variant må ha key 'control'";
    const keys = variants.map((v) => v.key);
    if (new Set(keys).size !== keys.length) return "Variant-keys må være unike";
    for (const v of variants) {
      if (!v.key.match(/^[a-z0-9_-]+$/i)) return `Ugyldig key '${v.key}' (kun a-z, 0-9, _ og -)`;
      if (!v.label.trim()) return `Variant '${v.key}' mangler label`;
      if (v.weights?.personalized != null && (v.weights.personalized < 0 || v.weights.personalized > 5)) {
        return `Personalisert vekt for '${v.key}' må være 0..5`;
      }
    }
    return null;
  };

  const submit = async () => {
    const v = validate();
    if (v) { setError(v); return; }
    setError(null);
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description?.trim() || null,
        status,
        trafficSplit,
        autoStopOnWinner,
        autoRolloutWinner,
        variants: variants.map((vv) => ({
          key: vv.key.trim(),
          label: vv.label.trim(),
          ...(vv.weights && Object.keys(vv.weights).length > 0 ? { weights: vv.weights } : {}),
        })),
      };
      const url = isEdit ? `/api/admin/search-ab-experiments/${initial!.id}` : `/api/admin/search-ab-experiments`;
      const method = isEdit ? "PATCH" : "POST";
      const r = await fetch(url, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error ?? `${method.toLowerCase()}_failed`);
      }
      onSaved();
    } catch (e: any) {
      setError(e?.message ?? "Lagring feilet");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-6 overflow-y-auto"
      onClick={onClose}
      data-testid="modal-ab-editor"
    >
      <div
        className="bg-white rounded-md shadow-xl w-full max-w-2xl my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between px-5 py-3 border-b border-slate-200">
          <div>
            <div className="text-[14px] font-semibold text-slate-800">
              {isEdit ? "Rediger eksperiment" : "Nytt AB-eksperiment"}
            </div>
            <div className="text-[11px] text-slate-500">
              Re-rank-varianter for søke-resultater. Minst én variant må hete <code className="font-mono">control</code>.
            </div>
          </div>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-800 text-[18px]" data-testid="button-ab-close" aria-label="Lukk">×</button>
        </div>
        <div className="px-5 py-4 space-y-4">
          <label className="block text-[12px]">
            <span className="text-slate-600">Navn</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded text-[13px]"
              data-testid="input-ab-name"
              autoFocus
            />
          </label>
          <label className="block text-[12px]">
            <span className="text-slate-600">Beskrivelse (valgfritt)</span>
            <textarea
              value={description ?? ""}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded text-[13px]"
              data-testid="input-ab-description"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12px]">
              <span className="text-slate-600">Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AbExperiment["status"])}
                className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded text-[13px]"
                data-testid="select-ab-status"
              >
                {AB_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="block text-[12px]">
              <span className="text-slate-600">Trafikk-split (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={trafficSplit}
                onChange={(e) => setTrafficSplit(Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))))}
                className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded text-[13px] tabular-nums"
                data-testid="input-ab-traffic-split"
              />
            </label>
          </div>
          <label className="flex items-start gap-2 text-[12px] border border-slate-200 rounded p-2.5 bg-slate-50">
            <input
              type="checkbox"
              checked={autoStopOnWinner}
              onChange={(e) => setAutoStopOnWinner(e.target.checked)}
              className="mt-0.5"
              data-testid="checkbox-ab-auto-stop"
            />
            <span>
              <span className="text-slate-800 font-medium">Auto-stopp ved signifikant vinner</span>
              <span className="block text-[11px] text-slate-500 mt-0.5">
                Setter status til <code className="font-mono">ended</code> automatisk når én variant
                har p&lt;0,05, positiv lift og minst 100 søk pr. variant. Vinner-key lagres,
                hendelsen logges og admin får e-post.
              </span>
            </span>
          </label>
          <label className={`flex items-start gap-2 text-[12px] border rounded p-2.5 ${
            autoStopOnWinner ? "border-violet-200 bg-violet-50" : "border-slate-200 bg-slate-50 opacity-60"
          }`}>
            <input
              type="checkbox"
              checked={autoRolloutWinner}
              disabled={!autoStopOnWinner}
              onChange={(e) => setAutoRolloutWinner(e.target.checked)}
              className="mt-0.5"
              data-testid="checkbox-ab-auto-rollout"
            />
            <span>
              <span className="text-slate-800 font-medium">Rull også ut vinner-varianten</span>
              <span className="block text-[11px] text-slate-500 mt-0.5">
                Når auto-stopp triggrer, kopieres vinner-variantens vekter til front-konfigen
                som ny baseline. Alle visitors (også de utenfor eksperimentet) får den nye
                rangeringen umiddelbart. Krever at auto-stopp er på.
              </span>
            </span>
          </label>
          {initial?.autoRolloutAppliedAt && (
            <div
              className="text-[11px] text-violet-800 bg-violet-50 border border-violet-200 rounded px-2.5 py-2"
              data-testid="text-ab-auto-rollout-applied"
            >
              Vinner-vektene ble rullet ut som ny baseline {new Date(initial.autoRolloutAppliedAt).toLocaleString("nb-NO")}.
            </div>
          )}
          {initial?.autoStopWinnerKey && (
            <div
              className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-2"
              data-testid="text-ab-auto-stop-winner"
            >
              Auto-stoppet
              {initial.autoStopDecidedAt
                ? ` ${new Date(initial.autoStopDecidedAt).toLocaleString("nb-NO")}`
                : ""}
              {" "}— vinner: <code className="font-mono">{initial.autoStopWinnerKey}</code>
            </div>
          )}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[12px] text-slate-600">Varianter (2–8)</span>
              <button
                type="button"
                onClick={addVariant}
                disabled={variants.length >= 8}
                className="text-[11px] text-slate-700 hover:underline disabled:text-slate-400 disabled:no-underline"
                data-testid="button-ab-add-variant"
              >
                + Legg til variant
              </button>
            </div>
            <div className="space-y-2">
              {variants.map((v, idx) => {
                const personalized = v.weights?.personalized;
                const sliderValue = personalized ?? 1;
                return (
                  <div key={idx} className="border border-slate-200 rounded p-2.5" data-testid={`row-ab-variant-edit-${idx}`}>
                    <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                      <label className="block text-[11px]">
                        <span className="text-slate-500">Key</span>
                        <input
                          value={v.key}
                          onChange={(e) => updateVariant(idx, { key: e.target.value })}
                          placeholder="control / variant_a"
                          className="mt-0.5 w-full px-2 py-1 border border-slate-300 rounded text-[12px] font-mono"
                          data-testid={`input-ab-variant-key-${idx}`}
                        />
                      </label>
                      <label className="block text-[11px]">
                        <span className="text-slate-500">Label</span>
                        <input
                          value={v.label}
                          onChange={(e) => updateVariant(idx, { label: e.target.value })}
                          className="mt-0.5 w-full px-2 py-1 border border-slate-300 rounded text-[12px]"
                          data-testid={`input-ab-variant-label-${idx}`}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => removeVariant(idx)}
                        disabled={variants.length <= 2}
                        className="text-[11px] text-red-600 hover:underline disabled:text-slate-400 disabled:no-underline pb-1"
                        data-testid={`button-ab-variant-remove-${idx}`}
                      >
                        Fjern
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                        <input
                          type="checkbox"
                          checked={personalized != null}
                          onChange={(e) => updatePersonalizedWeight(idx, e.target.checked ? 1.1 : null)}
                          data-testid={`checkbox-ab-personalized-${idx}`}
                        />
                        Personalisert vekt
                      </label>
                      {personalized != null && (
                        <>
                          <input
                            type="range"
                            min={0}
                            max={5}
                            step={0.05}
                            value={sliderValue}
                            onChange={(e) => updatePersonalizedWeight(idx, Number(e.target.value))}
                            className="flex-1"
                            data-testid={`slider-ab-personalized-${idx}`}
                          />
                          <span className="text-[11px] tabular-nums text-slate-700 w-10 text-right" data-testid={`text-ab-personalized-${idx}`}>
                            {sliderValue.toFixed(2)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {error && (
            <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1.5" data-testid="error-ab-editor">
              {error}
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="text-[12px] px-3 py-1.5 border border-slate-300 rounded hover:bg-slate-50"
            data-testid="button-ab-cancel"
          >
            Avbryt
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={saving}
            className="text-[12px] px-3 py-1.5 bg-slate-800 text-white rounded hover:bg-slate-700 disabled:opacity-50"
            data-testid="button-ab-save"
          >
            {saving ? "Lagrer…" : isEdit ? "Lagre endringer" : "Opprett eksperiment"}
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Task #2517 — Rec-AB: lift-rapport for anbefalings-widgets per
// AB-variant. Bygger på samme variant_key-tildeling som søke-AB, men
// aggregerer recommendation_events (impression/click/add_to_cart/
// purchase) per (variant_key, block_type) slik at editor kan se hvilke
// rec-blokker en variant faktisk løfter.
// =====================================================================
interface RecAbVariant {
  tag: string; variantKey: string;
  impressions: number; clicks: number; ctr: number;
  addToCarts: number; purchases: number; conversionRate: number;
  isControl: boolean; controlCtr: number | null;
  lift: number | null; pValue: number | null;
  confidenceLow: number | null; confidenceHigh: number | null;
  recommendation: "winner" | "loser" | "needs_more_data" | "control" | "inconclusive";
}
interface RecAbBlockReport { blockType: string; variants: RecAbVariant[] }
interface RecAbReportResponse {
  experimentId: string; rangeFrom: string; rangeTo: string;
  blocks: RecAbBlockReport[];
  config: { minSamplePerVariant: number; significanceAlpha: number };
}
interface RecAbExperimentsListResponse {
  rangeFrom: string; rangeTo: string;
  experiments: Array<{ experimentId: string; impressions: number; clicks: number; variantCount: number }>;
}

function RecAbTab({ baseQs }: { baseQs: string }) {
  const [experimentId, setExperimentId] = useState<string>("");
  const expsQ = useQuery<RecAbExperimentsListResponse>({
    queryKey: ["rec-ab-experiments", baseQs],
    queryFn: () => fetchJson<RecAbExperimentsListResponse>(`/api/admin/reports/recommendations/ab${baseQs}`),
  });
  const experiments = expsQ.data?.experiments ?? [];
  const activeExp = experimentId && experiments.some((e) => e.experimentId === experimentId)
    ? experimentId
    : experiments[0]?.experimentId ?? "";
  const reportQ = useQuery<RecAbReportResponse>({
    queryKey: ["rec-ab-report", activeExp, baseQs],
    queryFn: () => fetchJson<RecAbReportResponse>(
      `/api/admin/reports/recommendations/ab/${encodeURIComponent(activeExp)}${baseQs}`,
    ),
    enabled: !!activeExp,
  });
  return (
    <>
      <Card
        title="Rec-AB · lift per anbefalings-widget"
        subtitle={
          reportQ.data?.config
            ? `CTR pr. variant pr. blokk-type · two-proportion z-test (α=${reportQ.data.config.significanceAlpha}, min ${reportQ.data.config.minSamplePerVariant} visn./variant). Auto-stopp tar nå hensyn til både søke- og rec-events.`
            : "CTR + lift per anbefalings-blokk for hvert AB-eksperiment."
        }
        action={
          experiments.length > 0 ? (
            <select
              value={activeExp}
              onChange={(e) => setExperimentId(e.target.value)}
              className="text-[12px] border border-slate-300 rounded px-2 py-1"
              data-testid="select-rec-ab-experiment"
            >
              {experiments.map((e) => (
                <option key={e.experimentId} value={e.experimentId}>
                  {e.experimentId} ({e.impressions} visn., {e.variantCount} var.)
                </option>
              ))}
            </select>
          ) : null
        }
      >
        {expsQ.isLoading && <div className="text-[12px] text-slate-500" data-testid="state-rec-ab-loading">Henter…</div>}
        {expsQ.isError && <div className="text-[12px] text-red-600" data-testid="state-rec-ab-error">Kunne ikke laste rec-AB-rapport.</div>}
        {expsQ.data && experiments.length === 0 && (
          <div className="text-[12px] text-slate-500" data-testid="empty-rec-ab">Ingen rec-events med AB-variant i perioden.</div>
        )}
        {activeExp && reportQ.isLoading && (
          <div className="text-[12px] text-slate-500" data-testid="state-rec-ab-blocks-loading">Henter rapport…</div>
        )}
        {activeExp && reportQ.data && reportQ.data.blocks.length === 0 && (
          <div className="text-[12px] text-slate-500" data-testid="empty-rec-ab-blocks">Ingen blokk-events for dette eksperimentet i perioden.</div>
        )}
        {activeExp && reportQ.data && reportQ.data.blocks.map((block) => (
          <RecAbBlockTable key={block.blockType} block={block} />
        ))}
      </Card>
    </>
  );
}

function RecAbBlockTable({ block }: { block: RecAbBlockReport }) {
  return (
    <div className="mt-4" data-testid={`rec-ab-block-${block.blockType}`}>
      <div className="text-[12px] font-semibold text-slate-700 mb-1">
        Blokk: <span className="font-mono">{block.blockType}</span>
      </div>
      <table className="w-full text-[12px]" data-testid={`table-rec-ab-${block.blockType}`}>
        <thead><tr className="text-slate-500 text-left">
          <th className="pb-1">Variant</th>
          <th className="pb-1 text-right">Visninger</th>
          <th className="pb-1 text-right">Klikk</th>
          <th className="pb-1 text-right">CTR</th>
          <th className="pb-1 text-right">Lift vs kontroll</th>
          <th className="pb-1 text-right">95 % KI</th>
          <th className="pb-1 text-right">p-verdi</th>
          <th className="pb-1 text-right">Handlevogn</th>
          <th className="pb-1 text-right">Kjøp</th>
          <th className="pb-1 text-right">Konv. (kjøp/visn.)</th>
          <th className="pb-1">Anbefaling</th>
        </tr></thead>
        <tbody>
          {block.variants.map((v) => {
            const badge = (() => {
              switch (v.recommendation) {
                case "control": return { label: "Kontroll", cls: "bg-slate-100 text-slate-700" };
                case "winner": return { label: "Vinner", cls: "bg-emerald-100 text-emerald-800" };
                case "loser": return { label: "Tapende", cls: "bg-rose-100 text-rose-800" };
                case "needs_more_data": return { label: "Trenger mer data", cls: "bg-amber-100 text-amber-800" };
                default: return { label: "Ikke signifikant", cls: "bg-slate-100 text-slate-600" };
              }
            })();
            const liftPct = v.lift != null ? `${v.lift >= 0 ? "+" : ""}${(v.lift * 100).toFixed(2)} pp` : "—";
            const ci = v.confidenceLow != null && v.confidenceHigh != null
              ? `[${(v.confidenceLow * 100).toFixed(2)}; ${(v.confidenceHigh * 100).toFixed(2)}] pp`
              : "—";
            return (
              <tr key={v.tag} className="border-t border-slate-100" data-testid={`row-rec-ab-${block.blockType}-${v.variantKey}`}>
                <td className="py-1 font-mono">{v.variantKey}{v.isControl ? " (kontroll)" : ""}</td>
                <td className="py-1 text-right tabular-nums">{v.impressions}</td>
                <td className="py-1 text-right tabular-nums">{v.clicks}</td>
                <td className="py-1 text-right tabular-nums" data-testid={`text-rec-ab-ctr-${block.blockType}-${v.variantKey}`}>{formatPct(v.ctr)}</td>
                <td className="py-1 text-right tabular-nums" data-testid={`text-rec-ab-lift-${block.blockType}-${v.variantKey}`}>{v.isControl ? "—" : liftPct}</td>
                <td className="py-1 text-right tabular-nums text-slate-600">{v.isControl ? "—" : ci}</td>
                <td className="py-1 text-right tabular-nums">{v.isControl ? "—" : formatPValue(v.pValue)}</td>
                <td className="py-1 text-right tabular-nums text-slate-600">{v.addToCarts}</td>
                <td className="py-1 text-right tabular-nums text-slate-600">{v.purchases}</td>
                <td className="py-1 text-right tabular-nums" data-testid={`text-rec-ab-conv-${block.blockType}-${v.variantKey}`}>{formatPct(v.conversionRate)}</td>
                <td className="py-1">
                  <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] ${badge.cls}`} data-testid={`badge-rec-ab-${block.blockType}-${v.variantKey}`}>{badge.label}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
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
