import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/admin-utils";
import { Sparkles, RefreshCw, Loader2, AlertTriangle, CheckCircle2, Plus, Wand2 } from "lucide-react";
import type { NoveltyReport, NoveltyStatus, WidgetSuggestion } from "@shared/schema";

interface NoveltyPanelProps {
  articleId: string;
}

const STATUS_LABEL: Record<NoveltyStatus, string> = {
  green: "Unik",
  yellow: "Noe likhet",
  red: "Høy likhet",
};

const STATUS_STYLES: Record<NoveltyStatus, string> = {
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

const POSITION_LABEL: Record<string, string> = {
  "before-first-h2": "før første H2",
  "after-first-h2": "etter første H2",
  "before-h2-index": "før valgt H2",
  "after-h2-index": "etter valgt H2",
  "end-of-article": "på slutten",
};

export function NoveltyPanel({ articleId }: NoveltyPanelProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const noveltyQuery = useQuery<NoveltyReport>({
    queryKey: ["article-novelty", articleId],
    queryFn: () => apiRequest(`/api/admin/article-hub/${articleId}/novelty`),
  });

  const widgetsQuery = useQuery<WidgetSuggestion[]>({
    queryKey: ["article-widget-suggestions", articleId],
    queryFn: () => apiRequest(`/api/admin/article-hub/${articleId}/widget-suggestions`),
  });

  const recomputeNovelty = useMutation({
    mutationFn: () => apiRequest(`/api/admin/article-hub/${articleId}/novelty?refresh=1`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["article-novelty", articleId] });
      toast({ title: "Novelty oppdatert" });
    },
    onError: (err) => toast({ title: "Kunne ikke beregne", description: String(err), variant: "destructive" }),
  });

  // Task #637 — Skriv om intro/konklusjon når novelty-segmentet er gult/rødt.
  // Bruker eksisterende fix-segment-endepunkt (target="intro"|"conclusion").
  const fixSegmentMutation = useMutation({
    mutationFn: (segment: "intro" | "conclusion") => apiRequest(`/api/admin/article-hub/${articleId}/fix-segment`, {
      method: "POST",
      body: JSON.stringify({
        target: segment,
        instruction: segment === "intro"
          ? "Skriv om introen for å gjøre den unik. Den ligner mye på tidligere artikler — bytt vinkel, hook eller åpningspåstand."
          : "Skriv om konklusjonen for å gjøre den unik. Den ligner mye på tidligere artikler — endre takeaway eller call-to-action.",
      }),
      headers: { "Content-Type": "application/json" },
    }),
    onSuccess: (_data, segment) => {
      toast({
        title: segment === "intro" ? "Intro skrevet om" : "Konklusjon skrevet om",
        description: "Last inn editoren på nytt for å se den oppdaterte teksten.",
      });
      queryClient.invalidateQueries({ queryKey: ["article-novelty", articleId] });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err) => toast({ title: "Kunne ikke skrive om", description: String(err), variant: "destructive" }),
  });

  const injectMutation = useMutation({
    mutationFn: (suggestionIndex: number) => apiRequest(`/api/admin/article-hub/${articleId}/widget-suggestions/inject`, {
      method: "POST",
      body: JSON.stringify({ suggestionIndex }),
      headers: { "Content-Type": "application/json" },
    }),
    onSuccess: () => {
      toast({ title: "Widget satt inn", description: "Last inn editoren på nytt for å se den" });
      queryClient.invalidateQueries({ queryKey: ["article-widget-suggestions", articleId] });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err) => toast({ title: "Kunne ikke sette inn", description: String(err), variant: "destructive" }),
  });

  const novelty = noveltyQuery.data;
  const widgets = widgetsQuery.data || [];

  return (
    <div className="border border-stone-200 bg-white" data-testid="novelty-panel">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Tekstnovelty &amp; widgets</span>
        </div>
        <button
          onClick={() => recomputeNovelty.mutate()}
          disabled={recomputeNovelty.isPending}
          className="text-[10px] inline-flex items-center gap-1 text-stone-500 hover:text-stone-900 disabled:opacity-50"
          data-testid="button-recompute-novelty"
        >
          {recomputeNovelty.isPending ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
          Oppdater
        </button>
      </div>

      <div className="p-3 space-y-3">
        {noveltyQuery.isLoading ? (
          <div className="flex items-center gap-2 text-[11px] text-stone-500" data-testid="text-novelty-loading">
            <Loader2 size={12} className="animate-spin" /> Beregner novelty…
          </div>
        ) : novelty ? (
          <div className="space-y-2" data-testid="novelty-content">
            <div className={`flex items-center justify-between border px-2 py-1.5 ${STATUS_STYLES[novelty.status]}`} data-testid={`novelty-status-${novelty.status}`}>
              <span className="text-[11px] font-medium flex items-center gap-1.5">
                {novelty.status === "green" ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                {STATUS_LABEL[novelty.status]}
              </span>
              <span className="text-[11px] tabular-nums" data-testid="text-novelty-score">
                {(novelty.score * 100).toFixed(0)} % likhet
              </span>
            </div>

            {novelty.suggestion && (
              <p className="text-[11px] text-stone-700 leading-snug" data-testid="text-novelty-suggestion">
                {novelty.suggestion}
              </p>
            )}

            {novelty.segments && (
              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <div className={`border px-2 py-1 ${STATUS_STYLES[novelty.segments.intro.status]}`} data-testid="segment-intro">
                  <div className="flex items-center justify-between gap-1">
                    <span>Intro: {(novelty.segments.intro.score * 100).toFixed(0)}%</span>
                  </div>
                  {novelty.segments.intro.status !== "green" && (
                    <button
                      onClick={() => fixSegmentMutation.mutate("intro")}
                      disabled={fixSegmentMutation.isPending}
                      className="mt-1 inline-flex items-center gap-1 text-[10px] text-stone-700 hover:text-stone-900 disabled:opacity-50 underline-offset-2 hover:underline"
                      data-testid="button-fix-intro"
                    >
                      {fixSegmentMutation.isPending && fixSegmentMutation.variables === "intro"
                        ? <Loader2 size={10} className="animate-spin" />
                        : <Wand2 size={10} />}
                      Skriv om intro
                    </button>
                  )}
                </div>
                <div className={`border px-2 py-1 ${STATUS_STYLES[novelty.segments.conclusion.status]}`} data-testid="segment-conclusion">
                  <div className="flex items-center justify-between gap-1">
                    <span>Konkl.: {(novelty.segments.conclusion.score * 100).toFixed(0)}%</span>
                  </div>
                  {novelty.segments.conclusion.status !== "green" && (
                    <button
                      onClick={() => fixSegmentMutation.mutate("conclusion")}
                      disabled={fixSegmentMutation.isPending}
                      className="mt-1 inline-flex items-center gap-1 text-[10px] text-stone-700 hover:text-stone-900 disabled:opacity-50 underline-offset-2 hover:underline"
                      data-testid="button-fix-conclusion"
                    >
                      {fixSegmentMutation.isPending && fixSegmentMutation.variables === "conclusion"
                        ? <Loader2 size={10} className="animate-spin" />
                        : <Wand2 size={10} />}
                      Skriv om konkl.
                    </button>
                  )}
                </div>
              </div>
            )}

            {novelty.autoRegenAttempted && (
              <div className="text-[10px] text-stone-500 italic" data-testid="text-auto-regen">
                Intro/konklusjon ble automatisk skrevet om for å øke unikheten.
              </div>
            )}

            {novelty.nearestNeighbors.length > 0 && (
              <details className="text-[11px]">
                <summary className="cursor-pointer text-stone-500 hover:text-stone-900">
                  {novelty.nearestNeighbors.length} nærmeste artikler
                </summary>
                <ul className="mt-1.5 space-y-1">
                  {novelty.nearestNeighbors.map((n) => (
                    <li key={n.id} className="flex items-center justify-between gap-2" data-testid={`neighbor-${n.id}`}>
                      <span className="truncate text-stone-700">{n.title}</span>
                      <span className="text-stone-500 tabular-nums shrink-0">{(n.similarity * 100).toFixed(0)}%</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-stone-500" data-testid="text-novelty-empty">
            Ingen novelty-rapport ennå.
          </div>
        )}

        <div className="border-t border-stone-100 pt-2">
          <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1.5 flex items-center justify-between">
            <span>Widget-forslag</span>
            <span data-testid="text-widget-count">{widgets.filter(w => !w.injected).length} ledige</span>
          </div>
          {widgetsQuery.isLoading ? (
            <div className="text-[11px] text-stone-500"><Loader2 size={11} className="animate-spin inline mr-1" /> Analyserer…</div>
          ) : widgets.length === 0 ? (
            <div className="text-[11px] text-stone-500" data-testid="text-no-widget-suggestions">
              Ingen forslag for denne artikkelen.
            </div>
          ) : (
            <ul className="space-y-1.5">
              {widgets.map((w, i) => (
                <li
                  key={`${w.widgetType}-${i}`}
                  className={`border px-2 py-1.5 text-[11px] ${w.injected ? "bg-stone-50 border-stone-200 text-stone-400" : "bg-white border-stone-200"}`}
                  data-testid={`widget-suggestion-${i}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">
                      {WIDGET_LABEL[w.widgetType] || w.widgetType}
                    </span>
                    <span className="text-[10px] tabular-nums shrink-0">
                      {(w.confidence * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="text-[10px] text-stone-500 mt-0.5 leading-snug">
                    {w.reason} <span className="text-stone-400">({POSITION_LABEL[w.position] || w.position})</span>
                  </div>
                  {!w.injected && (
                    <button
                      onClick={() => injectMutation.mutate(i)}
                      disabled={injectMutation.isPending}
                      className="mt-1 inline-flex items-center gap-1 text-[10px] text-stone-700 hover:text-stone-900 disabled:opacity-50"
                      data-testid={`button-inject-widget-${i}`}
                    >
                      <Plus size={10} /> Sett inn nå
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
