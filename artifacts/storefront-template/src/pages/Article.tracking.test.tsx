// Task #888 — verifiserer at Article fyrer product_click med
// source: article_cta én gang per klikk og ikke ved re-render.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getArticleMock = vi.fn();
const listProductsMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getArticle: (...args: unknown[]) => getArticleMock(...args),
    listProducts: (...args: unknown[]) => listProductsMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import Article from "./Article";

const sampleArticle = {
  id: "a1",
  slug: "vaere-pen-i-sommer",
  title: "Vær pen i sommer",
  excerpt: null,
  contentHtml: "<p>Hei</p>",
  publishedAt: "2026-05-01T00:00:00Z",
  featuredImageUrl: null,
  featuredImageAlt: null,
  category: null,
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
];

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Article />
    </Router>,
  );
}

describe("<Article /> — product_click-tracking", () => {
  beforeEach(() => {
    getArticleMock.mockReset();
    listProductsMock.mockReset();
    trackEventMock.mockReset();
    getArticleMock.mockResolvedValue(sampleArticle);
    listProductsMock.mockResolvedValue({ products: sampleProducts, total: 1 });
    trackEventMock.mockResolvedValue({});
  });

  afterEach(() => cleanup());

  it("sender product_click én gang når en CTA klikkes", async () => {
    renderAt("/artikkel/vaere-pen-i-sommer");
    const link = await screen.findByTestId("link-article-product-vare-en");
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
        articleSlug: "vaere-pen-i-sommer",
        source: "article_cta",
      },
    });
  });

  it("re-render uten klikk sender ikke product_click", async () => {
    const { hook } = memoryLocation({ path: "/artikkel/vaere-pen-i-sommer", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Article />
      </Router>,
    );
    await screen.findByTestId("link-article-product-vare-en");
    rerender(
      <Router hook={hook}>
        <Article />
      </Router>,
    );
    expect(
      trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      ),
    ).toHaveLength(0);
  });
});
