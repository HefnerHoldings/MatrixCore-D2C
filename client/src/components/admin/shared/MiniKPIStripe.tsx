import { ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowUpRight, ArrowDownRight } from "lucide-react";

interface MiniKPIItem {
  label: string;
  value: string | number;
  trend?: number;
  icon?: ReactNode;
  orbId?: string;
}

interface MiniKPIStripeProps {
  items: MiniKPIItem[];
  delay?: number;
}

export function MiniKPIStripe({ items, delay = 0 }: MiniKPIStripeProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.3 }}
      className="grid gap-px bg-stone-200 border border-stone-200 mb-5"
      style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}
      data-testid="panel-kpi-stripe"
    >
      {items.map((item, i) => (
        <div key={i} className="bg-white px-4 py-3" {...(item.orbId ? { "data-orb-id": item.orbId } : {})}>
          <div className="flex items-center gap-1.5 mb-1">
            {item.icon && (
              <div className="text-[#D4AF37]">{item.icon}</div>
            )}
            <span className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              {item.label}
            </span>
          </div>
          <div className="flex items-end gap-2">
            <span className="text-lg font-bold text-stone-900 tabular-nums">
              {item.value}
            </span>
            {item.trend !== undefined && item.trend !== 0 && (
              <span className={`inline-flex items-center gap-0.5 text-[10px] font-medium ${item.trend > 0 ? "text-[#D4AF37]" : "text-stone-500"}`}>
                {item.trend > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                {item.trend > 0 ? "+" : ""}{item.trend}%
              </span>
            )}
          </div>
        </div>
      ))}
    </motion.div>
  );
}

export function MiniKPIStripeSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div
      className="grid gap-px bg-stone-200 border border-stone-200 mb-5"
      style={{ gridTemplateColumns: `repeat(${count}, 1fr)` }}
    >
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="bg-white px-4 py-3 animate-pulse">
          <div className="h-3 w-16 bg-stone-100 mb-2" />
          <div className="h-5 w-20 bg-stone-200" />
        </div>
      ))}
    </div>
  );
}
