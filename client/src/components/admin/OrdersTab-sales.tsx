import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ShoppingCart,
  TrendingUp,
  DollarSign,
  Package,
  Truck,
  BarChart3,
  Target,
  Timer,
  FileText,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/admin-utils";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { type PeriodSelection } from "@/components/admin/shared/PeriodSelector";
import { KPICard, KPIGrid } from "@/components/admin/shared/KPICard";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { formatKrCompact } from "@/lib/admin-utils";
import { type SalesDashboardData } from "./OrdersTab-types";

function MiniSparkline({ data, color = "#D4AF37" }: { data: number[]; color?: string }) {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const w = 80;
  const h = 24;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - min) / range) * (h - 4) - 2;
    return `${x},${y}`;
  });
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SalesKPISection({ period }: { period: PeriodSelection }) {
  const { t } = useTranslation();
  const { data: dashboard } = useQuery<SalesDashboardData>({
    queryKey: ["sales-dashboard", period.from.toISOString(), period.to.toISOString(), period.compareFrom.toISOString(), period.compareTo.toISOString()],
    queryFn: async () => {
      return apiRequest<SalesDashboardData>(
        `/api/orders/sales-dashboard?from=${period.from.toISOString()}&to=${period.to.toISOString()}&compareFrom=${period.compareFrom.toISOString()}&compareTo=${period.compareTo.toISOString()}`
      );
    },
  });

  const dailyOrders = dashboard?.dailySales?.map(d => d.orders) || [];
  const dailyRevenue = dashboard?.dailySales?.map(d => d.revenue) || [];

  const cur = dashboard?.current;
  const prev = dashboard?.previous;

  return (
    <DashboardSection
      title={t("orders.salesKpis.title")}
      icon={<TrendingUp size={18} />}
      testId="section-sales-kpis"
      description={t("orders.salesKpis.description")}
    >
      <KPIGrid cols={3}>
        <KPICard
          icon={<ShoppingCart size={16} />}
          label={t("orders.salesKpis.sales")}
          value={cur?.totalSales?.toLocaleString("nb-NO") || "0"}
          subValue={cur?.cancelledOrders ? t("orders.salesKpis.cancelledSuffix", { count: cur.cancelledOrders }) : undefined}
          current={cur?.totalSales}
          previous={prev?.totalSales}
          tooltip={t("orders.salesKpis.salesTooltip")}
          sparkline={<MiniSparkline data={dailyOrders} />}
          testId="kpi-total-sales"
          delay={0}
        />
        <KPICard
          icon={<DollarSign size={16} />}
          label={t("orders.salesKpis.grossRevenue")}
          value={formatKrCompact(cur?.grossRevenue || 0)}
          current={cur?.grossRevenue}
          previous={prev?.grossRevenue}
          tooltip={t("orders.salesKpis.grossRevenueTooltip")}
          sparkline={<MiniSparkline data={dailyRevenue} />}
          testId="kpi-gross-revenue"
          delay={0.05}
        />
        <KPICard
          icon={<Package size={16} />}
          label={t("orders.salesKpis.productRevenue")}
          value={formatKrCompact(cur?.productRevenue || 0)}
          current={cur?.productRevenue}
          previous={prev?.productRevenue}
          tooltip={t("orders.salesKpis.productRevenueTooltip")}
          testId="kpi-product-revenue"
          delay={0.1}
        />
        <KPICard
          icon={<Truck size={16} />}
          label={t("orders.salesKpis.shippingRevenue")}
          value={formatKrCompact(cur?.shippingRevenue || 0)}
          current={cur?.shippingRevenue}
          previous={prev?.shippingRevenue}
          tooltip={t("orders.salesKpis.shippingRevenueTooltip")}
          testId="kpi-shipping-revenue"
          delay={0.15}
        />
        <KPICard
          icon={<BarChart3 size={16} />}
          label={t("orders.salesKpis.avgOrderValue")}
          value={formatKrCompact(cur?.avgOrderValue || 0)}
          current={cur?.avgOrderValue}
          previous={prev?.avgOrderValue}
          tooltip={t("orders.salesKpis.avgOrderValueTooltip")}
          testId="kpi-avg-order-value"
          delay={0.2}
        />
        <KPICard
          icon={<TrendingUp size={16} />}
          label={t("orders.salesKpis.ordersPerDay")}
          value={cur?.ordersPerDay?.toFixed(1) || "0"}
          current={cur?.ordersPerDay}
          previous={prev?.ordersPerDay}
          tooltip={t("orders.salesKpis.ordersPerDayTooltip")}
          testId="kpi-orders-per-day"
          delay={0.25}
        />
      </KPIGrid>
    </DashboardSection>
  );
}

