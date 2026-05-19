// Task #2382 — Article Hub utvidelser (UI-komponenter)
//
// Samler nye paneler/banner som brukes av ArticleHub for å unngå å
// blåse opp den allerede store ArticleHub.tsx-filen:
//   - QualityScorePersistedBanner: viser siste lagrede critic-rapport
//     uten å kalle AI på nytt (sub-step 1)
//   - LinkedCampaignsPanel: kampanjer som peker på artikkelen (sub-step 3)
//   - ClusterSuggestionsCard: AI-foreslåtte pillar-matcher (sub-step 4)
//   - WidgetRecommendationsCard: live widget-forslag i editor (sub-step 5)
//   - EditLockBanner: viser hvem som redigerer akkurat nå (sub-step 2)
//   - SectionRewriteButton: inline AI-omskriving for en seksjon (sub-step 2)
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Sparkles, Network, Zap, Lock, Megaphone, Wand2, ExternalLink, TrendingUp, X } from "lucide-react";
import { Link } from "wouter";
import { useViewportPolling } from "@/hooks/useViewportPolling";

interface QualityReportRow {
  id: string;
  overallScore: number;
  hookStrength: number;
  genericityScore: number;
  clarityScore: number;
  funnelFitScore: number;
  verdict: string;
  createdAt: string;
}

export function QualityScorePersistedBanner({
  report,
  onRunFresh,
  isRunning,
}: {
  report: QualityReportRow | null;
  onRunFresh: () => void;
  isRunning: boolean;
}) {
  const { t } = useTranslation();
  if (!report) {
    return (
      <div
        className="border border-stone-200 bg-stone-50 px-4 py-3 flex items-center justify-between gap-3 text-xs"
        data-testid="banner-quality-empty"
      >
        <span className="text-stone-600">
          {t("articleHub.qualityBanner.empty", "Ingen lagret kvalitetsrapport ennå.")}
        </span>
        <button
          type="button"
          onClick={onRunFresh}
          disabled={isRunning}
          className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#D4AF37] text-stone-900 hover:bg-[#C4A030] disabled:opacity-50 text-[10px] uppercase tracking-wider"
          data-testid="button-run-critic-empty"
        >
          {isRunning ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
          {t("articleHub.qualityBanner.runFirst", "Kjør kvalitetsanalyse")}
        </button>
      </div>
    );
  }
  const tone =
    report.overallScore >= 80
      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
      : report.overallScore >= 60
        ? "bg-amber-50 border-amber-200 text-amber-800"
        : "bg-red-50 border-red-200 text-red-800";
  return (
    <div
      className={`border px-4 py-3 flex items-center justify-between gap-3 text-xs ${tone}`}
      data-testid="banner-quality-persisted"
    >
      <div className="flex items-center gap-3">
        <span className="font-semibold" data-testid="text-quality-score">
          {t("articleHub.qualityBanner.scoreLabel", "Kvalitet: {{score}}/100", { score: report.overallScore })}
        </span>
        <span className="text-[10px] uppercase tracking-wider opacity-70">
          {t("articleHub.qualityBanner.verdict", "Dom: {{verdict}}", { verdict: report.verdict })}
        </span>
        <span className="text-[10px] opacity-60">
          {t("articleHub.qualityBanner.savedAt", "Lagret {{date}}", {
            date: new Date(report.createdAt).toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }),
          })}
        </span>
      </div>
      <button
        type="button"
        onClick={onRunFresh}
        disabled={isRunning}
        className="inline-flex items-center gap-1 px-2 py-1 border border-current/30 hover:bg-white/40 disabled:opacity-50 text-[10px] uppercase tracking-wider"
        data-testid="button-run-critic-fresh"
      >
        {isRunning ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
        {t("articleHub.qualityBanner.refresh", "Kjør på nytt")}
      </button>
    </div>
  );
}

interface LinkedCampaign {
  id: string;
  campaignId: string;
  linkType: string;
  campaignName: string | null;
  campaignStatus: string | null;
  campaignPlatform: string | null;
  notes: string | null;
  createdAt: string;
}

