import { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

interface DashboardSectionProps {
  title: string;
  icon: ReactNode;
  children: ReactNode;
  onExpand?: () => void;
  expandLabel?: string;
  badge?: string | number;
  compact?: boolean;
  delay?: number;
  testId?: string;
  description?: string;
}

export function DashboardSection({
  title,
  icon,
  children,
  onExpand,
  expandLabel,
  badge,
  compact = false,
  delay = 0,
  testId,
  description,
}: DashboardSectionProps) {
  const { t } = useTranslation();
  const resolvedExpandLabel = expandLabel ?? t("shared.dashboardSection.expandLabel", t("dashboardSection:aapne"));

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.3 }}
      className="bg-white border border-stone-200 mb-4"
      data-testid={testId}
    >
      <div className={`flex items-center justify-between ${compact ? "px-4 py-3" : "px-5 py-4"} border-b border-stone-100`}>
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 flex items-center justify-center text-[#D4AF37]">
            {icon}
          </div>
          <div>
            <span className="text-[13px] font-semibold text-stone-900">{title}</span>
            {description && <p className="text-[11px] text-stone-400 mt-0.5">{description}</p>}
          </div>
          {badge !== undefined && (
            <span className="text-[10px] font-semibold px-2 py-0.5 bg-stone-100 text-stone-600" data-testid="badge-count">
              {badge}
            </span>
          )}
        </div>
        {onExpand && (
          <button
            onClick={onExpand}
            className="flex items-center gap-1 text-[12px] font-medium text-stone-500 hover:text-[#D4AF37] transition-colors"
            data-testid="btn-expand-section"
          >
            {resolvedExpandLabel}
            <ArrowRight size={12} />
          </button>
        )}
      </div>
      <div className={compact ? "px-4 py-3" : "px-5 py-4"}>
        {children}
      </div>
    </motion.div>
  );
}
