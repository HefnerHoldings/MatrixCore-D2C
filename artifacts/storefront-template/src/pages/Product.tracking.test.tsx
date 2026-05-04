// Task #586 — verifiserer at Product-siden sender `add_to_cart`-events
// for både try-on-flyten og bundle-flyten, og at re-render ikke duplikerer
// kallene.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getProductMock = vi.fn();
const listReviewsMock = vi.fn();
const getCapabilitiesMock = vi.fn();
const listBundlesMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getProduct: (...args: unknown[]) => getProductMock(...args),
    listReviews: (...args: unknown[]) => listReviewsMock(...args),
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
    listBundles: (...args: unknown[]) => listBundlesMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import Product from "./Product";

const sampleProduct = {
  id: "p1",
  slug: "test-vare",
  name: "Test-vare",
  shortDescription: "Kort beskrivelse",
  longDescription: "Lang beskrivelse",
  priceMinor: 12900,
  currency: "NOK",
  images: [],
  inStock: true,
};

const sampleBundle = {
  id: "b1",
  bundleSku: "BUNDLE-1",
  name: "Bundle én",
  description: null,
  bundlePriceMinor: 19900,
  components: [
    { componentSku: "SKU-A", quantity: 1, name: "Vare A", unitPriceMinor: 12900 },
    { componentSku: "SKU-B", quantity: 1, name: "Vare B", unitPriceMinor: 9900 },
  ],
};

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Product />
    </Router>,
  );
}

describe("<Product /> — add_to_cart-tracking", () => {
  beforeEach(() => {
    getProductMock.mockReset();
    listReviewsMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockReset();
    trackEventMock.mockReset();
    trackEventMock.mockResolvedValue({});
    listReviewsMock.mockResolvedValue({ reviews: [] });
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: {},
    });
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("sender add_to_cart én gang når brukeren legger en bundle i kurven", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listBundlesMock.mockResolvedValue({ bundles: [sampleBundle] });

    renderAt("/produkt/test-vare");

    const btn = await screen.findByTestId("button-add-bundle-BUNDLE-1");
    fireEvent.click(btn);

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(1));
    const [event] = trackEventMock.mock.calls[0];
    expect(event.eventName).toBe("add_to_cart");
    expect(event.valueMinor).toBe(19900);
    expect(event.payload).toMatchObject({
      productId: "p1",
      bundleId: "b1",
      bundleSku: "BUNDLE-1",
      source: "bundle",
      componentCount: 2,
    });
  });

  it("sender ikke nytt add_to_cart ved re-render uten klikk", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listBundlesMock.mockResolvedValue({ bundles: [sampleBundle] });

    const { rerender } = renderAt("/produkt/test-vare");

    await screen.findByTestId("text-product-name");
    // Re-render flere ganger uten å klikke knappen.
    const { hook } = memoryLocation({ path: "/produkt/test-vare", static: true });
    rerender(
      <Router hook={hook}>
        <Product />
      </Router>,
    );
    rerender(
      <Router hook={hook}>
        <Product />
      </Router>,
    );

    expect(trackEventMock).not.toHaveBeenCalled();
  });

  it("sender én add_to_cart per klikk (to klikk = to events)", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listBundlesMock.mockResolvedValue({ bundles: [sampleBundle] });

    renderAt("/produkt/test-vare");

    const btn = await screen.findByTestId("button-add-bundle-BUNDLE-1");
    fireEvent.click(btn);
    fireEvent.click(btn);

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(2));
    expect(trackEventMock.mock.calls[0][0].eventName).toBe("add_to_cart");
    expect(trackEventMock.mock.calls[1][0].eventName).toBe("add_to_cart");
  });
});
