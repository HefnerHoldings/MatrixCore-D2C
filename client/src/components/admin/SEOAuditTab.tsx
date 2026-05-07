import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Shield, CheckCircle2, AlertTriangle, XCircle, RefreshCw,
  Wrench, Copy, Check, Globe, Send, Clock, FileText,
  Bot, Zap, BarChart3, ExternalLink, ChevronDown, ChevronRight,
  Search, Link2, TrendingUp, ArrowUpRight, ArrowDownRight, Minus,
  Database, Wifi, WifiOff, UploadCloud, ChevronLeft, AlertCircle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/admin-utils";
import { KeywordTracker } from "./KeywordTracker";
import { CoreWebVitals } from "./CoreWebVitals";
import { InternalLinksOverview } from "./InternalLinksOverview";

import { useTranslation } from "react-i18next";
interface AuditCheck {
  id: string;
  category: "technical" | "content" | "llm-geo" | "performance" | "search-push";
  name: string;
  status: "pass" | "warning" | "fail";
  score: number;
  maxScore: number;
  description: string;
  fixAction?: string;
  fixPrompt?: string;
  details?: string[];
}

interface AuditResult {
  overallScore: number;
  grade: string;
  totalChecks: number;
  passed: number;
  warnings: number;
  failed: number;
  checks: AuditCheck[];
  timestamp: string;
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

interface GSCQuickWin {
  keyword: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  opportunity: string;
}

interface GSCIndexResult {
  url: string;
  indexed: boolean;
  verdict: string;
  lastCrawled: string | null;
  error?: string;
}

interface GSCComparison {
  current: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    startDate: string;
    endDate: string;
  };
  previous: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    startDate: string;
    endDate: string;
  };
  changes: {
    clicks: { value: number; percent: number };
    impressions: { value: number; percent: number };
    ctr: { value: number; percent: number };
    position: { value: number; percent: number };
  };
}

const categoryLabels: Record<string, { label: string; icon: any }> = {
  technical: { label: "Teknisk SEO", icon: Shield },
  content: { label: "Innhold", icon: FileText },
  "llm-geo": { label: "LLM / GEO", icon: Bot },
  "search-push": { label: "Søkemotor-push", icon: Send },
};

function getScoreColor(score: number): string {
  if (score >= 80) return "#22c55e";
  if (score >= 50) return "#eab308";
  return "#ef4444";
}

function ScoreCircle({ score, grade }: { score: number; grade: string }) {
  const color = getScoreColor(score);
  const size = 120;
  const radius = (size - 10) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;

  return (
    <div className="flex flex-col items-center gap-2" data-testid="seo-score-circle">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#e7e5e4" strokeWidth={6} />
          <circle
            cx={size / 2} cy={size / 2} r={radius} fill="none"
            stroke={color} strokeWidth={6} strokeLinecap="round"
            strokeDasharray={circumference} strokeDashoffset={offset}
            className="transition-all duration-1000"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold" style={{ color }}>{score}</span>
          <span className="text-xs text-stone-500 font-medium">Grad {grade}</span>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: "pass" | "warning" | "fail" }) {
  if (status === "pass") return <Badge className="bg-stone-100 text-stone-700 text-xs px-2 py-0.5 font-medium" data-testid="badge-pass">{"Bestått"}</Badge>;
  if (status === "warning") return <Badge className="bg-stone-100 text-stone-600 text-xs px-2 py-0.5 font-medium" data-testid="badge-warning">Advarsel</Badge>;
  return <Badge className="bg-stone-100 text-stone-600 text-xs px-2 py-0.5 font-medium" data-testid="badge-fail">Feil</Badge>;
}

function StatusIcon({ status }: { status: "pass" | "warning" | "fail" }) {
  if (status === "pass") return <CheckCircle2 size={16} className="text-[#D4AF37] shrink-0" />;
  if (status === "warning") return <AlertTriangle size={16} className="text-stone-400 shrink-0" />;
  return <XCircle size={16} className="text-stone-500 shrink-0" />;
}

