import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity,
  CheckCircle,
  XCircle,
  Clock,
  Send,
  BarChart3,
  Zap,
  TrendingUp,
  Sparkles,
  Info,
  ChevronDown,
  Globe,
  Monitor,
  Smartphone,
  ShoppingCart,
  User,
  ExternalLink,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { AiMarkdown } from "./AiMarkdown";

interface FbEventLog {
  id: string;
  eventName: string | null;
  eventId: string | null;
  eventTime: string | null;
  eventSourceUrl: string | null;
  hasEmail: boolean | null;
  hasPhone: boolean | null;
  hasFirstName: boolean | null;
  hasLastName: boolean | null;
  hasExternalId: boolean | null;
  hasFbp: boolean | null;
  hasFbc: boolean | null;
  hasIp: boolean | null;
  hasUserAgent: boolean | null;
  hasCity: boolean | null;
  hasZip: boolean | null;
  hasCountry: boolean | null;
  hasContents: boolean | null;
  paramCount: number | null;
  success: boolean | null;
  errorMessage: string | null;
  fbResponseId: string | null;
  orderId: string | null;
  wooOrderId: string | null;
  visitorId: string | null;
  isDelayed: boolean | null;
  createdAt: string;
}

interface EmqStat {
  eventName: string;
  count: number;
  avgParams: number;
  successRate: number;
}

const paramLabels: { key: string; label: string; fullName: string }[] = [
  { key: "hasEmail", label: "Em", fullName: "E-post" },
  { key: "hasPhone", label: "Ph", fullName: "Telefon" },
  { key: "hasFirstName", label: "FN", fullName: "Fornavn" },
  { key: "hasLastName", label: "LN", fullName: "Etternavn" },
  { key: "hasExternalId", label: "ID", fullName: "Ekstern ID" },
  { key: "hasFbp", label: "Fbp", fullName: "Facebook Pixel (fbp)" },
  { key: "hasFbc", label: "Fbc", fullName: "Facebook Click (fbc)" },
  { key: "hasIp", label: "IP", fullName: "IP-adresse" },
  { key: "hasUserAgent", label: "UA", fullName: "Nettleser (User Agent)" },
  { key: "hasCity", label: "By", fullName: "By" },
  { key: "hasZip", label: "Zip", fullName: "Postnummer" },
  { key: "hasCountry", label: "Land", fullName: "Land" },
  { key: "hasContents", label: "Inh", fullName: "Innhold (contents)" },
];

const eventNameOptions = ["PageView", "ViewContent", "InitiateCheckout", "Purchase", "AddToCart", "Lead"];

const PAGE_SIZE = 20;

function getEmqColor(score: number) {
  if (score >= 8) return "text-green-600";
  if (score >= 5) return "text-yellow-600";
  return "text-red-600";
}

function getEmqBg(score: number) {
  if (score >= 8) return "bg-green-500";
  if (score >= 5) return "bg-yellow-500";
  return "bg-red-500";
}

function shortenUrl(url: string | null) {
  if (!url) return "—";
  try {
    const parsed = new URL(url);
    const path = parsed.pathname;
    return path.length > 35 ? path.substring(0, 32) + "..." : path || "/";
  } catch {
    return url.length > 35 ? url.substring(0, 32) + "..." : url;
  }
}

