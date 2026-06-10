// Task #2012 (SS-2) — Ditt Produkt /sok: pagination + queryId-tracking.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const searchMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    search: (...args: unknown[]) => searchMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import Sok from "./Sok";

const QID_PAGE_0 = "aaaaaaaa-bbbb-cccc-dddd-000000000001";
const QID_PAGE_1 = "aaaaaaaa-bbbb-cccc-dddd-000000000002";

function makeProducts(start: number, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${start + i}`,
    slug: `vare-${start + i}`,
    name: `Vare ${start + i}`,
    description: null,
    imageUrl: null,
    priceMinor: 12900,
    rank: 0.5,
    matchKind: "fts" as const,
  }));
}

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, record: true });
  return render(
    <Router hook={hook}>
      <Sok />
    </Router>,
  );
}

describe("<Sok /> royal-tan — paginering + queryId", () => {
  beforeEach(() => {
    searchMock.mockReset();
    trackEventMock.mockReset();
    trackEventMock.mockResolvedValue({});
  });
  afterEach(() => cleanup());

  it("inkluderer queryId og absolutt posisjon i impression + click", async () => {
    searchMock.mockResolvedValue({
      queryId: QID_PAGE_0,
      query: "vare",
      products: makeProducts(1, 2),
      totalCount: 2,
      tookMs: 10,
      hadTypoCorrection: false,
    });
    renderAt("/sok?q=vare");
    await screen.findByTestId("link-search-result-vare-1");

    await waitFor(() => {
      const impressions = trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "search_impression",
      );
      expect(impressions).toHaveLength(2);
    });
    const impressions = trackEventMock.mock.calls
      .filter((c) => (c[0] as { eventName: string }).eventName === "search_impression")
      .map((c) => c[0] as { payload: Record<string, unknown> });
    expect(impressions[0].payload).toMatchObject({ queryId: QID_PAGE_0, position: 0 });

    fireEvent.click(screen.getByTestId("link-search-result-vare-2"));
    await waitFor(() =>
      expect(
        trackEventMock.mock.calls.find(
          (c) => (c[0] as { eventName: string }).eventName === "search_click",
        ),
      ).toBeTruthy(),
    );
    const click = trackEventMock.mock.calls.find(
      (c) => (c[0] as { eventName: string }).eventName === "search_click",
    )!;
    expect(click[0]).toMatchObject({
      eventName: "search_click",
      payload: {
        queryId: QID_PAGE_0,
        productSlug: "vare-2",
        position: 1,
        source: "search_result",
      },
    });
  });

  it("Neste-knappen henter side 2 og posisjon = absoluttindeks", async () => {
    searchMock
      .mockResolvedValueOnce({
        queryId: QID_PAGE_0,
        query: "vare",
        products: makeProducts(1, 12),
        totalCount: 24,
        tookMs: 10,
        hadTypoCorrection: false,
      })
      .mockResolvedValueOnce({
        queryId: QID_PAGE_1,
        query: "vare",
        products: makeProducts(13, 12),
        totalCount: 24,
        tookMs: 10,
        hadTypoCorrection: false,
      });

    renderAt("/sok?q=vare");
    await screen.findByTestId("button-search-next");
    expect(searchMock.mock.calls[0][0]).toMatchObject({ limit: 12, offset: 0 });

    fireEvent.click(screen.getByTestId("button-search-next"));

    await waitFor(() =>
      expect(searchMock.mock.calls[1][0]).toMatchObject({ limit: 12, offset: 12 }),
    );
    await screen.findByTestId("link-search-result-vare-13");

    await waitFor(() => {
      const impressionsP1 = trackEventMock.mock.calls
        .filter((c) => (c[0] as { eventName: string }).eventName === "search_impression")
        .filter(
          (c) => (c[0] as { payload: { queryId: string } }).payload.queryId === QID_PAGE_1,
        );
      expect(impressionsP1.length).toBe(12);
      expect(impressionsP1[0][0]).toMatchObject({
        payload: { queryId: QID_PAGE_1, position: 12 },
      });
      expect(impressionsP1[11][0]).toMatchObject({
        payload: { queryId: QID_PAGE_1, position: 23 },
      });
    });

    expect(screen.getByTestId("text-search-page-indicator").textContent).toContain(
      "Side 2 av 2",
    );
  });
});
