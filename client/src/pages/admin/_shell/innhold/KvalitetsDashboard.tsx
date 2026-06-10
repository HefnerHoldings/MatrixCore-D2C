import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
  ReferenceLine,
} from "recharts";
import { NerveShell, KpiCard, Card, StatusPill, ACCENTS, innholdNav } from "../shared/_shell";
import { fetchJson, useAutopilotConfig } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

// ---------------------------------------------------------------------------
// Task #639 — Dashboard for novelty- og widget-kvalitet.
// Aggregerer dataene som novelty-engine + widget-recommender skriver til
// `articles.novelty_report` / `articles.widget_suggestions` (Task #637), slik
// at redaksjonen kan se trender på tvers av artikler i stedet for én og én.
// ---------------------------------------------------------------------------

interface QualityStats {
  filters: { days: number; clusterId: string | null; categoryId: string | null };
  articlesAnalyzed: number;
  novelty: {
    total: number;
    counts: { green: number; yellow: number; red: number };
    percentages: { green: number; yellow: number; red: number };
    avgScore: number | null;
    autoRegenAttempted: number;
    autoRegenSuccess: number;
  };
  buckets?: { date: string; green: number; yellow: number; red: number }[];
  // Task #664 — pipeline-versjon-bytter i samme vindu (UTC-dagsnøkkel
  // matcher buckets[].date). Vises som vertikale ReferenceLine-er i
  // tidsserien, med tooltip-summary på hover.
  pipelineChanges?: { date: string; summary: string }[];
  widgets: {
    totalSuggestions: number;
    totalInjected: number;
    topTypes: { widgetType: string; suggested: number; injected: number }[];
  };
}

interface TopicClusterRow {
  id: string;
  name: string;
  primaryKeyword: string | null;
}

interface CategoryRow {
  id: string;
  name: string;
}

interface WidgetArticleRow {
  id: string;
  title: string;
  slug: string;
  status: string;
  category: string | null;
  cluster: string | null;
  injected: boolean;
  confidence: number;
  position: string;
  reason: string;
  updatedAt: string;
}

interface WidgetArticlesResponse {
  filters: { days: number; clusterId: string | null; categoryId: string | null; widgetType: string };
  articles: WidgetArticleRow[];
}

const STATUS_LABEL: Record<string, string> = {
  draft: "Kladd",
  published: "Publisert",
  scheduled: "Planlagt",
  archived: "Arkivert",
  pending_review: "Til gjennomgang",
};

const WIDGET_LABEL: Record<string, string> = {
  "toc-widget": "Innholdsfortegnelse",
  "stats-widget": "Statistikk",
  "accordion-widget": "Akkordion (FAQ)",
  "pros-cons-widget": "Fordeler / ulemper",
  "callout": "Callout",
  "checklist-widget": "Sjekkliste",
  "cta-widget": "CTA-blokk",
  "related-content-widget": "Relatert innhold",
  "testimonial-widget": "Anbefaling",
  "image-gallery-widget": "Bildegalleri",
  "embed-widget": "Embed",
  "column-layout": "Kolonner",
};

// Task #660 — CSV-eksport av drill-down-listen så redaktører kan dele en
// widget-bucket videre i redaksjonsmøter / rapporter uten å kopiere fra UI-en.
// Escaping følger RFC 4180: vi pakker alle felter inn i ", dobler interne ", og
// bruker CRLF som radskille slik at Excel/Numbers/Sheets aksepterer fila uten
// dialog. BOM (\uFEFF) gjør at Excel åpner filen som UTF-8 og viser æøå riktig.
//
// Vi nøytraliserer også CSV-formel-injeksjon: hvis en celle starter med =, +, -,
// @, TAB eller CR (tegn Excel/Sheets/Numbers tolker som formel-prefiks), pre-
// pendrer vi en apostrof. Artikkeltitler, kategori- og klyngenavn kan komme fra
// brukerinput og må ikke kunne bli til en kjørende formel når en redaktør åpner
// rapporten i Excel.
function csvEscape(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function buildDrilldownCsv(
  rows: WidgetArticleRow[],
  origin: string,
): string {
  const header = [
    "tittel",
    "status",
    "kategori",
    "klynge",
    "injisert",
    "confidence",
    "posisjon",
    "lenke",
  ].map(csvEscape).join(",");

  const body = rows.map((a) => [
    a.title,
    STATUS_LABEL[a.status] ?? a.status,
    a.category ?? "",
    a.cluster ?? "",
    a.injected ? "ja" : "nei",
    typeof a.confidence === "number" ? a.confidence.toFixed(2) : "",
    a.position ?? "",
    `${origin}/admin/innhold/article-hub/${a.id}`,
  ].map(csvEscape).join(","));

  return "\uFEFF" + [header, ...body].join("\r\n") + "\r\n";
}

// Task #663 — CSV-eksport av Tidsutvikling-grafen så redaktører kan plotte
// novelty-trenden mot pipeline-versjoner i Excel/Sheets eller dele tallene i
// ukerapporter. Kolonner: dato,grønn,gul,rød,total. Vi gjenbruker `csvEscape`
// over for samme RFC 4180 + formel-injeksjon-beskyttelse.
function buildTimeseriesCsv(
  buckets: { date: string; green: number; yellow: number; red: number }[],
): string {
  const header = ["dato", "grønn", "gul", "rød", "total"].map(csvEscape).join(",");
  const body = buckets.map((b) => [
    b.date,
    b.green,
    b.yellow,
    b.red,
    b.green + b.yellow + b.red,
  ].map(csvEscape).join(","));
  return "\uFEFF" + [header, ...body].join("\r\n") + "\r\n";
}

function slugifyFilterPart(value: string): string {
  const lower = value
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/å/g, "a");
  const slug = lower.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || "ukjent";
}

