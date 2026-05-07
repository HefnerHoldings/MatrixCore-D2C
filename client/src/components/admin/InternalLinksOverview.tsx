import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link2, AlertTriangle, ArrowRight, ArrowDown, Sparkles, RefreshCw } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";

import { useTranslation } from "react-i18next";
interface LinkStat {
  id: string;
  title: string;
  slug: string;
  outgoingLinks: number;
  incomingLinks: number;
}

interface LinksData {
  articles: LinkStat[];
  orphanPages: LinkStat[];
  noOutgoingLinks: LinkStat[];
  fewestIncoming: LinkStat[];
  lowOutgoingLinks: LinkStat[];
  totalArticles: number;
  averageOutgoing: number;
  averageIncoming: number;
}

interface LinkSuggestion {
  slug: string;
  title: string;
  relevanceScore: number;
  reason: string;
  suggestedAnchor: string;
}

function SuggestButton({ articleId }: { articleId: string }) {
  const [suggestions, setSuggestions] = useState<LinkSuggestion[] | null>(null);
  const suggestMutation = useMutation({
    mutationFn: () => apiRequest<LinkSuggestion[]>(`/api/admin/internal-links/suggest/${articleId}`, { method: "POST" }),
    onSuccess: (data) => setSuggestions(data),
  });

  return (
    <div>
      <button
        onClick={() => suggestMutation.mutate()}
        disabled={suggestMutation.isPending}
        className="text-xs px-1.5 py-0.5 bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center gap-1 transition-colors"
        data-testid={`button-suggest-links-${articleId}`}
      >
        {suggestMutation.isPending ? <RefreshCw size={10} className="animate-spin" /> : <Sparkles size={10} />}
        {t("internalLinksOverview:foreslaa")}
      </button>
      {suggestMutation.isError && (
        <p className="text-xs text-stone-500 mt-1">{(suggestMutation.error as Error)?.message || "Feil"}</p>
      )}
      {suggestions && suggestions.length > 0 && (
        <div className="mt-1.5 border border-stone-200 bg-white divide-y divide-stone-100">
          {suggestions.slice(0, 5).map((s, i) => (
            <div key={i} className="px-2 py-1.5 text-xs">
              <span className="font-medium text-stone-800">{s.title}</span>
              <span className="text-stone-400 ml-1">({s.suggestedAnchor})</span>
            </div>
          ))}
        </div>
      )}
      {suggestions && suggestions.length === 0 && (
        <p className="text-xs text-stone-400 mt-1">Ingen forslag funnet</p>
      )}
    </div>
  );
}

function ArticleRow({ page, variant }: { page: LinkStat; variant: "orphan" | "no-outgoing" | "low-incoming" | "low-outgoing" }) {
  const colors = {
    orphan: { text: "text-stone-700", stats: "text-stone-500" },
    "no-outgoing": { text: "text-stone-700", stats: "text-stone-500" },
    "low-incoming": { text: "text-stone-700", stats: "text-stone-500" },
    "low-outgoing": { text: "text-stone-700", stats: "text-stone-500" },
  };
  const c = colors[variant];

  return (
    <div className="px-2.5 py-2 flex items-center justify-between text-sm" data-testid={`${variant}-${page.id}`}>
      <div className="flex-1 min-w-0">
        <span className={`${c.text} truncate block`}>{page.title}</span>
        <div className="mt-1">
          <SuggestButton articleId={page.id} />
        </div>
      </div>
      <div className={`flex items-center gap-3 text-xs ${c.stats} ml-2 shrink-0`}>
        <span>{page.outgoingLinks} ut</span>
        <span>{page.incomingLinks} inn</span>
      </div>
    </div>
  );
}

