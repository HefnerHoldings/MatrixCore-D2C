// Task #1136 — render-test for InnholdsStudio som verifiserer at:
//   * Redaksjonell brief vises øverst med headline og bullets
//   * AI har gjort i dag-stripen rendrer utførte handlinger
//   * Anomali-badge på AI-KØ KPI vises når kø-anomali er flagget
//   * Tema-hull-widget vises med foreslått keyword
//
// Hooks mockes på modulnivå slik at vi kan styre dataflyt uten nettverk.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// Task #1156 — gjør oppførselen til to hooks styrbar fra hver test:
//   * `useContentUpcoming` brukes til å skifte mellom empty-state og en
//     risiko-artikkel som rendrer "Generer bilde nå"/"Tildel kilde-research"-
//     knappene.
//   * `useDashboardLive` fanger snapshot-callbacken slik at testen kan
//     simulere et SSE-snapshot og verifisere at upcoming-spørringen blir
//     invalidert.
let upcomingMockState: {
  isLoading: boolean;
  isError: boolean;
  isSuccess: boolean;
  data?: unknown;
} = {
  isLoading: false,
  isError: false,
  isSuccess: true,
  data: {
    windowHours: 24,
    now: "2026-05-05T03:00:00Z",
    horizon: "2026-05-06T03:00:00Z",
    items: [],
  },
};
let dashboardLiveCallback: (() => void) | null = null;

vi.mock("wouter", () => ({
  useLocation: () => ["/admin", () => {}],
}));

// Tunge UI-deler i `_shell` mockes — vi vil bare se hovedinnholdet.
vi.mock("../shared/_shell", async () => {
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
  contentWindowLabel: (k: string) =>
    k === "7d"
      ? "siste 7 dager"
      : k === "30d"
        ? "siste 30 dager"
        : k === "90d"
          ? "siste 90 dager"
          : "siste 12 mnd",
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
  useContentUpcoming: () => upcomingMockState,
  useDashboardLive: (cb: () => void) => {
    dashboardLiveCallback = cb;
  },
}));

import InnholdsStudio from "../innhold/InnholdsStudio";

function wrap(ui: ReactNode, qcRef?: { current: QueryClient | null }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (qcRef) qcRef.current = qc;
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const EMPTY_UPCOMING = {
  isLoading: false,
  isError: false,
  isSuccess: true,
  data: {
    windowHours: 24,
    now: "2026-05-05T03:00:00Z",
    horizon: "2026-05-06T03:00:00Z",
    items: [],
  },
};

describe("InnholdsStudio (Task #1136)", () => {
  beforeEach(() => {
    cleanup();
    upcomingMockState = EMPTY_UPCOMING;
    dashboardLiveCallback = null;
  });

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

  // Task #407 — felles tidsvindu-velger over analyse-grafene.
  it("rendrer tidsvindu-velger med 12mnd som default", () => {
    wrap(<InnholdsStudio />);
    expect(screen.getByTestId("bar-charts-window")).toBeTruthy();
    for (const opt of ["7d", "30d", "90d", "12mnd"]) {
      expect(screen.getByTestId(`btn-charts-window-${opt}`)).toBeTruthy();
    }
    expect(
      screen.getByTestId("btn-charts-window-12mnd").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByTestId("btn-charts-window-7d").getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("bytter aktivt vindu og oppdaterer aria-pressed når brukeren klikker en pill", () => {
    wrap(<InnholdsStudio />);
    const btn30 = screen.getByTestId("btn-charts-window-30d") as HTMLButtonElement;
    fireEvent.click(btn30);
    expect(btn30.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByTestId("btn-charts-window-12mnd").getAttribute("aria-pressed"),
    ).toBe("false");
  });
});

// Task #1156 — Tester for «Neste 24 timer»-tidslinjen i InnholdsStudio:
//   * Empty-state CTA («⚡ Kjør auto-fyll nå») kaller autofyll-endepunktet.
//   * Klikk på «Generer bilde nå» / «Tildel kilde-research» / «Utsett 2t»
//     POST-er til riktig URL.
//   * SSE-snapshot trigger queryClient.invalidateQueries for upcoming-spørringen.
describe("InnholdsStudio — Neste 24 timer (Task #1156)", () => {
  beforeEach(() => {
    cleanup();
    upcomingMockState = EMPTY_UPCOMING;
    dashboardLiveCallback = null;
    vi.restoreAllMocks();
  });

  it("rendrer empty-state CTA og kaller autofyll-endepunktet ved klikk", async () => {
    upcomingMockState = EMPTY_UPCOMING;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    vi.stubGlobal("fetch", fetchMock);

    wrap(<InnholdsStudio />);
    const cta = screen.getByTestId("btn-upcoming-autofill");
    expect(cta.textContent).toContain("Kjør auto-fyll");

    fireEvent.click(cta);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/admin/content/autofill/run-now");
    expect(init.method).toBe("POST");
  });

  it("klikk på risiko-knappene POST-er til riktige endepunkter", async () => {
    const articleId = "art-risk-1";
    const itemId = `art-${articleId}`;
    upcomingMockState = {
      isLoading: false,
      isError: false,
      isSuccess: true,
      data: {
        windowHours: 24,
        now: "2026-05-05T03:00:00Z",
        horizon: "2026-05-06T03:00:00Z",
        items: [
          {
            id: itemId,
            type: "scheduled",
            title: "Artikkel uten hero/kilder",
            eta: "2026-05-05T05:00:00Z",
            articleId,
            planItemId: null,
            slug: "art-risk-1",
            risks: ["missing_hero", "missing_sources", "missing_factcheck"],
          },
        ],
      },
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    vi.stubGlobal("fetch", fetchMock);

    wrap(<InnholdsStudio />);

    fireEvent.click(screen.getByTestId(`btn-upcoming-image-${itemId}`));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/articles/${articleId}/generate-images?force=true`,
    );
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");

    fireEvent.click(screen.getByTestId(`btn-upcoming-source-${itemId}`));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toBe(
      `/api/admin/content/upcoming/${articleId}/assign-source-research`,
    );
    expect(fetchMock.mock.calls[1][1].method).toBe("POST");

    fireEvent.click(screen.getByTestId(`btn-upcoming-postpone-${itemId}`));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls[2][0]).toBe(
      `/api/admin/content/upcoming/${articleId}/postpone`,
    );
    expect(fetchMock.mock.calls[2][1].method).toBe("POST");
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ hours: 2 });
  });

  it("SSE-snapshot invaliderer upcoming-spørringen", async () => {
    upcomingMockState = EMPTY_UPCOMING;
    const qcRef: { current: QueryClient | null } = { current: null };
    wrap(<InnholdsStudio />, qcRef);

    expect(typeof dashboardLiveCallback).toBe("function");
    const invalidateSpy = vi.spyOn(qcRef.current!, "invalidateQueries");

    dashboardLiveCallback?.();

    const calledWith = invalidateSpy.mock.calls.map((c) => {
      const filter = c[0] as { queryKey?: unknown[] } | undefined;
      return filter?.queryKey?.[0];
    });
    expect(calledWith).toContain("/api/admin/content/upcoming?hours=24");
    expect(calledWith).toContain("/api/admin/content/stats");
  });
});
