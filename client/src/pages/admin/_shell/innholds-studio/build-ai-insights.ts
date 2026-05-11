import type { TFunction } from "i18next";
import type { ContentStats, AiQueueAnomaly } from "@/hooks/useAdminApi";
import { formatMinutes } from "./helpers";

export interface AiInsight {
  tone: "kritisk" | "mulighet" | "advarsel";
  label: string;
  text: string;
  sub?: string;
  onClick?: () => void;
  testId?: string;
}

export function buildAiInsights({
  stats,
  anomaly,
  goto,
  t,
}: {
  stats: ContentStats | undefined;
  anomaly: AiQueueAnomaly | undefined;
  goto: (id: string) => () => void;
  t: TFunction;
}): AiInsight[] {
  const items: AiInsight[] = [];
  if (!stats) return items;
  if (stats.needsReview > 0) {
    items.push({
      tone: stats.needsReview > 10 ? "kritisk" : "advarsel",
      label: "REVIEW-KØ",
      text: t("innholdsStudio.statsneedsReviewElementerVenterPaaReview", { statsneedsReview: stats.needsReview }),
      sub: "Auto-tildeling kjører hver time. Dekker vakuum mens du sover.",
      onClick: goto("review"),
      testId: "ai-insight-review",
    });
  }
  if (stats.lastPublished) {
    items.push({
      tone: "mulighet",
      label: "SIST PUBLISERT",
      text: stats.lastPublished.title,
      sub: stats.lastPublished.publishedAt
        ? t("innholdsStudio.publisertFormatrelativeStatsLastpublishedPublished", { statslastPublishedsl: stats.lastPublished.slug })
        : t("innholdsStudio.publisertPaaStatslastpublishedsl", { statslastPublishedsl: stats.lastPublished.slug }),
      onClick: goto("art"),
      testId: "ai-insight-sist",
    });
  }
  if (stats.queued > 0) {
    const sub = anomaly?.anomaly
      ? `⚠ Eldste element ${formatMinutes(anomaly.oldestAgeMinutes)} gammelt — sjekk pipeline.`
      : "Pipelines kjører — auto-publish frigjør planlagte utkast.";
    items.push({
      tone: anomaly?.anomaly ? "kritisk" : "mulighet",
      label: "AI-KØ",
      text: t("innholdsStudio.statsqueuedElementerIAiGenereringskoe", { statsqueued: stats.queued }),
      sub,
      onClick: goto("auto"),
      testId: "ai-insight-ai-ko",
    });
  }
  return items;
}
