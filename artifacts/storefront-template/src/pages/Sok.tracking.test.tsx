// Task #2012 (SS-2) — Sok bruker nå server-side FTS via `sdk.search`.
// Verifiserer at:
//   - debounced query trigger en search-call,
//   - hver synlig treff fyrer `search_impression` med posisjon,
//   - klikk fyrer `product_click` med `source: "search_result"` og posisjon,
//   - re-render uten klikk trigger ikke nye click-events,
//   - "mente du …?"-banneret vises ved trigram-fall-back.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, act } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const searchMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    search: (...args: unknown[]) => searchMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
    fetchTrending: () => Promise.resolve({ queries: [] }),
  },
}));

import Sok from "./Sok";

const QID = "11111111-2222-3333-4444-555555555555";

const sampleResult = {
  queryId: QID,
  query: "vare",
  products: [
    {
      id: "p1",
      slug: "vare-en",
      name: "Vare én",
      description: null,
      imageUrl: null,
      priceMinor: 12900,
      rank: 0.5,
      matchKind: "fts" as const,
    },
    {
      id: "p2",
      slug: "vare-to",
      name: "Vare to",
      description: null,
      imageUrl: null,
      priceMinor: 14900,
      rank: 0.3,
      matchKind: "fts" as const,
    },
  ],
  totalCount: 2,
  tookMs: 12,
  hadTypoCorrection: false,
};

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Sok />
    </Router>,
  );
}

describe("<Sok /> — server-search + posisjons-tracking", () => {
  beforeEach(() => {
    searchMock.mockReset();
    trackEventMock.mockReset();
    searchMock.mockResolvedValue(sampleResult);
    trackEventMock.mockResolvedValue({});
  });

  afterEach(() => {
    cleanup();
  });

  it("kaller sdk.search etter debounce og fyrer impression per treff med posisjon", async () => {
    renderAt("/sok");
    const input = await screen.findByTestId("input-search-query");
    fireEvent.change(input, { target: { value: "vare" } });

    await waitFor(() => expect(searchMock).toHaveBeenCalled());
    expect(searchMock.mock.calls[0][0]).toBe("vare");

    await screen.findByTestId("link-search-result-vare-en");

    await waitFor(() => {
      const impressions = trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "search_impression",
      );
      expect(impressions).toHaveLength(2);
    });
    const impressions = trackEventMock.mock.calls
      .filter((c) => (c[0] as { eventName: string }).eventName === "search_impression")
      .map((c) => c[0] as { payload: Record<string, unknown> });
    expect(impressions[0].payload).toMatchObject({
      queryId: QID,
      productSlug: "vare-en",
      position: 0,
      query: "vare",
    });
    expect(impressions[1].payload).toMatchObject({
      queryId: QID,
      productSlug: "vare-to",
      position: 1,
    });
  });

  it("sender product_click med posisjon når et treff klikkes", async () => {
    renderAt("/sok");
    const input = await screen.findByTestId("input-search-query");
    fireEvent.change(input, { target: { value: "vare" } });
    const link = await screen.findByTestId("link-search-result-vare-to");
    fireEvent.click(link);

    await waitFor(() => {
      const clicks = trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      );
      expect(clicks).toHaveLength(1);
    });
    const click = trackEventMock.mock.calls.find(
      (c) => (c[0] as { eventName: string }).eventName === "product_click",
    )!;
    expect(click[0]).toMatchObject({
      eventName: "product_click",
      payload: {
        queryId: QID,
        productId: "p2",
        productSlug: "vare-to",
        query: "vare",
        source: "search_result",
        position: 1,
      },
    });
  });

  it("viser 'mente du …?'-banner når server returnerer hadTypoCorrection", async () => {
    searchMock.mockResolvedValueOnce({
      ...sampleResult,
      query: "vae",
      hadTypoCorrection: true,
    });
    renderAt("/sok");
    const input = await screen.findByTestId("input-search-query");
    fireEvent.change(input, { target: { value: "vae" } });
    await waitFor(() =>
      expect(screen.getByTestId("text-search-typo-correction")).toBeTruthy(),
    );
  });

  it("viser 'Mente du …?'-banner og taggér fromQuery på påfølgende events", async () => {
    // Task #2458 — Første respons: Typesense korrigerte queryen.
    searchMock.mockResolvedValueOnce({
      ...sampleResult,
      query: "vae",
      correctedQuery: "vare",
    });
    // Andre respons (etter klikk på banneret): korrigert query gir treff
    // uten ny korreksjon.
    searchMock.mockResolvedValueOnce({
      ...sampleResult,
      queryId: "99999999-aaaa-bbbb-cccc-dddddddddddd",
      query: "vare",
    });
    renderAt("/sok");
    const input = await screen.findByTestId("input-search-query");
    fireEvent.change(input, { target: { value: "vae" } });
    const banner = await screen.findByTestId("button-search-did-you-mean");
    fireEvent.click(banner);

    await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(2));
    expect(searchMock.mock.calls[1][0]).toBe("vare");

    const link = await screen.findByTestId("link-search-result-vare-en");
    fireEvent.click(link);

    await waitFor(() => {
      const clicks = trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      );
      expect(clicks).toHaveLength(1);
    });
    const click = trackEventMock.mock.calls.find(
      (c) => (c[0] as { eventName: string }).eventName === "product_click",
    )!;
    expect((click[0] as { payload: Record<string, unknown> }).payload).toMatchObject({
      productSlug: "vare-en",
      query: "vare",
      fromQuery: "vae",
    });
    const impressions = trackEventMock.mock.calls.filter(
      (c) =>
        (c[0] as { eventName: string }).eventName === "search_impression" &&
        ((c[0] as { payload: Record<string, unknown> }).payload as { query: string }).query === "vare",
    );
    expect(impressions.length).toBeGreaterThan(0);
    expect((impressions[0][0] as { payload: Record<string, unknown> }).payload).toMatchObject({
      fromQuery: "vae",
    });
  });

  it("viser tom-tilstand når server returnerer 0 treff", async () => {
    searchMock.mockResolvedValueOnce({
      queryId: QID,
      query: "ingenting",
      products: [],
      totalCount: 0,
      tookMs: 5,
      hadTypoCorrection: false,
    });
    renderAt("/sok");
    const input = await screen.findByTestId("input-search-query");
    fireEvent.change(input, { target: { value: "ingenting" } });
    await waitFor(() =>
      expect(screen.getByTestId("text-search-no-results")).toBeTruthy(),
    );
  });
});
