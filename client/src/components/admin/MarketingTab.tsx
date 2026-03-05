import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";
import { format, subDays } from "date-fns";
import { nb } from "date-fns/locale";
import {
  TrendingUp,
  DollarSign,
  MousePointerClick,
  Target,
  Plus,
  CalendarIcon,
  Megaphone,
  Loader2,
  Copy,
  Check,
  Key,
  Webhook,
  ChevronDown,
  ChevronRight,
  Trash2,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Zap,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fmt, fmtCurrency } from "./dashboard-charts";
import { PlatformConnectionsSection, SearchTermsSection, AdPerformanceSection, ConversionTrackingSection, TrackingHealthSection } from "./AdPlatformSection";

interface PlatformSpend {
  platform: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  reach: number;
  cpc: number;
  ctr: number;
}

interface Campaign {
  platform: string;
  campaignId: string | null;
  campaignName: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  cpc: number;
  ctr: number;
}

interface DailySpend {
  date: string;
  platform: string;
  spend: number;
  clicks: number;
  impressions: number;
}

interface AdSpendData {
  byPlatform: PlatformSpend[];
  campaigns: Campaign[];
  daily: DailySpend[];
}

interface ComparisonStats {
  current: { revenue: number; orders: number };
  previous: { revenue: number; orders: number };
}

interface WebhookKey {
  id: string;
  label: string;
  keyPrefix: string;
  platform: string | null;
  isActive: boolean;
  lastUsedAt: string | null;
  requestCount: number;
  createdAt: string;
}

interface SyncLogEntry {
  id: string;
  keyId: string | null;
  platform: string;
  entriesImported: number;
  entriesUpdated: number;
  entriesErrored: number;
  errorDetails: string[] | null;
  ipAddress: string | null;
  createdAt: string;
}

interface PlatformConnection {
  id: string;
  platform: string;
  status: string;
  lastSyncAt: string | null;
  syncError: string | null;
}

function platformLabel(p: string): string {
  const labels: Record<string, string> = {
    meta: "Meta Ads",
    google: "Google Ads",
    tiktok: "TikTok Ads",
    snapchat: "Snapchat Ads",
    pinterest: "Pinterest Ads",
    linkedin: "LinkedIn Ads",
    twitter: "Twitter/X Ads",
  };
  return labels[p] || p;
}

function platformColor(p: string): string {
  const colors: Record<string, string> = {
    meta: "bg-blue-500",
    google: "bg-red-500",
    tiktok: "bg-stone-800",
    snapchat: "bg-yellow-500",
    pinterest: "bg-red-600",
    linkedin: "bg-blue-700",
    twitter: "bg-sky-500",
  };
  return colors[p] || "bg-stone-400";
}

function platformTextColor(p: string): string {
  const colors: Record<string, string> = {
    meta: "text-blue-600",
    google: "text-red-600",
    tiktok: "text-stone-800",
    snapchat: "text-yellow-600",
    pinterest: "text-red-700",
    linkedin: "text-blue-800",
    twitter: "text-sky-600",
  };
  return colors[p] || "text-stone-500";
}

