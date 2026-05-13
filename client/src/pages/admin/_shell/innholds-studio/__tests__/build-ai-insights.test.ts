// Task #2189 — handlingsbare AI-anbefalinger.
// Verifiserer at buildAiInsights produserer primære handlinger ("Godkjenn topp 3",
// "Lag artikkel om dette gapet") og at de wirres til de riktige callbacks.
import { describe, it, expect, vi } from "vitest";
import { buildAiInsights } from "../build-ai-insights";
import type { ContentStats, TopicGap } from "@/hooks/useAdminApi";

const t = ((key: string, opts?: Record<string, unknown>) => {
  if (opts) return `${key}:${JSON.stringify(opts)}`;
  return key;
}) as unknown as Parameters<typeof buildAiInsights>[0]["t"];

const baseStats: ContentStats = {
  needsReview: 5,
  scheduled: 0,
  published: 10,
  queued: 0,
  lastPublished: null,
  lastUpdatedAt: new Date().toISOString(),
} as unknown as ContentStats;

describe("buildAiInsights — handlingsbare anbefalinger", () => {
  it("legger til primaryAction 'Godkjenn topp 3' når review-kø > 0 og handler er gitt", () => {
    const onApprove = vi.fn();
    const items = buildAiInsights({
      stats: baseStats,
      anomaly: undefined,
      goto: () => () => {},
      t,
      onApproveTopReview: onApprove,
    });
    const review = items.find((i) => i.testId === "ai-insight-review");
    expect(review).toBeDefined();
    expect(review?.primaryAction).toBeDefined();
    expect(review?.primaryAction?.label).toBe("Godkjenn topp 3");
    expect(review?.primaryAction?.testId).toBe("btn-insight-approve-top");
    review?.primaryAction?.onClick();
    expect(onApprove).toHaveBeenCalledOnce();
  });

  it("viser pending-state på primaryAction når approve er underveis", () => {
    const items = buildAiInsights({
      stats: baseStats,
      anomaly: undefined,
      goto: () => () => {},
      t,
      onApproveTopReview: () => {},
      pendingApprove: true,
    });
    const review = items.find((i) => i.testId === "ai-insight-review");
    expect(review?.primaryAction?.label).toBe("Godkjenner…");
    expect(review?.primaryAction?.pending).toBe(true);
  });

  it("genererer tema-hull-anbefaling med 'Lag artikkel om dette gapet' når review-kø er tom", () => {
    const emptyStats: ContentStats = {
      ...baseStats,
      needsReview: 0,
    } as ContentStats;
    const gap: TopicGap = {
      categoryId: "cat-1",
      categoryName: "Hudpleie",
      articleCount: 1,
      suggestedKeyword: "vegansk selvbruning",
    } as TopicGap;
    const onSeed = vi.fn();
    const items = buildAiInsights({
      stats: emptyStats,
      anomaly: undefined,
      topicGaps: [gap],
      goto: () => () => {},
      t,
      onSeedFromGap: onSeed,
    });
    const gapItem = items.find((i) => i.testId === "ai-insight-gap-cat-1");
    expect(gapItem).toBeDefined();
    expect(gapItem?.primaryAction?.label).toBe("Lag artikkel om dette gapet");
    expect(gapItem?.primaryAction?.testId).toBe("btn-insight-seed-gap-cat-1");
    gapItem?.primaryAction?.onClick();
    expect(onSeed).toHaveBeenCalledWith(gap);
  });

  it("viser pending-state på riktig gap når seed-mutation er underveis", () => {
    const emptyStats: ContentStats = {
      ...baseStats,
      needsReview: 0,
    } as ContentStats;
    const gaps: TopicGap[] = [
      { categoryId: "cat-1", categoryName: "A", articleCount: 1, suggestedKeyword: "a" } as TopicGap,
      { categoryId: "cat-2", categoryName: "B", articleCount: 1, suggestedKeyword: "b" } as TopicGap,
    ];
    const items = buildAiInsights({
      stats: emptyStats,
      anomaly: undefined,
      topicGaps: gaps,
      goto: () => () => {},
      t,
      onSeedFromGap: () => {},
      pendingSeedGapId: "cat-2",
    });
    const a = items.find((i) => i.testId === "ai-insight-gap-cat-1");
    const b = items.find((i) => i.testId === "ai-insight-gap-cat-2");
    expect(a?.primaryAction?.label).toBe("Lag artikkel om dette gapet");
    expect(a?.primaryAction?.pending).toBeFalsy();
    expect(b?.primaryAction?.label).toBe("Legger i kø…");
    expect(b?.primaryAction?.pending).toBe(true);
  });
});