function formatDateTime(dateStr: string) {
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatDateTimeFull(dateStr: string) {
  return new Date(dateStr).toLocaleString("nb-NO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function guessDeviceType(ua: boolean | null): string {
  return ua ? "Ukjent (kun flagg)" : "Ikke tilgjengelig";
}

function EventDetailPanel({ evt, onClose }: { evt: FbEventLog; onClose: () => void }) {
  const hasConversion = !!(evt.orderId || evt.wooOrderId);

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2 }}
      className="overflow-hidden"
    >
      <div className="bg-stone-50 border border-stone-200 rounded-lg mx-2 mb-3 p-5" data-testid={`detail-panel-${evt.id}`}>
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-sm font-semibold text-stone-800 flex items-center gap-2">
            <Activity size={16} className="text-[#D4AF37]" />
            Detaljer — {evt.eventName || "Ukjent hendelse"}
          </h4>
          <button
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            className="p-1 rounded hover:bg-stone-200 transition-colors"
            data-testid={`button-close-detail-${evt.id}`}
          >
            <X size={16} className="text-stone-500" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
          <div>
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Hendelsesnavn</span>
            <span className="text-stone-800 font-medium">{evt.eventName || "—"}</span>
          </div>
          <div>
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Event ID</span>
            <span className="text-stone-800 font-mono text-xs break-all">{evt.eventId || "—"}</span>
          </div>
          <div>
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Tidspunkt</span>
            <span className="text-stone-800">{formatDateTimeFull(evt.createdAt)}</span>
          </div>

          <div>
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1 flex items-center gap-1">
              <User size={12} /> Besøks-ID
            </span>
            <span className="text-stone-800 font-mono text-xs break-all">{evt.visitorId || "—"}</span>
          </div>
          <div>
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1 flex items-center gap-1">
              <Globe size={12} /> Landingsside
            </span>
            <span className="text-stone-800 text-xs break-all">{evt.eventSourceUrl || "—"}</span>
          </div>
          <div>
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1 flex items-center gap-1">
              <Monitor size={12} /> Enhet / Nettleser
            </span>
            <span className="text-stone-800">{evt.hasUserAgent ? "User Agent tilgjengelig" : "Ikke tilgjengelig"}</span>
          </div>

          <div>
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Facebook Response ID</span>
            <span className="text-stone-800 font-mono text-xs break-all">{evt.fbResponseId || "—"}</span>
          </div>
          <div>
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Forsinkelse</span>
            <span className="text-stone-800">{evt.isDelayed ? "Ja (forsinket sending)" : "Nei (sanntid)"}</span>
          </div>
          <div>
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Resultat</span>
            {evt.success ? (
              <span className="text-green-600 font-medium flex items-center gap-1">
                <CheckCircle size={14} /> Suksess
              </span>
            ) : (
              <span className="text-red-600 font-medium flex items-center gap-1">
                <XCircle size={14} /> Feilet
              </span>
            )}
          </div>

          {evt.errorMessage && (
            <div className="col-span-full">
              <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Feilmelding</span>
              <span className="text-red-700 text-xs bg-red-50 px-2 py-1 rounded break-all">{evt.errorMessage}</span>
            </div>
          )}

          <div className="col-span-full border-t border-stone-200 pt-3 mt-1">
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1 flex items-center gap-1">
              <ShoppingCart size={12} /> Konvertering
            </span>
            {hasConversion ? (
              <div className="flex items-center gap-3">
                <span className="px-2 py-1 rounded-full text-xs font-semibold bg-[#D4AF37]/20 text-[#B8962E]">
                  Konvertert
                </span>
                {evt.orderId && <span className="text-stone-700 text-xs">Ordre-ID: {evt.orderId}</span>}
                {evt.wooOrderId && <span className="text-stone-700 text-xs">WooCommerce: #{evt.wooOrderId}</span>}
              </div>
            ) : (
              <span className="text-stone-400 text-xs">Ingen konvertering registrert</span>
            )}
          </div>

          <div className="col-span-full border-t border-stone-200 pt-3 mt-1">
            <span className="text-stone-500 text-xs uppercase tracking-wider block mb-2">Parametere (fullstendig oversikt)</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {paramLabels.map((p) => {
                const hasParam = evt[p.key as keyof typeof evt];
                return (
                  <div
                    key={p.key}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded text-xs ${
                      hasParam ? "bg-green-50 text-green-700" : "bg-stone-100 text-stone-400"
                    }`}
                    data-testid={`detail-param-${p.key}-${evt.id}`}
                  >
                    {hasParam ? <CheckCircle size={12} /> : <XCircle size={12} />}
                    <span className="font-medium">{p.fullName}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function TrackingTab() {
  const [days, setDays] = useState("7");
  const [eventFilter, setEventFilter] = useState("all");
  const [successFilter, setSuccessFilter] = useState("all");
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [expandedEmqName, setExpandedEmqName] = useState<string | null>(null);
  const [eventsPage, setEventsPage] = useState(1);
  const [emqPage, setEmqPage] = useState(1);

  const aiMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ analysis: string }>("/api/admin/ai/attribution-insights", { method: "POST" }),
    onSuccess: (data) => {
      setAiAnalysis(data.analysis);
    },
  });

  const { data: emqStats = [] } = useQuery<EmqStat[]>({
    queryKey: ["admin-fb-emq", days],
    queryFn: () => apiRequest<EmqStat[]>(`/api/admin/fb/emq?days=${days}`),
  });

  const { data: events = [] } = useQuery<FbEventLog[]>({
    queryKey: ["admin-fb-events", eventFilter, successFilter, days],
    queryFn: () => {
      const params = new URLSearchParams({ limit: "100", days });
      if (eventFilter !== "all") params.set("eventName", eventFilter);
      if (successFilter !== "all") params.set("success", successFilter);
      return apiRequest<FbEventLog[]>(`/api/admin/fb/events?${params}`);
    },
  });

  const totalSent = useMemo(() => emqStats.reduce((s, e) => s + e.count, 0), [emqStats]);
  const overallSuccessRate = useMemo(() => {
    if (emqStats.length === 0) return 0;
    const totalSuccess = emqStats.reduce((s, e) => s + e.successRate * e.count, 0);
    return totalSent > 0 ? totalSuccess / totalSent : 0;
  }, [emqStats, totalSent]);
  const avgEmq = useMemo(() => {
    if (emqStats.length === 0) return 0;
    const totalParams = emqStats.reduce((s, e) => s + e.avgParams * e.count, 0);
    return totalSent > 0 ? Math.min((totalParams / totalSent / 13) * 10, 10) : 0;
  }, [emqStats, totalSent]);
  const delayedCount = useMemo(() => events.filter((e) => e.isDelayed).length, [events]);

  const paginatedEmqStats = useMemo(() => {
    const start = (emqPage - 1) * PAGE_SIZE;
    return emqStats.slice(start, start + PAGE_SIZE);
  }, [emqStats, emqPage]);

  const paginatedEvents = useMemo(() => {
    const start = (eventsPage - 1) * PAGE_SIZE;
    return events.slice(start, start + PAGE_SIZE);
  }, [events, eventsPage]);

  const kpis = [
    { label: "Totalt sendt", value: totalSent.toLocaleString("nb-NO"), icon: Send, color: "text-[#D4AF37]" },
    { label: "Suksessrate", value: `${overallSuccessRate.toFixed(1)}%`, icon: CheckCircle, color: "text-green-500" },
    { label: "Snitt EMQ", value: avgEmq.toFixed(1), icon: BarChart3, color: "text-blue-500" },
    { label: "Forsinkede", value: delayedCount.toString(), icon: Clock, color: "text-orange-500" },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-tracking-tab">
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-6">Facebook-sporing</h2>

      <div className="bg-stone-50 border border-stone-200 rounded-lg p-4 mb-8 flex items-start gap-3" data-testid="panel-utm-legend">
        <Info size={20} className="text-[#D4AF37] mt-0.5 shrink-0" />
        <div className="text-sm text-stone-600 leading-relaxed">
          <span className="font-semibold text-stone-700">UTM-parametere</span> viser hvor besøkende kommer fra.{" "}
          <span className="font-medium text-stone-700">Kilde</span> (source) = plattform,{" "}
          <span className="font-medium text-stone-700">Medium</span> = type trafikk (betalt/organisk),{" "}
          <span className="font-medium text-stone-700">Kampanje</span> = spesifikk kampanje.
          Klikk på en rad for å se fullstendige detaljer.
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.05 }}
              className="bg-white rounded-xl p-5 shadow-sm"
              data-testid={`card-kpi-${kpi.label.toLowerCase().replace(/\s/g, "-")}`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">{kpi.label}</span>
                <Icon size={18} className={kpi.color} />
              </div>
              <p className="text-2xl font-bold text-[#1C1C1C]">{kpi.value}</p>
            </motion.div>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-3 mb-6">
        <Button
          onClick={() => aiMutation.mutateAsync()}
          disabled={aiMutation.isPending}
          className="bg-[#D4AF37] hover:bg-[#B8962E] text-black font-medium"
          data-testid="button-generate-tracking-insights"
        >
          <Sparkles size={16} className="mr-2" />
          {aiMutation.isPending ? "Genererer..." : "Generer sporingsanalyse"}
        </Button>
      </div>

      {aiAnalysis && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[#1a1500]/50 border border-[#D4AF37]/30 rounded-lg p-4 mb-6"
          data-testid="panel-ai-tracking-insights"
        >
          <div className="flex items-center gap-2 mb-3">
            <Sparkles size={18} className="text-[#D4AF37]" />
            <h3 className="font-medium text-[#D4AF37] text-sm">AI Sporingsanalyse</h3>
          </div>
          <div className="max-h-[500px] overflow-y-auto [&_h3]:text-stone-200 [&_h4]:text-stone-200 [&_h5]:text-stone-300 [&_p]:text-stone-300 [&_li]:text-stone-300 [&_strong]:text-stone-100 [&_span.w-1]:bg-[#D4AF37]">
            <AiMarkdown content={aiAnalysis} />
          </div>
        </motion.div>
      )}

      <div className="bg-white rounded-xl p-6 shadow-sm mb-8" data-testid="panel-emq-score">
        <h3 className="font-medium text-[#1C1C1C] mb-6 text-sm flex items-center gap-2">
          <BarChart3 size={18} className="text-[#D4AF37]" />
          EMQ Score
        </h3>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Hendelse</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Antall</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Snitt parametere</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Suksessrate</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">EMQ</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider pl-4">Dekning</th>
              </tr>
            </thead>
            <tbody>
              {paginatedEmqStats.map((stat) => {
                const emqScore = Math.min((stat.avgParams / 13) * 10, 10);
                const coveragePct = (stat.avgParams / 13) * 100;
                const isExpanded = expandedEmqName === stat.eventName;
                return (
                  <tr key={stat.eventName} className="contents" data-testid={`row-emq-${stat.eventName}`}>
                    <td colSpan={6} className="p-0">
                      <table className="w-full">
                        <tbody>
                          <tr
                            className="border-b border-stone-50 hover:bg-stone-50 transition-colors cursor-pointer"
                            onClick={() => setExpandedEmqName(isExpanded ? null : stat.eventName)}
                          >
                            <td className="py-3 font-medium text-stone-800">
                              <div className="flex items-center gap-1.5">
                                <ChevronDown
                                  size={14}
                                  className={`text-stone-400 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                                />
                                {stat.eventName}
                              </div>
                            </td>
                            <td className="py-3 text-right text-stone-700 tabular-nums">{stat.count.toLocaleString("nb-NO")}</td>
                            <td className="py-3 text-right text-stone-700 tabular-nums">{stat.avgParams.toFixed(1)}</td>
                            <td className="py-3 text-right">
                              <span className={`font-semibold tabular-nums ${
                                stat.successRate >= 95 ? "text-green-600" : stat.successRate >= 80 ? "text-yellow-600" : "text-red-600"
                              }`}>{stat.successRate.toFixed(1)}%</span>
                            </td>
                            <td className="py-3 text-center">
                              <span className={`text-lg font-bold tabular-nums ${getEmqColor(emqScore)}`}>
                                {emqScore.toFixed(1)}
                              </span>
                            </td>
                            <td className="py-3 pl-4">
                              <div className="w-32 h-3 bg-stone-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${getEmqBg(emqScore)}`}
                                  style={{ width: `${Math.min(coveragePct, 100)}%` }}
                                />
                              </div>
                            </td>
                          </tr>
                          <AnimatePresence>
                            {isExpanded && (
                              <tr>
                                <td colSpan={6} className="p-0">
                                  <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: "auto" }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={{ duration: 0.2 }}
                                    className="overflow-hidden"
                                  >
                                    <div className="bg-stone-50 border border-stone-200 rounded-lg mx-2 mb-3 p-4" data-testid={`detail-emq-${stat.eventName}`}>
                                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                                        <div>
                                          <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Hendelsesnavn</span>
                                          <span className="text-stone-800 font-medium">{stat.eventName}</span>
                                        </div>
                                        <div>
                                          <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Totalt sendt</span>
                                          <span className="text-stone-800 font-medium">{stat.count.toLocaleString("nb-NO")}</span>
                                        </div>
                                        <div>
                                          <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">Snitt parametere</span>
                                          <span className="text-stone-800 font-medium">{stat.avgParams.toFixed(1)} av 13</span>
                                        </div>
                                        <div>
                                          <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">EMQ Score</span>
                                          <span className={`font-bold ${getEmqColor(emqScore)}`}>{emqScore.toFixed(1)} / 10</span>
                                        </div>
                                      </div>
                                    </div>
                                  </motion.div>
                                </td>
                              </tr>
                            )}
                          </AnimatePresence>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                );
              })}
              {emqStats.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-stone-400">
                    Ingen EMQ-data tilgjengelig
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <PaginationControls
          currentPage={emqPage}
          totalItems={emqStats.length}
          pageSize={PAGE_SIZE}
          onPageChange={setEmqPage}
        />
      </div>

      <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="panel-fb-events">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-6">
          <h3 className="font-medium text-[#1C1C1C] text-sm flex items-center gap-2">
            <Activity size={18} className="text-[#D4AF37]" />
            Facebook-hendelser
          </h3>
          <div className="flex items-center gap-3">
            <Select value={eventFilter} onValueChange={(v) => { setEventFilter(v); setEventsPage(1); }}>
              <SelectTrigger className="w-[160px]" data-testid="select-event-name">
                <SelectValue placeholder="Hendelse" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Alle hendelser</SelectItem>
                {eventNameOptions.map((name) => (
                  <SelectItem key={name} value={name}>{name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={successFilter} onValueChange={(v) => { setSuccessFilter(v); setEventsPage(1); }}>
              <SelectTrigger className="w-[130px]" data-testid="select-success-filter">
                <SelectValue placeholder="Resultat" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Alle</SelectItem>
                <SelectItem value="true">Suksess</SelectItem>
                <SelectItem value="false">Feilet</SelectItem>
              </SelectContent>
            </Select>
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger className="w-[100px]" data-testid="select-days-filter">
                <SelectValue placeholder="Dager" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">1 dag</SelectItem>
                <SelectItem value="7">7 dager</SelectItem>
                <SelectItem value="14">14 dager</SelectItem>
                <SelectItem value="30">30 dager</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Hendelse</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">EventID</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">URL</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Parametere</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Resultat</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Forsinkelse</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Tidspunkt</th>
              </tr>
            </thead>
            <tbody>
              {paginatedEvents.map((evt) => {
                const isExpanded = expandedEventId === evt.id;
                return (
                  <tr key={evt.id} className="contents" data-testid={`row-event-${evt.id}`}>
                    <td colSpan={7} className="p-0">
                      <table className="w-full">
                        <tbody>
                          <tr
                            className="border-b border-stone-50 hover:bg-stone-50 transition-colors cursor-pointer"
                            onClick={() => setExpandedEventId(isExpanded ? null : evt.id)}
                          >
                            <td className="py-3 font-medium text-stone-800">
                              <div className="flex items-center gap-1.5">
                                <ChevronDown
                                  size={14}
                                  className={`text-stone-400 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                                />
                                {evt.eventName || "—"}
                              </div>
                            </td>
                            <td className="py-3 text-stone-500 font-mono text-xs" title={evt.eventId || ""}>
                              {evt.eventId ? evt.eventId.slice(0, 12) + "…" : "—"}
                            </td>
                            <td className="py-3 text-stone-600 text-xs" title={evt.eventSourceUrl || ""}>
                              {shortenUrl(evt.eventSourceUrl)}
                            </td>
                            <td className="py-3">
                              <div className="flex items-center justify-center gap-0.5 flex-wrap">
                                {paramLabels.map((p) => {
                                  const hasParam = evt[p.key as keyof typeof evt];
                                  return (
                                    <span
                                      key={p.key}
                                      title={p.fullName}
                                      className={`w-4 h-4 rounded-sm flex items-center justify-center text-[8px] font-bold ${
                                        hasParam ? "bg-green-100 text-green-600" : "bg-stone-100 text-stone-300"
                                      }`}
                                      data-testid={`param-${p.key}-${evt.id}`}
                                    >
                                      {hasParam ? "✓" : "·"}
                                    </span>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="py-3 text-center">
                              {evt.success ? (
                                <CheckCircle size={16} className="text-green-500 mx-auto" />
                              ) : (
                                <XCircle size={16} className="text-red-500 mx-auto" />
                              )}
                            </td>
                            <td className="py-3 text-center">
                              {evt.isDelayed ? (
                                <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-700">Forsinket</span>
                              ) : (
                                <span className="text-stone-400 text-xs">Sanntid</span>
                              )}
                            </td>
                            <td className="py-3 text-stone-500 text-xs">{formatDateTime(evt.createdAt)}</td>
                          </tr>
                          <AnimatePresence>
                            {isExpanded && (
                              <tr>
                                <td colSpan={7} className="p-0">
                                  <EventDetailPanel evt={evt} onClose={() => setExpandedEventId(null)} />
                                </td>
                              </tr>
                            )}
                          </AnimatePresence>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                );
              })}
              {events.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-stone-400">
                    Ingen hendelser funnet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <PaginationControls
          currentPage={eventsPage}
          totalItems={events.length}
          pageSize={PAGE_SIZE}
          onPageChange={setEventsPage}
        />
      </div>
    </motion.div>
  );
}
