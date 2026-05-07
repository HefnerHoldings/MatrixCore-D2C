import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Search, RefreshCw, Globe, TrendingUp, BarChart3, ExternalLink,
  CheckCircle2, AlertTriangle, XCircle, Zap, Send, Clock, FileText,
  UploadCloud, ChevronDown, ChevronRight, ChevronLeft,
  ArrowUpRight, ArrowDownRight, Minus, Database, Wifi, WifiOff,
  Link2, AlertCircle, Activity,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/admin-utils";
import { KeywordTracker } from "./KeywordTracker";
import { CoreWebVitals } from "./CoreWebVitals";
import { InternalLinksOverview } from "./InternalLinksOverview";

import { useTranslation } from "react-i18next";
interface AuditResult {
  overallScore: number;
  grade: string;
  totalChecks: number;
  passed: number;
  warnings: number;
  failed: number;
  checks: Array<{
    id: string;
    category: string;
    name: string;
    status: "pass" | "warning" | "fail";
    score: number;
    maxScore: number;
    description: string;
  }>;
  timestamp: string;
}

interface GSCStatus {
  connected: boolean;
  siteUrl?: string;
  lastSync?: string;
  lastSuccessfulSync?: string;
  syncError?: string;
  consecutiveErrors?: number;
}

interface GSCPerformanceRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

interface GSCComparison {
  current: { clicks: number; impressions: number; ctr: number; position: number; startDate: string; endDate: string };
  previous: { clicks: number; impressions: number; ctr: number; position: number; startDate: string; endDate: string };
  changes: {
    clicks: { value: number; percent: number };
    impressions: { value: number; percent: number };
    ctr: { value: number; percent: number };
    position: { value: number; percent: number };
  };
}

interface GSCQuickWin {
  keyword: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  opportunity: string;
}

interface IndexNowHistoryItem {
  success: boolean;
  statusCode?: number;
  error?: string;
  urlCount: number;
  timestamp: string;
}

interface GoogleIndexingHistoryItem {
  url: string;
  type: "URL_UPDATED" | "URL_DELETED";
  success: boolean;
  statusCode?: number;
  error?: string;
  timestamp: string;
}

function getScoreColor(score: number): string {
  if (score >= 80) return "#D4AF37";
  if (score >= 50) return "#78716c";
  return "#57534e";
}

function ScoreGauge({ score, grade }: { score: number; grade: string }) {
  const color = getScoreColor(score);
  const size = 100;
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;

  return (
    <div className="flex flex-col items-center" data-testid="seo-score-gauge">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#e7e5e4" strokeWidth={5} />
          <circle
            cx={size / 2} cy={size / 2} r={radius} fill="none"
            stroke={color} strokeWidth={5} strokeLinecap="round"
            strokeDasharray={circumference} strokeDashoffset={offset}
            className="transition-all duration-1000"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold" style={{ color }}>{score}</span>
          <span className="text-[10px] text-stone-500">Grad {grade}</span>
        </div>
      </div>
    </div>
  );
}

