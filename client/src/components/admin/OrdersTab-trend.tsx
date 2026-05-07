import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { TrendingUp } from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/admin-utils";
import { type PeriodSelection } from "@/components/admin/shared/PeriodSelector";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { type SalesDashboardData } from "./OrdersTab-types";

function SalesTrendTooltip({ active, payload, label }: any) {
  if (!active || !payload || payload.length === 0) return null;
  const date = new Date(label + "T00:00:00");
  const formatted = date.toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
  return (
    <div className="bg-white border border-stone-200 p-3 text-xs" data-testid="tooltip-sales-trend">
      <p className="font-medium text-stone-800 mb-2">{formatted}</p>
      {payload.map((entry: any) => (
        <div key={entry.dataKey} className="flex items-center gap-2 mb-1">
          <span
            className="w-2.5 h-2.5 rounded-full"
            style={{ backgroundColor: entry.color }}
          />
          <span className="text-stone-600">{entry.name}:</span>
          <span className="font-medium text-stone-800">
            {entry.dataKey.includes("revenue") || entry.dataKey.includes("Revenue")
              ? `${Number(entry.value).toLocaleString("nb-NO")} kr`
              : entry.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export function DailySalesTrend({ period }: { period: PeriodSelection }) {
  const { t } = useTranslation();
  const { data: dashboardData } = useQuery<SalesDashboardData>({
    queryKey: [
      "sales-dashboard",
      period.from.toISOString(),
      period.to.toISOString(),
      period.compareFrom.toISOString(),
      period.compareTo.toISOString(),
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

  const chartData = useMemo(() => {
    if (!dashboardData) return [];

    const current = dashboardData.dailySales || [];
    const prev = dashboardData.prevDailySales || [];

    const maxLen = Math.max(current.length, prev.length);
    const merged: {
      dayIndex: number;
      date: string;
      orders: number;
      revenue: number;
      prevOrders: number | null;
      prevRevenue: number | null;
    }[] = [];

    for (let i = 0; i < maxLen; i++) {
      const c = current[i];
      const p = prev[i];
      merged.push({
        dayIndex: i,
        date: c?.date || "",
        orders: c?.orders || 0,
        revenue: c?.revenue || 0,
        prevOrders: p ? p.orders : null,
        prevRevenue: p ? p.revenue : null,
      });
    }

    return merged;
  }, [dashboardData]);

  if (!dashboardData || chartData.length === 0) {
    return (
      <DashboardSection title={t("orders.trend.title")} icon={<TrendingUp size={18} className="text-[#D4AF37]" />}>
        <p className="text-stone-500 text-sm text-center py-8" data-testid="text-sales-trend-empty">
          {t("orders.trend.noData")}
        </p>
      </DashboardSection>
    );
  }

  const formatXAxis = (dateStr: string) => {
    if (!dateStr) return "";
    const d = new Date(dateStr + "T00:00:00");
    return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
  };

  return (
    <DashboardSection title={t("orders.trend.title")} icon={<TrendingUp size={18} className="text-[#D4AF37]" />}>
      <div className="h-[320px] w-full" data-testid="chart-daily-sales-trend">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={formatXAxis}
              tick={{ fontSize: 11, fill: "#78716C" }}
              axisLine={{ stroke: "#D6D3D1" }}
              tickLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              yAxisId="left"
              tick={{ fontSize: 11, fill: "#78716C" }}
              axisLine={false}
              tickLine={false}
              width={36}
              allowDecimals={false}
            />
            <YAxis
              yAxisId="right"
              orientation="right"
              tick={{ fontSize: 11, fill: "#78716C" }}
              axisLine={false}
              tickLine={false}
              width={60}
              tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}k`}
            />
            <RechartsTooltip content={<SalesTrendTooltip />} />
            <Legend
              verticalAlign="top"
              height={36}
              iconType="line"
              wrapperStyle={{ fontSize: 11 }}
            />
            <Line
              yAxisId="left"
              type="monotone"
              dataKey="orders"
              name={t("orders.trend.ordersLine")}
              stroke="#D4AF37"
              strokeWidth={2}
              dot={{ r: 3, fill: "#D4AF37" }}
              activeDot={{ r: 5 }}
            />
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="revenue"
              name={t("orders.trend.revenueLine")}
              stroke="#1C1C1C"
              strokeWidth={2}
              dot={{ r: 3, fill: "#1C1C1C" }}
              activeDot={{ r: 5 }}
            />
            <Line
              yAxisId="left"
              type="monotone"
              dataKey="prevOrders"
              name={t("orders.trend.ordersPrevLine")}
              stroke="#D4AF37"
              strokeWidth={1.5}
              strokeDasharray="5 5"
              strokeOpacity={0.4}
              dot={false}
              connectNulls={false}
            />
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="prevRevenue"
              name={t("orders.trend.revenuePrevLine")}
              stroke="#1C1C1C"
              strokeWidth={1.5}
              strokeDasharray="5 5"
              strokeOpacity={0.4}
              dot={false}
              connectNulls={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </DashboardSection>
  );
}
