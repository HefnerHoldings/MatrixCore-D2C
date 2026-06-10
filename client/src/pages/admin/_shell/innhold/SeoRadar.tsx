import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, KpiCard, AiInsightRow, Card, LineChart, Donut, StatusPill, ACCENTS, innholdNav, useNerveNavSelect } from "../shared/_shell";
import { useAdminNavSelect } from "../../navBridge";
import { useTrackedKeywords, useAiVisibility, useGscTopPages, formatRelative } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/admin-utils";
import { KeywordTracker } from "@/components/admin/KeywordTracker";

const accent = ACCENTS.violet;

type SeoTab = "oversikt" | "clusters" | "keywords" | "ai";

interface TopicClusterListItem {
  id: string;
  name: string;
  primaryKeyword: string;
  description: string | null;
  pillarArticleId: string | null;
  pillarTitle: string | null;
  pillarSlug: string | null;
  spokeCount: number;
  totalViews: number;
  statusMix: Record<string, number>;
  updatedAt: string;
}

interface TopicClusterDetail extends TopicClusterListItem {
  pillar: { id: string; title: string; slug: string; status: string; views: number } | null;
  spokes: Array<{ id: string; title: string; slug: string; status: string; views: number; clusterRole: string | null }>;
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function trendTone(delta: number | null | undefined): "up" | "down" | "neutral" {
  if (delta === null || delta === undefined) return "neutral";
  if (delta > 0) return "up";
  if (delta < 0) return "down";
  return "neutral";
}

function TabButton({ id, active, onClick, label, count, testId }: { id: SeoTab; active: boolean; onClick: (id: SeoTab) => void; label: string; count?: number | string; testId?: string }) {
  return (
    <button
      onClick={() => onClick(id)}
      data-testid={testId ?? `tab-${id}`}
      className={`px-3 py-2 text-sm border-b-2 -mb-px transition ${active ? `${accent.text} border-current font-medium` : "text-slate-500 border-transparent hover:text-slate-700"}`}
    >
      {label}
      {count !== undefined && count !== null && (
        <span className="ml-1.5 text-[10px] tabular-nums text-slate-400">({count})</span>
      )}
    </button>
  );
}

function ClusterTreeView({ cluster }: { cluster: TopicClusterDetail }) {
  return (
    <div className="bg-white p-6 border border-slate-100 rounded">
      <div className="flex flex-col items-center">
        <div className="px-4 py-3 rounded-md border-2 border-violet-600 bg-white text-center max-w-md" data-testid={`tree-pillar-${cluster.id}`}>
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Pillar</div>
          <div className="text-sm font-semibold text-slate-900 mt-1">
            {cluster.pillar?.title || <span className="text-slate-400 italic">Ingen pillar tilordnet</span>}
          </div>
          {cluster.pillar && (
            <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-center gap-2">
              <span>{cluster.pillar.status}</span>
              <span>·</span>
              <span className="tabular-nums">{cluster.pillar.views.toLocaleString("nb-NO")} visn.</span>
            </div>
          )}
        </div>

        {cluster.spokes.length > 0 && (
          <>
            <div className="w-px h-6 bg-slate-200" />
            <div className="border-t border-slate-200 w-full max-w-3xl" />
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-6 w-full">
              {cluster.spokes.map((spoke) => (
                <div key={spoke.id} className="relative" data-testid={`tree-spoke-${spoke.id}`}>
                  <div className="absolute -top-6 left-1/2 w-px h-6 bg-slate-200" />
                  <div className="px-3 py-2 border border-slate-200 bg-slate-50 rounded text-center">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">Spoke</div>
                    <div className="text-[12px] font-medium text-slate-800 mt-0.5 truncate" title={spoke.title}>{spoke.title}</div>
                    <div className="text-[10px] text-slate-500 mt-1 flex items-center justify-center gap-1.5">
                      <span>{spoke.status}</span>
                      <span>·</span>
                      <span className="tabular-nums">{spoke.views.toLocaleString("nb-NO")}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {cluster.spokes.length === 0 && (
          <div className="mt-6 text-[12px] text-slate-400 italic">Ingen spoke-artikler tilordnet enda.</div>
        )}
      </div>
    </div>
  );
}

function TopicClustersPanel() {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const listQ = useQuery<TopicClusterListItem[]>({
    queryKey: ["/api/admin/topic-clusters"],
    queryFn: () => apiRequest<TopicClusterListItem[]>("/api/admin/topic-clusters"),
  });

  const detailQ = useQuery<TopicClusterDetail>({
    queryKey: ["/api/admin/topic-clusters", selectedId],
    enabled: !!selectedId,
    queryFn: () => apiRequest<TopicClusterDetail>(`/api/admin/topic-clusters/${selectedId}`),
  });

  const clusters = listQ.data ?? [];

  return (
    <div className="grid grid-cols-12 gap-4" data-testid="panel-clusters">
      <Card title="Topic Clusters" subtitle="Pillar + spoke-struktur for tematisk SEO-autoritet" className="col-span-4">
        {listQ.isLoading && <StateNote testId="state-clusters-loading">Henter clustere…</StateNote>}
        {listQ.isError && <StateNote testId="state-clusters-error">Kunne ikke hente clustere.</StateNote>}
        {listQ.isSuccess && clusters.length === 0 && (
          <StateNote testId="state-clusters-empty">Ingen topic clustere ennå. Opprett dem i Innhold → Studio for å gruppere artikler etter temahub.</StateNote>
        )}
        {clusters.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {clusters.map((c) => {
              const mix = c.statusMix || {};
              const totalMix = Object.values(mix).reduce((a, b) => a + (b || 0), 0);
              const published = (mix["published"] || 0) + (mix["live"] || 0);
              const coveragePct = totalMix > 0 ? Math.round((published / totalMix) * 100) : 0;
              const coverageTone = coveragePct >= 75 ? "bg-emerald-50 text-emerald-700" : coveragePct >= 40 ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600";
              return (
                <li key={c.id}>
                  <button
                    onClick={() => setSelectedId(c.id)}
                    className={`w-full text-left px-2 py-2.5 hover:bg-slate-50 ${selectedId === c.id ? "bg-violet-50" : ""}`}
                    data-testid={`cluster-list-${c.id}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-medium text-slate-800 truncate">{c.name}</div>
                      {totalMix > 0 && (
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded tabular-nums ${coverageTone}`}
                          title={`${published} av ${totalMix} publisert`}
                          data-testid={`cluster-coverage-${c.id}`}
                        >
                          {coveragePct}%
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                      <span>{c.primaryKeyword}</span>
                      <span>·</span>
                      <span className="tabular-nums">{c.spokeCount} spokes</span>
                      <span>·</span>
                      <span className="tabular-nums">{c.totalViews.toLocaleString("nb-NO")} visn.</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title={selectedId && detailQ.data ? detailQ.data.name : "Velg et cluster"} subtitle={selectedId && detailQ.data ? `Søkeord: ${detailQ.data.primaryKeyword}` : "Tre-visualisering av valgt cluster"} className="col-span-8">
        {!selectedId && (
          <StateNote testId="state-cluster-noselect">Velg et cluster i listen for å se pillar/spoke-strukturen.</StateNote>
        )}
        {selectedId && detailQ.isLoading && <StateNote testId="state-cluster-loading">Henter cluster…</StateNote>}
        {selectedId && detailQ.isError && <StateNote testId="state-cluster-error">Kunne ikke hente cluster.</StateNote>}
        {selectedId && detailQ.isSuccess && detailQ.data && (
          <ClusterTreeView cluster={detailQ.data} />
        )}
      </Card>
    </div>
  );
}

function AiVisibilityPanel({ ai, isLoading, isError, scoreHistory, scoreLabels, topComp }: {
  ai: ReturnType<typeof useAiVisibility>["data"];
  isLoading: boolean;
  isError: boolean;
  scoreHistory: number[];
  scoreLabels: string[];
  topComp: NonNullable<ReturnType<typeof useAiVisibility>["data"]>["topCompetitors"];
}) {
  const qc = useQueryClient();
  const runMut = useMutation({
    mutationFn: () => apiRequest<{ success?: boolean; error?: string }>("/api/admin/ai-visibility/run", { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-visibility"] });
    },
  });

  return (
    <div className="space-y-4" data-testid="panel-ai-visibility">
      <div className="flex items-center justify-between bg-white border border-slate-100 px-4 py-3 rounded">
        <div>
          <div className="text-sm font-medium text-slate-800">Manuell stikkprøve</div>
          <div className="text-[12px] text-slate-500 mt-0.5">
            Kjør en frisk AI-synlighets-sjekk på tvers av modeller (kan bruke 1–3 minutter).
          </div>
        </div>
        <button
          onClick={() => runMut.mutate()}
          disabled={runMut.isPending}
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
          data-testid="btn-run-ai-visibility"
        >
          {runMut.isPending ? "Kjører stikkprøve…" : "◇ Kjør stikkprøve nå"}
        </button>
      </div>

      {runMut.isSuccess && (
        <div className="bg-emerald-50 border border-emerald-100 text-emerald-800 px-3 py-2 text-sm rounded" data-testid="ai-run-success">
          Stikkprøve fullført. Tallene er oppdatert.
        </div>
      )}
      {runMut.isError && (
        <div className="bg-rose-50 border border-rose-100 text-rose-800 px-3 py-2 text-sm rounded" data-testid="ai-run-error">
          Stikkprøve feilet: {(runMut.error as Error)?.message || "ukjent feil"}
        </div>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card title="AI-synlighets-score" subtitle="Ukentlig snapshot — siste 90 dager" className="col-span-8">
          {isLoading && <StateNote testId="state-ai-loading">Henter AI-synlighets-historikk…</StateNote>}
          {isError && <StateNote testId="state-ai-error">Kunne ikke hente AI-synlighet.</StateNote>}
          {!isLoading && !isError && scoreHistory.length === 0 && (
            <StateNote testId="state-ai-empty">Ingen AI-synlighets-snapshots registrert ennå. Bruk «Kjør stikkprøve» for å samle første datapunkt.</StateNote>
          )}
          {scoreHistory.length > 0 && (
            <LineChart series={scoreHistory} color={accent.hex} labels={scoreLabels} />
          )}
        </Card>

        <Card title="AI-synlighets-detaljer" subtitle="Per modell + SERP-snitt" className="col-span-4">
          {isLoading && <StateNote testId="state-aidetail-loading">Henter…</StateNote>}
          {isError && <StateNote testId="state-aidetail-error">Kunne ikke hente AI-data.</StateNote>}
          {ai && (
            <ul className="text-[12px] space-y-2">
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">Score</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.currentScore ?? "—"}/100</span>
              </li>
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">Søkeord sjekket</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.keywordsChecked}</span>
              </li>
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">Søkeord sitert</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.keywordsCited}</span>
              </li>
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">Siterings-rate</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.citationRate} %</span>
              </li>
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">Snitt-share-of-voice</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.avgShareOfVoice} %</span>
              </li>
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">Snitt SERP-posisjon</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.serpAvgPosition ?? "—"}</span>
              </li>
              <li className="flex justify-between">
                <span className="text-slate-600">Synlighets-gap</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.visibilityGap ?? "—"}</span>
              </li>
            </ul>
          )}
        </Card>

        <Card title="Konkurrent-overvåking" subtitle="Topp-konkurrenter sitert i AI-svar" className="col-span-12">
          {isLoading && <StateNote testId="state-comp-loading">Henter konkurrent-data…</StateNote>}
          {isError && <StateNote testId="state-comp-error">Kunne ikke hente konkurrent-data.</StateNote>}
          {!isLoading && !isError && topComp.length === 0 && (
            <StateNote testId="state-comp-empty">Ingen konkurrenter registrert i siste sjekk.</StateNote>
          )}
          {topComp.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Konkurrent</th>
                  <th className="text-right">AI-omtaler</th>
                  <th className="text-right">Snitt AI-pos</th>
                  <th className="text-right">Snitt SERP-pos</th>
                  <th className="text-right">Søkeord sporet</th>
                  <th className="text-center">Trend</th>
                </tr>
              </thead>
              <tbody>
                {topComp.map((c, i) => {
                  const tone: "ok" | "warn" | "crit" | "neutral" = c.trend === null ? "neutral" : c.trend > 0 ? "warn" : c.trend < 0 ? "ok" : "neutral";
                  const trendLabel = c.trend === null ? "—" : c.trend > 0 ? `↗ +${c.trend}` : c.trend < 0 ? `↘ ${c.trend}` : "→ stabil";
                  return (
                    <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-competitor-${i}`}>
                      <td className="py-2.5 font-medium text-slate-800">{c.name}</td>
                      <td className="text-right tabular-nums text-slate-800 font-semibold">{c.aiMentions}</td>
                      <td className="text-right tabular-nums text-slate-600 text-[12px]">{c.avgAiPosition ?? "—"}</td>
                      <td className="text-right tabular-nums text-slate-600 text-[12px]">{c.avgSerpPosition ?? "—"}</td>
                      <td className="text-right tabular-nums text-slate-600 text-[12px]">{c.keywordsTracked}</td>
                      <td className="text-center"><StatusPill tone={tone}>{trendLabel}</StatusPill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Søkeord-resultater" subtitle="Per modell · siste sjekk" className="col-span-12">
          {!isLoading && !isError && (ai?.keywordResults?.length ?? 0) === 0 && (
            <StateNote testId="state-kr-empty">Ingen søkeord-resultater fra siste AI-sjekk.</StateNote>
          )}
          {ai && ai.keywordResults.length > 0 && (
            <ul className="space-y-2.5">
              {ai.keywordResults.slice(0, 12).map((g, i) => (
                <li key={i} className="flex items-center gap-3 py-2 border-b border-slate-50 last:border-0" data-testid={`row-kr-${i}`}>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800">{g.keyword}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      Share-of-voice {g.shareOfVoice} %{g.sovDelta !== null ? ` · Δ ${g.sovDelta > 0 ? "+" : ""}${g.sovDelta}` : ""}
                      {g.serpPosition !== null ? ` · SERP pos ${g.serpPosition}` : ""}
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-500 tabular-nums">{g.citedModels} modeller siterer</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function SeoRadar() {
  const onNavSelect = useNerveNavSelect();
  const navAdmin = useAdminNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const kwQ = useTrackedKeywords();
  const aiQ = useAiVisibility();
  const gscPagesQ = useGscTopPages(7);
  const qc = useQueryClient();
  const clustersListQ = useQuery<TopicClusterListItem[]>({
    queryKey: ["/api/admin/topic-clusters"],
    queryFn: () => apiRequest<TopicClusterListItem[]>("/api/admin/topic-clusters"),
  });
  const [activeTab, setActiveTab] = useState<SeoTab>("oversikt");

  // Task #3102 — global "Oppdater nå": treffer scheduler-jobben for
  // AI-synlighet og invaliderer alle SEO-radar-kort så vi ikke viser
  // stale tall etter manuell refresh.
  const refreshMut = useMutation({
    mutationFn: () => apiRequest<{ success?: boolean }>("/api/admin/ai-visibility/run", { method: "POST" }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-visibility"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/keywords/tracked"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/topic-clusters"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/seo/gsc/top-pages"] });
    },
  });

  const allKw = useMemo(() => kwQ.data ?? [], [kwQ.data]);

  const kwStats = useMemo(() => {
    if (allKw.length === 0) return { total: 0, top3: 0, top10: 0, beyond: 0, avgPos: null as number | null, alerts: 0 };
    let top3 = 0, top10 = 0, beyond = 0, posSum = 0, posCount = 0, alerts = 0;
    for (const k of allKw) {
      if (k.position !== null && k.position !== undefined) {
        posSum += k.position;
        posCount += 1;
        if (k.position <= 3) top3 += 1;
        else if (k.position <= 10) top10 += 1;
        else beyond += 1;
      } else {
        beyond += 1;
      }
      if (k.position !== null && k.previousPosition !== null && k.position !== undefined && k.previousPosition !== undefined) {
        const delta = (k.previousPosition as number) - (k.position as number);
        if (Math.abs(delta) >= 3) alerts += 1;
      }
    }
    return {
      total: allKw.length,
      top3,
      top10,
      beyond,
      avgPos: posCount > 0 ? Math.round((posSum / posCount) * 10) / 10 : null,
      alerts,
    };
  }, [allKw]);

  const sortedKw = useMemo(() => {
    return [...allKw].sort((a, b) => ((b.impressions ?? 0) as number) - ((a.impressions ?? 0) as number)).slice(0, 12);
  }, [allKw]);

  const ai = aiQ.data;
  const scoreHistory = useMemo(() => {
    if (!ai?.history) return [];
    return ai.history.filter((h) => h.score !== null).map((h) => h.score as number);
  }, [ai]);
  const scoreLabels = useMemo(() => {
    if (!ai?.history) return [];
    return ai.history.map((h) => (h.weekNumber !== null ? `U${h.weekNumber}` : ""));
  }, [ai]);

  const topComp = ai?.topCompetitors ?? [];

  const aiInsights = (kwQ.isSuccess && aiQ.isSuccess) ? (() => {
    const items: { tone: "kritisk" | "mulighet" | "advarsel"; label: string; text: string; sub?: string; onClick?: () => void; testId?: string }[] = [];
    if (ai?.currentScore !== null && ai?.currentScore !== undefined) {
      items.push({
        tone: ai.scoreTrend >= 0 ? "mulighet" : "advarsel",
        label: "AI-SYNLIGHET",
        text: `Score ${ai.currentScore}/100 — ${ai.scoreTrend >= 0 ? "+" : ""}${ai.scoreTrend} vs forrige uke`,
        sub: `${ai.keywordsCited} av ${ai.keywordsChecked} søkeord sitert · siterings-rate ${ai.citationRate} %.`,
        onClick: () => setActiveTab("ai"),
        testId: "ai-seo-0",
      });
    }
    if (kwStats.alerts > 0) {
      items.push({
        tone: "advarsel",
        label: "POSISJONS-VARSEL",
        text: `${kwStats.alerts} søkeord har beveget seg ±3 plasser eller mer`,
        sub: "Sjekk Keyword Tracker for detaljer.",
        onClick: () => setActiveTab("keywords"),
        testId: "ai-seo-alerts",
      });
    }
    if (kwStats.top3 > 0) {
      items.push({
        tone: "mulighet",
        label: "POS 1–3",
        text: `${kwStats.top3} søkeord ligger på topp 1–3`,
        sub: `Snitt-posisjon på sporede søkeord: ${kwStats.avgPos ?? "—"}.`,
        onClick: goto("art"),
        testId: "ai-seo-1",
      });
    }
    if (topComp.length > 0) {
      const top = topComp[0];
      items.push({
        tone: "advarsel",
        label: "KONKURRENT",
        text: `${top.name} har ${top.aiMentions} AI-omtaler siste 30 d`,
        sub: top.trend !== null ? `Endring vs forrige periode: ${top.trend > 0 ? "+" : ""}${top.trend} omtaler.` : undefined,
        onClick: goto("art"),
        testId: "ai-seo-2",
      });
    }
    return items;
  })() : [];

  const clusterCount = clustersListQ.data?.length ?? 0;

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "SEO-radar"]}
      pageTitle="SEO-radar"
      pageSubtitle="Sporede søkeord, topic clusters og AI-synlighet — koblet til Search Console og AI-visibility-motoren."
      nav={innholdNav("radar")}
      accent={accent}
      headerActions={
        <>
          <button
            onClick={() => navAdmin("trafikk-konvertering", "marked")}
            className="text-sm border border-violet-200 text-violet-700 rounded-md px-3 py-1.5 hover:bg-violet-50"
            data-testid="link-til-trafikk-konvertering"
          >
            ◉ Hvilke keywords konverterer? →
          </button>
          <button
            onClick={() => refreshMut.mutate()}
            disabled={refreshMut.isPending}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-refresh-seo"
            title="Trigger AI-synlighets-jobben på nytt og hent ferske tall"
          >
            {refreshMut.isPending ? "↻ Oppdaterer…" : "↻ Oppdater nå"}
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-seo">↧ Eksporter rapport</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-keyword-research">⌕ Søkeords-analyse</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-seo-heading">SEO-radar</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-seo-sub">
          {kwQ.isSuccess && aiQ.isSuccess
            ? `${kwStats.total} sporede søkeord · ${kwStats.top3} på topp 1–3 · ${kwStats.alerts} bevegelses-varsler · AI-synlighet ${ai?.currentScore ?? "—"}/100${ai?.lastCheckedAt ? ` · sist sjekket ${formatRelative(ai.lastCheckedAt)}` : ""}.`
            : "Henter SEO-data…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SPORTE SØKEORD" value={kwQ.isSuccess ? String(kwStats.total) : "—"} sub="aktive i overvåking" icon="◎" />
        <KpiCard accent={accent} label="GJ.SNITT POSISJON" value={kwQ.isSuccess && kwStats.avgPos !== null ? String(kwStats.avgPos) : "—"} sub="alle sporede søkeord" icon="↗" />
        <KpiCard accent={accent} label="POS 1–3" value={kwQ.isSuccess ? String(kwStats.top3) : "—"} sub="kjerne-søkeord" icon="★" />
        <KpiCard accent={accent} label="AI-SYNLIGHET" value={aiQ.isSuccess && ai?.currentScore !== null && ai?.currentScore !== undefined ? `${ai.currentScore}/100` : "—"} sub={aiQ.isSuccess && ai ? `Siterings-rate ${ai.citationRate} %` : undefined} icon="◇" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="border-b border-slate-200 flex items-center gap-1" role="tablist">
        <TabButton id="oversikt" active={activeTab === "oversikt"} onClick={setActiveTab} label="Oversikt" />
        <TabButton id="clusters" active={activeTab === "clusters"} onClick={setActiveTab} label="Topic Clusters" count={clusterCount} />
        <TabButton id="keywords" active={activeTab === "keywords"} onClick={setActiveTab} label="Keyword Tracker" count={kwStats.total} />
        <TabButton id="ai" active={activeTab === "ai"} onClick={setActiveTab} label="AI-synlighet" />
      </div>

      {activeTab === "oversikt" && (
        <div className="grid grid-cols-12 gap-4">
          <Card title="AI-synlighets-score" subtitle="Ukentlig snapshot — siste 90 dager" className="col-span-8"
            action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Score</span></div>}
          >
            {aiQ.isLoading && <StateNote testId="state-ai-loading">Henter AI-synlighets-historikk…</StateNote>}
            {aiQ.isError && <StateNote testId="state-ai-error">Kunne ikke hente AI-synlighet: {String((aiQ.error as Error).message)}</StateNote>}
            {aiQ.isSuccess && scoreHistory.length === 0 && (
              <StateNote testId="state-ai-empty">Ingen AI-synlighets-snapshots registrert ennå.</StateNote>
            )}
            {aiQ.isSuccess && scoreHistory.length > 0 && (
              <LineChart series={scoreHistory} color={accent.hex} labels={scoreLabels} />
            )}
          </Card>

          <Card title="Posisjons-fordeling" subtitle="Sporede søkeord" className="col-span-4">
            {kwQ.isSuccess && kwStats.total > 0 ? (
              <>
                <div className="flex justify-center">
                  <Donut value={Math.round((kwStats.top3 / kwStats.total) * 100)} label={String(kwStats.top3)} sub="POS 1–3" color={accent.hex} />
                </div>
                <ul className="text-[12px] mt-3 space-y-1.5">
                  <li className="flex items-center justify-between">
                    <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Pos 1–3</span>
                    <span className="text-slate-500 tabular-nums">{kwStats.top3}</span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-violet-400" />Pos 4–10</span>
                    <span className="text-slate-500 tabular-nums">{kwStats.top10}</span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-slate-300" />Pos 11+ / ikke rangert</span>
                    <span className="text-slate-500 tabular-nums">{kwStats.beyond}</span>
                  </li>
                </ul>
              </>
            ) : (
              <StateNote testId="state-fordeling-empty">{kwQ.isSuccess ? "Ingen sporede søkeord ennå." : "Henter fordeling…"}</StateNote>
            )}
          </Card>

          <Card title="Topp-søkeord" subtitle="Sortert etter visninger" className="col-span-7"
            action={kwQ.isSuccess ? <button className={`text-[11px] ${accent.text}`} onClick={() => setActiveTab("keywords")} data-testid="btn-all-keywords">Se alle {kwStats.total} →</button> : null}
          >
            {kwQ.isLoading && <StateNote testId="state-kw-loading">Henter søkeord…</StateNote>}
            {kwQ.isError && <StateNote testId="state-kw-error">Kunne ikke hente søkeord: {String((kwQ.error as Error).message)}</StateNote>}
            {kwQ.isSuccess && sortedKw.length === 0 && (
              <StateNote testId="state-kw-empty">Ingen sporede søkeord i databasen ennå.</StateNote>
            )}
            {kwQ.isSuccess && sortedKw.length > 0 && (
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2">Søkeord</th>
                    <th className="text-right">Posisjon</th>
                    <th className="text-right">Visninger</th>
                    <th className="text-right">Klikk</th>
                    <th className="text-left pl-3">Artikkel</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedKw.map((r) => {
                    const delta = r.position !== null && r.previousPosition !== null && r.position !== undefined && r.previousPosition !== undefined
                      ? (r.previousPosition as number) - (r.position as number)
                      : null;
                    const tone = trendTone(delta);
                    const isAlert = delta !== null && Math.abs(delta) >= 3;
                    return (
                      <tr key={r.id} className={`border-b border-slate-50 last:border-0 ${isAlert ? "bg-amber-50" : ""}`} data-testid={`row-keyword-${r.id}`}>
                        <td className="py-2.5 font-medium text-slate-800">{r.keyword}</td>
                        <td className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <span className="tabular-nums font-semibold text-slate-800">{r.position ?? "—"}</span>
                            {delta !== null && delta !== 0 && (
                              <span className={`text-[10px] ${tone === "up" ? "text-emerald-600" : "text-rose-600"} ${isAlert ? "font-semibold" : ""}`}>
                                {tone === "up" ? "↗" : "↘"} {tone === "up" ? "+" : ""}{delta}
                                {isAlert && " ⚑"}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="text-right tabular-nums text-slate-600 text-[12px]">{((r.impressions ?? 0) as number).toLocaleString("nb-NO")}</td>
                        <td className="text-right tabular-nums text-slate-600 text-[12px]">{((r.clicks ?? 0) as number).toLocaleString("nb-NO")}</td>
                        <td className="text-[11px] text-slate-500 pl-3 truncate max-w-[180px]">{r.articleTitle ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Topic Clusters" subtitle="Tematiske hub-er" className="col-span-5"
            action={<button className={`text-[11px] ${accent.text}`} onClick={() => setActiveTab("clusters")} data-testid="btn-all-clusters">Åpne tre-visning →</button>}
          >
            {clustersListQ.isLoading && <StateNote testId="state-clusters-mini-loading">Henter…</StateNote>}
            {clustersListQ.isError && <StateNote testId="state-clusters-mini-error">Kunne ikke hente clustere.</StateNote>}
            {clustersListQ.isSuccess && (clustersListQ.data?.length ?? 0) === 0 && (
              <StateNote testId="state-clusters-mini-empty">Ingen topic clustere ennå.</StateNote>
            )}
            {(clustersListQ.data?.length ?? 0) > 0 && (
              <ul className="text-[12px] space-y-2">
                {clustersListQ.data!.slice(0, 6).map((c) => (
                  <li key={c.id} className="flex items-center justify-between border-b border-slate-50 pb-1.5 last:border-0">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 truncate">{c.name}</div>
                      <div className="text-[10px] text-slate-500 truncate">{c.primaryKeyword}</div>
                    </div>
                    <div className="text-[11px] tabular-nums text-slate-500 ml-2 flex-shrink-0">{c.spokeCount} spokes</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Topp-sider · Google Search Console" subtitle="Siste 7 dager · klikk · visninger · CTR · snittposisjon" className="col-span-12">
            {gscPagesQ.isLoading && <StateNote testId="state-gsc-loading">Henter…</StateNote>}
            {gscPagesQ.isError && <StateNote testId="state-gsc-error">Kunne ikke hente Search Console-data.</StateNote>}
            {gscPagesQ.isSuccess && (gscPagesQ.data?.rows.length ?? 0) === 0 && (
              <StateNote testId="state-gsc-empty">Ingen GSC-data tilgjengelig ennå. Daglig synk fyller tabellen.</StateNote>
            )}
            {gscPagesQ.isSuccess && (gscPagesQ.data?.rows.length ?? 0) > 0 && (
              <table className="w-full text-sm" data-testid="table-gsc-top-pages">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2">Side</th>
                    <th className="text-right">Klikk</th>
                    <th className="text-right">Visninger</th>
                    <th className="text-right">CTR %</th>
                    <th className="text-right">Posisjon</th>
                  </tr>
                </thead>
                <tbody>
                  {gscPagesQ.data!.rows.map((r, i) => (
                    <tr key={r.pageUrl} className="border-b border-slate-50 last:border-0" data-testid={`row-gsc-page-${i}`}>
                      <td className="py-2.5 truncate max-w-[420px] text-slate-800" title={r.pageUrl}>{r.pageUrl}</td>
                      <td className="text-right tabular-nums font-semibold text-slate-800">{r.clicks}</td>
                      <td className="text-right tabular-nums text-slate-600">{r.impressions}</td>
                      <td className="text-right tabular-nums text-slate-600">{r.ctr}</td>
                      <td className="text-right tabular-nums text-slate-600">{r.position}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}

      {activeTab === "clusters" && <TopicClustersPanel />}

      {activeTab === "keywords" && (
        <div className="bg-white border border-slate-100 rounded p-4">
          <KeywordTracker />
        </div>
      )}

      {activeTab === "ai" && (
        <AiVisibilityPanel
          ai={ai}
          isLoading={aiQ.isLoading}
          isError={aiQ.isError}
          scoreHistory={scoreHistory}
          scoreLabels={scoreLabels}
          topComp={topComp}
        />
      )}
    </NerveShell>
  );
}