export function LinkedCampaignsPanel({ articleId }: { articleId: string }) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const interval = useViewportPolling(containerRef, 60000);
  const { data, isLoading } = useQuery<{ links: LinkedCampaign[] }>({
    queryKey: ["article-linked-campaigns", articleId],
    queryFn: () => apiRequest(`/api/admin/article-hub/${articleId}/linked-campaigns`),
    enabled: !!articleId,
    refetchInterval: interval,
  });
  const links = data?.links ?? [];
  return (
    <div ref={containerRef} className="border border-stone-200 bg-white p-3 w-[280px]" data-testid="panel-linked-campaigns">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-stone-500 mb-2">
        <Megaphone size={11} />
        {t("articleHub.linkedCampaigns.title", "Koblede kampanjer ({{count}})", { count: links.length })}
      </div>
      {isLoading ? (
        <div className="text-[11px] text-stone-400">{t("articleHub.linkedCampaigns.loading", "Laster…")}</div>
      ) : links.length === 0 ? (
        <div className="text-[11px] text-stone-400" data-testid="text-linked-campaigns-empty">
          {t("articleHub.linkedCampaigns.empty", "Ingen kampanjer peker på denne artikkelen.")}
        </div>
      ) : (
        <ul className="space-y-2">
          {links.map((l) => (
            <li
              key={l.id}
              className="text-[11px] border-b border-stone-100 last:border-b-0 pb-2 last:pb-0"
              data-testid={`item-linked-campaign-${l.id}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-stone-900 truncate">{l.campaignName ?? l.campaignId}</span>
                <span className="text-[10px] uppercase tracking-wider text-stone-400">{l.linkType}</span>
              </div>
              <div className="text-[10px] text-stone-500 mt-0.5 flex items-center justify-between gap-2">
                <span>{l.campaignPlatform ?? "—"} · {l.campaignStatus ?? "—"}</span>
                <Link
                  href={`/admin/marked/kampanje-hub/${l.campaignId}`}
                  className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-stone-600 hover:text-stone-900"
                  data-testid={`link-open-campaign-${l.campaignId}`}
                >
                  {t("articleHub.linkedCampaigns.open", "Åpne")}
                  <ExternalLink size={10} />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface PillarMatch {
  clusterId: string;
  clusterName: string;
  articleId: string;
  title: string;
  score: number;
}
interface ClusterSuggestionsResponse {
  pillarMatches: PillarMatch[];
  newCluster: { suggested: boolean; name: string; primaryKeyword: string } | null;
}

export function ClusterSuggestionsCard({
  articleId,
  onAssign,
}: {
  articleId: string;
  onAssign: (payload: { clusterRole: "spoke"; pillarArticleId: string }) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<ClusterSuggestionsResponse>({
    queryKey: ["article-cluster-suggestions", articleId],
    queryFn: () => apiRequest(`/api/admin/article-hub/${articleId}/cluster-suggestions`),
    enabled: !!articleId,
  });
  const generatePillarMutation = useMutation({
    mutationFn: async (payload: { name: string; primaryKeyword: string }) =>
      apiRequest<{ success: boolean; clusterId: string; planItemId: string }>(`/api/admin/clusters/generate-pillar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast({
        title: t("articleHub.clusterSuggestions.pillarQueuedTitle", "Pillar-artikkel i kø"),
        description: t(
          "articleHub.clusterSuggestions.pillarQueuedDesc",
          "Innholds-pipelinen plukker den opp ved neste kjøring.",
        ),
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/topic-clusters"] });
    },
    onError: (e: Error) =>
      toast({
        title: t("articleHub.clusterSuggestions.pillarFailed", "Kunne ikke opprette pillar"),
        description: e.message,
        variant: "destructive",
      }),
  });

  if (isLoading || !data) {
    return (
      <div className="border border-stone-200 bg-white p-3 w-[280px]" data-testid="panel-cluster-suggestions-loading">
        <div className="text-[11px] text-stone-400">
          {t("articleHub.clusterSuggestions.loading", "Analyserer klynge-tilhørighet…")}
        </div>
      </div>
    );
  }
  return (
    <div className="border border-stone-200 bg-white p-3 w-[280px]" data-testid="panel-cluster-suggestions">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-stone-500 mb-2">
        <Network size={11} />
        {t("articleHub.clusterSuggestions.title", "Klynge-forslag")}
      </div>
      {data.pillarMatches.length > 0 ? (
        <ul className="space-y-1.5">
          {data.pillarMatches.map((m) => (
            <li
              key={m.clusterId}
              className="text-[11px] flex items-center justify-between gap-2"
              data-testid={`pillar-match-${m.clusterId}`}
            >
              <span className="truncate">
                <span className="text-stone-900 font-medium">{m.clusterName}</span>
                <span className="text-stone-400 ml-1">({Math.round(m.score * 100)}%)</span>
              </span>
              <button
                type="button"
                onClick={() => onAssign({ clusterRole: "spoke", pillarArticleId: m.articleId })}
                className="text-[10px] uppercase tracking-wider px-2 py-0.5 border border-stone-300 hover:border-stone-500"
                data-testid={`button-assign-cluster-${m.clusterId}`}
              >
                {t("articleHub.clusterSuggestions.assign", "Tilordne")}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-[11px] text-stone-400 mb-2">
          {t("articleHub.clusterSuggestions.noMatch", "Ingen god match blant eksisterende pillarer.")}
        </div>
      )}
      {data.newCluster && (
        <div className="mt-3 pt-3 border-t border-stone-100">
          <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">
            {t("articleHub.clusterSuggestions.newClusterTitle", "Foreslått ny klynge")}
          </div>
          <div className="text-[11px] text-stone-700">{data.newCluster.name}</div>
          <button
            type="button"
            onClick={() =>
              generatePillarMutation.mutate({
                name: data.newCluster!.name,
                primaryKeyword: data.newCluster!.primaryKeyword,
              })
            }
            disabled={generatePillarMutation.isPending}
            className="mt-2 inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-2 py-1 bg-[#D4AF37] text-stone-900 hover:bg-[#C4A030] disabled:opacity-50"
            data-testid="button-generate-pillar"
          >
            {generatePillarMutation.isPending ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
            {t("articleHub.clusterSuggestions.generatePillar", "Generer pillar-artikkel")}
          </button>
        </div>
      )}
    </div>
  );
}

interface WidgetSuggestionItem {
  type: string;
  confidence: number;
  rationale?: string;
  insertAfterHeading?: string | null;
}

export function WidgetRecommendationsCard({ articleId }: { articleId: string }) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const interval = useViewportPolling(containerRef, 90000);
  const { data, isLoading, refetch } = useQuery<{ suggestions: WidgetSuggestionItem[] }>({
    queryKey: ["article-widget-recommendations", articleId],
    queryFn: () =>
      apiRequest(`/api/admin/article-hub/${articleId}/widget-recommendations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    enabled: !!articleId,
    refetchInterval: interval,
  });
  const suggestions = data?.suggestions ?? [];
  return (
    <div
      ref={containerRef}
      className="border border-stone-200 bg-white p-3 w-[280px]"
      data-testid="panel-widget-recommendations"
    >
      <div className="flex items-center justify-between mb-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-stone-500">
          <Zap size={11} />
          {t("articleHub.widgetRecs.title", "Widget-forslag ({{count}})", { count: suggestions.length })}
        </span>
        <button
          type="button"
          onClick={() => refetch()}
          className="text-[10px] uppercase tracking-wider text-stone-400 hover:text-stone-700"
          data-testid="button-refresh-widget-recs"
        >
          {t("articleHub.widgetRecs.refresh", "Oppdater")}
        </button>
      </div>
      {isLoading ? (
        <div className="text-[11px] text-stone-400">{t("articleHub.widgetRecs.loading", "Henter…")}</div>
      ) : suggestions.length === 0 ? (
        <div className="text-[11px] text-stone-400" data-testid="text-widget-recs-empty">
          {t("articleHub.widgetRecs.empty", "Ingen åpenbare widget-forslag.")}
        </div>
      ) : (
        <ul className="space-y-1.5">
          {suggestions.slice(0, 6).map((s, idx) => (
            <li key={idx} className="text-[11px]" data-testid={`widget-suggestion-${s.type}-${idx}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-stone-900">{s.type}</span>
                <span className="text-[10px] text-stone-400">{Math.round(s.confidence * 100)}%</span>
              </div>
              {s.rationale && <div className="text-[10px] text-stone-500 mt-0.5">{s.rationale}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface EditLockState {
  id: string;
  surface: string;
  userId: string;
  userName: string | null;
  acquiredAt: string;
  heartbeatAt: string;
}

export function EditLockBanner({ articleId, surface = "hub" }: { articleId: string; surface?: string }) {
  const { t } = useTranslation();
  const [conflict, setConflict] = useState<EditLockState | null>(null);

  useEffect(() => {
    if (!articleId) return;
    let cancelled = false;
    let heartbeatTimer: ReturnType<typeof setInterval> | undefined;

    async function acquire() {
      try {
        const res = await apiRequest<{ lock: EditLockState }>(`/api/admin/article-hub/${articleId}/lock`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ surface }),
        });
        if (cancelled) return;
        setConflict(null);
        // Heartbeat hvert 60 s — lock regnes som tapt etter 5 min uten hjerteslag.
        heartbeatTimer = setInterval(() => {
          apiRequest(`/api/admin/article-hub/${articleId}/lock`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ surface }),
          }).catch(() => {});
        }, 60_000);
      } catch (err: unknown) {
        const e = err as Error & {
          status?: number;
          details?: { lock?: EditLockState } & Record<string, unknown>;
          lock?: EditLockState;
        };
        const lockFromDetails = e?.details?.lock;
        if (lockFromDetails) setConflict(lockFromDetails);
        else if (e?.lock) setConflict(e.lock);
      }
    }
    void acquire();

    return () => {
      cancelled = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      apiRequest(`/api/admin/article-hub/${articleId}/lock?surface=${encodeURIComponent(surface)}`, {
        method: "DELETE",
      }).catch(() => {});
    };
  }, [articleId, surface]);

  if (!conflict) return null;
  return (
    <div
      className="border border-amber-200 bg-amber-50 px-4 py-2 flex items-center gap-2 text-[11px] text-amber-800"
      data-testid="banner-edit-lock-conflict"
    >
      <Lock size={12} />
      <span>
        {t("articleHub.editLock.conflict", "{{user}} redigerer i {{surface}} akkurat nå.", {
          user: conflict.userName ?? t("articleHub.editLock.anotherUser", "En annen redaktør"),
          surface: conflict.surface,
        })}
      </span>
    </div>
  );
}

// Splitter artikkel-HTML i seksjoner avgrenset av H2 (eller H3 hvis ingen H2).
// Returnerer en liste { heading, startIdx, endIdx, html } — endIdx er
// eksklusiv. Brukes av SectionRewritePanel for å rewrite én seksjon om gangen
// uten å overskrive resten av artikkelen.
export interface ArticleSection {
  heading: string;
  startIdx: number;
  endIdx: number;
  html: string;
}

export function splitArticleIntoSections(content: string): ArticleSection[] {
  if (!content) return [];
  const headingRe = /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi;
  const matches: { idx: number; heading: string; tagLength: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = headingRe.exec(content)) !== null) {
    matches.push({
      idx: m.index,
      heading: m[1].replace(/<[^>]*>/g, "").trim() || "Uten tittel",
      tagLength: m[0].length,
    });
  }
  if (matches.length === 0) {
    return [{ heading: "Hele artikkelen", startIdx: 0, endIdx: content.length, html: content }];
  }
  const sections: ArticleSection[] = [];
  if (matches[0].idx > 0) {
    sections.push({
      heading: "Intro",
      startIdx: 0,
      endIdx: matches[0].idx,
      html: content.slice(0, matches[0].idx),
    });
  }
  for (let i = 0; i < matches.length; i += 1) {
    const start = matches[i].idx;
    const end = i + 1 < matches.length ? matches[i + 1].idx : content.length;
    sections.push({
      heading: matches[i].heading,
      startIdx: start,
      endIdx: end,
      html: content.slice(start, end),
    });
  }
  return sections;
}

export function SectionRewritePanel({
  articleId,
  fullContent,
  onContentReplaced,
}: {
  articleId: string;
  fullContent: string;
  onContentReplaced?: (newFullContent: string) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const sections = splitArticleIntoSections(fullContent);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [feedback, setFeedback] = useState("");
  const selected = sections[selectedIdx] ?? sections[0];

  const mutation = useMutation({
    mutationFn: async () =>
      apiRequest<{ success: boolean; html: string }>(
        `/api/admin/article-hub/${articleId}/section-rewrite`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sectionHtml: selected?.html ?? "", feedback }),
        },
      ),
    onSuccess: async (res) => {
      if (!selected) return;
      const before = fullContent.slice(0, selected.startIdx);
      const after = fullContent.slice(selected.endIdx);
      const newFull = `${before}${res.html}${after}`;
      // Persist tilbake til artikkelen så endringen overlever sideoppdatering.
      try {
        await apiRequest(`/api/articles/${articleId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: newFull }),
        });
      } catch (e) {
        toast({
          title: t("articleHub.sectionRewrite.savedLocallyTitle", "Forhåndsvisning oppdatert"),
          description: t(
            "articleHub.sectionRewrite.savedLocallyDesc",
            "Lagring til artikkelen feilet — du må lagre manuelt: {{err}}",
            { err: (e as Error).message },
          ),
          variant: "destructive",
        });
      }
      toast({
        title: t("articleHub.sectionRewrite.successTitle", "Seksjonen omskrevet"),
        description: t(
          "articleHub.sectionRewrite.sectionLabelDesc",
          'Erstattet seksjon "{{heading}}".',
          { heading: selected.heading },
        ),
      });
      onContentReplaced?.(newFull);
      setFeedback("");
    },
    onError: (e: Error) =>
      toast({
        title: t("articleHub.sectionRewrite.failed", "Omskriving feilet"),
        description: e.message,
        variant: "destructive",
      }),
  });

  if (sections.length === 0) return null;

  return (
    <div className="border border-stone-200 bg-white p-3 space-y-2 w-[320px]" data-testid="panel-section-rewrite">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-stone-500">
        <Wand2 size={11} />
        {t("articleHub.sectionRewrite.title", "Skriv om en seksjon med AI")}
      </div>
      <select
        value={selectedIdx}
        onChange={(e) => setSelectedIdx(Number(e.target.value))}
        className="w-full text-xs border border-stone-300 px-2 py-1.5 focus:outline-none focus:border-stone-500"
        data-testid="select-section-rewrite"
      >
        {sections.map((s, idx) => (
          <option key={idx} value={idx}>
            {s.heading}
          </option>
        ))}
      </select>
      <textarea
        value={feedback}
        onChange={(e) => setFeedback(e.target.value)}
        placeholder={t(
          "articleHub.sectionRewrite.placeholder",
          "Hva skal endres? F.eks. 'kortere setninger, fjern AI-fyllord'",
        )}
        rows={3}
        className="w-full text-xs border border-stone-300 px-2 py-1.5 focus:outline-none focus:border-stone-500"
        data-testid="textarea-section-rewrite-feedback"
      />
      <div className="flex items-center justify-end">
        <button
          type="button"
          disabled={!feedback.trim() || mutation.isPending || !selected}
          onClick={() => mutation.mutate()}
          className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-2 py-1 bg-[#D4AF37] text-stone-900 hover:bg-[#C4A030] disabled:opacity-50"
          data-testid="button-section-rewrite-submit"
        >
          {mutation.isPending ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />}
          {t("articleHub.sectionRewrite.run", "Skriv om")}
        </button>
      </div>
    </div>
  );
}

// Task #2413 — Trend-panel som viser de siste 5–10 kvalitets-målingene
// som en sparkline. Klikk på et punkt åpner full rapport i en modal.
export interface QualityHistoryReport {
  id: string;
  overallScore: number;
  hookStrength: number;
  genericityScore: number;
  clarityScore: number;
  funnelFitScore: number;
  verdict: string;
  report: unknown;
  createdAt: string;
}

function scoreColor(score: number): string {
  if (score >= 80) return "#15803d";
  if (score >= 60) return "#ca8a04";
  return "#dc2626";
}

function Sparkline({
  reports,
  onPointClick,
  width = 240,
  height = 56,
}: {
  reports: QualityHistoryReport[];
  onPointClick: (r: QualityHistoryReport) => void;
  width?: number;
  height?: number;
}) {
  if (reports.length === 0) return null;
  // Reports kommer i synkende rekkefølge — snu så X-aksen er kronologisk.
  const ordered = [...reports].reverse();
  const padX = 8;
  const padY = 8;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const n = ordered.length;
  const xFor = (i: number) => (n === 1 ? width / 2 : padX + (i * innerW) / (n - 1));
  const yFor = (score: number) => padY + innerH - (Math.max(0, Math.min(100, score)) / 100) * innerH;
  const path = ordered
    .map((r, i) => `${i === 0 ? "M" : "L"} ${xFor(i).toFixed(1)} ${yFor(r.overallScore).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={width} height={height} className="block" data-testid="sparkline-quality-trend">
      <line x1={padX} y1={padY} x2={padX} y2={padY + innerH} stroke="#e7e5e4" strokeWidth="1" />
      <line x1={padX} y1={padY + innerH} x2={padX + innerW} y2={padY + innerH} stroke="#e7e5e4" strokeWidth="1" />
      {n > 1 && <path d={path} fill="none" stroke="#78716c" strokeWidth="1.5" />}
      {ordered.map((r, i) => (
        <circle
          key={r.id}
          cx={xFor(i)}
          cy={yFor(r.overallScore)}
          r={4}
          fill={scoreColor(r.overallScore)}
          stroke="#fff"
          strokeWidth="1.5"
          className="cursor-pointer"
          onClick={() => onPointClick(r)}
          data-testid={`sparkline-point-${r.id}`}
        >
          <title>
            {`${r.overallScore}/100 · ${new Date(r.createdAt).toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`}
          </title>
        </circle>
      ))}
    </svg>
  );
}

function QualityHistoryModal({
  report,
  onClose,
}: {
  report: QualityHistoryReport;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const raw = report.report as
    | { weaknessReport?: unknown; improvementSuggestions?: unknown }
    | null
    | undefined;
  const weaknesses = Array.isArray(raw?.weaknessReport)
    ? (raw!.weaknessReport as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  const suggestions = Array.isArray(raw?.improvementSuggestions)
    ? (raw!.improvementSuggestions as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      data-testid="dialog-quality-history-report"
    >
      <div
        className="bg-white border border-stone-300 shadow-xl w-full max-w-xl max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Sparkles size={14} className="text-[#D4AF37]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">
              {t("articleHub.qualityTrend.modalHeading", "Kvalitets-rapport")}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-stone-500">
              {new Date(report.createdAt).toLocaleString("nb-NO", {
                day: "2-digit",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-stone-500 hover:text-stone-900"
            data-testid="button-close-quality-history-report"
          >
            <X size={14} />
          </button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-400">
                {t("articleHub.qualityTrend.totalLabel", "Totalt")}
              </div>
              <div
                className="text-3xl font-bold"
                style={{ color: scoreColor(report.overallScore) }}
                data-testid="text-history-overall"
              >
                {report.overallScore}
              </div>
            </div>
            <span className="text-[10px] uppercase tracking-wider px-2 py-1 border border-stone-200 bg-stone-50 text-stone-700">
              {report.verdict}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              { label: t("articleHub.qualityReport.scoreHook", "Hook"), value: report.hookStrength },
              { label: t("articleHub.qualityReport.scoreUnique", "Unik"), value: Math.max(0, 100 - report.genericityScore) },
              { label: t("articleHub.qualityReport.scoreClarity", "Klar"), value: report.clarityScore },
              { label: t("articleHub.qualityReport.scoreFunnel", "Funnel"), value: report.funnelFitScore },
            ].map((s) => (
              <div key={s.label} className="border border-stone-200 px-2 py-2">
                <div className="text-lg font-semibold" style={{ color: scoreColor(s.value) }}>
                  {s.value}
                </div>
                <div className="text-[10px] uppercase tracking-wider text-stone-500">{s.label}</div>
              </div>
            ))}
          </div>
          {weaknesses.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider text-stone-500">
                {t("articleHub.qualityReport.weaknesses", "Svakheter")}
              </div>
              <ul className="space-y-1">
                {weaknesses.map((w, idx) => (
                  <li
                    key={idx}
                    className="text-[11px] text-stone-700 border-l-2 border-stone-200 pl-2 leading-snug"
                    data-testid={`history-weakness-${idx}`}
                  >
                    {w}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {suggestions.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider text-stone-500">
                {t("articleHub.qualityReport.improvements", "Forbedringsforslag")}
              </div>
              <ul className="space-y-1">
                {suggestions.map((s, idx) => (
                  <li
                    key={idx}
                    className="text-[11px] text-stone-600 border-l-2 border-stone-200 pl-2 leading-snug"
                    data-testid={`history-suggestion-${idx}`}
                  >
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function QualityTrendPanel({ articleId }: { articleId: string }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<QualityHistoryReport | null>(null);
  const { data, isLoading } = useQuery<{ reports: QualityHistoryReport[] }>({
    queryKey: ["article-quality-history", articleId],
    queryFn: () => apiRequest(`/api/admin/article-hub/${articleId}/quality-history?limit=10`),
    enabled: !!articleId,
  });
  const reports = data?.reports ?? [];

  if (isLoading) {
    return (
      <div
        className="border border-stone-200 bg-white px-3 py-2 text-[11px] text-stone-400"
        data-testid="panel-quality-trend-loading"
      >
        {t("articleHub.qualityTrend.loading", "Laster kvalitets-trend…")}
      </div>
    );
  }
  if (reports.length < 2) {
    // Med 0–1 målinger gir trend ingen mening — vis tom hint i stedet.
    return (
      <div
        className="border border-stone-200 bg-white px-3 py-2 flex items-center gap-2 text-[11px] text-stone-400"
        data-testid="panel-quality-trend-empty"
      >
        <TrendingUp size={11} />
        <span>
          {t(
            "articleHub.qualityTrend.empty",
            "Kjør kvalitets-analyse minst to ganger for å se trenden.",
          )}
        </span>
      </div>
    );
  }
  const newest = reports[0];
  const oldest = reports[reports.length - 1];
  const delta = newest.overallScore - oldest.overallScore;
  const deltaColor = delta > 0 ? "text-emerald-700" : delta < 0 ? "text-red-700" : "text-stone-500";
  const deltaLabel = `${delta > 0 ? "+" : ""}${delta}`;
  return (
    <div className="border border-stone-200 bg-white px-3 py-2" data-testid="panel-quality-trend">
      <div className="flex items-center justify-between mb-1">
        <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-stone-500">
          <TrendingUp size={11} />
          {t("articleHub.qualityTrend.title", "Kvalitets-trend ({{count}} målinger)", {
            count: reports.length,
          })}
        </div>
        <span className={`text-[10px] uppercase tracking-wider ${deltaColor}`} data-testid="text-quality-trend-delta">
          {t("articleHub.qualityTrend.delta", "Endring: {{delta}}", { delta: deltaLabel })}
        </span>
      </div>
      <Sparkline reports={reports} onPointClick={(r) => setSelected(r)} />
      <div className="flex items-center justify-between mt-1 text-[10px] text-stone-400">
        <span>
          {new Date(oldest.createdAt).toLocaleDateString("nb-NO", { day: "2-digit", month: "short" })}
        </span>
        <span>
          {t("articleHub.qualityTrend.clickHint", "Klikk punkt for full rapport")}
        </span>
        <span>
          {new Date(newest.createdAt).toLocaleDateString("nb-NO", { day: "2-digit", month: "short" })}
        </span>
      </div>
      {selected && <QualityHistoryModal report={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

export function SectionRewriteButton({
  articleId,
  sectionHtml,
  onRewritten,
}: {
  articleId: string;
  sectionHtml: string;
  onRewritten?: (newHtml: string) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const mutation = useMutation({
    mutationFn: async () =>
      apiRequest<{ success: boolean; html: string }>(
        `/api/admin/article-hub/${articleId}/section-rewrite`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sectionHtml, feedback }),
        },
      ),
    onSuccess: (res) => {
      toast({
        title: t("articleHub.sectionRewrite.successTitle", "Seksjonen omskrevet"),
        description: t("articleHub.sectionRewrite.successDesc", "Limt inn forslaget i editoren."),
      });
      onRewritten?.(res.html);
      setOpen(false);
      setFeedback("");
    },
    onError: (e: Error) =>
      toast({
        title: t("articleHub.sectionRewrite.failed", "Omskriving feilet"),
        description: e.message,
        variant: "destructive",
      }),
  });
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-2 py-1 border border-stone-300 hover:border-stone-500"
        data-testid="button-section-rewrite-toggle"
      >
        <Wand2 size={11} />
        {t("articleHub.sectionRewrite.button", "Skriv om med AI")}
      </button>
      {open && (
        <div className="mt-2 border border-stone-200 bg-white p-3 space-y-2" data-testid="panel-section-rewrite">
          <textarea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder={t("articleHub.sectionRewrite.placeholder", "Hva skal endres? F.eks. 'kortere setninger, fjern AI-fyllord'")}
            rows={3}
            className="w-full text-xs border border-stone-300 px-2 py-1.5 focus:outline-none focus:border-stone-500"
            data-testid="textarea-section-rewrite-feedback"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[10px] uppercase tracking-wider px-2 py-1 border border-stone-200 text-stone-500"
              data-testid="button-section-rewrite-cancel"
            >
              {t("common.cancel", "Avbryt")}
            </button>
            <button
              type="button"
              disabled={!feedback.trim() || mutation.isPending}
              onClick={() => mutation.mutate()}
              className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-2 py-1 bg-[#D4AF37] text-stone-900 hover:bg-[#C4A030] disabled:opacity-50"
              data-testid="button-section-rewrite-submit"
            >
              {mutation.isPending ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />}
              {t("articleHub.sectionRewrite.run", "Skriv om")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
