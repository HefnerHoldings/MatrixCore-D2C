import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import {
  LogIn, LogOut, TrendingUp, Users, Eye, ShoppingCart,
  DollarSign, BarChart3, Clock, MousePointerClick, ChevronDown,
  Layers, ArrowRight, Megaphone
} from "lucide-react";

interface PartnerSession {
  authenticated: boolean;
  partner?: { id: string; name: string; email: string; utmSources: string[] };
}

interface OverviewData {
  visitors: number;
  uniqueVisitors: number;
  pageViews: number;
  conversions: number;
  conversionRate: number;
  revenue: number;
  pagesPerSession: number;
  avgTimeOnPage: number;
  bounceRate: number;
}

interface DailyTrend {
  date: string;
  sessions: number;
  conversions: number;
}

interface FunnelData {
  landing: number;
  productView: number;
  checkoutStart: number;
  checkoutComplete: number;
}

interface TopPages {
  landing: Array<{ page: string; count: number }>;
  content: Array<{ url: string; views: number }>;
}

interface CampaignData {
  adCampaigns: Array<{ id: string; name: string; platform: string; status: string }>;
  utmCampaigns: Array<{ campaign: string; source: string; sessions: number; orders: number; revenue: number }>;
}

type Period = "7" | "30" | "90";

function fmt(n: number): string {
  return n.toLocaleString("nb-NO");
}

function fmtKr(n: number): string {
  return `${n.toLocaleString("nb-NO")} kr`;
}

function fmtTime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const loginMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/partner/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Innlogging feilet");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partner-session"] });
      onSuccess();
    },
    onError: (err: Error) => setError(err.message),
  });

  return (
    <div className="min-h-screen bg-[#1a1a1a] flex items-center justify-center px-4" data-testid="partner-login-page">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-[#D4AF37]/20 flex items-center justify-center">
            <BarChart3 size={24} className="text-[#D4AF37]" />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Partner Dashboard</h1>
          <p className="text-sm text-stone-400 mt-1">Royal Tan</p>
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); setError(""); loginMutation.mutate(); }}
          className="bg-[#242424] border border-stone-700/50 rounded-lg p-6 space-y-4"
        >
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded px-3 py-2" data-testid="text-login-error">
              {error}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-stone-400 mb-1.5">E-post</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-[#1a1a1a] border border-stone-700 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-[#D4AF37] transition-colors"
              placeholder="partner@firma.no"
              required
              data-testid="input-email"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-400 mb-1.5">Passord</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-[#1a1a1a] border border-stone-700 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-[#D4AF37] transition-colors"
              placeholder="••••••••"
              required
              data-testid="input-password"
            />
          </div>
          <button
            type="submit"
            disabled={loginMutation.isPending}
            className="w-full bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium py-2.5 rounded text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            data-testid="button-login"
          >
            <LogIn size={16} />
            {loginMutation.isPending ? "Logger inn..." : "Logg inn"}
          </button>
        </form>
      </div>
    </div>
  );
}

