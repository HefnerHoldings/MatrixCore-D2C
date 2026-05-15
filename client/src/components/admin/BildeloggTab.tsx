import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Image as ImageIcon, ExternalLink, RefreshCw, AlertTriangle } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import type { Article } from "./InnholdTab-types";

import { useTranslation } from "react-i18next";

interface ImageLogEntry {
  id: string;
  articleId: string;
  motifCategory: string;
  prompt: string;
  method: string;
  imageUrl: string | null;
  aiDescription: string | null;
  imageType: string | null;
  qualityScore: number | null;
  costNok: number | null;
  createdAt: string;
}

interface DashboardData {
  range: string;
  log: {
    total: number;
    aiCount: number;
    pexelsCount: number;
    totalCostNok: number;
    avgQuality: number | null;
    uniqueCategories: number;
  };
  variants: {
    heroCostNok: number;
    sectionCostNok: number;
    heroCount: number;
    sectionCount: number;
    avgQuality: number | null;
  };
  similarity: {
    threshold: number;
    openWarnings: number;
    totalWarnings: number;
  };
  revenue: {
    totalRevenueOre: number;
    totalOrders: number;
  };
  topArticles: Array<{
    articleId: string;
    title: string | null;
    slug: string | null;
    imageCount: number;
    views: number;
    revenueOre: number;
    orders: number;
  }>;
}

const MOTIF_LABELS: Record<string, string> = {
  strand_kyst: "Strand/kyst",
  basseng_spa: "Basseng/spa",
  aktiv_utendors: "Aktiv utendørs",
  mat_ingredienser: "Mat/ingredienser",
  livsstil_venner: "Livsstil/venner",
  morgenrutine_bad: "Morgenrutine/bad",
  natur_solnedgang: "Natur/solnedgang",
  tanning_sol: "Tanning/sol",
};

const METHOD_OPTIONS = [
  { value: "all", label: "Alle metoder" },
  { value: "ai", label: "AI" },
  { value: "pexels", label: "Pexels" },
];

type RangeKey = "7d" | "30d" | "90d";

const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: "7d", label: "Siste 7 d" },
  { key: "30d", label: "Siste 30 d" },
  { key: "90d", label: "Siste 90 d" },
];