function HorizontalBar({ label, value, max, total }: { label: string; value: number; max: number; total: number }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const share = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3" data-testid={`bar-${label}`}>
      <span className="text-xs text-stone-600 w-16 text-right font-medium shrink-0">{label}</span>
      <div className="flex-1 h-5 bg-stone-100 relative overflow-hidden">
        <div
          className="h-full bg-[#D4AF37]/30 transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
        <div
          className="absolute inset-0 h-full bg-[#D4AF37] transition-all duration-500"
          style={{ width: `${pct * 0.7}%`, opacity: 0.6 }}
        />
      </div>
      <span className="text-xs text-stone-800 font-semibold w-8 text-right shrink-0">{value}</span>
      <span className="text-[10px] text-stone-400 w-10 text-right shrink-0">{share}%</span>
    </div>
  );
}

export function UserPatternsSection({ period }: { period: PeriodSelection }) {
  const { t } = useTranslation();
  const { data: dashboard } = useQuery<SalesDashboardData>({
    queryKey: ["sales-dashboard", period.from.toISOString(), period.to.toISOString(), period.compareFrom.toISOString(), period.compareTo.toISOString()],
    queryFn: async () => {
      return apiRequest<SalesDashboardData>(
        `/api/orders/sales-dashboard?from=${period.from.toISOString()}&to=${period.to.toISOString()}&compareFrom=${period.compareFrom.toISOString()}&compareTo=${period.compareTo.toISOString()}`
      );
    },
  });

  const patterns = dashboard?.userPatterns;

  const pageDistSorted = useMemo(() => {
    if (!patterns?.pageCountDistribution) return [];
    const order = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10+"];
    return [...patterns.pageCountDistribution].sort((a, b) => {
      const ia = order.indexOf(a.pages);
      const ib = order.indexOf(b.pages);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [patterns?.pageCountDistribution]);

  const timeDistSorted = useMemo(() => {
    if (!patterns?.timeDistribution) return [];
    const order = ["<1min", "1-5min", "5-15min", "15-30min", "30-60min", "60min+"];
    return [...patterns.timeDistribution].sort((a, b) => {
      const ia = order.indexOf(a.bucket);
      const ib = order.indexOf(b.bucket);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [patterns?.timeDistribution]);

  const pageMax = useMemo(() => Math.max(...(pageDistSorted.map(d => d.count)), 1), [pageDistSorted]);
  const pageTotal = useMemo(() => pageDistSorted.reduce((s, d) => s + d.count, 0), [pageDistSorted]);
  const timeMax = useMemo(() => Math.max(...(timeDistSorted.map(d => d.count)), 1), [timeDistSorted]);
  const timeTotal = useMemo(() => timeDistSorted.reduce((s, d) => s + d.count, 0), [timeDistSorted]);

  const formatTimeBucket = (bucket: string) => {
    const keys: Record<string, string> = {
      "<1min": "lt1",
      "1-5min": "1to5",
      "5-15min": "5to15",
      "15-30min": "15to30",
      "30-60min": "30to60",
      "60min+": "60plus",
    };
    const k = keys[bucket];
    return k ? t(`orders.userPatterns.timeBuckets.${k}`) : bucket;
  };

  const formatAvgTime = (seconds: number) => {
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hours}t ${mins}m`;
  };

  if (!patterns) {
    return (
      <DashboardSection
        title={t("orders.userPatterns.title")}
        icon={<Users size={18} />}
        testId="section-user-patterns"
        description={t("orders.userPatterns.description")}
      >
        <p className="text-stone-400 text-sm text-center py-6" data-testid="text-patterns-empty">{t("orders.userPatterns.noData")}</p>
      </DashboardSection>
    );
  }

  return (
    <DashboardSection
      title={t("orders.userPatterns.title")}
      icon={<Users size={18} />}
      testId="section-user-patterns"
      description={t("orders.userPatterns.description")}
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div data-testid="panel-pages-before-purchase">
          <div className="flex items-center gap-2 mb-3">
            <FileText size={14} className="text-[#D4AF37]" />
            <h4 className="text-[12px] font-semibold text-stone-800">{t("orders.userPatterns.pagesBeforePurchase")}</h4>
          </div>
          <div className="bg-stone-50 border border-stone-100 px-3 py-2 mb-3 flex items-center justify-between">
            <span className="text-[11px] text-stone-500">{t("orders.userPatterns.average")}</span>
            <span className="text-sm font-bold text-stone-900" data-testid="text-avg-pages">{t("orders.userPatterns.pagesUnit", { count: patterns.avgPagesBeforePurchase })}</span>
          </div>
          <div className="space-y-1.5">
            {pageDistSorted.length > 0 ? (
              pageDistSorted.map((d) => (
                <HorizontalBar
                  key={d.pages}
                  label={d.pages === "10+" ? t("orders.userPatterns.tenPlus") : t("orders.userPatterns.pagesShortUnit", { count: d.pages })}
                  value={d.count}
                  max={pageMax}
                  total={pageTotal}
                />
              ))
            ) : (
              <p className="text-[11px] text-stone-400 text-center py-2">{t("orders.userPatterns.noDataShort")}</p>
            )}
          </div>
        </div>

        <div data-testid="panel-time-to-convert">
          <div className="flex items-center gap-2 mb-3">
            <Timer size={14} className="text-[#D4AF37]" />
            <h4 className="text-[12px] font-semibold text-stone-800">{t("orders.userPatterns.timeToConvert")}</h4>
          </div>
          <div className="bg-stone-50 border border-stone-100 px-3 py-2 mb-3 flex items-center justify-between">
            <span className="text-[11px] text-stone-500">{t("orders.userPatterns.average")}</span>
            <span className="text-sm font-bold text-stone-900" data-testid="text-avg-time">{formatAvgTime(patterns.avgTimeToConvert)}</span>
          </div>
          <div className="space-y-1.5">
            {timeDistSorted.length > 0 ? (
              timeDistSorted.map((d) => (
                <HorizontalBar
                  key={d.bucket}
                  label={formatTimeBucket(d.bucket)}
                  value={d.count}
                  max={timeMax}
                  total={timeTotal}
                />
              ))
            ) : (
              <p className="text-[11px] text-stone-400 text-center py-2">{t("orders.userPatterns.noDataShort")}</p>
            )}
          </div>
        </div>

        <div data-testid="panel-persuasion-pages">
          <div className="flex items-center gap-2 mb-3">
            <Target size={14} className="text-[#D4AF37]" />
            <h4 className="text-[12px] font-semibold text-stone-800">{t("orders.userPatterns.persuasionPages")}</h4>
            <InfoTooltip text={t("orders.userPatterns.persuasionTooltip")} />
          </div>
          <p className="text-[10px] text-stone-400 mb-3">{t("orders.userPatterns.persuasionSubtitle")}</p>
          {patterns.persuasionPages && patterns.persuasionPages.length > 0 ? (
            <div className="space-y-2">
              {patterns.persuasionPages.map((p, idx) => (
                <div
                  key={p.page}
                  className="flex items-center gap-2 py-1.5 px-2 bg-stone-50 border border-stone-100"
                  data-testid={`row-persuasion-page-${idx}`}
                >
                  <span className="text-[10px] font-bold text-[#D4AF37] w-4 text-center">{idx + 1}</span>
                  <span className="text-xs text-stone-700 flex-1 truncate" title={p.page}>{p.page}</span>
                  <span className="text-xs font-semibold text-stone-800">{p.count}</span>
                  <span className="text-[10px] text-stone-400">{t("orders.userPatterns.purchases")}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-stone-400 text-center py-2">{t("orders.userPatterns.noDataShort")}</p>
          )}
        </div>
      </div>
    </DashboardSection>
  );
}
