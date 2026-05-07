import { useQuery } from "@tanstack/react-query";
import { Zap, Clock, CheckCircle2, AlertTriangle, ArrowRight } from "lucide-react";

import { useTranslation } from "react-i18next";
interface DashboardData {
  config: {
    enabled: boolean;
    scheduleDayOfWeek: number;
    scheduleHour: number;
    lastRunAt: string | null;
    nextRunAt: string | null;
  };
  lastRun: {
    id: string;
    status: string;
    textsGenerated: number;
    imagesGenerated: number;
    videosGenerated: number;
    landingPagesGenerated: number;
    qualityGatePassRate: number | null;
    approvedCount: number;
    rejectedCount: number;
    pendingCount: number;
    startedAt: string;
  } | null;
  pendingReviewCount: number;
  totalRunsCount: number;
}

const DAY_NAMES = [t("autopilotDashboardWidget:soen"), "Man", "Tir", "Ons", "Tor", "Fre", t("autopilotDashboardWidget:loer")];

interface AutopilotDashboardWidgetProps {
  onNavigate?: (tab: string, sub?: string) => void;
}

export function AutopilotDashboardWidget({ onNavigate }: AutopilotDashboardWidgetProps) {
  const { data, isLoading } = useQuery<DashboardData>({
    queryKey: ["/api/autopilot/dashboard"],
    refetchInterval: 60000,
  });

  if (isLoading) {
    return (
      <div className="bg-white rounded-none border border-stone-200 p-5 animate-pulse" data-testid="widget-autopilot-loading">
        <div className="h-5 bg-stone-200 rounded w-1/3 mb-4" />
        <div className="h-4 bg-stone-100 rounded w-1/2 mb-2" />
        <div className="h-4 bg-stone-100 rounded w-2/3" />
      </div>
    );
  }

  if (!data) return null;

  const { config, lastRun, pendingReviewCount } = data;
  const totalGenerated = lastRun
    ? (lastRun.textsGenerated || 0) + (lastRun.imagesGenerated || 0) + (lastRun.videosGenerated || 0) + (lastRun.landingPagesGenerated || 0)
    : 0;

  return (
    <div className="bg-white rounded-none border border-stone-200 p-5" data-testid="widget-autopilot-dashboard">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className={`w-8 h-8 rounded-none flex items-center justify-center ${config.enabled ? "bg-stone-100" : "bg-stone-100"}`}>
            <Zap className={`w-4 h-4 ${config.enabled ? "text-stone-500" : "text-stone-400"}`} />
          </div>
          <div>
            <h3 className="font-semibold text-stone-700 text-sm">Ukentlig Autopilot</h3>
            <span className={`text-xs ${config.enabled ? "text-[#D4AF37]" : "text-stone-400"}`}>
              {config.enabled ? "Aktiv" : "Pauset"}
            </span>
          </div>
        </div>
        {pendingReviewCount > 0 && (
          <span className="bg-stone-100 text-stone-600 px-2.5 py-1 rounded-sm text-xs font-bold" data-testid="badge-pending-count">
            {pendingReviewCount} venter
          </span>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between text-sm">
          <span className="text-stone-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            {t("autopilotDashboardWidget:nesteKjoering")}
          </span>
          <span className="text-stone-700 font-medium">
            {config.nextRunAt
              ? new Date(config.nextRunAt).toLocaleDateString("nb-NO", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
              : `${DAY_NAMES[config.scheduleDayOfWeek]} kl. ${String(config.scheduleHour).padStart(2, "0")}:00`}
          </span>
        </div>

        {lastRun && (
          <>
            <div className="flex items-center justify-between text-sm">
              <span className="text-stone-500 flex items-center gap-1.5">
                {lastRun.status === "completed" ? <CheckCircle2 className="w-3.5 h-3.5 text-[#D4AF37]" /> : <AlertTriangle className="w-3.5 h-3.5 text-stone-500" />}
                {t("autopilotDashboardWidget:sisteKjoering")}
              </span>
              <span className="text-stone-600">
                {new Date(lastRun.startedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })} — {totalGenerated} assets
              </span>
            </div>

            {lastRun.qualityGatePassRate != null && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-stone-500">Quality Gate</span>
                <div className="flex items-center gap-2">
                  <div className="w-20 h-2 bg-stone-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${lastRun.qualityGatePassRate >= 70 ? "bg-[#D4AF37]" : lastRun.qualityGatePassRate >= 40 ? "bg-stone-400" : "bg-stone-500"}`}
                      style={{ width: `${lastRun.qualityGatePassRate}%` }}
                    />
                  </div>
                  <span className="text-stone-600 font-medium text-xs">{lastRun.qualityGatePassRate}%</span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-sm">
              <span className="text-stone-500">Godkjenning</span>
              <span className="text-stone-600">
                <span className="text-[#D4AF37] font-medium">{lastRun.approvedCount}</span>
                {" / "}
                <span className="text-stone-500">{lastRun.rejectedCount}</span>
                {" / "}
                <span className="text-stone-500">{lastRun.pendingCount}</span>
              </span>
            </div>
          </>
        )}
      </div>

      {pendingReviewCount > 0 && (
        <button
          onClick={() => onNavigate?.("markedsforing", "autopilot-review")}
          className="mt-4 w-full flex items-center justify-center gap-2 px-4 py-2 bg-stone-50 text-stone-600 rounded-none text-sm font-medium hover:bg-stone-100 transition"
          data-testid="button-goto-review"
        >
          {t("autopilotDashboardWidget:gaaTilReviewKoe")}
          <ArrowRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