export function InternalLinksOverview() {
  const { data, isLoading, isError, error } = useQuery<LinksData>({
    queryKey: ["internal-links-stats"],
    queryFn: () => apiRequest<LinksData>("/api/admin/internal-links/stats"),
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <div className="p-6 text-center text-stone-400 text-sm" data-testid="panel-internal-links-loading">
        Laster intern lenke-data...
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-6 text-center text-stone-400 text-sm" data-testid="panel-internal-links-error">
        <p className="font-medium">Kunne ikke hente lenkedata</p>
        <p className="text-xs mt-1">{(error as Error)?.message || "Ukjent feil"}</p>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-3" data-testid="panel-internal-links">
      <div className="flex items-center gap-2">
        <Link2 size={16} className="text-stone-600" />
        <h3 className="font-medium text-stone-900">Intern lenkeoversikt</h3>
      </div>

      <div className="grid grid-cols-3 gap-px bg-stone-200 border border-stone-200">
        <div className="bg-white p-3 text-center">
          <div className="text-xl font-bold text-stone-900" data-testid="text-total-articles">{data.totalArticles}</div>
          <div className="text-xs text-stone-500">Publiserte artikler</div>
        </div>
        <div className="bg-white p-3 text-center">
          <div className="text-xl font-bold text-stone-900" data-testid="text-avg-outgoing">{data.averageOutgoing}</div>
          <div className="text-xs text-stone-500">{t("internalLinksOverview:snittUtgaaende")}</div>
        </div>
        <div className="bg-white p-3 text-center">
          <div className="text-xl font-bold text-stone-900" data-testid="text-avg-incoming">{data.averageIncoming}</div>
          <div className="text-xs text-stone-500">Snitt innkommende</div>
        </div>
      </div>

      {data.orphanPages.length > 0 && (
        <div className="border border-stone-200 bg-stone-50">
          <div className="p-2.5 border-b border-stone-200 flex items-center gap-1.5">
            <AlertTriangle size={14} className="text-stone-500" />
            <span className="text-sm font-medium text-stone-600">Ingen innkommende lenker ({data.orphanPages.length})</span>
          </div>
          <div className="divide-y divide-red-100">
            {data.orphanPages.slice(0, 8).map(page => (
              <ArticleRow key={page.id} page={page} variant="orphan" />
            ))}
            {data.orphanPages.length > 8 && (
              <div className="px-2.5 py-1.5 text-xs text-stone-500">+ {data.orphanPages.length - 8} til</div>
            )}
          </div>
        </div>
      )}

      {data.noOutgoingLinks.length > 0 && (
        <div className="border border-stone-200 bg-stone-50">
          <div className="p-2.5 border-b border-stone-200 flex items-center gap-1.5">
            <ArrowRight size={14} className="text-stone-500" />
            <span className="text-sm font-medium text-stone-600">{t("internalLinksOverview:ingenUtgaaendeLenker")} ({data.noOutgoingLinks.length})</span>
          </div>
          <div className="divide-y divide-amber-100">
            {data.noOutgoingLinks.slice(0, 8).map(page => (
              <ArticleRow key={page.id} page={page} variant="no-outgoing" />
            ))}
            {data.noOutgoingLinks.length > 8 && (
              <div className="px-2.5 py-1.5 text-xs text-stone-400">+ {data.noOutgoingLinks.length - 8} til</div>
            )}
          </div>
        </div>
      )}

      {data.fewestIncoming.length > 0 && (
        <div className="border border-stone-200 bg-stone-50">
          <div className="p-2.5 border-b border-stone-200 flex items-center gap-1.5">
            <ArrowDown size={14} className="text-stone-500" />
            <span className="text-sm font-medium text-stone-600">{t("internalLinksOverview:faerrestInnkommendeLenkerTopp10")}</span>
          </div>
          <div className="divide-y divide-orange-100">
            {data.fewestIncoming.map(page => (
              <ArticleRow key={page.id} page={page} variant="low-incoming" />
            ))}
          </div>
        </div>
      )}

      {data.lowOutgoingLinks.length > 0 && (
        <div className="border border-stone-200 bg-stone-50">
          <div className="p-2.5 border-b border-stone-200 flex items-center gap-1.5">
            <ArrowRight size={14} className="text-stone-500" />
            <span className="text-sm font-medium text-stone-600">{t("internalLinksOverview:faaUtgaaendeLenker")} ({data.lowOutgoingLinks.length})</span>
          </div>
          <div className="divide-y divide-yellow-100">
            {data.lowOutgoingLinks.slice(0, 8).map(page => (
              <ArticleRow key={page.id} page={page} variant="low-outgoing" />
            ))}
            {data.lowOutgoingLinks.length > 8 && (
              <div className="px-2.5 py-1.5 text-xs text-stone-400">+ {data.lowOutgoingLinks.length - 8} til</div>
            )}
          </div>
        </div>
      )}

      <details className="border border-stone-200 bg-white">
        <summary className="p-2.5 text-sm font-medium text-stone-600 cursor-pointer hover:bg-stone-50" data-testid="toggle-all-articles-links">
          Alle artikler ({data.articles.length})
        </summary>
        <div className="divide-y divide-stone-100 max-h-64 overflow-y-auto">
          {data.articles.map(article => (
            <div key={article.id} className="px-2.5 py-1.5 flex items-center justify-between text-sm hover:bg-stone-50">
              <div className="flex-1 min-w-0 flex items-center gap-2">
                <span className="text-stone-700 truncate">{article.title}</span>
                <SuggestButton articleId={article.id} />
              </div>
              <div className="flex items-center gap-3 text-xs text-stone-500 ml-2 shrink-0">
                <span>{article.outgoingLinks} ut</span>
                <span>{article.incomingLinks} inn</span>
              </div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
