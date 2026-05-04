// Task #586 — verifiserer at Category sender product_click når brukeren
// klikker et produktkort i kategori-grid-en.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getCategoryMock = vi.fn();
const listProductsMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getCategory: (...args: unknown[]) => getCategoryMock(...args),
    listProducts: (...args: unknown[]) => listProductsMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import Category from "./Category";

const sampleCategory = {
  id: "c1",
  slug: "kategori-en",
  name: "Kategori én",
  description: null,
  parentId: null,
  template: null,
  ogImage: null,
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
      <Category />
    </Router>,
  );
}

describe("<Category /> — product_click-tracking", () => {
  beforeEach(() => {
    getCategoryMock.mockReset();
    listProductsMock.mockReset();
    trackEventMock.mockReset();
    getCategoryMock.mockResolvedValue(sampleCategory);
    listProductsMock.mockResolvedValue({ products: sampleProducts, total: 1 });
    trackEventMock.mockResolvedValue({});
  });

  afterEach(() => {
    cleanup();
  });

  it("sender product_click én gang når et kategori-kort klikkes", async () => {
    renderAt("/kategori/kategori-en");

    const link = await screen.findByTestId("link-category-product-vare-en");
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
        categorySlug: "kategori-en",
        source: "category_grid",
      },
    });
  });

  it("re-render uten klikk sender ikke product_click", async () => {
    const { hook } = memoryLocation({ path: "/kategori/kategori-en", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Category />
      </Router>,
    );

    await screen.findByTestId("link-category-product-vare-en");
    rerender(
      <Router hook={hook}>
        <Category />
      </Router>,
    );

    expect(
      trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      ),
    ).toHaveLength(0);
  });
});
