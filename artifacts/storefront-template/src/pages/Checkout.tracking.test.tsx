// Task #586 — verifiserer at Checkout sender begin_checkout ved mount
// (én gang) og purchase etter at draft er opprettet, samt at re-render
// ikke duplikerer events.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const createCheckoutDraftMock = vi.fn();
const listBundlesMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    createCheckoutDraft: (...args: unknown[]) => createCheckoutDraftMock(...args),
    listBundles: (...args: unknown[]) => listBundlesMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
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

function seedCart(): void {
  sessionStorage.setItem(
    "mc_cart_pending",
    JSON.stringify([
      {
        id: "line-1",
        sku: "SKU-A",
        productId: "p1",
        qty: 1,
        unitPriceMinor: 19900,
        name: "Vare A",
        fromBundleSku: null,
        fromBundleId: null,
        fromBundleInstanceId: null,
      },
    ]),
  );
}

describe("<Checkout /> — begin_checkout og purchase-tracking", () => {
  beforeEach(() => {
    createCheckoutDraftMock.mockReset();
    listBundlesMock.mockReset();
    trackEventMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    trackEventMock.mockResolvedValue({});
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("sender begin_checkout én gang når kassen mountes med varer i kurven", async () => {
    seedCart();

    renderAt("/kasse");

    await waitFor(() => expect(trackEventMock).toHaveBeenCalled());
    const beginCalls = trackEventMock.mock.calls.filter(
      (c) => (c[0] as { eventName: string }).eventName === "begin_checkout",
    );
    expect(beginCalls).toHaveLength(1);
    expect(beginCalls[0][0]).toMatchObject({
      eventName: "begin_checkout",
      valueMinor: 19900,
    });
    expect((beginCalls[0][0] as { payload: { lineCount: number } }).payload.lineCount).toBe(1);
  });

  it("sender ikke begin_checkout når kurven er tom", async () => {
    renderAt("/kasse");

    // Vent litt så useEffect-ene rekker å kjøre, men ingen tracking
    // skal ha skjedd siden kurven er tom.
    await screen.findByTestId("page-checkout");
    expect(
      trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "begin_checkout",
      ),
    ).toHaveLength(0);
  });

  it("sender purchase med ordreId og beløp etter at draft er opprettet", async () => {
    seedCart();
    createCheckoutDraftMock.mockResolvedValue({
      draftId: "11111111-1111-1111-1111-111111111111",
      totalMinor: 19900,
      currency: "NOK",
      expiresAt: "2026-12-31T23:59:59Z",
    });

    renderAt("/kasse");

    fireEvent.click(await screen.findByTestId("button-checkout-start"));

    await waitFor(() => {
      const purchaseCalls = trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "purchase",
      );
      expect(purchaseCalls).toHaveLength(1);
    });

    const purchaseCall = trackEventMock.mock.calls.find(
      (c) => (c[0] as { eventName: string }).eventName === "purchase",
    )!;
    expect(purchaseCall[0]).toMatchObject({
      eventName: "purchase",
      orderId: "11111111-1111-1111-1111-111111111111",
      valueMinor: 19900,
      currency: "NOK",
    });
  });

  it("sender ikke purchase når draft-kallet feiler", async () => {
    seedCart();
    createCheckoutDraftMock.mockRejectedValue(new Error("nope"));

    renderAt("/kasse");
    fireEvent.click(await screen.findByTestId("button-checkout-start"));

    await waitFor(() => expect(createCheckoutDraftMock).toHaveBeenCalled());
    const purchaseCalls = trackEventMock.mock.calls.filter(
      (c) => (c[0] as { eventName: string }).eventName === "purchase",
    );
    expect(purchaseCalls).toHaveLength(0);
  });

  it("re-render duplikerer ikke begin_checkout", async () => {
    seedCart();

    const { hook } = memoryLocation({ path: "/kasse", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Checkout />
      </Router>,
    );

    await waitFor(() => {
      expect(
        trackEventMock.mock.calls.filter(
          (c) => (c[0] as { eventName: string }).eventName === "begin_checkout",
        ),
      ).toHaveLength(1);
    });

    rerender(
      <Router hook={hook}>
        <Checkout />
      </Router>,
    );
    rerender(
      <Router hook={hook}>
        <Checkout />
      </Router>,
    );

    expect(
      trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "begin_checkout",
      ),
    ).toHaveLength(1);
  });
});
