// Task #586 — verifiserer at Home sender product_click når brukeren
// klikker en featured-product-link.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getThemeMock = vi.fn();
const listArticlesMock = vi.fn();
const listProductsMock = vi.fn();
const getSegmentHeroMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getTheme: (...args: unknown[]) => getThemeMock(...args),
    listArticles: (...args: unknown[]) => listArticlesMock(...args),
    listProducts: (...args: unknown[]) => listProductsMock(...args),
    getSegmentHero: (...args: unknown[]) => getSegmentHeroMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import Home from "./Home";

const sampleTheme = {
  frontSlug: "demo-front",
  primaryColor: "#1c4f3a",
  secondaryColor: null,
  logoUrl: null,
  fontFamily: null,
};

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
  {
    id: "p2",
    slug: "vare-to",
    name: "Vare to",
    shortDescription: null,
    longDescription: null,
    priceMinor: 9900,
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
      <Home />
    </Router>,
  );
}

describe("<Home /> — product_click-tracking", () => {
  beforeEach(() => {
    getThemeMock.mockReset();
    listArticlesMock.mockReset();
    listProductsMock.mockReset();
    getSegmentHeroMock.mockReset();
    trackEventMock.mockReset();

    getThemeMock.mockResolvedValue(sampleTheme);
    listArticlesMock.mockResolvedValue({ articles: [], total: 0 });
    listProductsMock.mockResolvedValue({ products: sampleProducts, total: sampleProducts.length });
    getSegmentHeroMock.mockRejectedValue(new Error("ingen segment-hero"));
    trackEventMock.mockResolvedValue({});
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    localStorage.clear();
  });

  it("sender product_click når en featured-link klikkes", async () => {
    renderAt("/");

    const link = await screen.findByTestId("link-featured-product-vare-en");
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
      payload: { productId: "p1", productSlug: "vare-en", source: "home_featured" },
    });
  });

  it("re-render uten klikk sender ikke product_click", async () => {
    const { hook } = memoryLocation({ path: "/", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Home />
      </Router>,
    );

    await screen.findByTestId("link-featured-product-vare-en");
    rerender(
      <Router hook={hook}>
        <Home />
      </Router>,
    );

    expect(
      trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      ),
    ).toHaveLength(0);
  });

  it("to klikk på samme kort gir to product_click-events", async () => {
    renderAt("/");

    const link = await screen.findByTestId("link-featured-product-vare-to");
    fireEvent.click(link);
    fireEvent.click(link);

    await waitFor(() => {
      const clicks = trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      );
      expect(clicks).toHaveLength(2);
    });
  });
});
