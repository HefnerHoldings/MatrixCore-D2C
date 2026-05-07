import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/admin-utils";
import { Sparkles, RefreshCw, Loader2, AlertTriangle, CheckCircle2, Plus, Wand2 } from "lucide-react";
import type { NoveltyReport, NoveltyStatus, WidgetSuggestion } from "@shared/schema";

interface NoveltyPanelProps {
  articleId: string;
}

const STATUS_STYLES: Record<NoveltyStatus, string> = {
  green: "bg-emerald-50 text-emerald-700 border-emerald-200",
  yellow: "bg-amber-50 text-amber-800 border-amber-200",
  red: "bg-rose-50 text-rose-800 border-rose-200",
};

export function NoveltyPanel({ articleId }: NoveltyPanelProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const STATUS_LABEL: Record<NoveltyStatus, string> = {
    green: t("articleHub.novelty.statusUnique", "Unik"),
    yellow: t("articleHub.novelty.statusYellow", "Noe likhet"),
    red: t("articleHub.novelty.statusRed", "Høy likhet"),
  };

  const WIDGET_LABEL: Record<string, string> = {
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
  };

  const POSITION_LABEL: Record<string, string> = {
    "before-first-h2": t("articleHub.novelty.positions.before-first-h2", "før første H2"),
    "after-first-h2": t("articleHub.novelty.positions.after-first-h2", "etter første H2"),
    "before-h2-index": t("articleHub.novelty.positions.before-h2-index", "før valgt H2"),
    "after-h2-index": t("articleHub.novelty.positions.after-h2-index", "etter valgt H2"),
    "end-of-article": t("articleHub.novelty.positions.end-of-article", "på slutten"),
  };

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
      toast({ title: t("articleHub.novelty.updated", "Novelty oppdatert") });
    },
    onError: (err) => toast({ title: t("articleHub.novelty.computeFailed", "Kunne ikke beregne"), description: String(err), variant: "destructive" }),
  });

  // Task #637 — Skriv om intro/konklusjon når novelty-segmentet er gult/rødt.
  // Bruker eksisterende fix-segment-endepunkt (target="intro"|"conclusion").
  const fixSegmentMutation = useMutation({
    mutationFn: (segment: "intro" | "conclusion") => apiRequest(`/api/admin/article-hub/${articleId}/fix-segment`, {
      method: "POST",
      body: JSON.stringify({
        target: segment,
        instruction: segment === "intro"
          ? t("articleHub.novelty.introInstruction", "Skriv om introen for å gjøre den unik. Den ligner mye på tidligere artikler — bytt vinkel, hook eller åpningspåstand.")
          : t("articleHub.novelty.conclusionInstruction", "Skriv om konklusjonen for å gjøre den unik. Den ligner mye på tidligere artikler — endre takeaway eller call-to-action."),
      }),
      headers: { "Content-Type": "application/json" },
    }),
    onSuccess: (_data, segment) => {
      toast({
        title: segment === "intro" ? t("articleHub.novelty.introRewritten", "Intro skrevet om") : t("articleHub.novelty.conclusionRewritten", "Konklusjon skrevet om"),
        description: t("articleHub.novelty.rewriteHint", "Last inn editoren på nytt for å se den oppdaterte teksten."),
      });
      queryClient.invalidateQueries({ queryKey: ["article-novelty", articleId] });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err) => toast({ title: t("articleHub.novelty.rewriteFailed", "Kunne ikke skrive om"), description: String(err), variant: "destructive" }),
  });

  const injectMutation = useMutation({
    mutationFn: (suggestionIndex: number) => apiRequest(`/api/admin/article-hub/${articleId}/widget-suggestions/inject`, {
      method: "POST",
      body: JSON.stringify({ suggestionIndex }),
      headers: { "Content-Type": "application/json" },
    }),
    onSuccess: () => {
      toast({ title: t("articleHub.novelty.widgetInjected", "Widget satt inn"), description: t("articleHub.novelty.widgetInjectedHint", "Last inn editoren på nytt for å se den") });
      queryClient.invalidateQueries({ queryKey: ["article-widget-suggestions", articleId] });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err) => toast({ title: t("articleHub.novelty.widgetInjectFailed", "Kunne ikke sette inn"), description: String(err), variant: "destructive" }),
  });

  const novelty = noveltyQuery.data;
  const widgets = widgetsQuery.data || [];

  return (
    <div className="border border-stone-200 bg-white" data-testid="novelty-panel">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.novelty.heading", "Tekstnovelty & widgets")}</span>
        </div>
        <button
          onClick={() => recomputeNovelty.mutate()}
          disabled={recomputeNovelty.isPending}
          className="text-[10px] inline-flex items-center gap-1 text-stone-500 hover:text-stone-900 disabled:opacity-50"
          data-testid="button-recompute-novelty"
        >
          {recomputeNovelty.isPending ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
          {t("articleHub.novelty.update", "Oppdater")}
        </button>
      </div>

      <div className="p-3 space-y-3">
        {noveltyQuery.isLoading ? (
          <div className="flex items-center gap-2 text-[11px] text-stone-500" data-testid="text-novelty-loading">
            <Loader2 size={12} className="animate-spin" /> {t("articleHub.novelty.computing", "Beregner novelty…")}
          </div>
        ) : novelty ? (
          <div className="space-y-2" data-testid="novelty-content">
            <div className={`flex items-center justify-between border px-2 py-1.5 ${STATUS_STYLES[novelty.status]}`} data-testid={`novelty-status-${novelty.status}`}>
              <span className="text-[11px] font-medium flex items-center gap-1.5">
                {novelty.status === "green" ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                {STATUS_LABEL[novelty.status]}
              </span>
              <span className="text-[11px] tabular-nums" data-testid="text-novelty-score">
                {t("articleHub.novelty.similarityPct", "{{pct}} % likhet", { pct: (novelty.score * 100).toFixed(0) })}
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
                    <span>{t("articleHub.novelty.intro", "Intro: {{pct}}%", { pct: (novelty.segments.intro.score * 100).toFixed(0) })}</span>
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
                      {t("articleHub.novelty.rewriteIntro", "Skriv om intro")}
                    </button>
                  )}
                </div>
                <div className={`border px-2 py-1 ${STATUS_STYLES[novelty.segments.conclusion.status]}`} data-testid="segment-conclusion">
                  <div className="flex items-center justify-between gap-1">
                    <span>{t("articleHub.novelty.conclusion", "Konkl.: {{pct}}%", { pct: (novelty.segments.conclusion.score * 100).toFixed(0) })}</span>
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
                      {t("articleHub.novelty.rewriteConclusion", "Skriv om konkl.")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {novelty.autoRegenAttempted && (
              <div className="text-[10px] text-stone-500 italic" data-testid="text-auto-regen">
                {t("articleHub.novelty.autoRegen", "Intro/konklusjon ble automatisk skrevet om for å øke unikheten.")}
              </div>
            )}

            {novelty.nearestNeighbors.length > 0 && (
              <details className="text-[11px]">
                <summary className="cursor-pointer text-stone-500 hover:text-stone-900">
                  {t("articleHub.novelty.nearestArticles", "{{count}} nærmeste artikler", { count: novelty.nearestNeighbors.length })}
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
            {t("articleHub.novelty.empty", "Ingen novelty-rapport ennå.")}
          </div>
        )}

        <div className="border-t border-stone-100 pt-2">
          <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1.5 flex items-center justify-between">
            <span>{t("articleHub.novelty.widgetSuggestions", "Widget-forslag")}</span>
            <span data-testid="text-widget-count">{t("articleHub.novelty.freeCount", "{{count}} ledige", { count: widgets.filter(w => !w.injected).length })}</span>
          </div>
          {widgetsQuery.isLoading ? (
            <div className="text-[11px] text-stone-500"><Loader2 size={11} className="animate-spin inline mr-1" /> {t("articleHub.novelty.analyzing", "Analyserer…")}</div>
          ) : widgets.length === 0 ? (
            <div className="text-[11px] text-stone-500" data-testid="text-no-widget-suggestions">
              {t("articleHub.novelty.noWidgetSuggestions", "Ingen forslag for denne artikkelen.")}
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
                      <Plus size={10} /> {t("articleHub.novelty.insertNow", "Sett inn nå")}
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