export function MarketingTab() {
  const [days, setDays] = useState(30);
  const [dateRange, setDateRange] = useState<{ from?: Date; to?: Date }>({});
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [showAddSpend, setShowAddSpend] = useState(false);
  const [showIntegration, setShowIntegration] = useState(false);
  const queryClient = useQueryClient();

  const queryParams = useMemo(() => {
    if (dateRange.from && dateRange.to) {
      return `from=${format(dateRange.from, "yyyy-MM-dd")}&to=${format(dateRange.to, "yyyy-MM-dd")}`;
    }
    return `days=${days}`;
  }, [days, dateRange]);

  const periodLabel = useMemo(() => {
    if (dateRange.from && dateRange.to) {
      return `${format(dateRange.from, "d. MMM", { locale: nb })} – ${format(dateRange.to, "d. MMM yyyy", { locale: nb })}`;
    }
    return `Siste ${days} dager`;
  }, [days, dateRange]);

  const handlePreset = (d: number) => {
    setDays(d);
    setDateRange({});
  };

  const handleDateSelect = (range: { from?: Date; to?: Date } | undefined) => {
    if (range?.from && range?.to) {
      setDateRange(range);
      setCalendarOpen(false);
    } else if (range?.from) {
      setDateRange({ from: range.from });
    }
  };

  const { data: adSpend, isLoading, error } = useQuery<AdSpendData>({
    queryKey: ["marketing-ad-spend", queryParams],
    queryFn: () => apiRequest<AdSpendData>(`/api/marketing/ad-spend?${queryParams}`),
  });

  const { data: comparison } = useQuery<ComparisonStats>({
    queryKey: ["dashboard-comparison", queryParams],
    queryFn: () => apiRequest<ComparisonStats>(`/api/analytics/comparison?${queryParams}`),
  });

  const addSpendMutation = useMutation({
    mutationFn: (data: any) => apiRequest("/api/marketing/ad-spend", {
      method: "POST",
      body: JSON.stringify(data),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["marketing-ad-spend"] });
      setShowAddSpend(false);
    },
  });

  const totalSpend = adSpend?.byPlatform.reduce((s, p) => s + p.spend, 0) || 0;
  const totalClicks = adSpend?.byPlatform.reduce((s, p) => s + p.clicks, 0) || 0;
  const totalImpressions = adSpend?.byPlatform.reduce((s, p) => s + p.impressions, 0) || 0;
  const totalAdConversions = adSpend?.byPlatform.reduce((s, p) => s + p.conversions, 0) || 0;
  const revenue = comparison?.current.revenue || 0;

  const roas = totalSpend > 0 ? Math.round((revenue / totalSpend) * 100) / 100 : 0;
  const cpa = totalAdConversions > 0 ? Math.round(totalSpend / totalAdConversions) : 0;
  const avgCpc = totalClicks > 0 ? Math.round(totalSpend / totalClicks) : 0;
  const avgCtr = totalImpressions > 0 ? Math.round((totalClicks / totalImpressions) * 10000) / 100 : 0;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6" data-testid="marketing-period-selector">
        <div>
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">Markedsføring</h2>
          <p className="text-xs text-stone-500 mt-0.5">{periodLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowIntegration(!showIntegration)} className="border-stone-300 text-stone-700 hover:bg-stone-100 h-9 px-4" data-testid="button-toggle-integration">
            <Webhook className="w-4 h-4 mr-1.5" />
            Automatisk import
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowAddSpend(!showAddSpend)} className="border-stone-300 text-stone-700 hover:bg-stone-100 h-9 px-4" data-testid="button-add-spend">
            <Plus className="w-4 h-4 mr-1.5" />
            Legg til kostnad
          </Button>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className={`h-9 px-3 border-stone-300 text-xs ${dateRange.from ? "text-stone-900" : "text-stone-500"}`} data-testid="button-marketing-date-picker">
                <CalendarIcon className="w-4 h-4 mr-1.5" />
                {dateRange.from && dateRange.to
                  ? `${format(dateRange.from, "d. MMM", { locale: nb })} – ${format(dateRange.to, "d. MMM", { locale: nb })}`
                  : "Velg periode"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <Calendar
                mode="range"
                selected={dateRange.from ? { from: dateRange.from, to: dateRange.to } : undefined}
                onSelect={handleDateSelect}
                numberOfMonths={2}
                disabled={{ after: new Date() }}
              />
            </PopoverContent>
          </Popover>
          <div className="flex items-center gap-0.5 bg-stone-100 p-0.5 border border-stone-200 h-9">
            {[
              { value: 7, label: "7d" },
              { value: 30, label: "30d" },
              { value: 90, label: "90d" },
            ].map((opt) => (
              <button
                key={opt.value}
                onClick={() => handlePreset(opt.value)}
                className={`px-3.5 py-1.5 text-xs font-medium transition-all ${
                  !dateRange.from && days === opt.value
                    ? "bg-white text-stone-900 border border-stone-200"
                    : "text-stone-500 hover:text-stone-700"
                }`}
                data-testid={`button-marketing-period-${opt.value}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {showIntegration && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <WebhookIntegrationPanel />
          </motion.div>
        )}
      </AnimatePresence>

      {showAddSpend && <AddSpendForm onSubmit={(data) => addSpendMutation.mutate(data)} onCancel={() => setShowAddSpend(false)} isPending={addSpendMutation.isPending} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-stone-200 border-y border-stone-200" data-testid="panel-marketing-kpis">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="bg-white p-5" data-testid="card-kpi-roas">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-emerald-50 flex items-center justify-center">
              <TrendingUp size={15} className="text-emerald-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none">
            {roas}<span className="text-sm font-medium text-stone-500">x</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-2">ROAS</p>
          <p className="text-[10px] text-stone-500">{fmtCurrency(revenue)} omsetning / {fmtCurrency(totalSpend)} kostnad</p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="bg-white p-5" data-testid="card-kpi-cpa">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-amber-50 flex items-center justify-center">
              <Target size={15} className="text-[#D4AF37]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none">
            {fmtCurrency(cpa)} <span className="text-sm font-medium text-stone-500">kr</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-2">CPA (kostnad per konvertering)</p>
          <p className="text-[10px] text-stone-500">{totalAdConversions} konverteringer</p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="bg-white p-5" data-testid="card-kpi-total-spend">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-red-50 flex items-center justify-center">
              <DollarSign size={15} className="text-red-500" />
            </div>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none">
            {fmtCurrency(totalSpend)} <span className="text-sm font-medium text-stone-500">kr</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-2">Total annonsekostnad</p>
          <p className="text-[10px] text-stone-500">{fmt(totalImpressions)} visninger</p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="bg-white p-5" data-testid="card-kpi-clicks">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-stone-100 flex items-center justify-center">
              <MousePointerClick size={15} className="text-stone-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none">
            {fmt(totalClicks)}
          </p>
          <p className="text-[11px] text-stone-500 mt-2">Klikk &middot; {avgCtr}% CTR</p>
          <p className="text-[10px] text-stone-500">Snitt {formatCurrency(avgCpc)} per klikk</p>
        </motion.div>
      </div>

      {error && <p className="text-sm text-red-500 text-center py-4">Kunne ikke laste data</p>}

      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 animate-spin text-stone-500" />
        </div>
      ) : (
        <>
          {adSpend && adSpend.byPlatform.length > 0 ? (
            <>
              <div className="pt-8 pb-6 border-b border-stone-200">
                <h3 className="text-sm font-semibold text-stone-900 mb-4">Kostnad per plattform</h3>
                <div className="space-y-3">
                  {adSpend.byPlatform.map((p) => {
                    const pctOfTotal = totalSpend > 0 ? (p.spend / totalSpend) * 100 : 0;
                    const pRoas = p.spend > 0 ? Math.round((revenue * (p.conversions / Math.max(totalAdConversions, 1))) / p.spend * 100) / 100 : 0;
                    return (
                      <div key={p.platform} className="flex items-center gap-3" data-testid={`row-platform-${p.platform}`}>
                        <div className="flex items-center gap-2 w-32 flex-shrink-0">
                          <span className={`w-2.5 h-2.5 ${platformColor(p.platform)}`} />
                          <span className="text-[13px] font-medium text-stone-700">{platformLabel(p.platform)}</span>
                        </div>
                        <div className="flex-1 h-6 bg-stone-100 overflow-hidden relative">
                          <div className={`h-full ${platformColor(p.platform)} opacity-20`} style={{ width: `${pctOfTotal}%` }} />
                          <span className="absolute inset-0 flex items-center px-2 text-[11px] text-stone-600 font-medium">
                            {fmtCurrency(p.spend)} kr &middot; {fmt(p.clicks)} klikk &middot; {p.ctr}% CTR &middot; ROAS {pRoas}x
                          </span>
                        </div>
                        <span className="text-[11px] text-stone-500 w-12 text-right tabular-nums">{Math.round(pctOfTotal)}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {adSpend.campaigns.length > 0 && (
                <div className="pt-8 pb-6 border-b border-stone-200">
                  <h3 className="text-sm font-semibold text-stone-900 mb-4">Kampanjer</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[12px]">
                      <thead>
                        <tr className="text-stone-500 border-b border-stone-100">
                          <th className="text-left py-2 font-medium">Kampanje</th>
                          <th className="text-left py-2 font-medium">Plattform</th>
                          <th className="text-right py-2 font-medium">Kostnad</th>
                          <th className="text-right py-2 font-medium">Klikk</th>
                          <th className="text-right py-2 font-medium">CTR</th>
                          <th className="text-right py-2 font-medium">CPC</th>
                          <th className="text-right py-2 font-medium">Konv.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adSpend.campaigns.map((c, i) => (
                          <tr key={i} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`row-campaign-${i}`}>
                            <td className="py-2.5 text-stone-700 font-medium max-w-[200px] truncate">{c.campaignName}</td>
                            <td className="py-2.5">
                              <span className="flex items-center gap-1.5">
                                <span className={`w-1.5 h-1.5 ${platformColor(c.platform)}`} />
                                <span className="text-stone-500">{platformLabel(c.platform)}</span>
                              </span>
                            </td>
                            <td className="py-2.5 text-right text-stone-700 tabular-nums">{fmtCurrency(c.spend)} kr</td>
                            <td className="py-2.5 text-right text-stone-500 tabular-nums">{fmt(c.clicks)}</td>
                            <td className="py-2.5 text-right text-stone-500 tabular-nums">{c.ctr}%</td>
                            <td className="py-2.5 text-right text-stone-500 tabular-nums">{formatCurrency(c.cpc)}</td>
                            <td className="py-2.5 text-right text-stone-700 tabular-nums font-medium">{c.conversions}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {adSpend.daily.length > 0 && (
                <div className="pt-8 pb-6">
                  <h3 className="text-sm font-semibold text-stone-900 mb-4">Daglig annonsekostnad</h3>
                  <DailySpendChart data={adSpend.daily} />
                </div>
              )}

              <div className="pt-6 border-t border-stone-200">
                <TrackingHealthSection />
              </div>

              <div className="pt-6 border-t border-stone-200">
                <PlatformConnectionsSection />
              </div>

              <div className="pt-6 border-t border-stone-200">
                <AdPerformanceSection />
              </div>

              <div className="pt-6 border-t border-stone-200">
                <SearchTermsSection />
              </div>
            </>
          ) : (
            <div data-testid="empty-marketing">
              <div className="mb-6">
                <PlatformConnectionsSection />
              </div>
              <div className="py-12 text-center">
              <div className="w-12 h-12 bg-stone-100 flex items-center justify-center mx-auto mb-4">
                <Megaphone size={20} className="text-stone-500" />
              </div>
              <h3 className="text-sm font-semibold text-stone-700 mb-1">Ingen annonsedata</h3>
              <p className="text-[12px] text-stone-500 max-w-sm mx-auto mb-4">
                Koble til Google Ads eller Meta Ads ovenfor, eller legg til kostnader manuelt.
              </p>
              <div className="flex items-center justify-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setShowAddSpend(true)} data-testid="button-add-spend-empty">
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Legg til kostnad
                </Button>
                <Button variant="outline" size="sm" onClick={() => setShowIntegration(true)} data-testid="button-integration-empty">
                  <Webhook className="w-3.5 h-3.5 mr-1" />
                  Sett opp import
                </Button>
              </div>
              </div>
            </div>
          )}
        </>
      )}
    </motion.div>
  );
}

function WebhookIntegrationPanel() {
  const [activeSection, setActiveSection] = useState<string>("status");
  const [showNewKeyForm, setShowNewKeyForm] = useState(false);
  const [newKeyLabel, setNewKeyLabel] = useState("");
  const [newKeyPlatform, setNewKeyPlatform] = useState("all");
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [expandedGuide, setExpandedGuide] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const webhookUrl = `${window.location.origin}/api/webhooks/ad-spend`;

  const { data: keys } = useQuery<WebhookKey[]>({
    queryKey: ["marketing-webhook-keys"],
    queryFn: () => apiRequest<WebhookKey[]>("/api/marketing/webhook-keys"),
  });

  const { data: connections } = useQuery<PlatformConnection[]>({
    queryKey: ["marketing-connections"],
    queryFn: () => apiRequest<PlatformConnection[]>("/api/marketing/connections"),
  });

  const { data: syncLogs } = useQuery<SyncLogEntry[]>({
    queryKey: ["marketing-webhook-log"],
    queryFn: () => apiRequest<SyncLogEntry[]>("/api/marketing/webhook-log"),
  });

  const createKeyMutation = useMutation({
    mutationFn: (data: { label: string; platform: string }) =>
      apiRequest<{ apiKey: string }>("/api/marketing/webhook-keys", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: (data: any) => {
      setGeneratedKey(data.apiKey);
      setShowNewKeyForm(false);
      setNewKeyLabel("");
      queryClient.invalidateQueries({ queryKey: ["marketing-webhook-keys"] });
    },
  });

  const deleteKeyMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/marketing/webhook-keys/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["marketing-webhook-keys"] });
    },
  });

  const testMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/marketing/test-webhook", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["marketing-webhook-log"] });
      queryClient.invalidateQueries({ queryKey: ["marketing-ad-spend"] });
    },
  });

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  };

  const activeKeys = keys?.filter(k => k.isActive) || [];
  const inactiveKeys = keys?.filter(k => !k.isActive) || [];

  const tabs = [
    { id: "status", label: "Plattformstatus" },
    { id: "keys", label: "API-nøkler" },
    { id: "guide", label: "Oppsettguide" },
    { id: "log", label: "Sync-logg" },
  ];

  return (
    <div className="border border-stone-200 bg-white mb-6" data-testid="panel-webhook-integration">
      <div className="border-b border-stone-200 px-5 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Webhook size={16} className="text-[#D4AF37]" />
          <h3 className="text-sm font-semibold text-stone-900">Automatisk import via Make.com / Zapier</h3>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => testMutation.mutate()}
            disabled={testMutation.isPending}
            className="text-xs h-7 border-stone-300 text-stone-600"
            data-testid="button-test-webhook"
          >
            {testMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Zap className="w-3 h-3 mr-1" />}
            Test webhook
          </Button>
        </div>
      </div>

      <div className="flex border-b border-stone-200">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveSection(tab.id)}
            className={`px-4 py-2 text-xs font-medium border-b-2 transition-colors ${
              activeSection === tab.id
                ? "border-[#D4AF37] text-stone-900"
                : "border-transparent text-stone-500 hover:text-stone-700"
            }`}
            data-testid={`tab-integration-${tab.id}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="p-5">
        {activeSection === "status" && (
          <PlatformStatusSection connections={connections || []} />
        )}

        {activeSection === "keys" && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3 bg-stone-50 border border-stone-200">
              <div className="flex-1">
                <p className="text-xs text-stone-500 mb-0.5">Webhook-URL</p>
                <code className="text-xs text-stone-800 font-mono break-all">{webhookUrl}</code>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => copyToClipboard(webhookUrl, "url")}
                className="h-7 text-xs"
                data-testid="button-copy-webhook-url"
              >
                {copied === "url" ? <Check className="w-3 h-3 text-green-600" /> : <Copy className="w-3 h-3" />}
              </Button>
            </div>

            {generatedKey && (
              <div className="p-3 bg-amber-50 border border-amber-200">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
                  <div className="flex-1">
                    <p className="text-xs font-medium text-amber-800 mb-1">Ny API-nøkkel opprettet</p>
                    <p className="text-[11px] text-amber-700 mb-2">Denne nøkkelen vises kun én gang. Kopier den nå og lagre den trygt.</p>
                    <div className="flex items-center gap-2 bg-white p-2 border border-amber-300">
                      <code className="text-xs font-mono text-stone-800 flex-1 break-all">{generatedKey}</code>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => copyToClipboard(generatedKey, "key")}
                        className="h-6 text-xs"
                        data-testid="button-copy-new-key"
                      >
                        {copied === "key" ? <Check className="w-3 h-3 text-green-600" /> : <Copy className="w-3 h-3" />}
                      </Button>
                    </div>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setGeneratedKey(null)}
                  className="mt-2 text-xs text-amber-700"
                >
                  Lukk
                </Button>
              </div>
            )}

            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-stone-700">Aktive API-nøkler ({activeKeys.length})</h4>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowNewKeyForm(!showNewKeyForm)}
                className="text-xs h-7 border-stone-300"
                data-testid="button-new-api-key"
              >
                <Key className="w-3 h-3 mr-1" />
                Ny nøkkel
              </Button>
            </div>

            {showNewKeyForm && (
              <div className="p-3 bg-stone-50 border border-stone-200 space-y-3">
                <div>
                  <label className="text-[11px] text-stone-500 block mb-1">Navn / beskrivelse</label>
                  <input
                    type="text"
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                    placeholder="F.eks. Make.com produksjon"
                    className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                    data-testid="input-key-label"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-stone-500 block mb-1">Plattform (valgfritt)</label>
                  <select
                    value={newKeyPlatform}
                    onChange={(e) => setNewKeyPlatform(e.target.value)}
                    className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                    data-testid="select-key-platform"
                  >
                    <option value="all">Alle plattformer</option>
                    <option value="meta">Meta Ads</option>
                    <option value="google">Google Ads</option>
                    <option value="tiktok">TikTok Ads</option>
                    <option value="snapchat">Snapchat Ads</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => createKeyMutation.mutate({ label: newKeyLabel, platform: newKeyPlatform })}
                    disabled={!newKeyLabel.trim() || createKeyMutation.isPending}
                    className="text-xs bg-stone-900 text-white hover:bg-stone-800"
                    data-testid="button-create-key"
                  >
                    {createKeyMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null}
                    Opprett
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowNewKeyForm(false)}
                    className="text-xs"
                  >
                    Avbryt
                  </Button>
                </div>
              </div>
            )}

            {activeKeys.length === 0 && !showNewKeyForm && (
              <p className="text-xs text-stone-500 py-4 text-center">Ingen aktive API-nøkler. Opprett en for å starte automatisk import.</p>
            )}

            {activeKeys.map(k => (
              <div key={k.id} className="flex items-center gap-3 p-3 border border-stone-200 bg-white" data-testid={`row-key-${k.id}`}>
                <Key className="w-4 h-4 text-stone-500 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-stone-700">{k.label}</span>
                    <code className="text-[10px] text-stone-500 font-mono">{k.keyPrefix}</code>
                  </div>
                  <div className="flex items-center gap-3 mt-0.5 text-[10px] text-stone-500">
                    <span>{k.requestCount} forespørsler</span>
                    {k.lastUsedAt && <span>Sist brukt: {format(new Date(k.lastUsedAt), "d. MMM HH:mm", { locale: nb })}</span>}
                    <span>Opprettet: {format(new Date(k.createdAt), "d. MMM yyyy", { locale: nb })}</span>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (confirm("Deaktiver denne API-nøkkelen?")) {
                      deleteKeyMutation.mutate(k.id);
                    }
                  }}
                  className="h-7 text-xs text-red-500 hover:text-red-700 hover:bg-red-50"
                  data-testid={`button-delete-key-${k.id}`}
                >
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {activeSection === "guide" && (
          <SetupGuideSection
            webhookUrl={webhookUrl}
            expandedGuide={expandedGuide}
            setExpandedGuide={setExpandedGuide}
            copyToClipboard={copyToClipboard}
            copied={copied}
          />
        )}

        {activeSection === "log" && (
          <SyncLogSection logs={syncLogs || []} />
        )}
      </div>
    </div>
  );
}

