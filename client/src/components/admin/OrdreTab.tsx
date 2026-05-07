import { useState, useCallback, useEffect, useMemo } from "react";
import { ShoppingCart, Users, BarChart3, ShieldAlert, Link2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { SubNav } from "@/components/admin/shared/SubNav";
import { PeriodSelector, type PeriodSelection } from "@/components/admin/shared/PeriodSelector";
import { SalesKPISection, DailySalesTrend, UserPatternsSection, OrdersTab as OrdersListTab, ChannelQualityDashboard, type SalesDashboardData } from "@/components/admin/OrdersTab";
import { CustomersTab } from "@/components/admin/CustomersTab";
import { FraudTab } from "@/components/admin/FraudTab";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from "recharts";

import { useTranslation } from "react-i18next";
const CHANNEL_COLORS: Record<string, string> = {
  "Google Ads": "#4285F4",
  "Meta / Instagram": "#1877F2",
  "E-post": "#10B981",
  "Direkte": "#6B7280",
  "Organisk": "#8B5CF6",
  "Annet": "#F59E0B",
};

function ChannelAttributionChart({ period }: { period: PeriodSelection }) {
  const { data: dashboard } = useQuery<SalesDashboardData>({
    queryKey: [
      "sales-dashboard-channel-chart",
      period.from.toISOString(),
      period.to.toISOString(),
    ],
    queryFn: async () => {
      const params = new URLSearchParams({
        from: period.from.toISOString(),
        to: period.to.toISOString(),
        compareFrom: period.compareFrom.toISOString(),
        compareTo: period.compareTo.toISOString(),
      });
      return apiRequest<SalesDashboardData>(`/api/orders/sales-dashboard?${params}`);
    },
  });

  const channelData = useMemo(() => {
    if (!dashboard?.channelQuality) return [];
    const buckets: Record<string, { orders: number; revenue: number }> = {};

    const mapSource = (source: string): string => {
      const s = source.toLowerCase().trim();
      if (!s || s === "direct" || s === "(direct)" || s === "none" || s === "(none)" || s === "typein") return "Direkte";
      if (s.includes("google") || s.includes("cpc") || s.includes("adwords") || s.includes("gclid")) return "Google Ads";
      if (s.includes("facebook") || s.includes("meta") || s.includes("instagram") || s.includes("fb")) return "Meta / Instagram";
      if (s.includes("email") || s.includes("e-post") || s.includes("newsletter") || s.includes("klaviyo")) return "E-post";
      if (s.includes("organic") || s.includes("seo") || s.includes("search")) return "Organisk";
      return "Annet";
    };

    for (const ch of dashboard.channelQuality) {
      const label = mapSource(ch.source);
      if (!buckets[label]) buckets[label] = { orders: 0, revenue: 0 };
      buckets[label].orders += ch.orders;
      buckets[label].revenue += ch.revenue;
    }

    const trackedOrders = dashboard.channelQuality.reduce((s, c) => s + c.orders, 0);
    const trackedRevenue = dashboard.channelQuality.reduce((s, c) => s + c.revenue, 0);
    const dirCount = dashboard.current.totalSales - trackedOrders;
    const dirRevenue = Math.max(0, dashboard.current.grossRevenue - trackedRevenue);
    if (dirCount > 0 || dirRevenue > 0) {
      buckets["Direkte"] = { orders: Math.max(0, dirCount), revenue: dirRevenue };
    }

    return Object.entries(buckets)
      .map(([channel, d]) => ({ channel, ...d }))
      .filter(d => d.orders > 0)
      .sort((a, b) => b.orders - a.orders);
  }, [dashboard]);

  if (!dashboard || channelData.length === 0) return null;

  const totalRevenue = channelData.reduce((s, c) => s + c.revenue, 0);
  const totalOrders = channelData.reduce((s, c) => s + c.orders, 0);

  return (
    <DashboardSection
      title="Kanalattribusjon (UTM-kilde)"
      icon={<BarChart3 size={18} />}
      description="Omsetning per trafikkkanal i perioden"
      badge={channelData.length}
      testId="section-channel-attribution"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 px-1">
        <div style={{ width: "100%", height: 220 }} data-testid="chart-channel-attribution">
          <ResponsiveContainer>
            <BarChart data={channelData} layout="vertical" margin={{ left: 8, right: 48, top: 4, bottom: 4 }}>
              <XAxis
                type="number"
                tick={{ fontSize: 10, fill: "#78716C" }}
                tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                allowDecimals={false}
              />
              <YAxis type="category" dataKey="channel" tick={{ fontSize: 11, fill: "#44403C" }} width={110} />
              <Tooltip
                formatter={(val: number) => [formatKr(val), "Omsetning"]}
                contentStyle={{ fontSize: 11, border: "1px solid #e7e5e4", borderRadius: 0 }}
              />
              <Bar dataKey="revenue" radius={0} maxBarSize={24} name="revenue">
                {channelData.map((entry) => (
                  <Cell key={entry.channel} fill={CHANNEL_COLORS[entry.channel] || "#D4AF37"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="space-y-2">
          {channelData.sort((a, b) => b.revenue - a.revenue).map((c) => {
            const revPct = totalRevenue > 0 ? Math.round((c.revenue / totalRevenue) * 100) : 0;
            const orderPct = totalOrders > 0 ? Math.round((c.orders / totalOrders) * 100) : 0;
            return (
              <div key={c.channel} className="flex items-center gap-3" data-testid={`row-attribution-${c.channel.replace(/[\s/]/g, "-").toLowerCase()}`}>
                <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: CHANNEL_COLORS[c.channel] || "#D4AF37" }} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-xs font-medium text-stone-800 truncate">{c.channel}</span>
                    <span className="text-xs text-stone-500 ml-2">{revPct}% omsetning · {c.orders} ordrer ({orderPct}%)</span>
                  </div>
                  <div className="h-1.5 bg-stone-100 overflow-hidden">
                    <div className="h-full transition-all" style={{ width: `${revPct}%`, backgroundColor: CHANNEL_COLORS[c.channel] || "#D4AF37" }} />
                  </div>
                </div>
                <span className="text-xs text-stone-800 font-semibold w-20 text-right">{formatKr(c.revenue)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </DashboardSection>
  );
}

type Section = "salg" | "ordre" | "utm" | "svindel" | "kunder";

const SUB_NAV_ITEMS = [
  { key: "salg", label: "Salg", icon: <BarChart3 size={14} /> },
  { key: "ordre", label: "Ordre", icon: <ShoppingCart size={14} /> },
  { key: "utm", label: "UTM & Attribusjon", icon: <Link2 size={14} /> },
  { key: "svindel", label: "Svindel", icon: <ShieldAlert size={14} /> },
  { key: t("ordreTab:kunder"), label: t("ordreTab:kunder2"), icon: <Users size={14} /> },
];

interface OrdreTabProps {
  initialSearch?: string;
  initialSection?: string;
  onNavigate?: (tab: string, filter?: any) => void;
  hideSubNav?: boolean;
}

export function OrdreTab({ initialSearch, initialSection, onNavigate, hideSubNav }: OrdreTabProps) {
  const resolveSection = (s?: string): Section => {
    if (s === "kunder" || s === "svindel" || s === "ordre" || s === "salg" || s === "utm") return s;
    return "salg";
  };
  const [activeSection, setActiveSection] = useState<Section>(resolveSection(initialSection));
  const [period, setPeriod] = useState<PeriodSelection | null>(null);

  useEffect(() => {
    const resolved = resolveSection(initialSection);
    setActiveSection(resolved);
  }, [initialSection]);

  return (
    <div data-testid="panel-ordre-tab">
      {!hideSubNav && (
        <div className="mb-6">
          <SubNav
            items={SUB_NAV_ITEMS}
            activeKey={activeSection}
            onSelect={(key) => setActiveSection(key as Section)}
          />
        </div>
      )}

      {activeSection === "salg" && (
        <div className="space-y-8">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="heading-sales">Salg</h2>
              <p className="text-sm text-stone-500 mt-1">{t("ordreTab:salgsresultaterOgBrukermoenstre")}</p>
            </div>
          </div>

          <PeriodSelector
            onChange={setPeriod}
            defaultPeriod="last_30"
          />

          {period && (
            <>
              <SalesKPISection period={period} />
              <DailySalesTrend period={period} />
              <ChannelAttributionChart period={period} />
              <UserPatternsSection period={period} />
            </>
          )}
        </div>
      )}

      {activeSection === "ordre" && (
        <div className="space-y-6">
          <div>
            <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="heading-orders">Ordreoversikt</h2>
            <p className="text-sm text-stone-500 mt-1">{t("ordreTab:alleOrdrerMedSoekFiltrering")}</p>
          </div>

          <PeriodSelector
            onChange={setPeriod}
            defaultPeriod="last_30"
          />

          {period && (
            <OrdersListTab initialSearch={initialSearch} period={period} />
          )}
        </div>
      )}

      {activeSection === "utm" && (
        <UTMAttributionTab />
      )}

      {activeSection === "svindel" && (
        <FraudTab
          initialExpandOrder={initialSearch || null}
          onBack={() => setActiveSection("salg")}
          onNavigate={(tab, filter) => {
            if (tab === "orders") {
              setActiveSection("ordre");
            } else if (tab === "customers") {
              setActiveSection("kunder");
            } else if (onNavigate) {
              onNavigate(tab === "visitors" ? "analyse" : tab, filter);
            }
          }}
        />
      )}

      {activeSection === "kunder" && <CustomersTab initialSearch={initialSearch} onNavigate={onNavigate} />}
    </div>
  );
}

function UTMAttributionTab() {
  const [period, setPeriod] = useState<PeriodSelection | null>(null);

  const { data: dashboard, isLoading } = useQuery<SalesDashboardData>({
    queryKey: [
      "sales-dashboard-utm",
      period?.from.toISOString(),
      period?.to.toISOString(),
      period?.compareFrom.toISOString(),
      period?.compareTo.toISOString(),
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (period) {
        params.set("from", period.from.toISOString());
        params.set("to", period.to.toISOString());
        params.set("compareFrom", period.compareFrom.toISOString());
        params.set("compareTo", period.compareTo.toISOString());
      }
      return apiRequest<SalesDashboardData>(`/api/orders/sales-dashboard?${params}`);
    },
    enabled: !!period,
  });

  const utmDays = period ? Math.max(1, Math.ceil((period.to.getTime() - period.from.getTime()) / 86400000) + 1) : 30;

  const { data: orders = [] } = useQuery<any[]>({
    queryKey: ["orders-utm-overview", utmDays],
    queryFn: async () => {
      return apiRequest<any[]>(`/api/orders?days=${utmDays}`);
    },
    enabled: !!period,
  });

  const utmCoverage = orders.length > 0
    ? Math.round((orders.filter(o => o.utmSource).length / orders.length) * 100)
    : 0;
  const gclidCount = orders.filter(o => o.gclid).length;
  const fbclidCount = orders.filter(o => o.fbclid).length;
  const directCount = orders.filter(o => !o.utmSource).length;
  const totalWithUtm = orders.filter(o => o.utmSource).length;

  const mediumBreakdown = dashboard?.salesByMedium?.filter(m => m.medium !== "none") || [];
  const contentBreakdown = dashboard?.salesByContent?.filter(c => c.content !== "none") || [];

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="heading-utm">UTM & Attribusjon</h2>
          <p className="text-sm text-stone-500 mt-1">Kanalkvalitet, kampanjeytelse og trafikkattribusjon</p>
        </div>
      </div>

      <PeriodSelector onChange={setPeriod} defaultPeriod="last_30" />

      {isLoading && (
        <div className="flex items-center justify-center py-12">
          <div className="w-5 h-5 border-2 border-stone-300 border-t-[#D4AF37] rounded-full animate-spin" />
        </div>
      )}

      {period && dashboard && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4" data-testid="panel-utm-kpis">
            <div className="bg-white border border-stone-200 p-4">
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">UTM-dekning</p>
              <p className="text-2xl font-bold text-stone-900 mt-1" data-testid="text-utm-coverage">{utmCoverage}%</p>
              <p className="text-[11px] text-stone-500 mt-0.5">{totalWithUtm} av {orders.length} ordrer</p>
            </div>
            <div className="bg-white border border-stone-200 p-4">
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Direkte (uten UTM)</p>
              <p className="text-2xl font-bold text-stone-900 mt-1" data-testid="text-direct-count">{directCount}</p>
              <p className="text-[11px] text-stone-500 mt-0.5">{orders.length > 0 ? Math.round((directCount / orders.length) * 100) : 0}% av ordrer</p>
            </div>
            <div className="bg-white border border-stone-200 p-4">
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Google Klikk-ID</p>
              <p className="text-2xl font-bold text-stone-900 mt-1" data-testid="text-gclid-count">{gclidCount}</p>
              <p className="text-[11px] text-stone-500 mt-0.5">gclid-sporbar</p>
            </div>
            <div className="bg-white border border-stone-200 p-4">
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Facebook Klikk-ID</p>
              <p className="text-2xl font-bold text-stone-900 mt-1" data-testid="text-fbclid-count">{fbclidCount}</p>
              <p className="text-[11px] text-stone-500 mt-0.5">fbclid-sporbar</p>
            </div>
          </div>

          <ChannelQualityDashboard data={dashboard} />

          {mediumBreakdown.length > 0 && (
            <DashboardSection
              title="UTM Medium-fordeling"
              icon={<Link2 size={18} />}
              description="Ordrer og omsetning per trafikkmedium"
              badge={mediumBreakdown.length}
              testId="section-utm-medium"
            >
              <div className="overflow-x-auto">
                <table className="w-full" data-testid="table-utm-medium">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50">
                      <th className="text-left text-[10px] font-medium text-stone-500 px-3 py-2">Medium</th>
                      <th className="text-left text-[10px] font-medium text-stone-500 px-3 py-2">Ordrer</th>
                      <th className="text-right text-[10px] font-medium text-stone-500 px-3 py-2">Omsetning</th>
                      <th className="text-right text-[10px] font-medium text-stone-500 px-3 py-2">Andel</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mediumBreakdown.sort((a, b) => b.revenue - a.revenue).map((m, i) => {
                      const totalRev = mediumBreakdown.reduce((s, x) => s + x.revenue, 0);
                      const pct = totalRev > 0 ? ((m.revenue / totalRev) * 100).toFixed(1) : "0";
                      return (
                        <tr key={m.medium} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-medium-${i}`}>
                          <td className="px-3 py-2.5 text-xs font-medium text-stone-800">{m.medium}</td>
                          <td className="px-3 py-2.5 text-xs text-stone-600">{m.orders}</td>
                          <td className="px-3 py-2.5 text-xs text-stone-800 font-medium text-right">{formatKr(m.revenue)}</td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <div className="w-12 h-1.5 bg-stone-100 overflow-hidden">
                                <div className="h-full bg-[#D4AF37]" style={{ width: `${pct}%` }} />
                              </div>
                              <span className="text-[10px] text-stone-500">{pct}%</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </DashboardSection>
          )}

          {contentBreakdown.length > 0 && (
            <DashboardSection
              title="UTM Content-fordeling"
              icon={<Link2 size={18} />}
              description="Ytelse per annonseinnhold eller UTM-content-tag"
              badge={contentBreakdown.length}
              testId="section-utm-content"
            >
              <div className="overflow-x-auto">
                <table className="w-full" data-testid="table-utm-content">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50">
                      <th className="text-left text-[10px] font-medium text-stone-500 px-3 py-2">Content</th>
                      <th className="text-left text-[10px] font-medium text-stone-500 px-3 py-2">Ordrer</th>
                      <th className="text-right text-[10px] font-medium text-stone-500 px-3 py-2">Omsetning</th>
                      <th className="text-right text-[10px] font-medium text-stone-500 px-3 py-2">Andel</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contentBreakdown.sort((a, b) => b.revenue - a.revenue).map((c, i) => {
                      const totalRev = contentBreakdown.reduce((s, x) => s + x.revenue, 0);
                      const pct = totalRev > 0 ? ((c.revenue / totalRev) * 100).toFixed(1) : "0";
                      return (
                        <tr key={c.content} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-content-${i}`}>
                          <td className="px-3 py-2.5 text-xs font-medium text-stone-800 max-w-[200px] truncate">{c.content}</td>
                          <td className="px-3 py-2.5 text-xs text-stone-600">{c.orders}</td>
                          <td className="px-3 py-2.5 text-xs text-stone-800 font-medium text-right">{formatKr(c.revenue)}</td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <div className="w-12 h-1.5 bg-stone-100 overflow-hidden">
                                <div className="h-full bg-[#D4AF37]" style={{ width: `${pct}%` }} />
                              </div>
                              <span className="text-[10px] text-stone-500">{pct}%</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </DashboardSection>
          )}

          <DashboardSection
            title="Landingssider"
            icon={<Link2 size={18} />}
            description="Hvilke landingssider genererer flest ordrer"
            testId="section-landing-pages"
          >
            <LandingPageBreakdown orders={orders} />
          </DashboardSection>
        </>
      )}
    </div>
  );
}

function LandingPageBreakdown({ orders }: { orders: any[] }) {
  const breakdown = orders.reduce((acc: Record<string, { count: number; revenue: number }>, o) => {
    const page = o.landingPage || "(ukjent)";
    const short = page.replace(/^https?:\/\/[^/]+/, "").split("?")[0] || "/";
    if (!acc[short]) acc[short] = { count: 0, revenue: 0 };
    acc[short].count++;
    acc[short].revenue += (o.orderValue || 0);
    return acc;
  }, {});

  const sorted = Object.entries(breakdown)
    .map(([page, data]) => ({ page, ...data }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  if (sorted.length === 0) {
    return <p className="text-sm text-stone-400 italic py-4 text-center">Ingen landingsside-data tilgjengelig</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full" data-testid="table-landing-pages">
        <thead>
          <tr className="border-b border-stone-200 bg-stone-50">
            <th className="text-left text-[10px] font-medium text-stone-500 px-3 py-2">Side</th>
            <th className="text-left text-[10px] font-medium text-stone-500 px-3 py-2">Ordrer</th>
            <th className="text-right text-[10px] font-medium text-stone-500 px-3 py-2">Omsetning</th>
            <th className="text-right text-[10px] font-medium text-stone-500 px-3 py-2">Konv. andel</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((item, i) => {
            const totalOrders = orders.length;
            const pct = totalOrders > 0 ? ((item.count / totalOrders) * 100).toFixed(1) : "0";
            return (
              <tr key={item.page} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-landing-${i}`}>
                <td className="px-3 py-2.5 text-xs font-medium text-stone-800 max-w-[250px] truncate font-mono">{item.page}</td>
                <td className="px-3 py-2.5 text-xs text-stone-600">{item.count}</td>
                <td className="px-3 py-2.5 text-xs text-stone-800 font-medium text-right">{formatKr(item.revenue)}</td>
                <td className="px-3 py-2.5 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <div className="w-12 h-1.5 bg-stone-100 overflow-hidden">
                      <div className="h-full bg-[#D4AF37]" style={{ width: `${Math.min(Number(pct), 100)}%` }} />
                    </div>
                    <span className="text-[10px] text-stone-500">{pct}%</span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