function ChangeIndicator({ value, inverted = false }: { value: number; inverted?: boolean }) {
  const isPositive = inverted ? value < 0 : value > 0;
  const isNegative = inverted ? value > 0 : value < 0;
  if (value === 0) return <Minus size={12} className="text-stone-400" />;
  return (
    <span className={`flex items-center gap-0.5 text-xs font-medium ${isPositive ? 'text-[#D4AF37]' : isNegative ? 'text-stone-500' : 'text-stone-400'}`}>
      {isPositive ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
      {Math.abs(value)}%
    </span>
  );
}

function OpportunityBadge({ opportunity }: { opportunity: string }) {
  const labels: Record<string, { text: string; className: string }> = {
    low_ctr: { text: "Lav CTR", className: "bg-stone-100 text-stone-600" },
    push_to_page_1: { text: t("sEORapportPage:naerSide1"), className: "bg-stone-100 text-stone-700" },
    high_volume_improvable: { text: t("sEORapportPage:hoeytVolum"), className: "bg-stone-100 text-stone-700" },
    general: { text: "Mulighet", className: "bg-stone-100 text-stone-600" },
  };
  const l = labels[opportunity] || labels.general;
  return <Badge className={`${l.className} text-xs px-1.5 py-0 font-medium`}>{l.text}</Badge>;
}

const ROWS_PER_PAGE = 20;

export function SEORapportPage() {
  const queryClient = useQueryClient();
  const [authError, setAuthError] = useState(false);
  const [kwPage, setKwPage] = useState(1);
  const [showQuickWins, setShowQuickWins] = useState(true);
  const [showKeywords, setShowKeywords] = useState(true);
  const [showCwv, setShowCwv] = useState(true);
  const [showLinks, setShowLinks] = useState(true);
  const [showIndexing, setShowIndexing] = useState(false);
  const [showSitemaps, setShowSitemaps] = useState(false);

  const gscFetch = async <T,>(url: string, options?: RequestInit): Promise<T> => {
    try {
      return await apiRequest<T>(url, options);
    } catch (err: any) {
      if (err?.status === 401 || err?.message?.includes("401") || err?.message?.includes("INVALID_REFRESH_TOKEN")) {
        setAuthError(true);
      }
      throw err;
    }
  };

  const { data: audit } = useQuery<AuditResult>({
    queryKey: ["seo-audit"],
    queryFn: () => apiRequest<AuditResult>("/api/admin/seo-audit"),
    staleTime: 5 * 60_000,
  });

  const { data: gscStatus, isLoading: statusLoading } = useQuery<GSCStatus>({
    queryKey: ["gsc-status"],
    queryFn: () => apiRequest<GSCStatus>("/api/gsc/status"),
    staleTime: 60_000,
  });

  const needsReauth = authError || gscStatus?.syncError?.startsWith("INVALID_REFRESH_TOKEN");

  const { data: performanceData } = useQuery<{ rows?: GSCPerformanceRow[] }>({
    queryKey: ["gsc-performance"],
    queryFn: () => gscFetch<{ rows?: GSCPerformanceRow[] }>("/api/gsc/performance?days=28&dimension=query"),
    enabled: gscStatus?.connected === true && !needsReauth,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const { data: comparison } = useQuery<GSCComparison>({
    queryKey: ["gsc-comparison"],
    queryFn: () => gscFetch<GSCComparison>("/api/gsc/comparison"),
    enabled: gscStatus?.connected === true && !needsReauth,
    staleTime: 10 * 60_000,
    retry: false,
  });

  const { data: quickWins } = useQuery<GSCQuickWin[]>({
    queryKey: ["gsc-quick-wins"],
    queryFn: () => gscFetch<GSCQuickWin[]>("/api/gsc/quick-wins"),
    enabled: gscStatus?.connected === true && !needsReauth,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const { data: pushHistory = [] } = useQuery<IndexNowHistoryItem[]>({
    queryKey: ["indexnow-history"],
    queryFn: () => apiRequest<IndexNowHistoryItem[]>("/api/admin/indexnow/history"),
  });

  const { data: googleIndexingHistory = [] } = useQuery<GoogleIndexingHistoryItem[]>({
    queryKey: ["google-indexing-history"],
    queryFn: () => apiRequest<GoogleIndexingHistoryItem[]>("/api/admin/google-indexing/history"),
  });

  const syncMutation = useMutation({
    mutationFn: () => gscFetch<any>("/api/gsc/sync", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gsc-status"] });
      queryClient.invalidateQueries({ queryKey: ["gsc-performance"] });
      queryClient.invalidateQueries({ queryKey: ["gsc-quick-wins"] });
      queryClient.invalidateQueries({ queryKey: ["gsc-comparison"] });
    },
  });

  const pushAllMutation = useMutation({
    mutationFn: () => apiRequest<any>("/api/admin/indexnow/push-all", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["indexnow-history"] });
    },
  });

  const pushAllGoogleMutation = useMutation({
    mutationFn: () => apiRequest<{ total: number; succeeded: number; failed: number }>("/api/admin/google-indexing/push-all", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["google-indexing-history"] });
    },
  });

  const handleReconnect = async () => {
    try {
      const data = await apiRequest<{ authUrl: string }>("/api/auth/gsc/authorize");
      if (data.authUrl) {
        setAuthError(false);
        window.open(data.authUrl, "_blank");
        setTimeout(() => {
          queryClient.invalidateQueries({ queryKey: ["gsc-status"] });
          queryClient.invalidateQueries({ queryKey: ["gsc-performance"] });
        }, 5000);
      }
    } catch {}
  };

  const allKeywords = performanceData?.rows?.sort((a, b) => b.clicks - a.clicks) || [];
  const totalPages = Math.ceil(allKeywords.length / ROWS_PER_PAGE);
  const paginatedKeywords = allKeywords.slice((kwPage - 1) * ROWS_PER_PAGE, kwPage * ROWS_PER_PAGE);

  const techChecks = audit?.checks?.filter(c => c.category === "technical") || [];
  const contentChecks = audit?.checks?.filter(c => c.category === "content") || [];
  const searchPushChecks = audit?.checks?.filter(c => c.category === "search-push") || [];
  const techScore = techChecks.length > 0 ? Math.round(techChecks.reduce((s, c) => s + c.score, 0) / techChecks.reduce((s, c) => s + c.maxScore, 0) * 100) : 0;
  const contentScore = contentChecks.length > 0 ? Math.round(contentChecks.reduce((s, c) => s + c.score, 0) / contentChecks.reduce((s, c) => s + c.maxScore, 0) * 100) : 0;
  const pushScore = searchPushChecks.length > 0 ? Math.round(searchPushChecks.reduce((s, c) => s + c.score, 0) / searchPushChecks.reduce((s, c) => s + c.maxScore, 0) * 100) : 0;

  const totalClicks = allKeywords.reduce((s, k) => s + k.clicks, 0);
  const totalImpressions = allKeywords.reduce((s, k) => s + k.impressions, 0);
  const avgPosition = allKeywords.length > 0 ? allKeywords.reduce((s, k) => s + k.position, 0) / allKeywords.length : 0;

  const top10 = allKeywords.filter(k => k.position <= 10).length;
  const pos11_20 = allKeywords.filter(k => k.position > 10 && k.position <= 20).length;
  const pos21_50 = allKeywords.filter(k => k.position > 20 && k.position <= 50).length;
  const pos51plus = allKeywords.filter(k => k.position > 50).length;

  return (
    <div className="space-y-6" data-testid="panel-seo-rapport">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900 flex items-center gap-2">
            <Search size={20} className="text-stone-600" />
            {t("sEORapportPage:sEORapport")}
          </h2>
          <p className="text-sm text-stone-500 mt-0.5">{t("sEORapportPage:komplettOversiktOverSoekemotorytelsePosi")}</p>
        </div>
        <div className="flex gap-2">
          {gscStatus?.connected && !needsReauth && (
            <Button
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending}
              className="bg-stone-900 text-white hover:bg-stone-800 text-sm px-3 py-2"
              data-testid="button-sync-gsc"
            >
              {syncMutation.isPending ? <RefreshCw size={14} className="animate-spin mr-2" /> : <RefreshCw size={14} className="mr-2" />}
              {syncMutation.isPending ? "Synker..." : "Synk GSC"}
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4" data-testid="seo-kpi-cards">
        <div className="bg-white border border-stone-200 p-5 col-span-2 lg:col-span-1 flex flex-col items-center justify-center" data-testid="card-seo-score">
          {audit ? (
            <ScoreGauge score={audit.overallScore} grade={audit.grade} />
          ) : (
            <div className="text-stone-400 text-sm">Laster...</div>
          )}
          <p className="text-xs text-stone-500 mt-2">SEO-score</p>
        </div>

        <div className="bg-white border border-stone-200 p-5" data-testid="card-avg-position">
          <p className="text-xs text-stone-500 mb-1">Snittposisjon</p>
          <p className="text-2xl font-bold text-stone-900 tabular-nums">{avgPosition > 0 ? `#${avgPosition.toFixed(1)}` : "—"}</p>
          {comparison && (
            <div className="flex items-center gap-1 mt-1">
              <ChangeIndicator value={comparison.changes.position.percent} inverted />
              <span className="text-[10px] text-stone-400">vs forrige</span>
            </div>
          )}
        </div>

        <div className="bg-white border border-stone-200 p-5" data-testid="card-clicks">
          <p className="text-xs text-stone-500 mb-1">Klikk (28d)</p>
          <p className="text-2xl font-bold text-stone-900 tabular-nums">{totalClicks.toLocaleString("nb-NO")}</p>
          {comparison && (
            <div className="flex items-center gap-1 mt-1">
              <ChangeIndicator value={comparison.changes.clicks.percent} />
              <span className="text-[10px] text-stone-400">vs forrige</span>
            </div>
          )}
        </div>

        <div className="bg-white border border-stone-200 p-5" data-testid="card-impressions">
          <p className="text-xs text-stone-500 mb-1">Visninger (28d)</p>
          <p className="text-2xl font-bold text-stone-900 tabular-nums">{totalImpressions.toLocaleString("nb-NO")}</p>
          {comparison && (
            <div className="flex items-center gap-1 mt-1">
              <ChangeIndicator value={comparison.changes.impressions.percent} />
              <span className="text-[10px] text-stone-400">vs forrige</span>
            </div>
          )}
        </div>

        <div className="bg-white border border-stone-200 p-5" data-testid="card-ctr">
          <p className="text-xs text-stone-500 mb-1">CTR</p>
          <p className="text-2xl font-bold text-stone-900 tabular-nums">{comparison ? `${(comparison.current.ctr * 100).toFixed(1)}%` : "—"}</p>
          {comparison && (
            <div className="flex items-center gap-1 mt-1">
              <ChangeIndicator value={comparison.changes.ctr.percent} />
              <span className="text-[10px] text-stone-400">vs forrige</span>
            </div>
          )}
        </div>
      </div>

      {audit && (
        <div className="grid grid-cols-3 gap-4" data-testid="seo-category-scores">
          {[
            { label: "Teknisk SEO", score: techScore, count: techChecks.length, fails: techChecks.filter(c => c.status === "fail").length },
            { label: "Innhold", score: contentScore, count: contentChecks.length, fails: contentChecks.filter(c => c.status === "fail").length },
            { label: t("sEORapportPage:soekemotorPush"), score: pushScore, count: searchPushChecks.length, fails: searchPushChecks.filter(c => c.status === "fail").length },
          ].map(cat => (
            <div key={cat.label} className="bg-white border border-stone-200 p-4" data-testid={`cat-score-${cat.label}`}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-stone-500">{cat.label}</span>
                <span className="text-sm font-bold" style={{ color: getScoreColor(cat.score) }}>{cat.score}%</span>
              </div>
              <div className="w-full h-2 bg-stone-100 overflow-hidden">
                <div className="h-full transition-all duration-700" style={{ width: `${cat.score}%`, backgroundColor: getScoreColor(cat.score) }} />
              </div>
              <div className="flex items-center justify-between mt-2">
                <span className="text-[10px] text-stone-400">{cat.count} sjekker</span>
                {cat.fails > 0 && <span className="text-[10px] text-stone-500">{cat.fails} feil</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {comparison && (
        <div className="bg-white border border-stone-200" data-testid="gsc-period-comparison">
          <div className="p-4 border-b border-stone-100">
            <div className="flex items-center gap-2">
              <TrendingUp size={18} className="text-stone-600" />
              <span className="font-medium text-stone-900">Periodsammenligning (28 dager)</span>
            </div>
            <p className="text-xs text-stone-400 mt-1">
              {comparison.current.startDate} – {comparison.current.endDate} vs. {comparison.previous.startDate} – {comparison.previous.endDate}
            </p>
          </div>
          <div className="grid grid-cols-4 gap-px bg-stone-200 border-t border-stone-200">
            {[
              { label: "Klikk", current: comparison.current.clicks.toLocaleString("nb-NO"), prev: comparison.previous.clicks.toLocaleString("nb-NO"), change: comparison.changes.clicks },
              { label: "Visninger", current: comparison.current.impressions.toLocaleString("nb-NO"), prev: comparison.previous.impressions.toLocaleString("nb-NO"), change: comparison.changes.impressions },
              { label: "CTR", current: `${(comparison.current.ctr * 100).toFixed(1)}%`, prev: `${(comparison.previous.ctr * 100).toFixed(1)}%`, change: comparison.changes.ctr },
              { label: "Gj.sn. posisjon", current: comparison.current.position.toFixed(1), prev: comparison.previous.position.toFixed(1), change: comparison.changes.position, inverted: true },
            ].map(m => (
              <div key={m.label} className="bg-white p-4" data-testid={`compare-${m.label}`}>
                <p className="text-xs text-stone-500 mb-1">{m.label}</p>
                <p className="text-xl font-bold text-stone-900 tabular-nums">{m.current}</p>
                <div className="flex items-center gap-2 mt-1">
                  <ChangeIndicator value={m.change.percent} inverted={m.inverted} />
                  <span className="text-[10px] text-stone-400">({m.change.value > 0 ? "+" : ""}{typeof m.change.value === "number" && Math.abs(m.change.value) < 10 ? m.change.value.toFixed(1) : m.change.value.toLocaleString("nb-NO")})</span>
                </div>
                <p className="text-[10px] text-stone-400 mt-0.5">Forrige: {m.prev}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {allKeywords.length > 0 && (
        <div className="bg-white border border-stone-200" data-testid="position-distribution">
          <div className="p-4 border-b border-stone-100">
            <div className="flex items-center gap-2">
              <BarChart3 size={18} className="text-stone-600" />
              <span className="font-medium text-stone-900">Posisjonsfordeling</span>
              <Badge className="bg-stone-100 text-stone-600 text-xs px-1.5 py-0">{allKeywords.length} {t("sEORapportPage:soekeord")}</Badge>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-px bg-stone-200">
            {[
              { label: "Topp 10", count: top10, color: "#D4AF37" },
              { label: "11–20", count: pos11_20, color: "#78716c" },
              { label: "21–50", count: pos21_50, color: "#a8a29e" },
              { label: "51–100+", count: pos51plus, color: "#d6d3d1" },
            ].map(bucket => {
              const pct = allKeywords.length > 0 ? Math.round(bucket.count / allKeywords.length * 100) : 0;
              return (
                <div key={bucket.label} className="bg-white p-4 text-center" data-testid={`bucket-${bucket.label}`}>
                  <p className="text-2xl font-bold tabular-nums" style={{ color: bucket.color }}>{bucket.count}</p>
                  <p className="text-xs text-stone-500 mt-0.5">{bucket.label}</p>
                  <div className="w-full h-1.5 bg-stone-100 mt-2 overflow-hidden">
                    <div className="h-full" style={{ width: `${pct}%`, backgroundColor: bucket.color }} />
                  </div>
                  <p className="text-[10px] text-stone-400 mt-1">{pct}%</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {allKeywords.length > 0 && (
        <div className="bg-white border border-stone-200" data-testid="seo-top-keywords">
          <button
            onClick={() => setShowKeywords(!showKeywords)}
            className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
            data-testid="button-toggle-seo-keywords"
          >
            <div className="flex items-center gap-2">
              <Search size={18} className="text-stone-600" />
              <span className="font-medium text-stone-900">{t("sEORapportPage:toppSoekeordFraGsc")}</span>
              <Badge className="bg-stone-100 text-stone-600 text-xs px-1.5 py-0">{allKeywords.length}</Badge>
            </div>
            {showKeywords ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
          </button>
          {showKeywords && (
            <div className="border-t border-stone-100">
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="table-seo-keywords">
                  <thead>
                    <tr className="border-b border-stone-100 text-xs text-stone-500">
                      <th className="text-left p-3 font-medium">{t("sEORapportPage:soekeord")}</th>
                      <th className="text-right p-3 font-medium">Klikk</th>
                      <th className="text-right p-3 font-medium">Visninger</th>
                      <th className="text-right p-3 font-medium">CTR</th>
                      <th className="text-right p-3 font-medium">Posisjon</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedKeywords.map((row, i) => (
                      <tr key={i} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`seo-kw-row-${(kwPage - 1) * ROWS_PER_PAGE + i}`}>
                        <td className="p-3 text-stone-800 font-medium">{row.keys[0]}</td>
                        <td className="p-3 text-right text-stone-700 tabular-nums">{row.clicks}</td>
                        <td className="p-3 text-right text-stone-500 tabular-nums">{row.impressions.toLocaleString("nb-NO")}</td>
                        <td className="p-3 text-right text-stone-500 tabular-nums">{(row.ctr * 100).toFixed(1)}%</td>
                        <td className="p-3 text-right">
                          <span className={`font-medium tabular-nums ${row.position <= 10 ? "text-[#D4AF37]" : "text-stone-500"}`}>
                            {row.position.toFixed(1)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-stone-100" data-testid="seo-kw-pagination">
                  <span className="text-xs text-stone-500">
                    Viser {(kwPage - 1) * ROWS_PER_PAGE + 1}–{Math.min(kwPage * ROWS_PER_PAGE, allKeywords.length)} av {allKeywords.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => setKwPage(p => Math.max(1, p - 1))} disabled={kwPage === 1} className="h-7 text-xs border-stone-200 px-2" data-testid="button-seo-kw-prev">
                      <ChevronLeft size={14} /> Forrige
                    </Button>
                    <span className="text-xs text-stone-600 font-medium px-2" data-testid="text-seo-kw-page">Side {kwPage} av {totalPages}</span>
                    <Button size="sm" variant="outline" onClick={() => setKwPage(p => Math.min(totalPages, p + 1))} disabled={kwPage === totalPages} className="h-7 text-xs border-stone-200 px-2" data-testid="button-seo-kw-next">
                      Neste <ChevronRight size={14} />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {quickWins && quickWins.length > 0 && (
        <div className="bg-white border border-stone-200" data-testid="seo-quick-wins">
          <button
            onClick={() => setShowQuickWins(!showQuickWins)}
            className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
            data-testid="button-toggle-seo-quick-wins"
          >
            <div className="flex items-center gap-2">
              <TrendingUp size={18} className="text-[#D4AF37]" />
              <span className="font-medium text-stone-900">Quick Wins</span>
              <Badge className="bg-stone-100 text-stone-600 text-xs px-1.5 py-0">{quickWins.length}</Badge>
            </div>
            {showQuickWins ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
          </button>
          {showQuickWins && (
            <div className="border-t border-stone-100">
              <div className="p-3 text-xs text-stone-500 bg-stone-50 border-b border-stone-100">
                {t("sEORapportPage:soekeordNaerSide1Som")}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="table-seo-quick-wins">
                  <thead>
                    <tr className="border-b border-stone-100 text-xs text-stone-500">
                      <th className="text-left p-3 font-medium">{t("sEORapportPage:soekeord")}</th>
                      <th className="text-left p-3 font-medium">Type</th>
                      <th className="text-right p-3 font-medium">Klikk</th>
                      <th className="text-right p-3 font-medium">Visninger</th>
                      <th className="text-right p-3 font-medium">CTR</th>
                      <th className="text-right p-3 font-medium">Posisjon</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quickWins.slice(0, 20).map((qw, i) => (
                      <tr key={i} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`seo-qw-row-${i}`}>
                        <td className="p-3 text-stone-800 font-medium">{qw.keyword}</td>
                        <td className="p-3"><OpportunityBadge opportunity={qw.opportunity} /></td>
                        <td className="p-3 text-right text-stone-700 tabular-nums">{qw.clicks}</td>
                        <td className="p-3 text-right text-stone-500 tabular-nums">{qw.impressions.toLocaleString("nb-NO")}</td>
                        <td className="p-3 text-right text-stone-500 tabular-nums">{(qw.ctr * 100).toFixed(1)}%</td>
                        <td className="p-3 text-right">
                          <span className={`font-medium tabular-nums ${qw.position <= 10 ? "text-[#D4AF37]" : qw.position <= 20 ? "text-stone-600" : "text-stone-500"}`}>
                            {qw.position.toFixed(1)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="bg-white border border-stone-200" data-testid="panel-cwv-section">
        <button
          onClick={() => setShowCwv(!showCwv)}
          className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
          data-testid="button-toggle-cwv"
        >
          <div className="flex items-center gap-2">
            <Activity size={18} className="text-stone-600" />
            <span className="font-medium text-stone-900">Core Web Vitals</span>
          </div>
          {showCwv ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
        </button>
        {showCwv && (
          <div className="border-t border-stone-100 p-4">
            <CoreWebVitals />
          </div>
        )}
      </div>

      <div className="bg-white border border-stone-200" data-testid="panel-links-section">
        <button
          onClick={() => setShowLinks(!showLinks)}
          className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
          data-testid="button-toggle-links"
        >
          <div className="flex items-center gap-2">
            <Link2 size={18} className="text-stone-600" />
            <span className="font-medium text-stone-900">Intern lenke-helse</span>
          </div>
          {showLinks ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
        </button>
        {showLinks && (
          <div className="border-t border-stone-100 p-4">
            <InternalLinksOverview />
          </div>
        )}
      </div>

      <div className="bg-white border border-stone-200 p-4">
        <KeywordTracker />
      </div>

      <div className="bg-white border border-stone-200" data-testid="panel-indexing-section">
        <button
          onClick={() => setShowIndexing(!showIndexing)}
          className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
          data-testid="button-toggle-indexing"
        >
          <div className="flex items-center gap-2">
            <Zap size={18} className="text-[#D4AF37]" />
            <span className="font-medium text-stone-900">Indeksering & Push</span>
          </div>
          {showIndexing ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
        </button>
        {showIndexing && (
          <div className="border-t border-stone-100">
            <div className="p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-stone-900">IndexNow</p>
                  <p className="text-xs text-stone-500">Push til Bing, Yandex, Naver, Seznam</p>
                </div>
                <Button
                  onClick={() => pushAllMutation.mutate()}
                  disabled={pushAllMutation.isPending}
                  className="bg-[#D4AF37] text-white hover:bg-[#c5a030] text-sm px-3 py-2"
                  data-testid="button-push-indexnow"
                >
                  {pushAllMutation.isPending ? <RefreshCw size={14} className="animate-spin mr-2" /> : <Send size={14} className="mr-2" />}
                  {pushAllMutation.isPending ? "Pusher..." : "Push alle"}
                </Button>
              </div>
              {pushHistory.length > 0 && (
                <div className="divide-y divide-stone-50 border border-stone-100">
                  {pushHistory.slice(0, 5).map((item, i) => (
                    <div key={i} className="flex items-center gap-3 px-3 py-2 text-xs" data-testid={`idx-history-${i}`}>
                      {item.success ? <CheckCircle2 size={12} className="text-[#D4AF37]" /> : <XCircle size={12} className="text-stone-500" />}
                      <span className="text-stone-600">{item.urlCount} URLer</span>
                      <span className="text-stone-400 ml-auto">{new Date(item.timestamp).toLocaleString("nb-NO")}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="border-t border-stone-100 pt-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-stone-900">Google Indexing API</p>
                  <p className="text-xs text-stone-500">Direkte push via Google Indexing API</p>
                </div>
                <Button
                  onClick={() => pushAllGoogleMutation.mutate()}
                  disabled={pushAllGoogleMutation.isPending}
                  className="bg-stone-700 text-white hover:bg-stone-800 text-sm px-3 py-2"
                  data-testid="button-push-google"
                >
                  {pushAllGoogleMutation.isPending ? <RefreshCw size={14} className="animate-spin mr-2" /> : <Send size={14} className="mr-2" />}
                  {pushAllGoogleMutation.isPending ? "Pusher..." : "Push til Google"}
                </Button>
              </div>
              {pushAllGoogleMutation.isSuccess && pushAllGoogleMutation.data && (
                <div className="text-xs text-stone-700 bg-stone-50 border border-stone-200 p-2">
                  {pushAllGoogleMutation.data.succeeded} OK, {pushAllGoogleMutation.data.failed} feilet av {pushAllGoogleMutation.data.total} totalt
                </div>
              )}
              {googleIndexingHistory.length > 0 && (
                <div className="divide-y divide-stone-50 border border-stone-100">
                  {googleIndexingHistory.slice(0, 5).map((item, i) => (
                    <div key={i} className="flex items-center gap-3 px-3 py-2 text-xs" data-testid={`gidx-history-${i}`}>
                      {item.success ? <CheckCircle2 size={12} className="text-[#D4AF37]" /> : <XCircle size={12} className="text-stone-500" />}
                      <span className="text-stone-600 truncate max-w-[200px]">{item.url.replace(/^https?:\/\/[^/]+/, "")}</span>
                      <Badge className={`text-[10px] px-1 py-0 ${item.type === "URL_UPDATED" ? "bg-stone-100 text-stone-700" : "bg-stone-100 text-stone-600"}`}>
                        {item.type === "URL_UPDATED" ? "Oppdatert" : "Slettet"}
                      </Badge>
                      <span className="text-stone-400 ml-auto">{new Date(item.timestamp).toLocaleString("nb-NO")}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="bg-white border border-stone-200" data-testid="panel-sitemaps-section">
        <button
          onClick={() => setShowSitemaps(!showSitemaps)}
          className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
          data-testid="button-toggle-sitemaps"
        >
          <div className="flex items-center gap-2">
            <Globe size={18} className="text-stone-600" />
            <span className="font-medium text-stone-900">Sitemaps & filer</span>
          </div>
          {showSitemaps ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
        </button>
        {showSitemaps && (
          <div className="border-t border-stone-100 divide-y divide-stone-50">
            {[
              { path: "/sitemap.xml", label: "Sitemap Index", desc: "Hovedindeks som peker til alle sub-sitemaps" },
              { path: "/sitemap-pages.xml", label: "Sider", desc: "Statiske sider (forside, bestill, etc.)" },
              { path: "/sitemap-blog.xml", label: "Blogg", desc: "Alle publiserte artikler med bilde-tags" },
              { path: "/sitemap-categories.xml", label: "Kategorier", desc: "Bloggkategorier" },
              { path: "/sitemap-images.xml", label: "Bilder", desc: "Mediebibliotek-bilder" },
              { path: "/sitemap-landing.xml", label: "Landingssider", desc: "Kampanje-landingssider" },
              { path: "/sitemap-video.xml", label: "Video", desc: "Videokundehistorier" },
              { path: "/robots.txt", label: "Robots.txt", desc: "Crawler-regler inkl. AI-boter" },
              { path: "/llms.txt", label: "llms.txt", desc: t("sEORapportPage:kuratertInnholdsguideForAiSoekemotorer") },
            ].map(item => (
              <a
                key={item.path}
                href={item.path}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 px-4 py-2.5 hover:bg-stone-50 transition-colors"
                data-testid={`link-sm-${item.path.replace(/\//g, "-").replace(".xml", "")}`}
              >
                <FileText size={14} className="text-stone-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-stone-800">{item.label}</span>
                  <span className="text-xs text-stone-400 ml-2">{item.desc}</span>
                </div>
                <ExternalLink size={12} className="text-stone-300 shrink-0" />
              </a>
            ))}
          </div>
        )}
      </div>

      {!gscStatus?.connected && !statusLoading && (
        <div className="bg-white border border-stone-200 p-6 text-center" data-testid="gsc-connect-prompt">
          <Database size={24} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm font-medium text-stone-700">Google Search Console ikke tilkoblet</p>
          <p className="text-xs text-stone-500 mt-1">{t("sEORapportPage:kobleTilGscForAa")}</p>
          <Button onClick={handleReconnect} className="mt-3 bg-stone-700 text-white hover:bg-stone-800 text-sm px-4 py-2" data-testid="button-connect-gsc">
            <Link2 size={14} className="mr-2" /> Koble til GSC
          </Button>
        </div>
      )}

      {needsReauth && (
        <div className="bg-white border border-stone-200 p-4" data-testid="gsc-reauth-banner">
          <div className="flex items-center gap-3">
            <AlertCircle size={16} className="text-stone-500 shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-medium text-stone-700">GSC-tilkoblingen er ugyldig</p>
              <p className="text-xs text-stone-500 mt-0.5">{t("sEORapportPage:refreshTokenetErUtloeptKoble")}</p>
            </div>
            <Button onClick={handleReconnect} className="bg-stone-600 text-white hover:bg-stone-700 text-sm px-3 py-2" data-testid="button-reauth-gsc">
              <Link2 size={14} className="mr-2" /> Re-koble
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
