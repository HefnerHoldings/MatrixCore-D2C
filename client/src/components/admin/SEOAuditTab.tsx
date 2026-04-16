import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Shield, CheckCircle2, AlertTriangle, XCircle, RefreshCw,
  Wrench, Copy, Check, Globe, Send, Clock, FileText,
  Bot, Zap, ExternalLink, ChevronDown, ChevronRight,
  Search, UploadCloud
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/admin-utils";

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
  if (status === "pass") return <Badge className="bg-stone-100 text-stone-700 text-xs px-2 py-0.5 font-medium" data-testid="badge-pass">Bestått</Badge>;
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
          <p className="text-sm text-stone-500 mt-0.5">Komplett sjekk av teknisk SEO, innhold, LLM-synlighet og søkemotor-push</p>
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
          <span>Kjører SEO-revisjon...</span>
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
                    <div className="text-xs text-stone-500 mt-1">Bestått</div>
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
                  Sist kjørt: {new Date(audit.timestamp).toLocaleString('nb-NO')}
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
                                  Fiks nå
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
                  <span className="font-medium text-stone-900">IndexNow — Push til søkemotorer</span>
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
                Støttet av Bing, Yandex, Naver, Seznam. Google pinges via sitemap-ping separat.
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
                Ingen push-historikk ennå. Publiser en artikkel eller trykk «Push alle URLer nå».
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
                Ingen Google Indexing-historikk ennå. Publiser en artikkel eller trykk «Push alle til Google».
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

    </div>
  );
}
