import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";
import { format, subDays } from "date-fns";
import { nb } from "date-fns/locale";
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  MousePointerClick,
  Eye,
  Target,
  BarChart3,
  Plus,
  CalendarIcon,
  ArrowUpRight,
  ArrowDownRight,
  Megaphone,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fmt, fmtCurrency } from "./dashboard-charts";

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

function platformLabel(p: string): string {
  const labels: Record<string, string> = {
    meta: "Meta Ads",
    google: "Google Ads",
    tiktok: "TikTok Ads",
    snapchat: "Snapchat Ads",
  };
  return labels[p] || p;
}

function platformColor(p: string): string {
  const colors: Record<string, string> = {
    meta: "bg-blue-500",
    google: "bg-red-500",
    tiktok: "bg-stone-800",
    snapchat: "bg-yellow-500",
  };
  return colors[p] || "bg-stone-400";
}

export function MarketingTab() {
  const [days, setDays] = useState(30);
  const [dateRange, setDateRange] = useState<{ from?: Date; to?: Date }>({});
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [showAddSpend, setShowAddSpend] = useState(false);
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
          <p className="text-xs text-stone-400 mt-0.5">{periodLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
                    ? "bg-white text-stone-900 shadow-sm border border-stone-200/80"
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

      {showAddSpend && <AddSpendForm onSubmit={(data) => addSpendMutation.mutate(data)} onCancel={() => setShowAddSpend(false)} isPending={addSpendMutation.isPending} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-stone-200 border-y border-stone-200" data-testid="panel-marketing-kpis">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="bg-white p-5" data-testid="card-kpi-roas">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-emerald-50 flex items-center justify-center">
              <TrendingUp size={15} className="text-emerald-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none">
            {roas}<span className="text-sm font-medium text-stone-400">x</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-2">ROAS</p>
          <p className="text-[10px] text-stone-400">{fmtCurrency(revenue)} omsetning / {fmtCurrency(totalSpend)} kostnad</p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="bg-white p-5" data-testid="card-kpi-cpa">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-amber-50 flex items-center justify-center">
              <Target size={15} className="text-[#D4AF37]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none">
            {fmtCurrency(cpa)} <span className="text-sm font-medium text-stone-400">kr</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-2">CPA (kostnad per konvertering)</p>
          <p className="text-[10px] text-stone-400">{totalAdConversions} konverteringer</p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="bg-white p-5" data-testid="card-kpi-total-spend">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-red-50 flex items-center justify-center">
              <DollarSign size={15} className="text-red-500" />
            </div>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none">
            {fmtCurrency(totalSpend)} <span className="text-sm font-medium text-stone-400">kr</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-2">Total annonsekostnad</p>
          <p className="text-[10px] text-stone-400">{fmt(totalImpressions)} visninger</p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="bg-white p-5" data-testid="card-kpi-clicks">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-blue-50 flex items-center justify-center">
              <MousePointerClick size={15} className="text-blue-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none">
            {fmt(totalClicks)}
          </p>
          <p className="text-[11px] text-stone-500 mt-2">Klikk &middot; {avgCtr}% CTR</p>
          <p className="text-[10px] text-stone-400">Snitt {formatCurrency(avgCpc)} per klikk</p>
        </motion.div>
      </div>

      {error && <p className="text-sm text-red-500 text-center py-4">Kunne ikke laste data</p>}

      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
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
                        <span className="text-[11px] text-stone-400 w-12 text-right tabular-nums">{Math.round(pctOfTotal)}%</span>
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
                        <tr className="text-stone-400 border-b border-stone-100">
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
            </>
          ) : (
            <div className="py-16 text-center" data-testid="empty-marketing">
              <div className="w-12 h-12 bg-stone-100 flex items-center justify-center mx-auto mb-4">
                <Megaphone size={20} className="text-stone-400" />
              </div>
              <h3 className="text-sm font-semibold text-stone-700 mb-1">Ingen annonsedata</h3>
              <p className="text-[12px] text-stone-400 max-w-sm mx-auto mb-4">
                Legg til annonsekostnader manuelt eller koble til Meta/Google Ads for automatisk import.
              </p>
              <Button variant="outline" size="sm" onClick={() => setShowAddSpend(true)} data-testid="button-add-spend-empty">
                <Plus className="w-3.5 h-3.5 mr-1" />
                Legg til kostnad
              </Button>
            </div>
          )}
        </>
      )}
    </motion.div>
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
            <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[8px] text-stone-400 hidden group-hover:block whitespace-nowrap">
              {format(new Date(date), "d/M")}
            </div>
          </div>
        );
      })}
    </div>
  );
}
