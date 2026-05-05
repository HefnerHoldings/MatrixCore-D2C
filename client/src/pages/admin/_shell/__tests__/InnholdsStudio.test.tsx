// Task #1136 — render-test for InnholdsStudio som verifiserer at:
//   * Redaksjonell brief vises øverst med headline og bullets
//   * AI har gjort i dag-stripen rendrer utførte handlinger
//   * Anomali-badge på AI-KØ KPI vises når kø-anomali er flagget
//   * Tema-hull-widget vises med foreslått keyword
//
// Hooks mockes på modulnivå slik at vi kan styre dataflyt uten nettverk.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("wouter", () => ({
  useLocation: () => ["/admin", () => {}],
}));

// Tunge UI-deler i `_shell` mockes — vi vil bare se hovedinnholdet.
vi.mock("../_shell", async () => {
  const React = await import("react");
  return {
    NerveShell: ({ children }: { children: ReactNode }) =>
      React.createElement("div", { "data-testid": "nerve-shell" }, children),
    KpiCard: ({ label, value, sub, testId }: any) =>
      React.createElement(
        "div",
        { "data-testid": testId },
        React.createElement("span", null, label),
        React.createElement("span", null, String(value)),
        sub ? React.createElement("span", null, sub) : null,
      ),
    AiInsightRow: ({ items }: any) =>
      React.createElement(
        "div",
        { "data-testid": "ai-insight-row" },
        items?.map((it: any, i: number) =>
          React.createElement("div", { key: i, "data-testid": it.testId }, it.text),
        ),
      ),
    Card: ({ title, children }: any) =>
      React.createElement(
        "section",
        { "data-card-title": title },
        React.createElement("h3", null, title),
        children,
      ),
    LineChart: () => null,
    Bars: () => null,
    Donut: () => null,
    StatusPill: ({ children }: any) => React.createElement("span", null, children),
    ACCENTS: { violet: { bg: "", text: "", soft: "", hex: "#7C3AED" } },
    innholdNav: () => [],
    useNerveNavSelect: () => () => {},
  };
});

vi.mock("@/hooks/useAdminApi", () => ({
  formatRelative: (s: string) => `for ${s} siden`,
  useContentStats: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: {
      totalArticles: 120,
      published: 80,
      drafts: 25,
      queued: 10,
      needsReview: 5,
      lastPublished: { title: "Sist", slug: "sist", publishedAt: "2026-05-04T10:00:00Z" },
    },
  }),
  useArticles: () => ({ isLoading: false, isError: false, isSuccess: true, data: [] }),
  useContentVolume: () => ({ isLoading: false, isError: false, isSuccess: true, data: [] }),
  useContentTypes: () => ({ isLoading: false, isError: false, isSuccess: true, data: [] }),
  useContentPublishedThisWeek: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: [],
  }),
  useContentTopPerformers: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: [],
  }),
  useEditorialBrief: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: {
      date: "2026-05-05",
      headline: "5 artikler venter på review.",
      bullets: ["80 publisert siste 7 dager", "10 i kø"],
      recommendedAction: { label: "Tildel review (5)", href: "review" },
      generatedAt: "2026-05-05T03:00:00Z",
    },
  }),
  useContentAiActivity: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: {
      revertWindowMs: 600_000,
      items: [
        {
          id: "ai-1",
          type: "flag_articles_for_translation",
          title: "Flagget 3 artikler for oversettelse",
          consequenceText: "3 artikler endret status til 'needs_translation'",
          executedAt: "2026-05-05T02:30:00Z",
          revertedAt: null,
          status: "executed",
          revertable: true,
          revertWindowRemainingMs: 480_000,
        },
      ],
    },
  }),
  useContentTopicGaps: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: {
      gaps: [
        {
          categoryId: "cat-1",
          categoryName: "Kollagen",
          categorySlug: "kollagen",
          articleCount: 2,
          views30d: 50,
          suggestedKeyword: "kollagen pulver",
        },
      ],
    },
  }),
  useContentAiQueueAnomaly: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: { anomaly: true, oldestAgeMinutes: 180, oldestSince: "2026-05-05T00:00:00Z" },
  }),
  useContentJobStatus: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: {
      jobs: [
        {
          name: "auto_publish",
          lastRunAt: "2026-05-05T03:00:00Z",
          lastSuccessAt: "2026-05-05T03:00:00Z",
          lastResult: "Publiserte 2 planlagte artikler.",
          lastError: null,
          ageMinutes: 5,
        },
      ],
    },
  }),
  useContentAutoFillToday: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: { count: 0, items: [] },
  }),
  useContentAutoFillRecent: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: { planItemIds: [], articleIds: [] },
  }),
  useContentUpcoming: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: {
      windowHours: 24,
      now: "2026-05-05T03:00:00Z",
      horizon: "2026-05-06T03:00:00Z",
      items: [],
    },
  }),
  useDashboardLive: () => {},
}));

import InnholdsStudio from "../InnholdsStudio";

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("InnholdsStudio (Task #1136)", () => {
  beforeEach(() => cleanup());

  it("rendrer redaksjonell brief med headline og handling", () => {
    wrap(<InnholdsStudio />);
    expect(screen.getByTestId("card-editorial-brief")).toBeTruthy();
    expect(screen.getByTestId("text-brief-headline").textContent).toContain(
      "5 artikler venter på review",
    );
    expect(screen.getByTestId("btn-brief-action").textContent).toContain("Tildel review");
  });

  it("rendrer 'AI har gjort i dag'-stripen med revert-knapp", () => {
    wrap(<InnholdsStudio />);
    expect(screen.getByTestId("list-ai-today")).toBeTruthy();
    expect(screen.getByTestId("row-ai-activity-ai-1").textContent).toContain(
      "Flagget 3 artikler",
    );
    expect(screen.getByTestId("btn-revert-ai-1")).toBeTruthy();
  });

  it("viser anomali-badge på AI-KØ KPI når kø-anomali er flagget", () => {
    wrap(<InnholdsStudio />);
    expect(screen.getByTestId("badge-ai-ko-anomaly")).toBeTruthy();
    expect(screen.getByTestId("badge-ai-ko-anomaly").textContent).toContain("ANOMALI");
  });

  it("rendrer tema-hull-widget med foreslått keyword", () => {
    wrap(<InnholdsStudio />);
    expect(screen.getByTestId("list-topic-gaps")).toBeTruthy();
    const row = screen.getByTestId("row-topic-gap-cat-1");
    expect(row.textContent).toContain("Kollagen");
    expect(row.textContent).toContain("kollagen pulver");
  });
});
