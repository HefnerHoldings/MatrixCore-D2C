import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Image as ImageIcon, ExternalLink, RefreshCw } from "lucide-react";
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
  createdAt: string;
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

interface BildeloggTabProps {
  articles?: Article[];
  onArticleClick?: (article: Article) => void;
}

export function BildeloggTab({ articles, onArticleClick }: BildeloggTabProps) {
  const { t } = useTranslation();
  const [range, setRange] = useState<RangeKey>("30d");

  const { data: logs = [], isLoading, isError, refetch, isFetching } = useQuery<ImageLogEntry[]>({
    queryKey: ["admin-image-log", range],
    queryFn: () =>
      apiRequest<ImageLogEntry[]>(`/api/admin/image-log?limit=200&range=${range}`),
  });

  const articleMap = useMemo(() => {
    const m = new Map<string, Article>();
    articles?.forEach((a) => m.set(a.id, a));
    return m;
  }, [articles]);

  const stats = useMemo(() => {
    const total = logs.length;
    const aiCount = logs.filter((l) => l.method === "ai").length;
    const pexelsCount = logs.filter((l) => l.method === "pexels").length;
    const otherCount = total - aiCount - pexelsCount;
    const categories = new Set(logs.map((l) => l.motifCategory));
    return { total, aiCount, pexelsCount, otherCount, uniqueCategories: categories.size };
  }, [logs]);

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
            {"Oversikt over genererte artikkelbilder — metode, motivkategori og beskrivelse."}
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
            onClick={() => refetch()}
            disabled={isFetching}
            className="p-2 text-stone-500 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37]/40 transition-colors disabled:opacity-50"
            data-testid="button-bildelogg-refresh"
            title="Oppdater"
          >
            <RefreshCw size={14} className={isFetching ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      <DashboardSection
        title="Bildeoversikt"
        description="Automatisk genererte artikkelbilder fra AI og Pexels"
        icon={<ImageIcon size={16} />}
        testId="section-bildelogg"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
            <div data-testid="stat-bildelogg-total">
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                Totalt
              </span>
              <span className="font-semibold text-stone-900">{stats.total}</span>
            </div>
            <div data-testid="stat-bildelogg-ai">
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                AI-generert
              </span>
              <span className="font-semibold text-stone-700">{stats.aiCount}</span>
            </div>
            <div data-testid="stat-bildelogg-pexels">
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                Pexels
              </span>
              <span className="font-semibold text-stone-900">{stats.pexelsCount}</span>
            </div>
            <div data-testid="stat-bildelogg-categories">
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">
                Kategorier
              </span>
              <span className="font-semibold text-stone-900">{stats.uniqueCategories}/8</span>
            </div>
          </div>

          {isError && (
            <div
              className="text-xs text-stone-600 bg-stone-50 border border-stone-200 px-3 py-2"
              data-testid="bildelogg-error"
            >
              {t("adminMisc.kunneIkkeHenteBildeloggen")}
            </div>
          )}

          {isLoading && (
            <div className="text-xs text-stone-400 text-center py-6" data-testid="bildelogg-loading">
              Laster bildelogg…
            </div>
          )}

          {!isLoading && !isError && logs.length === 0 && (
            <div className="text-xs text-stone-400 text-center py-6" data-testid="bildelogg-empty">
              Ingen bilder logget i dette tidsrommet. Bilder logges automatisk ved
              artikkelgenerering.
            </div>
          )}

          {!isLoading && logs.length > 0 && (
            <div className="border border-stone-100 overflow-x-auto">
              <table className="w-full text-xs" data-testid="table-bildelogg">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-100">
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">
                      Artikkel
                    </th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">
                      Kategori
                    </th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Metode</th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Type</th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">
                      Beskrivelse
                    </th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600 whitespace-nowrap">
                      Tidspunkt
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => {
                    const article = articleMap.get(log.articleId);
                    const articleLabel = article?.title ?? `${log.articleId.substring(0, 8)}…`;
                    const description = (log.aiDescription || log.prompt || "").trim();
                    const truncatedDescription =
                      description.length > 90
                        ? `${description.substring(0, 90)}…`
                        : description;

                    return (
                      <tr
                        key={log.id}
                        className="border-b border-stone-50 hover:bg-stone-50/50"
                        data-testid={`row-image-log-${log.id}`}
                      >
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
                            {log.method === "ai"
                              ? "AI"
                              : log.method === "pexels"
                                ? "Pexels"
                                : log.method}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-stone-600 whitespace-nowrap">
                          {log.imageType || "kontekstuelt"}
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
    </motion.div>
  );
}
