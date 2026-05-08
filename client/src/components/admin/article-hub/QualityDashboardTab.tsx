import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { Loader2, AlertTriangle, ArrowDown, ArrowUp, Minus, X, ExternalLink } from "lucide-react";
import { Link } from "wouter";
import type { NoveltyReport, NoveltyStatus } from "@shared/schema";
import { QualityAlertsWidget } from "./QualityAlertsWidget";

function useStatusLabels() {
  const { t } = useTranslation();
  return {
    green: t("articleHub.novelty.statusUnique", "Unik"),
    yellow: t("articleHub.novelty.statusYellow", "Noe likhet"),
    red: t("articleHub.novelty.statusRed", "Høy likhet"),
  } as Record<NoveltyStatus, string>;
}

function useWidgetLabels() {
  const { t } = useTranslation();
  return {
    "toc-widget": t("articleHub.novelty.widgets.toc-widget", "Innholdsfortegnelse"),
    "stats-widget": t("articleHub.novelty.widgets.stats-widget", "Statistikk"),
    "accordion-widget": t("articleHub.novelty.widgets.accordion-widget", "Akkordion (FAQ)"),
    "pros-cons-widget": t("articleHub.novelty.widgets.pros-cons-widget", "Fordeler / ulemper"),
    "callout": t("articleHub.novelty.widgets.callout", "Callout"),
    "checklist-widget": t("articleHub.novelty.widgets.checklist-widget", "Sjekkliste"),
    "cta-widget": t("articleHub.novelty.widgets.cta-widget", "CTA-blokk"),
    "related-content-widget": t("articleHub.novelty.widgets.related-content-widget", "Relatert innhold"),
    "testimonial-widget": t("articleHub.novelty.widgets.testimonial-widget", "Anbefaling"),
    "image-gallery-widget": t("articleHub.novelty.widgets.image-gallery-widget", "Bildegalleri"),
    "embed-widget": t("articleHub.novelty.widgets.embed-widget", "Embed"),
    "column-layout": t("articleHub.novelty.widgets.column-layout", "Kolonner"),
  } as Record<string, string>;
}

interface WidgetArticleMatch {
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
  articles: WidgetArticleMatch[];
}

// Task #661 — Vis kvalitets-dashbordet (Task #639) i Article Hub-oversikten.
// Henter aggregert novelty/widget-statistikk fra
// /api/admin/article-hub/quality-stats og lar redaksjonen filtrere på
// klynge, kategori og 7/30-dagers vindu uten å forlate Article Hub-en.

interface QualityStats {
  filters: { days: number; clusterId: string | null; categoryId: string | null };
  articlesAnalyzed: number;
  novelty: {
    total: number;
    counts: Record<NoveltyStatus, number>;
    percentages: Record<NoveltyStatus, number>;
    avgScore: number | null;
    /** Task #1028 — klynge-snitt for intro/konklusjons-segmenter. Null
     *  når ingen artikler i utvalget har segment-data. */
    introAvgScore: number | null;
    conclusionAvgScore: number | null;
    autoRegenAttempted: number;
    autoRegenSuccess: number;
  };
  widgets: {
    totalSuggestions: number;
    totalInjected: number;
    topTypes: { widgetType: string; suggested: number; injected: number }[];
  };
  /** Task #1784 — Aggregert disposisjons-treffprosent på tvers av artikler
   *  i utvalget som har en blueprint. */
  outline: {
    articlesWithBlueprint: number;
    avgMatchRate: number | null;
    totalPlanned: number;
    totalMatched: number;
    totalMissing: number;
    topMissing: Array<{
      articleId: string;
      title: string;
      slug: string;
      plannedCount: number;
      matchedCount: number;
      missingCount: number;
      matchRate: number;
    }>;
  };
}

interface ClusterRow {
  id: string;
  name: string;
  primaryKeyword: string | null;
}

interface CategoryRow {
  id: string;
  name: string;
}

interface Props {
  /** Task #1027 — den åpne artikkelens id. Når satt sender vi den til
   *  /quality-stats som `excludeArticleId` slik at artikkelen selv ikke
   *  drar sitt eget snitt og bøtte-prosenter i "Denne artikkelen vs.
   *  klyngen"-panelet. */
  articleId?: string | null;
  articleClusterId: string | null;
  articleCategoryId: string | null;
  /** Task #667 — den åpne artikkelens egen novelty-rapport. Brukes til å
   *  vise et lite "Denne artikkelen vs. klyngen"-panel øverst slik at
   *  redaksjonen ser om artikkelen drar snittet opp eller ned. Faller
   *  stille tilbake hvis rapporten mangler. */
  articleNoveltyReport?: NoveltyReport | null;
}

const STATUS_LABEL: Record<NoveltyStatus, string> = {
  green: "Unik",
  yellow: "Noe likhet",
  red: "Høy likhet",
};

