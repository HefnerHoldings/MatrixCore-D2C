import { useState, useMemo, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  startOfQuarter,
  endOfQuarter,
  startOfYear,
  endOfYear,
  subDays,
  subWeeks,
  subMonths,
  subQuarters,
  subYears,
  differenceInDays,
} from "date-fns";

export interface PeriodSelection {
  from: Date;
  to: Date;
  compareFrom: Date;
  compareTo: Date;
}

type PeriodKey =
  | "this_week"
  | "last_7"
  | "last_14"
  | "last_30"
  | "this_month"
  | "this_quarter"
  | "this_year";

type CompareMode = "previous_period" | "same_period_last_year";

export function computePeriod(key: PeriodKey): { from: Date; to: Date } {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  switch (key) {
    case "this_week": {
      const from = startOfWeek(now, { weekStartsOn: 1 });
      return { from, to: today };
    }
    case "last_7": {
      return { from: subDays(today, 6), to: today };
    }
    case "last_14": {
      return { from: subDays(today, 13), to: today };
    }
    case "last_30": {
      return { from: subDays(today, 29), to: today };
    }
    case "this_month": {
      return { from: startOfMonth(now), to: today };
    }
    case "this_quarter": {
      return { from: startOfQuarter(now), to: today };
    }
    case "this_year": {
      return { from: startOfYear(now), to: today };
    }
  }
}

export function computeComparison(
  from: Date,
  to: Date,
  mode: CompareMode
): { compareFrom: Date; compareTo: Date } {
  if (mode === "same_period_last_year") {
    return {
      compareFrom: subYears(from, 1),
      compareTo: subYears(to, 1),
    };
  }

  const days = differenceInDays(to, from);
  const compareeTo = subDays(from, 1);
  const compareeFrom = subDays(compareeTo, days);
  return { compareFrom: compareeFrom, compareTo: compareeTo };
}

interface PeriodSelectorProps {
  value?: PeriodSelection;
  onChange: (selection: PeriodSelection) => void;
  defaultPeriod?: PeriodKey;
}

export function PeriodSelector({
  onChange,
  defaultPeriod = "last_30",
}: PeriodSelectorProps) {
  const { t } = useTranslation();
  const [activePeriod, setActivePeriod] = useState<PeriodKey>(defaultPeriod);
  const [compareMode, setCompareMode] = useState<CompareMode>("previous_period");

  const periodOptions: { key: PeriodKey; label: string }[] = [
    { key: "this_week", label: t("shared.periodSelector.thisWeek", "Denne uken") },
    { key: "last_7", label: t("shared.periodSelector.last7", "7 dager") },
    { key: "last_14", label: t("shared.periodSelector.last14", "14 dager") },
    { key: "last_30", label: t("shared.periodSelector.last30", "30 dager") },
    { key: "this_month", label: t("shared.periodSelector.thisMonth", "Denne mnd") },
    { key: "this_quarter", label: t("shared.periodSelector.thisQuarter", "Kvartalet") },
    { key: "this_year", label: t("shared.periodSelector.thisYear", t("periodSelector:iAar")) },
  ];

  const compareOptions: { key: CompareMode; label: string }[] = [
    { key: "previous_period", label: t("shared.periodSelector.previousPeriod", "Forrige periode") },
    { key: "same_period_last_year", label: t("shared.periodSelector.samePeriodLastYear", "Samme i fjor") },
  ];

  const selection = useMemo(() => {
    const { from, to } = computePeriod(activePeriod);
    const { compareFrom, compareTo } = computeComparison(from, to, compareMode);
    return { from, to, compareFrom, compareTo };
  }, [activePeriod, compareMode]);

  useEffect(() => {
    onChange(selection);
  }, []);

  const handlePeriodChange = useCallback(
    (key: PeriodKey) => {
      setActivePeriod(key);
      const { from, to } = computePeriod(key);
      const { compareFrom, compareTo } = computeComparison(from, to, compareMode);
      onChange({ from, to, compareFrom, compareTo });
    },
    [compareMode, onChange]
  );

  const handleCompareChange = useCallback(
    (mode: CompareMode) => {
      setCompareMode(mode);
      const { from, to } = computePeriod(activePeriod);
      const { compareFrom, compareTo } = computeComparison(from, to, mode);
      onChange({ from, to, compareFrom, compareTo });
    },
    [activePeriod, onChange]
  );

  return (
    <div className="flex items-center gap-3 flex-wrap" data-testid="panel-period-selector">
      <div className="flex items-center gap-1" data-testid="panel-period-options">
        {periodOptions.map((opt) => (
          <button
            key={opt.key}
            onClick={() => handlePeriodChange(opt.key)}
            className={`px-2.5 py-1 text-[11px] font-medium transition-colors ${
              activePeriod === opt.key
                ? "bg-[#D4AF37] text-black"
                : "bg-stone-100 text-stone-500 hover:bg-stone-200 hover:text-stone-700"
            }`}
            data-testid={`button-period-${opt.key}`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="w-px h-5 bg-stone-200" />

      <div className="flex items-center gap-1" data-testid="panel-compare-options">
        <span className="text-[10px] text-stone-400 mr-1">vs</span>
        {compareOptions.map((opt) => (
          <button
            key={opt.key}
            onClick={() => handleCompareChange(opt.key)}
            className={`px-2 py-1 text-[11px] font-medium transition-colors ${
              compareMode === opt.key
                ? "bg-stone-800 text-white"
                : "bg-stone-100 text-stone-500 hover:bg-stone-200 hover:text-stone-700"
            }`}
            data-testid={`button-compare-${opt.key}`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
