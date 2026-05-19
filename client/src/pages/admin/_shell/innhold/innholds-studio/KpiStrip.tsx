import { KpiCard, type NerveAccent } from "../../shared/_shell";
import type { ContentStats, AiQueueAnomaly } from "@/hooks/useAdminApi";
import { formatMinutes } from "./helpers";
import i18n from "@/i18n";

export function KpiStrip({
  accent,
  stats,
  isSuccess,
  anomaly,
  goto,
}: {
  accent: NerveAccent;
  stats: ContentStats | undefined;
  isSuccess: boolean;
  anomaly: AiQueueAnomaly | undefined;
  goto: (id: string) => () => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-4">
      <KpiCard
        accent={accent}
        label="ARTIKLER TOTALT"
        value={isSuccess && stats ? String(stats.totalArticles) : "—"}
        sub="hele katalog"
        icon="◎"
        onClick={goto("art")}
        testId="kpi-totalt"
      />
      <KpiCard
        accent={accent}
        label="PUBLISERT"
        value={isSuccess && stats ? String(stats.published) : "—"}
        sub={i18n.t("adminI18n.kpiStrip.liveSider", "live på sider")}
        icon="✓"
        onClick={goto("kalender")}
        testId="kpi-publisert"
      />
      <KpiCard
        accent={accent}
        label="VENTER REVIEW"
        value={isSuccess && stats ? String(stats.needsReview) : "—"}
        sub={i18n.t("adminI18n.kpiStrip.autoTildeling", "auto-tildeling kjører hver time")}
        deltaTone={stats && stats.needsReview > 0 ? "down" : "neutral"}
        icon="!"
        onClick={goto("review")}
        testId="kpi-review"
      />
      <div className="relative">
        <KpiCard
          accent={accent}
          label={i18n.t("adminI18n.kpiStrip.iAiKo", "I AI-KØ")}
          value={isSuccess && stats ? String(stats.queued) : "—"}
          sub={
            anomaly?.anomaly
              ? `Eldste ${formatMinutes(anomaly.oldestAgeMinutes)} — sjekk pipeline`
              : i18n.t("adminI18n.kpiStrip.genereresNa", "genereres nå")
          }
          deltaTone={anomaly?.anomaly ? "down" : "neutral"}
          icon="↻"
          onClick={goto("auto")}
          testId="kpi-ai-ko"
        />
        {anomaly?.anomaly && (
          <span
            className="absolute top-2 right-2 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 cursor-help"
            data-testid="badge-ai-ko-anomaly"
            title={`Eldste planlagte artikkel er ${formatMinutes(anomaly.oldestAgeMinutes)} gammel — over 2-times-grensen. Sjekk content-pipeline.`}
          >
            ANOMALI
          </span>
        )}
      </div>
    </div>
  );
}