function PlatformStatusSection({ connections }: { connections: PlatformConnection[] }) {
  const platforms = ["meta", "google", "tiktok", "snapchat"];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {platforms.map(p => {
        const conn = connections.find(c => c.platform === p);
        const isConnected = conn?.status === "connected";
        const lastSync = conn?.lastSyncAt;

        return (
          <div
            key={p}
            className={`p-4 border ${isConnected ? "border-green-200 bg-green-50/50" : "border-stone-200 bg-stone-50"}`}
            data-testid={`card-platform-${p}`}
          >
            <div className="flex items-center gap-2 mb-2">
              <span className={`w-2.5 h-2.5 rounded-full ${isConnected ? "bg-green-500" : "bg-stone-300"}`} />
              <span className="text-xs font-medium text-stone-700">{platformLabel(p)}</span>
            </div>
            <div className="text-[10px] text-stone-500">
              {isConnected ? (
                <>
                  <div className="flex items-center gap-1 text-green-700">
                    <CheckCircle className="w-3 h-3" />
                    <span>Tilkoblet</span>
                  </div>
                  {lastSync && (
                    <p className="mt-1">Sist synkronisert: {format(new Date(lastSync), "d. MMM HH:mm", { locale: nb })}</p>
                  )}
                  {conn?.syncError && (
                    <p className="mt-1 text-amber-600 truncate" title={conn.syncError}>Advarsel: {conn.syncError}</p>
                  )}
                </>
              ) : (
                <div className="flex items-center gap-1 text-stone-500">
                  <Clock className="w-3 h-3" />
                  <span>Ikke tilkoblet</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SetupGuideSection({
  webhookUrl,
  expandedGuide,
  setExpandedGuide,
  copyToClipboard,
  copied,
}: {
  webhookUrl: string;
  expandedGuide: string | null;
  setExpandedGuide: (g: string | null) => void;
  copyToClipboard: (text: string, label: string) => void;
  copied: string | null;
}) {
  const guides: { platform: string; steps: string[]; payload: object }[] = [
    {
      platform: "meta",
      steps: [
        "Opprett en gratis konto på make.com",
        "Opprett et nytt scenario og legg til modulen \"Facebook Ads Campaign Management\"",
        "Velg handlingen \"Get Campaign Insights\"",
        "Logg inn med din Facebook-konto når Make ber om det (Make håndterer OAuth-tilgang automatisk)",
        "Velg din annonsekonto og sett perioden til \"yesterday\"",
        "Legg til en ny modul: \"HTTP\" → \"Make a request\"",
        "Sett metode til POST og lim inn webhook-URL-en din",
        "Under Headers, legg til: Authorization: Bearer <din-api-nøkkel>",
        "Under Body, velg JSON og map feltene fra Facebook-modulen (se eksempel-payload)",
        "Sett tidsplan til daglig, f.eks. kl. 02:00",
        "Aktiver scenarioet og kjør en test",
      ],
      payload: {
        platform: "meta",
        campaignId: "{{campaignId}}",
        campaignName: "{{campaignName}}",
        date: "{{dateStart}}",
        spend: "{{spend}}",
        impressions: "{{impressions}}",
        clicks: "{{clicks}}",
        conversions: "{{actions.offsite_conversion}}",
        reach: "{{reach}}",
      },
    },
    {
      platform: "google",
      steps: [
        "Opprett en gratis konto på make.com",
        "Opprett et nytt scenario og legg til modulen \"Google Ads\"",
        "Velg handlingen \"Search\" eller \"Get Campaign Performance\"",
        "Logg inn med din Google-konto (Make håndterer OAuth-tilgang)",
        "Velg din Google Ads-konto og ønsket datoperiode",
        "Legg til en ny modul: \"HTTP\" → \"Make a request\"",
        "Sett metode til POST og lim inn webhook-URL-en din",
        "Under Headers, legg til: Authorization: Bearer <din-api-nøkkel>",
        "Under Body, velg JSON og map feltene (se eksempel-payload)",
        "Sett tidsplan til daglig og aktiver",
      ],
      payload: {
        platform: "google",
        campaignId: "{{campaign.id}}",
        campaignName: "{{campaign.name}}",
        date: "{{segments.date}}",
        spend: "{{metrics.cost_micros / 1000000}}",
        impressions: "{{metrics.impressions}}",
        clicks: "{{metrics.clicks}}",
        conversions: "{{metrics.conversions}}",
      },
    },
    {
      platform: "tiktok",
      steps: [
        "Opprett en gratis konto på make.com",
        "Legg til modulen \"TikTok Ads\" i et nytt scenario",
        "Velg \"Get Campaign Report\" handlingen",
        "Logg inn med din TikTok-annonseringskonto",
        "Konfigurer datoperiode og metriker du ønsker",
        "Legg til HTTP-modul som sender data til webhook-URL-en",
        "Map feltene fra TikTok-modulen til vårt format",
        "Sett tidsplan og aktiver",
      ],
      payload: {
        platform: "tiktok",
        campaignId: "{{campaign_id}}",
        campaignName: "{{campaign_name}}",
        date: "{{stat_datetime}}",
        spend: "{{spend}}",
        impressions: "{{impressions}}",
        clicks: "{{clicks}}",
        conversions: "{{conversions}}",
      },
    },
    {
      platform: "snapchat",
      steps: [
        "Opprett en gratis konto på make.com",
        "Legg til modulen \"Snapchat Ads\" i et nytt scenario",
        "Velg rapporthandling og logg inn med din Snapchat-konto",
        "Konfigurer periode og velg ønskede metriker",
        "Legg til HTTP-modul med webhook-URL og API-nøkkel",
        "Map feltene til vårt format og sett daglig tidsplan",
      ],
      payload: {
        platform: "snapchat",
        campaignId: "{{campaign_id}}",
        campaignName: "{{campaign_name}}",
        date: "{{start_time}}",
        spend: "{{spend}}",
        impressions: "{{impressions}}",
        clicks: "{{swipes}}",
      },
    },
  ];

  return (
    <div className="space-y-3">
      <div className="p-3 bg-stone-50 border border-stone-200 flex items-start gap-2">
        <Info className="w-4 h-4 text-stone-600 mt-0.5 flex-shrink-0" />
        <div>
          <p className="text-xs font-medium text-stone-800">Slik fungerer automatisk import</p>
          <p className="text-[11px] text-stone-700 mt-0.5">
            Bruk Make.com (gratis, 1000 operasjoner/mnd) til å koble annonseplattformer.
            Make.com håndterer innlogging og henter data automatisk — du trenger ingen utviklerkonto.
            Data sendes til din webhook-URL og vises her i dashboardet.
          </p>
        </div>
      </div>

      {guides.map(guide => {
        const isExpanded = expandedGuide === guide.platform;
        return (
          <div key={guide.platform} className="border border-stone-200">
            <button
              onClick={() => setExpandedGuide(isExpanded ? null : guide.platform)}
              className="w-full flex items-center gap-3 px-4 py-3 hover:bg-stone-50 transition-colors"
              data-testid={`guide-toggle-${guide.platform}`}
            >
              <span className={`w-2.5 h-2.5 ${platformColor(guide.platform)}`} />
              <span className="text-xs font-medium text-stone-700 flex-1 text-left">
                {platformLabel(guide.platform)} — Oppsettguide for Make.com
              </span>
              {isExpanded ? <ChevronDown className="w-4 h-4 text-stone-500" /> : <ChevronRight className="w-4 h-4 text-stone-500" />}
            </button>

            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 space-y-3 border-t border-stone-100">
                    <ol className="space-y-2 mt-3">
                      {guide.steps.map((step, i) => (
                        <li key={i} className="flex gap-2 text-[11px] text-stone-600">
                          <span className="w-5 h-5 flex items-center justify-center bg-stone-100 text-stone-500 font-medium flex-shrink-0 text-[10px]">
                            {i + 1}
                          </span>
                          <span className="pt-0.5">{step}</span>
                        </li>
                      ))}
                    </ol>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[11px] font-medium text-stone-500">Eksempel-payload (JSON)</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copyToClipboard(JSON.stringify(guide.payload, null, 2), `payload-${guide.platform}`)}
                          className="h-6 text-[10px]"
                          data-testid={`button-copy-payload-${guide.platform}`}
                        >
                          {copied === `payload-${guide.platform}` ? (
                            <><Check className="w-3 h-3 text-green-600 mr-1" /> Kopiert</>
                          ) : (
                            <><Copy className="w-3 h-3 mr-1" /> Kopier</>
                          )}
                        </Button>
                      </div>
                      <pre className="bg-stone-900 text-stone-100 p-3 text-[10px] font-mono overflow-x-auto">
                        {JSON.stringify(guide.payload, null, 2)}
                      </pre>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <a
                        href="https://www.make.com/en/register"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#D4AF37] hover:text-[#C4A030] flex items-center gap-1"
                      >
                        Opprett Make.com-konto <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}

      <div className="p-3 bg-stone-50 border border-stone-200">
        <p className="text-[11px] text-stone-500">
          <strong>Batch-import:</strong> Du kan sende flere kampanjer samtidig ved å wrappe dem i et entries-array:
        </p>
        <pre className="bg-stone-900 text-stone-100 p-2 mt-2 text-[10px] font-mono overflow-x-auto">
{`{
  "entries": [
    { "platform": "meta", "campaignId": "123", ... },
    { "platform": "meta", "campaignId": "456", ... }
  ]
}`}
        </pre>
      </div>
    </div>
  );
}

function SyncLogSection({ logs }: { logs: SyncLogEntry[] }) {
  if (logs.length === 0) {
    return (
      <div className="text-center py-8">
        <Clock className="w-8 h-8 text-stone-500 mx-auto mb-2" />
        <p className="text-xs text-stone-500">Ingen sync-hendelser ennå</p>
        <p className="text-[10px] text-stone-500 mt-1">Data vises her når du begynner å importere fra Make.com</p>
      </div>
    );
  }

  return (
    <div className="space-y-0">
      <div className="overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-stone-500 border-b border-stone-100">
              <th className="text-left py-2 font-medium">Tidspunkt</th>
              <th className="text-left py-2 font-medium">Plattform</th>
              <th className="text-right py-2 font-medium">Importert</th>
              <th className="text-right py-2 font-medium">Oppdatert</th>
              <th className="text-right py-2 font-medium">Feil</th>
              <th className="text-left py-2 font-medium pl-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {logs.slice(0, 20).map(log => {
              const hasErrors = log.entriesErrored > 0;
              const total = log.entriesImported + log.entriesUpdated;
              return (
                <tr key={log.id} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`row-sync-${log.id}`}>
                  <td className="py-2 text-stone-600 tabular-nums">
                    {format(new Date(log.createdAt), "d. MMM HH:mm:ss", { locale: nb })}
                  </td>
                  <td className="py-2">
                    <span className="flex items-center gap-1.5">
                      {log.platform.split(",").map(p => (
                        <span key={p} className="flex items-center gap-1">
                          <span className={`w-1.5 h-1.5 ${platformColor(p.trim())}`} />
                          <span className="text-stone-500">{platformLabel(p.trim())}</span>
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="py-2 text-right text-stone-700 tabular-nums">{log.entriesImported}</td>
                  <td className="py-2 text-right text-stone-700 tabular-nums">{log.entriesUpdated}</td>
                  <td className="py-2 text-right tabular-nums">
                    <span className={hasErrors ? "text-red-600 font-medium" : "text-stone-500"}>
                      {log.entriesErrored}
                    </span>
                  </td>
                  <td className="py-2 pl-3">
                    {hasErrors ? (
                      <span className="inline-flex items-center gap-1 text-amber-600">
                        <AlertCircle className="w-3 h-3" />
                        Delvis
                      </span>
                    ) : total > 0 ? (
                      <span className="inline-flex items-center gap-1 text-green-600">
                        <CheckCircle className="w-3 h-3" />
                        OK
                      </span>
                    ) : (
                      <span className="text-stone-500">Tom</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AddSpendForm({ onSubmit, onCancel, isPending }: { onSubmit: (data: any) => void; onCancel: () => void; isPending: boolean }) {
  const [platform, setPlatform] = useState("meta");
  const [campaignName, setCampaignName] = useState("");
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [spend, setSpend] = useState("");
  const [impressions, setImpressions] = useState("");
  const [clicks, setClicks] = useState("");
  const [conversions, setConversions] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      platform,
      campaignName: campaignName || undefined,
      date,
      spend: Math.round(parseFloat(spend || "0") * 100),
      impressions: parseInt(impressions || "0"),
      clicks: parseInt(clicks || "0"),
      conversions: parseInt(conversions || "0"),
    });
  };

  return (
    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="border border-stone-200 bg-stone-50 p-4 mb-6" data-testid="form-add-spend">
      <form onSubmit={handleSubmit} className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Plattform</label>
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="select-platform">
            <option value="meta">Meta Ads</option>
            <option value="google">Google Ads</option>
            <option value="tiktok">TikTok Ads</option>
            <option value="snapchat">Snapchat Ads</option>
          </select>
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Kampanjenavn</label>
          <input type="text" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} placeholder="Valgfritt" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-campaign-name" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Dato</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-spend-date" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Kostnad (kr)</label>
          <input type="number" step="0.01" value={spend} onChange={(e) => setSpend(e.target.value)} placeholder="0.00" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-spend-amount" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Visninger</label>
          <input type="number" value={impressions} onChange={(e) => setImpressions(e.target.value)} placeholder="0" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-impressions" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Klikk</label>
          <input type="number" value={clicks} onChange={(e) => setClicks(e.target.value)} placeholder="0" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-clicks" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Konverteringer</label>
          <input type="number" value={conversions} onChange={(e) => setConversions(e.target.value)} placeholder="0" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-conversions" />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" size="sm" disabled={isPending} className="text-xs bg-stone-900 text-white hover:bg-stone-800" data-testid="button-submit-spend">
            {isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null}
            Lagre
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} className="text-xs" data-testid="button-cancel-spend">
            Avbryt
          </Button>
        </div>
      </form>
    </motion.div>
  );
}

function DailySpendChart({ data }: { data: DailySpend[] }) {
  const dates = Array.from(new Set(data.map(d => d.date))).sort();
  const platforms = Array.from(new Set(data.map(d => d.platform)));
  const maxSpend = Math.max(...dates.map(date => {
    return data.filter(d => d.date === date).reduce((s, d) => s + d.spend, 0);
  }), 1);

  return (
    <div className="flex items-end gap-0.5 h-32" data-testid="chart-daily-spend">
      {dates.map((date) => {
        const dayData = data.filter(d => d.date === date);
        const totalDay = dayData.reduce((s, d) => s + d.spend, 0);
        const pct = (totalDay / maxSpend) * 100;
        return (
          <div key={date} className="flex-1 flex flex-col items-stretch justify-end group relative" title={`${format(new Date(date), "d. MMM", { locale: nb })}: ${fmtCurrency(totalDay)} kr`}>
            <div className="flex flex-col" style={{ height: `${Math.max(pct, 2)}%` }}>
              {dayData.map((d) => {
                const segPct = totalDay > 0 ? (d.spend / totalDay) * 100 : 0;
                return (
                  <div key={d.platform} className={`${platformColor(d.platform)} opacity-60 group-hover:opacity-80 transition-opacity`} style={{ height: `${segPct}%`, minHeight: segPct > 0 ? 1 : 0 }} />
                );
              })}
            </div>
            <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[8px] text-stone-500 hidden group-hover:block whitespace-nowrap">
              {format(new Date(date), "d/M")}
            </div>
          </div>
        );
      })}
    </div>
  );
}