function downloadTimeseriesCsv(
  buckets: { date: string; green: number; yellow: number; red: number }[],
  days: number,
  clusterName: string | null,
  categoryName: string | null,
): void {
  const csv = buildTimeseriesCsv(buckets);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const today = new Date().toISOString().slice(0, 10);
  const filterParts: string[] = [];
  if (clusterName) filterParts.push(`klynge-${slugifyFilterPart(clusterName)}`);
  if (categoryName) filterParts.push(`kategori-${slugifyFilterPart(categoryName)}`);
  const filterSlug = filterParts.length > 0 ? filterParts.join("-") : "alle";
  const filename = `novelty-trend-${days}d-${filterSlug}-${today}.csv`;
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function downloadDrilldownCsv(
  widgetType: string,
  days: number,
  rows: WidgetArticleRow[],
): void {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const csv = buildDrilldownCsv(rows, origin);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const today = new Date().toISOString().slice(0, 10);
  const safeType = widgetType.replace(/[^a-z0-9-]+/gi, "-");
  const filename = `widget-drilldown-${safeType}-${days}d-${today}.csv`;
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Frigi blob-URL-en etter at klikket har rukket å trigge nedlastingen.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return (
    <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>
      {children}
    </div>
  );
}

// Task #649 — formatter ISO-dato (YYYY-MM-DD) til kort norsk visning, f.eks. "12. mar".
const NB_MONTHS = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];
function formatBucketLabel(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const month = NB_MONTHS[Math.max(0, Math.min(11, Number(m[2]) - 1))];
  return `${Number(m[3])}. ${month}`;
}

interface NoveltyBucketChartTooltipProps {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string; dataKey?: string }>;
  label?: string;
}

function NoveltyBucketTooltip({ active, payload, label }: NoveltyBucketChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const total = payload.reduce((sum, p) => sum + (typeof p.value === "number" ? p.value : 0), 0);
  return (
    <div className="rounded-md border border-slate-200 bg-white shadow-sm px-3 py-2 text-[12px]" data-testid="tooltip-novelty-bucket">
      <div className="font-medium text-slate-700 mb-1">{label ? formatBucketLabel(label) : ""}</div>
      <ul className="space-y-0.5">
        {payload.map((p) => (
          <li key={p.dataKey} className="flex items-center gap-2">
            <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: p.color }} />
            <span className="text-slate-600">{p.name}</span>
            <span className="ml-auto tabular-nums text-slate-800">{p.value ?? 0}</span>
          </li>
        ))}
      </ul>
      <div className="mt-1 pt-1 border-t border-slate-100 flex items-center text-slate-500">
        <span>Totalt</span>
        <span className="ml-auto tabular-nums">{total}</span>
      </div>
    </div>
  );
}