function formatDateTime(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatNok(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${value.toLocaleString("nb-NO")} kr`;
}

interface BildeloggTabProps {
  articles?: Article[];
  onArticleClick?: (article: Article) => void;
}

export function BildeloggTab({ articles, onArticleClick }: BildeloggTabProps) {
  const { t } = useTranslation();
  const [range, setRange] = useState<RangeKey>("30d");
  const [method, setMethod] = useState<string>("all");
  const [category, setCategory] = useState<string>("all");

  const logQueryParams = useMemo(() => {
    const sp = new URLSearchParams({ limit: "200", range });
    if (method !== "all") sp.set("method", method);
    if (category !== "all") sp.set("category", category);
    return sp.toString();
  }, [range, method, category]);

  const { data: logs = [], isLoading, isError, refetch, isFetching } = useQuery<ImageLogEntry[]>({
    queryKey: ["admin-image-log", range, method, category],
    queryFn: () => apiRequest<ImageLogEntry[]>(`/api/admin/image-log?${logQueryParams}`),
  });

  const { data: dashboard, refetch: refetchDashboard } = useQuery<DashboardData>({
    queryKey: ["admin-image-log-dashboard", range],
    queryFn: () => apiRequest<DashboardData>(`/api/admin/image-log/dashboard?range=${range}`),
  });

  const articleMap = useMemo(() => {
    const m = new Map<string, Article>();
    articles?.forEach((a) => m.set(a.id, a));
    return m;
  }, [articles]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>(Object.keys(MOTIF_LABELS));
    logs.forEach((l) => l.motifCategory && set.add(l.motifCategory));
    return [{ value: "all", label: "Alle kategorier" }, ...Array.from(set).map((v) => ({ value: v, label: MOTIF_LABELS[v] || v }))];
  }, [logs]);

  const handleRefresh = () => {
    refetch();
    refetchDashboard();
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-full"
      data-testid="panel-bildelogg-tab"
    >
      <div className="flex items-start justify-between mb-6 gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-bildelogg-title">
            Bildelogg
          </h2>
          <p className="text-sm text-stone-500 mt-1">
            {"Ekte tall fra image_log og Bilde-AI 2.0 — kostnader, kvalitet, similaritet og trafikk."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div
            className="flex items-center gap-0.5 bg-stone-100 p-0.5 border border-stone-200/60"
            data-testid="bildelogg-range-selector"
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                onClick={() => setRange(opt.key)}
                className={`px-3 py-1.5 text-xs font-medium transition-all ${
                  range === opt.key
                    ? "bg-white text-stone-900 border border-stone-200/80"
                    : "text-stone-500 hover:text-stone-700"
                }`}
                data-testid={`bildelogg-range-${opt.key}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            onClick={handleRefresh}
            disabled={isFetching}
            className="p-2 text-stone-500 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37]/40 transition-colors disabled:opacity-50"
            data-testid="button-bildelogg-refresh"
            title="Oppdater"
          >
            <RefreshCw size={14} className={isFetching ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Bilde-AI 2.0 — kostnad og kvalitetssnitt */}
      <DashboardSection
        title="Bilde-AI 2.0"
        description="Kostnad og kvalitetssnitt for hero- og seksjons-varianter"
        icon={<ImageIcon size={16} />}
        testId="section-bilde-ai-2"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
          <div data-testid="stat-bilde-ai2-hero-cost">
            <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
              Hero-kost
            </span>
            <span className="font-semibold text-stone-900">{formatNok(dashboard?.variants.heroCostNok)}</span>
            <span className="text-[10px] text-stone-400 block">{dashboard?.variants.heroCount ?? 0} varianter</span>
          </div>
          <div data-testid="stat-bilde-ai2-section-cost">
            <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
              Seksjon-kost
            </span>
            <span className="font-semibold text-stone-900">{formatNok(dashboard?.variants.sectionCostNok)}</span>
            <span className="text-[10px] text-stone-400 block">{dashboard?.variants.sectionCount ?? 0} varianter</span>
          </div>
          <div data-testid="stat-bilde-ai2-quality">
            <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
              Kvalitetssnitt
            </span>
            <span className="font-semibold text-stone-900">
              {dashboard?.variants.avgQuality !== null && dashboard?.variants.avgQuality !== undefined
                ? `${dashboard.variants.avgQuality}/100`
                : "—"}
            </span>
          </div>
          <div data-testid="stat-bilde-ai2-warnings">
            <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block flex items-center gap-1">
              {dashboard && dashboard.similarity.openWarnings > 0 && (
                <AlertTriangle size={10} className="text-amber-500" />
              )}
              Similaritets-advarsler
            </span>
            <span className={`font-semibold ${dashboard && dashboard.similarity.openWarnings > 0 ? "text-amber-600" : "text-stone-900"}`}>
              {dashboard?.similarity.openWarnings ?? 0}
            </span>
            <span className="text-[10px] text-stone-400 block">
              terskel {(dashboard?.similarity.threshold ?? 0.85).toFixed(2)}
            </span>
          </div>
        </div>
      </DashboardSection>

      {/* Inntekt fra blogg-trafikk */}
      <div className="mt-4">
        <DashboardSection
          title="Bilde-AI vs inntekt"
          description="Konverteringer attribuert til /blogg/<slug> via landingsside"
          icon={<ImageIcon size={16} />}
          testId="section-bildelogg-revenue"
        >
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div data-testid="stat-bildelogg-revenue">
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                Inntekt
              </span>
              <span className="font-semibold text-stone-900">
                {dashboard
                  ? `${Math.round((dashboard.revenue.totalRevenueOre || 0) / 100).toLocaleString("nb-NO")} kr`
                  : "—"}
              </span>
            </div>
            <div data-testid="stat-bildelogg-orders">
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                Ordrer
              </span>
              <span className="font-semibold text-stone-900">{dashboard?.revenue.totalOrders ?? 0}</span>
            </div>
          </div>
        </DashboardSection>
      </div>

      {/* Topp-artikler etter trafikk + inntekt */}
      <div className="mt-4">
        <DashboardSection
          title="Topp-artikler — bilder, trafikk og inntekt"
          description="Antall bilder, side-visninger fra page_views og attribuert inntekt fra conversions"
          icon={<ImageIcon size={16} />}
          testId="section-bildelogg-top-articles"
        >
          {(!dashboard || dashboard.topArticles.length === 0) ? (
            <p className="text-xs text-stone-400 text-center py-4" data-testid="bildelogg-top-empty">
              Ingen artikler i tidsrommet.
            </p>
          ) : (
            <table className="w-full text-xs" data-testid="table-bildelogg-top">
              <thead>
                <tr className="border-b border-stone-100">
                  <th className="text-left py-1.5 font-semibold text-stone-600">Artikkel</th>
                  <th className="text-right py-1.5 font-semibold text-stone-600">Bilder</th>
                  <th className="text-right py-1.5 font-semibold text-stone-600">Visninger</th>
                  <th className="text-right py-1.5 font-semibold text-stone-600">Ordrer</th>
                  <th className="text-right py-1.5 font-semibold text-stone-600">Inntekt</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.topArticles.map((row) => {
                  const article = articleMap.get(row.articleId);
                  const label = row.title || article?.title || `${row.articleId.substring(0, 8)}…`;
                  return (
                    <tr key={row.articleId} className="border-b border-stone-50 hover:bg-stone-50/50" data-testid={`row-top-article-${row.articleId}`}>
                      <td className="py-1.5">
                        {article ? (
                          <button
                            type="button"
                            onClick={() => onArticleClick?.(article)}
                            className="text-stone-700 hover:text-[#D4AF37] truncate text-left"
                            data-testid={`link-top-article-${row.articleId}`}
                          >
                            {label}
                          </button>
                        ) : (
                          <span className="text-stone-500">{label}</span>
                        )}
                      </td>
                      <td className="py-1.5 text-right tabular-nums text-stone-700">{row.imageCount}</td>
                      <td className="py-1.5 text-right tabular-nums text-stone-700">{row.views.toLocaleString("nb-NO")}</td>
                      <td className="py-1.5 text-right tabular-nums text-stone-700">{row.orders}</td>
                      <td className="py-1.5 text-right tabular-nums text-stone-700">
                        {Math.round((row.revenueOre || 0) / 100).toLocaleString("nb-NO")} kr
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </DashboardSection>
      </div>

      <div className="mt-4">
        <DashboardSection
          title="Bildeoversikt"
          description="Automatisk genererte artikkelbilder fra AI og Pexels"
          icon={<ImageIcon size={16} />}
          testId="section-bildelogg"
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-sm">
              <div data-testid="stat-bildelogg-total">
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                  Totalt
                </span>
                <span className="font-semibold text-stone-900">{dashboard?.log.total ?? 0}</span>
              </div>
              <div data-testid="stat-bildelogg-ai">
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                  AI-generert
                </span>
                <span className="font-semibold text-stone-700">{dashboard?.log.aiCount ?? 0}</span>
              </div>
              <div data-testid="stat-bildelogg-pexels">
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                  Pexels
                </span>
                <span className="font-semibold text-stone-900">{dashboard?.log.pexelsCount ?? 0}</span>
              </div>
              <div data-testid="stat-bildelogg-cost">
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                  Kost
                </span>
                <span className="font-semibold text-stone-900">{formatNok(dashboard?.log.totalCostNok)}</span>
              </div>
              <div data-testid="stat-bildelogg-categories">
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                  Kategorier
                </span>
                <span className="font-semibold text-stone-900">{dashboard?.log.uniqueCategories ?? 0}/8</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Filter</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="text-xs border border-stone-200 px-2 py-1 bg-white"
                data-testid="select-bildelogg-method"
              >
                {METHOD_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="text-xs border border-stone-200 px-2 py-1 bg-white"
                data-testid="select-bildelogg-category"
              >
                {categoryOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>

            {isError && (
              <div
                className="text-xs text-stone-600 bg-stone-50 border border-stone-200 px-3 py-2"
                data-testid="bildelogg-error"
              >
                {t("adminMisc.kunneIkke")}
              </div>
            )}

            {isLoading && (
              <div className="text-xs text-stone-400 text-center py-6" data-testid="bildelogg-loading">
                Laster bildelogg…
              </div>
            )}

            {!isLoading && !isError && logs.length === 0 && (
              <div className="text-xs text-stone-400 text-center py-6" data-testid="bildelogg-empty">
                Ingen bilder logget i dette tidsrommet eller filteret.
              </div>
            )}

            {!isLoading && logs.length > 0 && (
              <div className="border border-stone-100 overflow-x-auto">
                <table className="w-full text-xs" data-testid="table-bildelogg">
                  <thead>
                    <tr className="bg-stone-50 border-b border-stone-100">
                      <th className="text-left px-2 py-1.5 font-semibold text-stone-600 w-16">Bilde</th>
                      <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Artikkel</th>
                      <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Kategori</th>
                      <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Metode</th>
                      <th className="text-right px-2 py-1.5 font-semibold text-stone-600">Kost</th>
                      <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Beskrivelse</th>
                      <th className="text-left px-2 py-1.5 font-semibold text-stone-600 whitespace-nowrap">Tidspunkt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => {
                      const article = articleMap.get(log.articleId);
                      const articleLabel = article?.title ?? `${log.articleId.substring(0, 8)}…`;
                      const description = (log.aiDescription || log.prompt || "").trim();
                      const truncatedDescription =
                        description.length > 90 ? `${description.substring(0, 90)}…` : description;

                      return (
                        <tr
                          key={log.id}
                          className="border-b border-stone-50 hover:bg-stone-50/50"
                          data-testid={`row-image-log-${log.id}`}
                        >
                          <td className="px-2 py-1.5">
                            {log.imageUrl ? (
                              <img
                                src={log.imageUrl}
                                alt=""
                                loading="lazy"
                                className="w-12 h-12 object-cover border border-stone-200"
                                data-testid={`thumb-image-log-${log.id}`}
                              />
                            ) : (
                              <div className="w-12 h-12 bg-stone-100 border border-stone-200 flex items-center justify-center">
                                <ImageIcon size={14} className="text-stone-300" />
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-1.5 max-w-[220px]">
                            {article ? (
                              <button
                                type="button"
                                onClick={() => onArticleClick?.(article)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-700 hover:text-[#D4AF37] truncate text-left"
                                title={article.title}
                                data-testid={`link-article-${log.articleId}`}
                              >
                                <span className="truncate">{articleLabel}</span>
                                <ExternalLink size={10} className="flex-shrink-0 opacity-60" />
                              </button>
                            ) : (
                              <span
                                className="text-[11px] font-medium text-stone-400 truncate block"
                                title={log.articleId}
                                data-testid={`link-article-${log.articleId}`}
                              >
                                {articleLabel}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold bg-stone-50 text-stone-700 border border-stone-200 whitespace-nowrap">
                              {MOTIF_LABELS[log.motifCategory] || log.motifCategory}
                            </span>
                          </td>
                          <td className="px-2 py-1.5">
                            <span
                              className={`text-[10px] font-medium ${
                                log.method === "ai" ? "text-stone-600" : "text-[#D4AF37]"
                              }`}
                            >
                              {log.method === "ai" ? "AI" : log.method === "pexels" ? "Pexels" : log.method}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums text-stone-600">
                            {log.costNok !== null ? `${log.costNok} kr` : "—"}
                          </td>
                          <td
                            className="px-2 py-1.5 text-stone-500 max-w-[280px]"
                            title={description}
                          >
                            {truncatedDescription || "—"}
                          </td>
                          <td className="px-2 py-1.5 text-stone-500 whitespace-nowrap">
                            {formatDateTime(log.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </DashboardSection>
      </div>
    </motion.div>
  );
}
