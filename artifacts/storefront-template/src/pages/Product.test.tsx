import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const getProductMock = vi.fn();
const listReviewsMock = vi.fn();
const getCapabilitiesMock = vi.fn();
const listBundlesMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getProduct: (...args: unknown[]) => getProductMock(...args),
    listReviews: (...args: unknown[]) => listReviewsMock(...args),
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
    listBundles: (...args: unknown[]) => listBundlesMock(...args),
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

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Product />
    </Router>,
  );
}

describe("<Product /> — feature_disabled-banner", () => {
  beforeEach(() => {
    getProductMock.mockReset();
    listReviewsMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: {},
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("viser banner-reviews-disabled når sdk.listReviews kaster FeatureDisabledError('reviews')", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockRejectedValue(
      new FeatureDisabledError("reviews", "demo-front", "Av"),
    );

    renderAt("/produkt/test-vare");

    expect(
      await screen.findByTestId("banner-reviews-disabled"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("text-reviews-empty")).not.toBeInTheDocument();
    expect(screen.queryByTestId("list-reviews")).not.toBeInTheDocument();
  });

  it("viser banner også når feilen er et plain object (cross-bundle)", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockRejectedValue({
      name: "FeatureDisabledError",
      feature: "reviews",
      front: "demo-front",
      message: "Av",
    });

    renderAt("/produkt/test-vare");

    expect(
      await screen.findByTestId("banner-reviews-disabled"),
    ).toBeInTheDocument();
  });

  it("viser ikke banneret når feature_disabled gjelder en annen feature", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockRejectedValue(
      new FeatureDisabledError("checkout", "demo-front"),
    );

    renderAt("/produkt/test-vare");

    await screen.findByTestId("text-product-name");
    await waitFor(() => expect(listReviewsMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("banner-reviews-disabled"),
    ).not.toBeInTheDocument();
  });

  it("viser tom-liste-tekst (ikke banner) når sdk.listReviews lykkes med tom liste", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockResolvedValue({ reviews: [] });

    renderAt("/produkt/test-vare");

    expect(await screen.findByTestId("text-reviews-empty")).toBeInTheDocument();
    expect(
      screen.queryByTestId("banner-reviews-disabled"),
    ).not.toBeInTheDocument();
  });
});