function NoveltyBar({ percentages, counts }: { percentages: { green: number; yellow: number; red: number }; counts: { green: number; yellow: number; red: number } }) {
  const { t } = useTranslation();
  const total = counts.green + counts.yellow + counts.red;
  if (total === 0) return null;
  return (
    <div className="space-y-3" data-testid="novelty-distribution">
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
        <div className="bg-emerald-500" style={{ width: `${percentages.green}%` }} title={t("kvalitetsDashboard.greenLabel", { pct: percentages.green })} data-testid="bar-green" />
        <div className="bg-amber-400" style={{ width: `${percentages.yellow}%` }} title={`Gul: ${percentages.yellow}%`} data-testid="bar-yellow" />
        <div className="bg-rose-500" style={{ width: `${percentages.red}%` }} title={t("kvalitetsDashboard.redLabel", { pct: percentages.red })} data-testid="bar-red" />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="border border-emerald-100 bg-emerald-50/40 rounded-md p-3" data-testid="cell-green">
          <div className="text-[10px] tracking-[0.15em] uppercase text-emerald-700 font-semibold">Unik</div>
          <div className="text-xl font-semibold text-emerald-700 mt-1 tabular-nums">{counts.green}</div>
          <div className="text-[11px] text-emerald-700/70 mt-0.5">{percentages.green} %</div>
        </div>
        <div className="border border-amber-100 bg-amber-50/40 rounded-md p-3" data-testid="cell-yellow">
          <div className="text-[10px] tracking-[0.15em] uppercase text-amber-700 font-semibold">Noe likhet</div>
          <div className="text-xl font-semibold text-amber-700 mt-1 tabular-nums">{counts.yellow}</div>
          <div className="text-[11px] text-amber-700/70 mt-0.5">{percentages.yellow} %</div>
        </div>
        <div className="border border-rose-100 bg-rose-50/40 rounded-md p-3" data-testid="cell-red">
          <div className="text-[10px] tracking-[0.15em] uppercase text-rose-700 font-semibold">{"Høy likhet"}</div>
          <div className="text-xl font-semibold text-rose-700 mt-1 tabular-nums">{counts.red}</div>
          <div className="text-[11px] text-rose-700/70 mt-0.5">{percentages.red} %</div>
        </div>
      </div>
    </div>
  );
}

