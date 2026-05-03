import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const createCheckoutDraftMock = vi.fn();
const listBundlesMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    createCheckoutDraft: (...args: unknown[]) => createCheckoutDraftMock(...args),
    listBundles: (...args: unknown[]) => listBundlesMock(...args),
  },
}));

import Checkout from "./Checkout";

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Checkout />
    </Router>,
  );
}

async function clickStart() {
  const btn = await screen.findByTestId("button-checkout-start");
  fireEvent.click(btn);
}

describe("<Checkout /> — feature_disabled-banner", () => {
  beforeEach(() => {
    createCheckoutDraftMock.mockReset();
    listBundlesMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("viser banner-checkout-disabled når sdk.createCheckoutDraft kaster FeatureDisabledError('checkout')", async () => {
    createCheckoutDraftMock.mockRejectedValue(
      new FeatureDisabledError("checkout", "demo-front", "Av"),
    );

    renderAt("/kasse");
    await clickStart();

    expect(
      await screen.findByTestId("banner-checkout-disabled"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("text-checkout-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-checkout-draft")).not.toBeInTheDocument();
  });

  it("viser banner også når feilen er et plain object (cross-bundle)", async () => {
    createCheckoutDraftMock.mockRejectedValue({
      name: "FeatureDisabledError",
      feature: "checkout",
      front: "demo-front",
      message: "Av",
    });

    renderAt("/kasse");
    await clickStart();

    expect(
      await screen.findByTestId("banner-checkout-disabled"),
    ).toBeInTheDocument();
  });

  it("viser ikke banneret når feature_disabled gjelder en annen feature", async () => {
    createCheckoutDraftMock.mockRejectedValue(
      new FeatureDisabledError("reviews", "demo-front"),
    );

    renderAt("/kasse");
    await clickStart();

    await waitFor(() => expect(createCheckoutDraftMock).toHaveBeenCalled());
    expect(
      await screen.findByTestId("text-checkout-error"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("banner-checkout-disabled"),
    ).not.toBeInTheDocument();
  });

  it("viser draft-respons når createCheckoutDraft lykkes", async () => {
    createCheckoutDraftMock.mockResolvedValue({
      draftId: "d1",
      totalMinor: 19900,
      currency: "NOK",
      expiresAt: "2026-12-31T23:59:59Z",
    });

    renderAt("/kasse");
    await clickStart();

    expect(await screen.findByTestId("text-checkout-draft")).toBeInTheDocument();
    expect(
      screen.queryByTestId("banner-checkout-disabled"),
    ).not.toBeInTheDocument();
  });
});