export function SEOAuditTab() {
  const queryClient = useQueryClient();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    technical: true, content: true, "llm-geo": true, "search-push": true,
  });

  const { data: audit, isLoading, refetch, isFetching } = useQuery<AuditResult>({
    queryKey: ["seo-audit"],
    queryFn: () => apiRequest<AuditResult>("/api/admin/seo-audit"),
    staleTime: 5 * 60 * 1000,
  });

  const { data: pushHistory = [] } = useQuery<IndexNowHistoryItem[]>({
    queryKey: ["indexnow-history"],
    queryFn: () => apiRequest<IndexNowHistoryItem[]>("/api/admin/indexnow/history"),
  });

  const { data: googleIndexingHistory = [] } = useQuery<GoogleIndexingHistoryItem[]>({
    queryKey: ["google-indexing-history"],
    queryFn: () => apiRequest<GoogleIndexingHistoryItem[]>("/api/admin/google-indexing/history"),
  });

  const fixMutation = useMutation({
    mutationFn: (checkId: string) => apiRequest<{ success: boolean; message: string; fixed: number }>(`/api/admin/seo-audit/fix/${checkId}`, {
      method: "POST",
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["seo-audit"] });
    },
  });

  const pushAllMutation = useMutation({
    mutationFn: () => apiRequest<any>("/api/admin/indexnow/push-all", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["indexnow-history"] });
      queryClient.invalidateQueries({ queryKey: ["seo-audit"] });
    },
  });

  const pushAllGoogleMutation = useMutation({
    mutationFn: () => apiRequest<{ total: number; succeeded: number; failed: number }>("/api/admin/google-indexing/push-all", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["google-indexing-history"] });
    },
  });

  const handleCopyPrompt = (check: AuditCheck) => {
    const prompt = check.fixPrompt || `Fiks SEO-problemet "${check.name}": ${check.description}`;
    navigator.clipboard.writeText(prompt);
    setCopiedId(check.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const toggleCategory = (cat: string) => {
    setExpandedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
  };

  const groupedChecks: Record<string, AuditCheck[]> = {};
  if (audit?.checks) {
    for (const check of audit.checks) {
      if (!groupedChecks[check.category]) groupedChecks[check.category] = [];
      groupedChecks[check.category].push(check);
    }
  }

  return (
    <div className="space-y-6" data-testid="panel-seo-audit">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">SEO-revisjon</h2>
          <p className="text-sm text-stone-500 mt-0.5">{"Komplett sjekk av teknisk SEO, innhold, LLM-synlighet og søkemotor-push"}</p>
        </div>
        <Button
          onClick={() => refetch()}
          disabled={isFetching}
          className="bg-stone-900 text-white hover:bg-stone-800 text-sm px-4 py-2"
          data-testid="button-run-audit"
        >
          {isFetching ? <RefreshCw size={14} className="animate-spin mr-2" /> : <Search size={14} className="mr-2" />}
          {isFetching ? "Kjører..." : "Kjør revisjon"}
        </Button>
      </div>

      {isLoading && !audit && (
        <div className="flex items-center justify-center py-20 text-stone-400">
          <RefreshCw size={20} className="animate-spin mr-3" />
          <span>{"Kjører SEO-revisjon..."}</span>
        </div>
      )}

      {audit && (
        <>
          <div className="border border-stone-200 bg-white">
            <div className="flex items-center gap-8 p-6">
              <ScoreCircle score={audit.overallScore} grade={audit.grade} />
              <div className="flex-1">
                <div className="gap-px bg-stone-200 grid grid-cols-4 border border-stone-200">
                  <div className="bg-white p-4 text-center">
                    <div className="text-2xl font-bold text-stone-900">{audit.totalChecks}</div>
                    <div className="text-xs text-stone-500 mt-1">Totalt</div>
                  </div>
                  <div className="bg-white p-4 text-center">
                    <div className="text-2xl font-bold text-[#D4AF37]">{audit.passed}</div>
                    <div className="text-xs text-stone-500 mt-1">{"Bestått"}</div>
                  </div>
                  <div className="bg-white p-4 text-center">
                    <div className="text-2xl font-bold text-stone-400">{audit.warnings}</div>
                    <div className="text-xs text-stone-500 mt-1">Advarsler</div>
                  </div>
                  <div className="bg-white p-4 text-center">
                    <div className="text-2xl font-bold text-stone-500">{audit.failed}</div>
                    <div className="text-xs text-stone-500 mt-1">Feil</div>
                  </div>
                </div>
                <div className="text-xs text-stone-400 mt-3">
                  {"Sist kjørt"}: {new Date(audit.timestamp).toLocaleString('nb-NO')}
                </div>
              </div>
            </div>
          </div>

          {Object.entries(categoryLabels).map(([catKey, { label, icon: Icon }]) => {
            const checks = groupedChecks[catKey] || [];
            if (checks.length === 0) return null;
            const expanded = expandedCategories[catKey] !== false;
            const catScore = checks.reduce((s, c) => s + c.score, 0);
            const catMax = checks.reduce((s, c) => s + c.maxScore, 0);
            const catPercent = catMax > 0 ? Math.round((catScore / catMax) * 100) : 0;
            const failCount = checks.filter(c => c.status === "fail").length;
            const warnCount = checks.filter(c => c.status === "warning").length;

            return (
              <div key={catKey} className="border border-stone-200 bg-white" data-testid={`audit-category-${catKey}`}>
                <button
                  onClick={() => toggleCategory(catKey)}
                  className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
                  data-testid={`button-toggle-${catKey}`}
                >
                  <div className="flex items-center gap-3">
                    <Icon size={18} className="text-stone-600" />
                    <span className="font-medium text-stone-900">{label}</span>
                    {failCount > 0 && <Badge className="bg-stone-100 text-stone-600 text-xs px-1.5 py-0 font-medium">{failCount} feil</Badge>}
                    {warnCount > 0 && <Badge className="bg-stone-100 text-stone-600 text-xs px-1.5 py-0 font-medium">{warnCount} advarsel</Badge>}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium" style={{ color: getScoreColor(catPercent) }}>{catPercent}%</span>
                    {expanded ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
                  </div>
                </button>

                {expanded && (
                  <div className="border-t border-stone-100">
                    {checks.map(check => (
                      <div key={check.id} className="flex items-start gap-3 p-4 border-b border-stone-50 last:border-b-0" data-testid={`audit-check-${check.id}`}>
                        <StatusIcon status={check.status} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm text-stone-900">{check.name}</span>
                            <StatusBadge status={check.status} />
                            <span className="text-xs text-stone-400 ml-auto">{check.score}/{check.maxScore}</span>
                          </div>
                          <p className="text-xs text-stone-500 mt-1">{check.description}</p>
                          {check.details && check.details.length > 0 && (
                            <ul className="mt-1.5 space-y-0.5">
                              {check.details.map((d, i) => (
                                <li key={i} className="text-xs text-stone-400 pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-stone-300">{d}</li>
                              ))}
                            </ul>
                          )}
                          {(check.fixAction || check.fixPrompt) && check.status !== "pass" && (
                            <div className="flex gap-2 mt-2">
                              {check.fixAction && (
                                <Button
                                  size="sm"
                                  onClick={() => fixMutation.mutate(check.id)}
                                  disabled={fixMutation.isPending}
                                  className="h-7 text-xs bg-stone-900 text-white hover:bg-stone-800 px-3"
                                  data-testid={`button-fix-${check.id}`}
                                >
                                  <Wrench size={12} className="mr-1" />
                                  {"Fiks nå"}
                                </Button>
                              )}
                              {check.fixPrompt && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleCopyPrompt(check)}
                                  className="h-7 text-xs border-stone-200 text-stone-600 hover:bg-stone-50 px-3"
                                  data-testid={`button-copy-prompt-${check.id}`}
                                >
                                  {copiedId === check.id ? <Check size={12} className="mr-1 text-[#D4AF37]" /> : <Copy size={12} className="mr-1" />}
                                  {copiedId === check.id ? "Kopiert!" : "Kopier prompt"}
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          <div className="border border-stone-200 bg-white" data-testid="panel-indexnow">
            <div className="p-4 border-b border-stone-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap size={18} className="text-[#D4AF37]" />
                  <span className="font-medium text-stone-900">{"IndexNow — Push til søkemotorer"}</span>
                </div>
                <Button
                  onClick={() => pushAllMutation.mutate()}
                  disabled={pushAllMutation.isPending}
                  className="bg-[#D4AF37] text-white hover:bg-[#c5a030] text-sm px-4 py-2"
                  data-testid="button-push-all-indexnow"
                >
                  {pushAllMutation.isPending ? <RefreshCw size={14} className="animate-spin mr-2" /> : <Send size={14} className="mr-2" />}
                  {pushAllMutation.isPending ? "Pusher..." : "Push alle URLer nå"}
                </Button>
              </div>
              <p className="text-xs text-stone-500 mt-1">
                {"Støttet av Bing, Yandex, Naver, Seznam. Google pinges via sitemap-ping separat."}
              </p>
            </div>

            {pushHistory.length > 0 && (
              <div className="divide-y divide-stone-50">
                {pushHistory.slice(0, 10).map((item, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-2.5 text-xs" data-testid={`indexnow-history-${i}`}>
                    {item.success
                      ? <CheckCircle2 size={14} className="text-[#D4AF37] shrink-0" />
                      : <XCircle size={14} className="text-stone-500 shrink-0" />}
                    <span className="text-stone-600">
                      {item.urlCount} URL{item.urlCount !== 1 ? 'er' : ''} pushet
                    </span>
                    {item.statusCode && <span className="text-stone-400">HTTP {item.statusCode}</span>}
                    {item.error && <span className="text-stone-500 truncate max-w-[200px]">{item.error}</span>}
                    <span className="text-stone-400 ml-auto flex items-center gap-1">
                      <Clock size={12} />
                      {new Date(item.timestamp).toLocaleString('nb-NO')}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {pushHistory.length === 0 && (
              <div className="p-6 text-center text-stone-400 text-sm">
                {"Ingen push-historikk ennå. Publiser en artikkel eller trykk «Push alle URLer nå»."}
              </div>
            )}
          </div>

          <div className="border border-stone-200 bg-white" data-testid="panel-google-indexing">
            <div className="p-4 border-b border-stone-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UploadCloud size={18} className="text-stone-600" />
                  <span className="font-medium text-stone-900">Google Indexing API — Direkte push</span>
                </div>
                <Button
                  onClick={() => pushAllGoogleMutation.mutate()}
                  disabled={pushAllGoogleMutation.isPending}
                  className="bg-stone-700 text-white hover:bg-stone-800 text-sm px-4 py-2"
                  data-testid="button-push-all-google"
                >
                  {pushAllGoogleMutation.isPending ? <RefreshCw size={14} className="animate-spin mr-2" /> : <Send size={14} className="mr-2" />}
                  {pushAllGoogleMutation.isPending ? "Pusher..." : "Push alle til Google"}
                </Button>
              </div>
              <p className="text-xs text-stone-500 mt-1">
                Sender URL_UPDATED direkte til Google Indexing API for raskere indeksering. Bruker samme OAuth som Google Search Console.
              </p>
              {pushAllGoogleMutation.isSuccess && pushAllGoogleMutation.data && (
                <div className="mt-2 text-xs text-stone-700 bg-stone-50 border border-stone-200 p-2 rounded" data-testid="google-indexing-bulk-result">
                  Bulk push fullfort: {pushAllGoogleMutation.data.succeeded} OK, {pushAllGoogleMutation.data.failed} feilet av {pushAllGoogleMutation.data.total} totalt
                </div>
              )}
            </div>

            {googleIndexingHistory.length > 0 && (
              <div className="divide-y divide-stone-50">
                {googleIndexingHistory.slice(0, 10).map((item, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-2.5 text-xs" data-testid={`google-indexing-history-${i}`}>
                    {item.success
                      ? <CheckCircle2 size={14} className="text-[#D4AF37] shrink-0" />
                      : <XCircle size={14} className="text-stone-500 shrink-0" />}
                    <span className="text-stone-600 truncate max-w-[250px]" title={item.url}>
                      {item.url.replace(/^https?:\/\/[^/]+/, '')}
                    </span>
                    <Badge className={`text-xs px-1.5 py-0 font-medium ${item.type === 'URL_UPDATED' ? 'bg-stone-100 text-stone-700' : 'bg-stone-100 text-stone-600'}`}>
                      {item.type === 'URL_UPDATED' ? 'Oppdatert' : 'Slettet'}
                    </Badge>
                    {item.statusCode && <span className="text-stone-400">HTTP {item.statusCode}</span>}
                    {item.error && <span className="text-stone-500 truncate max-w-[200px]" title={item.error}>{item.error}</span>}
                    <span className="text-stone-400 ml-auto flex items-center gap-1 shrink-0">
                      <Clock size={12} />
                      {new Date(item.timestamp).toLocaleString('nb-NO')}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {googleIndexingHistory.length === 0 && (
              <div className="p-6 text-center text-stone-400 text-sm">
                {"Ingen Google Indexing-historikk ennå. Publiser en artikkel eller trykk «Push alle til Google»."}
              </div>
            )}
          </div>

          <div className="border border-stone-200 bg-white" data-testid="panel-sitemaps">
            <div className="p-4 border-b border-stone-100">
              <div className="flex items-center gap-2">
                <Globe size={18} className="text-stone-600" />
                <span className="font-medium text-stone-900">Sitemaps & filer</span>
              </div>
            </div>
            <div className="divide-y divide-stone-50">
              {[
                { path: "/sitemap.xml", label: "Sitemap Index", desc: "Hovedindeks som peker til alle sub-sitemaps" },
                { path: "/sitemap-pages.xml", label: "Sider", desc: "Statiske sider (forside, bestill, etc.)" },
                { path: "/sitemap-blog.xml", label: "Blogg", desc: "Alle publiserte artikler med bilde-tags" },
                { path: "/sitemap-categories.xml", label: "Kategorier", desc: "Bloggkategorier" },
                { path: "/sitemap-images.xml", label: "Bilder", desc: "Mediebibliotek-bilder" },
                { path: "/sitemap-landing.xml", label: "Landingssider", desc: "Kampanje-landingssider" },
                { path: "/sitemap-video.xml", label: "Video", desc: "Videokundehistorier" },
                { path: "/robots.txt", label: "Robots.txt", desc: "Crawler-regler inkl. AI-boter" },
                { path: "/llms.txt", label: "llms.txt", desc: "Kuratert innholdsguide for AI-søkemotorer" },
              ].map(item => (
                <a
                  key={item.path}
                  href={item.path}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 px-4 py-2.5 hover:bg-stone-50 transition-colors"
                  data-testid={`link-sitemap-${item.path.replace(/\//g, '-').replace('.xml', '')}`}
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
          </div>

          {fixMutation.isSuccess && fixMutation.data && (
            <div className="border border-stone-200 bg-stone-50 p-4" data-testid="fix-result">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-[#D4AF37]" />
                <span className="text-sm text-stone-800 font-medium">{fixMutation.data.message}</span>
              </div>
            </div>
          )}
        </>
      )}

      <GSCDashboard />

      <div className="border border-stone-200 bg-white p-4">
        <KeywordTracker />
      </div>

      <div className="border border-stone-200 bg-white p-4">
        <CoreWebVitals />
      </div>

      <div className="border border-stone-200 bg-white p-4">
        <InternalLinksOverview />
      </div>
    </div>
  );
}

function OpportunityBadge({ opportunity }: { opportunity: string }) {
  const labels: Record<string, { text: string; className: string }> = {
    low_ctr: { text: "Lav CTR", className: "bg-stone-100 text-stone-600" },
    push_to_page_1: { text: "Nær side 1", className: "bg-stone-100 text-stone-700" },
    high_volume_improvable: { text: "Høyt volum", className: "bg-stone-100 text-stone-700" },
    general: { text: "Mulighet", className: "bg-stone-100 text-stone-600" },
  };
  const l = labels[opportunity] || labels.general;
  return <Badge className={`${l.className} text-xs px-1.5 py-0 font-medium`}>{l.text}</Badge>;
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

const ROWS_PER_PAGE = 20;

function GSCDashboard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [showQuickWins, setShowQuickWins] = useState(true);
  const [showPerformance, setShowPerformance] = useState(true);
  const [showComparison, setShowComparison] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [authError, setAuthError] = useState(false);

  const gscFetch = async <T,>(url: string, options?: RequestInit): Promise<T> => {
    try {
      return await apiRequest<T>(url, options);
    } catch (err: any) {
      if (err?.status === 401 || err?.message?.includes("401") || err?.message?.includes("INVALID_REFRESH_TOKEN") || err?.message?.includes("re-connect")) {
        setAuthError(true);
      }
      throw err;
    }
  };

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

  const { data: quickWins } = useQuery<GSCQuickWin[]>({
    queryKey: ["gsc-quick-wins"],
    queryFn: () => gscFetch<GSCQuickWin[]>("/api/gsc/quick-wins"),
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

  const syncMutation = useMutation({
    mutationFn: () => gscFetch<{ keywordsChecked: number; keywordsSaved: number; topKeywords: { keyword: string; clicks: number; impressions: number; position: number }[]; errors: string[] }>("/api/gsc/sync", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gsc-status"] });
      queryClient.invalidateQueries({ queryKey: ["gsc-performance"] });
      queryClient.invalidateQueries({ queryKey: ["gsc-quick-wins"] });
      queryClient.invalidateQueries({ queryKey: ["gsc-comparison"] });
    },
  });

  const submitSitemapsMutation = useMutation({
    mutationFn: async () => {
      const siteUrl = gscStatus?.siteUrl || 'https://betakaroten.plus';
      const sitemaps = [
        `${siteUrl}/sitemap.xml`,
        `${siteUrl}/sitemap-pages.xml`,
        `${siteUrl}/sitemap-blog.xml`,
        `${siteUrl}/sitemap-categories.xml`,
        `${siteUrl}/sitemap-images.xml`,
        `${siteUrl}/sitemap-landing.xml`,
        `${siteUrl}/sitemap-video.xml`,
      ];
      const results = [];
      for (const url of sitemaps) {
        try {
          await apiRequest("/api/gsc/submit-sitemap", {
            method: "POST",
            body: JSON.stringify({ sitemapUrl: url }),
            headers: { "Content-Type": "application/json" },
          });
          results.push({ url, success: true });
        } catch (e: any) {
          results.push({ url, success: false, error: e.message });
        }
      }
      return results;
    },
  });

  const [inspectResults, setInspectResults] = useState<GSCIndexResult[] | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const handleInspectUrls = async () => {
    setInspecting(true);
    try {
      const siteUrl = gscStatus?.siteUrl || 'https://betakaroten.plus';
      const urls = [
        `${siteUrl}/`,
        `${siteUrl}/bestill`,
        `${siteUrl}/blogg`,
        `${siteUrl}/slik-fungerer-det`,
        `${siteUrl}/virkestoffer`,
      ];
      const results = await apiRequest<GSCIndexResult[]>("/api/gsc/inspect-urls", {
        method: "POST",
        body: JSON.stringify({ urls }),
        headers: { "Content-Type": "application/json" },
      });
      setInspectResults(results);
    } catch {
      setInspectResults([]);
    } finally {
      setInspecting(false);
    }
  };

  const handleReconnect = async () => {
    try {
      const data = await apiRequest<{ authUrl: string }>("/api/auth/gsc/authorize");
      if (data.authUrl) {
        setAuthError(false);
        window.open(data.authUrl, "_blank");
        setTimeout(() => {
          queryClient.invalidateQueries({ queryKey: ["gsc-status"] });
          queryClient.invalidateQueries({ queryKey: ["gsc-performance"] });
          queryClient.invalidateQueries({ queryKey: ["gsc-quick-wins"] });
          queryClient.invalidateQueries({ queryKey: ["gsc-comparison"] });
        }, 5000);
      }
    } catch {}
  };

  const allKeywords = performanceData?.rows
    ?.sort((a, b) => b.clicks - a.clicks) || [];

  const totalPages = Math.ceil(allKeywords.length / ROWS_PER_PAGE);
  const paginatedKeywords = allKeywords.slice(
    (currentPage - 1) * ROWS_PER_PAGE,
    currentPage * ROWS_PER_PAGE
  );

  return (
    <div className="space-y-4" data-testid="panel-gsc-dashboard">
      <div className="border border-stone-200 bg-white" data-testid="gsc-connection-status">
        <div className="p-4 border-b border-stone-100">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Database size={18} className="text-stone-600" />
              <span className="font-medium text-stone-900">Google Search Console</span>
              {statusLoading ? (
                <Badge className="bg-stone-100 text-stone-500 text-xs px-2 py-0.5">Laster...</Badge>
              ) : needsReauth ? (
                <Badge className="bg-stone-100 text-stone-600 text-xs px-2 py-0.5 font-medium" data-testid="badge-gsc-reauth">
                  <AlertCircle size={10} className="mr-1" /> Ugyldig tilkobling
                </Badge>
              ) : gscStatus?.connected ? (
                <Badge className="bg-stone-100 text-stone-700 text-xs px-2 py-0.5 font-medium" data-testid="badge-gsc-connected">
                  <Wifi size={10} className="mr-1" /> Koblet til
                </Badge>
              ) : (
                <Badge className="bg-stone-100 text-stone-600 text-xs px-2 py-0.5 font-medium" data-testid="badge-gsc-disconnected">
                  <WifiOff size={10} className="mr-1" /> Ikke koblet
                </Badge>
              )}
            </div>
            <div className="flex gap-2">
              {needsReauth && (
                <Button
                  onClick={handleReconnect}
                  className="bg-stone-600 text-white hover:bg-stone-600 text-sm px-4 py-2"
                  data-testid="button-gsc-reconnect"
                >
                  <Link2 size={14} className="mr-2" />
                  Re-koble Google Search Console
                </Button>
              )}
              {gscStatus?.connected && !needsReauth && (
                <>
                  <Button
                    onClick={() => syncMutation.mutate()}
                    disabled={syncMutation.isPending}
                    className="bg-stone-900 text-white hover:bg-stone-800 text-sm px-3 py-2"
                    data-testid="button-gsc-sync"
                  >
                    {syncMutation.isPending ? <RefreshCw size={14} className="animate-spin mr-2" /> : <RefreshCw size={14} className="mr-2" />}
                    {syncMutation.isPending ? "Synker..." : "Synk nå"}
                  </Button>
                  <Button
                    onClick={() => submitSitemapsMutation.mutate()}
                    disabled={submitSitemapsMutation.isPending}
                    className="bg-[#D4AF37] text-white hover:bg-[#c5a030] text-sm px-3 py-2"
                    data-testid="button-gsc-submit-sitemaps"
                  >
                    {submitSitemapsMutation.isPending ? <RefreshCw size={14} className="animate-spin mr-2" /> : <UploadCloud size={14} className="mr-2" />}
                    {submitSitemapsMutation.isPending ? "Sender..." : "Send inn sidekart"}
                  </Button>
                </>
              )}
              {!gscStatus?.connected && !statusLoading && !needsReauth && (
                <Button
                  onClick={handleReconnect}
                  className="bg-stone-700 text-white hover:bg-stone-800 text-sm px-4 py-2"
                  data-testid="button-gsc-connect"
                >
                  <Link2 size={14} className="mr-2" />
                  Koble til GSC
                </Button>
              )}
            </div>
          </div>

          {needsReauth && (
            <div className="mt-3 p-3 bg-stone-50 border border-stone-200 rounded text-sm text-stone-600 flex items-start gap-2" data-testid="gsc-reauth-warning">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">Tilkoblingen til Google Search Console er ugyldig</p>
                <p className="text-xs mt-1 text-stone-500">{"Refresh-tokenet er utløpt eller tilbakekalt. Klikk «Re-koble Google Search Console» for å koble til på nytt."}</p>
              </div>
            </div>
          )}

          {gscStatus?.connected && !needsReauth && (
            <div className="flex gap-6 mt-3 text-xs text-stone-500">
              {gscStatus.siteUrl && (
                <span>Nettsted: <span className="text-stone-700 font-medium">{gscStatus.siteUrl}</span></span>
              )}
              {gscStatus.lastSuccessfulSync && (
                <span className="flex items-center gap-1" data-testid="gsc-last-sync">
                  <Clock size={11} />
                  Sist synkronisert: {new Date(gscStatus.lastSuccessfulSync).toLocaleString('nb-NO')}
                </span>
              )}
              {gscStatus.syncError && !gscStatus.syncError.startsWith("INVALID_REFRESH_TOKEN") && (
                <span className="text-stone-500">Feil: {gscStatus.syncError}</span>
              )}
            </div>
          )}
          {syncMutation.isSuccess && (
            <div className="mt-2 text-xs text-[#D4AF37] flex items-center gap-1" data-testid="gsc-sync-success">
              <CheckCircle2 size={12} />
              {t("sEOAuditTab:synkFullfoert", { count: syncMutation.data?.keywordsSaved || 0 })}
            </div>
          )}
          {submitSitemapsMutation.isSuccess && submitSitemapsMutation.data && (
            <div className="mt-2 text-xs space-y-1">
              {(() => {
                const results = submitSitemapsMutation.data as { url: string; success: boolean; error?: string }[];
                const succeeded = results.filter(r => r.success).length;
                const failed = results.filter(r => !r.success);
                return (
                  <>
                    <div className={`flex items-center gap-1 ${failed.length > 0 ? 'text-stone-500' : 'text-[#D4AF37]'}`}>
                      {failed.length > 0 ? <AlertTriangle size={12} /> : <CheckCircle2 size={12} />}
                      {succeeded}/{results.length} sidekart sendt inn
                    </div>
                    {failed.map((f, i) => (
                      <div key={i} className="text-stone-500 pl-4">{f.url.split('/').pop()}: {f.error}</div>
                    ))}
                  </>
                );
              })()}
            </div>
          )}
        </div>
      </div>

      {gscStatus?.connected && !needsReauth && (
        <>
          {comparison && (
            <div className="border border-stone-200 bg-white" data-testid="gsc-comparison">
              <button
                onClick={() => setShowComparison(!showComparison)}
                className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
                data-testid="button-toggle-comparison"
              >
                <div className="flex items-center gap-2">
                  <TrendingUp size={18} className="text-stone-600" />
                  <span className="font-medium text-stone-900">Historisk sammenligning (28 dager)</span>
                </div>
                {showComparison ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
              </button>
              {showComparison && (
                <div className="border-t border-stone-100 p-4">
                  <div className="text-xs text-stone-400 mb-4">
                    {comparison.current.startDate} – {comparison.current.endDate} vs. {comparison.previous.startDate} – {comparison.previous.endDate}
                  </div>
                  <div className="grid grid-cols-4 gap-4">
                    <div className="bg-stone-50 p-4 rounded" data-testid="comparison-clicks">
                      <div className="text-xs text-stone-500 mb-1">Klikk</div>
                      <div className="text-2xl font-bold text-stone-900">{comparison.current.clicks.toLocaleString('nb-NO')}</div>
                      <div className="flex items-center gap-2 mt-1">
                        <ChangeIndicator value={comparison.changes.clicks.percent} />
                        <span className="text-xs text-stone-400">
                          ({comparison.changes.clicks.value > 0 ? '+' : ''}{comparison.changes.clicks.value.toLocaleString('nb-NO')})
                        </span>
                      </div>
                      <div className="text-xs text-stone-400 mt-1">Forrige: {comparison.previous.clicks.toLocaleString('nb-NO')}</div>
                    </div>
                    <div className="bg-stone-50 p-4 rounded" data-testid="comparison-impressions">
                      <div className="text-xs text-stone-500 mb-1">Visninger</div>
                      <div className="text-2xl font-bold text-stone-900">{comparison.current.impressions.toLocaleString('nb-NO')}</div>
                      <div className="flex items-center gap-2 mt-1">
                        <ChangeIndicator value={comparison.changes.impressions.percent} />
                        <span className="text-xs text-stone-400">
                          ({comparison.changes.impressions.value > 0 ? '+' : ''}{comparison.changes.impressions.value.toLocaleString('nb-NO')})
                        </span>
                      </div>
                      <div className="text-xs text-stone-400 mt-1">Forrige: {comparison.previous.impressions.toLocaleString('nb-NO')}</div>
                    </div>
                    <div className="bg-stone-50 p-4 rounded" data-testid="comparison-ctr">
                      <div className="text-xs text-stone-500 mb-1">CTR</div>
                      <div className="text-2xl font-bold text-stone-900">{(comparison.current.ctr * 100).toFixed(1)}%</div>
                      <div className="flex items-center gap-2 mt-1">
                        <ChangeIndicator value={comparison.changes.ctr.percent} />
                        <span className="text-xs text-stone-400">
                          ({comparison.changes.ctr.value > 0 ? '+' : ''}{comparison.changes.ctr.value.toFixed(1)}pp)
                        </span>
                      </div>
                      <div className="text-xs text-stone-400 mt-1">Forrige: {(comparison.previous.ctr * 100).toFixed(1)}%</div>
                    </div>
                    <div className="bg-stone-50 p-4 rounded" data-testid="comparison-position">
                      <div className="text-xs text-stone-500 mb-1">Gj.sn. posisjon</div>
                      <div className="text-2xl font-bold text-stone-900">{comparison.current.position.toFixed(1)}</div>
                      <div className="flex items-center gap-2 mt-1">
                        <ChangeIndicator value={comparison.changes.position.percent} inverted />
                        <span className="text-xs text-stone-400">
                          ({comparison.changes.position.value > 0 ? '+' : ''}{comparison.changes.position.value.toFixed(1)})
                        </span>
                      </div>
                      <div className="text-xs text-stone-400 mt-1">Forrige: {comparison.previous.position.toFixed(1)}</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {allKeywords.length > 0 && (
            <div className="border border-stone-200 bg-white" data-testid="gsc-top-keywords">
              <button
                onClick={() => setShowPerformance(!showPerformance)}
                className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
                data-testid="button-toggle-gsc-performance"
              >
                <div className="flex items-center gap-2">
                  <BarChart3 size={18} className="text-stone-600" />
                  <span className="font-medium text-stone-900">{"Topp søkeord (siste 28 dager)"}</span>
                  <Badge className="bg-stone-100 text-stone-600 text-xs px-1.5 py-0">{allKeywords.length}</Badge>
                </div>
                {showPerformance ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
              </button>
              {showPerformance && (
                <div className="border-t border-stone-100">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm" data-testid="table-gsc-keywords">
                      <thead>
                        <tr className="border-b border-stone-100 text-xs text-stone-500">
                          <th className="text-left p-3 font-medium">{"Søkeord"}</th>
                          <th className="text-right p-3 font-medium">Klikk</th>
                          <th className="text-right p-3 font-medium">Visninger</th>
                          <th className="text-right p-3 font-medium">CTR</th>
                          <th className="text-right p-3 font-medium">Posisjon</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedKeywords.map((row, i) => (
                          <tr key={i} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`gsc-keyword-row-${(currentPage - 1) * ROWS_PER_PAGE + i}`}>
                            <td className="p-3 text-stone-800 font-medium">{row.keys[0]}</td>
                            <td className="p-3 text-right text-stone-700">{row.clicks}</td>
                            <td className="p-3 text-right text-stone-500">{row.impressions.toLocaleString('nb-NO')}</td>
                            <td className="p-3 text-right text-stone-500">{(row.ctr * 100).toFixed(1)}%</td>
                            <td className="p-3 text-right">
                              <span className={`font-medium ${row.position <= 10 ? 'text-[#D4AF37]' : row.position <= 20 ? 'text-stone-500' : 'text-stone-500'}`}>
                                {row.position.toFixed(1)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {totalPages > 1 && (
                    <div className="flex items-center justify-between px-4 py-3 border-t border-stone-100" data-testid="gsc-pagination">
                      <span className="text-xs text-stone-500">
                        Viser {(currentPage - 1) * ROWS_PER_PAGE + 1}–{Math.min(currentPage * ROWS_PER_PAGE, allKeywords.length)} av {allKeywords.length}
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                          disabled={currentPage === 1}
                          className="h-7 text-xs border-stone-200 px-2"
                          data-testid="button-page-prev"
                        >
                          <ChevronLeft size={14} />
                          Forrige
                        </Button>
                        <span className="text-xs text-stone-600 font-medium px-2" data-testid="text-page-info">
                          Side {currentPage} av {totalPages}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                          disabled={currentPage === totalPages}
                          className="h-7 text-xs border-stone-200 px-2"
                          data-testid="button-page-next"
                        >
                          Neste
                          <ChevronRight size={14} />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {quickWins && quickWins.length > 0 && (
            <div className="border border-stone-200 bg-white" data-testid="gsc-quick-wins">
              <button
                onClick={() => setShowQuickWins(!showQuickWins)}
                className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors"
                data-testid="button-toggle-quick-wins"
              >
                <div className="flex items-center gap-2">
                  <TrendingUp size={18} className="text-[#D4AF37]" />
                  <span className="font-medium text-stone-900">Quick Wins</span>
                  <Badge className="bg-stone-100 text-stone-600 text-xs px-1.5 py-0">{quickWins.length}</Badge>
                </div>
                {showQuickWins ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
              </button>
              {showQuickWins && (
                <div className="border-t border-stone-100 overflow-x-auto">
                  <div className="p-3 text-xs text-stone-500 bg-stone-50 border-b border-stone-100">
                    {"Søkeord nær side 1 som kan forbedres med innholdsoptimalisering"}
                  </div>
                  <table className="w-full text-sm" data-testid="table-quick-wins">
                    <thead>
                      <tr className="border-b border-stone-100 text-xs text-stone-500">
                        <th className="text-left p-3 font-medium">{"Søkeord"}</th>
                        <th className="text-left p-3 font-medium">Type</th>
                        <th className="text-right p-3 font-medium">Klikk</th>
                        <th className="text-right p-3 font-medium">Visninger</th>
                        <th className="text-right p-3 font-medium">CTR</th>
                        <th className="text-right p-3 font-medium">Posisjon</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quickWins.slice(0, 20).map((qw, i) => (
                        <tr key={i} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`quick-win-row-${i}`}>
                          <td className="p-3 text-stone-800 font-medium">{qw.keyword}</td>
                          <td className="p-3"><OpportunityBadge opportunity={qw.opportunity} /></td>
                          <td className="p-3 text-right text-stone-700">{qw.clicks}</td>
                          <td className="p-3 text-right text-stone-500">{qw.impressions.toLocaleString('nb-NO')}</td>
                          <td className="p-3 text-right text-stone-500">{qw.ctr.toFixed(1)}%</td>
                          <td className="p-3 text-right">
                            <span className={`font-medium ${qw.position <= 10 ? 'text-[#D4AF37]' : 'text-stone-500'}`}>
                              {qw.position.toFixed(1)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div className="border border-stone-200 bg-white" data-testid="gsc-indexing-status">
            <div className="p-4 border-b border-stone-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Globe size={18} className="text-stone-600" />
                  <span className="font-medium text-stone-900">Indekseringsstatus</span>
                </div>
                <Button
                  onClick={handleInspectUrls}
                  disabled={inspecting}
                  className="bg-stone-900 text-white hover:bg-stone-800 text-sm px-3 py-2"
                  data-testid="button-inspect-urls"
                >
                  {inspecting ? <RefreshCw size={14} className="animate-spin mr-2" /> : <Search size={14} className="mr-2" />}
                  {inspecting ? "Sjekker..." : "Sjekk nøkkelsider"}
                </Button>
              </div>
              <p className="text-xs text-stone-500 mt-1">Sjekker indekseringsstatus for de viktigste sidene via URL Inspection API</p>
            </div>
            {inspectResults && inspectResults.length > 0 && (
              <div className="divide-y divide-stone-50">
                {inspectResults.map((result, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-3" data-testid={`index-result-${i}`}>
                    {result.indexed
                      ? <CheckCircle2 size={16} className="text-[#D4AF37] shrink-0" />
                      : <XCircle size={16} className="text-stone-500 shrink-0" />}
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-stone-800 truncate">{result.url}</div>
                      <div className="text-xs text-stone-500 flex gap-3 mt-0.5">
                        <span>Status: <span className={result.indexed ? 'text-[#D4AF37]' : 'text-stone-500'}>{result.verdict}</span></span>
                        {result.lastCrawled && <span>Sist crawlet: {new Date(result.lastCrawled).toLocaleDateString('nb-NO')}</span>}
                        {result.error && <span className="text-stone-500">{result.error}</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {inspectResults && inspectResults.length === 0 && (
              <div className="p-6 text-center text-stone-400 text-sm">
                Ingen resultater. Sjekk at GSC-tilkoblingen fungerer.
              </div>
            )}
            {!inspectResults && (
              <div className="p-6 text-center text-stone-400 text-sm">
                {"Trykk «Sjekk nøkkelsider» for å se indekseringsstatus."}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}