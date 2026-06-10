// Task #1128 — frontend-test for SameOrderUpsell på Takk-siden.
//
// Verifiserer at "Legg til i ordren"-knappen kaller sdk.addOrderLine
// med riktig productId og at totalen i toppen av Takk-siden re-renders
// fra responsen vi får tilbake (canAddLines + recommendations + total).

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { OrderConfirmationResponse } from "@matrixcore/storefront-sdk";

const getOrderConfirmationMock = vi.fn();
const addOrderLineMock = vi.fn();
const getMyReferralCodeMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getOrderConfirmation: (...a: unknown[]) => getOrderConfirmationMock(...a),
    addOrderLine: (...a: unknown[]) => addOrderLineMock(...a),
    getMyReferralCode: (...a: unknown[]) => getMyReferralCodeMock(...a),
  },
}));

import Takk from "./Takk";

function makeOrder(overrides: Partial<OrderConfirmationResponse> = {}): OrderConfirmationResponse {
  return {
    orderId: "ord-1",
    orderNumber: "1001",
    status: "pending",
    totalMinor: 22800,
    currency: "NOK",
    displayCurrency: null,
    customer: {
      customerId: "cust-1",
      firstName: "Ola",
      lastName: "Nordmann",
      email: "ola@example.com",
    },
    referralToken: "tok-abc",
    referralCode: "OLA-123",
    lines: [
      { productSlug: "royal-tan", name: "Ditt Produkt", qty: 1, unitPriceMinor: 22800 },
    ],
    canAddLines: true,
    recommendations: [
      {
        productId: "prod-99",
        productSlug: "betakaroten",
        name: "Betakaroten 30",
        priceMinor: 19900,
        reason: "Ofte kjøpt sammen",
      },
    ],
    ...overrides,
  } as OrderConfirmationResponse;
}

function renderTakk(orderId = "ord-1") {
  const { hook } = memoryLocation({ path: `/takk/${orderId}`, static: true });
  return render(
    <Router hook={hook}>
      <Takk />
    </Router>,
  );
}

describe("<Takk /> — SameOrderUpsell", () => {
  beforeEach(() => {
    getOrderConfirmationMock.mockReset();
    addOrderLineMock.mockReset();
    getMyReferralCodeMock.mockReset();
    getMyReferralCodeMock.mockResolvedValue({ code: "OLA-123" });
  });
  afterEach(() => cleanup());

  it("kaller sdk.addOrderLine og oppdaterer total + linjer fra svaret", async () => {
    const initial = makeOrder();
    const updated = makeOrder({
      totalMinor: 22800 + 19900,
      lines: [
        ...initial.lines,
        { productSlug: "betakaroten", name: "Betakaroten 30", qty: 1, unitPriceMinor: 19900 },
      ],
      recommendations: [],
    });
    getOrderConfirmationMock.mockResolvedValue(initial);
    addOrderLineMock.mockResolvedValue(updated);

    renderTakk();
    await waitFor(() => expect(screen.getByTestId("text-order-total")).toBeTruthy());

    // Initialt vises 228 kr (NOK formatert via i18n no-op default).
    const totalBefore = screen.getByTestId("text-order-total").textContent ?? "";
    expect(totalBefore).toMatch(/228/);

    // Knappen for forslaget skal være synlig.
    const btn = screen.getByTestId("button-add-prod-99");
    fireEvent.click(btn);

    await waitFor(() => expect(addOrderLineMock).toHaveBeenCalledTimes(1));
    expect(addOrderLineMock.mock.calls[0][0]).toBe("ord-1");
    expect(addOrderLineMock.mock.calls[0][1]).toEqual({ productId: "prod-99", qty: 1 });

    // Totalen skal nå reflektere 228 + 199 = 427 kr.
    await waitFor(() => {
      const t = screen.getByTestId("text-order-total").textContent ?? "";
      expect(t).toMatch(/427/);
    });

    // Når recommendations er tomme i svaret, viser panelet "tom"-meldingen.
    expect(screen.getByTestId("text-upsell-empty")).toBeTruthy();
  });

  it("viser låst-melding når canAddLines er false og kaller ikke SDK", async () => {
    getOrderConfirmationMock.mockResolvedValue(
      makeOrder({ canAddLines: false, status: "shipped", recommendations: [] }),
    );
    renderTakk();
    await waitFor(() => expect(screen.getByTestId("text-upsell-locked")).toBeTruthy());
    expect(screen.queryByTestId("button-add-prod-99")).toBeNull();
    expect(addOrderLineMock).not.toHaveBeenCalled();
  });
});
