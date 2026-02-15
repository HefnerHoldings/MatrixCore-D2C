import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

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

const paramLabels: { key: string; label: string }[] = [
  { key: "hasEmail", label: "Em" },
  { key: "hasPhone", label: "Ph" },
  { key: "hasFirstName", label: "FN" },
  { key: "hasLastName", label: "LN" },
  { key: "hasExternalId", label: "ID" },
  { key: "hasFbp", label: "Fbp" },
  { key: "hasFbc", label: "Fbc" },
  { key: "hasIp", label: "IP" },
  { key: "hasUserAgent", label: "UA" },
  { key: "hasCity", label: "By" },
  { key: "hasZip", label: "Zip" },
  { key: "hasCountry", label: "Land" },
  { key: "hasContents", label: "Inh" },
];

const eventNameOptions = ["PageView", "ViewContent", "InitiateCheckout", "Purchase", "AddToCart", "Lead"];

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

export function TrackingTab() {
  const [days, setDays] = useState("7");
  const [eventFilter, setEventFilter] = useState("all");
  const [successFilter, setSuccessFilter] = useState("all");
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);

  const aiMutation = useMutation({
    mutationFn: () =>
      fetch("/api/admin/ai/attribution-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      }).then((r) => r.json()),
    onSuccess: (data) => {
      setAiAnalysis(data.analysis);
    },
  });

  const { data: emqStats = [] } = useQuery<EmqStat[]>({
    queryKey: ["admin-fb-emq", days],
    queryFn: () => fetch(`/api/admin/fb/emq?days=${days}`).then((r) => r.json()),
  });

  const { data: events = [] } = useQuery<FbEventLog[]>({
    queryKey: ["admin-fb-events", eventFilter, successFilter, days],
    queryFn: () => {
      const params = new URLSearchParams({ limit: "100", days });
      if (eventFilter !== "all") params.set("eventName", eventFilter);
      if (successFilter !== "all") params.set("success", successFilter);
      return fetch(`/api/admin/fb/events?${params}`).then((r) => r.json());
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

  const kpis = [
    { label: "Totalt sendt", value: totalSent.toLocaleString("nb-NO"), icon: Send, color: "text-[#D4AF37]" },
    { label: "Suksessrate", value: `${overallSuccessRate.toFixed(1)}%`, icon: CheckCircle, color: "text-green-500" },
    { label: "Snitt EMQ", value: avgEmq.toFixed(1), icon: BarChart3, color: "text-blue-500" },
    { label: "Forsinkede", value: delayedCount.toString(), icon: Clock, color: "text-orange-500" },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-tracking-tab">
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Facebook-sporing</h2>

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
          <div className="text-stone-300 text-sm whitespace-pre-wrap">{aiAnalysis}</div>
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
              {emqStats.map((stat) => {
                const emqScore = Math.min((stat.avgParams / 13) * 10, 10);
                const coveragePct = (stat.avgParams / 13) * 100;
                return (
                  <tr key={stat.eventName} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-emq-${stat.eventName}`}>
                    <td className="py-3 font-medium text-stone-800">{stat.eventName}</td>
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
      </div>

      <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="panel-fb-events">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-6">
          <h3 className="font-medium text-[#1C1C1C] text-sm flex items-center gap-2">
            <Activity size={18} className="text-[#D4AF37]" />
            Facebook-hendelser
          </h3>
          <div className="flex items-center gap-3">
            <Select value={eventFilter} onValueChange={setEventFilter}>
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
            <Select value={successFilter} onValueChange={setSuccessFilter}>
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
              {events.map((evt) => (
                <tr key={evt.id} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-event-${evt.id}`}>
                  <td className="py-3 font-medium text-stone-800">{evt.eventName || "—"}</td>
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
                            title={p.label}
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
              ))}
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
      </div>
    </motion.div>
  );
}