export default function KvalitetsDashboard() {
  const { t } = useTranslation();
  const [days, setDays] = useState<7 | 30>(7);
  const [clusterId, setClusterId] = useState<string>("");
  const [categoryId, setCategoryId] = useState<string>("");
  // Task #650 — hvilken widget-rad som er åpnet for drill-down (null = ingen).
  const [openWidgetType, setOpenWidgetType] = useState<string | null>(null);
  // Task #659 — klient-side filtre for drill-down-listen.
  const [drilldownInjected, setDrilldownInjected] = useState<"all" | "injected" | "suggested">("all");
  const [drilldownStatus, setDrilldownStatus] = useState<string>("all");
  const [drilldownSearch, setDrilldownSearch] = useState<string>("");
  // Task #1026 — egen tilstand for CSV-nedlastingen (kan ta litt lengre tid
  // enn UI-listen siden den henter HELE settet, ikke bare topp-200).
  const [csvDownloading, setCsvDownloading] = useState<string | null>(null);
  // Task #1026 — feilmelding fra CSV-eksporten, scopet til widget-typen
  // slik at en feil fra én bucket ikke vises under en annen widget hvis
  // brukeren bytter drill-down før de leser meldingen.
  const [csvError, setCsvError] = useState<{ type: string; message: string } | null>(null);

  const clustersQ = useQuery<TopicClusterRow[]>({
    queryKey: ["/api/admin/topic-clusters"],
    queryFn: () => fetchJson<TopicClusterRow[]>("/api/admin/topic-clusters"),
  });

  const categoriesQ = useQuery<CategoryRow[]>({
    queryKey: ["/api/categories"],
    queryFn: () => fetchJson<CategoryRow[]>("/api/categories"),
  });

  const queryUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set("days", String(days));
    if (clusterId) params.set("clusterId", clusterId);
    if (categoryId) params.set("categoryId", categoryId);
    return `/api/admin/article-hub/quality-stats?${params.toString()}`;
  }, [days, clusterId, categoryId]);

  const statsQ = useQuery<QualityStats>({
    queryKey: ["article-hub-quality-stats", days, clusterId, categoryId],
    queryFn: () => fetchJson<QualityStats>(queryUrl),
  });

  // Task #2088 — krysslenke til Autopilot sin kvalitets-port. Viser
  // hvor mange røde/gule artikler som ligger UNDER terskelen (novelty
  // green = «over port», ellers under), og lenker til /admin/innhold/auto.
  const autopilotCfgQ = useAutopilotConfig();
  const qualityGateThreshold = autopilotCfgQ.data?.qualityGateThreshold ?? null;

  const drilldownUrl = useMemo(() => {
    if (!openWidgetType) return null;
    const params = new URLSearchParams();
    params.set("type", openWidgetType);
    params.set("days", String(days));
    if (clusterId) params.set("clusterId", clusterId);
    if (categoryId) params.set("categoryId", categoryId);
    return `/api/admin/article-hub/quality-stats/widget-articles?${params.toString()}`;
  }, [openWidgetType, days, clusterId, categoryId]);

  const drilldownQ = useQuery<WidgetArticlesResponse>({
    queryKey: ["article-hub-widget-articles", openWidgetType, days, clusterId, categoryId],
    queryFn: () => fetchJson<WidgetArticlesResponse>(drilldownUrl as string),
    enabled: !!openWidgetType,
  });

  const stats = statsQ.data;
  const noveltyTotal = stats?.novelty.total ?? 0;
  const noveltyCounts = stats?.novelty.counts ?? { green: 0, yellow: 0, red: 0 };
  const noveltyPct = stats?.novelty.percentages ?? { green: 0, yellow: 0, red: 0 };

  const greenLabel = noveltyTotal > 0 ? `${noveltyPct.green} %` : "—";
  const redLabel = noveltyTotal > 0 ? `${noveltyPct.red} %` : "—";
  const avgScoreLabel = stats?.novelty.avgScore !== null && stats?.novelty.avgScore !== undefined
    ? stats.novelty.avgScore.toFixed(2)
    : "—";

  const autoRegenLabel = stats
    ? `${stats.novelty.autoRegenSuccess} / ${stats.novelty.autoRegenAttempted}`
    : "—";

  const widgetTopTypes = stats?.widgets.topTypes ?? [];
  const maxWidgetCount = widgetTopTypes.reduce((m, t) => Math.max(m, t.suggested), 0) || 1;

  const buckets = stats?.buckets ?? [];
  const bucketsHaveData = buckets.some((b) => b.green + b.yellow + b.red > 0);
  const pipelineChanges = stats?.pipelineChanges ?? [];

  const selectedClusterName = clusterId
    ? clustersQ.data?.find((c) => c.id === clusterId)?.name ?? null
    : null;
  const selectedCategoryName = categoryId
    ? categoriesQ.data?.find((c) => c.id === categoryId)?.name ?? null
    : null;

  const timeseriesDownloadDisabled = !statsQ.isSuccess || !bucketsHaveData;
  const timeseriesAction = (
    <button
      type="button"
      onClick={() => downloadTimeseriesCsv(buckets, days, selectedClusterName, selectedCategoryName)}
      disabled={timeseriesDownloadDisabled}
      className={`text-[11px] border rounded-md px-2 py-1 transition ${
        timeseriesDownloadDisabled
          ? "border-slate-200 text-slate-400 cursor-not-allowed bg-slate-50"
          : "border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-violet-700 hover:border-violet-200"
      }`}
      data-testid="button-download-timeseries-csv"
      title={timeseriesDownloadDisabled ? "Ingen data å laste ned" : "Last ned tidsserien som CSV"}
    >
      ↓ Last ned CSV
    </button>
  );

  const headerActions = (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => setDays(7)}
        className={`text-[11px] px-2.5 py-1 rounded border ${days === 7 ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
        data-testid="btn-range-7"
      >Siste 7 dager</button>
      <button
        type="button"
        onClick={() => setDays(30)}
        className={`text-[11px] px-2.5 py-1 rounded border ${days === 30 ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
        data-testid="btn-range-30"
      >Siste 30 dager</button>
    </div>
  );

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Kvalitets-dashboard"]}
      pageTitle="Kvalitets-dashboard"
      pageSubtitle={"Novelty-status og widget-foreslag på tvers av artikler"}
      nav={innholdNav("kvalitet")}
      accent={accent}
      headerActions={headerActions}
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-quality-heading">Kvalitets-dashboard</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-quality-sub">
          {statsQ.isSuccess
            ? `${stats?.articlesAnalyzed ?? 0} artikler analysert i siste ${days} dager.`
            : statsQ.isError
              ? "Kunne ikke hente kvalitets-data."
              : "Henter kvalitets-data…"}
        </div>
      </div>

      {qualityGateThreshold !== null && statsQ.isSuccess && noveltyTotal > 0 && (
        <div
          className="flex items-center justify-between gap-3 px-4 py-2.5 bg-violet-50 border border-violet-100 rounded-md"
          data-testid="banner-quality-gate-link"
        >
          <div className="text-[12px] text-violet-900">
            <span className="font-semibold">Autopilot kvalitets-port:</span>{" "}
            <span className="tabular-nums">≥ {qualityGateThreshold}</span> ·{" "}
            <span className="text-violet-700">
              {noveltyCounts.red + noveltyCounts.yellow} av {noveltyTotal} artikler har novelty-status gul/rød
              ({noveltyPct.red + noveltyPct.yellow} %)
            </span>
          </div>
          <Link
            href="/admin/innhold/auto"
            className="text-[12px] font-medium text-violet-700 hover:text-violet-900 underline"
            data-testid="link-quality-gate-autopilot"
          >
            Juster i Autopilot →
          </Link>
        </div>
      )}

      <Card title="Filter" subtitle={"Begrens målingen til en bestemt klynge eller kategori."}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="block">
            <div className="text-[10px] tracking-[0.15em] uppercase text-slate-500 mb-1">Klynge</div>
            <select
              value={clusterId}
              onChange={(e) => setClusterId(e.target.value)}
              className="w-full text-sm border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
              data-testid="select-cluster"
            >
              <option value="">Alle klynger</option>
              {clustersQ.data?.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <div className="text-[10px] tracking-[0.15em] uppercase text-slate-500 mb-1">Kategori</div>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full text-sm border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
              data-testid="select-category"
            >
              <option value="">Alle kategorier</option>
              {categoriesQ.data?.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => { setClusterId(""); setCategoryId(""); }}
              className="text-[11px] px-3 py-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50"
              data-testid="btn-reset-filters"
            >Nullstill filter</button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label={"GRØNNE NOVELTY"}
          value={statsQ.isSuccess ? greenLabel : "—"}
          sub={`${noveltyCounts.green} av ${noveltyTotal} artikler`}
          icon="✓"
          testId="kpi-green"
        />
        <KpiCard
          accent={accent}
          label={"RØDE NOVELTY"}
          value={statsQ.isSuccess ? redLabel : "—"}
          sub={`${noveltyCounts.red} av ${noveltyTotal} artikler`}
          icon="!"
          testId="kpi-red"
        />
        <KpiCard
          accent={accent}
          label="AUTO-OMSKRIVING"
          value={statsQ.isSuccess ? autoRegenLabel : "—"}
          sub={"vellykkede / forsøk"}
          icon="↻"
          testId="kpi-autoregen"
        />
        <KpiCard
          accent={accent}
          label="GJENNOMSNITTLIG LIKHET"
          value={statsQ.isSuccess ? avgScoreLabel : "—"}
          sub="0 = unik · 1 = identisk"
          icon="◎"
          testId="kpi-avg-score"
        />
      </div>

      <Card
        title="Novelty-fordeling"
        subtitle={`Status for artikler oppdatert siste ${days} dager`}
        action={statsQ.isLoading ? <span className="text-[11px] text-slate-400">Henter…</span> : null}
      >
        {statsQ.isLoading && <StateNote testId="state-novelty-loading">Henter novelty-data…</StateNote>}
        {statsQ.isError && <StateNote testId="state-novelty-error" tone="warn">Kunne ikke hente novelty-data: {(statsQ.error as Error).message}</StateNote>}
        {statsQ.isSuccess && noveltyTotal === 0 && (
          <div className="py-8 text-center" data-testid="empty-novelty">
            <div className="text-sm text-slate-700 font-medium">{"Ingen novelty-rapporter ennå."}</div>
            <div className="text-[12px] text-slate-500 mt-1">
              {"Novelty-rapporter genereres automatisk når en ny artikkel produseres. Prøv å utvide tidsrommet eller fjerne filtrene."}
            </div>
          </div>
        )}
        {statsQ.isSuccess && noveltyTotal > 0 && (
          <NoveltyBar percentages={noveltyPct} counts={noveltyCounts} />
        )}
      </Card>

      <Card
        title="Tidsutvikling"
        subtitle={`Daglig fordeling av novelty-status siste ${days} dager`}
        action={
          <div className="flex items-center gap-2">
            {statsQ.isLoading && <span className="text-[11px] text-slate-400">Henter…</span>}
            {timeseriesAction}
          </div>
        }
      >
        {statsQ.isLoading && <StateNote testId="state-timeseries-loading">Henter tidsserie…</StateNote>}
        {statsQ.isError && (
          <StateNote testId="state-timeseries-error" tone="warn">
            Kunne ikke hente tidsserien.
          </StateNote>
        )}
        {statsQ.isSuccess && !bucketsHaveData && (
          <div className="py-8 text-center" data-testid="empty-timeseries">
            <div className="text-sm text-slate-700 font-medium">{"Ingen rapporter i valgt periode."}</div>
            <div className="text-[12px] text-slate-500 mt-1">
              {t("kvalitetsDashboard.ingenRapporter", { days })}
            </div>
          </div>
        )}
        {statsQ.isSuccess && bucketsHaveData && pipelineChanges.length > 0 && (
          <ul
            className="mb-3 flex flex-wrap gap-2"
            data-testid="list-pipeline-changes"
          >
            {pipelineChanges.map((c) => (
              <li
                key={`pipeline-legend-${c.date}`}
                className="text-[10.5px] text-violet-700 bg-violet-50 border border-violet-100 rounded-md px-2 py-1"
                data-testid={`legend-pipeline-change-${c.date}`}
                title={c.summary}
              >
                <span className="font-mono mr-1">⚙</span>
                <span className="tabular-nums mr-1">{c.date}:</span>
                <span className="text-violet-900">{c.summary}</span>
              </li>
            ))}
          </ul>
        )}
        {statsQ.isSuccess && bucketsHaveData && (
          <div className="h-64 w-full" data-testid="chart-novelty-timeseries">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={buckets} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid stroke="#f1f5f9" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatBucketLabel}
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={{ stroke: "#e2e8f0" }}
                  tickLine={false}
                  minTickGap={12}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={{ stroke: "#e2e8f0" }}
                  tickLine={false}
                  width={32}
                />
                <RTooltip content={<NoveltyBucketTooltip />} cursor={{ fill: "rgba(148, 163, 184, 0.12)" }} />
                <Legend
                  wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
                  iconType="square"
                  iconSize={8}
                />
                <Bar dataKey="green" name="Unik" stackId="novelty" fill="#10b981" radius={[0, 0, 0, 0]} />
                <Bar dataKey="yellow" name="Noe likhet" stackId="novelty" fill="#f59e0b" />
                <Bar dataKey="red" name="Høy likhet" stackId="novelty" fill="#f43f5e" radius={[3, 3, 0, 0]} />
                {/* Task #664 — vertikal markørlinje for hver dag pipelineSettings
                    ble endret. ReferenceLine på en kategorisk X-akse plasseres
                    direkte på datoens tick. Tooltip viser hvilken innstilling
                    som endret seg. */}
                {pipelineChanges.map((c) => (
                  <ReferenceLine
                    key={`pipeline-change-${c.date}`}
                    x={c.date}
                    stroke="#7c3aed"
                    strokeDasharray="4 3"
                    strokeWidth={1.5}
                    ifOverflow="extendDomain"
                    label={{
                      value: "⚙",
                      position: "top",
                      fill: "#7c3aed",
                      fontSize: 11,
                    }}
                    data-testid={`pipeline-change-line-${c.date}`}
                  >
                    <title>{`Pipeline-endring ${c.date}: ${c.summary}`}</title>
                  </ReferenceLine>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <Card
        title="Topp 5 widget-typer"
        subtitle={statsQ.isSuccess
          ? `${stats?.widgets.totalInjected ?? 0} auto-injisert av ${stats?.widgets.totalSuggestions ?? 0} forslag`
          : "Henter…"}
      >
        {statsQ.isLoading && <StateNote testId="state-widget-loading">Henter widget-data…</StateNote>}
        {statsQ.isError && <StateNote testId="state-widget-error" tone="warn">Kunne ikke hente widget-data.</StateNote>}
        {statsQ.isSuccess && widgetTopTypes.length === 0 && (
          <div className="py-8 text-center" data-testid="empty-widgets">
            <div className="text-sm text-slate-700 font-medium">{"Ingen widget-forslag ennå."}</div>
            <div className="text-[12px] text-slate-500 mt-1">
              {"Widget-anbefaleren foreslår widgets etter hver artikkel-generering. Forslagene dukker opp her når pipelinen har kjørt."}
            </div>
          </div>
        )}
        {statsQ.isSuccess && widgetTopTypes.length > 0 && (
          <ul className="space-y-3" data-testid="widget-top-list">
            {widgetTopTypes.map((t, i) => {
              const label = WIDGET_LABEL[t.widgetType] ?? t.widgetType;
              const suggestedPct = Math.round((t.suggested / maxWidgetCount) * 100);
              const injectedPct = t.suggested === 0 ? 0 : Math.round((t.injected / t.suggested) * 100);
              const tone: "ok" | "warn" | "neutral" = injectedPct >= 70 ? "ok" : injectedPct >= 30 ? "warn" : "neutral";
              const isOpen = openWidgetType === t.widgetType;
              return (
                <li key={t.widgetType} data-testid={`row-widget-${i}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenWidgetType(isOpen ? null : t.widgetType);
                      setDrilldownInjected("all");
                      setDrilldownStatus("all");
                      setDrilldownSearch("");
                    }}
                    aria-expanded={isOpen}
                    className="w-full text-left rounded-md hover:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-violet-300 transition px-1.5 py-1 -mx-1.5"
                    data-testid={`button-widget-${t.widgetType}`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-slate-400 w-5 tabular-nums">#{i + 1}</span>
                        <span className="text-sm font-medium text-slate-800">{label}</span>
                        <span className={`text-[10px] text-slate-400 transition-transform ${isOpen ? "rotate-90" : ""}`}>›</span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span className="tabular-nums">{t.injected} / {t.suggested}</span>
                        <StatusPill tone={tone}>{injectedPct} % injisert</StatusPill>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full ${accent.bg}`} style={{ width: `${suggestedPct}%` }} />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="mt-2 ml-7 border-l-2 border-violet-100 pl-3" data-testid={`drilldown-widget-${t.widgetType}`}>
                      {drilldownQ.isLoading && (
                        <div className="text-[11px] text-slate-500 py-2" data-testid="state-drilldown-loading">
                          Henter artikler…
                        </div>
                      )}
                      {drilldownQ.isError && (
                        <StateNote testId="state-drilldown-error" tone="warn">
                          Kunne ikke hente artikler: {(drilldownQ.error as Error).message}
                        </StateNote>
                      )}
                      {drilldownQ.isSuccess && drilldownQ.data.articles.length === 0 && (
                        <div className="text-[11px] text-slate-500 py-2" data-testid="empty-drilldown">
                          Ingen artikler matchet «{label}» i valgt tidsvindu.
                        </div>
                      )}
                      {drilldownQ.isSuccess && drilldownQ.data.articles.length > 0 && (() => {
                        const allArticles = drilldownQ.data.articles;
                        const statusOptions = Array.from(new Set(allArticles.map((a) => a.status))).sort();
                        const searchTrim = drilldownSearch.trim().toLowerCase();
                        const filteredArticles = allArticles.filter((a) => {
                          if (drilldownInjected === "injected" && !a.injected) return false;
                          if (drilldownInjected === "suggested" && a.injected) return false;
                          if (drilldownStatus !== "all" && a.status !== drilldownStatus) return false;
                          if (searchTrim && !a.title.toLowerCase().includes(searchTrim)) return false;
                          return true;
                        });
                        const isFiltered =
                          drilldownInjected !== "all" ||
                          drilldownStatus !== "all" ||
                          searchTrim.length > 0;
                        return (
                        <>
                          <div className="mb-2 grid grid-cols-1 sm:grid-cols-3 gap-2" data-testid={`drilldown-filters-${t.widgetType}`}>
                            <div className="inline-flex rounded-md border border-slate-200 overflow-hidden text-[11px]" role="group" aria-label={"Filtrer på injisert"}>
                              {(["all", "injected", "suggested"] as const).map((opt) => {
                                const lbl = opt === "all" ? "Alle" : opt === "injected" ? "Injisert" : "Foreslått";
                                const active = drilldownInjected === opt;
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() => setDrilldownInjected(opt)}
                                    className={`flex-1 px-2 py-1 transition ${active ? `${accent.bg} text-white` : "text-slate-600 hover:bg-slate-50"}`}
                                    data-testid={`btn-drilldown-injected-${opt}`}
                                  >
                                    {lbl}
                                  </button>
                                );
                              })}
                            </div>
                            <select
                              value={drilldownStatus}
                              onChange={(e) => setDrilldownStatus(e.target.value)}
                              className="text-[11px] border border-slate-200 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-violet-500 bg-white"
                              data-testid={`select-drilldown-status-${t.widgetType}`}
                              aria-label={"Filtrer på status"}
                            >
                              <option value="all">Alle statuser</option>
                              {statusOptions.map((s) => (
                                <option key={s} value={s}>{STATUS_LABEL[s] ?? s}</option>
                              ))}
                            </select>
                            <input
                              type="search"
                              value={drilldownSearch}
                              onChange={(e) => setDrilldownSearch(e.target.value)}
                              placeholder={"Søk i tittel…"}
                              className="text-[11px] border border-slate-200 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-violet-500 bg-white"
                              data-testid={`input-drilldown-search-${t.widgetType}`}
                              aria-label={"Søk i tittel"}
                            />
                          </div>
                          <div className="flex items-center justify-between mb-1.5 gap-3">
                            <div className="text-[10px] tracking-[0.15em] uppercase text-slate-500" data-testid={`text-drilldown-count-${t.widgetType}`}>
                              {isFiltered
                                ? `Viser ${filteredArticles.length} av ${allArticles.length} artikler`
                                : `${allArticles.length} artikler`}
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                // Task #1026 — last ned hele settet, ikke bare
                                // topp-200 som UI-listen viser. Vi henter på
                                // nytt med `?all=1` og bruker samme klient-
                                // side filtre slik at CSV-en speiler det
                                // redaktøren ser i drill-downen.
                                setCsvDownloading(t.widgetType);
                                setCsvError(null);
                                try {
                                  const params = new URLSearchParams();
                                  params.set("type", t.widgetType);
                                  params.set("days", String(days));
                                  if (clusterId) params.set("clusterId", clusterId);
                                  if (categoryId) params.set("categoryId", categoryId);
                                  params.set("all", "1");
                                  const fullUrl = `/api/admin/article-hub/quality-stats/widget-articles?${params.toString()}`;
                                  const fullData = await fetchJson<WidgetArticlesResponse>(fullUrl);
                                  const fullFiltered = fullData.articles.filter((a) => {
                                    if (drilldownInjected === "injected" && !a.injected) return false;
                                    if (drilldownInjected === "suggested" && a.injected) return false;
                                    if (drilldownStatus !== "all" && a.status !== drilldownStatus) return false;
                                    if (searchTrim && !a.title.toLowerCase().includes(searchTrim)) return false;
                                    return true;
                                  });
                                  if (fullFiltered.length === 0) {
                                    setCsvError({ type: t.widgetType, message: "Ingen artikler matchet filteret i den fullstendige listen." });
                                    return;
                                  }
                                  downloadDrilldownCsv(t.widgetType, days, fullFiltered);
                                } catch (err) {
                                  setCsvError({ type: t.widgetType, message: `Kunne ikke laste ned CSV: ${(err as Error).message}` });
                                } finally {
                                  setCsvDownloading(null);
                                }
                              }}
                              disabled={filteredArticles.length === 0 || csvDownloading === t.widgetType}
                              className="text-[11px] border border-slate-200 rounded-md px-2 py-1 text-slate-600 hover:bg-slate-50 hover:text-violet-700 hover:border-violet-200 transition disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-slate-600 disabled:hover:border-slate-200"
                              data-testid={`button-download-csv-${t.widgetType}`}
                              title="Last ned hele listen som CSV"
                            >
                              {csvDownloading === t.widgetType ? "Henter…" : "↓ Last ned CSV"}
                            </button>
                          </div>
                          {csvError && csvError.type === t.widgetType && (
                            <div
                              className="text-[11px] text-rose-600 mb-1.5"
                              data-testid={`text-csv-error-${t.widgetType}`}
                            >
                              {csvError.message}
                            </div>
                          )}
                          {filteredArticles.length === 0 && (
                            <div className="text-[11px] text-slate-500 py-2" data-testid={`empty-drilldown-filtered-${t.widgetType}`}>
                              {"Ingen artikler matchet filteret. Prøv å nullstille filtrene."}
                            </div>
                          )}
                          {filteredArticles.length > 0 && (
                          <ul className="space-y-1.5" data-testid="list-drilldown-articles">
                            {filteredArticles.map((a) => (
                              <li
                                key={a.id}
                                className="flex items-start justify-between gap-3 border border-slate-100 rounded-md bg-white px-2.5 py-2 hover:border-violet-200 transition"
                                data-testid={`drilldown-article-${a.id}`}
                              >
                                <div className="min-w-0 flex-1">
                                  <Link
                                    href={`/admin/innhold/article-hub/${a.id}`}
                                    className="text-[12px] font-medium text-slate-800 hover:text-violet-700 hover:underline block truncate"
                                    data-testid={`link-article-${a.id}`}
                                  >
                                    {a.title}
                                  </Link>
                                  <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                                    {a.cluster && <span data-testid={`text-cluster-${a.id}`}>Klynge: {a.cluster}</span>}
                                    {a.cluster && a.category && <span className="text-slate-300">·</span>}
                                    {a.category && <span data-testid={`text-category-${a.id}`}>{a.category}</span>}
                                    {(a.cluster || a.category) && <span className="text-slate-300">·</span>}
                                    <span data-testid={`text-status-${a.id}`}>{STATUS_LABEL[a.status] ?? a.status}</span>
                                  </div>
                                </div>
                                <div className="shrink-0 flex items-center gap-2">
                                  {a.injected ? (
                                    <StatusPill tone="ok">Injisert</StatusPill>
                                  ) : (
                                    <StatusPill tone="neutral">{"Foreslått"}</StatusPill>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ul>
                          )}
                        </>
                        );
                      })()}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </NerveShell>
  );
}