function KpiCard({ label, value, icon, subtext }: {
  label: string; value: string; icon: React.ReactNode; subtext?: string;
}) {
  return (
    <div className="bg-[#242424] border border-stone-700/50 rounded-lg p-4" data-testid={`kpi-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="flex items-center gap-2 text-stone-400 mb-2">
        {icon}
        <span className="text-xs font-medium">{label}</span>
      </div>
      <p className="text-xl font-bold text-white">{value}</p>
      {subtext && <p className="text-[10px] text-stone-500 mt-1">{subtext}</p>}
    </div>
  );
}

function TrendChart({ data }: { data: DailyTrend[] }) {
  if (data.length === 0) return null;
  const maxSessions = Math.max(...data.map(d => d.sessions), 1);
  const maxConversions = Math.max(...data.map(d => d.conversions), 1);

  return (
    <div className="bg-[#242424] border border-stone-700/50 rounded-lg p-5" data-testid="trend-chart">
      <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
        <TrendingUp size={16} className="text-[#D4AF37]" />
        Daglig trend
      </h3>
      <div className="space-y-3">
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] text-stone-400">Besøk</span>
            <span className="text-[10px] text-[#D4AF37]">{fmt(data.reduce((s, d) => s + d.sessions, 0))} totalt</span>
          </div>
          <div className="flex items-end gap-0.5 h-16">
            {data.map((d) => (
              <div key={`s-${d.date}`} className="flex-1 flex flex-col justify-end">
                <div
                  className="w-full bg-[#D4AF37] rounded-t-sm transition-all hover:bg-[#E5C040]"
                  style={{ height: `${(d.sessions / maxSessions) * 56}px`, minHeight: d.sessions > 0 ? "2px" : "0" }}
                  title={`${d.date}: ${d.sessions} besøk`}
                />
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] text-stone-400">Konverteringer</span>
            <span className="text-[10px] text-emerald-400">{fmt(data.reduce((s, d) => s + d.conversions, 0))} totalt</span>
          </div>
          <div className="flex items-end gap-0.5 h-12">
            {data.map((d) => (
              <div key={`c-${d.date}`} className="flex-1 flex flex-col justify-end">
                <div
                  className="w-full bg-emerald-500 rounded-t-sm transition-all hover:bg-emerald-400"
                  style={{ height: `${(d.conversions / maxConversions) * 40}px`, minHeight: d.conversions > 0 ? "2px" : "0" }}
                  title={`${d.date}: ${d.conversions} konverteringer`}
                />
              </div>
            ))}
          </div>
        </div>
        <div className="flex justify-between">
          <span className="text-[9px] text-stone-500">{data[0]?.date}</span>
          <span className="text-[9px] text-stone-500">{data[data.length - 1]?.date}</span>
        </div>
      </div>
    </div>
  );
}

function FunnelViz({ data }: { data: FunnelData }) {
  const steps = [
    { label: "Landing", value: data.landing, color: "bg-[#D4AF37]" },
    { label: "Produktvisning", value: data.productView, color: "bg-amber-500" },
    { label: "Bestilling startet", value: data.checkoutStart, color: "bg-orange-500" },
    { label: "Kjøp fullført", value: data.checkoutComplete, color: "bg-emerald-500" },
  ];
  const maxVal = Math.max(...steps.map(s => s.value), 1);

  return (
    <div className="bg-[#242424] border border-stone-700/50 rounded-lg p-5" data-testid="funnel-viz">
      <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
        <Layers size={16} className="text-[#D4AF37]" />
        Konverteringstrakt
      </h3>
      <div className="space-y-3">
        {steps.map((step, i) => {
          const width = Math.max((step.value / maxVal) * 100, 4);
          const dropoff = i > 0 && steps[i - 1].value > 0
            ? Math.round(((steps[i - 1].value - step.value) / steps[i - 1].value) * 100)
            : null;
          return (
            <div key={step.label}>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-stone-300">{step.label}</span>
                <div className="flex items-center gap-2">
                  {dropoff !== null && dropoff > 0 && (
                    <span className="text-[10px] text-red-400">-{dropoff}%</span>
                  )}
                  <span className="text-xs font-bold text-white">{fmt(step.value)}</span>
                </div>
              </div>
              <div className="h-6 bg-stone-800 rounded overflow-hidden">
                <div
                  className={`h-full ${step.color} rounded transition-all flex items-center justify-center`}
                  style={{ width: `${width}%` }}
                >
                  {width > 15 && (
                    <span className="text-[10px] font-medium text-black/70">{fmt(step.value)}</span>
                  )}
                </div>
              </div>
              {i < steps.length - 1 && (
                <div className="flex justify-center py-1">
                  <ArrowRight size={12} className="text-stone-600 rotate-90" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Dashboard({ partner, onLogout }: {
  partner: { id: string; name: string; email: string; utmSources: string[] };
  onLogout: () => void;
}) {
  const [period, setPeriod] = useState<Period>("30");

  const { data: overview, isLoading: loadingOverview } = useQuery<OverviewData>({
    queryKey: ["partner-overview", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/overview?days=${period}`);
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: trends } = useQuery<DailyTrend[]>({
    queryKey: ["partner-trends", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/daily-trends?days=${period}`);
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: funnel } = useQuery<FunnelData>({
    queryKey: ["partner-funnel", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/funnel?days=${period}`);
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: topPages } = useQuery<TopPages>({
    queryKey: ["partner-top-pages", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/top-pages?days=${period}`);
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: campaigns } = useQuery<CampaignData>({
    queryKey: ["partner-campaigns", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/campaigns?days=${period}`);
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await fetch("/api/partner/logout", { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partner-session"] });
      onLogout();
    },
  });

  const periodLabels: Record<Period, string> = { "7": "7 dager", "30": "30 dager", "90": "90 dager" };

  return (
    <div className="min-h-screen bg-[#1a1a1a]" data-testid="partner-dashboard">
      <header className="bg-[#242424] border-b border-stone-700/50 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#D4AF37]/20 flex items-center justify-center">
              <BarChart3 size={16} className="text-[#D4AF37]" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-white">Partner Dashboard</h1>
              <p className="text-[10px] text-stone-400">{partner.name}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="relative">
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value as Period)}
                className="appearance-none bg-[#1a1a1a] border border-stone-700 rounded px-3 py-1.5 pr-7 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                data-testid="select-period"
              >
                <option value="7">7 dager</option>
                <option value="30">30 dager</option>
                <option value="90">90 dager</option>
              </select>
              <ChevronDown size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
            </div>
            <button
              onClick={() => logoutMutation.mutate()}
              className="flex items-center gap-1.5 text-xs text-stone-400 hover:text-white transition-colors"
              data-testid="button-logout"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Logg ut</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Ytelse siste {periodLabels[period]}</h2>
            <p className="text-xs text-stone-400 mt-0.5">
              UTM-kilder: {partner.utmSources.join(", ") || "Ingen konfigurert"}
            </p>
          </div>
          <p className="text-[10px] text-stone-500">Oppdateres hvert 5. min</p>
        </div>

        {loadingOverview ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="bg-[#242424] border border-stone-700/50 rounded-lg p-4 animate-pulse">
                <div className="h-3 bg-stone-700 rounded w-20 mb-3" />
                <div className="h-6 bg-stone-700 rounded w-16" />
              </div>
            ))}
          </div>
        ) : overview ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <KpiCard label="Besøkende" value={fmt(overview.visitors)} icon={<Users size={14} />} subtext={`${fmt(overview.uniqueVisitors)} unike`} />
            <KpiCard label="Sidevisninger" value={fmt(overview.pageViews)} icon={<Eye size={14} />} />
            <KpiCard label="Konverteringer" value={fmt(overview.conversions)} icon={<ShoppingCart size={14} />} />
            <KpiCard label="Konv.rate" value={`${overview.conversionRate}%`} icon={<MousePointerClick size={14} />} />
            <KpiCard label="Inntekt" value={fmtKr(overview.revenue)} icon={<DollarSign size={14} />} />
            <KpiCard label="Sider/økt" value={String(overview.pagesPerSession)} icon={<Layers size={14} />} />
            <KpiCard label="Tid på side" value={fmtTime(overview.avgTimeOnPage)} icon={<Clock size={14} />} />
            <KpiCard label="Bounce rate" value={`${overview.bounceRate}%`} icon={<BarChart3 size={14} />} />
          </div>
        ) : null}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {trends && <TrendChart data={trends} />}
          {funnel && <FunnelViz data={funnel} />}
        </div>

        {topPages && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#242424] border border-stone-700/50 rounded-lg p-5" data-testid="top-landing-pages">
              <h3 className="text-sm font-bold text-white mb-3 flex items-center gap-2">
                <Eye size={16} className="text-[#D4AF37]" />
                Topp landingssider
              </h3>
              {topPages.landing.length === 0 ? (
                <p className="text-xs text-stone-500">Ingen data ennå</p>
              ) : (
                <div className="space-y-2">
                  {topPages.landing.map((p, i) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <span className="text-stone-300 truncate max-w-[70%]">{p.page || "/"}</span>
                      <span className="text-white font-medium">{fmt(p.count)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#242424] border border-stone-700/50 rounded-lg p-5" data-testid="top-content-pages">
              <h3 className="text-sm font-bold text-white mb-3 flex items-center gap-2">
                <BarChart3 size={16} className="text-[#D4AF37]" />
                Mest besøkte sider
              </h3>
              {topPages.content.length === 0 ? (
                <p className="text-xs text-stone-500">Ingen data ennå</p>
              ) : (
                <div className="space-y-2">
                  {topPages.content.map((p, i) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <span className="text-stone-300 truncate max-w-[70%]">{p.url}</span>
                      <span className="text-white font-medium">{fmt(p.views)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {campaigns && (campaigns.utmCampaigns.length > 0 || campaigns.adCampaigns.length > 0) && (
          <div className="bg-[#242424] border border-stone-700/50 rounded-lg p-5" data-testid="campaigns-section">
            <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
              <Megaphone size={16} className="text-[#D4AF37]" />
              Kampanjeoversikt
            </h3>
            {campaigns.utmCampaigns.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-stone-700">
                      <th className="text-left text-[10px] font-medium text-stone-400 py-2 pr-3">Kampanje</th>
                      <th className="text-left text-[10px] font-medium text-stone-400 py-2 pr-3">Kilde</th>
                      <th className="text-right text-[10px] font-medium text-stone-400 py-2 pr-3">Besøk</th>
                      <th className="text-right text-[10px] font-medium text-stone-400 py-2 pr-3">Ordrer</th>
                      <th className="text-right text-[10px] font-medium text-stone-400 py-2">Inntekt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {campaigns.utmCampaigns.map((c, i) => (
                      <tr key={i} className="border-b border-stone-800" data-testid={`campaign-row-${i}`}>
                        <td className="py-2 pr-3 text-stone-300">{c.campaign}</td>
                        <td className="py-2 pr-3 text-stone-400">{c.source}</td>
                        <td className="py-2 pr-3 text-right text-white">{fmt(c.sessions)}</td>
                        <td className="py-2 pr-3 text-right text-white">{fmt(c.orders)}</td>
                        <td className="py-2 text-right text-[#D4AF37] font-medium">{fmtKr(c.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <p className="text-center text-[10px] text-stone-600 pt-4">
          Powered by Royal Tan · Dashboard oppdateres automatisk
        </p>
      </main>
    </div>
  );
}

export default function PartnerDashboard() {
  const { data: session, isLoading } = useQuery<PartnerSession>({
    queryKey: ["partner-session"],
    queryFn: async () => {
      const res = await fetch("/api/partner/me");
      return res.json();
    },
    staleTime: 60_000,
  });

  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    if (session?.authenticated) setLoggedIn(true);
  }, [session]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#1a1a1a] flex items-center justify-center" data-testid="partner-loading">
        <div className="text-center">
          <div className="w-10 h-10 mx-auto mb-3 relative">
            <div className="absolute inset-0 rounded-full border-2 border-stone-700" />
            <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#D4AF37] animate-spin" />
          </div>
          <p className="text-stone-500 text-xs">Laster...</p>
        </div>
      </div>
    );
  }

  if (!session?.authenticated || !loggedIn) {
    return <LoginForm onSuccess={() => setLoggedIn(true)} />;
  }

  return (
    <Dashboard
      partner={session.partner!}
      onLogout={() => setLoggedIn(false)}
    />
  );
}
