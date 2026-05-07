import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Loader2,
  RotateCcw,
  Clock,
} from "lucide-react";
import { TRAFFIC_COLORS } from "./ContentAnalyticsTab-types";
import type { ArticleDetail, RefreshedArticle } from "./ContentAnalyticsTab-types";

import { useTranslation } from "react-i18next";
export function MiniBarChart({ data, color = "#78716c", height = 40 }: { data: number[]; color?: string; height?: number }) {
  if (!data.length) return null;
  const max = Math.max(...data, 1);
  const barWidth = Math.max(2, Math.min(8, 200 / data.length));
  return (
    <div className="flex items-end gap-px" style={{ height }} data-testid="chart-mini-bar">
      {data.map((v, i) => (
        <div
          key={i}
          style={{
            width: barWidth,
            height: `${(v / max) * 100}%`,
            backgroundColor: color,
            minHeight: v > 0 ? 2 : 0,
          }}
          className="rounded-t-sm opacity-80"
        />
      ))}
    </div>
  );
}

export function TrafficChart({ dailyViews, days }: { dailyViews: { date: string; views: number }[]; days: number }) {
  const filtered = dailyViews.slice(-days);
  if (!filtered.length) {
    return <div className="text-center text-stone-500 py-8 text-sm">Ingen data for perioden</div>;
  }
  const max = Math.max(...filtered.map(d => d.views), 1);
  return (
    <div className="flex items-end gap-1 h-48 px-2" data-testid="chart-traffic">
      {filtered.map((d, i) => (
        <div key={i} className="flex flex-col items-center flex-1 min-w-0 group relative">
          <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-stone-800 text-white text-[10px] px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-10">
            {d.date}: {d.views} visninger
          </div>
          <div
            className="w-full rounded-t-sm transition-all bg-stone-500 hover:bg-stone-600"
            style={{ height: `${(d.views / max) * 100}%`, minHeight: d.views > 0 ? 2 : 0 }}
          />
          {filtered.length <= 31 && i % Math.ceil(filtered.length / 7) === 0 && (
            <span className="text-[9px] text-stone-500 mt-1 truncate w-full text-center">
              {d.date.slice(5)}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export function ExpandedArticleDetail({ slug, days }: { slug: string; days: number }) {
  const { data, isLoading } = useQuery<ArticleDetail>({
    queryKey: ["article-detail", slug, days],
    queryFn: () => apiRequest<ArticleDetail>(`/api/content-analytics/article/${slug}?days=${days}`),
  });

  if (isLoading) return <div className="p-4 text-sm text-stone-500">Laster...</div>;
  if (!data) return null;

  return (
    <div className="p-4 bg-stone-50 border-t border-stone-100 space-y-4" data-testid={`detail-${slug}`}>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs font-medium text-stone-500 mb-2">Daglig trafikk</p>
          <MiniBarChart data={data.dailyViews.map(d => d.views)} color="#78716c" height={48} />
        </div>
        <div>
          <p className="text-xs font-medium text-stone-500 mb-2">Trafikkfordeling</p>
          <div className="space-y-1">
            {data.trafficBreakdown.map(t => {
              const total = data.trafficBreakdown.reduce((s, x) => s + x.count, 0) || 1;
              return (
                <div key={t.type} className="flex items-center gap-2 text-xs">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: TRAFFIC_COLORS[t.type] || "#9ca3af" }} />
                  <span className="text-stone-600 w-16">{t.type}</span>
                  <div className="flex-1 bg-stone-200 rounded-full h-1.5">
                    <div className="h-1.5 rounded-full" style={{ width: `${(t.count / total) * 100}%`, backgroundColor: TRAFFIC_COLORS[t.type] || "#9ca3af" }} />
                  </div>
                  <span className="text-stone-500 tabular-nums">{t.count}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {data.referrers.length > 0 && (
        <div>
          <p className="text-xs font-medium text-stone-500 mb-2">Topp referansesider</p>
          <div className="space-y-1">
            {data.referrers.slice(0, 5).map(r => (
              <div key={r.referrer} className="flex justify-between text-xs">
                <span className="text-stone-600 truncate max-w-[200px]">{r.referrer}</span>
                <span className="text-stone-500 tabular-nums">{r.count}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function RefreshedArticlesSection() {
  const { data: refreshedArticles, isLoading } = useQuery<RefreshedArticle[]>({
    queryKey: ["content-analytics-refreshed"],
    queryFn: () => apiRequest<RefreshedArticle[]>("/api/content-analytics/refreshed-articles"),
  });

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "—";
    return new Date(dateStr).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
  };

  const statusBadge = (status: string, reviewStatus: string | null) => {
    if (reviewStatus === "pending_review") {
      return <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-stone-50 text-stone-600">{t("contentAnalyticsTabCharts:venterPaaGodkjenning")}</span>;
    }
    if (status === "published") {
      return <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-stone-50 text-stone-700">Publisert</span>;
    }
    return <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">{status}</span>;
  };

  return (
    <div className="bg-white border border-stone-200 overflow-hidden" data-testid="card-refreshed-articles">
      <div className="px-6 py-4 border-b border-stone-100">
        <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
          <RotateCcw size={16} className="text-[#D4AF37]" />
          Artikkelfornyelse
        </h3>
      </div>
      <div className="px-6 py-5">
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={20} className="animate-spin text-stone-500" />
          </div>
        ) : !refreshedArticles || refreshedArticles.length === 0 ? (
          <div className="text-center py-6">
            <RotateCcw size={24} className="mx-auto text-stone-400 mb-2" />
            <p className="text-sm text-stone-500">{t("contentAnalyticsTabCharts:ingenArtiklerErOppdatertEnnaa")}</p>
            <p className="text-xs text-stone-400 mt-1">Systemet oppdaterer automatisk svake artikler ukentlig</p>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-stone-500 mb-3">
              {refreshedArticles.length} artikkel(er) oppdatert automatisk
            </p>
            {refreshedArticles.map(article => (
              <div
                key={article.id}
                className="border border-stone-100 p-3 hover:bg-stone-50 transition-colors"
                data-testid={`refreshed-article-${article.id}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <h4 className="text-sm font-medium text-[#1C1C1C] truncate">{article.title}</h4>
                      <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-[#D4AF37]/10 text-[#D4AF37] shrink-0">
                        <RotateCcw size={9} className="mr-0.5" />
                        {article.refreshCount || 1}x oppdatert
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-stone-500">
                      <span className="flex items-center gap-1">
                        <Clock size={10} />
                        Sist oppdatert: {formatDate(article.refreshedAt)}
                      </span>
                      {statusBadge(article.status, article.reviewStatus)}
                    </div>
                  </div>
                  <div className="flex gap-1.5 text-[10px] shrink-0">
                    <span className={`px-1.5 py-0.5 rounded ${(article.seoScore || 0) >= 80 ? "bg-stone-50 text-stone-700" : (article.seoScore || 0) >= 50 ? "bg-stone-50 text-stone-600" : "bg-stone-50 text-stone-600"}`}>
                      SEO {article.seoScore || 0}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded ${(article.llmScore || 0) >= 80 ? "bg-stone-50 text-stone-700" : (article.llmScore || 0) >= 50 ? "bg-stone-50 text-stone-600" : "bg-stone-50 text-stone-600"}`}>
                      LLM {article.llmScore || 0}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
