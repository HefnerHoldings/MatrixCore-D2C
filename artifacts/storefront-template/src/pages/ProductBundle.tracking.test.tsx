// Task #888 — verifiserer at en lenke på en bundle-komponent fyrer
// product_click med source: bundle_component én gang per klikk og
// ikke ved re-render. Bundle-blokken vises på Produkt-siden.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getProductMock = vi.fn();
const listReviewsMock = vi.fn();
const getCapabilitiesMock = vi.fn();
const listBundlesMock = vi.fn();
const listProductsMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getProduct: (...args: unknown[]) => getProductMock(...args),
    listReviews: (...args: unknown[]) => listReviewsMock(...args),
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
    listBundles: (...args: unknown[]) => listBundlesMock(...args),
    listProducts: (...args: unknown[]) => listProductsMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import Product from "./Product";

const sampleProduct = {
  id: "p1",
  slug: "test-vare",
  name: "Test-vare",
  shortDescription: "Kort",
  longDescription: "Lang",
  priceMinor: 12900,
  currency: "NOK",
  images: [],
  inStock: true,
};

// Server-respons for /bundles — kontrakten (bundleComponent) har
// productId men IKKE productSlug. useBundles slår opp slug via
// sdk.listProducts() etter bundle-lasting.
const sampleBundle = {
  id: "b1",
  bundleSku: "DUO",
  name: "Duo-pakke",
  description: null,
  bundlePriceMinor: 19900,
  currency: "NOK",
  components: [
    {
      componentSku: "SKU-A",
      quantity: 1,
      name: "Komponent A",
      unitPriceMinor: 12900,
      productId: "comp-1",
    },
  ],
};

// Katalog-respons for slug-oppslaget i useBundles.
const catalogProducts = [
  {
    id: "comp-1",
    slug: "komp-a",
    name: "Komponent A",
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
      <Product />
    </Router>,
  );
}

describe("<Product /> — bundle_component product_click-tracking", () => {
  beforeEach(() => {
    getProductMock.mockReset();
    listReviewsMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockReset();
    listProductsMock.mockReset();
    trackEventMock.mockReset();
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockResolvedValue({ reviews: [] });
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: {},
    });
    listBundlesMock.mockResolvedValue({ bundles: [sampleBundle] });
    listProductsMock.mockResolvedValue({ products: catalogProducts, total: catalogProducts.length });
    trackEventMock.mockResolvedValue({});
  });

  afterEach(() => cleanup());

  it("sender product_click én gang når en bundle-komponent-lenke klikkes", async () => {
    renderAt("/produkt/test-vare");
    const link = await screen.findByTestId("link-bundle-component-DUO-SKU-A");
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
        productId: "comp-1",
        productSlug: "komp-a",
        componentSku: "SKU-A",
        bundleId: "b1",
        bundleSku: "DUO",
        source: "bundle_component",
      },
    });
  });

  it("re-render uten klikk sender ikke product_click", async () => {
    const { hook } = memoryLocation({ path: "/produkt/test-vare", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Product />
      </Router>,
    );
    await screen.findByTestId("link-bundle-component-DUO-SKU-A");
    rerender(
      <Router hook={hook}>
        <Product />
      </Router>,
    );
    expect(
      trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      ),
    ).toHaveLength(0);
  });
});
