import { ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowUpRight, ArrowDownRight, AlertTriangle } from "lucide-react";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { pctChange } from "./formatters";

interface KPICardProps {
  icon: ReactNode;
  iconBg?: string;
  iconColor?: string;
  label: string;
  value: string | number;
  subValue?: string;
  current?: number;
  previous?: number;
  comparisonLabel?: string;
  invert?: boolean;
  tooltip?: string;
  sparkline?: ReactNode;
  onClick?: () => void;
  delay?: number;
  testId?: string;
  orbId?: string;
  lastUpdated?: Date | null;
  isStale?: boolean;
  isError?: boolean;
  isCachedFallback?: boolean;
}

export function KPICard({
  icon,
  iconBg = "bg-stone-50",
  iconColor = "text-[#D4AF37]",
  label,
  value,
  subValue,
  current,
  previous,
  comparisonLabel,
  invert = false,
  tooltip,
  sparkline,
  onClick,
  delay = 0,
  testId,
  orbId,
  lastUpdated,
  isStale,
  isError,
  isCachedFallback,
}: KPICardProps) {
  const change = current !== undefined && previous !== undefined ? pctChange(current, previous) : null;
  const positive = change !== null ? (invert ? change < 0 : change > 0) : false;
  const neutral = change === 0;

  const timeStr = lastUpdated
    ? `Sist oppdatert kl. ${lastUpdated.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}`
    : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className={`bg-white p-5 ${onClick ? "cursor-pointer hover:bg-stone-50 transition-colors" : ""} ${isCachedFallback ? "ring-1 ring-inset ring-stone-200" : ""}`}
      onClick={onClick}
      data-testid={testId}
      {...(orbId ? { "data-orb-id": orbId } : {})}
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5">
          <div className={`w-8 h-8 ${iconBg} flex items-center justify-center ${iconColor}`}>
            {icon}
          </div>
          <span className="text-[11px] font-medium text-stone-500 uppercase tracking-wide">
            {label}
          </span>
          {tooltip && <InfoTooltip text={tooltip} />}
        </div>
        {change !== null && (
          <span
            className={`inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
              neutral ? "text-stone-400" : positive ? "text-[#C9A432]" : "text-red-600"
            }`}
            data-testid="indicator-change"
            title={comparisonLabel || "vs forrige periode"}
          >
            {!neutral && (change > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />)}
            {change > 0 ? "+" : ""}
            {change}%
          </span>
        )}
      </div>
      <div className="flex items-end justify-between">
        <div>
          <p className="text-2xl font-bold text-stone-900 tracking-tight">{value}</p>
          {subValue && <p className="text-[10px] text-stone-400 mt-0.5">{subValue}</p>}
          {isCachedFallback && (
            <p className="flex items-center gap-1 text-[10px] text-stone-500 mt-1" data-testid="indicator-cached-fallback">
              <AlertTriangle size={10} />
              Feilet — bruker cached data
            </p>
          )}
          {timeStr && (
            <p className={`text-[9px] mt-1 ${isStale ? "text-stone-400" : "text-stone-300"}`} data-testid="text-last-updated">
              {timeStr}
            </p>
          )}
        </div>
        {sparkline && <div className="w-20 h-6 opacity-60">{sparkline}</div>}
      </div>
    </motion.div>
  );
}

export function KPIGrid({ children, cols = 5 }: { children: ReactNode; cols?: number }) {
  const gridClass = cols === 4
    ? "grid grid-cols-2 lg:grid-cols-4 gap-px bg-stone-200 border-y border-stone-200"
    : cols === 3
    ? "grid grid-cols-1 sm:grid-cols-3 gap-px bg-stone-200 border-y border-stone-200"
    : "grid grid-cols-2 lg:grid-cols-5 gap-px bg-stone-200 border-y border-stone-200";
  return <div className={gridClass}>{children}</div>;
}

export function KPISkeleton() {
  return (
    <div className="bg-white p-5" data-testid="skeleton-kpi">
      <div className="flex items-center gap-1.5 mb-3">
        <div className="w-8 h-8 bg-stone-100 animate-pulse rounded" />
        <div className="h-3 w-16 bg-stone-100 animate-pulse rounded" />
      </div>
      <div className="space-y-2">
        <div className="h-7 w-20 bg-stone-200 animate-pulse rounded" />
        <div className="h-3 w-28 bg-stone-100 animate-pulse rounded" />
        <div className="h-2 w-16 bg-stone-50 animate-pulse rounded" />
      </div>
    </div>
  );
}
