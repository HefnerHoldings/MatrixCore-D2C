import type { TFunction } from "i18next";
import type { ContentStats, AiQueueAnomaly, TopicGap } from "@/hooks/useAdminApi";
import { formatMinutes } from "./helpers";

export interface AiInsightAction {
  label: string;
  onClick: () => void;
  pending?: boolean;
  tone?: "primary" | "neutral" | "danger";
  testId?: string;
}

export interface AiInsight {
  tone: "kritisk" | "mulighet" | "advarsel";
  label: string;
  text: string;
  sub?: string;
  onClick?: () => void;
  testId?: string;
  // Task #2189 — handlingsbare anbefalinger. Primær-knapp utfører handlingen
  // direkte (POST /api/admin/review/.../approve, autofyll-trigger osv.) i
  // stedet for å bare navigere brukeren videre.
  primaryAction?: AiInsightAction;
  secondaryAction?: AiInsightAction;
}

export function buildAiInsights({
  stats,
  anomaly,
  topicGaps,
  goto,
  t,
  onApproveTopReview,
  onSeedFromGap,
  pendingApprove,
  pendingSeedGapId,
}: {
  stats: ContentStats | undefined;
  anomaly: AiQueueAnomaly | undefined;
  topicGaps?: TopicGap[];
  goto: (id: string) => () => void;
  t: TFunction;
  onApproveTopReview?: () => void;
  onSeedFromGap?: (gap: TopicGap) => void;
  pendingApprove?: boolean;
  pendingSeedGapId?: string | null;
}): AiInsight[] {
  const items: AiInsight[] = [];
  if (!stats) return items;
  if (stats.needsReview > 0) {
    items.push({
      tone: stats.needsReview > 10 ? "kritisk" : "advarsel",
      label: "REVIEW-KØ",
      text: t("innholdsStudio.itemsAwaitingReview", { count: stats.needsReview }),
      sub: "Auto-tildeling kjører hver time. Dekker vakuum mens du sover.",
      onClick: goto("review"),
      testId: "ai-insight-review",
      primaryAction: onApproveTopReview
        ? {
            label: pendingApprove ? "Godkjenner…" : "Godkjenn topp 3",
            onClick: onApproveTopReview,
            pending: pendingApprove,
            tone: "primary",
            testId: "btn-insight-approve-top",
          }
        : undefined,
      secondaryAction: {
        label: "Vis detaljer",
        onClick: goto("review"),
        tone: "neutral",
        testId: "btn-insight-review-details",
      },
    });
  }
  if (stats.lastPublished) {
    items.push({
      tone: "mulighet",
      label: "SIST PUBLISERT",
      text: stats.lastPublished.title,
      sub: stats.lastPublished.publishedAt
        ? t("innholdsStudio.publisert", { publishedRelative: new Date(stats.lastPublished.publishedAt).toLocaleDateString("nb-NO"), statslastPublishedsl: stats.lastPublished.slug })
        : t("innholdsStudio.publisertPaaSlug", { statslastPublishedsl: stats.lastPublished.slug }),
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
      text: t("innholdsStudio.elementerAi", { statsqueued: stats.queued }),
      sub,
      onClick: goto("auto"),
      testId: "ai-insight-ai-ko",
      primaryAction: {
        label: "Åpne AI-kø",
        onClick: goto("auto"),
        tone: "primary",
        testId: "btn-insight-open-queue",
      },
    });
  }
  // Task #2189 — proaktive forslag fra tema-hull. Sikrer at vi alltid kan
  // tilby ≥3 anbefalinger selv når review-/AI-kø er tomme.
  if (topicGaps && topicGaps.length > 0 && items.length < 3) {
    for (const gap of topicGaps.slice(0, 3 - items.length)) {
      items.push({
        tone: gap.articleCount < 3 ? "kritisk" : "advarsel",
        label: "TEMA-HULL",
        text: `${gap.categoryName} — kun ${gap.articleCount} artikler`,
        sub: gap.suggestedKeyword
          ? `AI foreslår nytt tema: «${gap.suggestedKeyword}»`
          : "Lag en ny artikkel for å dekke kategorien.",
        onClick: goto("clusters"),
        testId: `ai-insight-gap-${gap.categoryId}`,
        primaryAction: onSeedFromGap
          ? {
              label: pendingSeedGapId === gap.categoryId ? "Legger i kø…" : "Lag artikkel om dette gapet",
              onClick: () => onSeedFromGap(gap),
              pending: pendingSeedGapId === gap.categoryId,
              tone: "primary",
              testId: `btn-insight-seed-gap-${gap.categoryId}`,
            }
          : undefined,
        secondaryAction: {
          label: "Vis cluster",
          onClick: goto("clusters"),
          tone: "neutral",
          testId: `btn-insight-gap-cluster-${gap.categoryId}`,
        },
      });
    }
  }
  return items;
}
