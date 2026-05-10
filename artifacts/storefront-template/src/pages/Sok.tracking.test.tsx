// Task #888 — verifiserer at Sok (søk) fyrer product_click med
// source: search_result én gang per klikk og ikke ved re-render.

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

const sampleProducts = [
  {
    id: "p1",
    slug: "vare-en",
    name: "Vare én",
    shortDescription: null,
    longDescription: null,
    priceMinor: 12900,
    comparePriceMinor: null,
    currency: "NOK",
    imageUrl: null,
    imageAlt: null,
    inStock: true,
    rating: null,
  },
];

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Sok />
    </Router>,
  );
}

describe("<Sok /> — product_click-tracking", () => {
  beforeEach(() => {
    searchMock.mockReset();
    trackEventMock.mockReset();
    searchMock.mockResolvedValue({
      query: "vare",
      queryId: "00000000-0000-0000-0000-000000000001",
      products: sampleProducts,
      totalCount: 1,
      tookMs: 5,
      hadTypoCorrection: false,
    });
    trackEventMock.mockResolvedValue({});
  });

  afterEach(() => cleanup());

  it("sender product_click én gang når et søkeresultat klikkes", async () => {
    renderAt("/sok");
    // Skriv et søkeord som matcher "Vare én" — substring "vare" finnes i navnet.
    const input = await screen.findByTestId("input-search-query");
    fireEvent.change(input, { target: { value: "vare" } });
    const link = await screen.findByTestId("link-search-result-vare-en");
    fireEvent.click(link);
    await waitFor(() => {
      const clicks = trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      );
      expect(clicks).toHaveLength(1);
    });
    const call = trackEventMock.mock.calls.find(
      (c) => (c[0] as { eventName: string }).eventName === "product_click",
    )!;
    expect(call[0]).toMatchObject({
      eventName: "product_click",
      payload: {
        productId: "p1",
        productSlug: "vare-en",
        query: "vare",
        source: "search_result",
        queryId: "00000000-0000-0000-0000-000000000001",
        position: 1,
      },
    });
  });

  it("re-render uten klikk sender ikke product_click", async () => {
    const { hook } = memoryLocation({ path: "/sok", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Sok />
      </Router>,
    );
    const input = await screen.findByTestId("input-search-query");
    fireEvent.change(input, { target: { value: "vare" } });
    await screen.findByTestId("link-search-result-vare-en");
    rerender(
      <Router hook={hook}>
        <Sok />
      </Router>,
    );
    expect(
      trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      ),
    ).toHaveLength(0);
  });
});