const STATUS_BADGE: Record<NoveltyStatus, string> = {
  green: "bg-emerald-50 text-emerald-700 border-emerald-200",
  yellow: "bg-amber-50 text-amber-800 border-amber-200",
  red: "bg-rose-50 text-rose-800 border-rose-200",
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

function NoveltyDistribution({
  counts,
  percentages,
}: {
  counts: Record<NoveltyStatus, number>;
  percentages: Record<NoveltyStatus, number>;
}) {
  const total = counts.green + counts.yellow + counts.red;
  if (total === 0) return null;
  return (
    <div className="space-y-3" data-testid="hub-novelty-distribution">
      <div className="flex h-3 w-full overflow-hidden border border-stone-200 bg-stone-50">
        <div
          className="bg-emerald-500"
          style={{ width: `${percentages.green}%` }}
          title={t("qualityDashboardTab.groenn", { percentagesgree: percentages.green })}
          data-testid="hub-bar-green"
        />
        <div
          className="bg-amber-400"
          style={{ width: `${percentages.yellow}%` }}
          title={`Gul: ${percentages.yellow}%`}
          data-testid="hub-bar-yellow"
        />
        <div
          className="bg-rose-500"
          style={{ width: `${percentages.red}%` }}
          title={t("qualityDashboardTab.roed", { percentagesred: percentages.red })}
          data-testid="hub-bar-red"
        />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="border border-emerald-200 bg-emerald-50/40 p-3" data-testid="hub-cell-green">
          <div className="text-[10px] tracking-[0.15em] uppercase text-emerald-700 font-semibold">Unik</div>
          <div className="text-xl font-semibold text-emerald-700 mt-1 tabular-nums">{counts.green}</div>
          <div className="text-[11px] text-emerald-700/70 mt-0.5">{percentages.green} %</div>
        </div>
        <div className="border border-amber-200 bg-amber-50/40 p-3" data-testid="hub-cell-yellow">
          <div className="text-[10px] tracking-[0.15em] uppercase text-amber-700 font-semibold">Noe likhet</div>
          <div className="text-xl font-semibold text-amber-700 mt-1 tabular-nums">{counts.yellow}</div>
          <div className="text-[11px] text-amber-700/70 mt-0.5">{percentages.yellow} %</div>
        </div>
        <div className="border border-rose-200 bg-rose-50/40 p-3" data-testid="hub-cell-red">
          <div className="text-[10px] tracking-[0.15em] uppercase text-rose-700 font-semibold">{"Høy likhet"}</div>
          <div className="text-xl font-semibold text-rose-700 mt-1 tabular-nums">{counts.red}</div>
          <div className="text-[11px] text-rose-700/70 mt-0.5">{percentages.red} %</div>
        </div>
      </div>
    </div>
  );
}

function KpiTile({
  label,
  value,
  sub,
  testId,
}: {
  label: string;
  value: string;
  sub: string;
  testId: string;
}) {
  return (
    <div className="border border-stone-200 bg-white p-4" data-testid={testId}>
      <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold">{label}</div>
      <div className="text-2xl font-semibold text-stone-900 mt-1 tabular-nums">{value}</div>
      <div className="text-[11px] text-stone-500 mt-1">{sub}</div>
    </div>
  );
}

// Task #667 — Lite panel som sammenligner den åpne artikkelens
// novelty-score mot klynge-aggregatet (snitt + bøtte-fordeling). Lavere
// score = mer unik, så vi behandler `article < cluster` som "bedre" og
// snur pilen tilsvarende. Faller stille tilbake hvis enten artikkelen
// mangler novelty-rapport eller aggregatet ikke har en avgScore.
// Task #1028 — Liten rad som sammenligner én segment-score (intro eller
// konklusjon) mot klynge-snittet for samme segment. Bruker samme
// pil/farge-logikk og terskel (|delta| < 0.02 = "på linje") som det
// totale sammenligningskortet over, slik at redaksjonen kan tolke
// radene på samme måte.
function SegmentVsClusterRow({
  label,
  articleScore,
  clusterAvgScore,
  testIdPrefix,
}: {
  label: string;
  articleScore: number | null;
  clusterAvgScore: number | null;
  testIdPrefix: string;
}) {
  const hasComparison = articleScore !== null && clusterAvgScore !== null;
  const delta = hasComparison ? articleScore! - clusterAvgScore! : null;
  const direction: "better" | "worse" | "equal" | null =
    delta === null ? null : delta < -0.02 ? "better" : delta > 0.02 ? "worse" : "equal";
  const ArrowIcon = direction === "better" ? ArrowDown : direction === "worse" ? ArrowUp : Minus;
  const arrowTone =
    direction === "better"
      ? "text-emerald-700"
      : direction === "worse"
        ? "text-rose-700"
        : "text-stone-500";
  const deltaLabel = delta === null ? "—" : `${delta > 0 ? "+" : ""}${delta.toFixed(2)}`;

  return (
    <div
      className="flex items-center justify-between gap-3 border border-stone-200 bg-stone-50/40 px-3 py-2"
      data-testid={testIdPrefix}
    >
      <div className="text-[11px] tracking-[0.12em] uppercase text-stone-500 font-semibold">
        {label}
      </div>
      <div className="flex items-center gap-3 text-[12px] text-stone-700 tabular-nums">
        <span data-testid={`${testIdPrefix}-article`}>
          {articleScore !== null ? articleScore.toFixed(2) : "—"}
        </span>
        <span className="text-stone-400">vs</span>
        <span data-testid={`${testIdPrefix}-cluster`}>
          {clusterAvgScore !== null ? clusterAvgScore.toFixed(2) : "—"}
        </span>
        <span className="flex items-center gap-1">
          <ArrowIcon
            size={14}
            className={arrowTone}
            data-testid={`${testIdPrefix}-arrow-${direction ?? "none"}`}
          />
          <span className="font-semibold text-stone-900" data-testid={`${testIdPrefix}-delta`}>
            {deltaLabel}
          </span>
        </span>
      </div>
    </div>
  );
}

function ArticleVsClusterCard({
  article,
  clusterAvgScore,
  clusterIntroAvgScore,
  clusterConclusionAvgScore,
  clusterPercentages,
  clusterTotal,
  scopeLabel,
  isLoading,
}: {
  article: NoveltyReport;
  clusterAvgScore: number | null;
  clusterIntroAvgScore: number | null;
  clusterConclusionAvgScore: number | null;
  clusterPercentages: Record<NoveltyStatus, number>;
  clusterTotal: number;
  scopeLabel: string;
  isLoading: boolean;
}) {
  const articleScore = typeof article.score === "number" && Number.isFinite(article.score)
    ? article.score
    : null;
  const hasComparison = articleScore !== null && clusterAvgScore !== null && clusterTotal > 0;
  const delta = hasComparison ? articleScore! - clusterAvgScore! : null;
  // Vi regner |delta| < 0.02 som "på linje" — under måle-støy for cosine
  // similarity-snitt på små klynger.
  const direction: "better" | "worse" | "equal" | null =
    delta === null ? null : delta < -0.02 ? "better" : delta > 0.02 ? "worse" : "equal";

  const ArrowIcon = direction === "better" ? ArrowDown : direction === "worse" ? ArrowUp : Minus;
  const arrowTone =
    direction === "better"
      ? "text-emerald-700"
      : direction === "worse"
        ? "text-rose-700"
        : "text-stone-500";
  const deltaLabel =
    delta === null
      ? "—"
      : `${delta > 0 ? "+" : ""}${delta.toFixed(2)}`;
  const directionLabel =
    direction === "better"
      ? "Bedre enn klyngen (mer unik)"
      : direction === "worse"
        ? "Drar snittet opp (mindre unik)"
        : direction === "equal"
          ? "På linje med klyngen"
          : isLoading
            ? "Henter klynge-snitt…"
            : "Ingen klynge-data å sammenligne mot";

  const articleStatus = article.status;
  const sameBucketPct = clusterTotal > 0 ? clusterPercentages[articleStatus] : 0;

  // Task #1028 — Per-segment-scores fra artikkelens egen rapport. Eldre
  // rapporter mangler `segments` helt, så vi tar valgfri kjede og hopper
  // over ikke-numeriske verdier slik at radene faller stille bort.
  const articleIntroScore =
    typeof article.segments?.intro?.score === "number" &&
    Number.isFinite(article.segments.intro.score)
      ? article.segments.intro.score
      : null;
  const articleConclusionScore =
    typeof article.segments?.conclusion?.score === "number" &&
    Number.isFinite(article.segments.conclusion.score)
      ? article.segments.conclusion.score
      : null;
  const showSegmentRows =
    clusterTotal > 0 &&
    (articleIntroScore !== null || articleConclusionScore !== null) &&
    (clusterIntroAvgScore !== null || clusterConclusionAvgScore !== null);

  return (
    <div
      className="border border-stone-200 bg-white p-4"
      data-testid="hub-article-vs-cluster"
    >
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">Denne artikkelen vs. klyngen</h3>
          <p className="text-[11px] text-stone-500 mt-0.5">{scopeLabel}</p>
        </div>
        <span
          className={`text-[10px] uppercase tracking-wider px-2 py-0.5 border ${STATUS_BADGE[articleStatus]}`}
          data-testid={`hub-article-status-${articleStatus}`}
        >
          {STATUS_LABEL[articleStatus]}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="border border-stone-200 bg-stone-50/40 p-3" data-testid="hub-article-score">
          <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold">
            Artikkelens score
          </div>
          <div className="text-2xl font-semibold text-stone-900 mt-1 tabular-nums">
            {articleScore !== null ? articleScore.toFixed(2) : "—"}
          </div>
          <div className="text-[11px] text-stone-500 mt-1">0 = unik · 1 = identisk</div>
        </div>

        <div className="border border-stone-200 bg-stone-50/40 p-3" data-testid="hub-cluster-avg">
          <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold">
            Klynge-snitt
          </div>
          <div className="text-2xl font-semibold text-stone-900 mt-1 tabular-nums">
            {clusterAvgScore !== null ? clusterAvgScore.toFixed(2) : "—"}
          </div>
          <div className="text-[11px] text-stone-500 mt-1">
            {clusterTotal > 0
              ? `${clusterTotal} artikler i utvalget`
              : isLoading
                ? "Henter…"
                : "Ingen artikler i utvalget"}
          </div>
        </div>

        <div className="border border-stone-200 bg-stone-50/40 p-3" data-testid="hub-article-delta">
          <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold">
            Differanse
          </div>
          <div className="flex items-center gap-1.5 mt-1">
            <ArrowIcon size={18} className={arrowTone} data-testid={`hub-article-arrow-${direction ?? "none"}`} />
            <span className="text-2xl font-semibold text-stone-900 tabular-nums" data-testid="hub-article-delta-value">
              {deltaLabel}
            </span>
          </div>
          <div className="text-[11px] text-stone-500 mt-1" data-testid="hub-article-delta-label">
            {directionLabel}
          </div>
        </div>
      </div>

      {showSegmentRows && (
        <div
          className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-3"
          data-testid="hub-article-segments"
        >
          <SegmentVsClusterRow
            label="Intro vs. klynge"
            articleScore={articleIntroScore}
            clusterAvgScore={clusterIntroAvgScore}
            testIdPrefix="hub-article-segment-intro"
          />
          <SegmentVsClusterRow
            label="Konklusjon vs. klynge"
            articleScore={articleConclusionScore}
            clusterAvgScore={clusterConclusionAvgScore}
            testIdPrefix="hub-article-segment-conclusion"
          />
        </div>
      )}

      {clusterTotal > 0 && (
        <div className="text-[11px] text-stone-500 mt-3" data-testid="hub-article-bucket-share">
          {"Artikkelen havner i bøtten"} <span className="font-medium text-stone-700">{STATUS_LABEL[articleStatus]}</span>
          {" "}— {sameBucketPct} % {"av klyngen er i samme bøtte."}
        </div>
      )}
    </div>
  );
}

export function QualityDashboardTab({ articleId, articleClusterId, articleCategoryId, articleNoveltyReport }: Props) {
  const [days, setDays] = useState<7 | 30>(7);
  const [clusterId, setClusterId] = useState<string>(articleClusterId ?? "");
  const [categoryId, setCategoryId] = useState<string>(articleCategoryId ?? "");
  // Task #668 — drill-down: hvilken widget-type er åpen i drawer-en?
  const [drillWidgetType, setDrillWidgetType] = useState<string | null>(null);

  const clustersQ = useQuery<ClusterRow[]>({
    queryKey: ["/api/admin/topic-clusters"],
    queryFn: () => apiRequest<ClusterRow[]>("/api/admin/topic-clusters"),
  });

  const categoriesQ = useQuery<CategoryRow[]>({
    queryKey: ["/api/categories"],
    queryFn: () => apiRequest<CategoryRow[]>("/api/categories"),
  });

  // Task #1027 — ekskluder den åpne artikkelen kun når sammenligningspanelet
  // faktisk vises (dvs. når novelty-rapporten finnes). Da blir baseline-
  // utvalget (snitt + bøtte-prosenter) reelt "klyngen uten meg selv".
  const excludeArticleId = articleNoveltyReport && articleId ? articleId : null;

  const queryUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set("days", String(days));
    if (clusterId) params.set("clusterId", clusterId);
    if (categoryId) params.set("categoryId", categoryId);
    if (excludeArticleId) params.set("excludeArticleId", excludeArticleId);
    return `/api/admin/article-hub/quality-stats?${params.toString()}`;
  }, [days, clusterId, categoryId, excludeArticleId]);

  const statsQ = useQuery<QualityStats>({
    queryKey: ["article-hub-quality-stats", days, clusterId, categoryId, excludeArticleId],
    queryFn: () => apiRequest<QualityStats>(queryUrl),
  });

  const stats = statsQ.data;
  const noveltyTotal = stats?.novelty.total ?? 0;
  const noveltyCounts = stats?.novelty.counts ?? { green: 0, yellow: 0, red: 0 };
  const noveltyPct = stats?.novelty.percentages ?? { green: 0, yellow: 0, red: 0 };

  const avgScoreLabel =
    stats?.novelty.avgScore !== null && stats?.novelty.avgScore !== undefined
      ? stats.novelty.avgScore.toFixed(2)
      : "—";
  const autoRegenLabel = stats
    ? `${stats.novelty.autoRegenSuccess} / ${stats.novelty.autoRegenAttempted}`
    : "—";
  const autoRegenPct =
    stats && stats.novelty.autoRegenAttempted > 0
      ? Math.round((stats.novelty.autoRegenSuccess / stats.novelty.autoRegenAttempted) * 100)
      : null;

  const widgetTopTypes = stats?.widgets.topTypes ?? [];
  const maxWidgetCount = widgetTopTypes.reduce((m, t) => Math.max(m, t.suggested), 0) || 1;

  // Task #667 — beskriv hvilket utvalg klynge-snittet beregnes mot, slik
  // at brukeren forstår at filtrene over påvirker sammenligningen.
  const articleVsClusterScopeLabel = useMemo(() => {
    const parts: string[] = [`siste ${days} dager`];
    if (clusterId) {
      const name = clustersQ.data?.find((c) => c.id === clusterId)?.name;
      parts.push(name ? `klyngen "${name}"` : "valgt klynge");
    } else {
      parts.push("alle klynger");
    }
    if (categoryId) {
      const name = categoriesQ.data?.find((c) => c.id === categoryId)?.name;
      if (name) parts.push(`kategori "${name}"`);
    }
    return `Sammenligner mot ${parts.join(" · ")}`;
  }, [days, clusterId, categoryId, clustersQ.data, categoriesQ.data]);

  const headerRange = (
    <div className="inline-flex items-center border border-stone-300" data-testid="hub-quality-range">
      <button
        type="button"
        onClick={() => setDays(7)}
        className={`text-[11px] px-2.5 py-1 ${
          days === 7 ? "bg-stone-900 text-white" : "bg-white text-stone-700 hover:bg-stone-50"
        }`}
        data-testid="hub-btn-range-7"
      >
        Siste 7 dager
      </button>
      <button
        type="button"
        onClick={() => setDays(30)}
        className={`text-[11px] px-2.5 py-1 border-l border-stone-300 ${
          days === 30 ? "bg-stone-900 text-white" : "bg-white text-stone-700 hover:bg-stone-50"
        }`}
        data-testid="hub-btn-range-30"
      >
        Siste 30 dager
      </button>
    </div>
  );

  return (
    <div className="space-y-5" data-testid="hub-quality-tab">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2
            id="hub-quality-heading"
            className="text-lg font-serif text-stone-900"
            data-testid="hub-quality-heading"
          >
            Kvalitets-dashbord
          </h2>
          <p className="text-[12px] text-stone-500 mt-0.5" data-testid="hub-quality-sub">
            {statsQ.isSuccess
              ? `${stats?.articlesAnalyzed ?? 0} artikler oppdatert siste ${days} dager`
              : statsQ.isError
                ? "Kunne ikke hente kvalitets-data."
                : "Henter kvalitets-data…"}
          </p>
        </div>
        {headerRange}
      </div>

      {articleNoveltyReport && (
        <ArticleVsClusterCard
          article={articleNoveltyReport}
          clusterAvgScore={stats?.novelty.avgScore ?? null}
          clusterIntroAvgScore={stats?.novelty.introAvgScore ?? null}
          clusterConclusionAvgScore={stats?.novelty.conclusionAvgScore ?? null}
          clusterPercentages={noveltyPct}
          clusterTotal={noveltyTotal}
          scopeLabel={articleVsClusterScopeLabel}
          isLoading={statsQ.isLoading}
        />
      )}

      <div className="border border-stone-200 bg-white p-4 space-y-3" data-testid="hub-quality-filters">
        <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold">Filter</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="block">
            <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 mb-1">Klynge</div>
            <select
              value={clusterId}
              onChange={(e) => setClusterId(e.target.value)}
              className="w-full text-sm border border-stone-300 px-2.5 py-1.5 bg-white focus:outline-none focus:border-stone-500"
              data-testid="hub-select-cluster"
            >
              <option value="">Alle klynger</option>
              {clustersQ.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 mb-1">Kategori</div>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full text-sm border border-stone-300 px-2.5 py-1.5 bg-white focus:outline-none focus:border-stone-500"
              data-testid="hub-select-category"
            >
              <option value="">Alle kategorier</option>
              {categoriesQ.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={() => {
                setClusterId("");
                setCategoryId("");
              }}
              className="text-[11px] px-3 py-1.5 border border-stone-300 text-stone-700 hover:bg-stone-50"
              data-testid="hub-btn-reset-filters"
            >
              Nullstill filter
            </button>
            {(articleClusterId || articleCategoryId) && (
              <button
                type="button"
                onClick={() => {
                  setClusterId(articleClusterId ?? "");
                  setCategoryId(articleCategoryId ?? "");
                }}
                className="text-[11px] px-3 py-1.5 border border-stone-300 text-stone-700 hover:bg-stone-50"
                data-testid="hub-btn-this-article-context"
                title="Begrens til denne artikkelens kontekst"
              >
                Denne artikkelens kontekst
              </button>
            )}
          </div>
        </div>
      </div>

      {statsQ.isLoading && (
        <div
          className="border border-stone-200 bg-white p-6 flex items-center gap-2 text-[12px] text-stone-500"
          data-testid="hub-quality-loading"
        >
          <Loader2 size={14} className="animate-spin" />
          Henter kvalitets-data…
        </div>
      )}

      {statsQ.isError && (
        <div
          className="border border-rose-200 bg-rose-50/60 p-4 text-[12px] text-rose-800 flex items-center gap-2"
          data-testid="hub-quality-error"
        >
          <AlertTriangle size={14} />
          Kunne ikke hente kvalitets-data: {(statsQ.error as Error).message}
        </div>
      )}

      <QualityAlertsWidget />

      {statsQ.isSuccess && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <KpiTile
              label={"Grønne novelty"}
              value={noveltyTotal > 0 ? `${noveltyPct.green} %` : "—"}
              sub={`${noveltyCounts.green} av ${noveltyTotal} artikler`}
              testId="hub-kpi-green"
            />
            <KpiTile
              label={"Røde novelty"}
              value={noveltyTotal > 0 ? `${noveltyPct.red} %` : "—"}
              sub={`${noveltyCounts.red} av ${noveltyTotal} artikler`}
              testId="hub-kpi-red"
            />
            <KpiTile
              label="Auto-omskriving"
              value={autoRegenLabel}
              sub={autoRegenPct !== null ? t("qualityDashboardTab.autoRegenPctVellykket", { pct: autoRegenPct }) : "vellykkede / forsøk"}
              testId="hub-kpi-autoregen"
            />
            <KpiTile
              label="Snitt-likhet"
              value={avgScoreLabel}
              sub="0 = unik · 1 = identisk"
              testId="hub-kpi-avg-score"
            />
          </div>

          <div className="border border-stone-200 bg-white p-4" data-testid="hub-novelty-card">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-stone-900">Novelty-fordeling</h3>
              <span className="text-[11px] text-stone-500">Status for artikler oppdatert siste {days} dager</span>
            </div>
            {noveltyTotal === 0 ? (
              <div className="py-8 text-center" data-testid="hub-empty-novelty">
                <div className="text-sm text-stone-700 font-medium">Ingen artikler i dette vinduet.</div>
                <div className="text-[12px] text-stone-500 mt-1">
                  {"Novelty-rapporter genereres når en artikkel produseres eller oppdateres. Prøv å utvide tidsrommet"}
                  eller fjerne filtrene.
                </div>
              </div>
            ) : (
              <NoveltyDistribution counts={noveltyCounts} percentages={noveltyPct} />
            )}
          </div>

          <div className="border border-stone-200 bg-white p-4" data-testid="hub-widgets-card">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-stone-900">Topp 5 widget-typer</h3>
              <span className="text-[11px] text-stone-500">
                {stats?.widgets.totalInjected ?? 0} auto-injisert av {stats?.widgets.totalSuggestions ?? 0} forslag
              </span>
            </div>
            {widgetTopTypes.length === 0 ? (
              <div className="py-8 text-center" data-testid="hub-empty-widgets">
                <div className="text-sm text-stone-700 font-medium">Ingen widget-forslag i dette vinduet.</div>
                <div className="text-[12px] text-stone-500 mt-1">
                  {"Widget-anbefaleren foreslår widgets etter hver artikkel-generering. Forslagene dukker opp her når"}
                  {"pipelinen har kjørt."}
                </div>
              </div>
            ) : (
              <ul className="space-y-3" data-testid="hub-widget-top-list">
                {widgetTopTypes.map((t, i) => {
                  const label = WIDGET_LABEL[t.widgetType] ?? t.widgetType;
                  const suggestedPct = Math.round((t.suggested / maxWidgetCount) * 100);
                  const injectedPct = t.suggested === 0 ? 0 : Math.round((t.injected / t.suggested) * 100);
                  const pillTone =
                    injectedPct >= 70
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : injectedPct >= 30
                        ? "bg-amber-50 text-amber-700 border-amber-200"
                        : "bg-stone-100 text-stone-600 border-stone-200";
                  return (
                    <li key={t.widgetType} data-testid={`hub-row-widget-${i}`}>
                      <button
                        type="button"
                        onClick={() => setDrillWidgetType(t.widgetType)}
                        className="w-full text-left group hover:bg-stone-50 -mx-1 px-1 py-1 transition-colors"
                        data-testid={`hub-btn-drill-widget-${t.widgetType}`}
                        title="Vis artikler med dette widget-forslaget"
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[11px] font-mono text-stone-400 w-5 tabular-nums">#{i + 1}</span>
                            <span className="text-sm font-medium text-stone-800 truncate group-hover:underline">{label}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-stone-500 shrink-0">
                            <span className="tabular-nums">
                              {t.injected} / {t.suggested}
                            </span>
                            <span className={`text-[10px] uppercase tracking-wider px-2 py-0.5 border ${pillTone}`}>
                              {injectedPct} % injisert
                            </span>
                          </div>
                        </div>
                        <div className="h-2 w-full overflow-hidden bg-stone-100">
                          <div className="h-full bg-stone-700" style={{ width: `${suggestedPct}%` }} />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {stats?.outline && (
            <OutlineDeviationCard outline={stats.outline} days={days} />
          )}
        </>
      )}

      {drillWidgetType && (
        <WidgetArticlesDrawer
          widgetType={drillWidgetType}
          widgetLabel={WIDGET_LABEL[drillWidgetType] ?? drillWidgetType}
          days={days}
          clusterId={clusterId || null}
          categoryId={categoryId || null}
          onClose={() => setDrillWidgetType(null)}
        />
      )}
    </div>
  );
}

// Task #1784 — Aggregert disposisjons-treffprosent på tvers av artikler.
// Per-artikkel-diffen finnes allerede i Innhold-fanen (OutlineDiffPanel),
// men dette kortet hjelper redaksjonen å fange systematiske prompt-
// svakheter ved å vise snitt-treffprosent + topp 10 artikler med flest
// manglende seksjoner. Hver rad lenker til artikkelens Hub → Innhold-fane,
// som er der per-artikkel-diffen vises.
function OutlineDeviationCard({
  outline,
  days,
}: {
  outline: NonNullable<QualityStats["outline"]>;
  days: number;
}) {
  const avgPct =
    outline.avgMatchRate !== null
      ? Math.round(outline.avgMatchRate * 1000) / 10
      : null;
  const tonePct =
    avgPct === null
      ? "text-stone-500"
      : avgPct >= 80
        ? "text-emerald-700"
        : avgPct >= 50
          ? "text-amber-700"
          : "text-rose-700";

  return (
    <div
      className="border border-stone-200 bg-white p-4"
      data-testid="hub-outline-card"
    >
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">
            Disposisjons-avvik
          </h3>
          <p className="text-[11px] text-stone-500 mt-0.5">
            Hvor godt fulgte AI-en blueprintens disposisjon (siste {days} dager)
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-stone-500">
          <span data-testid="hub-outline-articles-with-blueprint">
            {outline.articlesWithBlueprint} artikler med blueprint
          </span>
        </div>
      </div>

      {outline.articlesWithBlueprint === 0 ? (
        <div
          className="py-8 text-center"
          data-testid="hub-outline-empty"
        >
          <div className="text-sm text-stone-700 font-medium">
            Ingen artikler i utvalget har en blueprint med disposisjon.
          </div>
          <div className="text-[12px] text-stone-500 mt-1">
            Blueprints opprettes når innholdsplan-oppføringer godkjennes for
            generering. Prøv å utvide tidsrommet eller fjerne filtrene.
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
            <div
              className="border border-stone-200 bg-stone-50/40 p-3"
              data-testid="hub-outline-avg"
            >
              <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold">
                Snitt treffprosent
              </div>
              <div
                className={`text-2xl font-semibold mt-1 tabular-nums ${tonePct}`}
                data-testid="hub-outline-avg-value"
              >
                {avgPct !== null ? `${avgPct} %` : "—"}
              </div>
              <div className="text-[11px] text-stone-500 mt-1">
                Andel planlagte H2/H3 som faktisk ble skrevet
              </div>
            </div>
            <div
              className="border border-stone-200 bg-stone-50/40 p-3"
              data-testid="hub-outline-totals"
            >
              <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold">
                Treff totalt
              </div>
              <div className="text-2xl font-semibold text-stone-900 mt-1 tabular-nums">
                {outline.totalMatched} / {outline.totalPlanned}
              </div>
              <div className="text-[11px] text-stone-500 mt-1">
                seksjoner skrevet av planlagte
              </div>
            </div>
            <div
              className="border border-stone-200 bg-stone-50/40 p-3"
              data-testid="hub-outline-missing-total"
            >
              <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold">
                Manglende seksjoner
              </div>
              <div className="text-2xl font-semibold text-rose-700 mt-1 tabular-nums">
                {outline.totalMissing}
              </div>
              <div className="text-[11px] text-stone-500 mt-1">
                seksjoner planlagt, men aldri skrevet
              </div>
            </div>
          </div>

          {outline.topMissing.length === 0 ? (
            <div
              className="py-4 text-center text-[12px] text-stone-500"
              data-testid="hub-outline-no-missing"
            >
              Ingen artikler i utvalget har manglende seksjoner.
            </div>
          ) : (
            <>
              <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold mb-2">
                Topp {outline.topMissing.length} artikler med flest avvik
              </div>
              <ul
                className="divide-y divide-stone-200 border border-stone-200"
                data-testid="hub-outline-top-missing"
              >
                {outline.topMissing.map((row, i) => {
                  const pct = Math.round(row.matchRate * 1000) / 10;
                  const tone =
                    pct >= 80
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : pct >= 50
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : "bg-rose-50 text-rose-800 border-rose-200";
                  return (
                    <li
                      key={row.articleId}
                      className="px-3 py-2.5"
                      data-testid={`hub-outline-row-${row.articleId}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/admin/artikkel/${row.articleId}`}
                            className="text-sm font-medium text-stone-900 hover:underline inline-flex items-center gap-1 group"
                            data-testid={`hub-link-outline-article-${row.articleId}`}
                            title="Åpne Innhold-fanen i Article Hub"
                          >
                            <span className="text-[11px] font-mono text-stone-400 mr-1 tabular-nums">
                              #{i + 1}
                            </span>
                            <span className="truncate">{row.title}</span>
                            <ExternalLink
                              size={11}
                              className="text-stone-400 group-hover:text-stone-700 shrink-0"
                            />
                          </Link>
                          <div className="text-[11px] text-stone-500 mt-0.5">
                            <span data-testid={`hub-outline-counts-${row.articleId}`}>
                              {row.matchedCount} / {row.plannedCount} skrevet
                            </span>
                            <span className="mx-2 text-stone-300">·</span>
                            <span
                              className="text-rose-700"
                              data-testid={`hub-outline-missing-${row.articleId}`}
                            >
                              {row.missingCount} mangler
                            </span>
                          </div>
                        </div>
                        <span
                          className={`text-[10px] uppercase tracking-wider px-2 py-0.5 border shrink-0 ${tone}`}
                          data-testid={`hub-outline-rate-${row.articleId}`}
                        >
                          {pct} % treff
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

// Task #668 — Drill-down drawer som viser hvilke artikler i utvalget
// faktisk har et forslag for den valgte widget-typen, med status
// (foreslått / injisert) og lenke til Article Hub.
function WidgetArticlesDrawer({
  widgetType,
  widgetLabel,
  days,
  clusterId,
  categoryId,
  onClose,
}: {
  widgetType: string;
  widgetLabel: string;
  days: number;
  clusterId: string | null;
  categoryId: string | null;
  onClose: () => void;
}) {
  const url = useMemo(() => {
    const p = new URLSearchParams();
    p.set("type", widgetType);
    p.set("days", String(days));
    if (clusterId) p.set("clusterId", clusterId);
    if (categoryId) p.set("categoryId", categoryId);
    return `/api/admin/article-hub/quality-stats/widget-articles?${p.toString()}`;
  }, [widgetType, days, clusterId, categoryId]);

  const q = useQuery<WidgetArticlesResponse>({
    queryKey: ["article-hub-widget-articles", widgetType, days, clusterId, categoryId],
    queryFn: () => apiRequest<WidgetArticlesResponse>(url),
  });

  const articles = q.data?.articles ?? [];
  const injectedCount = articles.filter((a) => a.injected).length;
  const suggestedOnly = articles.length - injectedCount;

  return (
    <div
      className="fixed inset-0 z-50 flex"
      data-testid="hub-widget-drill-drawer"
      role="dialog"
      aria-modal="true"
      aria-label={`Artikler med widget-forslag: ${widgetLabel}`}
    >
      <button
        type="button"
        className="flex-1 bg-stone-900/30"
        onClick={onClose}
        aria-label="Lukk"
        data-testid="hub-btn-drill-backdrop"
      />
      <div className="w-full max-w-xl bg-white border-l border-stone-200 h-full overflow-y-auto shadow-xl">
        <div className="sticky top-0 bg-white border-b border-stone-200 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] tracking-[0.15em] uppercase text-stone-500 font-semibold">
              Widget-drill-down
            </div>
            <h3 className="text-base font-serif text-stone-900 truncate" data-testid="hub-drill-title">
              {widgetLabel}
            </h3>
            <p className="text-[11px] text-stone-500 mt-0.5" data-testid="hub-drill-sub">
              Siste {days} dager
              {clusterId ? " · valgt klynge" : ""}
              {categoryId ? " · valgt kategori" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-stone-500 hover:text-stone-900 p-1"
            aria-label="Lukk"
            data-testid="hub-btn-drill-close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          {q.isLoading && (
            <div
              className="flex items-center gap-2 text-[12px] text-stone-500"
              data-testid="hub-drill-loading"
            >
              <Loader2 size={14} className="animate-spin" />
              Henter artikler…
            </div>
          )}

          {q.isError && (
            <div
              className="border border-rose-200 bg-rose-50/60 p-3 text-[12px] text-rose-800 flex items-center gap-2"
              data-testid="hub-drill-error"
            >
              <AlertTriangle size={14} />
              Kunne ikke hente artikkel-listen: {(q.error as Error).message}
            </div>
          )}

          {q.isSuccess && articles.length === 0 && (
            <div className="py-8 text-center" data-testid="hub-drill-empty">
              <div className="text-sm text-stone-700 font-medium">
                Ingen artikler i utvalget har dette widget-forslaget.
              </div>
              <div className="text-[12px] text-stone-500 mt-1">
                {"Prøv å utvide tidsrommet eller fjerne filtrene i panelet bak."}
              </div>
            </div>
          )}

          {q.isSuccess && articles.length > 0 && (
            <>
              <div
                className="text-[11px] text-stone-500"
                data-testid="hub-drill-summary"
              >
                {t("qualityDashboardTab.articlesLengthArtiklerInjectedCountSuggestedOnly", { total: articles.length, injected: injectedCount, suggested: suggestedOnly })}
              </div>
              <ul className="divide-y divide-stone-200 border border-stone-200">
                {articles.map((a) => {
                  const statusTone = a.injected
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-amber-50 text-amber-800 border-amber-200";
                  const statusLabel = a.injected ? "Injisert" : "Foreslått";
                  return (
                    <li
                      key={a.id}
                      className="px-3 py-2.5"
                      data-testid={`hub-drill-row-${a.id}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/admin/artikkel/${a.id}`}
                            className="text-sm font-medium text-stone-900 hover:underline inline-flex items-center gap-1 group"
                            data-testid={`hub-link-drill-article-${a.id}`}
                            onClick={onClose}
                          >
                            <span className="truncate">{a.title}</span>
                            <ExternalLink size={11} className="text-stone-400 group-hover:text-stone-700 shrink-0" />
                          </Link>
                          <div className="text-[11px] text-stone-500 mt-0.5 flex flex-wrap gap-x-2">
                            {a.cluster && <span>Klynge: {a.cluster}</span>}
                            {a.category && <span>Kategori: {a.category}</span>}
                            <span>Confidence: {Math.round(a.confidence * 100)} %</span>
                          </div>
                        </div>
                        <span
                          className={`text-[10px] uppercase tracking-wider px-2 py-0.5 border shrink-0 ${statusTone}`}
                          data-testid={`hub-drill-status-${a.id}`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
