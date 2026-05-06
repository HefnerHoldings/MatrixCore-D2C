import { useQuery } from "@tanstack/react-query";
import { queryClient } from "../lib/queryClient";
import {
  Brain, RefreshCw, TrendingUp, TrendingDown, Minus,
  CheckCircle, AlertTriangle, XCircle, Lightbulb,
  Globe, BarChart3, Target
} from "lucide-react";
import type { PartnerInfo } from "../PartnerPortal";

interface VariantScore {
  id: string; label: string; score: number; ctr: number; convRate: number; roas: number;
}
interface AdSetScore {
  id: string; name: string; score: number; format: string;
}
interface CampaignAnalysis {
  campaignId: string; campaignName: string; score: number;
  ctr: number; convRate: number; roas: number;
  totalImpressions: number; totalClicks: number; totalConversions: number;
  totalSpend: number; totalRevenue: number;
  recommendations: string[];
  variantScores: VariantScore[];
  adSetScores: AdSetScore[];
  landingPageAnalysis: LandingPageAnalysis[];
  pricingModel: string;
}

interface LandingPageAnalysis {
  pageId: string;
  clicks: number;
  conversions: number;
  convRate: number;
  recommendation: string;
}

function ScoreBadge({ score, size = "md" }: { score: number; size?: "sm" | "md" | "lg" }) {
  const color = score >= 70 ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/30" :
    score >= 40 ? "text-amber-400 bg-amber-500/10 border-amber-500/30" :
    "text-red-400 bg-red-500/10 border-red-500/30";
  const sizeClass = size === "lg" ? "w-14 h-14 text-lg" : size === "md" ? "w-10 h-10 text-sm" : "w-7 h-7 text-[10px]";
  return (
    <div className={`${sizeClass} rounded-full border flex items-center justify-center font-bold ${color}`}>
      {score}
    </div>
  );
}

function ScoreIcon({ score }: { score: number }) {
  if (score >= 70) return <TrendingUp size={14} className="text-emerald-400" />;
  if (score >= 40) return <Minus size={14} className="text-amber-400" />;
  return <TrendingDown size={14} className="text-red-400" />;
}

function RecommendationBadge({ text }: { text: string }) {
  const isGood = text.includes("bra") || text.includes("Utmerket") || text.includes("God");
  const isBad = text.includes("lav") || text.includes("under");

  const Icon = isGood ? CheckCircle : isBad ? XCircle : AlertTriangle;
  const color = isGood ? "text-emerald-400 bg-emerald-500/5 border-emerald-500/20" :
    isBad ? "text-red-400 bg-red-500/5 border-red-500/20" :
    "text-amber-400 bg-amber-500/5 border-amber-500/20";

  return (
    <div className={`flex items-start gap-2 p-3 rounded-lg border ${color}`}>
      <Icon size={14} className="shrink-0 mt-0.5" />
      <span className="text-xs">{text}</span>
    </div>
  );
}

import { formatKr } from "../lib/format";

function fmt(n: number): string { return (n || 0).toLocaleString("nb-NO"); }

export function AiAnalyse({ partner }: { partner: PartnerInfo }) {
  const { data, isLoading, isFetching } = useQuery<{ campaigns: CampaignAnalysis[] }>({
    queryKey: ["partner-ai-analysis"],
    queryFn: async () => {
      const res = await fetch("/api/partner/portal/ai-analysis", { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["partner-ai-analysis"] });
  };

  const campaigns = data?.campaigns || [];

  const formatGroups = new Map<string, { format: string; campaigns: number; avgScore: number; totalRevenue: number }>();
  for (const c of campaigns) {
    for (const s of c.adSetScores) {
      const f = s.format || "unknown";
      if (!formatGroups.has(f)) {
        formatGroups.set(f, { format: f, campaigns: 0, avgScore: 0, totalRevenue: 0 });
      }
      const g = formatGroups.get(f)!;
      g.campaigns++;
      g.avgScore += s.score;
    }
  }
  for (const g of formatGroups.values()) {
    g.avgScore = g.campaigns > 0 ? Math.round(g.avgScore / g.campaigns) : 0;
  }
  const formatComparison = Array.from(formatGroups.values()).sort((a, b) => b.avgScore - a.avgScore);

  const actionPoints: Array<{ priority: "high" | "medium" | "low"; text: string; campaign: string }> = [];
  for (const c of campaigns) {
    if (c.score < 40) {
      actionPoints.push({ priority: "high", text: `Kampanjen "${c.campaignName}" har lav score (${c.score}) - krever umiddelbar oppmerksomhet`, campaign: c.campaignName });
    }
    if (c.ctr < 0.5 && c.totalImpressions > 100) {
      actionPoints.push({ priority: "high", text: `Svak CTR (${c.ctr}%) i "${c.campaignName}" - test nye kreativt innhold`, campaign: c.campaignName });
    }
    if (c.roas < 1 && c.totalSpend > 0) {
      actionPoints.push({ priority: "high", text: `Negativ ROAS (${c.roas}x) i "${c.campaignName}" - juster budsjett eller stopp`, campaign: c.campaignName });
    }
    if (c.variantScores.length < 2) {
      actionPoints.push({ priority: "medium", text: `"${c.campaignName}" har kun ${c.variantScores.length} variant(er) - opprett flere for A/B-testing`, campaign: c.campaignName });
    }
    if (c.score >= 70 && c.roas > 2) {
      actionPoints.push({ priority: "low", text: `"${c.campaignName}" presterer bra (score ${c.score}, ROAS ${c.roas}x) - vurder a skalere`, campaign: c.campaignName });
    }
  }
  actionPoints.sort((a, b) => {
    const p = { high: 0, medium: 1, low: 2 };
    return p[a.priority] - p[b.priority];
  });

  return (
    <div className="max-w-6xl space-y-6" data-testid="section-ai-analyse">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--portal-text)] flex items-center gap-2">
            <Brain size={20} className="text-[var(--portal-accent)]" /> AI Analyse
          </h2>
          <p className="text-xs text-[var(--portal-text-muted)] mt-0.5">Automatisk scoring og anbefalinger for dine kampanjer</p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={isFetching}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg text-xs text-[var(--portal-text-muted)] hover:text-[var(--portal-accent)] hover:border-[var(--portal-accent)]/30 transition-colors disabled:opacity-50"
          data-testid="button-refresh-analysis"
        >
          <RefreshCw size={14} className={isFetching ? "animate-spin" : ""} />
          Oppdater
        </button>
      </div>

      {isLoading ? (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-8 text-center">
          <div className="w-8 h-8 mx-auto mb-3 border-2 border-[var(--portal-accent)]/20 border-t-[var(--portal-accent)] rounded-full animate-spin" />
          <p className="text-[var(--portal-text-muted)] text-sm">Analyserer kampanjer...</p>
        </div>
      ) : campaigns.length === 0 ? (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-8 text-center">
          <Brain size={32} className="mx-auto text-[var(--portal-text-muted)] mb-3" />
          <p className="text-[var(--portal-text-muted)] text-sm">Ingen kampanjedata a analysere</p>
        </div>
      ) : (
        <>
          <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="scoring-table">
            <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4">Kampanje-scoring (0-100)</h3>
            <div className="space-y-3">
              {campaigns.map((c, i) => (
                <div key={c.campaignId} className="flex items-center gap-3 p-3 bg-[var(--portal-card-deep)] rounded-lg" data-testid={`score-campaign-${c.campaignId}`}>
                  <span className="text-[10px] text-[var(--portal-text-muted)] w-4 text-right">{i + 1}.</span>
                  <ScoreBadge score={c.score} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[var(--portal-text)] truncate">{c.campaignName}</p>
                    <div className="flex items-center gap-3 text-[10px] text-[var(--portal-text-muted)] mt-0.5">
                      <span>CTR: {c.ctr}%</span>
                      <span>Konv: {c.convRate}%</span>
                      <span>ROAS: {c.roas}x</span>
                    </div>
                  </div>
                  <ScoreIcon score={c.score} />
                </div>
              ))}
            </div>
          </div>

          {actionPoints.length > 0 && (
            <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="action-points">
              <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4 flex items-center gap-2">
                <Target size={16} className="text-[var(--portal-accent)]" /> Handlingspunkter
              </h3>
              <div className="space-y-2">
                {actionPoints.map((ap, i) => {
                  const color = ap.priority === "high" ? "border-red-500/30 bg-red-500/5" :
                    ap.priority === "medium" ? "border-amber-500/30 bg-amber-500/5" :
                    "border-emerald-500/30 bg-emerald-500/5";
                  const textColor = ap.priority === "high" ? "text-red-400" :
                    ap.priority === "medium" ? "text-amber-400" : "text-emerald-400";
                  const priorityLabel = ap.priority === "high" ? "Hoy" : ap.priority === "medium" ? "Medium" : "Lav";
                  return (
                    <div key={i} className={`flex items-start gap-3 p-3 rounded-lg border ${color}`} data-testid={`action-point-${i}`}>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${textColor} bg-current/10 shrink-0`}>{priorityLabel}</span>
                      <span className="text-xs text-[var(--portal-text)]">{ap.text}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {formatComparison.length > 1 && (
            <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="type-comparison">
              <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4 flex items-center gap-2">
                <BarChart3 size={16} className="text-[var(--portal-accent)]" /> Type-sammenligning
              </h3>
              <div className="space-y-2">
                {formatComparison.map(f => (
                  <div key={f.format} className="flex items-center gap-3 p-3 bg-[var(--portal-card-deep)] rounded-lg">
                    <span className="px-2 py-1 bg-stone-700/30 rounded text-xs text-[var(--portal-text)] uppercase font-medium w-20 text-center">{f.format}</span>
                    <ScoreBadge score={f.avgScore} size="sm" />
                    <span className="text-xs text-[var(--portal-text-muted)]">{f.campaigns} adsets</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {campaigns.map(c => (
            <div key={c.campaignId} className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid={`analysis-campaign-${c.campaignId}`}>
              <div className="flex items-center gap-3 mb-4">
                <ScoreBadge score={c.score} size="lg" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--portal-text)]">{c.campaignName}</h3>
                  <div className="flex items-center gap-4 text-xs text-[var(--portal-text-muted)] mt-1">
                    <span>{fmt(c.totalImpressions)} visn.</span>
                    <span>{fmt(c.totalClicks)} klikk</span>
                    <span>{fmt(c.totalConversions)} konv.</span>
                    <span className="text-[var(--portal-accent)]">{formatKr(c.totalRevenue)}</span>
                  </div>
                </div>
              </div>

              {c.recommendations.length > 0 && (
                <div className="mb-4">
                  <p className="text-xs font-medium text-[var(--portal-text-muted)] mb-2 flex items-center gap-1">
                    <Lightbulb size={12} /> Anbefalinger
                  </p>
                  <div className="space-y-2">
                    {c.recommendations.map((r, i) => (
                      <RecommendationBadge key={i} text={r} />
                    ))}
                  </div>
                </div>
              )}

              {c.landingPageAnalysis && c.landingPageAnalysis.length > 0 && (
                <div className="mb-4">
                  <p className="text-xs font-medium text-[var(--portal-text-muted)] mb-2 flex items-center gap-1">
                    <Globe size={12} /> Landingsside-anbefalinger
                  </p>
                  <div className="space-y-2">
                    {c.landingPageAnalysis.map((lp, i) => (
                      <div key={i} className="flex items-start gap-2 p-2 bg-[var(--portal-card-deep)] rounded-lg">
                        <span className="text-[10px] text-[var(--portal-text-muted)] shrink-0">{lp.pageId === "default" ? "Standard" : lp.pageId}</span>
                        <div className="flex-1">
                          <div className="flex gap-3 text-[10px] text-[var(--portal-text-muted)]">
                            <span>{lp.clicks} klikk</span>
                            <span>{lp.conversions} konv.</span>
                            <span>{lp.convRate.toFixed(1)}% konv.rate</span>
                          </div>
                          <p className="text-[11px] text-[var(--portal-text)] mt-1">{lp.recommendation}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {c.variantScores.length > 0 && (
                <div className="mb-4">
                  <p className="text-xs font-medium text-[var(--portal-text-muted)] mb-2">Variant-rangering</p>
                  <div className="space-y-1.5">
                    {c.variantScores.map((v, i) => (
                      <div key={v.id} className="flex items-center gap-2 text-xs">
                        <span className="w-4 text-right text-[10px] text-[var(--portal-text-muted)]">{i + 1}.</span>
                        <ScoreBadge score={v.score} size="sm" />
                        <span className="text-[var(--portal-text)]">Variant {v.label}</span>
                        <span className="text-[var(--portal-text-muted)] ml-auto">CTR: {v.ctr.toFixed(1)}%</span>
                        <span className="text-[var(--portal-text-muted)]">ROAS: {v.roas.toFixed(1)}x</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {c.adSetScores.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-[var(--portal-text-muted)] mb-2">Adset-rangering</p>
                  <div className="space-y-1.5">
                    {c.adSetScores.map((s, i) => (
                      <div key={s.id} className="flex items-center gap-2 text-xs">
                        <span className="w-4 text-right text-[10px] text-[var(--portal-text-muted)]">{i + 1}.</span>
                        <ScoreBadge score={s.score} size="sm" />
                        <span className="text-[var(--portal-text)]">{s.name}</span>
                        <span className="px-1.5 py-0.5 bg-stone-700/30 rounded text-[10px] text-[var(--portal-text-muted)] uppercase ml-auto">{s.format}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
